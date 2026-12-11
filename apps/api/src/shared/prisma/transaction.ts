import { Prisma, PrismaClient } from '@prisma/client';

export type Tx = Prisma.TransactionClient;

/**
 * One local transaction per use case (ADR-005, INV-G01).
 *
 * Session budgets are applied with SET LOCAL (survives PgBouncer
 * transaction pooling — concurrency.md §8.1):
 *   statement_timeout 2s, lock_timeout 500ms for the booking hot path.
 *
 * No network I/O may happen inside `fn` (INV-G02) — gateway calls and
 * Redis writes happen after this resolves.
 */
export async function withTransaction<T>(
  prisma: PrismaClient,
  fn: (tx: Tx) => Promise<T>,
  opts?: { statementTimeout?: string; lockTimeout?: string },
): Promise<T> {
  const statementTimeout = opts?.statementTimeout ?? '2s';
  const lockTimeout = opts?.lockTimeout ?? '500ms';
  return prisma.$transaction(
    async (tx) => {
      // set_config(..., true) == SET LOCAL; PG utility statements do not
      // accept bind parameters, so the function form is used.
      await tx.$queryRaw`SELECT set_config('statement_timeout', ${statementTimeout}, true)`;
      await tx.$queryRaw`SELECT set_config('lock_timeout', ${lockTimeout}, true)`;
      return fn(tx);
    },
    {
      isolationLevel: Prisma.TransactionIsolationLevel.ReadCommitted,
      maxWait: 2_000,
      timeout: 15_000,
    },
  );
}
