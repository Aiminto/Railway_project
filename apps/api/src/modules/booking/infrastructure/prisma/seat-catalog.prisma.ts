import { Injectable } from '@nestjs/common';
import { PrismaService } from '../../../../shared/prisma/prisma.service.ts';
import { SeatCandidate, SeatRef, TravelClass } from '../../domain/seat-claim.ts';
import { SeatCatalog } from '../../domain/ports.ts';

/**
 * Reads of "what can be claimed" (domain-model §1.4).
 *
 * Every method is an **advisory pre-check**: concurrency.md §5.1 Phase 1
 * runs these without a transaction so failures are cheap and the response
 * is friendly. They never decide correctness — `uq_active_seat_claim` does.
 */
@Injectable()
export class PrismaSeatCatalog implements SeatCatalog {
  constructor(private readonly prisma: PrismaService) {}

  async seatExists(
    scheduleId: string,
    carriage: string,
    seatNo: string,
  ): Promise<{ travelClass: TravelClass; sellable: boolean } | null> {
    const rows = await this.prisma.$queryRaw<{ travel_class: TravelClass; sellable: boolean }[]>`
      SELECT travel_class, sellable
        FROM seat_maps
       WHERE schedule_id = ${scheduleId}::uuid
         AND carriage = ${carriage}
         AND seat_no = ${seatNo}
    `;
    if (rows.length === 0) return null;
    return { travelClass: rows[0].travel_class, sellable: rows[0].sellable };
  }

  async findFreeSeats(scheduleId: string, journeyDate: string, limit: number): Promise<SeatCandidate[]> {
    // Deterministic order so two concurrent auto-assigns pick the same seat
    // and one loses cleanly at the unique index instead of both "winning".
    const rows = await this.prisma.$queryRaw<
      { carriage: string; seat_no: string; travel_class: TravelClass; features: unknown }[]
    >`
      SELECT sm.carriage, sm.seat_no, sm.travel_class, sm.features
        FROM seat_maps sm
       WHERE sm.schedule_id = ${scheduleId}::uuid
         AND sm.sellable
         AND NOT EXISTS (
             SELECT 1 FROM seat_claims sc
              WHERE sc.schedule_id = sm.schedule_id
                AND sc.journey_date = ${journeyDate}::date
                AND sc.carriage      = sm.carriage
                AND sc.seat_no       = sm.seat_no
                AND sc.status        = 'ACTIVE'
         )
       ORDER BY sm.carriage, sm.seat_no
       LIMIT ${limit}
    `;
    return rows.map((r) => ({
      carriage: r.carriage,
      seatNo: r.seat_no,
      travelClass: r.travel_class,
      features: toFeatures(r.features),
    }));
  }

  async countFreeInClass(
    scheduleId: string,
    journeyDate: string,
    travelClass: TravelClass,
  ): Promise<number> {
    const rows = await this.prisma.$queryRaw<{ n: bigint }[]>`
      SELECT count(*)::bigint AS n
        FROM seat_maps sm
       WHERE sm.schedule_id = ${scheduleId}::uuid
         AND sm.travel_class = ${travelClass}::travel_class
         AND sm.sellable
         AND NOT EXISTS (
             SELECT 1 FROM seat_claims sc
              WHERE sc.schedule_id = sm.schedule_id
                AND sc.journey_date = ${journeyDate}::date
                AND sc.carriage      = sm.carriage
                AND sc.seat_no       = sm.seat_no
                AND sc.status        = 'ACTIVE'
         )
    `;
    return Number(rows[0]?.n ?? 0n);
  }
}

/** `features` is `jsonb` — a list of strings, but tolerate an object form. */
function toFeatures(raw: unknown): string[] {
  if (Array.isArray(raw)) return raw.filter((f): f is string => typeof f === 'string');
  if (raw && typeof raw === 'object') {
    return Object.entries(raw as Record<string, unknown>)
      .filter(([, v]) => v === true)
      .map(([k]) => k);
  }
  return [];
}

/** Convenience for callers that already hold a resolved SeatRef. */
export function seatLabel(ref: SeatRef): string {
  return `${ref.carriage}-${ref.seatNo}`;
}
