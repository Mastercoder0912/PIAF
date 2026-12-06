import { describe, expect, it } from "vitest";
import { GAP_RECORDING } from "../fixtures/gapRecording";
import { PIECE_METERS, adjustRace, effectOf, piecesOf, type AdjustmentOk, type Shares } from "../../src/wind/adjust";
import { defaultParams, EXPOSURE } from "../../src/wind/model";
import type { RouteDirection } from "../../src/wind/route";
import { mphToMps } from "../../src/wind/geometry";
import type { RaceWeather } from "../../src/wind/weather";
import { deepFreeze, raceOf, squareLoop, steady } from "./helpers";

// Reference speeds (m/s) from an independent Python implementation: 5 km in 20:00 (4.1667 m/s calm),
// a 10 mph wind at 10 m = 2.2352 m/s at the runner (exposure 0.5), 70 kg, drag area 0.3, 15 C air.
const REF = {
  head: 3.9954310597420584,
  tail: 4.198286411405297,
  cross: 4.148472075573473,
  headLow: 4.049729410253057,
  headHigh: 3.943598869995844,
  gustHead: 3.784717166340487, // 20 mph gusts
};
const V5 = 5000 / 1200;
const T = 1200;
const params = defaultParams();
const race = raceOf(5000, T);

function run(route: RouteDirection, weather: RaceWeather | null, startSecondsOfDay: number | null = null, r = race) {
  return adjustRace({ race: r, route, weather, startSecondsOfDay, params });
}
function ok(result: ReturnType<typeof run>): AdjustmentOk {
  if (result.kind !== "ok") throw new Error(`expected ok, got ${result.reason}`);
  return result;
}
const secondsFor = (speed: number, meters = 5000) => meters / speed;

describe("direct wind cases (running east at 5K, 20:00, 10 mph wind)", () => {
  const east: RouteDirection = { kind: "single", bearing: 90 };

  it("headwind (wind from the east)", () => {
    const r = ok(run(east, steady(10, 90)));
    expect(r.adjustedSeconds).toBeCloseTo((T * V5) / REF.head, 6);
    expect(r.impactSeconds).toBeGreaterThan(0);
    expect(r.effect).toBe("head");
    expect(r.shares.head).toBeCloseTo(1, 12);
  });

  it("tailwind (wind from the west)", () => {
    const r = ok(run(east, steady(10, 270)));
    expect(r.adjustedSeconds).toBeCloseTo((T * V5) / REF.tail, 6);
    expect(r.impactSeconds).toBeLessThan(0);
    expect(r.effect).toBe("tail");
  });

  it("perpendicular crosswind (wind from the north)", () => {
    for (const from of [0, 180]) {
      const r = ok(run(east, steady(10, from)));
      expect(r.adjustedSeconds).toBeCloseTo((T * V5) / REF.cross, 6);
      expect(r.effect).toBe("cross");
      expect(r.impactSeconds).toBeGreaterThan(0); // crosswind adds a little drag
    }
  });

  it("the headwind costs more time than the identical tailwind saves", () => {
    const head = ok(run(east, steady(10, 90))).impactSeconds;
    const tail = ok(run(east, steady(10, 270))).impactSeconds;
    expect(head).toBeGreaterThan(Math.abs(tail) * 3);
  });

  it("different wind speeds: a stronger headwind costs more, faster than linearly", () => {
    const at = (mph: number) => ok(run(east, steady(mph, 90))).impactSeconds;
    expect(at(5)).toBeLessThan(at(10));
    expect(at(10)).toBeLessThan(at(20));
    // Drag grows with (v + w)^2 - v^2 = 2vw + w^2: more than doubles when the wind doubles, but less than quadruples at running speed.
    expect(at(20)).toBeGreaterThan(at(10) * 2);
    expect(at(20)).toBeLessThan(at(10) * 4);
  });

  it("different course bearings: the same weather gives different effects on different roads", () => {
    const weather = steady(10, 90); // from the east
    const impact = (bearing: number) => ok(run({ kind: "single", bearing }, weather)).impactSeconds;
    expect(impact(90)).toBeGreaterThan(impact(45)); // 0 vs 45 degrees off the nose
    expect(impact(45)).toBeGreaterThan(impact(0)); // 45 vs 90 off (crosswind)
    expect(impact(0)).toBeGreaterThan(impact(315) - 1e-9); // symmetric either side
    expect(impact(0)).toBeCloseTo(impact(180), 9); // cross from the other side
    expect(impact(270)).toBeLessThan(0); // running west with a wind from the east is a tailwind
  });

  it("running with the wind: the meteorological 'from' direction is not mistaken for 'blowing toward'", () => {
    // Wind from the east blows TOWARD the west. Running west is a tailwind, running east a headwind.
    expect(ok(run({ kind: "single", bearing: 270 }, steady(12, 90))).effect).toBe("tail");
    expect(ok(run({ kind: "single", bearing: 90 }, steady(12, 90))).effect).toBe("head");
  });

  it("calm wind (under about 2 mph) is labelled calm and its effect is tiny; no wind at all changes nothing", () => {
    const r = ok(run(east, steady(0.5, 90)));
    expect(r.effect).toBe("calm");
    expect(Math.abs(r.impactSeconds)).toBeLessThan(0.005 * T); // under half a percent, still continuous with stronger winds
    expect(ok(run(east, steady(0, 90))).adjustedSeconds).toBeCloseTo(T, 9);
    expect(ok(run(east, steady(0, 90))).impactSeconds).toBeCloseTo(0, 9);
  });

  it("temperature changes the air density, so a cold day costs more than a warm one", () => {
    const cold = ok(run(east, steady(10, 90, { tempC: -10 }))).impactSeconds;
    const warm = ok(run(east, steady(10, 90, { tempC: 30 }))).impactSeconds;
    expect(cold).toBeGreaterThan(warm);
  });
});

