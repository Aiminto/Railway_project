import type { Db } from "mongodb";

/**
 * Idempotent index creation — run once at boot (and safe to re-run).
 * Mirrors docs/domain-model.v2.md §6. The partial unique index on ACTIVE
 * seat claims is INV-1, the product's core guarantee: create it, never drop it.
 */
export async function ensureIndexes(db: Db): Promise<void> {
  await Promise.all([
    db.collection("stations").createIndex({ code: 1 }, { unique: true, name: "uq_station_code" }),

    db.collection("trains").createIndex({ trainNo: 1 }, { unique: true, name: "uq_train_no" }),

    db
      .collection("schedules")
      .createIndex(
        { originCode: 1, destinationCode: 1, journeyDate: 1 },
        { name: "ix_schedule_search" },
      ),
    db
      .collection("schedules")
      .createIndex({ trainId: 1, journeyDate: 1 }, { name: "ix_schedule_train_date" }),

    db.collection("bookings").createIndex({ pnr: 1 }, { unique: true, name: "uq_booking_pnr" }),
    db
      .collection("bookings")
      .createIndex({ idempotencyKey: 1 }, { unique: true, name: "uq_booking_idem" }),
    db
      .collection("bookings")
      .createIndex({ userId: 1, createdAt: -1 }, { name: "ix_booking_user_history" }),

    // INV-1 — one ACTIVE claim per seat per run. Database-enforced (INV-9/NFR-09).
    db.collection("seat_claims").createIndex(
      { scheduleId: 1, journeyDate: 1, carriage: 1, seatNo: 1 },
      {
        unique: true,
        name: "uq_active_seat_claim",
        partialFilterExpression: { status: "ACTIVE" },
      },
    ),
    db.collection("seat_claims").createIndex({ bookingId: 1 }, { name: "ix_claim_booking" }),

    db
      .collection("payments")
      .createIndex({ idempotencyKey: 1 }, { unique: true, name: "uq_payment_idem" }),
    db
      .collection("payments")
      .createIndex({ providerEventId: 1 }, { unique: true, sparse: true, name: "uq_payment_event" }),
    db.collection("payments").createIndex({ bookingId: 1 }, { name: "ix_payment_booking" }),

    db
      .collection("outbox_messages")
      .createIndex(
        { processedAt: 1, occurredAt: 1 },
        { name: "ix_outbox_pending", partialFilterExpression: { processedAt: null } },
      ),

    db.collection("audit_logs").createIndex({ actorId: 1, at: -1 }, { name: "ix_audit_actor" }),
    db.collection("audit_logs").createIndex({ action: 1, at: -1 }, { name: "ix_audit_action" }),
  ]);
}
