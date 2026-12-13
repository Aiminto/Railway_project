import type { NextFunction, Request, RequestHandler, Response } from "express";
import type { ZodType } from "zod";
import { badRequest } from "../kernel/errors";

type Schemas = {
  body?: ZodType;
  query?: ZodType;
  params?: ZodType;
};

/**
 * Validate the request with Zod. Parsed (and coerced) values are stored on
 * `req.valid` — read them back with `getValid<T>(req, key)`.
 */
export function validate(schemas: Schemas): RequestHandler {
  return (req: Request, _res: Response, next: NextFunction): void => {
    try {
      const valid: NonNullable<Request["valid"]> = {};
      if (schemas.body) valid.body = parse(schemas.body, req.body, "body");
      if (schemas.query) valid.query = parse(schemas.query, req.query, "query");
      if (schemas.params) valid.params = parse(schemas.params, req.params, "params");
      req.valid = valid;
      next();
    } catch (error) {
      next(error);
    }
  };
}

function parse(schema: ZodType, value: unknown, where: string): unknown {
  const result = schema.safeParse(value ?? {});
  if (!result.success) {
    const details = result.error.issues.map((issue) => ({
      field: [where, ...issue.path.map(String)].join("."),
      issue: issue.message,
    }));
    throw badRequest("Validation failed", details);
  }
  return result.data;
}

/** Strongly-typed accessor for a value validated by `validate()`. */
export function getValid<T>(req: Request, key: "body" | "query" | "params"): T {
  const value = req.valid?.[key];
  if (value === undefined) {
    // Programming error: route is missing its validate() middleware.
    throw badRequest(`No validated ${key} on request`);
  }
  return value as T;
}
