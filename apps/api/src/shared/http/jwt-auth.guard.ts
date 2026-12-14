import { CanActivate, ExecutionContext, Inject, Injectable } from '@nestjs/common';
import { createParamDecorator } from '@nestjs/common';
import type { Request } from 'express';
import jwt from 'jsonwebtoken';
import { UnauthorizedError } from '../kernel/errors.ts';

/** Injected by BookingModule from loadEnv().jwtSecret. */
export const JWT_SECRET = Symbol('JWT_SECRET');

export interface AuthUser {
  sub: string;
  role: 'PASSENGER' | 'OPERATOR' | 'ADMIN';
}

interface AccessTokenClaims {
  sub: string;
  role: AuthUser['role'];
  exp?: number;
}

/**
 * Bearer access-token verification (ADR-006: 10-minute JWT).
 *
 * Transport-level only: it proves *who* the caller is. Object-level
 * ownership (INV-G04 / BR-31) is enforced in the use case — this guard
 * never decides whether a caller may read a given booking.
 *
 * Temporary home: when the identity module lands (backend roadmap
 * Phase 2) this guard moves to identity/interface/guards and the booking
 * module imports it across the module boundary (ADR-001).
 */
@Injectable()
export class JwtAuthGuard implements CanActivate {
  constructor(@Inject(JWT_SECRET) private readonly secret: string) {}

  canActivate(context: ExecutionContext): boolean {
    const req = context.switchToHttp().getRequest<Request>();
    const header = req.headers.authorization;
    if (!header || !header.startsWith('Bearer ')) {
      throw new UnauthorizedError('Missing access token.');
    }
    const token = header.slice('Bearer '.length).trim();
    let claims: AccessTokenClaims;
    try {
      claims = jwt.verify(token, this.secret, { algorithms: ['HS256'] }) as AccessTokenClaims;
    } catch {
      // Covers expiry, signature failure and algorithm downgrade attempts.
      throw new UnauthorizedError('Access token has expired.');
    }
    if (!claims.sub || !claims.role) {
      throw new UnauthorizedError('Access token is missing required claims.');
    }
    (req as Request & { user: AuthUser }).user = { sub: claims.sub, role: claims.role };
    return true;
  }
}

/** Parameter decorator: the authenticated principal set by JwtAuthGuard. */
export const CurrentUser = createParamDecorator(
  (_data: unknown, context: ExecutionContext): AuthUser => {
    const req = context.switchToHttp().getRequest<Request & { user?: AuthUser }>();
    if (!req.user) throw new UnauthorizedError('Missing access token.');
    return req.user;
  },
);
