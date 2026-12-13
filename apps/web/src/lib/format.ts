/** Display-only formatting. Money stays integer minor units everywhere in the data. */

const inr = new Intl.NumberFormat("en-IN", { style: "currency", currency: "INR", minimumFractionDigits: 0, maximumFractionDigits: 2 });

export function money(minor: number, currency = "INR"): string {
  return currency === "INR" ? inr.format(minor / 100) : `${(minor / 100).toFixed(2)} ${currency}`;
}

function parseLocal(dateOrIso: string): Date {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(dateOrIso);
  if (m) return new Date(Number(m[1]), Number(m[2]) - 1, Number(m[3]));
  return new Date(dateOrIso);
}

export function hhmm(iso: string): string {
  const d = new Date(iso);
  return `${String(d.getHours()).padStart(2, "0")}:${String(d.getMinutes()).padStart(2, "0")}`;
}

export function dayLabel(date: string): string {
  return parseLocal(date).toLocaleDateString("en-GB", { weekday: "short", day: "numeric", month: "short" });
}

export function durationLabel(min: number): string {
  const h = Math.floor(min / 60);
  const m = min % 60;
  return h ? `${h}h ${m}m` : `${m}m`;
}

/** True when the train arrives the following calendar day (overnight runs). */
export function arrivesNextDay(departAt: string, arriveAt: string): boolean {
  const a = new Date(arriveAt);
  const d = new Date(departAt);
  return a.getDate() !== d.getDate() || a.getMonth() !== d.getMonth();
}

export function mmss(ms: number): string {
  const total = Math.max(0, Math.floor(ms / 1000));
  return `${String(Math.floor(total / 60)).padStart(2, "0")}:${String(total % 60).padStart(2, "0")}`;
}

export function tomorrowIso(): string {
  const d = new Date();
  d.setDate(d.getDate() + 1);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
}
