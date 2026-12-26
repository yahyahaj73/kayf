import { readChunks } from "../../db/chunks";
import { query, queryOne } from "../../db/pool";
import { notFound } from "../../lib/http-error";
import { COLUMNS, ReleaseRow } from "./releases.model";

/** What phones ask: is there an update for me, and the APK itself. */

let apkCache: { id: string; data: Buffer } | null = null;
let minCache: { value: number; at: number } | null = null;

/** Phones older than this must update (newest signed release ever made forced). */
export async function minVersionCode(): Promise<number> {
  if (minCache && Date.now() - minCache.at < 30_000) return minCache.value;
  const row = await queryOne<{ min: number | null }>(
    `SELECT max(version_code) AS min FROM app_releases
      WHERE was_mandatory AND status <> 'withdrawn' AND update_signature IS NOT NULL`,
  );
  minCache = { value: row?.min ?? 0, at: Date.now() };
  return minCache.value;
}
export const clearMinCache = () => {
  minCache = null;
};

export async function latestFor(clientVersionCode: number, isOwner: boolean) {
  // The owner also gets the release that is in owner-only testing.
  const candidate = await queryOne<ReleaseRow>(
    `SELECT ${COLUMNS} FROM app_releases r
      WHERE r.update_signature IS NOT NULL
        AND (r.status = 'published' OR ($1 AND r.status = 'testing'))
      ORDER BY r.version_code DESC LIMIT 1`,
    [isOwner],
  );
  const min = await minVersionCode();
  if (!candidate || candidate.version_code <= clientVersionCode) {
    return { updateAvailable: false as const, minVersionCode: min };
  }
  return {
    updateAvailable: true as const,
    // The owner is never locked out (he must be able to withdraw a bad release).
    mandatory: !isOwner && clientVersionCode < min,
    testing: candidate.status === "testing",
    minVersionCode: min,
    release: {
      id: candidate.id,
      versionCode: candidate.version_code,
      versionName: candidate.version_name,
      sizeBytes: candidate.size_bytes,
      sha256: candidate.sha256,
      signature: candidate.update_signature,
      notes: candidate.notes,
      publishedAt: candidate.published_at,
    },
  };
}

/** The owner's phone reports the version it runs: that confirms a tested release. */
export async function recordInstalled(isOwner: boolean, versionCode: number) {
  if (!isOwner) return { verified: false };
  const r = await query(
    `UPDATE app_releases SET owner_verified_at = now()
      WHERE version_code = $1 AND owner_verified_at IS NULL AND update_signature IS NOT NULL
      RETURNING id`,
    [versionCode],
  );
  return { verified: r.length > 0 };
}

/** APK bytes of an offered release (cached; it is requested often). */
export async function offeredApk(
  id: string,
  isOwner: boolean,
): Promise<{ data: Buffer; sha256: string }> {
  const r = await queryOne<{ sha256: string }>(
    `SELECT sha256 FROM app_releases
      WHERE id = $1 AND (status = 'published' OR ($2 AND status IN ('testing', 'draft')))`,
    [id, isOwner],
  );
  if (!r) throw notFound("RELEASE_NOT_FOUND");
  if (apkCache?.id !== id) {
    const data = await readChunks("release", id);
    if (!data) throw notFound("RELEASE_NOT_FOUND");
    apkCache = { id, data };
  }
  return { data: apkCache.data, sha256: r.sha256 };
}
