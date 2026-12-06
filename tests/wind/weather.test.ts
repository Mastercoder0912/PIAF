import { describe, expect, it } from "vitest";
import { describeWind, sampleWeather, type RaceWeather, type WindSample } from "../../src/wind/weather";
import { forecastToWeather } from "../../src/weather/forecastClient";
import type { ForecastReport } from "../../src/weather/forecastTypes";

const sample = (secondsOfDay: number, speedMps: number, fromDegrees: number, extra: Partial<WindSample> = {}): WindSample => ({
  secondsOfDay, speedMps, fromDegrees, gustMps: null, tempC: null, humidity: null, condition: null, ...extra,
});
const weather = (...samples: WindSample[]): RaceWeather => ({ source: "forecast", place: "X", samples });

describe("sampleWeather", () => {
  it("a single sample applies at every time (manual entry)", () => {
    const w = weather(sample(0, 4, 90));
    expect(sampleWeather(w, 0).speedMps).toBe(4);
    expect(sampleWeather(w, 50000).fromDegrees).toBe(90);
  });

  it("holds the first and last samples outside the forecast range", () => {
    const w = weather(sample(3600, 2, 0), sample(7200, 6, 0));
    expect(sampleWeather(w, 0).speedMps).toBe(2);
    expect(sampleWeather(w, 99999).speedMps).toBe(6);
  });

  it("interpolates speed linearly between hours when the direction is steady", () => {
    const w = weather(sample(3600, 2, 90), sample(7200, 6, 90));
    expect(sampleWeather(w, 5400).speedMps).toBeCloseTo(4, 12);
    expect(sampleWeather(w, 5400).fromDegrees).toBeCloseTo(90, 9);
  });

  it("blends direction through north, not the long way round (350 and 10 degrees)", () => {
    const w = weather(sample(0, 10, 350), sample(3600, 10, 10));
    const mid = sampleWeather(w, 1800);
    expect(mid.fromDegrees === 0 || mid.fromDegrees < 1e-6 || mid.fromDegrees > 359.999999).toBe(true);
    expect(mid.speedMps).toBeCloseTo(10 * Math.cos((10 * Math.PI) / 180), 9); // vectors partly cancel sideways
  });

  it("opposite winds cancel to nothing without producing NaN", () => {
    const w = weather(sample(0, 5, 0), sample(3600, 5, 180));
    const mid = sampleWeather(w, 1800);
    expect(mid.speedMps).toBeCloseTo(0, 9);
    expect(Number.isFinite(mid.fromDegrees)).toBe(true);
  });

  it("interpolates temperature and gusts, and tolerates one side missing", () => {
    const w = weather(sample(0, 5, 0, { tempC: 0, gustMps: 8 }), sample(3600, 5, 0, { tempC: 10, gustMps: null }));
    const mid = sampleWeather(w, 1800);
    expect(mid.tempC).toBeCloseTo(5, 12);
    expect(mid.gustMps).toBe(8);
  });
});

describe("describeWind", () => {
  it("shows where the wind comes from and where it is heading, in compass terms", () => {
    const d = describeWind(sample(0, 5.36448, 315, { gustMps: 8.9408 }));
    expect(d.speedMph).toBeCloseTo(12, 6);
    expect(d.gustMph).toBeCloseTo(20, 6);
    expect(d.fromCompass).toBe("NW");
    expect(d.towardCompass).toBe("SE");
    expect(d.fromDegrees).toBe(315);
  });
});

describe("forecastToWeather", () => {
  const report: ForecastReport = {
    place: "Nashville, Tennessee",
    date: "2026-12-12",
    hours: [
      { time: "07:00", tempC: 5, tempF: 41, humidity: 70, condition: "Clear", windMph: 10, windKph: 16.1, windDegree: 270, windDir: "W", gustMph: 18, gustKph: 29 },
      { time: "08:00", tempC: 6, tempF: 42.8, humidity: 65, condition: "Sunny", windMph: 12, windKph: 19.3, windDegree: 280, windDir: "W", gustMph: null, gustKph: null },
    ],
  };

  it("converts a forecast into the model's weather: m/s, clock seconds, source recorded", () => {
    const w = forecastToWeather(report);
    expect(w.source).toBe("forecast");
    expect(w.place).toBe("Nashville, Tennessee");
    expect(w.samples.map((s) => s.secondsOfDay)).toEqual([25200, 28800]);
    expect(w.samples[0]!.speedMps).toBeCloseTo(4.4704, 9);
    expect(w.samples[0]!.fromDegrees).toBe(270);
    expect(w.samples[0]!.gustMps).toBeCloseTo(8.04672, 9);
    expect(w.samples[1]!.gustMps).toBeNull();
  });
});
