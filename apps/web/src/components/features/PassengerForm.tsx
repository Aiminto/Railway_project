import type { PassengerInput } from "@/api/types";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { cn } from "cn";

interface Props {
  inputs: PassengerInput[];
  /** The seat picked on the chart for each passenger, in order. */
  selected: string[];
  onChange: (next: PassengerInput[]) => void;
}

/**
 * One row per passenger. The seat chip beside each label ties the name to the
 * cell chosen on the chart, so a mismatch is visible before reserving.
 */
export function PassengerForm({ inputs, selected, onChange }: Props) {
  const many = inputs.length > 1;

  function patch(i: number, next: Partial<PassengerInput>) {
    onChange(inputs.map((p, j) => (j === i ? { ...p, ...next } : p)));
  }

  return (
    <ol className="space-y-4">
      {inputs.map((passenger, i) => (
        <li key={i}>
          <div className="flex items-center justify-between gap-2">
            <Label htmlFor={`passenger-${i}`} className="text-[13px] text-slate-600">
              {many ? `Passenger ${i + 1}` : "Full name"}
            </Label>
            <span
              className={cn(
                "rounded border px-1.5 py-0.5 font-mono text-[10px]",
                selected[i]
                  ? "border-blue-200 bg-blue-50 text-blue-700"
                  : "border-slate-200 bg-slate-50 text-slate-500",
              )}
            >
              {selected[i] ?? "auto"}
            </span>
          </div>
          <Input
            id={`passenger-${i}`}
            value={passenger.fullName}
            autoComplete="name"
            placeholder="Name as on ID"
            className="mt-1.5"
            onChange={(e) => patch(i, { fullName: e.target.value })}
          />
          <Input
            aria-label={`Age of passenger ${i + 1}, optional`}
            type="number"
            inputMode="numeric"
            min={0}
            max={120}
            placeholder="Age"
            value={passenger.age ?? ""}
            className="mt-2 w-24"
            onChange={(e) => patch(i, { age: e.target.value === "" ? undefined : Number(e.target.value) })}
          />
        </li>
      ))}
    </ol>
  );
}
