import { Link } from "react-router-dom";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import { StatusBadge } from "./StatusBadge";
import { dayLabel, money } from "@/lib/format";
import type { Booking, ScheduleDetail } from "@/api/types";

export interface BookingRowData {
  booking: Booking;
  /** Null when the run detail could not be fetched — the booking itself is still real. */
  schedule: ScheduleDetail | null;
}

function Row({ booking, schedule }: BookingRowData) {
  return (
    <li className="border-b border-border last:border-b-0">
      <Link
        to={`/booking/${encodeURIComponent(booking.pnr)}`}
        className="block rounded-lg px-4 py-3.5 transition-colors duration-150 hover:bg-muted focus-visible:outline-2 focus-visible:outline-offset-[-3px] sm:px-5"
      >
        <div className="flex items-start justify-between gap-3">
          <p className="min-w-0 truncate text-base font-semibold tracking-tight text-foreground">
            {schedule
              ? `${schedule.originCode} → ${schedule.destinationCode}`
              : dayLabel(booking.journeyDate)}
          </p>
          <StatusBadge status={booking.status} />
        </div>

        {schedule && (
          <div className="mt-1 flex items-baseline justify-between gap-3">
            <p className="min-w-0 truncate text-sm text-muted-foreground">
              <span className="font-mono text-xs">{schedule.trainNo}</span> {schedule.trainName}
            </p>
            <p className="shrink-0 text-sm text-muted-foreground">{dayLabel(booking.journeyDate)}</p>
          </div>
        )}

        <div className="mt-1.5 flex items-baseline justify-between gap-3">
          <p className="min-w-0 truncate font-mono text-xs text-muted-foreground">
            PNR {booking.pnr}
          </p>
          <p className="shrink-0 text-sm font-semibold tabular-nums text-foreground">
            {money(booking.amountMinor, booking.currency)}
          </p>
        </div>
      </Link>
    </li>
  );
}

export function BookingList({ rows }: { rows: BookingRowData[] }) {
  return (
    <ul className="overflow-hidden rounded-xl border border-border bg-card">
      {rows.map((row) => (
        <Row key={row.booking.pnr} {...row} />
      ))}
    </ul>
  );
}

/** Skeletons match the final row layout — no spinner-only screens (DESIGN.md §8). */
export function BookingListSkeleton() {
  return (
    <div>
      <span role="status" className="sr-only">
        Loading your bookings…
      </span>
      <ul aria-hidden="true" className="overflow-hidden rounded-xl border border-border bg-card">
        {Array.from({ length: 4 }, (_, i) => (
          <li key={i} className="border-b border-border px-4 py-3.5 last:border-b-0 sm:px-5">
            <div className="flex items-start justify-between gap-3">
              <Skeleton className="h-6 w-36" />
              <Skeleton className="h-5 w-24 rounded-full" />
            </div>
            <div className="mt-2 flex items-baseline justify-between gap-3">
              <Skeleton className="h-4 w-48" />
              <Skeleton className="h-4 w-20" />
            </div>
            <div className="mt-2 flex items-baseline justify-between gap-3">
              <Skeleton className="h-3.5 w-32" />
              <Skeleton className="h-4 w-16" />
            </div>
          </li>
        ))}
      </ul>
    </div>
  );
}

export function BookingPagination({
  page,
  hasMore,
  onPrevious,
  onNext,
}: {
  page: number;
  hasMore: boolean;
  onPrevious: () => void;
  onNext: () => void;
}) {
  return (
    <nav aria-label="Booking pages" className="mt-4 flex items-center justify-between gap-4">
      <Button
        type="button"
        variant="outline"
        disabled={page === 1}
        onClick={onPrevious}
        className="h-10 px-4"
      >
        Previous
      </Button>
      <span aria-live="polite" className="font-mono text-xs text-muted-foreground">
        Page {page}
      </span>
      <Button
        type="button"
        variant="outline"
        disabled={!hasMore}
        onClick={onNext}
        className="h-10 px-4"
      >
        Next
      </Button>
    </nav>
  );
}
