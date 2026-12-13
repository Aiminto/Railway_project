import { useEffect, useState } from "react";
import { Link, Navigate, useNavigate, useParams } from "react-router-dom";
import { api, apiMode } from "@/api/client";
import { ApiError } from "@/api/types";
import { money } from "@/lib/format";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import { ErrorBanner } from "@/components/features/ErrorBanner";

/**
 * Mock of the provider-hosted payment page. Real card data never touches our
 * DOM (openapi.v2.yaml: PaymentIntent.redirectUrl). "Complete payment" stands
 * in for the signed webhook that is the only path to CONFIRMED.
 */
export function ProviderPayPage() {
  const { pnr = "" } = useParams();
  const navigate = useNavigate();
  const [error, setError] = useState<string | null>(null);
  const [working, setWorking] = useState(false);
  const [amount, setAmount] = useState<number | null>(null);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    api
      .getBooking(pnr)
      .then((b) => setAmount(b.amountMinor))
      .catch(() => setAmount(null))
      .finally(() => setLoading(false));
  }, [pnr]);

  if (apiMode !== "mock") return <Navigate to="/" replace />;

  async function settle() {
    setWorking(true);
    setError(null);
    try {
      await api.settlePayment(pnr);
      navigate(`/booking/${pnr}`, { replace: true });
    } catch (e) {
      setError(e instanceof ApiError ? e.message : "Payment failed.");
      setWorking(false);
    }
  }

  return (
    <div className="mx-auto max-w-md px-4 py-12">
      <div className="rounded-lg border bg-card p-6 shadow-sm">
        <div className="flex items-baseline justify-between border-b pb-3">
          <span className="text-sm font-semibold text-slate-900">Card payment</span>
          <span className="font-mono text-[11px] text-slate-500">mock provider</span>
        </div>

        <dl className="mt-4 space-y-2.5 text-sm">
          <div className="flex justify-between gap-4">
            <dt className="text-slate-600">Booking</dt>
            <dd className="font-mono text-slate-900">{pnr}</dd>
          </div>
          <div className="flex justify-between gap-4">
            <dt className="text-slate-600">Amount</dt>
            <dd className="font-mono font-medium tabular-nums text-slate-900">
              {loading ? <Skeleton className="inline-block h-4 w-20 align-middle" /> : amount !== null ? money(amount) : "—"}
            </dd>
          </div>
        </dl>

        {error && <ErrorBanner className="mt-4">{error}</ErrorBanner>}

        <Button size="lg" className="mt-6 h-11 w-full" onClick={settle} disabled={working}>
          {working ? "Confirming…" : "Complete payment"}
        </Button>
        <Button variant="outline" className="mt-2 h-11 w-full" asChild>
          <Link to={`/booking/${pnr}`}>Cancel and return</Link>
        </Button>

        <p className="mt-4 text-xs leading-relaxed text-slate-500">
          Simulated provider: completing payment stands in for the signed webhook that confirms a
          booking. In production the browser never confirms a payment itself.
        </p>
      </div>
    </div>
  );
}
