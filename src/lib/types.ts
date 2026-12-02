/** One hour of forecast, in Toronto local time ("2026-12-01T14:00"). */
export interface HourForecast {
  time: string;
  temp: number | null; // °C, instantaneous
  feels: number | null; // apparent temperature °C, instantaneous
  pop: number | null; // % chance of precipitation in the PRECEDING hour
  precip: number | null; // mm in the PRECEDING hour
  snowfall: number | null; // cm in the PRECEDING hour
  code: number | null; // WMO weather code
  wind: number | null; // km/h, instantaneous
  gust: number | null; // km/h
  cloud: number | null; // %
}

export interface DayForecast {
  date: string; // "2026-12-01" (Toronto)
  sunrise: string | null; // "2026-12-01T07:24"
  sunset: string | null; // "2026-12-01T16:42"
  tMax: number | null;
  tMin: number | null;
  popMax: number | null;
  precipSum: number | null;
  code: number | null;
}

export interface Forecast {
  cityId: string;
  days: DayForecast[];
  hours: HourForecast[];
}

export type Label = "Great" | "Good" | "Fair" | "Poor";

export interface SlotResult {
  date: string;
  start: number; // 10, 12, 14, 16 (Toronto local hour)
  end: number;
  label: string; // "12–2 PM"
  available: boolean; // false if already started (today) or no data
  unavailableReason?: "past" | "no-data";
  score: number;
  rating: Label;
  reason: string; // "Dry and 12°C, light wind"
}

export interface DayResult {
  date: string;
  day: DayForecast;
  slots: SlotResult[]; // in time order
  best: SlotResult | null;
  score: number; // best available slot's score; -1 if none left
}

export interface Recommendation {
  cityId: string;
  days: DayResult[]; // calendar order
  rankedDays: string[]; // dates, best first
  topSlots: SlotResult[]; // best few across the week
}
