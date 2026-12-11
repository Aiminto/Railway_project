import 'reflect-metadata';
import { config as loadDotenv } from 'dotenv';
import { existsSync } from 'node:fs';
import { resolve } from 'node:path';

// Load .env BEFORE anything reads process.env (env.ts parses once and caches).
const envFile = resolve(process.cwd(), '.env');
if (existsSync(envFile)) loadDotenv({ path: envFile });

import { ValidationPipe, Logger } from '@nestjs/common';
import { NestFactory } from '@nestjs/core';
import { loadEnv } from './shared/config/env';
import { AppModule } from './app.module';

async function bootstrap(): Promise<void> {
  const env = loadEnv(); // throws fast on missing/invalid configuration

  const app = await NestFactory.create(AppModule, { logger: ['error', 'warn', 'log'] });

  app.useGlobalPipes(
    new ValidationPipe({
      whitelist: true, // strip unknown fields instead of echoing them back
      forbidNonWhitelisted: true,
      transform: true,
      transformOptions: { enableImplicitConversion: false },
    }),
  );

  app.enableShutdownHooks();
  app.setGlobalPrefix('api/v1'); // matches api/openapi.yaml servers[0].url

  await app.listen(env.port);
  new Logger('Bootstrap').log(`API listening on :${env.port} (${env.nodeEnv})`);
}

bootstrap().catch((err: unknown) => {
  // Fail fast and loudly: a half-started API is worse than no API.
  console.error('Fatal startup error:', err);
  process.exit(1);
});
