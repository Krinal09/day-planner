import type { DayForecast, DayResult, Forecast, HourForecast, Label, Recommendation, SlotResult } from "./types";
import { formatLocalClock, slotLabel, torontoNow } from "./time";

/** Daytime showing slots, Toronto local hours. Each is 2 hours long. */
export const SLOT_STARTS = [10, 12, 14, 16] as const;
export const SLOT_LENGTH = 2;

// WMO weather codes
const THUNDER = new Set([95, 96, 99]);
const FREEZING = new Set([56, 57, 66, 67]);
const SNOW = new Set([71, 73, 75, 77, 85, 86]);
const FOG = new Set([45, 48]);

export interface SlotInputs {
  /** Samples at the start, middle and end of the slot (instantaneous values). */
  points: HourForecast[];
  /** The hours whose "preceding hour" totals cover the slot (start+1 .. end). */
  periods: HourForecast[];
  sunset: string | null;
}

export interface SlotScore {
  score: number;
  rating: Label;
  reason: string;
}

const max = (xs: (number | null)[]) => {
  const v = xs.filter((x): x is number => x !== null);
  return v.length ? Math.max(...v) : null;
};
const min = (xs: (number | null)[]) => {
  const v = xs.filter((x): x is number => x !== null);
  return v.length ? Math.min(...v) : null;
};
const sum = (xs: (number | null)[]) => xs.reduce<number>((a, x) => a + (x ?? 0), 0);
const avg = (xs: (number | null)[]) => {
  const v = xs.filter((x): x is number => x !== null);
  return v.length ? v.reduce((a, x) => a + x, 0) / v.length : null;
};

export function ratingFor(score: number): Label {
  if (score >= 80) return "Great";
  if (score >= 60) return "Good";
  if (score >= 40) return "Fair";
  return "Poor";
}

/** A slot this score or lower is "bad" for showings. */
export const BAD_BELOW = 40;

/**
 * Score a 2-hour slot from 0 (stay home) to 100 (perfect).
 * Start at 100 and subtract for what actually hurts a showing:
 *  - precipitation: fewer visitors, wet floors, bad photos (biggest factor)
 *  - ice / thunderstorms: unsafe, near-cancel
 *  - cold or heat (feels-like): people rush through, or skip it
 *  - wind gusts: signs blow over, doors slam, miserable on the lawn
 *  - darkness: curb appeal and photos need daylight; GTA sunset is ~4:40 PM in winter
 *  - heavy overcast / fog: slightly duller photos
 */
export function scoreSlot({ points, periods, sunset }: SlotInputs, slotEnd: number): SlotScore {
  const pop = max(periods.map((h) => h.pop)) ?? 0;
  const precip = sum(periods.map((h) => h.precip));
  const snow = sum(periods.map((h) => h.snowfall));
  const codes = periods.map((h) => h.code).filter((c): c is number => c !== null);
  const temp = avg(points.map((h) => h.temp));
  const feelsMin = min(points.map((h) => h.feels));
  const feelsMax = max(points.map((h) => h.feels));
  const gust = max(points.map((h) => h.gust ?? h.wind));
  const cloud = avg(points.map((h) => h.cloud));

  const thunder = codes.some((c) => THUNDER.has(c));
  const freezing = codes.some((c) => FREEZING.has(c));
  const isSnow = snow >= 0.2 || codes.some((c) => SNOW.has(c));

  let score = 100;

  // Precipitation
  if (pop >= 70) score -= 40;
  else if (pop >= 50) score -= 28;
  else if (pop >= 30) score -= 15;
  else if (pop >= 15) score -= 5;
  if (precip >= 4) score -= 25; // steady rain: soaked visitors, wet floors
  else if (precip >= 2) score -= 15;
  else if (precip >= 0.5) score -= 8;
  else if (precip >= 0.2) score -= 4;
  if (isSnow && snow >= 0.5) score -= 10; // slush on floors, unsafe steps
  if (thunder) score -= 35;
  if (freezing) score -= 35;

  // Temperature (feels-like)
  if (feelsMin !== null) {
    if (feelsMin < -15) score -= 30;
    else if (feelsMin < -5) score -= 22;
    else if (feelsMin < 2) score -= 10;
    else if (feelsMin < 8) score -= 4;
  }
  if (feelsMax !== null) {
    if (feelsMax > 32) score -= 20;
    else if (feelsMax > 28) score -= 10;
  }

  // Wind
  if (gust !== null) {
    if (gust >= 70) score -= 30;
    else if (gust >= 50) score -= 18;
    else if (gust >= 35) score -= 8;
  }

  // Daylight: share of the slot after sunset
  let darkFrom: string | null = null;
  if (sunset) {
    const sunsetMin = Number(sunset.slice(11, 13)) * 60 + Number(sunset.slice(14, 16));
    const darkMinutes = Math.min(SLOT_LENGTH * 60, Math.max(0, slotEnd * 60 - sunsetMin));
    if (darkMinutes > 0) {
      score -= Math.round(25 * (darkMinutes / (SLOT_LENGTH * 60)));
      darkFrom = sunset;
    }
  }

  // Looks
  if (codes.some((c) => FOG.has(c))) score -= 5;
  else if (cloud !== null && cloud >= 90) score -= 3;

  score = Math.max(0, Math.min(100, Math.round(score)));
  return { score, rating: ratingFor(score), reason: explain({ pop, precip, isSnow, thunder, freezing, temp, feelsMin, gust, darkFrom }) };
}

