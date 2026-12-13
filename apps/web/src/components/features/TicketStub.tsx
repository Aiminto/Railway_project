import { useState } from "react";
import { Check, Copy } from "lucide-react";
import type { Booking, ScheduleDetail } from "@/api/types";
import { dayLabel, hhmm, money } from "@/lib/format";
import { Button } from "@/components/ui/button";
import { HoldCountdown } from "@/components/features/HoldCountdown";
import { StatusBadge } from "@/components/features/StatusBadge";

/**
 * The ticket: journey and passengers on the main body, PNR and status on the
 * stub, split by a perforation. The PNR is copyable; status never rests on the
 * color alone.
 */
export function TicketStub({
  booking,
  schedule,
  onHoldExpired,
}: {
  booking: Booking;
  schedule: ScheduleDetail | null;
  onHoldExpired?: () => void;
}) {
  const [copied, setCopied] = useState(false);
  const confirmed = booking.status === "CONFIRMED" || booking.status === "COMPLETED";
  const expired = booking.status === "EXPIRED";

  async function copyPnr() {
    try {
      await navigator.clipboard.writeText(booking.pnr);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 2000);
    } catch {
      /* clipboard unavailable — the PNR is on screen either way */
    }
  }

  return (
    <article className="overflow-hidden rounded-lg border bg-card">
      <div className="grid md:grid-cols-[1fr_16rem]">
        <div className="p-5 md:p-6">
          <div className="flex flex-wrap items-baseline justify-between gap-x-6 gap-y-1 border-b border-dashed pb-3">
            <h1 className="text-2xl font-semibold tracking-tight text-slate-900 md:text-3xl">
              {schedule ? `${schedule.originCode} → ${schedule.destinationCode}` : booking.scheduleId}
            </h1>
            <span className="font-mono text-sm text-slate-500">{dayLabel(booking.journeyDate)}</span>
          </div>

          <p className="mt-3 text-sm text-slate-600">
            {schedule ? `${schedule.trainNo} ${schedule.trainName}` : "Run detail unavailable"}
            {schedule && (
              <span className="ml-3 font-mono text-xs text-slate-500">
                {hhmm(schedule.departAt)}–{hhmm(schedule.arriveAt)}
              </span>
            )}
          </p>

          <ul className="mt-4 divide-y divide-slate-100">
            {booking.passengers.map((p, i) => (
              <li key={`${p.fullName}-${i}`} className="flex items-baseline justify-between gap-4 py-2 text-sm">
                <span className="text-slate-900">
                  {p.fullName}
                  {p.age !== undefined && <span className="ml-2 text-slate-500">age {p.age}</span>}
                </span>
                <span className="font-mono text-xs text-slate-600">
                  {booking.seats[i] ? `${booking.seats[i].carriage}-${booking.seats[i].seatNo}` : "auto"}
                </span>
              </li>
            ))}
          </ul>

          <div className="mt-4 flex items-baseline justify-between border-t pt-3">
            <span className="text-sm text-slate-600">
              {booking.passengers.length} ×{" "}
              {schedule ? money(schedule.fareMinor, booking.currency) : "—"}
            </span>
            <span className="font-mono text-xl font-medium tabular-nums text-slate-900">
              {money(booking.amountMinor, booking.currency)}
            </span>
          </div>
        </div>

        <div className="relative border-t border-dashed p-5 md:border-t-0 md:border-l">
          {/* perforation notches — only where the divider is vertical */}
          <span aria-hidden className="perf-top hidden md:block" style={{ left: "-8px" }} />
          <span aria-hidden className="perf-bottom hidden md:block" style={{ left: "-8px" }} />

          <div className="flex items-center justify-between gap-2">
            <span className="text-xs font-medium text-slate-500">PNR</span>
            <Button
              variant="ghost"
              size="icon-sm"
              aria-label={copied ? "PNR copied" : "Copy PNR"}
              onClick={copyPnr}
              className="text-slate-500 hover:text-slate-900"
            >
              {copied ? <Check className="text-green-600" /> : <Copy />}
            </Button>
          </div>
          <div className="mt-0.5 font-mono text-2xl font-medium tracking-wider text-slate-900">
            {booking.pnr}
          </div>

          <div className="mt-5 min-h-[5rem]">
            {(confirmed || expired) && (
              <div className="space-y-2">
                <StatusBadge status={booking.status} />
                {confirmed && (
                  <p className="text-xs text-slate-600">
                    A copy of the ticket follows by email.
                  </p>
                )}
                {expired && (
                  <p className="text-xs text-slate-600">The hold lapsed before payment completed.</p>
                )}
              </div>
            )}
            {booking.status === "PENDING" && booking.expiresAt && (
              <HoldCountdown expiresAt={booking.expiresAt} onExpired={onHoldExpired} />
            )}
          </div>
        </div>
      </div>
    </article>
  );
}
