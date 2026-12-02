# Showing Day Planner

Pick a GTA city, see the week ahead, and get the best days and 2-hour slots for a showing or open house, each with a plain-English reason. Agents can save a showing. The team sees upcoming showings with the current forecast, and a flag when the weather has turned bad since booking.

**Live:** `https://day-planner-krnl.vercel.app/` · **Stack:** Next.js 16 (App Router, TypeScript), Tailwind v4, Supabase Postgres, Open-Meteo, Vitest

## Run it

```bash
npm install
cp .env.example .env.local     # SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY (server-only)
# create tables: paste supabase/migrations/20261130000000_init.sql into the Supabase SQL editor
npm run dev                    # http://localhost:3000
npm test                       # recommendation, caching, time zone and showing-flag tests (no network)
npm run typecheck
```

Deploy: import the repo in Vercel and set the two env vars. Nothing secret is in the repo.

## How it works

```
Browser ──> /api/forecast?city=brampton ──> Supabase weather_cache ──(miss/expired)──> Open-Meteo
        ──> /api/showings (GET/POST)    ──> Supabase showings  (+ cached forecast per city)
```

- `src/lib/scoring.ts`: the recommendation logic (pure functions, fully tested)
- `src/lib/forecast-cache.ts`: cache-first lookup with stale fallback
- `src/lib/openmeteo.ts`: request + normalising Open-Meteo's column arrays into rows
- `src/lib/showings.ts`: validation and the "turned bad" flag
- `src/lib/time.ts`: all Toronto time handling
- `src/components/Planner.tsx`: the single mobile-first screen

The browser only talks to our API routes. The Supabase secret key lives in server env vars and is never sent to the client (no `NEXT_PUBLIC_`). RLS is enabled with no policies, and `anon` has no grants, so even the public key can't read the tables.

## What makes a slot good or bad

Slots: **10 AM–12 PM, 12–2 PM, 2–4 PM, 4–6 PM** (Toronto time). Each starts at 100 and loses points for things that actually hurt a showing:

| Factor | Why it matters | Penalty |
|---|---|---|
| Chance of rain/snow in the slot | Biggest driver of turnout | 15%: −5 · 30%: −15 · 50%: −28 · 70%+: −40 |
| Amount | Wet floors, soaked visitors, bad photos | 0.2 mm −4 … 4 mm+ −25; snow ≥0.5 cm −10 more |
| Freezing rain / thunderstorms | Unsafe; near-cancel | −35 each |
| Feels-like cold | People rush through or skip it | <8°C −4 · <2°C −10 · <−5°C −22 · <−15°C −30 |
| Heat | | >28°C −10 · >32°C −20 |
| Wind gusts | Signs blow over, miserable on the lawn | 35 km/h −8 · 50 −18 · 70+ −30 |
| After sunset | Curb appeal and photos need daylight; GTA sunsets are ~4:40 PM in winter | up to −25, by share of slot in the dark |
| Fog / heavy overcast | Duller photos | −5 / −3 |

**Great** ≥ 80 · **Good** ≥ 60 · **Fair** ≥ 40 · **Poor** < 40. The reason text is built from the same numbers: *"Dry and 10°C, light wind"*, *"Snow likely (85%) and 2°C (feels like −3°C), breezy"*, *"…; dark from 4:42 PM"*.

Days are ranked by their best remaining slot (an agent needs one good window, not a good average). Ties go to the earlier date. The top 3 slots of the week are shown first.

## Time zones

Open-Meteo is called with `timezone=America/Toronto`, so every hour comes back as Toronto wall-clock time and slots match on it directly. "Now" is computed in Toronto too (Vercel runs in UTC). Slots that already started today are greyed out and can't be booked. Date-only strings are formatted carefully: `new Date("2026-12-01")` is midnight UTC, which is still Nov 30 in Toronto.

## Caching: how often we call Open-Meteo

The forecast for each city is stored in `weather_cache` (normalised JSON + `fetched_at`). The TTL is **60 minutes**, because Open-Meteo's models update about hourly, so refreshing sooner returns the same numbers. That's at most **one call per city per hour, and only when someone is using the app**: ≤ 216 calls/day for all 9 cities, no matter how many agents are on it. Simultaneous requests for the same city share one upstream call.

## Failure handling

- **Open-Meteo down / slow (8 s timeout):** serve the last cached forecast (up to 12 h old) with a banner saying *"Showing an earlier forecast"* from what time. No cache → a clear "Weather is unavailable / Try again" card. The page never goes blank, and saved showings still load.
- **Supabase down:** the forecast still works (cache is skipped). Showings show their own error with retry.
- **Loading:** skeletons with "Checking the weather…". **Empty:** "No upcoming showings, pick a time above".
- **Demo:** open `/?simulate=outage` to make the server treat Open-Meteo as down (shows the stale banner if cached, otherwise the error). Or block `/api/forecast` in dev tools. The browser never calls Open-Meteo directly, so blocking open-meteo.com in the browser does nothing.

## Saved showings

On save, the server computes the slot's score itself and stores it as a snapshot (`booked_score/label/summary`). It never trusts a client-sent score. The list re-scores each showing against the current cached forecast:
- **Turned bad**: was Fair or better when booked (or booked beyond the forecast window), now Poor. Red, ⚠️.
- **Got worse**: dropped 20+ points but not Poor yet. Amber.
- **Already poor when booked**, **Fine**, or **Forecast not available yet**.

Validation: slot must be in the future (Toronto time), up to 30 days ahead. The same address can't be booked twice in one slot (unique index → friendly 409). Agent name is remembered on the device.

## Assumptions / skipped

- No login (per brief), so anyone with the URL can save. Next: team auth, edit/cancel, rate limiting.
- Fixed 2-hour slots 10–6. Next: custom times, and sunrise-aware morning slots.
- Weights are judgment calls, not data. Next: tune them with the team's real open-house turnout.
- Geocoding for any address/city; push/email alerts when a showing turns bad.

## AI tools

<!-- Rewrite this section in your own words before submitting. -->
Built with Claude as a pair programmer. Things it got wrong or I had to correct:
- **Precipitation is for the *preceding* hour.** The obvious mapping (use the 12:00 and 13:00 rain values for a 12–2 PM slot) is wrong: Open-Meteo's 12:00 value is rain from 11–12, *before* the slot. Checked against the docs. The code uses 13:00 and 14:00, and a test pins it down.
- **Weights too generous.** All-day 85% rain with 3 mm/h came out "Fair", and dry at −11°C feels-like was "Great". The tests made it obvious, and the weights were retuned.
- **Time zone traps** to watch for in generated code: `new Date().getHours()` on a UTC server, and formatting date-only strings in local time, both shift days for Toronto. These are handled in `time.ts` and covered by tests.
