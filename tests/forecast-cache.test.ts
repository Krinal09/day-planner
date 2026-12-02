import { beforeEach, describe, expect, it, vi } from "vitest";
import { getForecast, TTL_MS, type CachedForecast, type ForecastStore } from "@/lib/forecast-cache";
import { fetchForecast, normalize, WeatherUnavailableError } from "@/lib/openmeteo";
import { getCity } from "@/lib/cities";
import { makeForecast } from "./helpers/forecast";

const city = getCity("toronto")!;
const NOW = new Date("2026-12-01T15:00:00Z");
const ago = (ms: number) => new Date(NOW.getTime() - ms).toISOString();

class MemStore implements ForecastStore {
  rows = new Map<string, CachedForecast>();
  failReads = false;
  async get(id: string) {
    if (this.failReads) throw new Error("supabase down");
    return this.rows.get(id) ?? null;
  }
  async put(id: string, v: CachedForecast) {
    this.rows.set(id, v);
  }
}

let store: MemStore;
const fresh = makeForecast();
const ok = vi.fn(async () => fresh);
const down = vi.fn(async () => {
  throw new WeatherUnavailableError("503");
});
const deps = (fetcher: typeof ok | typeof down) => ({ store, fetcher, now: () => NOW, log: () => {} });

beforeEach(() => {
  store = new MemStore();
  ok.mockClear();
  down.mockClear();
});

describe("getForecast", () => {
  it("fetches and caches on a cold start", async () => {
    const r = await getForecast(city, deps(ok));
    expect(r.origin).toBe("live");
    expect(ok).toHaveBeenCalledTimes(1);
    expect(store.rows.get("toronto")?.fetchedAt).toBe(NOW.toISOString());
  });

  it("serves the cache without calling Open-Meteo while it's fresh", async () => {
    store.rows.set("toronto", { forecast: fresh, fetchedAt: ago(TTL_MS - 60_000) });
    const r = await getForecast(city, deps(ok));
    expect(r.origin).toBe("cache");
    expect(ok).not.toHaveBeenCalled();
  });

  it("refreshes once the cache is older than the TTL", async () => {
    store.rows.set("toronto", { forecast: fresh, fetchedAt: ago(TTL_MS + 1) });
    expect((await getForecast(city, deps(ok))).origin).toBe("live");
    expect(ok).toHaveBeenCalledTimes(1);
  });

  it("falls back to a stale forecast if Open-Meteo is down", async () => {
    store.rows.set("toronto", { forecast: fresh, fetchedAt: ago(3 * TTL_MS) });
    const r = await getForecast(city, deps(down));
    expect(r.origin).toBe("stale");
    expect(r.fetchedAt).toBe(ago(3 * TTL_MS));
  });

  it("refuses data that is too old to be useful", async () => {
    store.rows.set("toronto", { forecast: fresh, fetchedAt: ago(13 * 60 * 60 * 1000) });
    await expect(getForecast(city, deps(down))).rejects.toBeInstanceOf(WeatherUnavailableError);
  });

  it("throws a friendly error with no cache and no weather", async () => {
    await expect(getForecast(city, deps(down))).rejects.toBeInstanceOf(WeatherUnavailableError);
  });

  it("still works when Supabase is down (no cache, straight to Open-Meteo)", async () => {
    store.failReads = true;
    expect((await getForecast(city, deps(ok))).origin).toBe("live");
  });

  it("shares one Open-Meteo call between simultaneous requests", async () => {
    await Promise.all([getForecast(city, deps(ok)), getForecast(city, deps(ok)), getForecast(city, deps(ok))]);
    expect(ok).toHaveBeenCalledTimes(1);
  });
});

describe("Open-Meteo client", () => {
  const sample = {
    hourly: { time: ["2026-12-01T10:00"], temperature_2m: [4.2], apparent_temperature: [0.1], precipitation_probability: [10], precipitation: [0], snowfall: [0], weather_code: [3], wind_speed_10m: [12], wind_gusts_10m: [25], cloud_cover: [90] },
    daily: { time: ["2026-12-01"], sunrise: ["2026-12-01T07:24"], sunset: ["2026-12-01T16:42"], temperature_2m_max: [5], temperature_2m_min: [-1], precipitation_probability_max: [20], precipitation_sum: [0], weather_code: [3] },
  };

  it("asks for Toronto local time", async () => {
    const f = vi.fn(async () => Response.json(sample));
    await fetchForecast(city, f as unknown as typeof fetch);
    const url = new URL((f.mock.calls[0] as unknown as [string])[0]);
    expect(url.searchParams.get("timezone")).toBe("America/Toronto");
    expect(url.searchParams.get("forecast_days")).toBe("7");
  });

  it("normalises columns into rows", () => {
    const n = normalize("toronto", sample);
    expect(n.hours[0]).toEqual({ time: "2026-12-01T10:00", temp: 4.2, feels: 0.1, pop: 10, precip: 0, snowfall: 0, code: 3, wind: 12, gust: 25, cloud: 90 });
    expect(n.days[0].sunset).toBe("2026-12-01T16:42");
  });

  it.each([
    ["HTTP 500", async () => new Response("oops", { status: 500 })],
    ["network error", async () => { throw new TypeError("fetch failed"); }],
    ["bad JSON", async () => new Response("<html>")],
    ["empty payload", async () => Response.json({ hourly: { time: [] } })],
  ])("turns %s into WeatherUnavailableError", async (_l, impl) => {
    await expect(fetchForecast(city, impl as unknown as typeof fetch)).rejects.toBeInstanceOf(WeatherUnavailableError);
  });
});
