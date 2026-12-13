# Rail — Frontend Design System

**Status:** source of truth for all UI generation · v2.0 · 2026-12-12
**Stack:** React · TypeScript · Tailwind CSS · shadcn/ui (radix base) · Vite
**Supersedes:** v1 "Reservation Chart" direction (print/chart vernacular, black board band, paper-green palette). Pivoted per product brief: Linear / Stripe / Vercel / Airbnb-grade modern SaaS aesthetic.

---

## 1. UX rationale

- **Two-minute booking is the product.** Every screen carries exactly one primary action
  (Find trains → Select → Reserve → Pay). Secondary actions are visually demoted, never absent.
- **One decision per screen.** Search (route) → Results (train) → Seats (position + passengers)
  → Booking (pay before the hold lapses). No screen asks two questions at once.
- **Honest states beat happy paths.** The hold countdown is always visible while PENDING;
  a 409 names the exact seat that was taken and refreshes the map; empty states say what to do
  next; errors never apologize and never vague ("Seat A-01 was just taken — pick another seat").
- **Perceived performance:** skeletons instead of spinners, optimistic disabled states on
  submit buttons ("Reserving…"), instant local feedback (seat toggles are synchronous),
  no transition longer than 200 ms.
- **Quiet chrome, loud data.** The interface is neutral so fares, times, seat states and PNR
  are the only things that carry color.

## 2. Visual hierarchy

| Layer | Treatment |
|---|---|
| Page | Neutral background `#FAFAFA`, content column `max-w-5xl`, left-aligned |
| Surface | White cards, `1px` `slate-200` border, `rounded-xl` (12px), no drop shadows except `shadow-sm` on sticky/overlay elements |
| Headline | Geist, tight tracking (`-0.02em`), `slate-900`, large (24–36px) |
| Body | Geist 15–16px `slate-600`; meta/labels `slate-500` |
| Data | Geist Mono — PNR, seat IDs, times, fares; tabular numerals |
| Accent | **Blue `blue-600`** is reserved: primary buttons, links, focus rings, selected seat, current step. Never decorative. |
| Semantic | success `green-600`, error `red-600`, held/warning `amber-500` |

Color fires only where it means something. One accent + three semantics, nothing else.

## 3. Color tokens (Tailwind v4 `@theme`)

```css
--color-background: #fafafa;   /* page */
--color-surface:    #ffffff;   /* cards, inputs */
--color-border:     #e2e8f0;   /* slate-200 */
--color-foreground: #0f172a;   /* slate-900 headings */
--color-muted:      #475569;   /* slate-600 body */
--color-subtle:     #64748b;   /* slate-500 meta */
--color-primary:    #2563eb;   /* blue-600 */
--color-primary-hover: #1d4ed8;/* blue-700 */
--color-success:    #16a34a;   /* green-600 */
--color-danger:     #dc2626;   /* red-600 */
--color-held:       #d97706;   /* amber-600 */
```

**Seat states** (same vocabulary everywhere — legend, chart, badges):

| State | Surface | Text/border |
|---|---|---|
| Available | white | `slate-300` border, `slate-700` text; hover → blue tint |
| Selected | `blue-600` | white |
| Held (another passenger) | `amber-50` | `amber-700` |
| Sold | `red-600` | white |
| Not sellable | hatched `slate-100` | `slate-400` |

## 4. Typography

- **Geist** (UI + display) — modern SaaS voice, Vercel-adjacent, not the Inter default.
- **Geist Mono** (data only) — PNR, seat numbers, times, currency figures, countdown.
- Scale: 12 / 13 / 14 / 15 / 16 / 18 / 20 / 24 / 30 / 36. One family for UI; mono earns its
  place only where width carries information.
- Headlines: `font-semibold tracking-tight`. Labels: sentence case, 13px `slate-500`.
  Never all-caps eyebrows, never tracked-out labels.

## 5. Component structure

```
src/
  components/
    ui/                 # shadcn/ui (generated — never hand-edit; regenerate via CLI)
      button.tsx  input.tsx  label.tsx  badge.tsx  card.tsx
      separator.tsx  skeleton.tsx  field.tsx  alert.tsx
    features/           # product components, built only from ui/ + tokens
      SearchPanel.tsx       # route form (origin/dest combobox, date, passengers)
      StationCombobox.tsx   # accessible typeahead (role=combobox)
      ScheduleRow.tsx       # timetable result row
      SortToggle.tsx        # segmented sort control
      SeatChart.tsx         # carriage reservation grid + legend
      PassengerForm.tsx     # names/ages, one row per passenger
      JourneyStepper.tsx    # Find → Seats → Pay (aria-current=step)
      TicketStub.tsx        # booking summary + PNR + status
      HoldCountdown.tsx     # live hold expiry
      StatusBadge.tsx       # PENDING / CONFIRMED / EXPIRED
      ErrorBanner.tsx       # inline, actionable, role=alert
      EmptyState.tsx        # heading + recovery action
  pages/                # route-level composition only; no styling logic
  api/                  # contract types + adapter (mock | http)
  lib/                  # format helpers, cn()
```

