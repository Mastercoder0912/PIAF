import { formatDistanceLabel, manualMarkerDistances, parseTimeString } from "../engine";

/**
 * Race Effort Calculator: pure math, separate from the race calculator.
 *
 * A percentage effort is a percentage of the athlete's personal-best SPEED, so:
 *
 *     target time = personal best / (effort / 100)         (computed as best * 100 / effort: one division)
 *     time at distance d = target time * d / race distance
 *
 * A proportional pace estimate, not a physiological measurement. Everything is in meters and seconds; nothing
 * is rounded here (callers round for display only).
 */

export const MIN_EFFORT_PERCENT = 10;
export const MAX_EFFORT_PERCENT = 100;
/** 250 km (about 155 miles). Far beyond any race a coach will enter, but keeps the table a sensible size. */
export const MAX_RACE_METERS = 250_000;

/** The distances offered as one-tap choices. Any other distance can be typed. */
export const COMMON_RACE_METERS = [400, 800, 1600, 3200, 5000] as const;

/**
 * How far apart the table rows are, so a short race isn't a handful of rows and a long one isn't hundreds:
 * 200 m up to 1600 m, 400 m up to 3200 m, 1000 m up to 10 km, 5 km beyond that.
 */
export function intervalForDistance(raceMeters: number): number {
  if (raceMeters <= 1600) return 200;
  if (raceMeters <= 3200) return 400;
  if (raceMeters <= 10_000) return 1000;
  return 5000;
}

/**
 * A marker closer to the finish than this share of the row spacing is left out: the finish row stands in for it.
 * Without it a 1609 m race would list 1600 m and then 1609 m, two rows for the same place on the track.
 */
const NEAR_FINISH_SHARE = 0.1;

/** The distances of every row, in order, ending with the finish (always included, even off the interval). */
export function rowDistances(raceMeters: number): number[] {
  const interval = intervalForDistance(raceMeters);
  const markers = manualMarkerDistances(raceMeters, interval).filter((m) => raceMeters - m > interval * NEAR_FINISH_SHARE);
  return [...markers, raceMeters];
}

export interface EffortRow {
  distanceMeters: number;
  label: string;
  isFinish: boolean;
  /** Time for just this stretch (since the previous row). */
  splitSeconds: number;
  /** Time from the start to this distance. */
  cumulativeSeconds: number;
}

export interface EffortPlan {
  raceMeters: number;
  personalBestSeconds: number;
  effortPercent: number;
  /** The target for the whole race. */
  targetSeconds: number;
  rows: EffortRow[];
}

/** Target time for the whole race at `effortPercent` of personal-best speed. */
export function targetSecondsForEffort(personalBestSeconds: number, effortPercent: number): number {
  if (!(personalBestSeconds > 0) || !Number.isFinite(personalBestSeconds)) throw new RangeError("personalBestSeconds must be positive");
  if (!(effortPercent > 0) || !Number.isFinite(effortPercent)) throw new RangeError("effortPercent must be positive");
  return (personalBestSeconds * 100) / effortPercent;
}

/**
 * The rows of a table for covering `raceMeters` in `totalSeconds` at an even pace: time at d = total * d / race distance.
 * Shared by the effort table and the Same-Pace Distance Converter; it knows nothing about effort percentages.
 */
export function proportionalRows(raceMeters: number, totalSeconds: number): EffortRow[] {
  if (!(raceMeters > 0) || !Number.isFinite(raceMeters)) throw new RangeError("raceMeters must be positive");
  if (!(totalSeconds > 0) || !Number.isFinite(totalSeconds)) throw new RangeError("totalSeconds must be positive");
  const distances = rowDistances(raceMeters);

  let previous = 0;
  return distances.map((distanceMeters, index): EffortRow => {
    const isFinish = index === distances.length - 1;
    // The finish is exactly the total (not "total * race / race", which could differ by a rounding sliver).
    const cumulativeSeconds = isFinish ? totalSeconds : (totalSeconds * distanceMeters) / raceMeters;
    const row: EffortRow = {
      distanceMeters,
      label: formatDistanceLabel(distanceMeters),
      isFinish,
      splitSeconds: cumulativeSeconds - previous,
      cumulativeSeconds,
    };
    previous = cumulativeSeconds;
    return row;
  });
}

