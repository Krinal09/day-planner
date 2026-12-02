import { getCity } from "@/lib/cities";
import { evaluateSlot } from "@/lib/scoring";
import { checkWhen, flagShowing, showingInput, type Showing } from "@/lib/showings";
import { forecastFor, json } from "@/lib/server";
import { DuplicateShowingError, insertShowing, listUpcomingShowings } from "@/lib/supabase-store";
import { torontoNow } from "@/lib/time";
import type { ForecastResult } from "@/lib/forecast-cache";

export const runtime = "nodejs";

const fail = (code: string, message: string, status: number, details?: unknown) =>
  json({ error: { code, message, ...(details ? { details } : {}) } }, status);

// POST /api/showings  { property_address, city_id, showing_date, slot_start, agent_name }
export async function POST(req: Request) {
  let body: unknown;
  try {
    body = await req.json();
  } catch {
    return fail("INVALID_JSON", "Something went wrong sending the form. Please try again.", 400);
  }
  const parsed = showingInput.safeParse(body);
  if (!parsed.success) {
    const details = parsed.error.issues.map((i) => ({ field: i.path.join("."), message: i.message }));
    return fail("VALIDATION_ERROR", details[0]?.message ?? "Please check the form.", 400, details);
  }
  const input = parsed.data;
  const whenError = checkWhen(input.showing_date, input.slot_start);
  if (whenError) return fail("VALIDATION_ERROR", whenError, 400, [{ field: "showing_date", message: whenError }]);

  // Snapshot the forecast at booking time, computed on the server (never trust a client-sent score).
  // If weather is unavailable the showing is still saved; it just has no snapshot.
  let booked = null;
  try {
    const f = await forecastFor(getCity(input.city_id)!);
    const slot = evaluateSlot(f.forecast, input.showing_date, input.slot_start);
    if (slot.available) booked = { score: slot.score, label: slot.rating, summary: slot.reason };
  } catch {
    /* weather down: save without snapshot */
  }

  try {
    const showing = await insertShowing(input, booked);
    return json({ data: showing }, 201);
  } catch (err) {
    if (err instanceof DuplicateShowingError) {
      return fail("ALREADY_BOOKED", "This property already has a showing booked in that time slot.", 409);
    }
    console.error("[showings] insert failed", err);
    return fail("SAVE_FAILED", "We couldn't save the showing. Please try again.", 500);
  }
}

// GET /api/showings -> upcoming showings with the current forecast and a flag
export async function GET() {
  const today = torontoNow().date;
  let showings: Showing[];
  try {
    showings = await listUpcomingShowings(today);
  } catch (err) {
    console.error("[showings] list failed", err);
    return fail("LOAD_FAILED", "We couldn't load saved showings. Please try again.", 500);
  }

  // One cached forecast lookup per city, in parallel. A failure just means "unknown" for that city.
  const cityIds = [...new Set(showings.map((s) => s.city_id))];
  const forecasts = new Map<string, ForecastResult | null>();
  await Promise.all(
    cityIds.map(async (id) => {
      const city = getCity(id);
      forecasts.set(id, city ? await forecastFor(city).catch(() => null) : null);
    }),
  );

  const data = showings
    .map((s) => {
      const f = forecasts.get(s.city_id);
      const current = f ? evaluateSlot(f.forecast, s.showing_date, s.slot_start) : null;
      return {
        ...s,
        city_name: getCity(s.city_id)?.name ?? s.city_id,
        current: current?.available ? { score: current.score, rating: current.rating, reason: current.reason } : null,
        forecast_stale: f?.origin === "stale",
        flag: flagShowing({ score: s.booked_score, label: s.booked_label }, current),
      };
    })
    // Hide slots that already started today.
    .filter((s) => !(s.showing_date === today && torontoNow().minutes >= s.slot_start * 60));

  return json({ data });
}
