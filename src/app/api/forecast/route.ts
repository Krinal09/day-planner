import { getCity } from "@/lib/cities";
import { recommend } from "@/lib/scoring";
import { forecastFor, json } from "@/lib/server";
import { WeatherUnavailableError } from "@/lib/openmeteo";

export const runtime = "nodejs";

// GET /api/forecast?city=brampton[&simulate=outage]
export async function GET(req: Request) {
  const params = new URL(req.url).searchParams;
  const city = getCity(params.get("city"));
  if (!city) return json({ error: { code: "UNKNOWN_CITY", message: "Pick a city from the list." } }, 400);

  try {
    const result = await forecastFor(city, params.get("simulate") === "outage");
    return json({
      city: { id: city.id, name: city.name },
      fetchedAt: result.fetchedAt,
      stale: result.origin === "stale",
      origin: result.origin,
      recommendation: recommend(result.forecast),
    });
  } catch (err) {
    if (!(err instanceof WeatherUnavailableError)) console.error("[forecast] unexpected", err);
    return json(
      { error: { code: "WEATHER_UNAVAILABLE", message: `We couldn't get the weather for ${city.name} right now. Please try again in a minute.` } },
      503,
      { "retry-after": "60" },
    );
  }
}
