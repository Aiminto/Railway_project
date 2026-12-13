import { describe, expect, it } from "vitest";
import type { Request, Response } from "express";
import { ownsOr404, requireAuth, requireRole } from "../../src/shared/http/rbac";
import { AppError } from "../../src/shared/kernel/errors";
import {
  DevHeaderSessionVerifier,
  isRole,
  type SessionUser,
  type SessionVerifier,
} from "../../src/modules/auth/session";

const noop = (): void => undefined;

function makeRequest(headers: Record<string, string> = {}, user?: SessionUser): Request {
  return {
    id: "cid",
    user,
    header: (name: string) => headers[name],
  } as unknown as Request;
}

async function run(
  handler: ReturnType<typeof requireAuth>,
  req: Request,
): Promise<{ error?: unknown; user?: SessionUser }> {
  let error: unknown;
  // await the handler itself — it is async, so next() lands in a microtask.
  await (handler as unknown as (
    r: Request,
    s: Response,
    n: (err?: unknown) => void,
  ) => Promise<void>)(req, {} as Response, (err?: unknown) => {
    error = err;
  });
  return { error, user: req.user };
}

const verifier = (user: SessionUser | null): SessionVerifier => ({
  verify: async () => user,
});

describe("requireAuth", () => {
  it("attaches the user when a session resolves", async () => {
    const handler = requireAuth(verifier({ id: "u1", role: "passenger" }));
    const req = makeRequest();
    await run(handler, req);
    expect(req.user).toEqual({ id: "u1", role: "passenger" });
  });

  it("rejects with 401 when there is no session (default-deny)", async () => {
    const handler = requireAuth(verifier(null));
    const req = makeRequest();
    const { error } = await run(handler, req);
    expect(error).toBeInstanceOf(AppError);
    expect(error).toMatchObject({ status: 401, code: "UNAUTHENTICATED" });
  });

  it("propagates verifier failures to the error handler", async () => {
    const handler = requireAuth({
      verify: async () => {
        throw new Error("verifier blew up");
      },
    });
    const { error } = await run(handler, makeRequest());
    expect(error).toBeInstanceOf(Error);
  });
});

describe("requireRole", () => {
  it("allows a listed role", async () => {
    const req = makeRequest({}, { id: "u1", role: "operator" });
    const { error } = await run(requireRole("operator", "admin"), req);
    expect(error).toBeUndefined();
  });

  it("denies a role outside the allowlist with 403", async () => {
    const req = makeRequest({}, { id: "u1", role: "passenger" });
    const { error } = await run(requireRole("operator", "admin"), req);
    expect(error).toMatchObject({ status: 403, code: "FORBIDDEN" });
  });

  it("denies an absent user with 401", async () => {
    const { error } = await run(requireRole("operator"), makeRequest());
    expect(error).toMatchObject({ status: 401, code: "UNAUTHENTICATED" });
  });
});

describe("DevHeaderSessionVerifier", () => {
  const dev = new DevHeaderSessionVerifier(false);
  const prod = new DevHeaderSessionVerifier(true);

  it("parses a well-formed dev header", async () => {
    const user = await dev.verify(makeRequest({ "x-dev-user": "u1:operator" }));
    expect(user).toEqual({ id: "u1", role: "operator" });
  });

  it("fails closed on an unknown role", async () => {
    expect(await dev.verify(makeRequest({ "x-dev-user": "u1:superuser" }))).toBeNull();
  });

  it("fails closed when the header is missing", async () => {
    expect(await dev.verify(makeRequest())).toBeNull();
  });

  it("never trusts the header in production", async () => {
    expect(await prod.verify(makeRequest({ "x-dev-user": "u1:admin" }))).toBeNull();
  });
});

describe("ownsOr404", () => {
  it("throws NOT_FOUND for a foreign record", () => {
    expect(() => ownsOr404("owner-2", "owner-1")).toThrow(
      expect.objectContaining({ status: 404 }),
    );
  });

  it("passes for the owner", () => {
    expect(() => ownsOr404("owner-1", "owner-1")).not.toThrow();
  });
});

describe("isRole", () => {
  it("accepts the three MVP roles", () => {
    expect(isRole("passenger")).toBe(true);
    expect(isRole("operator")).toBe(true);
    expect(isRole("admin")).toBe(true);
  });

  it("rejects anything else", () => {
    expect(isRole("SuperUser")).toBe(false);
    expect(isRole(undefined)).toBe(false);
    expect(isRole(42)).toBe(false);
  });
});
