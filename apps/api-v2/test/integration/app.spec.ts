import { describe, expect, it } from "vitest";
import request from "supertest";
import { createApp } from "../../src/app";
import { loadEnv } from "../../src/config/env";
import { DevHeaderSessionVerifier } from "../../src/modules/auth/session";

const env = loadEnv({ NODE_ENV: "test" });

function appWith(ping: () => Promise<void> = async () => undefined) {
  return createApp({
    env,
    ping,
    sessionVerifier: new DevHeaderSessionVerifier(false),
  });
}

describe("app wiring", () => {
  it("serves the liveness probe", async () => {
    const response = await request(appWith()).get("/api/health");
    expect(response.status).toBe(200);
    expect(response.body).toEqual({ data: { status: "ok" } });
  });

  it("serves readiness when the database answers", async () => {
    const response = await request(appWith()).get("/api/ready");
    expect(response.status).toBe(200);
    expect(response.body).toEqual({ data: { status: "ready" } });
  });

  it("fails readiness with an opaque 500 when the database is down", async () => {
    const response = await request(
      appWith(async () => {
        throw new Error("MongoNetworkError: connect ECONNREFUSED 10.0.0.9");
      }),
    ).get("/api/ready");

    expect(response.status).toBe(500);
    expect(response.body).toEqual({ error: { code: "INTERNAL", message: "Internal server error" } });
    expect(JSON.stringify(response.body)).not.toContain("10.0.0.9");
  });

  it("echoes a caller-supplied correlation id", async () => {
    const response = await request(appWith())
      .get("/api/health")
      .set("X-Correlation-Id", "trace-abc");
    expect(response.headers["x-correlation-id"]).toBe("trace-abc");
  });

  it("mints a correlation id when none is supplied", async () => {
    const response = await request(appWith()).get("/api/health");
    expect(response.headers["x-correlation-id"]).toBeTruthy();
  });

  it("returns the 404 envelope for unknown routes", async () => {
    const response = await request(appWith()).get("/api/nope");
    expect(response.status).toBe(404);
    expect(response.body).toMatchObject({
      error: { code: "NOT_FOUND", message: expect.stringContaining("/api/nope") },
    });
  });

  it("rejects a malformed JSON body with 400", async () => {
    const response = await request(appWith())
      .post("/api/health")
      .set("Content-Type", "application/json")
      .send("{not json");
    expect(response.status).toBe(400);
    expect(response.body).toMatchObject({ error: { code: "VALIDATION_FAILED" } });
  });

  it("does not advertise the framework", async () => {
    const response = await request(appWith()).get("/api/health");
    expect(response.headers["x-powered-by"]).toBeUndefined();
  });
});