/** Build the whole table from already-valid numbers. */
export function buildEffortPlan(raceMeters: number, personalBestSeconds: number, effortPercent: number): EffortPlan {
  if (!(raceMeters > 0) || !Number.isFinite(raceMeters)) throw new RangeError("raceMeters must be positive");
  const targetSeconds = targetSecondsForEffort(personalBestSeconds, effortPercent);
  return { raceMeters, personalBestSeconds, effortPercent, targetSeconds, rows: proportionalRows(raceMeters, targetSeconds) };
}

// ---------- Turning what was typed into numbers ----------

export type Parsed = { ok: true; value: number } | { ok: false; message: string };

const PLAIN_NUMBER = /^(\d+\.?\d*|\.\d+)$/;

/** A distance in meters. `what` names it in messages ("race distance", "original distance", ...). */
export function parseRaceMeters(text: string, what = "race distance"): Parsed {
  const trimmed = text.trim();
  if (trimmed === "") return { ok: false, message: `Enter the ${what} in meters, for example 1600.` };
  if (!PLAIN_NUMBER.test(trimmed)) {
    return { ok: false, message: `"${trimmed}" is not a distance. Enter a number of meters, for example 1600.` };
  }
  const value = Number(trimmed);
  if (!(value > 0)) return { ok: false, message: `The ${what} must be greater than 0 meters.` };
  if (value > MAX_RACE_METERS) {
    return { ok: false, message: `Distances above ${MAX_RACE_METERS.toLocaleString("en-US")} meters (about 155 miles) are not supported.` };
  }
  return { ok: true, value };
}

/** A time as MM:SS or MM:SS.s (H:MM:SS also works). `what` names it in messages. */
export function parseTimeText(text: string, what: string): Parsed {
  if (text.trim() === "") return { ok: false, message: `Enter the ${what}, for example 4:30.0.` };
  const parsed = parseTimeString(text, "time");
  if (!parsed.ok) return { ok: false, message: parsed.errors[0]?.message ?? "Enter a time like 4:30.0." };
  if (!(parsed.value > 0)) return { ok: false, message: `The ${what} must be greater than 0:00.` };
  return { ok: true, value: parsed.value };
}

/** Personal best as MM:SS or MM:SS.s (H:MM:SS also works). */
export function parsePersonalBest(text: string): Parsed {
  return parseTimeText(text, "personal best");
}

/** Effort as typed: "80", "80%", "82.5 %". */
export function parseEffortPercent(text: string): Parsed {
  const trimmed = text.trim().replace(/\s*%$/, "");
  if (trimmed === "") return { ok: false, message: "Enter the effort as a percentage, for example 80." };
  if (!PLAIN_NUMBER.test(trimmed)) {
    return { ok: false, message: `"${text.trim()}" is not a percentage. Enter a number like 80 or 82.5.` };
  }
  const value = Number(trimmed);
  if (value > MAX_EFFORT_PERCENT) {
    return {
      ok: false,
      message: `Effort can be at most ${MAX_EFFORT_PERCENT}%, the personal-best pace. Above that would be faster than the personal best.`,
    };
  }
  if (value < MIN_EFFORT_PERCENT) {
    return { ok: false, message: `Effort must be at least ${MIN_EFFORT_PERCENT}%. A lower percentage gives times that are not useful for pacing.` };
  }
  return { ok: true, value };
}

export interface EffortForm {
  distanceText: string;
  personalBestText: string;
  effortText: string;
}

export type EffortField = "distance" | "personalBest" | "effort";
export type EffortErrors = Partial<Record<EffortField, string>>;

export type EffortOutcome = { ok: true; plan: EffortPlan } | { ok: false; errors: EffortErrors };

/** Check all three inputs at once (so every problem shows together) and, if all are good, build the table. */
export function calculateEffort(form: EffortForm): EffortOutcome {
  const distance = parseRaceMeters(form.distanceText);
  const personalBest = parsePersonalBest(form.personalBestText);
  const effort = parseEffortPercent(form.effortText);
  if (distance.ok && personalBest.ok && effort.ok) {
    return { ok: true, plan: buildEffortPlan(distance.value, personalBest.value, effort.value) };
  }
  const errors: EffortErrors = {};
  if (!distance.ok) errors.distance = distance.message;
  if (!personalBest.ok) errors.personalBest = personalBest.message;
  if (!effort.ok) errors.effort = effort.message;
  return { ok: false, errors };
}
