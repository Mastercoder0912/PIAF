import type { CourseData } from "../../src/courses/types";
import { stepMeters } from "../../src/courses/geo";
import { calculateRace, type RaceCalculation } from "../../src/engine";
import { mphToMps } from "../../src/wind/geometry";
import type { RaceWeather, WindSample } from "../../src/wind/weather";

/**
 * A synthetic GPS course through the given waypoints, with a recorded point about every 10 m. Distances come from the same
 * ellipsoid routine the real course data uses, so these behave like recordings.
 */
export function makeCourse(waypoints: ReadonlyArray<readonly [number, number]>, gaps: CourseData["gaps"] = []): CourseData {
  const points: Array<[number, number, number, number]> = [];
  let distance = 0;
  for (let i = 0; i < waypoints.length - 1; i++) {
    const [lat1, lon1] = waypoints[i]!;
    const [lat2, lon2] = waypoints[i + 1]!;
    const length = stepMeters(lat1, lon1, lat2, lon2);
    const steps = Math.max(1, Math.round(length / 10));
    for (let k = i === 0 ? 0 : 1; k <= steps; k++) {
      const t = k / steps;
      const lat = lat1 + (lat2 - lat1) * t;
      const lon = lon1 + (lon2 - lon1) * t;
      const previous = points[points.length - 1];
      if (previous) distance += stepMeters(previous[0], previous[1], lat, lon);
      points.push([lat, lon, 200, distance]);
    }
  }
  return {
    schemaVersion: 1,
    id: "test-course",
    name: "Test course",
    place: "Nowhere",
    summary: "",
    notes: [],
    source: { kind: "gpx", file: "x.gpx", sha256: "0", trackName: null, creator: null, recordedAt: null, pointCount: points.length },
    distanceMeters: distance,
    elevation: { minMeters: 200, maxMeters: 200, startMeters: 200, endMeters: 200, gainMeters: 0, lossMeters: 0, method: "" },
    bounds: [0, 0, 0, 0],
    gaps,
    points,
  };
}

const START: readonly [number, number] = [36, -86];
const METERS_PER_DEG_LAT = 111_132;
const metersPerDegLon = (lat: number) => 111_320 * Math.cos((lat * Math.PI) / 180);

/** A point `north` and `east` metres from the start. */
export function offset(north: number, east: number): readonly [number, number] {
  return [START[0] + north / METERS_PER_DEG_LAT, START[1] + east / metersPerDegLon(START[0])];
}

/** A square loop (north, east, south, west) with sides of `side` metres. */
export function squareLoop(side: number): CourseData {
  return makeCourse([offset(0, 0), offset(side, 0), offset(side, side), offset(0, side), offset(0, 0)]);
}

export function raceOf(distanceMeters: number, seconds: number): RaceCalculation {
  const r = calculateRace({ totalDistanceMeters: distanceMeters, targetTimeSeconds: seconds, intervalMode: "automatic" });
  if (!r.ok) throw new Error("bad test race");
  return r.value;
}

/** One steady wind (manual-style): speed in mph at 10 m, direction it comes FROM. */
export function steady(mph: number, fromDegrees: number, extra: Partial<WindSample> = {}): RaceWeather {
  return {
    source: "manual",
    place: null,
    samples: [{ secondsOfDay: 0, speedMps: mphToMps(mph), fromDegrees, gustMps: null, tempC: null, humidity: null, condition: null, ...extra }],
  };
}

export function deepFreeze<T>(value: T): T {
  if (typeof value === "object" && value !== null && !Object.isFrozen(value)) {
    Object.freeze(value);
    for (const child of Object.values(value)) deepFreeze(child);
  }
  return value;
}
