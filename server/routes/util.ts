import type { Request, RequestHandler } from "express";

/** Express 4 doesn't catch rejected promises; turn them into a 500 instead of a crash. */
export function route(handler: RequestHandler): RequestHandler {
  return (req, res, next) => {
    Promise.resolve(handler(req, res, next)).catch((err: unknown) => {
      console.error(`[api] ${req.method} ${req.path} failed:`, err);
      if (!res.headersSent) res.status(500).json({ error: "Internal error" });
    });
  };
}

/** Signed-in user, from the header the Databricks Apps proxy adds. */
export function userEmail(req: Request): string {
  return req.header("x-forwarded-email") ?? "local-dev@example.com";
}
