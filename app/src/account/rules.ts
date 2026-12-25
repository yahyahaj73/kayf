/** Same rules as the server (server/src/lib/validate.ts). */

/** Public username: 3-32 English letters, or letters and digits. */
export const USERNAME_RE = /^(?=.*[A-Za-z])[A-Za-z0-9]{3,32}$/;
export const USERNAME_HINT = 'اسم المستخدم ٣ أحرف على الأقل: حروف إنجليزية، أو حروف وأرقام';

export const BIO_MAX = 140;
