import { describe, expect, it } from "vitest";
import {
  bearingBetween,
  classifyAngle,
  compassBearing,
  compassPoint,
  normalizeDegrees,
  signedAngleBetween,
  windBlowingToward,
  windComponents,
} from "../../src/wind/geometry";

describe("compass names", () => {
  it.each([
    [0, "N"], [11.24, "N"], [11.25, "NNE"], [22.5, "NNE"], [45, "NE"], [90, "E"], [135, "SE"], [180, "S"], [225, "SW"],
    [270, "W"], [315, "NW"], [337.5, "NNW"], [348.74, "NNW"], [348.75, "N"], [359.9, "N"], [360, "N"], [-90, "W"], [450, "E"],
  ])("%d degrees is %s", (degrees, name) => {
    expect(compassPoint(degrees)).toBe(name);
  });

  it("round-trips every 16-point name through its bearing", () => {
    for (let i = 0; i < 16; i++) expect(compassBearing(compassPoint(i * 22.5))).toBe(i * 22.5);
  });

  it("reads names in any case and rejects non-names", () => {
    expect(compassBearing("nw")).toBe(315);
    expect(compassBearing(" SSE ")).toBe(157.5);
    expect(compassBearing("north")).toBeNull();
    expect(compassBearing("")).toBeNull();
  });
});

describe("angles", () => {
  it("normalizes into [0, 360)", () => {
    expect(normalizeDegrees(360)).toBe(0);
    expect(normalizeDegrees(-1)).toBe(359);
    expect(normalizeDegrees(725)).toBe(5);
    expect(normalizeDegrees(-1e-15)).toBe(0);
  });

  it("gives the smallest signed angle", () => {
    expect(signedAngleBetween(350, 10)).toBe(20);
    expect(signedAngleBetween(10, 350)).toBe(-20);
    expect(signedAngleBetween(0, 180)).toBe(180);
    expect(signedAngleBetween(90, 90)).toBe(0);
  });

  it("the wind blows TOWARD the opposite of where it comes from", () => {
    expect(windBlowingToward(315)).toBe(135); // from the NW, heading SE
    expect(windBlowingToward(0)).toBe(180);
    expect(windBlowingToward(270)).toBe(90);
  });
});

describe("bearingBetween", () => {
  it("north, east, south and west", () => {
    expect(bearingBetween(36, -86, 36.001, -86)).toBeCloseTo(0, 6);
    expect(bearingBetween(36, -86, 36, -85.999)).toBeCloseTo(90, 6);
    expect(bearingBetween(36, -86, 35.999, -86)).toBeCloseTo(180, 6);
    expect(bearingBetween(36, -86, 36, -86.001)).toBeCloseTo(270, 6);
  });

  it("diagonals use true distance (longitude degrees shrink with latitude)", () => {
    // At 60 degrees latitude one degree of longitude is half as long as one of latitude.
    // Moving 0.001 deg north and 0.002 deg east is equal distances: a 45 degree bearing.
    expect(bearingBetween(60, 10, 60.001, 10.002)).toBeCloseTo(45, 1);
  });

  it("has no direction between identical points", () => {
    expect(bearingBetween(36, -86, 36, -86)).toBeNull();
  });
});

describe("wind components (meteorological wind-from, compass bearings)", () => {
  const W = 10;

  it("a direct headwind: running north, wind from the north", () => {
    const c = windComponents(W, 0, 0);
    expect(c.headwind).toBeCloseTo(W, 12);
    expect(c.crosswind).toBeCloseTo(0, 12);
    expect(classifyAngle(c.relativeAngle)).toBe("head");
  });

  it("a direct tailwind: running north, wind from the south", () => {
    const c = windComponents(W, 180, 0);
    expect(c.headwind).toBeCloseTo(-W, 12);
    expect(c.crosswind).toBeCloseTo(0, 12);
    expect(classifyAngle(c.relativeAngle)).toBe("tail");
  });

  it("a perpendicular crosswind from either side has no along-track part", () => {
    for (const from of [90, 270]) {
      const c = windComponents(W, from, 0);
      expect(c.headwind).toBe(0);
      expect(c.crosswind).toBeCloseTo(W, 12);
      expect(classifyAngle(c.relativeAngle)).toBe("cross");
    }
  });

  it("is about the angle between the two bearings, not their absolute values", () => {
    // Same relative geometry rotated around the compass.
    for (const travel of [0, 37, 90, 181, 270, 359]) {
      const head = windComponents(W, travel, travel);
      expect(head.headwind).toBeCloseTo(W, 10);
      const tail = windComponents(W, travel + 180, travel);
      expect(tail.headwind).toBeCloseTo(-W, 10);
      const cross = windComponents(W, travel + 90, travel);
      expect(cross.headwind).toBeCloseTo(0, 10);
      expect(cross.crosswind).toBeCloseTo(W, 10);
    }
  });

  it("splits a 45 degree wind into equal parts: W cos 45 and W sin 45", () => {
    const c = windComponents(10, 45, 0);
    expect(c.headwind).toBeCloseTo(7.0710678, 6);
    expect(c.crosswind).toBeCloseTo(7.0710678, 6);
  });

  it("wraps through north: wind from 10 degrees while running at 350 is 20 degrees off the nose", () => {
    const c = windComponents(10, 10, 350);
    expect(c.relativeAngle).toBe(20);
    expect(c.headwind).toBeCloseTo(10 * Math.cos((20 * Math.PI) / 180), 10);
  });

  it("the along-track part scales linearly with wind speed", () => {
    const a = windComponents(5, 30, 0).headwind;
    const b = windComponents(10, 30, 0).headwind;
    expect(b).toBeCloseTo(2 * a, 12);
  });

  it("a wind that blows toward the runner's direction is a tailwind (meteorological, not 'blowing toward')", () => {
    // Running east (90). Wind FROM the west (270) blows toward the east: a tailwind.
    expect(windComponents(8, 270, 90).headwind).toBeCloseTo(-8, 12);
    // Wind FROM the east (90) blows toward the west: a headwind for an eastbound runner.
    expect(windComponents(8, 90, 90).headwind).toBeCloseTo(8, 12);
  });

  it("negative speeds count as no wind", () => {
    expect(windComponents(-3, 0, 0).headwind).toBe(0);
  });
});

describe("head / tail / cross thresholds", () => {
  it.each([
    [0, "head"], [44.99, "head"], [45, "head"], [45.01, "cross"], [90, "cross"], [134.99, "cross"], [135, "tail"], [180, "tail"],
    [-45, "head"], [-45.01, "cross"], [-135, "tail"], [-179, "tail"],
  ])("a relative angle of %d is %s", (angle, expected) => {
    expect(classifyAngle(angle)).toBe(expected);
  });
});
