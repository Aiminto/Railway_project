import { Global, Inject, Module, OnModuleDestroy, OnModuleInit } from '@nestjs/common';
import { loadEnv } from '../config/env.ts';
import { RedisService } from './redis.service.ts';

export const REDIS = Symbol('REDIS');

@Global()
@Module({
  providers: [
    {
      provide: REDIS,
      useFactory: () => new RedisService(loadEnv().redisUrl),
    },
  ],
  exports: [REDIS],
})
export class RedisModule implements OnModuleInit, OnModuleDestroy {
  constructor(@Inject(REDIS) private readonly redis: RedisService) {}

  async onModuleInit(): Promise<void> {
    await this.redis.connect(); // best-effort: degraded mode if Redis is down
  }

  async onModuleDestroy(): Promise<void> {
    await this.redis.disconnect();
  }
}