describe("range and gusts", () => {
  const east: RouteDirection = { kind: "single", bearing: 90 };

  it("the plausible range uses the low and high drag areas (independent reference)", () => {
    const r = ok(run(east, steady(10, 90)));
    expect(r.impactLowSeconds).toBeCloseTo((T * V5) / REF.headLow - T, 6);
    expect(r.impactHighSeconds).toBeCloseTo((T * V5) / REF.headHigh - T, 6);
    expect(r.impactLowSeconds).toBeLessThan(r.impactSeconds);
    expect(r.impactSeconds).toBeLessThan(r.impactHighSeconds);
  });

  it("the gust figure is a separate sensitivity, never the estimate", () => {
    const r = ok(run(east, steady(10, 90, { gustMps: mphToMps(20) })));
    expect(r.impactGustSeconds).toBeCloseTo((T * V5) / REF.gustHead - T, 6);
    expect(r.impactGustSeconds!).toBeGreaterThan(r.impactSeconds);
    expect(r.adjustedSeconds).toBeCloseTo((T * V5) / REF.head, 6); // main estimate unchanged by gusts
  });

  it("no gust data means no gust figure", () => {
    expect(ok(run(east, steady(10, 90))).impactGustSeconds).toBeNull();
  });

  it("a gust below the steady wind is ignored rather than trusted", () => {
    const r = ok(run(east, steady(10, 90, { gustMps: mphToMps(5) })));
    expect(r.impactGustSeconds).toBeCloseTo(r.impactSeconds, 9);
  });
});

describe("out-and-back courses are computed separately in each direction", () => {
  const route: RouteDirection = { kind: "outAndBack", bearing: 90 };

  it("headwind out, tailwind back", () => {
    const r = ok(run(route, steady(10, 90)));
    const expected = 2500 / REF.head + 2500 / REF.tail;
    expect(r.adjustedSeconds).toBeCloseTo(expected * (T / (5000 / V5)), 6);
    expect(r.effect).toBe("mixed");
    expect(r.shares.head).toBeCloseTo(0.5, 9);
    expect(r.shares.tail).toBeCloseTo(0.5, 9);
  });

  it("is slower than the original overall, because the headwind costs more than the tailwind gives back", () => {
    expect(ok(run(route, steady(10, 90))).impactSeconds).toBeGreaterThan(0);
  });

  it("each leg reflects its own direction", () => {
    const r = ok(run(route, steady(10, 90)));
    const first = r.rows[0]!; // 0 to 1 mile: all outbound
    const last = r.rows[r.rows.length - 1]!; // 3.1 miles to the finish: all on the way back
    expect(first.effect).toBe("head");
    expect(first.legImpactSeconds).toBeGreaterThan(0);
    expect(last.effect).toBe("tail");
    expect(last.legImpactSeconds).toBeLessThan(0);
    const turnLeg = r.rows[1]!; // 1 to 2 miles holds the turn
    expect(turnLeg.effect).toBe("mixed");
  });

  it("a crosswind out-and-back stays a crosswind both ways", () => {
    const r = ok(run(route, steady(10, 0)));
    expect(r.effect).toBe("cross");
    expect(r.adjustedSeconds).toBeCloseTo((T * V5) / REF.cross, 6);
  });
});

