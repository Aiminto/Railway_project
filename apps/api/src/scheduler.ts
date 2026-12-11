import 'reflect-metadata';
import { config as loadDotenv } from 'dotenv';
import { existsSync } from 'node:fs';
import { resolve } from 'node:path';

// Same image, second command (ADR-001): the scheduler shares the API module
// graph but only drives the use cases — it never binds an HTTP port.
const envFile = resolve(process.cwd(), '.env');
if (existsSync(envFile)) loadDotenv({ path: envFile });

import { Logger } from '@nestjs/common';
import { NestFactory } from '@nestjs/core';
import { loadEnv } from './shared/config/env';
import { AppModule } from './app.module';
import { ExpireBookings } from './modules/booking/application/expire-bookings';

async function bootstrap(): Promise<void> {
  loadEnv();

  const app = await NestFactory.createApplicationContext(AppModule);
  const expire = app.get(ExpireBookings, { strict: false });
  const logger = new Logger('Scheduler');

  // The BookingModule already runs an in-process sweep; this entrypoint exists
  // for deployments that scale the API to zero and run the scheduler alone.
  const timer = setInterval(() => {
    void expire
      .execute()
      .then((r) => {
        if (r.expired.length > 0) logger.log(`expired ${r.expired.length} booking(s)`);
      })
      .catch((err: unknown) => logger.error('sweep failed', err instanceof Error ? err.stack : String(err)));
  }, 15_000);
  timer.unref?.();

  logger.log('Scheduler started');
  await app.init();
}

bootstrap().catch((err: unknown) => {
  console.error('Fatal scheduler error:', err);
  process.exit(1);
});
