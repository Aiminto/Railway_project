import type { NextFunction, Request, RequestHandler, Response } from "express";
import { randomUUID } from "node:crypto";

/** Attach a correlation id: echo the caller's `X-Correlation-Id` or mint one. */
export function correlation(): RequestHandler {
  return (req: Request, res: Response, next: NextFunction): void => {
    const incoming = req.header("x-correlation-id");
    req.id = incoming && incoming.length <= 128 ? incoming : randomUUID();
    res.setHeader("X-Correlation-Id", req.id);
    next();
  };
}