describe("loops and courses with many direction changes", () => {
  const loop = squareLoop(1250);
  const route: RouteDirection = { kind: "course", course: loop };

  it("head, cross, tail, cross around a square with the wind from the north", () => {
    const r = ok(run(route, steady(10, 0)));
    // A piece that straddles a corner is read along the diagonal, so allow a fraction of a second per corner.
    const expected = (5000 / 4) * (1 / REF.head + 1 / REF.tail + 2 / REF.cross);
    expect(r.adjustedSeconds).toBeCloseTo(expected * (T / (5000 / V5)), 0);
    expect(Math.abs(r.adjustedSeconds - expected * (T / (5000 / V5)))).toBeLessThan(0.3);
    expect(r.effect).toBe("mixed");
    expect(r.shares.head).toBeCloseTo(0.25, 1);
    expect(r.shares.tail).toBeCloseTo(0.25, 1);
    expect(r.shares.cross).toBeCloseTo(0.5, 1);
  });

  it("the effect changes from leg to leg as the heading changes", () => {
    const r = ok(run(route, steady(10, 0)));
    expect(r.rows[0]!.effect).toBe("head"); // mostly the northbound side
    expect(r.rows[1]!.effect).toBe("mixed"); // east then south
    expect(r.rows[0]!.legImpactSeconds).toBeGreaterThan(0);
  });

  it("a loop in a wind that is always across the path is not mistaken for a single bearing", () => {
    // Wind from the north-east: the loop gets head, cross and tail parts, not one number for the whole race.
    const r = ok(run(route, steady(10, 45)));
    expect(r.shares.head).toBeGreaterThan(0.2);
    expect(r.shares.tail).toBeGreaterThan(0.2);
  });

  it("a loop wind from the north gives the same total whichever corner the loop is run from the other way round? (reversing swaps head and tail but not the total)", () => {
    const clockwise = ok(run(route, steady(10, 0))).adjustedSeconds;
    const reversed = ok(
      run(
        { kind: "course", course: { ...loop, points: [...loop.points].reverse().map(([a, b, c, d]) => [a, b, c, loop.distanceMeters - d] as const) } as typeof loop },
        steady(10, 0),
      ),
    ).adjustedSeconds;
    expect(Math.abs(clockwise - reversed)).toBeLessThan(0.3);
  });
});

