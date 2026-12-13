import type { NextFunction, Request, RequestHandler, Response } from "express";
import { forbidden, notFound, unauthorized } from "../kernel/errors";
import { isRole, type Role, type SessionVerifier } from "../../modules/auth/session";

/**
 * Resolve the session once per request. Default-deny: no session ⇒ 401.
 */
export function requireAuth(verify: SessionVerifier): RequestHandler {
  return async (req: Request, _res: Response, next: NextFunction): Promise<void> => {
    try {
      const user = await verify.verify(req);
      if (!user) {
        next(unauthorized());
        return;
      }
      req.user = user;
      next();
    } catch (error) {
      next(error);
    }
  };
}

/**
 * Role gate. Runs after `requireAuth`; an absent user, a malformed role, or a
 * role outside the allowlist is denied (INV-9 — fail closed).
 */
export function requireRole(...roles: Role[]): RequestHandler {
  return (req: Request, _res: Response, next: NextFunction): void => {
    const user = req.user;
    if (!user) {
      next(unauthorized());
      return;
    }
    if (!isRole(user.role) || !roles.includes(user.role)) {
      next(forbidden());
      return;
    }
    next();
  };
}

/**
 * Ownership rule (INV-6): a miss must look identical whether the record is
 * missing or belongs to someone else — always 404, never 403.
 * Prefer pushing the predicate into the query; this is the guard for the
 * in-memory check.
 */
export function ownsOr404(ownerId: string | undefined, actorId: string): void {
  if (ownerId !== actorId) {
    throw notFound("Not found");
  }
}
