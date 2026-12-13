import { BrowserRouter, Link, Route, Routes, useLocation } from "react-router-dom";
import { apiMode } from "@/api/client";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { SearchPage } from "@/pages/SearchPage";
import { ResultsPage } from "@/pages/ResultsPage";
import { RunPage } from "@/pages/RunPage";
import { BookingPage } from "@/pages/BookingPage";
import { ProviderPayPage } from "@/pages/ProviderPayPage";
import { BookingsPage } from "@/pages/BookingsPage";

function NotFoundPage() {
  return (
    <div className="mx-auto max-w-5xl px-4 py-16">
      <h1 className="text-2xl font-semibold tracking-tight text-slate-900">Page not found</h1>
      <p className="mt-2 text-sm text-slate-600">
        That address doesn't match any run, booking or page.
      </p>
      <Button className="mt-5" asChild>
        <Link to="/">Back to search</Link>
      </Button>
    </div>
  );
}

/**
 * Lives below `<BrowserRouter>` so it can read the route. `aria-current="page"`
 * is what tells a screen reader which link is the one you are already on —
 * a visual pill alone does not.
 */
function Header() {
  const { pathname } = useLocation();
  const onBookings = pathname === "/bookings";

  return (
    <header className="border-b bg-white">
      <div className="mx-auto flex max-w-5xl items-center justify-between gap-4 px-4 py-3">
        <Link
          to="/"
          className="text-base font-semibold tracking-tight text-slate-900"
          aria-label="Rail, home"
        >
          Rail
        </Link>
        <nav className="flex items-center gap-4">
          <Button variant="ghost" size="sm" asChild>
            <Link
              to="/bookings"
              aria-current={onBookings ? "page" : undefined}
              className={onBookings ? "bg-slate-100 font-medium text-slate-900" : undefined}
            >
              Your bookings
            </Link>
          </Button>
          {apiMode === "mock" && (
            <Badge
              variant="outline"
              title="Schedules, seats and payments come from fixtures"
              className="font-mono text-[10px] text-slate-500"
            >
              mock data
            </Badge>
          )}
        </nav>
      </div>
    </header>
  );
}

export function App() {
  return (
    <BrowserRouter>
      <div className="flex min-h-screen flex-col">
        <Header />

        <main className="flex-1">
          <Routes>
            <Route path="/" element={<SearchPage />} />
            <Route path="/results" element={<ResultsPage />} />
            <Route path="/run/:scheduleId" element={<RunPage />} />
            <Route path="/booking/:pnr" element={<BookingPage />} />
            <Route path="/provider-pay/:pnr" element={<ProviderPayPage />} />
            <Route path="/bookings" element={<BookingsPage />} />
            <Route path="*" element={<NotFoundPage />} />
          </Routes>
        </main>

        <footer className="border-t bg-white">
          <div className="mx-auto max-w-5xl px-4 py-4 text-xs text-slate-500">
            {apiMode === "mock"
              ? "Demo build — schedules, seats and payments come from fixtures. Fares shown in ₹."
              : "Connected to the booking API."}
          </div>
        </footer>
      </div>
    </BrowserRouter>
  );
}
