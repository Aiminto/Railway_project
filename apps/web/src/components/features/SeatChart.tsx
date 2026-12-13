import type { SeatState, SeatStateValue } from "@/api/types";
import { cn } from "cn";

interface Props {
  seats: SeatState[];
  selected: string[];
  onToggle: (seatId: string) => void;
  maxSelect: number;
}

/**
 * The carriage reservation chart — the hero of the booking flow. Cells are 40px
 * (touch target), state is carried by color *and* the legend *and* the
 * aria-label, and blue only ever means "this seat is yours".
 */

function seatClass(state: SeatStateValue, isSelected: boolean): string {
  const base =
    "flex size-10 items-center justify-center rounded-md border font-mono text-[11px] transition-colors duration-150 md:size-10";
  if (isSelected) return cn(base, "border-blue-600 bg-blue-600 text-white");
  switch (state) {
    case "AVAILABLE":
      return cn(
        base,
        "border-slate-300 bg-white text-slate-700 hover:border-blue-600 hover:bg-blue-50 hover:text-blue-700",
      );
    case "HELD":
      return cn(base, "border-amber-200 bg-amber-50 text-amber-700");
    case "SOLD":
      return cn(base, "border-red-600 bg-red-600 text-white");
    case "UNSELLABLE":
      return cn(base, "hatch border-slate-200 text-slate-400");
  }
}

const stateWord: Record<SeatStateValue, string> = {
  AVAILABLE: "available",
  HELD: "held by another passenger",
  SOLD: "sold",
  UNSELLABLE: "not sellable",
};

function featureOf(col: number): string {
  return col === 0 || col === 3 ? "window" : "aisle";
}

const LEGEND: [string, string][] = [
  ["Available", "border-slate-300 bg-white"],
  ["Held", "border-amber-200 bg-amber-50"],
  ["Sold", "border-red-600 bg-red-600"],
  ["Selected", "border-blue-600 bg-blue-600"],
  ["Not sellable", "hatch border-slate-200"],
];

export function SeatChart({ seats, selected, onToggle, maxSelect }: Props) {
  const carriages = [...new Set(seats.map((s) => s.carriage))];

  return (
    <div className="space-y-5">
      {carriages.map((carriage) => {
        const inCarriage = seats.filter((s) => s.carriage === carriage);
        const rows = new Map<number, SeatState[]>();
        for (const seat of inCarriage) {
          const n = Number.parseInt(seat.seatNo, 10);
          const row = Number.isNaN(n) ? Math.floor(inCarriage.indexOf(seat) / 4) : Math.floor((n - 1) / 4);
          rows.set(row, [...(rows.get(row) ?? []), seat]);
        }
        const free = inCarriage.filter((s) => s.state === "AVAILABLE").length;

        return (
          <section key={carriage} className="rounded-lg border bg-card p-4 md:p-5">
            <header className="mb-4 flex items-baseline justify-between border-b pb-3">
              <h2 className="text-base font-semibold tracking-tight text-slate-900">
                Carriage {carriage}
              </h2>
              <span className="font-mono text-xs text-slate-500">
                {free} of {inCarriage.length} free
              </span>
            </header>

            <div className="mx-auto w-fit space-y-1.5">
              {[...rows.entries()]
                .sort(([a], [b]) => a - b)
                .map(([row, rowSeats]) => (
                  <div key={row} className="flex items-center gap-1.5">
                    <span className="w-4 text-right font-mono text-[10px] text-slate-400" aria-hidden>
                      {row + 1}
                    </span>
                    {rowSeats.map((seat, col) => {
                      const isSelected = selected.includes(seat.seatId);
                      const aisleAfter = col === 1; // 2+2 seating: aisle runs down the middle
                      const selectable = seat.state === "AVAILABLE" || isSelected;
                      const atLimit = !isSelected && selected.length >= maxSelect;
                      return (
                        <span key={seat.seatId} className="contents">
                          <button
                            type="button"
                            disabled={!selectable || atLimit}
                            aria-pressed={isSelected}
                            aria-label={`Seat ${seat.seatId}, ${featureOf(col)}, ${
                              isSelected ? "selected" : stateWord[seat.state]
                            }`}
                            onClick={() => onToggle(seat.seatId)}
                            className={seatClass(seat.state, isSelected)}
                          >
                            {seat.seatNo}
                          </button>
                          {aisleAfter && <span aria-hidden className="w-4" />}
                        </span>
                      );
                    })}
                  </div>
                ))}
            </div>
          </section>
        );
      })}

      <ul className="flex flex-wrap gap-x-5 gap-y-2 text-xs text-slate-600" aria-label="Seat legend">
        {LEGEND.map(([label, swatch]) => (
          <li key={label} className="flex items-center gap-1.5">
            <span aria-hidden className={cn("size-3.5 rounded-sm border", swatch)} />
            {label}
          </li>
        ))}
      </ul>
    </div>
  );
}
