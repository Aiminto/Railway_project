import { Check } from "lucide-react";
import { cn } from "cn";

/**
 * Progress as a route, not numbered markers: done stops turn green with a
 * check, the current stop is the blue one, ahead stops stay open.
 */
export function JourneyStepper({ steps, current }: { steps: string[]; current: number }) {
  return (
    <ol aria-label="Booking progress" className="flex flex-wrap items-center gap-x-2 gap-y-2">
      {steps.map((step, i) => {
        const done = i < current;
        const active = i === current;
        return (
          <li key={step} className="flex items-center gap-2" aria-current={active ? "step" : undefined}>
            <span
              aria-hidden
              className={cn(
                "flex size-5 shrink-0 items-center justify-center rounded-full border text-[11px] font-medium",
                done && "border-green-600 bg-green-600 text-white",
                active && "border-blue-600 bg-blue-600 text-white",
                !done && !active && "border-slate-300 bg-white text-slate-400",
              )}
            >
              {done ? <Check className="size-3" strokeWidth={3} /> : i + 1}
            </span>
            <span
              className={cn(
                "text-sm whitespace-nowrap",
                active ? "font-medium text-slate-900" : "text-slate-500",
              )}
            >
              {step}
            </span>
            {i < steps.length - 1 && <span aria-hidden className="mx-1 h-px w-5 bg-slate-200 sm:w-8" />}
          </li>
        );
      })}
    </ol>
  );
}
