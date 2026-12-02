"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import type { DayResult, Label, Recommendation, SlotResult } from "@/lib/types";
import { formatDate, formatLocalClock, formatTorontoTime, slotLabel } from "@/lib/time";
import { describeCode } from "@/lib/weather-icons";

type CityOption = { id: string; name: string };

interface ForecastResponse {
  city: CityOption;
  fetchedAt: string;
  stale: boolean;
  recommendation: Recommendation;
}

interface UpcomingShowing {
  id: string;
  property_address: string;
  city_name: string;
  showing_date: string;
  slot_start: number;
  agent_name: string;
  booked_label: Label | null;
  booked_summary: string | null;
  current: { score: number; rating: Label; reason: string } | null;
  forecast_stale: boolean;
  flag: { status: "ok" | "turned_bad" | "still_bad" | "worse" | "unknown"; message: string };
}

type Load<T> = { state: "loading" } | { state: "ready"; data: T } | { state: "error"; message: string };

const CITY_KEY = "sdp.city";
const AGENT_KEY = "sdp.agent";

const store = {
  get(key: string) {
    try {
      return window.localStorage.getItem(key);
    } catch {
      return null;
    }
  },
  set(key: string, value: string) {
    try {
      window.localStorage.setItem(key, value);
    } catch {
      /* private mode etc. */
    }
  },
};

async function getJson<T>(url: string, signal?: AbortSignal): Promise<T> {
  const res = await fetch(url, { signal, cache: "no-store" });
  const body = await res.json().catch(() => null);
  if (!res.ok) throw new Error(body?.error?.message ?? "Something went wrong. Please try again.");
  return body as T;
}

const RATING_STYLE: Record<Label, string> = {
  Great: "bg-emerald-100 text-emerald-900 ring-emerald-300",
  Good: "bg-lime-100 text-lime-900 ring-lime-300",
  Fair: "bg-amber-100 text-amber-900 ring-amber-300",
  Poor: "bg-rose-100 text-rose-900 ring-rose-300",
};

function RatingBadge({ rating }: { rating: Label }) {
  return <span className={`inline-flex shrink-0 items-center rounded-full px-2.5 py-0.5 text-xs font-semibold ring-1 ${RATING_STYLE[rating]}`}>{rating}</span>;
}

