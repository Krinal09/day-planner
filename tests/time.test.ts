import { describe, expect, it } from "vitest";
import { addDays, formatDate, formatLocalClock, slotLabel, torontoNow } from "@/lib/time";

describe("time helpers", () => {
  it("reads the Toronto wall clock, including across DST", () => {
    expect(torontoNow(new Date("2026-12-02T02:30:00Z"))).toEqual({ date: "2026-12-01", minutes: 21 * 60 + 30 }); // EST
    expect(torontoNow(new Date("2026-07-01T14:00:00Z"))).toEqual({ date: "2026-07-01", minutes: 10 * 60 }); // EDT
  });
  it("formats a date-only string as that calendar day", () => {
    expect(formatDate("2026-12-01")).toBe("Tue, Dec 1");
  });
  it("adds days across month ends", () => expect(addDays("2026-11-29", 3)).toBe("2026-12-02"));
  it("labels slots the way people say them", () => {
    expect([slotLabel(10, 12), slotLabel(12, 14), slotLabel(14, 16), slotLabel(16, 18)]).toEqual(["10 AM–12 PM", "12–2 PM", "2–4 PM", "4–6 PM"]);
  });
  it("formats local clock strings", () => expect(formatLocalClock("2026-12-01T16:42")).toBe("4:42 PM"));
});
