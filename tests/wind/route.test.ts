import { describe, expect, it } from "vitest";
import { GAP_RECORDING } from "../fixtures/gapRecording";
import { bearingOverStretch, routeFitsRace, turnPoints } from "../../src/wind/route";
import { makeCourse, offset, squareLoop } from "./helpers";

describe("bearings from a GPS course", () => {
  const loop = squareLoop(1250);
  const L = loop.distanceMeters;
  const route = { kind: "course", course: loop } as const;

  it("reads the four sides of a square loop as N, E, S, W", () => {
    // Race distance = course distance here, so race metres map one-to-one.
    expect(bearingOverStretch(route, L, 100, 150)).toBeCloseTo(0, 2);
    expect(bearingOverStretch(route, L, L * 0.25 + 100, L * 0.25 + 150)).toBeCloseTo(90, 2);
    expect(bearingOverStretch(route, L, L * 0.5 + 100, L * 0.5 + 150)).toBeCloseTo(180, 2);
    expect(bearingOverStretch(route, L, L * 0.75 + 100, L * 0.75 + 150)).toBeCloseTo(270, 2);
  });

  it("lays a slightly different race distance onto the course in proportion", () => {
    const race = L * 1.02; // within the 3% tolerance
    // The first quarter of the race is still the first side.
    expect(bearingOverStretch(route, race, 100, 150)).toBeCloseTo(0, 2);
    expect(bearingOverStretch(route, race, race * 0.75 + 100, race * 0.75 + 150)).toBeCloseTo(270, 2);
  });

  it("a diagonal course is read as a diagonal", () => {
    const diagonal = makeCourse([offset(0, 0), offset(1000, 1000)]);
    expect(bearingOverStretch({ kind: "course", course: diagonal }, diagonal.distanceMeters, 100, 150)).toBeCloseTo(45, 1);
  });

  it("has no direction for an empty stretch", () => {
    expect(bearingOverStretch(route, L, 100, 100)).toBeNull();
    expect(bearingOverStretch(route, L, 200, 100)).toBeNull();
  });

  it("has no direction over a stretch where nothing was recorded (a straight line there is only a guess)", () => {
    const gap = GAP_RECORDING.gaps[0]!;
    const race = GAP_RECORDING.distanceMeters;
    const route = { kind: "course", course: GAP_RECORDING } as const;
    expect(bearingOverStretch(route, race, gap.startMeters + 10, gap.startMeters + 60)).toBeNull();
    expect(bearingOverStretch(route, race, gap.startMeters - 60, gap.startMeters + 10)).toBeNull(); // touches the gap
    const before = bearingOverStretch(route, race, 100, 150);
    expect(before).not.toBeNull();
  });
});

describe("manual directions", () => {
  it("a single bearing applies to every stretch", () => {
    const route = { kind: "single", bearing: 135 } as const;
    expect(bearingOverStretch(route, 5000, 0, 50)).toBe(135);
    expect(bearingOverStretch(route, 5000, 4950, 5000)).toBe(135);
  });

  it("an out-and-back reverses at half distance", () => {
    const route = { kind: "outAndBack", bearing: 90 } as const;
    expect(bearingOverStretch(route, 5000, 0, 50)).toBe(90);
    expect(bearingOverStretch(route, 5000, 2400, 2450)).toBe(90);
    expect(bearingOverStretch(route, 5000, 2500, 2550)).toBe(270);
    expect(bearingOverStretch(route, 5000, 4950, 5000)).toBe(270);
    expect(bearingOverStretch({ kind: "outAndBack", bearing: 300 }, 1000, 600, 650)).toBe(120); // wraps past 360
  });

  it("an unknown direction is never invented", () => {
    expect(bearingOverStretch({ kind: "unknown" }, 5000, 0, 50)).toBeNull();
  });
});

describe("turn points and fit", () => {
  it("only an out-and-back has a designed turn", () => {
    expect(turnPoints({ kind: "outAndBack", bearing: 0 }, 5000)).toEqual([2500]);
    expect(turnPoints({ kind: "single", bearing: 0 }, 5000)).toEqual([]);
    expect(turnPoints({ kind: "unknown" }, 5000)).toEqual([]);
  });

  it("a GPS course must be about as long as the race (3%)", () => {
    const loop = squareLoop(1250);
    expect(routeFitsRace({ kind: "course", course: loop }, loop.distanceMeters)).toBe(true);
    expect(routeFitsRace({ kind: "course", course: loop }, loop.distanceMeters * 1.029)).toBe(true);
    expect(routeFitsRace({ kind: "course", course: loop }, loop.distanceMeters * 1.04)).toBe(false);
    expect(routeFitsRace({ kind: "single", bearing: 0 }, 123)).toBe(true);
  });
});
