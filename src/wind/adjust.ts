import { METERS_PER_MILE } from "../engine/distance";
import type { RaceCalculation } from "../engine/types";
import { classifyAngle, windComponents, type WindEffect } from "./geometry";
import {
  CALM_WIND_MPS,
  DRAG_AREA_HIGH,
  DRAG_AREA_LOW,
  airDensityKgM3,
  equalEffortSpeed,
  type WindModelParams,
} from "./model";
import { bearingOverStretch, routeFitsRace, turnPoints, type RouteDirection } from "./route";
import { describeWind, sampleWeather, type RaceWeather, type WindDescription } from "./weather";

/**
 * Weather-adjusted pacing: the engine's race, re-timed for the wind.
 *
 * Separate from the race engine on purpose. It only READS the race (the original target and splits) and returns a new
 * object; nothing the engine produced is changed. It is only called when the coach has switched the feature on.
 *
 * Each leg between two splits is cut into pieces of about PIECE_METERS (and at the turn of an out-and-back). For each piece:
 *   - the heading comes from the route (null = unknown, and that piece is left exactly as targeted);
 *   - the wind is the forecast (or manual) wind at the clock time the athlete is expected to be there;
 *   - the model gives the speed that costs the same effort as the target pace in calm air.
 * A leg's adjusted time is the sum of its pieces' times. Totals are the sum of the legs.
 */

export const PIECE_METERS = 50;
/** One effect covers a leg (or the race) when it applies to at least this share of the distance; otherwise the label is "mixed". */
export const DOMINANT_SHARE = 0.7;

export type LegEffect = WindEffect | "mixed" | "calm" | "unknown";

export interface AdjustedRow {
  id: string;
  label: string;
  isFinish: boolean;
  distanceMeters: number;
  /** The engine's own cumulative target time (untouched). */
  originalSeconds: number;
  /** Cumulative estimate with the wind. */
  adjustedSeconds: number;
  /** This leg only: original, adjusted and the difference (positive = slower). */
  legOriginalSeconds: number;
  legAdjustedSeconds: number;
  legImpactSeconds: number;
  /** Pace for this leg, seconds per mile. */
  legOriginalPace: number;
  legAdjustedPace: number;
  effect: LegEffect;
  /** The wind at the middle of this leg, as the coach reads it. */
  wind: WindDescription;
}

export interface Shares {
  head: number;
  tail: number;
  cross: number;
  calm: number;
  /** Distance where the heading was unknown, so nothing was adjusted. */
  unadjusted: number;
}

export interface AdjustmentOk {
  kind: "ok";
  source: RaceWeather["source"];
  place: string | null;
  raceMeters: number;
  originalSeconds: number;
  adjustedSeconds: number;
  /** adjusted - original; positive = slower. */
  impactSeconds: number;
  originalPace: number;
  adjustedPace: number;
  /** The same impact if the drag area were at the low / high end of the published range (see docs/wind-model.md). */
  impactLowSeconds: number;
  impactHighSeconds: number;
  /** Impact if the wind blew at its gust speed the whole way; null when no gusts are known. A sensitivity, not the estimate. */
  impactGustSeconds: number | null;
  effect: LegEffect;
  /** Fractions of the race distance, each 0..1, summing to 1. */
  shares: Shares;
  rows: AdjustedRow[];
  /** The wind at the start of the race and at the finish, for the summary. */
  windAtStart: WindDescription;
  windAtFinish: WindDescription;
  tempC: number | null;
  humidity: number | null;
  condition: string | null;
}

export type UnavailableReason = "no_race" | "no_weather" | "no_direction" | "course_mismatch" | "no_start_time";

export interface AdjustmentUnavailable {
  kind: "unavailable";
  reason: UnavailableReason;
}

export type AdjustmentResult = AdjustmentOk | AdjustmentUnavailable;

export interface AdjustInput {
  race: RaceCalculation | null;
  route: RouteDirection;
  weather: RaceWeather | null;
  /** Local clock time of the start, seconds after midnight. Required when the weather is a multi-hour forecast. */
  startSecondsOfDay: number | null;
  params: WindModelParams;
}

