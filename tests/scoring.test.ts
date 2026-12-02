import { describe, expect, it } from "vitest";
import { evaluateSlot, ratingFor, recommend, scoreSlot, slotInputs } from "@/lib/scoring";
import { makeForecast, MORNING, START } from "./helpers/forecast";

const slot = (f = makeForecast(), date = START, start = 12) => evaluateSlot(f, date, start, MORNING);

describe("scoreSlot", () => {
  it("calm, mild weather is Great with a plain-English reason", () => {
    const s = slot();
    expect(s).toMatchObject({ available: true, score: 100, rating: "Great", reason: "Dry and 15°C, light wind" });
  });

  it("rain likely is Poor-to-Fair and says so", () => {
    const f = makeForecast({ [`${START}T13:00`]: { pop: 80, precip: 2.5, code: 63 }, [`${START}T14:00`]: { pop: 75, precip: 1 } });
    const s = slot(f);
    expect(s.score).toBeLessThan(60);
    expect(s.reason).toMatch(/^Rain likely \(80%\)/);
  });

  it("says snow, not rain, when it's snowing", () => {
    const f = makeForecast({ [`${START}T13:00`]: { pop: 65, precip: 1, snowfall: 1.4, code: 73, temp: -2, feels: -7 } });
    expect(slot(f).reason).toMatch(/^Snow likely \(65%\)/);
  });

  it("freezing rain or thunderstorms are near-automatic Poor", () => {
    expect(slot(makeForecast({ [`${START}T13:00`]: { pop: 60, code: 67, precip: 1 } })).rating).toBe("Poor");
    expect(slot(makeForecast({ [`${START}T14:00`]: { pop: 70, code: 95, precip: 4 } })).rating).toBe("Poor");
  });

  it("mentions feels-like when wind chill matters", () => {
    const cold = { temp: -3, feels: -11 };
    const f = makeForecast({ [`${START}T12:00`]: cold, [`${START}T13:00`]: cold, [`${START}T14:00`]: cold });
    const s = slot(f);
    expect(s.reason).toBe("Dry and -3°C (feels like -11°C), light wind");
    expect(s.rating).toBe("Good");
  });

  it("penalises strong gusts", () => {
    const s = slot(makeForecast({ [`${START}T13:00`]: { gust: 72 } }));
    expect(s.score).toBe(70);
    expect(s.reason).toMatch(/strong gusts 72 km\/h/);
  });

  it("penalises slots that run past sunset (winter evenings)", () => {
    const f = makeForecast({}, "16:42");
    const late = evaluateSlot(f, START, 16, MORNING);
    expect(late.reason).toMatch(/dark from 4:42 PM/);
    expect(late.score).toBe(100 - Math.round(25 * (78 / 120)));
    expect(evaluateSlot(f, START, 14, MORNING).score).toBe(100);
  });

  it("only counts the rain that falls during the slot (Open-Meteo precip is for the PRECEDING hour)", () => {
    // 12:00 value = rain from 11:00-12:00, i.e. BEFORE a 12-2 slot. Should not count.
    const before = makeForecast({ [`${START}T12:00`]: { pop: 90, precip: 5 } });
    expect(slot(before).score).toBe(100);
    // 14:00 value = rain from 13:00-14:00, inside the slot. Must count.
    const during = makeForecast({ [`${START}T14:00`]: { pop: 90, precip: 5 } });
    expect(slot(during).score).toBeLessThan(60);
  });

  it("never goes below 0 or above 100", () => {
    const awful = { pop: 100, precip: 20, snowfall: 5, code: 99, feels: -30, temp: -20, gust: 120, cloud: 100 };
    const f = makeForecast({ [`${START}T12:00`]: awful, [`${START}T13:00`]: awful, [`${START}T14:00`]: awful }, "12:00");
    expect(slot(f).score).toBe(0);
  });

  it("copes with missing values from the API", () => {
    const blank = { temp: null, feels: null, pop: null, precip: null, gust: null, wind: null, cloud: null, code: null };
    const f = makeForecast({ [`${START}T12:00`]: blank, [`${START}T13:00`]: blank, [`${START}T14:00`]: blank });
    expect(slot(f)).toMatchObject({ available: true, score: 100, reason: "Dry" });
  });
});

describe("availability (Toronto time)", () => {
  const f = makeForecast();

  it("marks slots that already started today as past", () => {
    const at1pm = new Date("2026-12-01T18:00:00Z"); // 1:00 PM EST
    expect(evaluateSlot(f, START, 10, at1pm)).toMatchObject({ available: false, unavailableReason: "past" });
    expect(evaluateSlot(f, START, 12, at1pm)).toMatchObject({ available: false, unavailableReason: "past" });
    expect(evaluateSlot(f, START, 14, at1pm).available).toBe(true);
  });

  it("uses Toronto's date, not UTC's: 9 PM Dec 1 in Toronto is already Dec 2 in UTC", () => {
    const evening = new Date("2026-12-02T02:00:00Z");
    expect(evaluateSlot(f, "2026-12-02", 10, evening).available).toBe(true);
  });

  it("reports no-data beyond the forecast", () => {
    expect(evaluateSlot(f, "2026-12-20", 12, MORNING)).toMatchObject({ available: false, unavailableReason: "no-data" });
  });
});

describe("recommend", () => {
  it("ranks the best slots across the week, earliest first on ties", () => {
    const f = makeForecast({ "2026-12-01T11:00": { pop: 50 }, "2026-12-03T15:00": { pop: 40 } });
    const rec = recommend(f, MORNING);
    expect(rec.topSlots.map((s) => `${s.date} ${s.start}`)).toEqual(["2026-12-01 12", "2026-12-01 14", "2026-12-01 16"]);
    expect(rec.days).toHaveLength(7);
  });

  it("puts rainy days last", () => {
    const wet = Object.fromEntries(
      [11, 12, 13, 14, 15, 16, 17, 18].map((h) => [`2026-12-02T${h}:00`, { pop: 85, precip: 3, code: 63 }]),
    );
    const rec = recommend(makeForecast(wet), MORNING);
    expect(rec.rankedDays.at(-1)).toBe("2026-12-02");
    expect(rec.days[1].best!.rating).toBe("Poor");
  });

  it("leaves out today once every slot has started", () => {
    const at5pm = new Date("2026-12-01T22:00:00Z");
    const rec = recommend(makeForecast(), at5pm);
    expect(rec.rankedDays).not.toContain(START);
    expect(rec.days[0].best).toBeNull();
    expect(rec.topSlots.every((s) => s.date !== START)).toBe(true);
  });
});

describe("helpers", () => {
  it("maps scores to labels", () => {
    expect([100, 80, 79, 60, 59, 40, 39, 0].map(ratingFor)).toEqual(["Great", "Great", "Good", "Good", "Fair", "Fair", "Poor", "Poor"]);
  });

  it("returns null inputs when hours are missing", () => {
    const f = makeForecast();
    f.hours = f.hours.filter((h) => h.time !== `${START}T13:00`);
    expect(slotInputs(f, f.days[0], 12)).toBeNull();
    expect(scoreSlot).toBeTypeOf("function");
  });
});
