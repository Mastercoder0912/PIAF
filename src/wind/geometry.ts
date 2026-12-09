/**
 * Compass geometry for the wind model. Pure functions; nothing here knows about weather providers or the UI.
 *
 * Conventions (used everywhere in src/wind):
 *   - A bearing is a compass direction in degrees clockwise from true north: 0 = N, 90 = E, 180 = S, 270 = W.
 *   - "Wind from" is the METEOROLOGICAL convention: 270 means the wind is blowing FROM the west, towards the east.
 *   - Speeds are metres per second inside the model; conversion to mph happens at the edges only.
 */

const RAD = Math.PI / 180;

export const COMPASS_POINTS = [
  "N", "NNE", "NE", "ENE", "E", "ESE", "SE", "SSE", "S", "SSW", "SW", "WSW", "W", "WNW", "NW", "NNW",
] as const;
export type CompassPoint = (typeof COMPASS_POINTS)[number];

export const MPS_PER_MPH = 0.44704;

export const mphToMps = (mph: number): number => mph * MPS_PER_MPH;
export const mpsToMph = (mps: number): number => mps / MPS_PER_MPH;
export const kphToMps = (kph: number): number => kph / 3.6;

/** Any angle (including negative or above 360) as a bearing in [0, 360). */
export function normalizeDegrees(degrees: number): number {
  const wrapped = degrees % 360;
  const positive = wrapped < 0 ? wrapped + 360 : wrapped;
  // -1e-15 % 360 + 360 can round up to exactly 360.
  return positive >= 360 ? 0 : positive;
}

/** The 16-point compass name for a bearing: 0 -> "N", 315 -> "NW", 348.75 -> "N" (the boundary belongs to the next point). */
export function compassPoint(degrees: number): CompassPoint {
  const index = Math.floor((normalizeDegrees(degrees) + 11.25) / 22.5) % 16;
  return COMPASS_POINTS[index]!;
}

/** The bearing at the centre of a compass point ("NNE" -> 22.5), or null if the text isn't one. */
export function compassBearing(name: string): number | null {
  const index = COMPASS_POINTS.indexOf(name.trim().toUpperCase() as CompassPoint);
  return index < 0 ? null : index * 22.5;
}

/** The direction the wind is blowing TOWARDS, given where it comes FROM. */
export function windBlowingToward(windFromDegrees: number): number {
  return normalizeDegrees(windFromDegrees + 180);
}

/** Smallest signed angle from `a` to `b`, in (-180, 180]. */
export function signedAngleBetween(a: number, b: number): number {
  const d = normalizeDegrees(b - a);
  return d > 180 ? d - 360 : d;
}

/**
 * Initial compass bearing of the straight line from point 1 to point 2 (degrees, 0..360).
 * Uses a local flat-earth approximation (longitude scaled by cos(latitude)), which is exact enough over the tens of
 * metres this app uses it for. Returns null when the two points are the same place, because a direction doesn't exist.
 */
export function bearingBetween(lat1: number, lon1: number, lat2: number, lon2: number): number | null {
  const north = lat2 - lat1;
  const east = (lon2 - lon1) * Math.cos(((lat1 + lat2) / 2) * RAD);
  if (north === 0 && east === 0) return null;
  return normalizeDegrees(Math.atan2(east, north) / RAD);
}

export interface WindComponents {
  /** Angle of the wind's source relative to the direction of travel, in (-180, 180]. 0 = straight into the face. */
  relativeAngle: number;
  /** Along-track component, m/s. Positive = headwind (against the runner), negative = tailwind. */
  headwind: number;
  /** Component across the track, m/s, always >= 0 (which side doesn't matter to the model). */
  crosswind: number;
}

/**
 * Split a wind into along-track and across-track parts.
 *
 *   relative angle = wind-from bearing - travel bearing
 *   headwind       = speed * cos(relative angle)       (the "wind speed x cos" rule; > 0 is a headwind)
 *   crosswind      = speed * |sin(relative angle)|
 *
 * Check: running north (0), wind from the north (0) -> relative angle 0 -> pure headwind.
 *        running north (0), wind from the south (180) -> pure tailwind. Wind from the east (90) -> pure crosswind.
 */
export function windComponents(windSpeed: number, windFromDegrees: number, travelBearing: number): WindComponents {
  const relativeAngle = signedAngleBetween(travelBearing, windFromDegrees);
  const speed = Math.max(0, windSpeed);
  const headwind = speed * Math.cos(relativeAngle * RAD);
  const crosswind = speed * Math.abs(Math.sin(relativeAngle * RAD));
  // Remove floating-point dust such as 6.1e-17 at exactly 90 degrees.
  return { relativeAngle, headwind: Math.abs(headwind) < 1e-12 ? 0 : headwind, crosswind: crosswind < 1e-12 ? 0 : crosswind };
}

export type WindEffect = "head" | "tail" | "cross";

/** Within 45 degrees of dead ahead = head, within 45 degrees of dead behind = tail, otherwise cross. */
export const HEAD_TAIL_HALF_ANGLE = 45;

export function classifyAngle(relativeAngle: number): WindEffect {
  const a = Math.abs(relativeAngle);
  if (a <= HEAD_TAIL_HALF_ANGLE) return "head";
  if (a >= 180 - HEAD_TAIL_HALF_ANGLE) return "tail";
  return "cross";
}
