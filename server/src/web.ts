import { createHash } from "crypto";
import { existsSync, readdirSync, readFileSync, statSync } from "fs";
import { join, relative, resolve, sep } from "path";
import express, { Express, Request, Response, NextFunction } from "express";

/**
 * Serves the built web app (PWA) from the same origin as the API, so the
 * whole product lives behind one URL and no CORS is needed.
 *
 * Pages get a strict Content-Security-Policy. Expo's static pages contain a
 * few small inline scripts; instead of allowing all inline scripts, their
 * SHA-256 hashes are computed at startup and only those exact scripts may run.
 */
export function mountWebApp(app: Express, distDir: string) {
  const root = resolve(distDir);
  if (!existsSync(join(root, "index.html"))) {
    console.warn(
      `WEB_DIST is set but ${root}/index.html was not found; web app not served.`,
    );
    return;
  }

  const csp = buildCsp(root);

  const setPageHeaders = (res: Response) => {
    res.setHeader("Content-Security-Policy", csp);
    res.setHeader("Cache-Control", "no-cache"); // always revalidate HTML
  };

  // Hashed JS/CSS/fonts never change for a given name: cache them for a year.
  app.use(
    "/_expo",
    express.static(join(root, "_expo"), {
      immutable: true,
      maxAge: "365d",
      index: false,
    }),
  );
  app.use(
    express.static(root, {
      index: false,
      extensions: [], // HTML is handled below
      setHeaders: (res, filePath) => {
        if (filePath.endsWith(".html")) setPageHeaders(res);
        else res.setHeader("Cache-Control", "public, max-age=3600");
      },
    }),
  );

  // Route "/login" → dist/login.html, "/" → dist/index.html, "/chat/<id>" →
  // dist/(app)/chat/[id].html, unknown → +not-found.html
  const routes = pageRoutes(root);
  app.get(
    /^\/(?!api\/).*/,
    (req: Request, res: Response, next: NextFunction) => {
      if (req.method !== "GET" && req.method !== "HEAD") return next();
      const page =
        req.path === "/" ? "index" : req.path.replace(/^\/+|\/+$/g, "");
      const candidate = resolve(root, `${page}.html`);
      // Never serve anything outside dist/ (path traversal guard).
      const direct =
        candidate.startsWith(root + sep) && existsSync(candidate)
          ? candidate
          : null;
      const file = direct ?? matchRoute(routes, page.split("/"));
      setPageHeaders(res);
      res
        .status(file ? 200 : 404)
        .sendFile(file ?? join(root, "+not-found.html"));
    },
  );

  console.log(`Serving web app from ${root}`);
}

type PageRoute = { parts: string[]; file: string };

/** Exported pages with a [param] in their path, as URL patterns ("(group)" folders don't appear in URLs). */
function pageRoutes(root: string): PageRoute[] {
  return htmlFiles(root)
    .filter((f) => f.includes("["))
    .map((file) => {
      const rel = relative(root, file).replace(/\.html$/, "");
      const parts = rel.split(sep).filter((p) => !/^\(.*\)$/.test(p));
      return { parts, file };
    })
    .filter(
      (r) => r.parts.length > 0 && !r.parts.some((p) => p.startsWith("[...")),
    );
}

function matchRoute(routes: PageRoute[], segments: string[]): string | null {
  const safe = segments.every(
    (s) => s.length > 0 && s.length <= 100 && /^[\w-]+$/.test(s),
  );
  if (!safe) return null;
  const hit = routes.find(
    (r) =>
      r.parts.length === segments.length &&
      r.parts.every((p, i) => p.startsWith("[") || p === segments[i]),
  );
  return hit?.file ?? null;
}

function htmlFiles(dir: string): string[] {
  return readdirSync(dir).flatMap((name) => {
    const full = join(dir, name);
    if (statSync(full).isDirectory()) return htmlFiles(full);
    return name.endsWith(".html") ? [full] : [];
  });
}

function buildCsp(root: string): string {
  const hashes = new Set<string>();
  const inlineScript = /<script(?![^>]*\bsrc=)[^>]*>([\s\S]*?)<\/script>/gi;
  for (const file of htmlFiles(root)) {
    const html = readFileSync(file, "utf8");
    for (const match of html.matchAll(inlineScript)) {
      const body = match[1] ?? "";
      if (body.trim())
        hashes.add(
          `'sha256-${createHash("sha256").update(body).digest("base64")}'`,
        );
    }
  }

  return [
    "default-src 'self'",
    // 'wasm-unsafe-eval' lets the chat encryption (WebAssembly) start; it does not allow eval().
    `script-src 'self' 'wasm-unsafe-eval' ${[...hashes].join(" ")}`.trim(),
    // React Native Web injects its styles at runtime.
    "style-src 'self' 'unsafe-inline'",
    "img-src 'self' data: blob:",
    "font-src 'self' data:",
    "connect-src 'self' blob:",
    "media-src 'self' blob:",
    "manifest-src 'self'",
    "worker-src 'self'",
    "object-src 'none'",
    "base-uri 'none'",
    "form-action 'self'",
    "frame-ancestors 'none'",
  ].join("; ");
}
