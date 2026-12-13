import type { ReactNode } from "react";

/**
 * An empty screen is an invitation to act: name what is missing, say what to do
 * about it, then offer the one recovery action. Reused by every list surface.
 */
export function EmptyState({
  heading,
  body,
  action,
}: {
  heading: string;
  body: string;
  action: ReactNode;
}) {
  return (
    <div className="rounded-xl border border-border bg-card px-6 py-10 text-center">
      <h2 className="text-xl font-semibold tracking-tight text-foreground sm:text-2xl">{heading}</h2>
      <p className="mx-auto mt-2 max-w-sm text-sm text-muted-foreground">{body}</p>
      <div className="mt-6 flex flex-wrap items-center justify-center gap-3">{action}</div>
    </div>
  );
}
