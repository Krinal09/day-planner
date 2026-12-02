export const TZ = "America/Toronto";

/**
 * "Now" as seen on a wall clock in Toronto. Vercel servers run in UTC, so
 * never use new Date().getHours() or toISOString().slice(0,10) for this.
 */
export function torontoNow(now: Date = new Date()): { date: string; minutes: number } {
  const parts = new Intl.DateTimeFormat("en-CA", {
    timeZone: TZ,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    hourCycle: "h23",
  }).formatToParts(now);
  const get = (t: string) => parts.find((p) => p.type === t)!.value;
  return { date: `${get("year")}-${get("month")}-${get("day")}`, minutes: Number(get("hour")) * 60 + Number(get("minute")) };
}

/** Add days to a YYYY-MM-DD date without any time zone involvement. */
export function addDays(date: string, n: number): string {
  const d = new Date(`${date}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + n);
  return d.toISOString().slice(0, 10);
}

/**
 * "Mon, Dec 1". Formats in UTC on purpose: new Date("2026-12-01") is midnight
 * UTC, which is still Nov 30 in Toronto. Formatting in local time would
 * show the wrong day.
 */
export function formatDate(date: string, opts: Intl.DateTimeFormatOptions = { weekday: "short", month: "short", day: "numeric" }) {
  return new Intl.DateTimeFormat("en-CA", { ...opts, timeZone: "UTC" }).format(new Date(`${date}T00:00:00Z`));
}

/** 14 -> "2 PM", 12 -> "12 PM" */
export function formatHour(h: number): string {
  const suffix = h >= 12 ? "PM" : "AM";
  return `${h % 12 === 0 ? 12 : h % 12} ${suffix}`;
}

/** "10 AM–12 PM", "12–2 PM", "2–4 PM" */
export function slotLabel(start: number, end: number): string {
  const s = formatHour(start);
  const e = formatHour(end);
  return s.slice(-2) === e.slice(-2) ? `${s.slice(0, -3)}–${e}` : `${s}–${e}`;
}

/** "2026-12-01T16:42" (already Toronto local) -> "4:42 PM" */
export function formatLocalClock(isoLocal: string): string {
  const [h, m] = isoLocal.slice(11, 16).split(":").map(Number);
  return `${h % 12 === 0 ? 12 : h % 12}:${String(m).padStart(2, "0")} ${h >= 12 ? "PM" : "AM"}`;
}

/** Instant -> "1:05 PM" in Toronto. */
export function formatTorontoTime(iso: string): string {
  return new Intl.DateTimeFormat("en-CA", { timeZone: TZ, hour: "numeric", minute: "2-digit" }).format(new Date(iso));
}
