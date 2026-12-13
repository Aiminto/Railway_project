import { Badge } from "@/components/ui/badge";
import { cn } from "@/lib/utils";
import type { BookingStatus } from "@/api/types";

/**
 * Status reads as a word first and colour second, so state never depends on hue
 * alone (DESIGN.md §7). Every pairing below was checked against the card it sits
 * on: green/amber/red at 600 fail AA as small text (3.2–3.3:1), hence the
 * 700-on-50 pairing DESIGN.md §3 already uses for the "Held" seat state — all
 * four clear 4.8:1 or better.
 */
const VARIANTS: Record<BookingStatus, { label: string; className: string }> = {
  PENDING: { label: "Payment due", className: "border-amber-200 bg-amber-50 text-amber-700" },
  CONFIRMED: { label: "Confirmed", className: "border-green-200 bg-green-50 text-green-700" },
  COMPLETED: { label: "Completed", className: "border-slate-200 bg-slate-100 text-slate-700" },
  EXPIRED: { label: "Expired", className: "border-red-200 bg-red-50 text-red-700" },
};

export function StatusBadge({
  status,
  className,
}: {
  status: BookingStatus;
  className?: string;
}) {
  const variant = VARIANTS[status];
  return (
    <Badge variant="outline" className={cn("font-medium", variant.className, className)}>
      {variant.label}
    </Badge>
  );
}
