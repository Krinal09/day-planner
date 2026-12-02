import { createClient, type SupabaseClient } from "@supabase/supabase-js";
import type { CachedForecast, ForecastStore } from "./forecast-cache";
import type { Showing, ShowingInput } from "./showings";
import type { Label } from "./types";

let client: SupabaseClient | null = null;

/** Server-only Supabase client (secret key). Never import this from a client component. */
export function db(): SupabaseClient {
  if (client) return client;
  const url = process.env.SUPABASE_URL;
  const key = process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!url || !key) throw new Error("SUPABASE_URL and SUPABASE_SERVICE_ROLE_KEY must be set");
  client = createClient(url, key, { auth: { persistSession: false, autoRefreshToken: false } });
  return client;
}

export const supabaseForecastStore: ForecastStore = {
  async get(cityId) {
    const { data, error } = await db().from("weather_cache").select("payload,fetched_at").eq("city_id", cityId).maybeSingle();
    if (error) throw new Error(error.message);
    return data ? { forecast: data.payload, fetchedAt: data.fetched_at } : null;
  },
  async put(cityId, value: CachedForecast) {
    const { error } = await db()
      .from("weather_cache")
      .upsert({ city_id: cityId, payload: value.forecast, fetched_at: value.fetchedAt });
    if (error) throw new Error(error.message);
  },
};

const COLS = "id,property_address,city_id,showing_date,slot_start,agent_name,booked_score,booked_label,booked_summary,created_at";

export class DuplicateShowingError extends Error {}

export async function insertShowing(
  input: ShowingInput,
  booked: { score: number; label: Label; summary: string } | null,
): Promise<Showing> {
  const { data, error } = await db()
    .from("showings")
    .insert({
      ...input,
      booked_score: booked?.score ?? null,
      booked_label: booked?.label ?? null,
      booked_summary: booked?.summary ?? null,
    })
    .select(COLS)
    .single();
  if (error?.code === "23505") throw new DuplicateShowingError();
  if (error) throw new Error(error.message);
  return data as Showing;
}

export async function listUpcomingShowings(fromDate: string, limit = 100): Promise<Showing[]> {
  const { data, error } = await db()
    .from("showings")
    .select(COLS)
    .gte("showing_date", fromDate)
    .order("showing_date")
    .order("slot_start")
    .limit(limit);
  if (error) throw new Error(error.message);
  return data as Showing[];
}
