import { z, ZodTypeAny } from "zod";
import { badRequest } from "./http-error";

/** Parse untrusted input; throws a 400 with the first problem on failure. */
export function parse<S extends ZodTypeAny>(
  schema: S,
  data: unknown,
): z.infer<S> {
  const result = schema.safeParse(data);
  if (!result.success) {
    const issue = result.error.issues[0];
    throw badRequest(
      "VALIDATION_ERROR",
      issue ? `${issue.path.join(".")}: ${issue.message}` : undefined,
    );
  }
  return result.data;
}

export const usernameSchema = z
  .string()
  .trim()
  .regex(
    /^[A-Za-z0-9_.]{3,32}$/,
    "username must be 3-32 letters, digits, _ or .",
  );

/** Public usernames chosen from now on: 3-32 English letters, or letters and digits. */
export const publicUsernameSchema = z
  .string()
  .trim()
  .regex(
    /^(?=.*[A-Za-z])[A-Za-z0-9]{3,32}$/,
    "username must be 3-32 letters, or letters and digits",
  );

/** Private login name: never shown; same characters as the old usernames. */
/** ✓ ✔ ☑ ✅ in a name would look like «موثّق»: left out. */
const noTicks = (s: string) =>
  s.replace(/[\u2713\u2714\u2611\u2705\u{1F5F8}]\uFE0F?/gu, "").trim();
export const lastNameSchema = z
  .string()
  .max(60)
  .transform(noTicks)
  .pipe(z.string().max(40));
export const nameSchema = z
  .string()
  .max(60)
  .transform(noTicks)
  .pipe(z.string().min(1).max(40));
export const bioSchema = z.string().trim().max(140);

export const passwordSchema = z
  .string()
  .min(8, "password must be at least 8 characters")
  .max(128, "password is too long");

export const displayNameSchema = z
  .string()
  .max(70)
  .transform(noTicks)
  .pipe(z.string().min(1).max(50));

export const uuidSchema = z.string().uuid();
