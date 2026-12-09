import { paceFromDistanceAndTime } from "../engine";
import { parseRaceMeters, parseTimeText, proportionalRows, type EffortRow } from "./effort";

/**
 * Same-Pace Distance Converter: pure math, independent of the effort-percentage calculation.
 *
 *     equivalent time = original time * (new distance / original distance)
 *
 * (computed as original * new / original distance: multiply first, one division). The pace never changes, so
 * pace per km = time * 1000 / distance and pace per mile = time * 1609.344 / distance, for either distance.
 * A mathematical conversion only: no fatigue, acceleration or strategy. Nothing is rounded here.
 */

/** The distances offered in the pickers. Any other distance can be typed. */
export const COMMON_CONVERTER_METERS = [200, 400, 600, 800, 1000, 1200, 1600, 3200, 5000] as const;

export function equivalentSeconds(originalSeconds: number, originalMeters: number, newMeters: number): number {
  if (!(originalSeconds > 0) || !Number.isFinite(originalSeconds)) throw new RangeError("originalSeconds must be positive");
  if (!(originalMeters > 0) || !Number.isFinite(originalMeters)) throw new RangeError("originalMeters must be positive");
  if (!(newMeters > 0) || !Number.isFinite(newMeters)) throw new RangeError("newMeters must be positive");
  return (originalSeconds * newMeters) / originalMeters;
}

export interface SamePaceResult {
  originalMeters: number;
  originalSeconds: number;
  newMeters: number;
  /** The time for the new distance at the same pace. */
  equivalentSeconds: number;
  secondsPerKm: number;
  secondsPerMile: number;
  /** Splits for the new distance at that pace (same row spacing as the effort table). */
  rows: EffortRow[];
}

export function buildSamePaceResult(originalMeters: number, originalSeconds: number, newMeters: number): SamePaceResult {
  const equivalent = equivalentSeconds(originalSeconds, originalMeters, newMeters);
  return {
    originalMeters,
    originalSeconds,
    newMeters,
    equivalentSeconds: equivalent,
    secondsPerKm: (originalSeconds * 1000) / originalMeters,
    secondsPerMile: paceFromDistanceAndTime(originalMeters, originalSeconds),
    rows: proportionalRows(newMeters, equivalent),
  };
}

export interface SamePaceForm {
  originalDistanceText: string;
  originalTimeText: string;
  newDistanceText: string;
}

export type SamePaceField = "originalDistance" | "originalTime" | "newDistance";
export type SamePaceErrors = Partial<Record<SamePaceField, string>>;
export type SamePaceOutcome = { ok: true; result: SamePaceResult } | { ok: false; errors: SamePaceErrors };

/** Check all three inputs together (every problem shows at once) and, if all are good, convert. */
export function convertSamePace(form: SamePaceForm): SamePaceOutcome {
  const originalDistance = parseRaceMeters(form.originalDistanceText, "original distance");
  const originalTime = parseTimeText(form.originalTimeText, "original time");
  const newDistance = parseRaceMeters(form.newDistanceText, "new distance");
  if (originalDistance.ok && originalTime.ok && newDistance.ok) {
    return { ok: true, result: buildSamePaceResult(originalDistance.value, originalTime.value, newDistance.value) };
  }
  const errors: SamePaceErrors = {};
  if (!originalDistance.ok) errors.originalDistance = originalDistance.message;
  if (!originalTime.ok) errors.originalTime = originalTime.message;
  if (!newDistance.ok) errors.newDistance = newDistance.message;
  return { ok: false, errors };
}
