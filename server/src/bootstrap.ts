import { config } from "./config";
import { pool } from "./db/pool";
import { hashPassword } from "./lib/password";

/**
 * For hosts without a shell (e.g. Render's free plan): if OWNER_USERNAME and
 * OWNER_PASSWORD are set and no owner exists yet, create the owner once.
 * After the first successful start, delete OWNER_PASSWORD from the host's
 * environment — it is never needed again.
 */
export async function bootstrapOwner(): Promise<void> {
  const { username, password, displayName } = config.owner;
  if (!password) return;

  const existing = await pool.query("SELECT 1 FROM users WHERE role = 'owner'");
  if (existing.rowCount) {
    console.warn(
      "OWNER_PASSWORD is set but an owner already exists. Remove OWNER_PASSWORD from the environment.",
    );
    return;
  }

  if (!username || !/^[A-Za-z0-9_.]{3,32}$/.test(username)) {
    throw new Error("OWNER_USERNAME must be 3-32 letters, digits, _ or .");
  }
  if (password.length < 12) {
    throw new Error("OWNER_PASSWORD must be at least 12 characters.");
  }

  await pool.query(
    `INSERT INTO users (username, display_name, first_name, password_hash, role, status, approved_at)
     VALUES ($1, $2, $2, $3, 'owner', 'active', now())
     ON CONFLICT DO NOTHING`,
    [username, displayName || username, await hashPassword(password)],
  );
  console.log(
    `Owner "${username}" created. Now remove OWNER_PASSWORD from the environment.`,
  );
}
