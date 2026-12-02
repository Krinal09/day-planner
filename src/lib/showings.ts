import { z } from "zod";
import { CITY_IDS } from "./cities";
import { addDays, torontoNow } from "./time";
import { BAD_BELOW, SLOT_STARTS } from "./scoring";
import type { Label, SlotResult } from "./types";

export const MAX_DAYS_AHEAD = 30;

export interface Showing {
  id: string;
  property_address: string;
  city_id: string;
  showing_date: string;
  slot_start: number;
  agent_name: string;
  booked_score: number | null;
  booked_label: Label | null;
  booked_summary: string | null;
  created_at: string;
}

export const showingInput = z.object({
  property_address: z.string().trim().min(3, "Enter the property address").max(300, "Address is too long"),
  city_id: z.enum(CITY_IDS as [string, ...string[]], { error: "Pick a city" }),
  showing_date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "Pick a date"),
  slot_start: z.coerce
    .number({ error: "Pick a time slot" })
    .refine((v) => (SLOT_STARTS as readonly number[]).includes(v), "Pick a time slot"),
  agent_name: z.string().trim().min(1, "Enter your name").max(100, "Name is too long"),
});

export type ShowingInput = z.infer<typeof showingInput>;

/** Date/slot must be in the future (Toronto time) and within MAX_DAYS_AHEAD. */
export function checkWhen(date: string, slotStart: number, now: Date = new Date()): string | null {
  const t = torontoNow(now);
  if (Number.isNaN(Date.parse(`${date}T00:00:00Z`)) || addDays(date, 0) !== date) return "Pick a valid date";
  if (date < t.date || (date === t.date && t.minutes >= slotStart * 60)) return "That time has already passed";
  if (date > addDays(t.date, MAX_DAYS_AHEAD)) return `Showings can be booked up to ${MAX_DAYS_AHEAD} days ahead`;
  return null;
}

export type FlagStatus = "ok" | "turned_bad" | "still_bad" | "worse" | "unknown";

export interface ShowingFlag {
  status: FlagStatus;
  message: string;
}

/** A drop of this many points (still above "bad") is worth a heads-up. */
export const WORSE_BY = 20;

/**
 * Compare the forecast when the showing was booked with the forecast now.
 * "Turned bad" is the headline case from the brief: it was fine when booked
 * (or unknown, because it was too far out), and now it's Poor.
 */
export function flagShowing(booked: { score: number | null; label: Label | null }, current: SlotResult | null): ShowingFlag {
  if (!current || !current.available) {
    return { status: "unknown", message: "Forecast not available for this date yet" };
  }
  const nowBad = current.score < BAD_BELOW;
  if (nowBad && (booked.score === null || booked.score >= BAD_BELOW)) {
    return {
      status: "turned_bad",
      message: booked.label ? `Forecast turned bad since booking (was ${booked.label}, now Poor)` : "Bad weather now forecast",
    };
  }
  if (nowBad) return { status: "still_bad", message: "Weather was already poor when booked" };
  if (booked.score !== null && booked.score - current.score >= WORSE_BY) {
    return { status: "worse", message: `Forecast got worse (was ${booked.label}, now ${current.rating})` };
  }
  return { status: "ok", message: "Forecast still looks fine" };
}
