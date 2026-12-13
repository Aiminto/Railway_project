import { loadEnv, type Env } from "./config/env";
import { MongoDb } from "./shared/db/mongo";
import { DevHeaderSessionVerifier, type SessionVerifier } from "./modules/auth/session";

/**
 * Composition root — the ONLY place that knows concrete implementations.
 * Everything downstream receives its dependencies as constructor/function
 * arguments (manual DI; no framework needed for an app this size).
 */
export type Container = {
  env: Env;
  db: MongoDb;
  sessionVerifier: SessionVerifier;
};

export function createContainer(env: Env = loadEnv()): Container {
  const db = new MongoDb(env.MONGODB_URI, env.MONGODB_DB);
  const sessionVerifier = new DevHeaderSessionVerifier(env.NODE_ENV === "production");

  return { env, db, sessionVerifier };
}
