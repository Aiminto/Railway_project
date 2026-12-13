import { useEffect, useState } from "react";
import { Link, Navigate, useSearchParams } from "react-router-dom";
import { api } from "@/api/client";
import { ApiError, type ScheduleSummary } from "@/api/types";
import { dayLabel } from "@/lib/format";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import { EmptyState } from "@/components/features/EmptyState";
import { ErrorBanner } from "@/components/features/ErrorBanner";
import { ScheduleRow } from "@/components/features/ScheduleRow";
import { SortToggle, type SortOption } from "@/components/features/SortToggle";

type State =
  | { kind: "loading" }
  | { kind: "error"; message: string }
  | { kind: "ready"; results: ScheduleSummary[] };

type Sort = "departAt" | "duration" | "fare";

const SORTS: readonly SortOption<Sort>[] = [
  { value: "departAt", label: "Departure" },
  { value: "duration", label: "Duration" },
  { value: "fare", label: "Fare" },
];

export function ResultsPage() {
  const [params, setParams] = useSearchParams();
  const origin = params.get("origin") ?? "";
  const destination = params.get("destination") ?? "";
  const date = params.get("date") ?? "";
  const passengers = Number(params.get("passengers") ?? "1") || 1;
  const sort = (params.get("sort") ?? "departAt") as Sort;

  const [state, setState] = useState<State>({ kind: "loading" });
  const [reload, setReload] = useState(0);

  useEffect(() => {
    if (!origin || !destination || !date) return;
    let cancelled = false;
    setState({ kind: "loading" });
    api
      .searchSchedules({ origin, destination, date, passengers, sort })
      .then(({ results }) => !cancelled && setState({ kind: "ready", results }))
      .catch((e: unknown) => {
        if (!cancelled) {
          setState({ kind: "error", message: e instanceof ApiError ? e.message : "Search failed." });
        }
      });
    return () => {
      cancelled = true;
    };
  }, [origin, destination, date, passengers, sort, reload]);

  if (!origin || !destination || !date) return <Navigate to="/" replace />;

  function setSort(next: Sort) {
    const nextParams = new URLSearchParams(params);
    nextParams.set("sort", next);
    setParams(nextParams);
  }

  return (
    <div className="mx-auto max-w-5xl px-4 pb-16">
      <header className="flex flex-wrap items-baseline gap-x-6 gap-y-1 border-b py-6">
        <h1 className="text-2xl font-semibold tracking-tight text-slate-900 md:text-3xl">
          {origin} → {destination}
        </h1>
        <span className="font-mono text-sm text-slate-500">{dayLabel(date)}</span>
        <span className="text-sm text-slate-600">
          {passengers} {passengers === 1 ? "passenger" : "passengers"}
        </span>
        <Button variant="ghost" size="sm" asChild className="ml-auto">
          <Link to="/">Change search</Link>
        </Button>
      </header>

      {state.kind === "loading" && (
        <div role="status" aria-label="Searching the timetable" className="pt-6">
          {[0, 1, 2].map((i) => (
            <div key={i} className="flex items-center gap-6 border-b py-5 last:border-0">
              <Skeleton className="h-11 w-24" />
              <Skeleton className="h-11 flex-1" />
              <Skeleton className="hidden h-11 w-36 md:block" />
            </div>
          ))}
        </div>
      )}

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

      {state.kind === "ready" && state.results.length === 0 && (
        <div className="pt-6">
          <EmptyState
            heading={`No trains match ${origin} → ${destination} on ${dayLabel(date)}.`}
            body="Nearby dates often have more availability — try the day before or after."
            action={
              <Button asChild>
                <Link to="/">Change search</Link>
              </Button>
            }
          />
        </div>
      )}

      {state.kind === "ready" && state.results.length > 0 && (
        <>
          <div className="flex flex-wrap items-center justify-between gap-3 pt-6">
            <p className="text-sm text-slate-600" role="status">
              {state.results.length} {state.results.length === 1 ? "train" : "trains"}
            </p>
            <SortToggle label="Sort by" value={sort} options={SORTS} onChange={setSort} />
          </div>

          <ul className="mt-2">
            {state.results.map((r) => (
              <ScheduleRow
                key={r.scheduleId}
                schedule={r}
                origin={origin}
                destination={destination}
                passengers={passengers}
              />
            ))}
          </ul>
        </>
      )}
    </div>
  );
}
