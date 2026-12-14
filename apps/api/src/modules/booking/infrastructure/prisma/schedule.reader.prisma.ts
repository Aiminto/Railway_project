import { Injectable } from '@nestjs/common';
import { PrismaService } from '../../../../shared/prisma/prisma.service.ts';
import { ScheduleReader, ScheduleRun } from '../../domain/ports.ts';

/**
 * Read side of the schedule module's anti-corruption layer (domain-model
 * §1.5): Booking never reaches into schedule internals, it asks for the one
 * fact it needs — does this run exist, and is `journey_date` bookable?
 *
 * `bookable` is computed from the **database clock** (RC-12), never the
 * application's, so a skewed API instance cannot accept yesterday's train.
 */
@Injectable()
export class PrismaScheduleReader implements ScheduleReader {
  constructor(private readonly prisma: PrismaService) {}

  async findRun(scheduleId: string): Promise<ScheduleRun | null> {
    const rows = await this.prisma.$queryRaw<{ id: string; journey_date: string; bookable: boolean }[]>`
      SELECT s.id,
             to_char(s.journey_date, 'YYYY-MM-DD') AS journey_date,
             (s.journey_date >= current_date)       AS bookable
        FROM schedules s
       WHERE s.id = ${scheduleId}::uuid
    `;
    if (rows.length === 0) return null;
    return {
      id: rows[0].id,
      journeyDate: rows[0].journey_date,
      bookable: rows[0].bookable,
    };
  }
}
