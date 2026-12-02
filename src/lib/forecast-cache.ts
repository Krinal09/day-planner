import type { City } from "./cities";
import type { Forecast } from "./types";
import { WeatherUnavailableError } from "./openmeteo";

/** Open-Meteo's models update about hourly; refreshing more often buys nothing. */
export const TTL_MS = 60 * 60 * 1000;
/** Past this age a cached forecast is too old to show even as a fallback. */
export const MAX_STALE_MS = 12 * 60 * 60 * 1000;

export interface CachedForecast {
  forecast: Forecast;
  fetchedAt: string; // ISO instant
}

export interface ForecastStore {
  get(cityId: string): Promise<CachedForecast | null>;
  put(cityId: string, value: CachedForecast): Promise<void>;
}

export interface ForecastResult extends CachedForecast {
  /** live = just fetched, cache = fresh cache hit, stale = Open-Meteo failed, showing older data */
  origin: "live" | "cache" | "stale";
}

export interface CacheDeps {
  store: ForecastStore;
  fetcher: (city: City) => Promise<Forecast>;
  now?: () => Date;
  log?: (msg: string, err?: unknown) => void;
}

const inFlight = new Map<string, Promise<ForecastResult>>();

/**
 * Cache-first forecast lookup:
 *  1. fresh row in Supabase (< 60 min old)   -> serve it, no Open-Meteo call
 *  2. otherwise fetch Open-Meteo, save, serve
 *  3. Open-Meteo down: serve the old row (< 12 h) flagged as stale
 *  4. nothing usable: WeatherUnavailableError (the UI shows a friendly message)
 * A Supabase outage never blocks the page; it just means no caching.
 * Concurrent requests for the same city share one upstream call.
 */
export function getForecast(city: City, deps: CacheDeps): Promise<ForecastResult> {
  const pending = inFlight.get(city.id);
  if (pending) return pending;
  const p = load(city, deps).finally(() => inFlight.delete(city.id));
  inFlight.set(city.id, p);
  return p;
}

async function load(city: City, { store, fetcher, now = () => new Date(), log = console.error }: CacheDeps): Promise<ForecastResult> {
  let cached: CachedForecast | null = null;
  try {
    cached = await store.get(city.id);
  } catch (err) {
    log("[forecast] cache read failed", err);
  }

  const age = cached ? now().getTime() - Date.parse(cached.fetchedAt) : Infinity;
  if (cached && age >= 0 && age < TTL_MS) return { ...cached, origin: "cache" };

  try {
    const forecast = await fetcher(city);
    const fresh = { forecast, fetchedAt: now().toISOString() };
    try {
      await store.put(city.id, fresh);
    } catch (err) {
      log("[forecast] cache write failed", err);
    }
    return { ...fresh, origin: "live" };
  } catch (err) {
    log(`[forecast] Open-Meteo failed for ${city.id}`, err);
    if (cached && age < MAX_STALE_MS) return { ...cached, origin: "stale" };
    throw err instanceof WeatherUnavailableError ? err : new WeatherUnavailableError(String(err));
  }
}
