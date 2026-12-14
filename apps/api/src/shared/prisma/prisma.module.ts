import { Global, Module } from '@nestjs/common';
import { PrismaService } from './prisma.service.ts';

/**
 * Global Prisma provider. PrismaClient is the only door to PostgreSQL for
 * application code; raw SQL is localized to repositories (ADR-009).
 */
@Global()
@Module({
  providers: [PrismaService],
  exports: [PrismaService],
})
export class PrismaModule {}
