import { describe, expect, it } from "vitest";
import { ZodError } from "zod";
import type { Request, Response } from "express";
import { errorHandler, notFoundHandler } from "../../src/shared/http/error-handler";
import { AppError, forbidden } from "../../src/shared/kernel/errors";

type FakeRes = {
  headersSent: boolean;
  statusCode?: number;
  body?: unknown;
  status(code: number): FakeRes;
  json(payload: unknown): FakeRes;
};

function fakeRes(): FakeRes {
  const res: FakeRes = {
    headersSent: false,
    status(code: number) {
      res.statusCode = code;
      return res;
    },
    json(payload: unknown) {
      res.body = payload;
      return res;
    },
  };
  return res;
}

const req = { id: "cid-1", method: "GET", path: "/x" } as unknown as Request;
const noop = (): void => undefined;

function run(error: unknown): { status?: number; body?: unknown } {
  const res = fakeRes();
  (errorHandler() as unknown as (...args: unknown[]) => void)(
    error,
    req,
    res as unknown as Response,
    noop,
  );
  return { status: res.statusCode, body: res.body };
}

describe("errorHandler", () => {
  it("maps AppError to its own status and code", () => {
    const { status, body } = run(forbidden("nope"));
    expect(status).toBe(403);
    expect(body).toEqual({ error: { code: "FORBIDDEN", message: "nope" } });
  });

  it("maps ZodError to 400 VALIDATION_FAILED with field details", () => {
    const error = new ZodError([
      {
        path: ["email"],
        message: "Invalid email",
        code: "invalid_type",
        expected: "string",
        received: "undefined",
      },
    ]);
    const { status, body } = run(error);
    expect(status).toBe(400);
    expect(body).toEqual({
      error: {
        code: "VALIDATION_FAILED",
        message: "Validation failed",
        details: [{ field: "email", issue: "Invalid email" }],
      },
    });
  });

  it("maps a seat_claims duplicate key to 409 SEAT_UNAVAILABLE", () => {
    const duplicate = Object.assign(new Error("dup"), {
      code: 11000,
      message:
        "E11000 duplicate key error collection: rail.seat_claims index: uq_active_seat_claim",
      keyPattern: { scheduleId: 1, journeyDate: 1, carriage: 1, seatNo: 1 },
    });
    const { status, body } = run(duplicate);
    expect(status).toBe(409);
    expect(body).toMatchObject({ error: { code: "SEAT_UNAVAILABLE" } });
  });

  it("maps an idempotency-key duplicate to 409 IDEMPOTENCY_KEY_REUSED", () => {
    const duplicate = Object.assign(new Error("dup"), {
      code: 11000,
      message: "E11000 duplicate key error collection: rail.bookings index: uq_booking_idem",
      keyPattern: { idempotencyKey: 1 },
    });
    const { status, body } = run(duplicate);
    expect(status).toBe(409);
    expect(body).toMatchObject({ error: { code: "IDEMPOTENCY_KEY_REUSED" } });
  });

  it("maps malformed JSON to 400", () => {
    const syntax = Object.assign(new SyntaxError("Unexpected token"), { body: {} });
    const { status, body } = run(syntax);
    expect(status).toBe(400);
    expect(body).toMatchObject({ error: { code: "VALIDATION_FAILED" } });
  });

  it("never leaks internals from an unknown error", () => {
    const { status, body } = run(new Error("MongoServerError: connection refused at 10.0.0.5"));
    expect(status).toBe(500);
    expect(body).toEqual({ error: { code: "INTERNAL", message: "Internal server error" } });
    expect(JSON.stringify(body)).not.toContain("10.0.0.5");
  });
});

describe("notFoundHandler", () => {
  it("passes a 404 AppError to next()", () => {
    let captured: unknown;
    (notFoundHandler() as unknown as (...args: unknown[]) => void)(
      req,
      fakeRes() as unknown as Response,
      (error: unknown) => {
        captured = error;
      },
    );
    expect(captured).toBeInstanceOf(AppError);
    expect(captured).toMatchObject({ status: 404, code: "NOT_FOUND" });
  });
});
