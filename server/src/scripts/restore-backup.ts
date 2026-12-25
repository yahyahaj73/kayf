import { createReadStream, readFileSync } from "fs";
import { createGunzip } from "zlib";
import { pool } from "../db/pool";
import { sealCheck } from "../lib/seal";
import {
  FORMAT,
  ident,
  RowsHash,
  rowsOf,
  tablesOf,
} from "../modules/server-backup/dump";

/**
 * Puts a server backup (already opened with the owner's page) into a new, empty
 * database: npm run migrate, then npm run restore-backup -- file.jsonl.gz
 * All or nothing, and every row is read back and compared.
 */
interface Head {
  format: string;
  migrations: string[];
  tables: string[];
  sealCheck: string;
}
type Sums = Record<string, { rows: number; hash: string }>;

/** Split at \n only (readline also splits at characters that names may hold). */
async function* linesOf(input: AsyncIterable<Buffer>) {
  let parts: Buffer[] = [];
  for await (let b of input) {
    for (let i = b.indexOf(10); i >= 0; i = b.indexOf(10)) {
      yield Buffer.concat([...parts, b.subarray(0, i)]).toString("utf8");
      parts = [];
      b = b.subarray(i + 1);
    }
    if (b.length) parts.push(Buffer.from(b));
  }
  if (parts.length) yield Buffer.concat(parts).toString("utf8");
}

async function main() {
  const file = process.argv[2];
  if (!file) throw new Error("usage: restore-backup <file.jsonl.gz>");
  const lines = linesOf(
    readFileSync(file).subarray(0, 2).toString("hex") === "1f8b"
      ? createReadStream(file).pipe(createGunzip())
      : createReadStream(file),
  );
  const db = await pool.connect();
  try {
    await db.query("BEGIN");
    await db.query("SET LOCAL TimeZone = 'UTC'");
    const here = await tablesOf(db);
    const fks = (
      await db.query<{ t: string; name: string; def: string }>(
        `SELECT conrelid::regclass::text AS t, conname AS name, pg_get_constraintdef(oid) AS def
           FROM pg_constraint WHERE contype = 'f' AND connamespace = 'public'::regnamespace`,
      )
    ).rows;
    let head: Head | null = null as Head | null;
    let table = "";
    let sums: Sums | null = null as Sums | null;
    let batch: string[] = [];
    let bytes = 0;
    const put = async () => {
      if (!batch.length) return;
      const t = ident(table);
      await db.query(
        `INSERT INTO ${t} SELECT r.* FROM unnest($1::text[]) AS l, json_populate_record(null::${t}, l::json) AS r`,
        [batch],
      );
      batch = [];
      bytes = 0;
    };
    for await (const line of lines) {
      if (!head) {
        head = JSON.parse(line) as Head;
        if (head.format !== FORMAT) throw new Error("not a server backup");
        const { rows } = await db.query<{ name: string }>(
          "SELECT name FROM schema_migrations ORDER BY name",
        );
        if (
          JSON.stringify(rows.map((r) => r.name)) !==
          JSON.stringify(head.migrations)
        )
          throw new Error(
            "this code has other migrations than the backup: use the code of that day",
          );
        if (JSON.stringify(here) !== JSON.stringify(head.tables))
          throw new Error("other tables than the backup");
        if (head.sealCheck !== sealCheck())
          throw new Error(
            "JWT_ACCESS_SECRET / MESSAGES_KEY isn't the one of the backup: messages could not be read",
          );
        if ((await db.query("SELECT 1 FROM users LIMIT 1")).rowCount)
          throw new Error(
            "this database already has accounts: restore only into an empty one",
          );
        for (const f of fks)
          await db.query(`ALTER TABLE ${f.t} DROP CONSTRAINT "${f.name}"`);
        await db.query(`TRUNCATE ${here.map(ident).join(", ")}`);
        continue;
      }
      // Rows are objects of columns; our own lines have exactly these shapes.
      if (/^\{"table":"[a-z_0-9]+"\}$/.test(line)) {
        await put();
        table = (JSON.parse(line) as { table: string }).table;
        if (!here.includes(table)) throw new Error("unknown table");
      } else if (line.startsWith('{"end":true,"sums":')) {
        await put();
        sums = (JSON.parse(line) as { sums: Sums }).sums;
      } else {
        batch.push(line);
        bytes += line.length;
        if (batch.length >= 200 || bytes > 8e6) await put();
      }
    }
    if (!head || !sums) throw new Error("the file is cut off");
    // The links between tables come back (Postgres checks every row again).
    for (const f of fks)
      await db.query(`ALTER TABLE ${f.t} ADD CONSTRAINT "${f.name}" ${f.def}`);
    const seqs = (
      await db.query<{ seq: string; t: string; col: string }>(
        `SELECT s.oid::regclass::text AS seq, d.refobjid::regclass::text AS t, a.attname AS col
           FROM pg_class s JOIN pg_depend d ON d.objid = s.oid AND d.deptype IN ('a', 'i')
           JOIN pg_attribute a ON a.attrelid = d.refobjid AND a.attnum = d.refobjsubid
          WHERE s.relkind = 'S'`,
      )
    ).rows;
    for (const s of seqs)
      await db.query(
        `SELECT setval('${s.seq}', coalesce((SELECT max("${s.col}") FROM ${s.t}), 0) + 1, false)`,
      );
    let total = 0;
    for (const t of here) {
      const h = new RowsHash();
      for await (const l of rowsOf(db, t)) h.add(l);
      if (h.count !== sums[t]?.rows || h.value() !== sums[t]?.hash)
        throw new Error(`${t}: not the same as the backup`);
      total += h.count;
    }
    await db.query("COMMIT");
    console.log(`Restored and compared: ${here.length} tables, ${total} rows.`);
  } catch (e) {
    await db.query("ROLLBACK").catch(() => undefined);
    throw e;
  } finally {
    db.release();
  }
}

main()
  .then(() => pool.end())
  .catch((e: Error) => {
    console.error(`Nothing was restored: ${e.message}`);
    process.exit(1);
  });
