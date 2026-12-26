import { createHash, createPublicKey, verify as verifySignature } from "crypto";
import { config } from "../../config";
import { writeChunks } from "../../db/chunks";
import { query, queryOne, transaction } from "../../db/pool";
import { badRequest, conflict, notFound } from "../../lib/http-error";
import { COLUMNS, ReleaseRow } from "./releases.model";
import { clearMinCache } from "./releases.phones";

export type { ReleaseRow };

// ---------- Ed25519 update signatures ----------

/** The exact bytes CI signs. Binding version and size stops replaying an old signed APK. */
export function signedMessage(
  versionCode: number,
  sizeBytes: number,
  sha256: string,
): Buffer {
  return Buffer.from(
    `kayf-update-v1\n${config.releases.appPackage}\n${versionCode}\n${sizeBytes}\n${sha256}`,
    "utf8",
  );
}

const ED25519_SPKI_PREFIX = Buffer.from("302a300506032b6570032100", "hex");
const updatePublicKey = createPublicKey({
  key: Buffer.concat([
    ED25519_SPKI_PREFIX,
    Buffer.from(config.releases.updatePublicKeyHex, "hex"),
  ]),
  format: "der",
  type: "spki",
});

export function isValidUpdateSignature(
  versionCode: number,
  sizeBytes: number,
  sha256: string,
  sigB64: string,
) {
  const sig = Buffer.from(sigB64, "base64");
  if (sig.length !== 64) return false;
  return verifySignature(
    null,
    signedMessage(versionCode, sizeBytes, sha256),
    updatePublicKey,
    sig,
  );
}

export function toReleaseDto(r: ReleaseRow) {
  return {
    id: r.id,
    versionCode: r.version_code,
    versionName: r.version_name,
    sizeBytes: r.size_bytes,
    sha256: r.sha256,
    signerSha256: r.signer_sha256,
    status: r.status,
    mandatory: r.mandatory,
    notes: r.notes,
    commitSha: r.commit_sha,
    signed: !!r.update_signature,
    ownerVerifiedAt: r.owner_verified_at,
    createdAt: r.created_at,
    publishedAt: r.published_at,
    hasFile: r.has_file ?? true,
  };
}

// ---------- CI upload (drafts only) ----------

export async function uploadDraft(input: {
  apk: Buffer;
  versionCode: number;
  versionName: string;
  sha256: string;
  signerSha256: string;
  updateSignature: string;
  commitSha?: string;
}) {
  const actualSha = createHash("sha256").update(input.apk).digest("hex");
  if (actualSha !== input.sha256.toLowerCase())
    throw badRequest("SHA256_MISMATCH");

  const signer = input.signerSha256.replace(/:/g, "").toLowerCase();
  if (signer !== config.releases.signerSha256)
    throw badRequest("WRONG_SIGNING_KEY");

  // ZIP magic number: an APK always starts with "PK\x03\x04".
  if (input.apk.subarray(0, 4).toString("hex") !== "504b0304")
    throw badRequest("NOT_AN_APK");

  // Only builds signed by CI's Ed25519 key are accepted.
  if (
    !isValidUpdateSignature(
      input.versionCode,
      input.apk.length,
      actualSha,
      input.updateSignature,
    )
  ) {
    throw badRequest("BAD_UPDATE_SIGNATURE");
  }

  const newest = await queryOne<{ max: number | null }>(
    "SELECT max(version_code) AS max FROM app_releases",
  );
  if (newest?.max && input.versionCode <= newest.max)
    throw conflict("VERSION_NOT_NEWER");

  const release = await transaction(async (db) => {
    const r = await db.query<ReleaseRow>(
      `INSERT INTO app_releases (version_code, version_name, size_bytes, sha256, signer_sha256, commit_sha, update_signature)
       VALUES ($1, $2, $3, $4, $5, $6, $7) RETURNING *`,
      [
        input.versionCode,
        input.versionName,
        input.apk.length,
        actualSha,
        signer,
        input.commitSha ?? null,
        input.updateSignature,
      ],
    );
    const row = r.rows[0]!;
    // A marker row (the file exists) + the bytes in 512 KB pieces.
    await db.query("INSERT INTO app_release_files (release_id) VALUES ($1)", [
      row.id,
    ]);
    await writeChunks(db, "release", row.id, input.apk);
    return row;
  });

  await pruneFiles();
  return toReleaseDto(release);
}

/**
 * Keep the APK files of the newest N releases plus the published one; delete
 * the rest to save database space. Release history (metadata) is kept.
 */
export async function pruneFiles() {
  await query(
    `DELETE FROM app_release_files f
      USING app_releases r
      WHERE f.release_id = r.id
        AND r.status NOT IN ('published', 'testing')
        AND r.id NOT IN (
          SELECT id FROM app_releases ORDER BY version_code DESC LIMIT $1
        )`,
    [config.releases.filesKept],
  );
}

// ---------- owner ----------

export async function listReleases() {
  const rows = await query<ReleaseRow>(
    `SELECT ${COLUMNS}, (f.release_id IS NOT NULL) AS has_file
       FROM app_releases r LEFT JOIN app_release_files f ON f.release_id = r.id
      ORDER BY r.version_code DESC`,
  );
  return rows.map(toReleaseDto);
}

async function getRelease(
  id: string,
): Promise<ReleaseRow & { has_file: boolean }> {
  const r = await queryOne<ReleaseRow & { has_file: boolean }>(
    `SELECT ${COLUMNS}, (f.release_id IS NOT NULL) AS has_file
       FROM app_releases r LEFT JOIN app_release_files f ON f.release_id = r.id
      WHERE r.id = $1`,
    [id],
  );
  if (!r) throw notFound("RELEASE_NOT_FOUND");
  return r;
}

