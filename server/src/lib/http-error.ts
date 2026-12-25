/**
 * An error that is safe to show to the client. `code` is a stable identifier
 * the app uses to pick a translated message; `message` is for developers.
 */
export class HttpError extends Error {
  constructor(
    public readonly status: number,
    public readonly code: string,
    message?: string,
    /** Safe extra fields for the app (e.g. the two-step password hint). */
    public readonly extra?: Record<string, unknown>,
  ) {
    super(message ?? code);
  }
}

export const badRequest = (code: string, msg?: string) =>
  new HttpError(400, code, msg);
export const unauthorized = (code = "UNAUTHORIZED") => new HttpError(401, code);
export const forbidden = (code = "FORBIDDEN") => new HttpError(403, code);
export const notFound = (code = "NOT_FOUND") => new HttpError(404, code);
export const conflict = (code: string) => new HttpError(409, code);