export function Planner({ cities }: { cities: CityOption[] }) {
  const [cityId, setCityId] = useState<string | null>(null);
  const [forecast, setForecast] = useState<Load<ForecastResponse>>({ state: "loading" });
  const [showings, setShowings] = useState<Load<UpcomingShowing[]>>({ state: "loading" });
  const [saving, setSaving] = useState<SlotResult | null>(null);
  const [toast, setToast] = useState<string | null>(null);
  const [reloadKey, setReloadKey] = useState(0);
  const simulate = useRef("");

  // Restore the last city after mount (localStorage isn't available during SSR).
  useEffect(() => {
    const params = new URLSearchParams(window.location.search);
    if (params.get("simulate") === "outage") simulate.current = "&simulate=outage";
    const saved = store.get(CITY_KEY);
    setCityId(cities.some((c) => c.id === saved) ? saved : cities[0].id);
  }, [cities]);

  useEffect(() => {
    if (!cityId) return;
    const ctrl = new AbortController();
    const timeout = setTimeout(() => ctrl.abort(), 15000);
    setForecast({ state: "loading" });
    getJson<ForecastResponse>(`/api/forecast?city=${cityId}${simulate.current}`, ctrl.signal)
      .then((data) => setForecast({ state: "ready", data }))
      .catch((err: Error) => {
        if (ctrl.signal.aborted && !timedOut(ctrl)) return; // superseded by a newer city
        setForecast({
          state: "error",
          message: err.name === "AbortError" || err.name === "TypeError"
            ? "We couldn't reach the weather service. Check your connection and try again."
            : err.message,
        });
      })
      .finally(() => clearTimeout(timeout));
    return () => {
      clearTimeout(timeout);
      ctrl.abort("superseded");
    };
  }, [cityId, reloadKey]);

  const loadShowings = useCallback(() => {
    setShowings((s) => (s.state === "ready" ? s : { state: "loading" }));
    getJson<{ data: UpcomingShowing[] }>("/api/showings")
      .then((r) => setShowings({ state: "ready", data: r.data }))
      .catch((err: Error) => setShowings({ state: "error", message: err.message }));
  }, []);

  useEffect(loadShowings, [loadShowings]);

  useEffect(() => {
    if (!toast) return;
    const t = setTimeout(() => setToast(null), 3500);
    return () => clearTimeout(t);
  }, [toast]);

  const pickCity = (id: string) => {
    store.set(CITY_KEY, id);
    setCityId(id);
  };

  const cityName = cities.find((c) => c.id === cityId)?.name ?? "";

  return (
    <div className="mx-auto max-w-2xl px-4 pb-24 pt-6 sm:pt-10">
      <header className="mb-5">
        <h1 className="text-2xl font-bold tracking-tight sm:text-3xl">Showing Day Planner</h1>
        <p className="mt-1 text-sm text-stone-600">The best days and times this week for showings and open houses. All times are Toronto time.</p>
      </header>

      <div role="radiogroup" aria-label="City" className="-mx-4 mb-6 flex gap-2 overflow-x-auto px-4 pb-1 [scrollbar-width:none]">
        {cities.map((c) => {
          const active = c.id === cityId;
          return (
            <button
              key={c.id}
              role="radio"
              aria-checked={active}
              onClick={() => pickCity(c.id)}
              className={`min-h-11 shrink-0 rounded-full px-4 text-sm font-medium transition ${
                active ? "bg-stone-900 text-white" : "bg-white text-stone-800 ring-1 ring-stone-200 hover:ring-stone-400"
              }`}
            >
              {c.name}
            </button>
          );
        })}
      </div>

      {forecast.state === "loading" && <ForecastSkeleton />}

      {forecast.state === "error" && (
        <Notice tone="error" title="Weather is unavailable">
          <p>{forecast.message}</p>
          <p className="mt-1">Your saved showings below are not affected.</p>
          <button onClick={() => setReloadKey((k) => k + 1)} className="mt-3 min-h-11 rounded-lg bg-stone-900 px-4 text-sm font-semibold text-white">
            Try again
          </button>
        </Notice>
      )}

      {forecast.state === "ready" && (
        <ForecastView data={forecast.data} onSave={setSaving} />
      )}

      <section className="mt-10" aria-labelledby="upcoming">
        <h2 id="upcoming" className="mb-3 text-lg font-semibold">Upcoming showings</h2>
        <ShowingsList load={showings} onRetry={loadShowings} />
      </section>

      {saving && cityId && (
        <SaveSheet
          slot={saving}
          cityId={cityId}
          cityName={cityName}
          onClose={() => setSaving(null)}
          onSaved={() => {
            setSaving(null);
            setToast("Showing saved");
            loadShowings();
          }}
        />
      )}

      {toast && (
        <div role="status" className="fixed inset-x-0 bottom-6 z-50 mx-auto w-fit rounded-full bg-stone-900 px-5 py-3 text-sm font-medium text-white shadow-lg">
          {toast}
        </div>
      )}
    </div>
  );
}

function timedOut(ctrl: AbortController) {
  return ctrl.signal.reason !== "superseded";
}

