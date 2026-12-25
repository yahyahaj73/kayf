import { createHash } from "crypto";
import { PoolClient } from "pg";
import { pool } from "../../db/pool";
import { sealCheck } from "../../lib/seal";

/**
 * The whole database as lines of JSON (one row per line), read from one
 * moment in time. Restored by scripts/restore-backup.ts.
 */
export const FORMAT = "kayf-db-1";

export async function tablesOf(db: PoolClient): Promise<string[]> {
  const { rows } = await db.query<{ t: string }>(
    `SELECT c.relname AS t FROM pg_class c JOIN pg_namespace n ON n.oid = c.relnamespace
      WHERE n.nspname = 'public' AND c.relkind = 'r' ORDER BY 1`,
  );
  return rows.map((r) => r.t);
}

export const ident = (t: string) => {
  if (!/^[a-z_][a-z0-9_]*$/.test(t)) throw new Error("BAD_NAME");
  return `"${t}"`;
};

/** A table's fingerprint, whatever order its rows come in. */
export class RowsHash {
  count = 0;
  private sum = 0n;
  add(line: string) {
    this.count += 1;
    this.sum += BigInt("0x" + createHash("sha256").update(line).digest("hex"));
    this.sum &= (1n << 256n) - 1n;
  }
  value() {
    return this.sum.toString(16);
  }
}

/** Every row of a table as JSON text, a few at a time (big files stay out of memory). */
export async function* rowsOf(db: PoolClient, table: string) {
  const t = ident(table);
  const { rows } = await db.query<{ avg: string }>(
    `SELECT (pg_table_size('${t}') / greatest((SELECT count(*) FROM ${t}), 1))::text AS avg`,
  );
  const step = Math.max(
    1,
    Math.min(500, Math.floor(8e6 / Math.max(1, Number(rows[0]!.avg)))),
  );
  await db.query(
    `DECLARE c CURSOR FOR SELECT to_json(x)::text AS j FROM ${t} x`,
  );
  for (;;) {
    const r = await db.query<{ j: string }>(`FETCH ${step} FROM c`);
    if (!r.rows.length) break;
    for (const x of r.rows) yield x.j;
  }
  await db.query("CLOSE c");
}

export async function* dump(): AsyncGenerator<string> {
  const db = await pool.connect();
  let ok = false;
  try {
    await db.query("BEGIN ISOLATION LEVEL REPEATABLE READ READ ONLY");
    await db.query("SET LOCAL TimeZone = 'UTC'");
    const tables = await tablesOf(db);
    const { rows } = await db.query<{ name: string }>(
      "SELECT name FROM schema_migrations ORDER BY name",
    );
    yield (
      JSON.stringify({
        format: FORMAT,
        createdAt: new Date().toISOString(),
        migrations: rows.map((r) => r.name),
        tables,
        // Tells at restore time whether the server has the key these messages need.
        sealCheck: sealCheck(),
      }) + "\n"
    );
    const sums: Record<string, { rows: number; hash: string }> = {};
    for (const t of tables) {
      yield JSON.stringify({ table: t }) + "\n";
      const h = new RowsHash();
      for await (const line of rowsOf(db, t)) {
        h.add(line);
        yield line + "\n";
      }
      sums[t] = { rows: h.count, hash: h.value() };
    }
    yield JSON.stringify({ end: true, sums }) + "\n";
    ok = true;
  } finally {
    await db.query("ROLLBACK").catch(() => undefined);
    db.release(!ok); // stopped half way: this connection isn't used again
  }
}