function explain(f: {
  pop: number;
  precip: number;
  isSnow: boolean;
  thunder: boolean;
  freezing: boolean;
  temp: number | null;
  feelsMin: number | null;
  gust: number | null;
  darkFrom: string | null;
}): string {
  const kind = f.isSnow ? "snow" : "rain";
  const Kind = f.isSnow ? "Snow" : "Rain";
  let wet: string;
  if (f.thunder) wet = "Thunderstorms possible";
  else if (f.freezing) wet = "Freezing rain risk";
  else if (f.pop < 15 && f.precip < 0.2) wet = "Dry";
  else if (f.pop < 30) wet = `Small chance of ${kind} (${Math.round(f.pop)}%)`;
  else if (f.pop < 60) wet = `${Kind} possible (${Math.round(f.pop)}%)`;
  else wet = `${Kind} likely (${Math.round(f.pop)}%)`;

  let parts = wet;
  if (f.temp !== null) {
    const t = Math.round(f.temp);
    const feels = f.feelsMin !== null ? Math.round(f.feelsMin) : t;
    parts += ` and ${t}°C`;
    if (feels <= t - 4) parts += ` (feels like ${feels}°C)`;
  }

  if (f.gust !== null) {
    const g = Math.round(f.gust);
    if (g < 25) parts += ", light wind";
    else if (g < 35) parts += ", breezy";
    else if (g < 50) parts += `, windy (gusts ${g} km/h)`;
    else parts += `, strong gusts ${g} km/h`;
  }

  if (f.darkFrom) parts += `; dark from ${formatLocalClock(f.darkFrom)}`;
  return parts;
}

/**
 * Open-Meteo hourly times are Toronto wall-clock strings ("2026-12-01T14:00")
 * because we request timezone=America/Toronto, so they can be matched as text.
 */
export function slotInputs(forecast: Forecast, day: DayForecast, start: number): SlotInputs | null {
  const at = (h: number) => forecast.hours.find((x) => x.time === `${day.date}T${String(h).padStart(2, "0")}:00`);
  const end = start + SLOT_LENGTH;
  const points = [start, start + 1, end].map(at);
  const periods = Array.from({ length: SLOT_LENGTH }, (_, i) => at(start + 1 + i));
  if (points.some((p) => !p) || periods.some((p) => !p)) return null;
  return { points: points as HourForecast[], periods: periods as HourForecast[], sunset: day.sunset };
}

export function evaluateSlot(forecast: Forecast, date: string, start: number, now: Date = new Date()): SlotResult {
  const end = start + SLOT_LENGTH;
  const base = { date, start, end, label: slotLabel(start, end) };
  const t = torontoNow(now);
  // A slot that has already started (Toronto time) can't be booked any more.
  if (date < t.date || (date === t.date && t.minutes >= start * 60)) {
    return { ...base, available: false, unavailableReason: "past", score: 0, rating: "Poor", reason: "Already passed" };
  }
  const day = forecast.days.find((d) => d.date === date);
  const inputs = day ? slotInputs(forecast, day, start) : null;
  if (!inputs) {
    return { ...base, available: false, unavailableReason: "no-data", score: 0, rating: "Poor", reason: "No forecast yet" };
  }
  return { ...base, available: true, ...scoreSlot(inputs, end) };
}

const bySlotQuality = (a: SlotResult, b: SlotResult) =>
  b.score - a.score || a.date.localeCompare(b.date) || a.start - b.start;

export function recommend(forecast: Forecast, now: Date = new Date(), topN = 3): Recommendation {
  const days: DayResult[] = forecast.days.map((day) => {
    const slots = SLOT_STARTS.map((s) => evaluateSlot(forecast, day.date, s, now));
    const best = slots.filter((s) => s.available).sort(bySlotQuality)[0] ?? null;
    return { date: day.date, day, slots, best, score: best ? best.score : -1 };
  });

  // Days with nothing left to book (e.g. today at 5 PM) are listed but not ranked.
  const rankedDays = days
    .filter((d) => d.best)
    .sort((a, b) => b.score - a.score || a.date.localeCompare(b.date))
    .map((d) => d.date);

  const topSlots = days
    .flatMap((d) => d.slots)
    .filter((s) => s.available)
    .sort(bySlotQuality)
    .slice(0, topN);

  return { cityId: forecast.cityId, days, rankedDays, topSlots };
}