function ForecastView({ data, onSave }: { data: ForecastResponse; onSave: (s: SlotResult) => void }) {
  const { recommendation: rec } = data;
  const rank = new Map(rec.rankedDays.map((d, i) => [d, i + 1]));

  return (
    <>
      <p className="mb-3 text-xs text-stone-500">Forecast updated {formatTorontoTime(data.fetchedAt)}</p>
      {data.stale && (
        <Notice tone="warn" title="Showing an earlier forecast">
          The weather service isn&apos;t responding, so this is the forecast from {formatTorontoTime(data.fetchedAt)}. It will refresh automatically when the service is back.
        </Notice>
      )}

      <section aria-labelledby="best" className="mb-8">
        <h2 id="best" className="mb-3 text-lg font-semibold">Best times this week in {data.city.name}</h2>
        {rec.topSlots.length === 0 ? (
          <Notice tone="info" title="No times left to recommend">There&apos;s no forecast for the rest of this week yet. Check back tomorrow.</Notice>
        ) : (
          <ol className="space-y-3">
            {rec.topSlots.map((s, i) => (
              <li key={`${s.date}-${s.start}`} className="rounded-2xl bg-white p-4 shadow-sm ring-1 ring-stone-200">
                <div className="flex items-start justify-between gap-3">
                  <div>
                    <p className="text-xs font-semibold uppercase tracking-wide text-stone-500">#{i + 1}</p>
                    <p className="text-base font-semibold">
                      {formatDate(s.date, { weekday: "long", month: "short", day: "numeric" })} · {s.label}
                    </p>
                    <p className="mt-0.5 text-sm text-stone-700">{s.reason}</p>
                  </div>
                  <RatingBadge rating={s.rating} />
                </div>
                <button onClick={() => onSave(s)} className="mt-3 min-h-11 w-full rounded-xl bg-stone-900 text-sm font-semibold text-white sm:w-auto sm:px-5">
                  Save a showing at this time
                </button>
              </li>
            ))}
          </ol>
        )}
      </section>

      <section aria-labelledby="week">
        <h2 id="week" className="mb-3 text-lg font-semibold">Day by day</h2>
        <ul className="space-y-3">
          {rec.days.map((d) => (
            <DayCard key={d.date} day={d} rank={rank.get(d.date)} total={rec.rankedDays.length} onSave={onSave} />
          ))}
        </ul>
      </section>
    </>
  );
}