describe("what is not known is not invented", () => {
  it("unknown direction: no adjustment at all", () => {
    expect(run({ kind: "unknown" }, steady(10, 90))).toEqual({ kind: "unavailable", reason: "no_direction" });
  });

  it("no weather: no adjustment", () => {
    expect(run({ kind: "single", bearing: 90 }, null)).toEqual({ kind: "unavailable", reason: "no_weather" });
  });

  it("no calculated race: nothing to adjust", () => {
    expect(adjustRace({ race: null, route: { kind: "single", bearing: 0 }, weather: steady(5, 0), startSecondsOfDay: null, params })).toEqual({
      kind: "unavailable",
      reason: "no_race",
    });
  });

  it("a GPS course of the wrong length is refused, not stretched", () => {
    const loop = squareLoop(1250);
    expect(run({ kind: "course", course: loop }, steady(10, 0), null, raceOf(loop.distanceMeters * 1.1, 1200))).toEqual({
      kind: "unavailable",
      reason: "course_mismatch",
    });
  });

  it("a multi-hour forecast needs a start time", () => {
    const forecast: RaceWeather = {
      source: "forecast",
      place: "X",
      samples: [0, 3600].map((s) => ({ secondsOfDay: s, speedMps: 3, fromDegrees: 90, gustMps: null, tempC: 10, humidity: 50, condition: "Clear" })),
    };
    expect(run({ kind: "single", bearing: 90 }, forecast, null)).toEqual({ kind: "unavailable", reason: "no_start_time" });
  });

  it("stretches over an unrecorded gap are left exactly as targeted, and the share is reported", () => {
    const g = GAP_RECORDING;
    const r = ok(
      adjustRace({ race: raceOf(g.distanceMeters, 1200), route: { kind: "course", course: g }, weather: steady(15, 0), startSecondsOfDay: null, params }),
    );
    expect(r.shares.unadjusted).toBeGreaterThan(0.03);
    expect(r.shares.unadjusted).toBeLessThan(0.07);
    const total = r.shares.head + r.shares.tail + r.shares.cross + r.shares.calm + r.shares.unadjusted;
    expect(total).toBeCloseTo(1, 9);
  });

  it("with no recorded direction anywhere, the effect is 'unknown' (never a made-up label)", () => {
    expect(effectOf({ head: 0, tail: 0, cross: 0, calm: 0, unadjusted: 1 })).toBe("unknown");
  });
});

describe("forecast timelines (wind that changes during the race)", () => {
  const east: RouteDirection = { kind: "single", bearing: 90 };
  const hour = (h: number, mph: number, from = 90) => ({
    secondsOfDay: h * 3600, speedMps: mphToMps(mph), fromDegrees: from, gustMps: null, tempC: null, humidity: 50, condition: "Clear",
  });
  const forecast = (...samples: ReturnType<typeof hour>[]): RaceWeather => ({ source: "forecast", place: "Nashville, Tennessee", samples });

  it("uses the wind at the clock time of each stretch of the race", () => {
    const calmThenWindy = forecast(hour(7, 0), hour(8, 20));
    const early = ok(run(east, calmThenWindy, 7 * 3600)).impactSeconds; // race 7:00 to 7:20: wind rising from 0 toward ~13 mph
    const late = ok(run(east, calmThenWindy, 7.75 * 3600)).impactSeconds; // race starts when it is already ~15 mph
    expect(early).toBeGreaterThan(0);
    expect(late).toBeGreaterThan(early);
  });

  it("falls between a steady light wind and a steady strong wind when it changes between them", () => {
    const light = ok(run(east, steady(10, 90))).impactSeconds;
    const strong = ok(run(east, steady(20, 90))).impactSeconds;
    const changing = ok(run(east, forecast(hour(7, 10), hour(8, 20)), 7 * 3600)).impactSeconds;
    expect(changing).toBeGreaterThan(light);
    expect(changing).toBeLessThan(strong);
  });

  it("before the first forecast hour, the first hour is used (it is not extrapolated)", () => {
    const constant = ok(run(east, steady(10, 90))).adjustedSeconds;
    const fromForecast = ok(run(east, forecast(hour(7, 10), hour(8, 30)), 3 * 3600)).adjustedSeconds;
    expect(fromForecast).toBeCloseTo(constant, 9);
  });

  it("reports the wind at the start and near the finish", () => {
    const r = ok(run(east, forecast(hour(7, 10, 90), hour(8, 20, 90)), 7 * 3600));
    expect(r.windAtStart.speedMph).toBeCloseTo(10, 6);
    expect(r.windAtFinish.speedMph).toBeCloseTo(10 + 10 * (1200 / 3600), 6);
    expect(r.source).toBe("forecast");
    expect(r.place).toBe("Nashville, Tennessee");
  });
});

