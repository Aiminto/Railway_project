import { useEffect, useId, useRef, useState } from "react";
import { api } from "@/api/client";
import type { Station } from "@/api/types";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { cn } from "cn";

interface Props {
  label: string;
  value: string;
  onChange: (code: string) => void;
  placeholder?: string;
  className?: string;
}

/**
 * Station typeahead on the ARIA combobox pattern: the input keeps focus while
 * Arrow keys walk the list, Enter picks, Escape dismisses. Suggestions come
 * from the contract's suggestStations endpoint (debounced like the spec's).
 */
export function StationCombobox({ label, value, onChange, placeholder, className }: Props) {
  const uid = useId();
  const listId = `${uid}-list`;
  const [open, setOpen] = useState(false);
  const [options, setOptions] = useState<Station[]>([]);
  const [active, setActive] = useState(-1);
  const rootRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (value.trim().length < 2) {
      setOptions([]);
      return;
    }
    let cancelled = false;
    const t = setTimeout(() => {
      api
        .suggestStations(value)
        .then((s) => {
          if (!cancelled) {
            setOptions(s);
            setActive(-1);
          }
        })
        .catch(() => !cancelled && setOptions([]));
    }, 150);
    return () => {
      cancelled = true;
      clearTimeout(t);
    };
  }, [value]);

  // Click-away dismissal; option rows suppress blur so the click lands.
  useEffect(() => {
    if (!open) return;
    const onDocDown = (e: MouseEvent) => {
      if (rootRef.current && !rootRef.current.contains(e.target as Node)) setOpen(false);
    };
    document.addEventListener("mousedown", onDocDown);
    return () => document.removeEventListener("mousedown", onDocDown);
  }, [open]);

  const showList = open && options.length > 0;
  const activeId = showList && active >= 0 ? `${uid}-opt-${active}` : undefined;

  function choose(station: Station) {
    onChange(station.code);
    setOpen(false);
    setActive(-1);
  }

  function onKeyDown(e: React.KeyboardEvent<HTMLInputElement>) {
    if (!showList) {
      if (e.key === "ArrowDown" && options.length > 0) {
        e.preventDefault();
        setOpen(true);
        setActive(0);
      }
      return;
    }
    switch (e.key) {
      case "ArrowDown":
        e.preventDefault();
        setActive((a) => Math.min(a + 1, options.length - 1));
        break;
      case "ArrowUp":
        e.preventDefault();
        setActive((a) => Math.max(a - 1, 0));
        break;
      case "Enter":
        if (active >= 0) {
          e.preventDefault();
          choose(options[active]);
        }
        break;
      case "Escape":
        e.preventDefault();
        setOpen(false);
        setActive(-1);
        break;
    }
  }

  return (
    <div ref={rootRef} className={cn("relative", className)}>
      <Label htmlFor={`${uid}-input`} className="text-[13px] text-slate-500">
        {label}
      </Label>
      <Input
        id={`${uid}-input`}
        value={value}
        autoComplete="off"
        role="combobox"
        aria-expanded={showList}
        aria-controls={listId}
        aria-autocomplete="list"
        aria-activedescendant={activeId}
        placeholder={placeholder}
        className="mt-1.5 h-11 text-base font-medium tracking-tight uppercase md:text-lg"
        onChange={(e) => {
          onChange(e.target.value.toUpperCase());
          setOpen(true);
        }}
        onFocus={() => setOpen(true)}
        onBlur={() => setOpen(false)}
        onKeyDown={onKeyDown}
      />
      {showList && (
        <ul
          id={listId}
          role="listbox"
          aria-label={`${label} suggestions`}
          className="absolute inset-x-0 top-full z-20 mt-1 max-h-60 overflow-auto rounded-lg border bg-popover p-1 text-popover-foreground shadow-lg"
        >
          {options.map((s, i) => (
            <li
              key={s.code}
              id={`${uid}-opt-${i}`}
              role="option"
              aria-selected={i === active}
              onMouseDown={(e) => e.preventDefault()}
              onClick={() => choose(s)}
              onMouseEnter={() => setActive(i)}
              className={cn(
                "flex cursor-pointer items-baseline gap-3 rounded-md px-2.5 py-2 text-sm",
                i === active && "bg-accent text-accent-foreground",
              )}
            >
              <span className="w-14 shrink-0 font-mono text-xs text-slate-500">{s.code}</span>
              <span className="truncate text-slate-900">{s.name}</span>
              <span className="ml-auto shrink-0 text-xs text-slate-500">{s.city}</span>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
