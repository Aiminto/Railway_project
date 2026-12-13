import { useCallback, useEffect, useRef, useState } from "react";
import { Link, useNavigate, useParams } from "react-router-dom";
import { api, apiMode } from "@/api/client";
import { ApiError, type Booking, type ScheduleDetail } from "@/api/types";
import { money } from "@/lib/format";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import { ErrorBanner } from "@/components/features/ErrorBanner";
import { JourneyStepper } from "@/components/features/JourneyStepper";
import { TicketStub } from "@/components/features/TicketStub";

type State =
  | { kind: "loading" }
  | { kind: "error"; message: string; notFound: boolean }
  | { kind: "ready"; booking: Booking; schedule: ScheduleDetail | null };

export function BookingPage() {
  const { pnr = "" } = useParams();
  const navigate = useNavigate();
  const [state, setState] = useState<State>({ kind: "loading" });
  const [paying, setPaying] = useState(false);
  const [actionError, setActionError] = useState<string | null>(null);
  const pollRef = useRef<number | null>(null);

  const load = useCallback(() => {
    let cancelled = false;
    api
      .getBooking(pnr)
      .then(async (booking) => {
        if (cancelled) return;
        let schedule: ScheduleDetail | null = null;
        try {
          schedule = await api.getSchedule(booking.scheduleId);
        } catch {
          /* run detail is decoration; the booking itself is the truth */
        }
        if (!cancelled) setState({ kind: "ready", booking, schedule });
      })
      .catch((e: unknown) => {
        if (cancelled) return;
        const notFound = e instanceof ApiError && (e.code === "NOT_FOUND" || e.code === "FORBIDDEN");
        setState({
          kind: "error",
          notFound,
          message: notFound
            ? "No booking with that PNR — check the reference, or open it from your bookings."
            : e instanceof ApiError
              ? e.message
              : "Couldn't load this booking.",
        });
      });
    return () => {
      cancelled = true;
    };
  }, [pnr]);

  useEffect(() => load(), [load]);

  // While PENDING, poll: confirmation arrives from the webhook, never from us.
  useEffect(() => {
    if (state.kind !== "ready" || state.booking.status !== "PENDING") return;
    pollRef.current = window.setInterval(() => load(), 2500);
    return () => {
      if (pollRef.current) window.clearInterval(pollRef.current);
    };
  }, [state, load]);

  async function pay() {
    setActionError(null);
    setPaying(true);
    try {
      const intent = await api.requestPayment(pnr);
      if (apiMode === "http") {
        window.location.href = intent.redirectUrl;
      } else {
        navigate(`/provider-pay/${pnr}`);
      }
    } catch (e) {
      setActionError(
        e instanceof ApiError
          ? e.code === "HOLD_EXPIRED"
            ? "The hold lapsed before payment started."
            : e.message
          : "Payment couldn't start. Try again.",
      );
      if (e instanceof ApiError && e.code === "HOLD_EXPIRED") load();
    } finally {
      setPaying(false);
    }
  }

  if (state.kind === "loading") {
    // Same reasoning as the error branch: no stepper until a booking is proven
    // to exist. The PNR is in the URL, so name it rather than show a blank page.
    return (
      <div className="mx-auto max-w-5xl px-4 pb-16 pt-8">
        <h1 className="text-2xl font-semibold tracking-tight text-slate-900 md:text-3xl">
          Booking <span className="font-mono">{pnr}</span>
        </h1>
        <div role="status" aria-label={`Loading booking ${pnr}`} className="mt-6 space-y-3">
          <Skeleton className="h-56 rounded-lg" />
        </div>
      </div>
    );
  }

  if (state.kind === "error") {
    // Deliberately no JourneyStepper: without a booking there is no journey to
    // show progress through, and "3 Pay" for a PNR that was never found is a lie.
    return (
      <div className="mx-auto max-w-5xl px-4 pb-16 pt-8">
        <h1 className="text-2xl font-semibold tracking-tight text-slate-900 md:text-3xl">
          {state.notFound ? "Booking not found" : "Couldn't load this booking"}
        </h1>
        <ErrorBanner
          className="mt-6"
          action={
            <span className="flex flex-wrap items-center gap-2">
              <Button asChild size="sm" variant="outline">
                <Link to="/bookings">Your bookings</Link>
              </Button>
              <Button asChild size="sm">
                <Link to="/">Back to search</Link>
              </Button>
            </span>
          }
        >
          {state.message}
        </ErrorBanner>
      </div>
    );
  }

  const { booking, schedule } = state;
  const expired = booking.status === "EXPIRED";

  return (
    <div className="mx-auto max-w-5xl px-4 pb-16 pt-6">
      <JourneyStepper steps={["Find trains", "Seats", "Pay"]} current={2} />

      <div className="mt-6">
        <TicketStub booking={booking} schedule={schedule} onHoldExpired={() => load()} />
      </div>

      {booking.status === "PENDING" && (
        <section className="mt-6 max-w-xl">
          <h2 className="text-base font-semibold text-slate-900">
            Pay {money(booking.amountMinor, booking.currency)}
          </h2>
          <p className="mt-1 text-sm leading-relaxed text-slate-600">
            Payment opens on our provider's page. The booking confirms only when the provider tells
            the server — closing this tab keeps the hold alive until it expires.
          </p>
          {actionError && <ErrorBanner className="mt-3">{actionError}</ErrorBanner>}
          <Button size="lg" className="mt-4 h-11 px-6" disabled={paying} onClick={pay}>
            {paying ? "Opening payment…" : `Pay ${money(booking.amountMinor, booking.currency)}`}
          </Button>
        </section>
      )}

      {booking.status === "CONFIRMED" && (
        <section className="mt-6 max-w-xl">
          <h2 className="text-base font-semibold text-slate-900">You're booked</h2>
          <p className="mt-1 text-sm leading-relaxed text-slate-600">
            PNR <span className="font-mono text-slate-900">{booking.pnr}</span> is confirmed. A copy
            of the ticket follows by email.
          </p>
          <Button variant="outline" className="mt-4" asChild>
            <Link to="/">Book another journey</Link>
          </Button>
        </section>
      )}

      {expired && (
        <section className="mt-6 max-w-xl">
          <h2 className="text-base font-semibold text-slate-900">The hold lapsed</h2>
          <p className="mt-1 text-sm leading-relaxed text-slate-600">
            These seats went back to the pool before payment completed — no money was taken. Pick
            them again and the 10 minutes restart.
          </p>
          <Button
            className="mt-4"
            asChild
          >
            <Link
              to={`/run/${encodeURIComponent(booking.scheduleId)}?passengers=${booking.passengers.length}`}
            >
              Choose seats again
            </Link>
          </Button>
        </section>
      )}
    </div>
  );
}