type WindMode = "forecast" | "gust";

interface Simulation {
  legAdjusted: number[];
  /** Share of each leg's distance in each class (fractions), and of the whole race. */
  legShares: Shares[];
  shares: Shares;
}

const emptyShares = (): Shares => ({ head: 0, tail: 0, cross: 0, calm: 0, unadjusted: 0 });

/** Cut [from, to] at any turn points, then into pieces no longer than PIECE_METERS. Returns [start, end] pairs. */
export function piecesOf(from: number, to: number, turns: readonly number[]): Array<[number, number]> {
  const cuts = [from, ...turns.filter((t) => t > from && t < to).sort((a, b) => a - b), to];
  const pieces: Array<[number, number]> = [];
  for (let i = 0; i < cuts.length - 1; i++) {
    const a = cuts[i]!;
    const b = cuts[i + 1]!;
    const count = Math.max(1, Math.ceil((b - a) / PIECE_METERS - 1e-9));
    for (let k = 0; k < count; k++) pieces.push([a + ((b - a) * k) / count, a + ((b - a) * (k + 1)) / count]);
  }
  return pieces;
}

function simulate(input: AdjustInput & { race: RaceCalculation }, params: WindModelParams, mode: WindMode): Simulation {
  const { race, route, weather } = input;
  const raceMeters = race.totalDistanceMeters;
  const turns = turnPoints(route, raceMeters);
  const start = input.startSecondsOfDay ?? 0;

  const legAdjusted: number[] = [];
  const legShares: Shares[] = [];
  const total = emptyShares();
  let previousMeters = 0;
  let previousSeconds = 0;

  for (const split of race.splits) {
    const legMeters = split.distanceMeters - previousMeters;
    const legSeconds = split.targetTimeSeconds - previousSeconds;
    const calmSpeed = legMeters / legSeconds;
    const shares = emptyShares();
    let adjusted = 0;

    for (const [a, b] of piecesOf(previousMeters, split.distanceMeters, turns)) {
      const length = b - a;
      const pieceSeconds = length / calmSpeed;
      // Clock time at the middle of this piece if the athlete runs the original target.
      const originalElapsed = previousSeconds + ((a + b) / 2 - previousMeters) / calmSpeed;
      const sample = sampleWeather(weather!, start + originalElapsed);
      const bearing = bearingOverStretch(route, raceMeters, a, b);

      if (bearing === null) {
        shares.unadjusted += length;
        adjusted += pieceSeconds;
        continue;
      }
      const forecastSpeed = mode === "gust" && sample.gustMps !== null ? Math.max(sample.gustMps, sample.speedMps) : sample.speedMps;
      const { relativeAngle, headwind, crosswind } = windComponents(forecastSpeed * params.exposureFactor, sample.fromDegrees, bearing);
      // Classified on the forecast speed the coach sees, so "calm" matches the words on screen.
      if (sample.speedMps < CALM_WIND_MPS) shares.calm += length;
      else shares[classifyAngle(relativeAngle)] += length;

      const local = { ...params, airDensity: sample.tempC === null ? params.airDensity : airDensityKgM3(sample.tempC) };
      adjusted += length / equalEffortSpeed(calmSpeed, headwind, crosswind, local);
    }

    // `shares` holds metres so far. The race total adds them up; each leg's own shares are fractions of that leg.
    const legFractions = emptyShares();
    for (const key of Object.keys(shares) as Array<keyof Shares>) {
      total[key] += shares[key];
      legFractions[key] = shares[key] / legMeters;
    }
    legAdjusted.push(adjusted);
    legShares.push(legFractions);
    previousMeters = split.distanceMeters;
    previousSeconds = split.targetTimeSeconds;
  }

  for (const key of Object.keys(total) as Array<keyof Shares>) total[key] /= raceMeters;
  return { legAdjusted, legShares, shares: total };
}

