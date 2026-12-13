import type { Request } from "express";

export const ROLES = ["passenger", "operator", "admin"] as const;
export type Role = (typeof ROLES)[number];

export function isRole(value: unknown): value is Role {
  return typeof value === "string" && (ROLES as readonly string[]).includes(value);
}

export type SessionUser = {
  id: string;
  role: Role;
  name?: string;
  email?: string;
};

/**
 * Port for identity. The production implementation will wrap Better Auth's
 * session lookup; everything else depends only on this interface (DIP).
 */
export interface SessionVerifier {
  verify(req: Request): Promise<SessionUser | null>;
}

/**
 * TEMPORARY development verifier — reads `x-dev-user: <id>:<role>`.
 *
 * Returns null in production: with Better Auth not yet wired, the API is
 * fail-closed in prod rather than trusting a spoofable header (INV-9).
 * TODO(Better Auth): replace with an adapter that verifies the session cookie.
 */
export class DevHeaderSessionVerifier implements SessionVerifier {
  constructor(private readonly isProduction: boolean) {}

  async verify(req: Request): Promise<SessionUser | null> {
    if (this.isProduction) return null;

    const raw = req.header("x-dev-user");
    if (!raw) return null;
    const [id, role] = raw.split(":");
    if (!id) return null;
    // Unknown or missing role ⇒ deny (fail closed, never fail open).
    if (!isRole(role)) return null;
    return { id, role };
  }
}
