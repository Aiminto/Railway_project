import { CallHandler, ExecutionContext, Injectable, NestInterceptor } from '@nestjs/common';
import { randomUUID } from 'node:crypto';
import type { Request, Response } from 'express';
import { Observable, map } from 'rxjs';

const CORRELATION_HEADER = 'x-correlation-id';
const SAFE_ID = /^[A-Za-z0-9._-]{1,128}$/;

/**
 * Echoes `X-Correlation-Id` on every response (api-contract §1) and injects
 * it into the success envelope's `meta.correlationId`. Error responses carry
 * the same header via the exception filter.
 */
@Injectable()
export class CorrelationInterceptor implements NestInterceptor {
  intercept(context: ExecutionContext, next: CallHandler): Observable<unknown> {
    if (context.getType() !== 'http') return next.handle();

    const http = context.switchToHttp();
    const req = http.getRequest<Request>();
    const res = http.getResponse<Response>();

    const incoming = req.headers[CORRELATION_HEADER];
    const id =
      typeof incoming === 'string' && SAFE_ID.test(incoming) ? incoming : randomUUID();

    res.setHeader('X-Correlation-Id', id);

    return next.handle().pipe(
      map((body) => {
        if (body && typeof body === 'object' && !Array.isArray(body) && 'data' in body) {
          const envelope = body as { data: unknown; meta?: Record<string, unknown> };
          return { ...envelope, meta: { correlationId: id, ...(envelope.meta ?? {}) } };
        }
        return body;
      }),
    );
  }
}
