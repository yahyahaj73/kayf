import { CHUNK_BYTES, readChunk, readChunks } from "../../db/chunks";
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

/** May this person download it, and what it is. */
export async function offeredApk(
  id: string,
  isOwner: boolean,
): Promise<{ sha256: string; size: number }> {
  const r = await queryOne<{ sha256: string; size: number }>(
    `SELECT sha256, size_bytes::int AS size FROM app_releases
      WHERE id = $1 AND (status = 'published' OR ($2 AND status IN ('testing', 'draft')))
        AND EXISTS (SELECT 1 FROM app_release_chunks c WHERE c.release_id = app_releases.id)`,
    [id, isOwner],
  );
  if (!r) throw notFound("RELEASE_NOT_FOUND");
  return r;
}

/** Kept in memory once it was read: the next phones don't wait for the database. */
export async function warmApk(id: string) {
  if (apkCache?.id === id) return;
  const data = await readChunks("release", id);
  if (data) apkCache = { id, data };
}

/**
 * The bytes start..end, piece by piece as they come out of the database (the
 * next one is already on its way): the download starts at once.
 */
export async function* apkBytes(id: string, start: number, end: number) {
  if (apkCache?.id === id) {
    const step = 256 * 1024;
    for (let i = start; i <= end; i += step)
      yield apkCache.data.subarray(i, Math.min(end + 1, i + step));
    return;
  }
  const last = Math.floor(end / CHUNK_BYTES);
  let idx = Math.floor(start / CHUNK_BYTES);
  const ahead: Promise<Buffer | null>[] = [];
  const fill = () => {
    while (ahead.length < 3 && idx + ahead.length <= last) {
      const p = readChunk("release", id, idx + ahead.length);
      p.catch(() => undefined); // reported when its turn comes
      ahead.push(p);
    }
  };
  for (fill(); ahead.length; fill()) {
    const piece = await ahead.shift()!;
    if (!piece) throw new Error("the build was deleted while downloading");
    const at = idx * CHUNK_BYTES;
    yield piece.subarray(
      Math.max(0, start - at),
      Math.min(piece.length, end + 1 - at),
    );
    idx += 1;
  }
}
