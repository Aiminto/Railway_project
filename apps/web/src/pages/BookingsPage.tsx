import { useEffect, useState } from "react";
import { Link, useSearchParams } from "react-router-dom";
import { api } from "@/api/client";
import { ApiError, type Booking, type ScheduleDetail } from "@/api/types";
import { Button } from "@/components/ui/button";
import {
  BookingList,
  BookingListSkeleton,
  BookingPagination,
  type BookingRowData,
} from "@/components/features/BookingList";
import { EmptyState } from "@/components/features/EmptyState";
import { ErrorBanner } from "@/components/features/ErrorBanner";

/** Small pages keep the per-row run lookup bounded; the contract caps `limit` at 50. */
const PAGE_SIZE = 10;

/** Runs never change once published (no reschedule in scope), so one fetch per run is enough. */
const runCache = new Map<string, ScheduleDetail>();

type State =
  | { kind: "loading" }
  | { kind: "error"; message: string }
  | { kind: "ready"; rows: BookingRowData[]; hasMore: boolean };

/**
 * The contract returns `Booking[]` with no route on it, so each row needs its run.
 * A failed run degrades to a row without a route rather than failing the page.
 */
async function withRuns(bookings: Booking[]): Promise<BookingRowData[]> {
  const ids = [...new Set(bookings.map((b) => b.scheduleId))];
  await Promise.all(
    ids.map(async (id) => {
      if (runCache.has(id)) return;
      try {
        runCache.set(id, await api.getSchedule(id));
      } catch {
        /* the booking is still real without its run detail */
      }
    }),
  );
  return bookings.map((booking) => ({ booking, schedule: runCache.get(booking.scheduleId) ?? null }));
}

export function BookingsPage() {
  const [params, setParams] = useSearchParams();
  const [state, setState] = useState<State>({ kind: "loading" });
  const [reload, setReload] = useState(0);

  // The URL holds the page position, so a hard reload or a shared link lands on the same page.
  const requested = Number.parseInt(params.get("cursor") ?? "0", 10);
  const offset =
    Number.isFinite(requested) && requested > 0 ? Math.floor(requested / PAGE_SIZE) * PAGE_SIZE : 0;
  const page = offset / PAGE_SIZE + 1;

  useEffect(() => {
    let cancelled = false;
    setState({ kind: "loading" });
    (async () => {
      try {
        const raw = await api.listBookings({
          limit: PAGE_SIZE + 1,
          ...(offset > 0 ? { cursor: String(offset) } : {}),
        });
        const rows = await withRuns(raw.slice(0, PAGE_SIZE));
        if (!cancelled) setState({ kind: "ready", rows, hasMore: raw.length > PAGE_SIZE });
      } catch (e) {
        if (!cancelled) {
          setState({
            kind: "error",
            message: e instanceof ApiError ? e.message : "Couldn't load your bookings.",
          });
        }
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [offset, reload]);

  function goTo(next: number) {
    const nextParams = new URLSearchParams(params);
    if (next <= 0) nextParams.delete("cursor");
    else nextParams.set("cursor", String(next));
    setParams(nextParams);
    window.scrollTo(0, 0);
  }

  const empty =
    state.kind === "ready" && state.rows.length === 0 ? (
      <EmptyState
        heading={offset === 0 ? "No bookings yet" : "Nothing on this page"}
        body={
          offset === 0
            ? "When you book a journey, its PNR and fare show up here so you can find it again later."
            : "You have gone past the end of the list."
        }
        action={
          <Button asChild>
            <Link to={offset === 0 ? "/" : "/bookings"}>
              {offset === 0 ? "Find trains" : "Back to first page"}
            </Link>
          </Button>
        }
      />
    ) : null;

  return (
    <div className="mx-auto max-w-5xl px-4 pb-16">
      <div className="border-b border-border py-5">
        <h1 className="text-2xl font-semibold tracking-tight text-foreground sm:text-3xl">
          Your bookings
        </h1>
      </div>

      <div className="mt-6">
        {state.kind === "loading" && <BookingListSkeleton />}

        {state.kind === "error" && (
          <ErrorBanner
            className="mt-6"
            action={
              <Button variant="outline" size="sm" onClick={() => setReload((r) => r + 1)}>
                Try again
              </Button>
            }
          >
            {state.message}
          </ErrorBanner>
        )}

        {empty}

        {state.kind === "ready" && state.rows.length > 0 && (
          <>
            <BookingList rows={state.rows} />
            <BookingPagination
              page={page}
              hasMore={state.hasMore}
              onPrevious={() => goTo(offset - PAGE_SIZE)}
              onNext={() => goTo(offset + PAGE_SIZE)}
            />
          </>
        )}
      </div>
    </div>
  );
}