/** Owner-only test: only the owner's phone is offered this release. */
export async function publishForTesting(id: string) {
  const r = await getRelease(id);
  if (!r.has_file) throw badRequest("RELEASE_FILE_DELETED");
  if (!r.update_signature) throw badRequest("RELEASE_NOT_SIGNED");
  if (r.status !== "draft") throw badRequest("INVALID_STATUS_CHANGE");
  await transaction(async (db) => {
    await db.query(
      "UPDATE app_releases SET status = 'draft' WHERE status = 'testing'",
    );
    await db.query("UPDATE app_releases SET status = 'testing' WHERE id = $1", [
      id,
    ]);
    await archiveOlderDrafts(db, r.version_code);
  });
  return toReleaseDto(await getRelease(id));
}

/** Builds up to 1000 are the old app (another package): publishing one would reach nobody. */
function assertThisApp(versionCode: number) {
  if (versionCode <= 1000) throw badRequest("OLD_APP");
}

export async function publish(id: string, mandatory: boolean, notes?: string) {
  clearMinCache();
  const r = await getRelease(id);
  if (!r.has_file) throw badRequest("RELEASE_FILE_DELETED");
  if (!r.update_signature) throw badRequest("RELEASE_NOT_SIGNED");
  if (r.status === "published") throw badRequest("ALREADY_PUBLISHED");
  assertThisApp(r.version_code);
  // A forced update must first be installed successfully on the owner's phone.
  if (mandatory && !r.owner_verified_at)
    throw badRequest("TEST_ON_OWNER_PHONE_FIRST");

  const current = await queryOne<{ version_code: number }>(
    "SELECT version_code FROM app_releases WHERE status = 'published'",
  );
  if (current && r.version_code < current.version_code)
    throw badRequest("OLDER_THAN_PUBLISHED");

  await transaction(async (db) => {
    await db.query(
      "UPDATE app_releases SET status = 'archived' WHERE status = 'published'",
    );
    await db.query(
      `UPDATE app_releases
          SET status = 'published', mandatory = $2, was_mandatory = was_mandatory OR $2,
              notes = COALESCE($3, notes), published_at = now()
        WHERE id = $1`,
      [id, mandatory, notes ?? null],
    );
    await archiveOlderDrafts(db, r.version_code);
  });
  await pruneFiles();
  return toReleaseDto(await getRelease(id));
}

export async function setMandatory(id: string, mandatory: boolean) {
  clearMinCache();
  const r = await getRelease(id);
  if (r.status !== "published") throw badRequest("NOT_PUBLISHED");
  if (mandatory && !r.owner_verified_at)
    throw badRequest("TEST_ON_OWNER_PHONE_FIRST");
  await query(
    "UPDATE app_releases SET mandatory = $2, was_mandatory = was_mandatory OR $2 WHERE id = $1",
    [id, mandatory],
  );
  return toReleaseDto(await getRelease(id));
}

export async function updateNotes(id: string, notes: string) {
  await getRelease(id);
  await query("UPDATE app_releases SET notes = $2 WHERE id = $1", [id, notes]);
  return toReleaseDto(await getRelease(id));
}

/** Stop offering a published release. Phones that installed it keep it. */
export async function withdraw(id: string) {
  clearMinCache();
  const r = await getRelease(id);
  if (r.status === "testing") {
    await query("UPDATE app_releases SET status = 'draft' WHERE id = $1", [id]);
    return toReleaseDto(await getRelease(id));
  }
  if (r.status !== "published") throw badRequest("NOT_PUBLISHED");
  // A withdrawn release no longer forces anyone to update.
  await query(
    "UPDATE app_releases SET status = 'withdrawn', mandatory = FALSE, was_mandatory = FALSE WHERE id = $1",
    [id],
  );
  return toReleaseDto(await getRelease(id));
}

/** Drafts older than a release the owner just moved forward are no longer useful: archive them. */
async function archiveOlderDrafts(
  db: { query: (sql: string, params?: unknown[]) => Promise<unknown> },
  versionCode: number,
) {
  await db.query(
    "UPDATE app_releases SET status = 'archived' WHERE status = 'draft' AND version_code < $1",
    [versionCode],
  );
}

/** Brings an archived or stopped release back to the "new" list, so it can be published again. */
export async function restore(id: string) {
  const r = await getRelease(id);
  if (r.status !== "archived" && r.status !== "withdrawn")
    throw badRequest("NOT_ARCHIVED");
  if (!r.update_signature) throw badRequest("RELEASE_NOT_SIGNED");
  if (!r.has_file) throw badRequest("RELEASE_FILE_DELETED");
  const current = await queryOne<{ version_code: number }>(
    "SELECT version_code FROM app_releases WHERE status = 'published'",
  );
  // Android cannot install an older version over a newer one.
  if (current && r.version_code <= current.version_code)
    throw badRequest("OLDER_THAN_PUBLISHED");
  await query(
    "UPDATE app_releases SET status = 'draft', mandatory = FALSE WHERE id = $1",
    [id],
  );
  return toReleaseDto(await getRelease(id));
}

export async function remove(id: string) {
  clearMinCache();
  const r = await getRelease(id);
  if (r.status === "published" || r.status === "testing")
    throw badRequest("WITHDRAW_FIRST");
  await query("DELETE FROM app_releases WHERE id = $1", [id]);
}

export * from "./releases.phones";
