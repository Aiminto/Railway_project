import { cn } from "cn";

export interface SortOption<T extends string> {
  value: T;
  label: string;
}

interface Props<T extends string> {
  label: string;
  value: T;
  options: readonly SortOption<T>[];
  onChange: (next: T) => void;
  className?: string;
}

/** Segmented control for a single-choice sort. Selection is aria-pressed. */
export function SortToggle<T extends string>({ label, value, options, onChange, className }: Props<T>) {
  return (
    <div role="group" aria-label={label} className={cn("inline-flex rounded-lg border bg-white p-0.5", className)}>
      {options.map((opt) => {
        const selected = opt.value === value;
        return (
          <button
            key={opt.value}
            type="button"
            aria-pressed={selected}
            onClick={() => onChange(opt.value)}
            className={cn(
              "rounded-md px-3 py-1.5 text-sm font-medium transition-colors duration-150",
              selected ? "bg-slate-900 text-white" : "text-slate-600 hover:text-slate-900",
            )}
          >
            {opt.label}
          </button>
        );
      })}
    </div>
  );
}
