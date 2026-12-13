import { createApp } from "./app";
import { createContainer } from "./container";
import { ensureIndexes } from "./shared/db/indexes";

async function main(): Promise<void> {
  const container = createContainer();

  await container.db.connect();
  await ensureIndexes(container.db.db);

  const app = createApp({
    env: container.env,
    ping: () => container.db.ping(),
    sessionVerifier: container.sessionVerifier,
  });

  const server = app.listen(container.env.PORT, () => {
    console.log(`api-v2 listening on :${container.env.PORT} (${container.env.NODE_ENV})`);
  });

  const shutdown = (signal: string): void => {
    console.log(`${signal} received — shutting down`);
    server.close(() => {
      void container.db.close().finally(() => process.exit(0));
    });
    // Do not hang forever on a stuck keep-alive connection.
    setTimeout(() => process.exit(1), 10_000).unref();
  };

  process.on("SIGTERM", () => shutdown("SIGTERM"));
  process.on("SIGINT", () => shutdown("SIGINT"));
}

main().catch((error: unknown) => {
  console.error("fatal startup error", error);
  process.exit(1);
});
