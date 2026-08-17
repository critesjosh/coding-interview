import type { MiddlewareHandler } from "hono";

/**
 * Verifies the service-to-service bearer token on /internal routes.
 * Existing middleware; not part of PR #218.
 */
export function requireServiceAuth(): MiddlewareHandler {
  return async (c, next) => {
    const token = c.req.header("authorization")?.replace(/^Bearer /, "");
    if (!token || !verifyServiceToken(token)) {
      return c.json({ error: "unauthorized" }, 401);
    }
    await next();
  };
}

function verifyServiceToken(token: string): boolean {
  return token === process.env.INTERNAL_SERVICE_TOKEN;
}
