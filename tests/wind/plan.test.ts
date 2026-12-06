import { describe, expect, it } from "vitest";
import { COURSES } from "../../src/courses";
import {
  INITIAL_WIND_FORM,
  buildPlan,
  coursesFor,
  forecastKey,
  forecastProblemMessage,
  type ForecastState,
  type WindForm,
} from "../../src/wind/plan";
import type { ForecastReport } from "../../src/weather/forecastTypes";
import { deepFreeze, raceOf, squareLoop } from "./helpers";

const TODAY = "2026-12-05";
const race = raceOf(5000, 1200);
const hours = (windMph: number, windDegree: number, windDir: string) =>
  ["07:00", "08:00", "09:00"].map((time) => ({
    time, tempC: 5, tempF: 41, humidity: 70, condition: "Clear", windMph, windKph: windMph * 1.609, windDegree, windDir, gustMph: windMph * 1.5, gustKph: windMph * 2.4,
  }));
const report: ForecastReport = { place: "Nashville, Tennessee", date: "2026-12-07", hours: hours(10, 90, "E") };

const form = (over: Partial<WindForm> = {}): WindForm => ({
  ...INITIAL_WIND_FORM,
  enabled: true,
  place: "Nashville",
  date: "2026-12-07",
  startTime: "7:00 AM",
  directionMode: "single",
  bearingText: "90",
  ...over,
});
const KEY = forecastKey({ place: "Nashville", date: "2026-12-07" })!;
const ready: ForecastState = { status: "ready", key: KEY, report };
const plan = (f: WindForm, forecast: ForecastState = ready, r: typeof race | null = race) => buildPlan({ form: f, race: r, forecast, courses: COURSES, today: TODAY });

describe("disabled", () => {
  it("does nothing when the feature is off, whatever else is filled in", () => {
    const p = plan(form({ enabled: false }));
    expect(p.result).toBeNull();
    expect(p.message).toBeNull();
    expect(p.weather).toBeNull();
  });

  it("never changes the race it reads", () => {
    const frozen = deepFreeze(raceOf(5000, 1200));
    expect(() => plan(form(), ready, frozen)).not.toThrow();
    expect(plan(form({ enabled: false }), ready, frozen).result).toBeNull();
  });
});

describe("forecast weather", () => {
  it("uses the forecast for the race date when it has been loaded for this place and date", () => {
    const p = plan(form());
    expect(p.result?.kind).toBe("ok");
    if (p.result?.kind !== "ok") return;
    expect(p.result.source).toBe("forecast");
    expect(p.result.place).toBe("Nashville, Tennessee");
    expect(p.summary?.source).toBe("forecast");
    expect(p.summary?.start.fromCompass).toBe("E");
    expect(p.summary?.start.speedMph).toBeCloseTo(10, 9);
    expect(p.summary?.tempF).toBeCloseTo(41, 6);
  });

  it("the start time picks the forecast hours that match the race", () => {
    const windy: ForecastReport = { ...report, hours: [...hours(5, 90, "E").slice(0, 1), { ...hours(30, 90, "E")[1]!, time: "12:00" }] };
    const state: ForecastState = { status: "ready", key: KEY, report: windy };
    const early = plan(form({ startTime: "7:00" }), state).result;
    const noon = plan(form({ startTime: "12:00" }), state).result;
    if (early?.kind !== "ok" || noon?.kind !== "ok") throw new Error("expected ok");
    expect(noon.impactSeconds).toBeGreaterThan(early.impactSeconds);
  });

  it("without a start time the forecast can't be matched to the race: asks for it, adjusts nothing", () => {
    const p = plan(form({ startTime: "" }));
    expect(p.result).toEqual({ kind: "unavailable", reason: "no_start_time" });
    expect(p.message).toMatch(/start time/i);
  });

  it("a start time that can't be read is reported on its own field", () => {
    expect(plan(form({ startTime: "soon" })).fieldErrors.startTime).toMatch(/start time/i);
  });

  it("nothing loaded yet: says what to do, and adjusts nothing", () => {
    const p = plan(form(), { status: "idle" });
    expect(p.weather).toBeNull();
    expect(p.result).toEqual({ kind: "unavailable", reason: "no_weather" });
    expect(p.message).toMatch(/Get forecast/);
  });

  it("place or date changed since the forecast was loaded: the old forecast is NOT used", () => {
    const p = plan(form({ date: "2026-12-08" }), ready);
    expect(p.weather).toBeNull();
    expect(p.result?.kind).toBe("unavailable");
    expect(p.message).toMatch(/changed/);
    expect(plan(form({ place: "Memphis" }), ready).weather).toBeNull();
  });

  it("while loading, says so", () => {
    expect(plan(form(), { status: "loading", key: KEY }).message).toMatch(/Getting the forecast/);
  });

  it("place or date missing: asks for them", () => {
    expect(plan(form({ place: "" }), { status: "idle" }).message).toMatch(/place and date/);
    expect(plan(form({ date: "" }), { status: "idle" }).message).toMatch(/place and date/);
  });

  it.each(["not_found", "out_of_range", "unavailable", "bad_query"] as const)("a failed forecast (%s) never falls back to current weather", (problem) => {
    const p = plan(form(), { status: "error", key: KEY, problem });
    expect(p.weather).toBeNull();
    expect(p.summary).toBeNull();
    expect(p.result).toEqual({ kind: "unavailable", reason: "no_weather" });
    expect(p.message).toBe(forecastProblemMessage(problem, 2));
  });
});

