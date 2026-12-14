import { ArgumentsHost, Catch, ExceptionFilter, HttpException, Logger } from '@nestjs/common';
import type { Response } from 'express';
import { randomUUID } from 'node:crypto';
import { AppError, ErrorCode, RateLimitedError } from '../kernel/errors.ts';

const STATUS_DEFAULTS: Record<number, ErrorCode> = {
  400: 'VALIDATION_FAILED',
  401: 'UNAUTHENTICATED',
  403: 'FORBIDDEN',
  404: 'BOOKING_NOT_FOUND',
  409: 'ILLEGAL_TRANSITION',
  422: 'FARE_RULE_VIOLATION',
  429: 'RATE_LIMITED',
  502: 'GATEWAY_ERROR',
  500: 'INTERNAL_ERROR',
};

interface ValidationIssue {
  property: string;
  constraints?: Record<string, string>;
}

function detailsFromValidation(body: unknown): { message: string; details?: { field: string; issue: string }[] } {
  const raw = (body as { message?: unknown })?.message;
  if (typeof raw === 'string') return { message: raw };
  if (Array.isArray(raw)) {
    const details = raw
      .filter((i): i is ValidationIssue => typeof i === 'object' && i !== null && 'property' in i)
      .map((i) => ({
        field: i.property,
        issue: i.constraints ? Object.values(i.constraints).join('; ') : 'is invalid',
      }));
    return { message: 'One or more fields are invalid.', details: details.length ? details : undefined };
  }
  return { message: 'One or more fields are invalid.' };
}

function isErrorCode(v: unknown): v is ErrorCode {
  return typeof v === 'string' && (Object.values(STATUS_DEFAULTS).includes(v as ErrorCode) || v === 'TRAIN_NOT_FOUND' || v === 'STATION_NOT_FOUND');
}

/**
 * Renders every thrown value as the standard error envelope
 * (api/openapi.yaml ErrorEnvelope). Unexpected errors are logged with the
 * correlation id and returned as a generic INTERNAL_ERROR — stack traces
 * and SQLSTATEs never reach the client (security-review A05).
 */
@Catch()
export class ErrorFilter implements ExceptionFilter {
  private readonly logger = new Logger(ErrorFilter.name);

  catch(exception: unknown, host: ArgumentsHost): void {
    const ctx = host.switchToHttp();
    const res = ctx.getResponse<Response>();
    const correlationId =
      (res.getHeader('X-Correlation-Id') as string | undefined) ?? randomUUID();

    let status: number;
    let code: ErrorCode;
    let message: string;
    let details: { field: string; issue: string }[] | undefined;
    let retryAfterSec: number | undefined;

    if (exception instanceof AppError) {
      status = exception.status;
      code = exception.code;
      message = exception.message;
      details = exception.details;
      retryAfterSec = exception instanceof RateLimitedError ? exception.retryAfterSec : undefined;
    } else if (exception instanceof HttpException) {
      status = exception.getStatus();
      const body = exception.getResponse();
      const bodyObj = typeof body === 'object' ? (body as Record<string, unknown>) : { message: String(body) };
      if (status === 400) {
        const mapped = detailsFromValidation(bodyObj);
        code = 'VALIDATION_FAILED';
        message = mapped.message;
        details = mapped.details;
      } else if (isErrorCode(bodyObj.code)) {
        code = bodyObj.code;
        message = typeof bodyObj.message === 'string' ? bodyObj.message : exception.message;
      } else {
        code = STATUS_DEFAULTS[status] ?? 'INTERNAL_ERROR';
        message = typeof bodyObj.message === 'string' ? bodyObj.message : exception.message;
      }
    } else {
      status = 500;
      code = 'INTERNAL_ERROR';
      message = 'Something went wrong. Quote correlationId to support.';
      this.logger.error(
        `Unhandled exception [${correlationId}]`,
        exception instanceof Error ? exception.stack : String(exception),
      );
    }

    if (retryAfterSec !== undefined) res.setHeader('Retry-After', String(retryAfterSec));
    res.setHeader('X-Correlation-Id', correlationId);

    const error: Record<string, unknown> = { code, message };
    if (details && details.length > 0) error.details = details;

    res.status(status).json({ error });
  }
}
