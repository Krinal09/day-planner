import { describe, expect, it } from "vitest";
import { checkWhen, flagShowing, showingInput } from "@/lib/showings";
import type { SlotResult } from "@/lib/types";

const slot = (score: number, rating: SlotResult["rating"]): SlotResult => ({
  date: "2026-12-03", start: 12, end: 14, label: "12–2 PM", available: true, score, rating, reason: "x",
});

describe("flagShowing", () => {
  it("flags a showing whose forecast turned bad since booking", () => {
    expect(flagShowing({ score: 92, label: "Great" }, slot(30, "Poor"))).toEqual({
      status: "turned_bad",
      message: "Forecast turned bad since booking (was Great, now Poor)",
    });
  });
  it("flags bad weather for showings booked beyond the forecast window", () => {
    expect(flagShowing({ score: null, label: null }, slot(20, "Poor")).status).toBe("turned_bad");
  });
  it("distinguishes 'was already bad'", () => {
    expect(flagShowing({ score: 25, label: "Poor" }, slot(20, "Poor")).status).toBe("still_bad");
  });
  it("warns on a big drop that isn't bad yet", () => {
    expect(flagShowing({ score: 95, label: "Great" }, slot(55, "Fair"))).toMatchObject({ status: "worse" });
  });
  it("stays quiet for small changes", () => {
    expect(flagShowing({ score: 95, label: "Great" }, slot(80, "Great")).status).toBe("ok");
  });
  it("is honest when there is no forecast", () => {
    expect(flagShowing({ score: 90, label: "Great" }, null).status).toBe("unknown");
  });
});

describe("checkWhen (Toronto time)", () => {
  const at = new Date("2026-12-01T18:00:00Z"); // 1 PM Toronto
  it("rejects slots that have started", () => {
    expect(checkWhen("2026-12-01", 12, at)).toMatch(/already passed/);
    expect(checkWhen("2026-11-30", 14, at)).toMatch(/already passed/);
  });
  it("accepts later today and future days", () => {
    expect(checkWhen("2026-12-01", 14, at)).toBeNull();
    expect(checkWhen("2026-12-20", 10, at)).toBeNull();
  });
  it("rejects far-future and impossible dates", () => {
    expect(checkWhen("2027-02-01", 10, at)).toMatch(/up to 30 days/);
    expect(checkWhen("2026-02-30", 10, at)).toMatch(/valid date/);
  });
});

describe("showingInput", () => {
  const good = { property_address: "  12 Main St N ", city_id: "brampton", showing_date: "2026-12-03", slot_start: 12, agent_name: "Sam" };
  it("trims and accepts", () => expect(showingInput.parse(good).property_address).toBe("12 Main St N"));
  it.each([
    { property_address: "" },
    { city_id: "ottawa" },
    { slot_start: 11 },
    { slot_start: 18 },
    { agent_name: "   " },
    { showing_date: "Dec 3" },
  ])("rejects %j", (bad) => expect(showingInput.safeParse({ ...good, ...bad }).success).toBe(false));
});
