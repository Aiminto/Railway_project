import express, { type Express } from "express";
import cors from "cors";
import { allowedOrigins, type Env } from "./config/env";
import { correlation } from "./shared/http/correlation";
import { errorHandler, notFoundHandler } from "./shared/http/error-handler";
import { createHealthRouter } from "./modules/health/health.route";
import type { SessionVerifier } from "./modules/auth/session";

/** Anything the app needs at wire time. All supplied by the container. */
export type AppDeps = {
  env: Env;
  ping: () => Promise<void>;
  sessionVerifier: SessionVerifier;
};

export function createApp(deps: AppDeps): Express {
  const app = express();

  app.disable("x-powered-by");
  app.use(cors({ origin: allowedOrigins(deps.env), credentials: true }));
  app.use(express.json({ limit: "100kb" }));
  app.use(correlation());

  // --- routes (each module registers its own router) ---
  app.use(createHealthRouter({ ping: deps.ping }));

  // TODO(payment): POST /api/payments/webhook must read the RAW body
  // (express.raw) before signature verification — register it before express.json.

  // --- terminal handlers ---
  app.use(notFoundHandler());
  app.use(errorHandler());

  return app;
}
