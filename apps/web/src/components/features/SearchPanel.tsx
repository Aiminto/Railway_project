import { useState } from "react";
import { useNavigate } from "react-router-dom";
import { Minus, Plus } from "lucide-react";
import { tomorrowIso } from "@/lib/format";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { ErrorBanner } from "@/components/features/ErrorBanner";
import { StationCombobox } from "@/components/features/StationCombobox";
import { cn } from "cn";

const POPULAR: [string, string][] = [
  ["NDLS", "BCT"],
  ["HWH", "MAS"],
  ["JP", "ADI"],
];

interface Props {
  className?: string;
}

/**
 * The one decision this screen asks: route, date, party size. Fields sit in a
 * single grid on desktop and stack on mobile; the CTA is full-width where
 * thumbs are.
 */
export function SearchPanel({ className }: Props) {
  const navigate = useNavigate();
  const [origin, setOrigin] = useState("");
  const [destination, setDestination] = useState("");
  const [date, setDate] = useState(tomorrowIso());
  const [passengers, setPassengers] = useState(1);
  const [error, setError] = useState<string | null>(null);

  function go(o = origin, d = destination, dt = date, p = passengers) {
    const missing: string[] = [];
    if (!o.trim()) missing.push("an origin station");
    if (!d.trim()) missing.push("a destination station");
    if (!dt) missing.push("a date");
    if (missing.length) {
      setError(`Choose ${missing.join(", ")}.`);
      return;
    }
    if (o.trim().toUpperCase() === d.trim().toUpperCase()) {
      setError("Origin and destination need to be different stations.");
      return;
    }
    setError(null);
    const qs = new URLSearchParams({
      origin: o.trim().toUpperCase(),
      destination: d.trim().toUpperCase(),
      date: dt,
      passengers: String(p),
      sort: "departAt",
    });
    navigate(`/results?${qs}`);
  }

  const now = new Date();
  const today = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, "0")}-${String(now.getDate()).padStart(2, "0")}`;

  return (
    <>
      <form
        onSubmit={(e) => {
          e.preventDefault();
          go();
        }}
        className={cn("rounded-lg border bg-card p-4 md:p-6", className)}
        noValidate
      >
        <div className="grid gap-4 md:grid-cols-2 lg:grid-cols-[1.1fr_1.1fr_1fr_auto] lg:gap-5">
          <StationCombobox label="From" value={origin} onChange={setOrigin} placeholder="NDLS" />
          <StationCombobox label="To" value={destination} onChange={setDestination} placeholder="BCT" />

          <div>
            <Label htmlFor="search-date" className="text-[13px] text-slate-500">
              Date
            </Label>
            <Input
              id="search-date"
              type="date"
              value={date}
              min={today}
              onChange={(e) => setDate(e.target.value)}
              className="mt-1.5 h-11 font-medium md:text-base"
            />
          </div>

          <div>
            <span className="block text-[13px] leading-none font-medium text-slate-500" id="search-pax-label">
              Passengers
            </span>
            <div
              className="mt-1.5 flex h-11 items-center gap-1.5"
              role="group"
              aria-labelledby="search-pax-label"
            >
              <Button
                type="button"
                variant="outline"
                size="icon"
                aria-label="Fewer passengers"
                disabled={passengers <= 1}
                onClick={() => setPassengers((p) => Math.max(1, p - 1))}
                className="size-11"
              >
                <Minus />
              </Button>
              <span className="w-7 text-center font-mono text-base tabular-nums" aria-live="polite">
                {passengers}
              </span>
              <Button
                type="button"
                variant="outline"
                size="icon"
                aria-label="More passengers"
                disabled={passengers >= 6}
                onClick={() => setPassengers((p) => Math.min(6, p + 1))}
                className="size-11"
              >
                <Plus />
              </Button>
            </div>
          </div>
        </div>

        {error && (
          <ErrorBanner className="mt-4" action={<Button type="button" variant="ghost" size="sm" onClick={() => setError(null)}>Dismiss</Button>}>
            {error}
          </ErrorBanner>
        )}

        <div className="mt-5 flex flex-col gap-4 border-t pt-4 md:flex-row md:items-center md:justify-between">
          <p className="max-w-md text-sm text-slate-600">
            Seats are held for 10 minutes while you pay — the countdown starts when you reserve.
          </p>
          <Button type="submit" size="lg" className="h-12 w-full px-7 md:w-auto">
            Find trains
          </Button>
        </div>
      </form>

      <div id="routes" className="mt-5 flex flex-wrap items-center gap-2">
        <span className="mr-1 text-sm text-slate-500">Popular routes</span>
        {POPULAR.map(([o, d]) => (
          <Button key={`${o}-${d}`} type="button" variant="outline" size="sm" onClick={() => go(o, d)}>
            {o} → {d}
          </Button>
        ))}
      </div>
    </>
  );
}
