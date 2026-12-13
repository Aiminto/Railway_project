import type { ReactNode } from "react";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { cn } from "@/lib/utils";

/**
 * Inline, actionable, `role="alert"` (already set by `Alert`). The message is the
 * caller's wording — usually straight from the envelope — never a generic apology.
 * `action` is the recovery control, so it stays the caller's to name.
 */
export function ErrorBanner({
  children,
  className,
  action,
}: {
  children: ReactNode;
  className?: string;
  action?: ReactNode;
}) {
  return (
    <Alert
      variant="destructive"
      className={cn("flex flex-wrap items-center justify-between gap-3", className)}
    >
      <AlertDescription className="min-w-0 flex-1 text-destructive!">{children}</AlertDescription>
      {action}
    </Alert>
  );
}
