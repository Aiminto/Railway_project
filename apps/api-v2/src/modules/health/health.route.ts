import { Router } from "express";
import { sendData } from "../../shared/http/envelope";

export type HealthDeps = {
  ping: () => Promise<void>;
};

/**
 * Liveness needs nothing; readiness proves the database is reachable.
 * Public routes — no auth (they are health probes, not data).
 */
export function createHealthRouter(deps: HealthDeps): Router {
  const router = Router();

  router.get("/api/health", (_req, res) => {
    sendData(res, { status: "ok" });
  });

  router.get("/api/ready", async (_req, res, next) => {
    try {
      await deps.ping();
      sendData(res, { status: "ready" });
    } catch (error) {
      next(error);
    }
  });

  return router;
}
