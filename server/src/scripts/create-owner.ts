import { createInterface } from "readline";
import { config } from "../config";
import { pool } from "../db/pool";
import { hashPassword } from "../lib/password";

/**
 * Creates the single owner account. Run once, on the server:
 *   docker compose exec server npm run create-owner
 * The password is typed interactively so it never lands in shell history or .env.
 */
// One readline for the whole script, so piped input isn't lost between questions.
const rl = createInterface({
  input: process.stdin,
  output: process.stdout,
  terminal: process.stdin.isTTY,
});
let muted = false;
// Mask typed characters while a password is being entered.
(rl as unknown as { _writeToOutput: (s: string) => void })._writeToOutput = (
  s: string,
) => {
  process.stdout.write(muted && !s.includes("\n") ? "*" : s);
};

// The async iterator buffers lines, so input that arrives early is never dropped.
const lines = rl[Symbol.asyncIterator]();

async function ask(question: string, hidden = false): Promise<string> {
  process.stdout.write(question);
  muted = hidden;
  const { value, done } = await lines.next();
  muted = false;
  if (hidden) process.stdout.write("\n");
  if (done) throw new Error("No input received.");
  return String(value).trim();
}

async function main() {
  const existing = await pool.query("SELECT 1 FROM users WHERE role = 'owner'");
  if (existing.rowCount) {
    console.error("An owner account already exists.");
    process.exit(1);
  }

  const username = config.owner.username || (await ask("Owner username: "));
  const displayName = config.owner.displayName || (await ask("Display name: "));
  if (!/^[A-Za-z0-9_.]{3,32}$/.test(username)) {
    console.error("Username must be 3-32 letters, digits, _ or .");
    process.exit(1);
  }

  const password = await ask("Owner password (min 12 chars): ", true);
  const confirm = await ask("Confirm password: ", true);
  if (password.length < 12) {
    console.error("Owner password must be at least 12 characters.");
    process.exit(1);
  }
  if (password !== confirm) {
    console.error("Passwords do not match.");
    process.exit(1);
  }

  await pool.query(
    `INSERT INTO users (username, display_name, first_name, password_hash, role, status, approved_at)
     VALUES ($1, $2, $2, $3, 'owner', 'active', now())`,
    [username, displayName, await hashPassword(password)],
  );
  console.log(`Owner "${username}" created.`);
  rl.close();
  await pool.end();
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
