import { useCallback, useEffect, useRef, useState } from "react";
import { Link, Navigate, useNavigate, useParams, useSearchParams } from "react-router-dom";
import { api } from "@/api/client";
import { ApiError, type PassengerInput, type ScheduleDetail } from "@/api/types";
import { dayLabel, money } from "@/lib/format";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import { ErrorBanner } from "@/components/features/ErrorBanner";
import { JourneyStepper } from "@/components/features/JourneyStepper";
import { PassengerForm } from "@/components/features/PassengerForm";
import { SeatChart } from "@/components/features/SeatChart";

type State =
  | { kind: "loading" }
  | { kind: "error"; message: string; retryable: boolean }
  | { kind: "ready"; schedule: ScheduleDetail };

export function RunPage() {
  const { scheduleId = "" } = useParams();
  const navigate = useNavigate();
  const [params] = useSearchParams();
  const passengers = Math.min(6, Math.max(1, Number(params.get("passengers") ?? "1") || 1));

  const [state, setState] = useState<State>({ kind: "loading" });
  const [selected, setSelected] = useState<string[]>([]);
  const [inputs, setInputs] = useState<PassengerInput[]>(() =>
    Array.from({ length: passengers }, () => ({ fullName: "", age: undefined })),
  );
  const [formError, setFormError] = useState<string | null>(null);
  const [reserving, setReserving] = useState(false);
  /** One key per attempt: retries must replay, never double-book. */
  const idempotencyKey = useRef<string | null>(null);

  const load = useCallback(() => {
    let cancelled = false;
    setState({ kind: "loading" });
    api
      .getSchedule(scheduleId)
      .then((schedule) => !cancelled && setState({ kind: "ready", schedule }))
      .catch((e: unknown) => {
        if (cancelled) return;
        const notFound = e instanceof ApiError && e.code === "NOT_FOUND";
        setState({
          kind: "error",
          message: notFound
            ? "That run no longer exists — pick it again from search."
            : e instanceof ApiError
              ? e.message
              : "Couldn't load this run.",
          retryable: !notFound,
        });
      });
    return () => {
      cancelled = true;
    };
  }, [scheduleId]);

  useEffect(() => load(), [load]);

  useEffect(() => {
    setInputs((prev) =>
      Array.from({ length: passengers }, (_, i) => prev[i] ?? { fullName: "", age: undefined }),
    );
  }, [passengers]);

  if (!scheduleId) return <Navigate to="/" replace />;

  function toggle(seatId: string) {
    setFormError(null);
    setSelected((prev) =>
      prev.includes(seatId) ? prev.filter((s) => s !== seatId) : [...prev, seatId],
    );
  }

  function namesValid(): boolean {
    const bad = inputs.findIndex((p) => p.fullName.trim().length < 2);
    if (bad >= 0) {
      setFormError(`Passenger ${bad + 1} needs a full name.`);
      return false;
    }
    return true;
  }

  async function reserve(autoAssign: boolean) {
    if (!namesValid()) return;
    if (!autoAssign && selected.length !== passengers) {
      setFormError(
        selected.length < passengers
          ? `Pick ${passengers - selected.length} more ${
              passengers - selected.length === 1 ? "seat" : "seats"
            }.`
          : "Too many seats selected — deselect one.",
      );
      return;
    }
    setFormError(null);
    setReserving(true);
    try {
      const created = await api.createBooking(
        {
          scheduleId,
          passengers: inputs.map((p) => ({
            fullName: p.fullName.trim(),
            ...(p.age !== undefined && p.age !== null && Number.isFinite(p.age)
              ? { age: Number(p.age) }
              : {}),
          })),
          ...(autoAssign ? { autoAssign: true } : { seats: selected.map((seatId) => ({ seatId })) }),
        },
        idempotencyKey.current ?? (idempotencyKey.current = crypto.randomUUID()),
      );
      navigate(`/booking/${created.pnr}`);
    } catch (e) {
      if (e instanceof ApiError && e.code === "SEAT_UNAVAILABLE") {
        setFormError(e.message);
        setSelected([]);
        load();
      } else if (e instanceof ApiError && e.code === "UNAUTHENTICATED") {
        setFormError("Sign in to book — this build runs on a dev session stub.");
      } else {
        setFormError(e instanceof ApiError ? e.message : "Booking didn't go through. Try again.");
      }
    } finally {
      setReserving(false);
    }
  }

  const ready = state.kind === "ready";
  const schedule = ready ? state.schedule : null;
  const fareMinor = schedule?.fareMinor ?? 0;
  const total = fareMinor * passengers;

  return (
    <div className="mx-auto max-w-5xl px-4 pb-16 pt-6">
      <JourneyStepper steps={["Find trains", "Seats", "Pay"]} current={1} />

      <header className="mt-6 flex flex-wrap items-baseline justify-between gap-x-6 gap-y-2 border-b pb-4">
        <div>
          <h1 className="text-2xl font-semibold tracking-tight text-slate-900 md:text-3xl">
            {schedule ? `${schedule.originCode} → ${schedule.destinationCode}` : "Loading run…"}
          </h1>
          {schedule && (
            <p className="mt-1 text-sm text-slate-600">
              <span className="font-mono text-xs text-slate-500">{schedule.trainNo}</span>{" "}
              <span>{schedule.trainName}</span>
              <span className="ml-3 text-slate-500">{dayLabel(schedule.journeyDate)}</span>
            </p>
          )}
        </div>
        {schedule && (
          <div className="text-right">
            <div className="font-mono text-xl font-medium tabular-nums text-slate-900">
              {money(fareMinor, schedule.currency)}
            </div>
            <div className="mt-0.5 font-mono text-[11px] text-slate-500">per seat</div>
          </div>
        )}
      </header>

      {state.kind === "error" && (
        <ErrorBanner
          className="mt-6"
          action={
            state.retryable ? (
              <Button variant="outline" size="sm" onClick={() => load()}>
                Try again
              </Button>
            ) : (
              <Button variant="outline" size="sm" asChild>
                <Link to="/">Back to search</Link>
              </Button>
            )
          }
        >
          {state.message}
        </ErrorBanner>
      )}

      {state.kind === "loading" && (
        <div role="status" aria-label="Loading the carriage chart" className="mt-6 grid gap-8 md:grid-cols-[1fr_20rem]">
          <Skeleton className="h-72 rounded-lg" />
          <Skeleton className="h-80 rounded-lg" />
        </div>
      )}

      {ready && schedule && (
        <div className="mt-6 grid gap-8 md:grid-cols-[1fr_20rem]">
          <section aria-label="Seat map">
            <SeatChart seats={schedule.seats} selected={selected} onToggle={toggle} maxSelect={passengers} />
          </section>

          <aside className="self-start md:sticky md:top-4">
            <div className="rounded-lg border bg-card p-4">
              <h2 className="text-sm font-semibold text-slate-900">
                {passengers === 1 ? "Passenger" : `${passengers} passengers`}
              </h2>

              <div className="mt-4">
                <PassengerForm inputs={inputs} selected={selected} onChange={setInputs} />
              </div>

              <div className="mt-4 flex items-baseline justify-between border-t pt-3 text-sm">
                <span className="text-slate-600">
                  {passengers} × {money(fareMinor, schedule.currency)}
                </span>
                <span className="font-mono text-lg font-medium tabular-nums text-slate-900">
                  {money(total, schedule.currency)}
                </span>
              </div>

              {formError && (
                <ErrorBanner className="mt-3">{formError}</ErrorBanner>
              )}

              <Button
                size="lg"
                className="mt-4 h-11 w-full"
                disabled={reserving}
                onClick={() => reserve(false)}
              >
                {reserving ? "Reserving…" : `Reserve ${passengers} ${passengers === 1 ? "seat" : "seats"}`}
              </Button>
              <Button
                variant="outline"
                className="mt-2 h-11 w-full"
                disabled={reserving}
                onClick={() => reserve(true)}
              >
                Assign my seats for me
              </Button>
              <p className="mt-3 text-xs leading-relaxed text-slate-500">
                Reserving holds these seats for 10 minutes. Payment comes next — nothing is charged
                yet.
              </p>
            </div>

            <Button variant="ghost" size="sm" asChild className="mt-3 w-full">
              <Link to="/results">Back to trains</Link>
            </Button>
          </aside>
        </div>
      )}
    </div>
  );
}
