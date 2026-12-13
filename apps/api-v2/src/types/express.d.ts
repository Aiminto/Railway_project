import type { SessionUser } from "../modules/auth/session";

declare global {
  namespace Express {
    interface Request {
      /** Correlation id — set by `correlation()` middleware. */
      id: string;
      /** Set by `requireAuth`; undefined on public routes. */
      user?: SessionUser;
      /** Zod-parsed values — set by `validate()`, read via `getValid<T>()`. */
      valid?: {
        body?: unknown;
        query?: unknown;
        params?: unknown;
      };
    }
  }
}

export {};
