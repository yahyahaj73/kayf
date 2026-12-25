import { query } from "../../db/pool";
import { openJson } from "../../lib/seal";

/**
 * Deleting a file with the last thing that uses it (a message, a forwarded
 * copy of it, a story, a memory or a chat wallpaper).
 */
const UNUSED = `NOT EXISTS (SELECT 1 FROM messages m WHERE m.file_id = f.id)
  AND NOT EXISTS (SELECT 1 FROM stories s WHERE s.file_id = f.id)
  AND NOT EXISTS (SELECT 1 FROM memories r WHERE r.file_id = f.id)
  AND NOT EXISTS (SELECT 1 FROM chat_walls w WHERE w.file_id = f.id)`;

/** After deleting messages / stories / memories: their files go when nothing else uses them. */
export async function dropFiles(ids: (string | null | undefined)[]) {
  const list = [...new Set(ids.filter((x): x is string => !!x))];
  if (!list.length) return;
  await query(
    `DELETE FROM cloud_files f WHERE f.id = ANY ($1::uuid[]) AND ${UNUSED}`,
    [list],
  );
  // Still used elsewhere (a forwarded copy): only the people there keep access.
  await query(
    `DELETE FROM cloud_file_access a WHERE a.file_id = ANY ($1::uuid[])
        AND NOT EXISTS (SELECT 1 FROM messages m WHERE m.file_id = a.file_id AND (m.user_a = a.user_id OR m.user_b = a.user_id))
        AND NOT EXISTS (SELECT 1 FROM stories s WHERE s.file_id = a.file_id AND a.user_id = ANY (s.audience))
        AND NOT EXISTS (SELECT 1 FROM memories r WHERE r.file_id = a.file_id AND r.user_id = a.user_id)
        AND NOT EXISTS (SELECT 1 FROM chat_walls w WHERE w.file_id = a.file_id AND w.user_id = a.user_id)`,
    [list],
  );
}

/** Messages stored before migration 022: read their file id from the body. */
async function fillFileIds() {
  const rows = await query<{ id: string; body: Buffer }>(
    "SELECT id, body FROM messages WHERE kind = 'file' AND file_id IS NULL",
  );
  for (const r of rows) {
    const id = openJson<{ file?: { id?: string } }>(r.body).file?.id;
    if (id)
      await query("UPDATE messages SET file_id = $2 WHERE id = $1", [r.id, id]);
  }
}

/** Hourly: files nothing has used for a week (sent messages deleted by older versions…). */
export async function purgeUnusedFiles() {
  await fillFileIds();
  await query(
    `DELETE FROM cloud_files f WHERE f.complete AND f.created_at < now() - interval '7 days' AND ${UNUSED}`,
  );
}