describe("forecast problem messages are plain and say what to do", () => {
  it("out of range explains the plan limit and offers manual entry", () => {
    expect(forecastProblemMessage("out_of_range", 9)).toMatch(/plan/);
    expect(forecastProblemMessage("out_of_range", 9)).toMatch(/enter the weather yourself/i);
  });
  it("a past date says it has passed", () => {
    expect(forecastProblemMessage("out_of_range", -2)).toMatch(/already passed/);
  });
  it("a failure for a date several days ahead hints at the plan; a near date does not", () => {
    expect(forecastProblemMessage("unavailable", 7)).toMatch(/plan/);
    expect(forecastProblemMessage("unavailable", 1)).not.toMatch(/plan/);
    expect(forecastProblemMessage("unavailable", 1)).toMatch(/original targets are unchanged/);
  });
  it("not found and bad query tell the coach what to type", () => {
    expect(forecastProblemMessage("not_found", 1)).toMatch(/ZIP/);
    expect(forecastProblemMessage("bad_query", 1)).toMatch(/city/);
  });
});

describe("manual weather", () => {
  const manual = { speed: "10", from: "E", gust: "", tempF: "", humidity: "" };
  const m = (over = {}) => form({ weatherMode: "manual", manual: { ...manual, ...over } });

  it("uses what was typed, and says so", () => {
    const p = plan(m(), { status: "idle" });
    if (p.result?.kind !== "ok") throw new Error("expected ok");
    expect(p.result.source).toBe("manual");
    expect(p.summary?.source).toBe("manual");
    expect(p.summary?.finish).toBeNull();
  });

  it("needs no date, place or start time", () => {
    expect(plan(m({}), { status: "idle" }).result?.kind).toBe("ok");
    expect(plan({ ...m(), place: "", date: "", startTime: "" }, { status: "idle" }).result?.kind).toBe("ok");
  });

  it("a loaded forecast is ignored while manual entry is selected", () => {
    const p = plan(m({ speed: "1", from: "N" }), ready);
    if (p.result?.kind !== "ok") throw new Error("expected ok");
    expect(p.result.source).toBe("manual");
    expect(p.summary?.start.speedMph).toBeCloseTo(1, 9);
  });

  it("invalid entry points at the fields and adjusts nothing", () => {
    const p = plan(m({ speed: "windy", from: "" }), { status: "idle" });
    expect(p.result).toEqual({ kind: "unavailable", reason: "no_weather" });
    expect(Object.keys(p.manualErrors).sort()).toEqual(["from", "speed"]);
    expect(p.message).toMatch(/highlighted/);
  });

  it("nothing entered yet asks for the two essentials", () => {
    const p = plan(form({ weatherMode: "manual" }), { status: "idle" });
    expect(p.message).toMatch(/wind speed and the direction/);
  });
});

