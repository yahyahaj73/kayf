import { PoolClient } from "pg";
import { pool } from "./pool";

/**
 * Big files live in 512 KB rows: the free Postgres crashes (out of memory)
 * when a single 20 MB value is written in one statement.
 */
export const CHUNK_BYTES = 512 * 1024;

const TABLES = {
  release: { table: "app_release_chunks", key: "release_id" },
  chatFile: { table: "chat_file_chunks", key: "file_id" },
  story: { table: "story_chunks", key: "story_id" },
  backup: { table: "backup_chunks", key: "user_id" },
} as const;
type Kind = keyof typeof TABLES;

/** Writes `data` in pieces. Call inside a transaction so a half-written file never exists. */
export async function writeChunks(
  db: PoolClient,
  kind: Kind,
  id: string,
  data: Buffer,
) {
  const { table, key } = TABLES[kind];
  for (let i = 0, idx = 0; i < data.length; i += CHUNK_BYTES, idx += 1) {
    await db.query(
      `INSERT INTO ${table} (${key}, idx, data) VALUES ($1, $2, $3)`,
      [id, idx, data.subarray(i, i + CHUNK_BYTES)],
    );
  }
}

/** One piece of a big file (null: deleted meanwhile). */
export async function readChunk(
  kind: Kind,
  id: string,
  idx: number,
): Promise<Buffer | null> {
  const { table, key } = TABLES[kind];
  const r = await pool.query<{ data: Buffer }>(
    `SELECT data FROM ${table} WHERE ${key} = $1 AND idx = $2`,
    [id, idx],
  );
  return r.rows[0]?.data ?? null;
}

/** Reads the pieces back one at a time (never asks Postgres for the whole file at once). */
export async function readChunks(
  kind: Kind,
  id: string,
): Promise<Buffer | null> {
  const { table, key } = TABLES[kind];
  const count = await pool.query<{ n: number }>(
    `SELECT count(*)::int AS n FROM ${table} WHERE ${key} = $1`,
    [id],
  );
  const n = count.rows[0]?.n ?? 0;
  if (n === 0) return null;
  const parts: Buffer[] = [];
  for (let idx = 0; idx < n; idx += 1) {
    const r = await pool.query<{ data: Buffer }>(
      `SELECT data FROM ${table} WHERE ${key} = $1 AND idx = $2`,
      [id, idx],
    );
    if (!r.rows[0]) return null; // deleted while reading
    parts.push(r.rows[0].data);
  }
  return Buffer.concat(parts);
}
