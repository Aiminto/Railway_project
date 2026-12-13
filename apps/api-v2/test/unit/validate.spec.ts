import { describe, expect, it } from "vitest";
import { z } from "zod";
import type { Request, Response } from "express";
import { getValid, validate } from "../../src/shared/http/validate";
import { AppError } from "../../src/shared/kernel/errors";

const noop = (): void => undefined;

function makeRequest(overrides: Partial<Record<string, unknown>> = {}): Request {
  return { body: {}, query: {}, params: {}, ...overrides } as unknown as Request;
}

function runValidate(
  schemas: Parameters<typeof validate>[0],
  req: Request,
): { error?: unknown; valid?: unknown } {
  let error: unknown;
  let valid: unknown;
  (validate(schemas) as unknown as (...args: unknown[]) => void)(
    req,
    {} as Response,
    (err?: unknown) => {
      if (err) error = err;
      else valid = req.valid;
    },
  );
  return { error, valid };
}

describe("validate", () => {
  const schema = z.object({
    email: z.string().email(),
    page: z.coerce.number().int().min(1).default(1),
  });

  it("stores parsed, coerced values on req.valid", () => {
    const req = makeRequest({ body: { email: "a@b.co", page: "3" } });
    const { error, valid } = runValidate({ body: schema }, req);
    expect(error).toBeUndefined();
    expect(valid).toEqual({ body: { email: "a@b.co", page: 3 } });
  });

  it("fails with 400 VALIDATION_FAILED and per-field details", () => {
    const req = makeRequest({ body: { email: "nope", page: 0 } });
    const { error } = runValidate({ body: schema }, req);
    expect(error).toBeInstanceOf(AppError);
    const appError = error as AppError;
    expect(appError.status).toBe(400);
    expect(appError.code).toBe("VALIDATION_FAILED");
    expect(appError.details?.map((d) => d.field)).toEqual(
      expect.arrayContaining(["body.email", "body.page"]),
    );
  });

  it("validates query strings with coercion", () => {
    const req = makeRequest({ query: { email: "a@b.co", page: "2" } });
    const { error, valid } = runValidate({ query: schema }, req);
    expect(error).toBeUndefined();
    expect(valid).toEqual({ query: { email: "a@b.co", page: 2 } });
  });
});

describe("getValid", () => {
  it("returns the validated value", () => {
    const req = makeRequest();
    req.valid = { query: { page: 2 } };
    expect(getValid<{ page: number }>(req, "query")).toEqual({ page: 2 });
  });

  it("throws when the route skipped validate()", () => {
    const req = makeRequest();
    expect(() => getValid(req, "body")).toThrow(AppError);
  });
});
