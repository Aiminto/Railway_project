import type { Response } from "express";
import type { ErrorCode, ErrorDetail } from "../kernel/errors";

/** Wire shape for every error response. */
export type ErrorBody = {
  error: {
    code: ErrorCode;
    message: string;
    details?: ErrorDetail[];
  };
};

/** Wrap a success payload: `{ data: T }`. */
export function sendData<T>(res: Response, data: T, status = 200): void {
  res.status(status).json({ data });
}

export function sendError(
  res: Response,
  status: number,
  code: ErrorCode,
  message: string,
  details?: ErrorDetail[],
): void {
  const body: ErrorBody = { error: { code, message } };
  if (details && details.length > 0) body.error.details = details;
  res.status(status).json(body);
}
