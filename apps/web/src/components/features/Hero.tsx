import { Clock, CreditCard, ShieldCheck } from "lucide-react";
import { Button } from "@/components/ui/button";

interface Props {
  origin?: string;
  destination?: string;
  duration?: string;
}

/**
 * Trust row = risk reversal, not borrowed social proof. Every line is a real
 * invariant of the booking contract (settlePayment is the only path to
 * CONFIRMED, holds expire at 10 min, one ACTIVE claim per seat) — so the
 * promise cannot drift from what the backend enforces.
 */
const TRUST = [
  { icon: CreditCard, text: "Nothing charged until payment confirms" },
  { icon: Clock, text: "Seats held 10 minutes while you pay" },
  { icon: ShieldCheck, text: "One seat, one passenger" },
] as const;

export function Hero({ origin = "NDLS", destination = "BCT", duration = "4h 50m" }: Props) {
  /** Both CTAs are wayfinding, not fake submissions — they land you on the real control. */
  function jumpTo(id: string) {
    const target = document.getElementById(id);
    if (!target) return;
    const reduced = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    target.scrollIntoView({ behavior: reduced ? "auto" : "smooth", block: "start" });
    target.querySelector<HTMLElement>("input, button")?.focus({ preventScroll: true });
  }

  return (
    <section aria-labelledby="hero-heading" className="pt-10 md:pt-16">
      <h1
        id="hero-heading"
        className="max-w-3xl text-3xl font-semibold tracking-tight text-balance text-slate-900 md:text-4xl"
      >
        Book railway tickets in minutes
      </h1>
      <p className="mt-4 max-w-xl text-base leading-relaxed text-slate-600 md:text-lg">
        Search routes, compare schedules, and reserve seats effortlessly.
      </p>

      {/*
        The journey drawn as a line — the same vocabulary `ScheduleRow` uses in
        results, so the hero shows the product rather than illustrating it.
        role="img" keeps a screen reader from stumbling over raw station codes.
      */}
      <div
        role="img"
        aria-label={`Example journey, ${origin} to ${destination}, ${duration}`}
        className="mt-10 flex items-center gap-4 md:gap-6"
      >
        <span className="font-mono text-2xl font-medium tabular-nums text-slate-900 md:text-3xl">
          {origin}
        </span>

        <div className="relative min-w-16 flex-1">
          <span
            aria-hidden
            className="absolute top-1/2 left-1/2 -translate-x-1/2 -translate-y-1/2 bg-background px-3 font-mono text-xs text-slate-500"
          >
            {duration}
          </span>
          <div className="h-px bg-slate-300" />
          {/* origin hollow, destination filled — a map convention that encodes direction */}
          <span
            aria-hidden
            className="absolute top-1/2 -left-1.5 size-2.5 -translate-y-1/2 rounded-full border-2 border-slate-400 bg-background"
          />
          <span
            aria-hidden
            className="absolute top-1/2 -right-1.5 size-2.5 -translate-y-1/2 rounded-full bg-slate-900"
          />
        </div>

        <span className="font-mono text-2xl font-medium tabular-nums text-slate-900 md:text-3xl">
          {destination}
        </span>
      </div>

      <div className="mt-9 flex flex-col gap-3 sm:flex-row sm:gap-4">
        <Button size="lg" className="h-12 w-full px-7 sm:w-auto" onClick={() => jumpTo("search")}>
          Search Trains
        </Button>
        <Button
          size="lg"
          variant="outline"
          className="h-12 w-full px-6 sm:w-auto"
          onClick={() => jumpTo("routes")}
        >
          View Routes
        </Button>
      </div>

      <ul className="mt-8 flex flex-wrap gap-x-8 gap-y-2.5 border-t border-slate-200 pt-6 text-sm text-slate-600">
        {TRUST.map(({ icon: Icon, text }) => (
          <li key={text} className="flex items-center gap-2.5">
            <Icon aria-hidden className="size-4 shrink-0 text-slate-500" />
            <span>{text}</span>
          </li>
        ))}
      </ul>
    </section>
  );
}