describe("course direction", () => {
  it("unknown direction: wind is still shown, nothing is adjusted", () => {
    const p = plan(form({ directionMode: "unknown" }));
    expect(p.summary).not.toBeNull();
    expect(p.result).toEqual({ kind: "unavailable", reason: "no_direction" });
    expect(p.message).toMatch(/no adjustment is made/);
  });

  it("an unreadable typed direction is never replaced by a default", () => {
    const p = plan(form({ bearingText: "somewhere" }));
    expect(p.result).toEqual({ kind: "unavailable", reason: "no_direction" });
    expect(p.fieldErrors.bearing).toMatch(/compass/);
    expect(p.message).toMatch(/no adjustment is made/);
  });

  it("a blank direction asks without scolding", () => {
    const p = plan(form({ bearingText: "" }));
    expect(p.result).toEqual({ kind: "unavailable", reason: "no_direction" });
    expect(p.fieldErrors.bearing).toBeUndefined();
  });

  it("single, out-and-back and GPS course all work and differ", () => {
    const loop = squareLoop(1250);
    const r = raceOf(loop.distanceMeters, 1200);
    const run = (f: Partial<WindForm>) => buildPlan({ form: form(f), race: r, forecast: ready, courses: [loop], today: TODAY }).result;
    const single = run({ directionMode: "single", bearingText: "90" });
    const out = run({ directionMode: "outAndBack", bearingText: "90" });
    const gps = run({ directionMode: "course", courseId: loop.id });
    for (const x of [single, out, gps]) expect(x?.kind).toBe("ok");
    if (single?.kind !== "ok" || out?.kind !== "ok" || gps?.kind !== "ok") return;
    expect(single.effect).toBe("head");
    expect(out.effect).toBe("mixed");
    expect(gps.effect).toBe("mixed");
    expect(single.impactSeconds).not.toBeCloseTo(out.impactSeconds, 1);
  });

  it("a GPS course that is not about the race's length is explained, not used", () => {
    const loop = squareLoop(1250);
    const p = buildPlan({ form: form({ directionMode: "course", courseId: loop.id }), race: raceOf(loop.distanceMeters * 1.2, 1200), forecast: ready, courses: [loop], today: TODAY });
    expect(p.result).toEqual({ kind: "unavailable", reason: "course_mismatch" });
    expect(p.message).toMatch(/can't be used for direction/);
  });

  it("a course that is not in the list is treated as unknown direction", () => {
    expect(plan(form({ directionMode: "course", courseId: "nope" })).result).toEqual({ kind: "unavailable", reason: "no_direction" });
  });

  it("only courses about the race's length are offered", () => {
    expect(coursesFor(null, COURSES)).toEqual([]);
    const fitting = coursesFor(raceOf(5000, 1200), COURSES);
    for (const c of fitting) expect(Math.abs(c.distanceMeters - 5000) / c.distanceMeters).toBeLessThanOrEqual(0.03);
  });
});

describe("no race yet", () => {
  it("asks for a calculated race first", () => {
    const p = plan(form(), ready, null);
    expect(p.result).toEqual({ kind: "unavailable", reason: "no_race" });
    expect(p.message).toMatch(/Calculate a race first/);
  });
});

describe("model settings", () => {
  it("exposure and body weight reach the model; a bad weight falls back to the default and says so", () => {
    const base = plan(form()).result;
    const open = plan(form({ exposure: "open" })).result;
    if (base?.kind !== "ok" || open?.kind !== "ok") throw new Error("expected ok");
    expect(open.impactSeconds).toBeGreaterThan(base.impactSeconds);
    const bad = plan(form({ weightLbText: "heavy" }));
    expect(bad.fieldErrors.weight).toMatch(/Body weight/);
    expect(bad.result?.kind).toBe("ok");
  });
});

describe("forecastKey", () => {
  it("is the same for the same place however it is typed, and null when unusable", () => {
    expect(forecastKey({ place: " Nashville ", date: "2026-12-07" })).toBe(forecastKey({ place: "nashville", date: "2026-12-07" }));
    expect(forecastKey({ place: "", date: "2026-12-07" })).toBeNull();
    expect(forecastKey({ place: "Nashville", date: "" })).toBeNull();
    expect(forecastKey({ place: "Nashville", date: "2026-02-30" })).toBeNull();
  });
});
