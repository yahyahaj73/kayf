import { isIP } from "net";
import { NextFunction, Request, Response } from "express";

/**
 * Render sits behind Cloudflare, and Render's own load balancer only appends to
 * X-Forwarded-For (a client could forge the left part). Cloudflare overwrites
 * CF-Connecting-IP with the address that actually connected, so on Render that
 * is the phone's real IP.
 *
 * The header is only believed when the request reached us from a private
 * address (Render's internal proxy): a request that hits this server directly
 * can't use it to pretend to be someone else.
 */
const PRIVATE =
  /^(10\.|127\.|192\.168\.|172\.(1[6-9]|2\d|3[01])\.|::1$|fc|fd|::ffff:(10\.|127\.|192\.168\.|172\.(1[6-9]|2\d|3[01])\.))/i;

export function realClientIp(req: Request, _res: Response, next: NextFunction) {
  const peer = req.socket.remoteAddress ?? "";
  const cf = req.header("cf-connecting-ip")?.trim();
  if (cf && isIP(cf) && PRIVATE.test(peer)) {
    // req.ip is a getter on the prototype; this request gets its own value.
    Object.defineProperty(req, "ip", {
      value: cf,
      configurable: true,
      enumerable: true,
    });
  }
  next();
}