Rules: pages compose, features own domain UI, `ui/` is generic and generated.
A feature component never imports another feature component sideways — lift shared
pieces into `ui/` or a `features/shared/`.

## 6. Responsive behavior (mobile-first)

Breakpoints: base (<640) · `sm` · `md` (768, two-column layouts) · `lg`.

| Area | Mobile | Desktop (`md+`) |
|---|---|---|
| Search panel | stacked fields, full-width CTA | 4-column grid, CTA right |
| Results | 2-line stacked rows (time+fare / meta) | timetable row: train · times · fare · action |
| Seat chart | 32px cells, horizontally scroll-free (fits 4×4 grid), carriages stack | 40px cells, chart + sticky summary sidebar |
| Ticket stub | single column, dashed divider horizontal | body \| perforated stub, dashed vertical |
| Stepper | compressed, labels visible | full labels + connecting rules |
| Touch targets | ≥40×40px everywhere (WCAG 2.2 2.5.8) | same |

No horizontal scroll at 320px. Verified by iframe probe at 390px.

## 7. Accessibility (WCAG 2.2 AA)

- **Contrast:** slate-600 on white = 7.4:1; white on blue-600 = 5.9:1; white on red-600 = 4.9:1 — all pass AA for normal text.
- **Focus:** `focus-visible:ring-2 ring-blue-600 ring-offset-2` on every interactive element; never removed without replacement.
- **Seats:** real `<button>`s with `aria-pressed` and full labels ("Seat A-01, window, available"); disabled states carry `aria-disabled` semantics natively; state never encoded by color alone (legend + text labels).
- **Forms:** every input bound to a `<label>`; errors via `role="alert"` adjacent to the field and announced (`aria-live="polite"` on totals/countdown); required-ness in text, not asterisk alone.
- **Stepper:** `<ol>` with `aria-current="step"`.
- **Motion:** all transitions ≤200 ms; `prefers-reduced-motion` disables them globally.
- **Keyboard:** full tab path through search → results → chart → form → pay; combobox supports Arrow/Enter/Escape.

## 8. Micro-interactions (professional, not decorative)

- Hover: color/border transitions 150 ms ease-out. No scale transforms on layout elements.
- Loading: `Skeleton` blocks matching final layout (no spinner-only screens).
- Confirmations: `StatusBadge` appears in place; the PNR is copyable (`navigator.clipboard`).
- Seat toggle: instant, with a 150 ms background transition — the only "delight" moment.
- Forbidden: parallax, glassmorphism, gradient washes, scroll-jacking, staggered section reveals.

## 9. Content voice

Plain verbs, sentence case, active voice. "Reserve seats" not "Submit". "Pay ₹1,869" not
"Proceed to payment". A button's label = the outcome it produces; the toast/next screen
repeats that exact word.

**Sentence case is the default, including headlines.** A brief that supplies Title Case copy
does not override this — conform the copy to §9 and flag the divergence rather than
inheriting it. (Applied2026-12-12 to the landing hero: "Book railway tickets in minutes".)

## 10. Verification

- **DOM measurements are the default proof, screenshots are supporting evidence only.**
  The Chromium capture pipeline can serve stale frames on long-lived tabs (a documented
  failure in this project). Read layout from `getBoundingClientRect` + computed styles —
  `window.innerWidth`, `scrollWidth` vs `innerWidth` for overflow, `getComputedStyle` for
  tokens. A screenshot is worth a look only after a freshly opened tab confirms it matches
  the DOM.
- **Responsive checks need a real narrow document.** A `file://` probe with `iframe src="/"`
  silently resolves to `file:///`, so the frame is empty and the overflow check passes
  vacuously. Serve the probe from the dev origin (`http://localhost:5173/…`) and assert the
  app actually rendered inside it before trusting any number.
- `pnpm typecheck` + `pnpm build` must both pass before work is called done — there is no
  lint, CI or pre-commit hook in this repo to catch it for you.
