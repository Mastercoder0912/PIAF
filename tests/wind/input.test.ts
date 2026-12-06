import { describe, expect, it } from "vitest";
import { daysUntil, parseDirection, parseManualWeather, parseOptional, parseRaceDate, parseStartTime, parseWindSpeedMph } from "../../src/wind/input";
import { mphToMps } from "../../src/wind/geometry";

const val = <T,>(r: { ok: boolean } & Record<string, unknown>): T => {
  if (!r.ok) throw new Error(String(r.message));
  return r.value as T;
};

describe("parseDirection", () => {
  it.each([["NW", 315], ["nne", 22.5], [" E ", 90], ["315", 315], ["315°", 315], ["0", 0], ["360", 0], ["90.5", 90.5]])("%j -> %d", (text, expected) => {
    expect(val<number>(parseDirection(text, "a direction"))).toBe(expected);
  });

  it.each(["", "  ", "north", "361", "-10", "abc", "12deg", "NNNN", "1e2"])("rejects %j with a plain message", (text) => {
    const r = parseDirection(text, "the wind direction");
    expect(r.ok).toBe(false);
    if (!r.ok) expect(r.message.length).toBeGreaterThan(10);
  });
});

describe("parseWindSpeedMph", () => {
  it("accepts 0 to 80", () => {
    expect(val<number>(parseWindSpeedMph("0"))).toBe(0);
    expect(val<number>(parseWindSpeedMph("12.5"))).toBe(12.5);
    expect(val<number>(parseWindSpeedMph("80"))).toBe(80);
  });
  it.each(["", "-1", "81", "fast", "10 mph"])("rejects %j", (t) => expect(parseWindSpeedMph(t).ok).toBe(false));
});

describe("parseOptional", () => {
  it("blank is not provided", () => expect(val<number | null>(parseOptional("  ", "Humidity", 0, 100, "%"))).toBeNull());
  it("checks the range", () => {
    expect(val<number | null>(parseOptional("45", "Humidity", 0, 100, "%"))).toBe(45);
    expect(parseOptional("101", "Humidity", 0, 100, "%").ok).toBe(false);
    expect(parseOptional("x", "Humidity", 0, 100, "%").ok).toBe(false);
  });
});

describe("parseStartTime", () => {
  it.each([["7:30", 27000], ["07:30", 27000], ["7:30 AM", 27000], ["7:30am", 27000], ["12:00 AM", 0], ["12:00 PM", 43200], ["1:05 PM", 47100], ["19:05", 68700], ["23:59", 86340]])("%j -> %d", (t, s) => {
    expect(val<number>(parseStartTime(t))).toBe(s);
  });
  it.each(["", "7", "7:3", "24:00", "7:60", "13:00 PM", "0:30 AM", "noon", "7.30"])("rejects %j", (t) => expect(parseStartTime(t).ok).toBe(false));
});

describe("parseRaceDate and daysUntil", () => {
  it("accepts real dates only", () => {
    expect(val<string>(parseRaceDate("2026-12-12"))).toBe("2026-12-12");
    expect(val<string>(parseRaceDate("2028-02-29"))).toBe("2028-02-29");
    for (const bad of ["", "2026-02-30", "2027-02-29", "12/12/2026", "2026-13-01", "2026-1-1"]) expect(parseRaceDate(bad).ok).toBe(false);
  });
  it("counts whole days across month and year ends", () => {
    expect(daysUntil("2026-12-12", "2026-12-05")).toBe(7);
    expect(daysUntil("2027-01-02", "2026-12-30")).toBe(3);
    expect(daysUntil("2026-12-04", "2026-12-05")).toBe(-1);
    expect(daysUntil("2026-12-05", "2026-12-05")).toBe(0);
  });
});

describe("parseManualWeather", () => {
  const text = (over = {}) => ({ speed: "12", from: "NW", gust: "", tempF: "", humidity: "", ...over });

  it("builds one steady wind, converted to metres per second", () => {
    const r = parseManualWeather(text({ gust: "20", tempF: "50", humidity: "60" }));
    if (!r.ok) throw new Error("expected ok");
    expect(r.weather.source).toBe("manual");
    expect(r.weather.place).toBeNull();
    expect(r.weather.samples).toHaveLength(1);
    const s = r.weather.samples[0]!;
    expect(s.speedMps).toBeCloseTo(mphToMps(12), 12);
    expect(s.fromDegrees).toBe(315);
    expect(s.gustMps).toBeCloseTo(mphToMps(20), 12);
    expect(s.tempC).toBeCloseTo(10, 9);
    expect(s.humidity).toBe(60);
  });

  it("optional fields stay null when blank", () => {
    const r = parseManualWeather(text());
    if (!r.ok) throw new Error("expected ok");
    expect(r.weather.samples[0]).toMatchObject({ gustMps: null, tempC: null, humidity: null });
  });

  it("reports every problem at once, per field", () => {
    const r = parseManualWeather({ speed: "", from: "x", gust: "9999", tempF: "hot", humidity: "200" });
    expect(r.ok).toBe(false);
    if (r.ok) return;
    expect(Object.keys(r.errors).sort()).toEqual(["from", "gust", "humidity", "speed", "tempF"]);
  });

  it("gusts cannot be lower than the wind", () => {
    const r = parseManualWeather(text({ gust: "8" }));
    expect(r.ok).toBe(false);
    if (!r.ok) expect(r.errors.gust).toMatch(/lower/);
  });
});
