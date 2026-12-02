import "server-only";
import type { City } from "./cities";
import { getForecast, type ForecastResult } from "./forecast-cache";
import { fetchForecast, WeatherUnavailableError } from "./openmeteo";
import { supabaseForecastStore } from "./supabase-store";

/**
 * Forecast for a city via the Supabase cache.
 * `simulateOutage` makes Open-Meteo "fail" so the stale/error states can be demoed.
 */
export function forecastFor(city: City, simulateOutage = false): Promise<ForecastResult> {
  return getForecast(city, {
    store: supabaseForecastStore,
    fetcher: simulateOutage
      ? async () => {
          throw new WeatherUnavailableError("Simulated Open-Meteo outage");
        }
      : (c) => fetchForecast(c),
  });
}

export function json(body: unknown, status = 200, headers: Record<string, string> = {}) {
  return Response.json(body, { status, headers: { "cache-control": "no-store", ...headers } });
}