function DayCard({ day, rank, total, onSave }: { day: DayResult; rank?: number; total: number; onSave: (s: SlotResult) => void }) {
  const w = describeCode(day.day.code);
  const temp = (n: number | null) => (n === null ? "–" : `${Math.round(n)}°`);
  return (
    <li className="rounded-2xl bg-white shadow-sm ring-1 ring-stone-200">
      <details className="group">
        <summary className="flex min-h-11 cursor-pointer list-none items-center gap-3 p-4 [&::-webkit-details-marker]:hidden">
          <span className="text-2xl" aria-hidden>{w.icon}</span>
          <div className="min-w-0 flex-1">
            <p className="font-semibold">
              {formatDate(day.date, { weekday: "long", month: "short", day: "numeric" })}
              {rank && <span className="ml-2 text-xs font-normal text-stone-500">#{rank} of {total}</span>}
            </p>
            <p className="truncate text-sm text-stone-600">
              {w.text}, {temp(day.day.tMax)} / {temp(day.day.tMin)}
              {day.day.popMax !== null && ` · up to ${day.day.popMax}% chance of rain/snow today`}
              {day.day.sunset && ` · sunset ${formatLocalClock(day.day.sunset)}`}
            </p>
            <p className="mt-0.5 text-sm text-stone-800">
              {day.best ? <>Best: <span className="font-medium">{day.best.label}</span>. {day.best.reason}</> : "No times left today"}
            </p>
          </div>
          {day.best ? <RatingBadge rating={day.best.rating} /> : null}
          <span className="text-stone-400 transition group-open:rotate-180" aria-hidden>▾</span>
        </summary>
        <ul className="divide-y divide-stone-100 border-t border-stone-100">
          {day.slots.map((s) => (
            <li key={s.start} className="flex items-center gap-3 px-4 py-3">
              <div className="w-28 shrink-0 text-sm font-medium">{s.label}</div>
              {s.available ? (
                <>
                  <p className="min-w-0 flex-1 text-sm text-stone-700">{s.reason}</p>
                  <RatingBadge rating={s.rating} />
                  <button onClick={() => onSave(s)} aria-label={`Save a showing ${s.label}`} className="min-h-11 shrink-0 rounded-lg px-3 text-sm font-semibold text-stone-900 ring-1 ring-stone-300 hover:bg-stone-50">
                    Save
                  </button>
                </>
              ) : (
                <p className="flex-1 text-sm text-stone-400">{s.reason}</p>
              )}
            </li>
          ))}
        </ul>
      </details>
    </li>
  );
}

const FLAG_STYLE: Record<UpcomingShowing["flag"]["status"], string> = {
  turned_bad: "bg-rose-50 text-rose-900 ring-rose-300",
  still_bad: "bg-rose-50 text-rose-900 ring-rose-200",
  worse: "bg-amber-50 text-amber-900 ring-amber-300",
  unknown: "bg-stone-50 text-stone-700 ring-stone-200",
  ok: "bg-emerald-50 text-emerald-900 ring-emerald-200",
};

function ShowingsList({ load, onRetry }: { load: Load<UpcomingShowing[]>; onRetry: () => void }) {
  if (load.state === "loading") {
    return <div className="space-y-3">{[0, 1].map((i) => <div key={i} className="skeleton h-24" />)}</div>;
  }
  if (load.state === "error") {
    return (
      <Notice tone="error" title="Couldn't load saved showings">
        <p>{load.message}</p>
        <button onClick={onRetry} className="mt-3 min-h-11 rounded-lg bg-stone-900 px-4 text-sm font-semibold text-white">Try again</button>
      </Notice>
    );
  }
  if (!load.data.length) {
    return <Notice tone="info" title="No upcoming showings">Pick a time above and tap Save to book one. Your team will see it here.</Notice>;
  }
  return (
    <ul className="space-y-3">
      {load.data.map((s) => {
        const alert = s.flag.status === "turned_bad" || s.flag.status === "still_bad" || s.flag.status === "worse";
        return (
          <li key={s.id} className={`rounded-2xl bg-white p-4 shadow-sm ring-1 ${alert ? "ring-rose-300" : "ring-stone-200"}`}>
            <div className="flex items-start justify-between gap-3">
              <div className="min-w-0">
                <p className="font-semibold">{s.property_address}</p>
                <p className="text-sm text-stone-600">
                  {formatDate(s.showing_date, { weekday: "short", month: "short", day: "numeric" })} · {slotLabel(s.slot_start, s.slot_start + 2)} · {s.city_name}
                </p>
                <p className="text-sm text-stone-600">Agent: {s.agent_name}</p>
              </div>
              {s.current && <RatingBadge rating={s.current.rating} />}
            </div>
            {s.current && <p className="mt-2 text-sm text-stone-800">Now: {s.current.reason}</p>}
            <p className={`mt-2 rounded-lg px-3 py-2 text-sm font-medium ring-1 ${FLAG_STYLE[s.flag.status]}`}>
              {alert && <span aria-hidden>⚠️ </span>}
              {s.flag.message}
              {s.forecast_stale && " (using an earlier forecast)"}
            </p>
            {s.booked_summary && <p className="mt-1 text-xs text-stone-500">When booked: {s.booked_label}. {s.booked_summary}</p>}
          </li>
        );
      })}
    </ul>
  );
}

function SaveSheet({ slot, cityId, cityName, onClose, onSaved }: {
  slot: SlotResult;
  cityId: string;
  cityName: string;
  onClose: () => void;
  onSaved: () => void;
}) {
  const [address, setAddress] = useState("");
  const [agent, setAgent] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const first = useRef<HTMLInputElement>(null);

  useEffect(() => {
    setAgent(store.get(AGENT_KEY) ?? "");
    first.current?.focus();
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && onClose();
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onClose]);

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError(null);
    try {
      const res = await fetch("/api/showings", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ property_address: address, agent_name: agent, city_id: cityId, showing_date: slot.date, slot_start: slot.start }),
      });
      const body = await res.json().catch(() => null);
      if (!res.ok) throw new Error(body?.error?.message ?? "We couldn't save the showing. Please try again.");
      store.set(AGENT_KEY, agent.trim());
      onSaved();
    } catch (err) {
      setError(err instanceof TypeError ? "No connection. Please try again." : (err as Error).message);
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="fixed inset-0 z-40 flex items-end justify-center bg-black/40 sm:items-center" onClick={onClose}>
      <form
        role="dialog"
        aria-modal="true"
        aria-labelledby="save-title"
        onClick={(e) => e.stopPropagation()}
        onSubmit={submit}
        className="w-full max-w-md rounded-t-3xl bg-white p-5 pb-8 shadow-xl sm:rounded-3xl sm:pb-5"
      >
        <h2 id="save-title" className="text-lg font-semibold">Save a showing</h2>
        <p className="mt-1 text-sm text-stone-600">
          {formatDate(slot.date, { weekday: "long", month: "long", day: "numeric" })}, {slot.label} · {cityName}
        </p>
        <p className="mt-1 text-sm text-stone-600">{slot.rating}: {slot.reason}</p>

        <label className="mt-4 block text-sm font-medium" htmlFor="address">Property address</label>
        <input ref={first} id="address" required minLength={3} maxLength={300} autoComplete="street-address" value={address} onChange={(e) => setAddress(e.target.value)}
          placeholder="12 Main St N" className="mt-1 min-h-11 w-full rounded-xl border border-stone-300 px-3 text-base focus:border-stone-900 focus:outline-none" />

        <label className="mt-3 block text-sm font-medium" htmlFor="agent">Agent name</label>
        <input id="agent" required maxLength={100} autoComplete="name" value={agent} onChange={(e) => setAgent(e.target.value)}
          className="mt-1 min-h-11 w-full rounded-xl border border-stone-300 px-3 text-base focus:border-stone-900 focus:outline-none" />

        {error && <p role="alert" className="mt-3 rounded-lg bg-rose-50 px-3 py-2 text-sm text-rose-900">{error}</p>}

        <div className="mt-5 flex gap-3">
          <button type="button" onClick={onClose} className="min-h-11 flex-1 rounded-xl text-sm font-semibold ring-1 ring-stone-300">Cancel</button>
          <button type="submit" disabled={busy} className="min-h-11 flex-1 rounded-xl bg-stone-900 text-sm font-semibold text-white disabled:opacity-60">
            {busy ? "Saving…" : "Save showing"}
          </button>
        </div>
      </form>
    </div>
  );
}

function Notice({ tone, title, children }: { tone: "error" | "warn" | "info"; title: string; children: React.ReactNode }) {
  const style = { error: "bg-rose-50 ring-rose-200", warn: "bg-amber-50 ring-amber-200", info: "bg-white ring-stone-200" }[tone];
  return (
    <div role={tone === "error" ? "alert" : "status"} className={`mb-4 rounded-2xl p-4 text-sm ring-1 ${style}`}>
      <p className="font-semibold">{title}</p>
      <div className="mt-1 text-stone-700">{children}</div>
    </div>
  );
}

function ForecastSkeleton() {
  return (
    <div aria-busy="true" aria-label="Loading forecast">
      <p className="mb-3 text-sm text-stone-500">Checking the weather…</p>
      <div className="skeleton mb-3 h-6 w-2/3" />
      <div className="space-y-3">{[0, 1, 2].map((i) => <div key={i} className="skeleton h-28" />)}</div>
      <div className="skeleton mb-3 mt-8 h-6 w-1/3" />
      <div className="space-y-3">{[0, 1, 2, 3].map((i) => <div key={i} className="skeleton h-20" />)}</div>
    </div>
  );
}