/** The label for a set of shares: calm, one dominant effect, or mixed. `unknown` when nothing could be adjusted. */
export function effectOf(shares: Shares): LegEffect {
  const known = 1 - shares.unadjusted;
  if (known <= 1e-9) return "unknown";
  const dominant = (["calm", "head", "tail", "cross"] as const).find((key) => shares[key] / known >= DOMINANT_SHARE - 1e-9);
  return dominant ?? "mixed";
}

const sum = (values: readonly number[]): number => values.reduce((a, b) => a + b, 0);

export function adjustRace(input: AdjustInput): AdjustmentResult {
  const { race, route, weather, params } = input;
  if (!race) return { kind: "unavailable", reason: "no_race" };
  if (!weather || weather.samples.length === 0) return { kind: "unavailable", reason: "no_weather" };
  if (route.kind === "unknown") return { kind: "unavailable", reason: "no_direction" };
  if (!routeFitsRace(route, race.totalDistanceMeters)) return { kind: "unavailable", reason: "course_mismatch" };
  if (weather.samples.length > 1 && input.startSecondsOfDay === null) return { kind: "unavailable", reason: "no_start_time" };

  const checked = { ...input, race };
  const main = simulate(checked, params, "forecast");
  const low = simulate(checked, { ...params, dragAreaM2: DRAG_AREA_LOW }, "forecast");
  const high = simulate(checked, { ...params, dragAreaM2: DRAG_AREA_HIGH }, "forecast");

  const hasGusts = weather.samples.some((s) => s.gustMps !== null);
  const gust = hasGusts ? simulate(checked, params, "gust") : null;

  const originalSeconds = race.totalTimeSeconds;
  const adjustedSeconds = sum(main.legAdjusted);
  const start = input.startSecondsOfDay ?? 0;
  const miles = race.totalDistanceMeters / METERS_PER_MILE;

  let previousMeters = 0;
  let previousSeconds = 0;
  let cumulative = 0;
  const rows: AdjustedRow[] = race.splits.map((split, i) => {
    const legOriginal = split.targetTimeSeconds - previousSeconds;
    const legAdjusted = main.legAdjusted[i]!;
    cumulative += legAdjusted;
    const legMiles = (split.distanceMeters - previousMeters) / METERS_PER_MILE;
    const row: AdjustedRow = {
      id: split.id,
      label: split.label,
      isFinish: split.isFinish,
      distanceMeters: split.distanceMeters,
      originalSeconds: split.targetTimeSeconds,
      adjustedSeconds: cumulative,
      legOriginalSeconds: legOriginal,
      legAdjustedSeconds: legAdjusted,
      legImpactSeconds: legAdjusted - legOriginal,
      legOriginalPace: legOriginal / legMiles,
      legAdjustedPace: legAdjusted / legMiles,
      effect: effectOf(main.legShares[i]!),
      wind: describeWind(sampleWeather(weather, start + (previousSeconds + split.targetTimeSeconds) / 2)),
    };
    previousMeters = split.distanceMeters;
    previousSeconds = split.targetTimeSeconds;
    return row;
  });

  const first = sampleWeather(weather, start);
  const last = sampleWeather(weather, start + originalSeconds);

  return {
    kind: "ok",
    source: weather.source,
    place: weather.place,
    raceMeters: race.totalDistanceMeters,
    originalSeconds,
    adjustedSeconds,
    impactSeconds: adjustedSeconds - originalSeconds,
    originalPace: originalSeconds / miles,
    adjustedPace: adjustedSeconds / miles,
    impactLowSeconds: sum(low.legAdjusted) - originalSeconds,
    impactHighSeconds: sum(high.legAdjusted) - originalSeconds,
    impactGustSeconds: gust ? sum(gust.legAdjusted) - originalSeconds : null,
    effect: effectOf(main.shares),
    shares: main.shares,
    rows,
    windAtStart: describeWind(first),
    windAtFinish: describeWind(last),
    tempC: first.tempC,
    humidity: first.humidity,
    condition: first.condition,
  };
}
