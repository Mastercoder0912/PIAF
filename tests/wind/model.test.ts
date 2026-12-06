import { describe, expect, it } from "vitest";
import {
  DRAG_AREA_HIGH,
  DRAG_AREA_LOW,
  airDensityKgM3,
  defaultParams,
  equalEffortSpeed,
  paceChangeSecondsPerMile,
} from "../../src/wind/model";

// Expected values come from an independent Python implementation of the same equations (scratchpad/wind_ref.py),
// so these are not the TypeScript checking itself.
const V0 = 1609.344 / 360; // a 6:00 mile
const params = defaultParams();

describe("air density", () => {
  it("follows temperature at sea-level pressure", () => {
    expect(airDensityKgM3(15)).toBeCloseTo(1.2250123, 6);
    expect(airDensityKgM3(-10)).toBeCloseTo(1.3413919, 6);
    expect(airDensityKgM3(35)).toBeLessThan(airDensityKgM3(15));
  });

  it("falls back safely on nonsense", () => {
    expect(airDensityKgM3(Number.NaN)).toBe(1.2);
    expect(Number.isFinite(airDensityKgM3(-500))).toBe(true);
  });
});

describe("equalEffortSpeed against the independent reference", () => {
  it.each([
    ["3 m/s headwind", 3, 0, 4.200964833369095],
    ["3 m/s tailwind", -3, 0, 4.515068903647892],
    ["3 m/s crosswind", 0, 3, 4.436480403345206],
    ["3 m/s at 45 degrees", 3 * Math.cos(Math.PI / 4), 3 * Math.sin(Math.PI / 4), 4.271651370737327],
    ["6 m/s headwind", 6, 0, 3.871762723763524],
    ["6 m/s tailwind", -6, 0, 4.526494652610756],
  ])("%s", (_name, head, cross, expected) => {
    expect(equalEffortSpeed(V0, head, cross, params)).toBeCloseTo(expected, 8);
  });

  it("drag area changes the size of the effect (low / high bounds)", () => {
    expect(equalEffortSpeed(V0, 3, 0, { ...params, dragAreaM2: DRAG_AREA_LOW })).toBeCloseTo(4.284519025171374, 8);
    expect(equalEffortSpeed(V0, 3, 0, { ...params, dragAreaM2: DRAG_AREA_HIGH })).toBeCloseTo(4.122687732322401, 8);
  });

  it("body mass changes the effect (a lighter athlete is slowed more)", () => {
    expect(equalEffortSpeed(V0, 3, 0, { ...params, massKg: 50 })).toBeCloseTo(4.107612460991678, 8);
  });

  it("colder, denser air makes a headwind cost more", () => {
    expect(equalEffortSpeed(V0, 3, 0, { ...params, airDensity: airDensityKgM3(-10) })).toBeCloseTo(4.1781449056820215, 8);
  });

  it("a slower athlete loses more TIME (but a smaller share of speed relative to cost) in the same wind", () => {
    expect(equalEffortSpeed(3.0, 3, 0, params)).toBeCloseTo(2.8597369601834366, 8);
    const slow = paceChangeSecondsPerMile(3.0, 3, 0, params);
    const fast = paceChangeSecondsPerMile(V0, 3, 0, params);
    expect(slow).toBeGreaterThan(fast);
  });
});

describe("physical sanity", () => {
  it("no wind changes nothing, exactly", () => {
    expect(equalEffortSpeed(V0, 0, 0, params)).toBe(V0);
  });

  it("a headwind slows, a tailwind speeds up, a crosswind slows a little", () => {
    expect(equalEffortSpeed(V0, 3, 0, params)).toBeLessThan(V0);
    expect(equalEffortSpeed(V0, -3, 0, params)).toBeGreaterThan(V0);
    const cross = equalEffortSpeed(V0, 0, 3, params);
    expect(cross).toBeLessThan(V0);
    expect(cross).toBeGreaterThan(equalEffortSpeed(V0, 3, 0, params));
  });

  it("a tailwind helps much less than the same headwind hurts (Davies 1980 efficiencies)", () => {
    const loss = V0 - equalEffortSpeed(V0, 3, 0, params);
    const gain = equalEffortSpeed(V0, -3, 0, params) - V0;
    expect(gain).toBeGreaterThan(0);
    expect(gain).toBeLessThan(loss / 3);
  });

  it("stronger wind has a larger effect, growing faster than linearly for a headwind", () => {
    const loss = (w: number) => V0 - equalEffortSpeed(V0, w, 0, params);
    expect(loss(4)).toBeGreaterThan(loss(2));
    expect(loss(6)).toBeGreaterThan(loss(3) * 2);
  });

  it("is monotonic: more headwind never speeds the athlete up", () => {
    let last = Infinity;
    for (let w = 0; w <= 12; w += 0.5) {
      const v = equalEffortSpeed(V0, w, 0, params);
      expect(v).toBeLessThanOrEqual(last + 1e-12);
      last = v;
    }
  });

  it("never returns nonsense for extreme or degenerate inputs", () => {
    expect(equalEffortSpeed(0, 5, 0, params)).toBe(0);
    expect(Number.isFinite(equalEffortSpeed(V0, 40, 0, params))).toBe(true);
    expect(equalEffortSpeed(V0, 40, 0, params)).toBeGreaterThan(0);
    expect(Number.isFinite(equalEffortSpeed(V0, -40, 40, params))).toBe(true);
  });

  it("pace change is positive for a headwind and negative for a tailwind", () => {
    expect(paceChangeSecondsPerMile(V0, 3, 0, params)).toBeGreaterThan(5);
    expect(paceChangeSecondsPerMile(V0, -3, 0, params)).toBeLessThan(0);
  });
});
