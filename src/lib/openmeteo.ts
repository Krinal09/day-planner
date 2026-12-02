import type { City } from "./cities";
import type { Forecast } from "./types";
import { TZ } from "./time";

const HOURLY = [
  "temperature_2m",
  "apparent_temperature",
  "precipitation_probability",
  "precipitation",
  "snowfall",
  "weather_code",
  "wind_speed_10m",
  "wind_gusts_10m",
  "cloud_cover",
] as const;
const DAILY = [
  "weather_code",
  "temperature_2m_max",
  "temperature_2m_min",
  "precipitation_probability_max",
  "precipitation_sum",
  "sunrise",
  "sunset",
] as const;

export function forecastUrl(city: City): string {
  const p = new URLSearchParams({
    latitude: String(city.lat),
    longitude: String(city.lon),
    hourly: HOURLY.join(","),
    daily: DAILY.join(","),
    timezone: TZ, // all times come back as Toronto wall-clock time
    forecast_days: "7",
    wind_speed_unit: "kmh",
  });
  return `https://api.open-meteo.com/v1/forecast?${p}`;
}

export class WeatherUnavailableError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "WeatherUnavailableError";
  }
}

type Series = Record<string, (number | string | null)[] | undefined>;

/** Turn Open-Meteo's column arrays into rows, refusing anything malformed. */
export function normalize(cityId: string, raw: unknown): Forecast {
  const r = raw as { hourly?: Series; daily?: Series };
  const h = r?.hourly;
  const d = r?.daily;
  if (!h?.time?.length || !d?.time?.length) throw new WeatherUnavailableError("Open-Meteo returned no forecast data");
  const num = (s: Series, key: string, i: number) => {
    const v = s[key]?.[i];
    return typeof v === "number" && Number.isFinite(v) ? v : null;
  };
  const str = (s: Series, key: string, i: number) => {
    const v = s[key]?.[i];
    return typeof v === "string" ? v : null;
  };
  return {
    cityId,
    hours: h.time.map((t, i) => ({
      time: String(t),
      temp: num(h, "temperature_2m", i),
      feels: num(h, "apparent_temperature", i),
      pop: num(h, "precipitation_probability", i),
      precip: num(h, "precipitation", i),
      snowfall: num(h, "snowfall", i),
      code: num(h, "weather_code", i),
      wind: num(h, "wind_speed_10m", i),
      gust: num(h, "wind_gusts_10m", i),
      cloud: num(h, "cloud_cover", i),
    })),
    days: d.time.map((t, i) => ({
      date: String(t),
      sunrise: str(d, "sunrise", i),
      sunset: str(d, "sunset", i),
      tMax: num(d, "temperature_2m_max", i),
      tMin: num(d, "temperature_2m_min", i),
      popMax: num(d, "precipitation_probability_max", i),
      precipSum: num(d, "precipitation_sum", i),
      code: num(d, "weather_code", i),
    })),
  };
}

export async function fetchForecast(city: City, fetchImpl: typeof fetch = fetch): Promise<Forecast> {
  let res: Response;
  try {
    res = await fetchImpl(forecastUrl(city), { signal: AbortSignal.timeout(8000), cache: "no-store" });
  } catch (err) {
    throw new WeatherUnavailableError(`Open-Meteo request failed: ${(err as Error).message}`);
  }
  if (!res.ok) throw new WeatherUnavailableError(`Open-Meteo responded ${res.status}`);
  let body: unknown;
  try {
    body = await res.json();
  } catch {
    throw new WeatherUnavailableError("Open-Meteo returned invalid JSON");
  }
  return normalize(city.id, body);
}