describe("rows and totals are consistent, and the original is never touched", () => {
  const east: RouteDirection = { kind: "single", bearing: 90 };

  it("leg times add up to the total, and the last cumulative time is the adjusted finish", () => {
    const r = ok(run(east, steady(10, 90)));
    expect(r.rows.map((row) => row.legAdjustedSeconds).reduce((a, b) => a + b, 0)).toBeCloseTo(r.adjustedSeconds, 9);
    expect(r.rows[r.rows.length - 1]!.adjustedSeconds).toBeCloseTo(r.adjustedSeconds, 9);
    expect(r.rows.map((row) => row.legImpactSeconds).reduce((a, b) => a + b, 0)).toBeCloseTo(r.impactSeconds, 9);
    for (let i = 1; i < r.rows.length; i++) expect(r.rows[i]!.adjustedSeconds).toBeGreaterThan(r.rows[i - 1]!.adjustedSeconds);
  });

  it("each row carries the engine's own original cumulative time", () => {
    const r = ok(run(east, steady(10, 90)));
    r.rows.forEach((row, i) => {
      expect(row.originalSeconds).toBe(race.splits[i]!.targetTimeSeconds);
      expect(row.distanceMeters).toBe(race.splits[i]!.distanceMeters);
    });
    expect(r.originalSeconds).toBe(race.totalTimeSeconds);
  });

  it("paces are seconds per mile", () => {
    const r = ok(run(east, steady(10, 90)));
    expect(r.originalPace).toBeCloseTo(T / (5000 / 1609.344), 9);
    expect(r.adjustedPace).toBeCloseTo(r.adjustedSeconds / (5000 / 1609.344), 9);
  });

  it("does not modify the race it was given (deep-frozen input does not throw)", () => {
    const frozen = deepFreeze(raceOf(5000, T));
    expect(() => run(east, steady(10, 90), null, frozen)).not.toThrow();
    expect(frozen.totalTimeSeconds).toBe(T);
  });

  it("the athlete's exposure and weight settings change the answer in the expected direction", () => {
    const base = ok(run(east, steady(10, 90))).impactSeconds;
    const open = ok(adjustRace({ race, route: east, weather: steady(10, 90), startSecondsOfDay: null, params: defaultParams({ exposureFactor: EXPOSURE.open }) })).impactSeconds;
    const sheltered = ok(adjustRace({ race, route: east, weather: steady(10, 90), startSecondsOfDay: null, params: defaultParams({ exposureFactor: EXPOSURE.sheltered }) })).impactSeconds;
    expect(open).toBeGreaterThan(base);
    expect(sheltered).toBeLessThan(base);
    const light = ok(adjustRace({ race, route: east, weather: steady(10, 90), startSecondsOfDay: null, params: defaultParams({ massKg: 50 }) })).impactSeconds;
    expect(light).toBeGreaterThan(base);
  });
});

describe("pieces", () => {
  it("cuts a leg into even pieces no longer than the limit that exactly cover it", () => {
    const pieces = piecesOf(100, 1709.344, []);
    expect(pieces[0]![0]).toBe(100);
    expect(pieces[pieces.length - 1]![1]).toBeCloseTo(1709.344, 9);
    for (let i = 0; i < pieces.length; i++) {
      expect(pieces[i]![1] - pieces[i]![0]).toBeLessThanOrEqual(PIECE_METERS + 1e-9);
      if (i > 0) expect(pieces[i]![0]).toBe(pieces[i - 1]![1]);
    }
  });

  it("always cuts at a turn", () => {
    const pieces = piecesOf(2400, 2600, [2500]);
    expect(pieces.some(([, end]) => end === 2500)).toBe(true);
    expect(pieces.every(([a, b]) => !(a < 2500 && b > 2500))).toBe(true);
  });

  it("ignores turns outside the stretch", () => {
    expect(piecesOf(0, 100, [5000])).toEqual([[0, 50], [50, 100]]);
  });
});

describe("effect labels", () => {
  const shares = (s: Partial<Shares>): Shares => ({ head: 0, tail: 0, cross: 0, calm: 0, unadjusted: 0, ...s });
  it("a single effect must cover 70% of the known distance to name it", () => {
    expect(effectOf(shares({ head: 0.7, tail: 0.3 }))).toBe("head");
    expect(effectOf(shares({ head: 0.69, tail: 0.31 }))).toBe("mixed");
    expect(effectOf(shares({ cross: 1 }))).toBe("cross");
    expect(effectOf(shares({ tail: 0.5, head: 0.5 }))).toBe("mixed");
    expect(effectOf(shares({ calm: 1 }))).toBe("calm");
  });

  it("ignores the unknown part when judging the known part", () => {
    expect(effectOf(shares({ head: 0.8, unadjusted: 0.2 }))).toBe("head");
  });
});
