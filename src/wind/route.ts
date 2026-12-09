import { matchesCourse } from "../adjust/project";
import { positionAt } from "../courses/position";
import type { CourseData } from "../courses/types";
import { bearingBetween, normalizeDegrees } from "./geometry";

/**
 * Which way is the athlete heading? The wind model needs a compass bearing for every short piece of the race, and this
 * file is the only place that decides it. It never guesses: where the direction is not known it says so (null).
 */
export type RouteDirection =
  /** A known GPS route (Course Explorer). The bearing of every piece comes from the recorded points. */
  | { kind: "course"; course: CourseData }
  /** One compass bearing for the whole race, typed by the coach (a straight road, one-way point to point). */
  | { kind: "single"; bearing: number }
  /** Out along `bearing` to the half-way point, then straight back (bearing + 180). */
  | { kind: "outAndBack"; bearing: number }
  /** Direction not provided. Wind is shown; no adjustment is made. */
  | { kind: "unknown" };

/** True when the route can be used for a race of this length. A GPS course must be about as long as the race (the same 3% rule as the elevation estimate). */
export function routeFitsRace(route: RouteDirection, raceMeters: number): boolean {
  return route.kind !== "course" || matchesCourse(raceMeters, route.course.distanceMeters);
}

/** Race distances (metres) where the heading changes by design and a piece must not straddle: the turn of an out-and-back. */
export function turnPoints(route: RouteDirection, raceMeters: number): number[] {
  return route.kind === "outAndBack" ? [raceMeters / 2] : [];
}

/**
 * The compass bearing of the stretch of race between `fromMeters` and `toMeters` (race distances), or null when it can't be
 * known: the route is unknown, the stretch lies over a part of the GPS recording that is missing (where the line is only a
 * straight-line guess), or it has no length.
 */
export function bearingOverStretch(route: RouteDirection, raceMeters: number, fromMeters: number, toMeters: number): number | null {
  if (!(toMeters > fromMeters)) return null;
  switch (route.kind) {
    case "unknown":
      return null;
    case "single":
      return normalizeDegrees(route.bearing);
    case "outAndBack":
      return normalizeDegrees((fromMeters + toMeters) / 2 < raceMeters / 2 ? route.bearing : route.bearing + 180);
    case "course": {
      const { course } = route;
      // The race is laid onto the course in proportion (at most a 3% stretch), so the finish is the end of the course.
      const scale = course.distanceMeters / raceMeters;
      const lo = fromMeters * scale;
      const hi = toMeters * scale;
      if (course.gaps.some((gap) => gap.startMeters < hi && gap.endMeters > lo)) return null;
      const a = positionAt(course, lo);
      const b = positionAt(course, hi);
      return bearingBetween(a.lat, a.lon, b.lat, b.lon);
    }
  }
}
