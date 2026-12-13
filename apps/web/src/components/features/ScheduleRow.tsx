import { Link } from "react-router-dom";
import type { ScheduleSummary } from "@/api/types";
import { arrivesNextDay, durationLabel, hhmm, money } from "@/lib/format";
import { Button } from "@/components/ui/button";
import { cn } from "cn";

interface Props {
  schedule: ScheduleSummary;
  origin: string;
  destination: string;
  passengers: number;
}

/**
 * One timetable row: train identity, the journey drawn as a line, then fare and
 * action. Ruled, not carded — a list of trains should scan like a departure
 * board, not a gallery.
 */
export function ScheduleRow({ schedule: r, origin, destination, passengers }: Props) {
  const full = r.seatsAvailable === 0;
  const nextParams = new URLSearchParams({ passengers: String(passengers) });

  return (
    <li className="border-b border-slate-200 last:border-0">
      <div className="grid items-center gap-x-6 gap-y-4 py-5 md:grid-cols-[8rem_1fr_auto]">
        <div className="min-w-0">
          <div className="font-mono text-xs text-slate-500">{r.trainNo}</div>
          <div className="mt-0.5 truncate text-sm font-medium text-slate-900">{r.trainName}</div>
        </div>

        <div className="flex items-center gap-3 md:gap-5">
          <div className="text-right">
            <div className="font-mono text-2xl font-medium tabular-nums text-slate-900 md:text-3xl">
              {hhmm(r.departAt)}
            </div>
            <div className="mt-0.5 font-mono text-[11px] text-slate-500">{origin}</div>
          </div>

          <div className="relative min-w-16 flex-1 self-center">
            <div className="h-px bg-slate-300" />
            <span className="absolute -top-6 left-1/2 -translate-x-1/2 rounded-full border bg-card px-2 py-0.5 font-mono text-[11px] whitespace-nowrap text-slate-500">
              {durationLabel(r.durationMin)}
            </span>
          </div>

          <div>
            <div className="font-mono text-2xl font-medium tabular-nums text-slate-900 md:text-3xl">
              {hhmm(r.arriveAt)}
              {arrivesNextDay(r.departAt, r.arriveAt) && (
                <sup className="ml-0.5 font-mono text-[10px] text-slate-400">+1</sup>
              )}
            </div>
            <div className="mt-0.5 font-mono text-[11px] text-slate-500">{destination}</div>
          </div>
        </div>

        <div className="flex items-center justify-between gap-6 md:justify-end">
          <div className="text-right">
            <div className="font-mono text-lg font-medium tabular-nums text-slate-900">
              {money(r.fareMinor, r.currency)}
            </div>
            <div className={cn("mt-0.5 font-mono text-[11px]", full ? "text-red-600" : "text-slate-500")}>
              {full ? "Full" : `${r.seatsAvailable} seats free`}
            </div>
          </div>

          {full ? (
            <Button variant="outline" disabled className="h-10 px-5 opacity-60">
              Full
            </Button>
          ) : (
            <Button asChild className="h-10 px-5">
              <Link to={`/run/${encodeURIComponent(r.scheduleId)}?${nextParams}`}>Select</Link>
            </Button>
          )}
        </div>
      </div>
    </li>
  );
}
