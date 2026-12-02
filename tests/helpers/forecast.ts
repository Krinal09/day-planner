import type { Forecast, HourForecast } from "@/lib/types";
import { addDays } from "@/lib/time";

export const START = "2026-12-01"; // a Tuesday

export const CALM: Omit<HourForecast, "time"> = {
  temp: 15, feels: 15, pop: 0, precip: 0, snowfall: 0, code: 1, wind: 8, gust: 15, cloud: 30,
};

/**
 * 7 days of identical calm weather, sunset 18:30 (so no darkness penalty),
 * with optional per-hour overrides keyed by "YYYY-MM-DDTHH:00".
 */
export function makeForecast(overrides: Record<string, Partial<HourForecast>> = {}, sunset = "18:30"): Forecast {
  const days = Array.from({ length: 7 }, (_, i) => addDays(START, i));
  return {
    cityId: "brampton",
    days: days.map((date) => ({
      date, sunrise: `${date}T07:20`, sunset: `${date}T${sunset}`, tMax: 16, tMin: 8, popMax: 0, precipSum: 0, code: 1,
    })),
    hours: days.flatMap((date) =>
      Array.from({ length: 24 }, (_, h) => {
        const time = `${date}T${String(h).padStart(2, "0")}:00`;
        return { time, ...CALM, ...overrides[time] };
      }),
    ),
  };
}

/** 8:00 AM Toronto on Dec 1 2026 (EST = UTC-5). */
export const MORNING = new Date("2026-12-01T13:00:00Z");
