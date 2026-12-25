import { NextFunction, Request, Response } from "express";
import { HttpError } from "../lib/http-error";
import { config } from "../config";

export function notFoundHandler(_req: Request, res: Response) {
  res.status(404).json({ error: { code: "NOT_FOUND" } });
}

/** Never leaks stack traces or database errors to the client. */
// eslint-disable-next-line @typescript-eslint/no-unused-vars
export function errorHandler(
  err: unknown,
  _req: Request,
  res: Response,
  _next: NextFunction,
) {
  if (err instanceof HttpError) {
    res.status(err.status).json({
      error: {
        code: err.code,
        ...(err.extra ?? {}),
        ...(config.isProd ? {} : { message: err.message }),
      },
    });
    return;
  }
  // Malformed JSON body
  if (err instanceof SyntaxError && "body" in err) {
    res.status(400).json({ error: { code: "INVALID_JSON" } });
    return;
  }
  // Body parser errors (e.g. upload too large) carry a safe 4xx status.
  const status = (err as { status?: number }).status;
  if (typeof status === "number" && status >= 400 && status < 500) {
    res.status(status).json({
      error: { code: status === 413 ? "PAYLOAD_TOO_LARGE" : "BAD_REQUEST" },
    });
    return;
  }
  console.error(err);
  res.status(500).json({ error: { code: "INTERNAL_ERROR" } });
}
