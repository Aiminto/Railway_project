import { useEffect, useRef, useState } from "react";
import { mmss } from "@/lib/format";
import { cn } from "cn";

/**
 * Live hold-expiry countdown. The hold window is a backend invariant, so it is
 * always on screen while a booking is PENDING. Amber warns, red is reserved
 * for the EXPIRED state that follows.
 */
export function HoldCountdown({
  expiresAt,
  onExpired,
  className,
}: {
  expiresAt: string;
  onExpired?: () => void;
  className?: string;
}) {
  const [remaining, setRemaining] = useState(() => Date.parse(expiresAt) - Date.now());
  const onExpiredRef = useRef(onExpired);
  onExpiredRef.current = onExpired;

  useEffect(() => {
    const tick = () => {
      const left = Date.parse(expiresAt) - Date.now();
      setRemaining(left);
      if (left <= 0) onExpiredRef.current?.();
    };
    tick();
    const id = setInterval(tick, 1000);
    return () => clearInterval(id);
  }, [expiresAt]);

  const urgent = remaining <= 60_000;
  return (
    <div className={className}>
      <div className="text-xs font-medium text-slate-500">Hold expires in</div>
      <div
        className={cn(
          "mt-0.5 font-mono text-2xl font-medium tabular-nums",
          urgent ? "text-amber-600" : "text-slate-900",
        )}
        role="timer"
        aria-live={urgent ? "polite" : "off"}
      >
        {mmss(remaining)}
      </div>
      <p className="mt-1 text-xs text-slate-500">Seats return to the pool when it reaches zero.</p>
    </div>
  );
}
