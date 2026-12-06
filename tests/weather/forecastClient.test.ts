import { describe, expect, it, vi } from "vitest";
import { ForecastCache, fetchForecast, isForecastReport, FORECAST_CACHE_TTL_MS } from "../../src/weather/forecastClient";
import type { ForecastReport } from "../../src/weather/forecastTypes";

const REPORT: ForecastReport = {
  place: "Nashville, Tennessee",
  date: "2026-12-07",
  hours: [{ time: "07:00", tempC: 5, tempF: 41, humidity: 70, condition: "Clear", windMph: 10, windKph: 16, windDegree: 90, windDir: "E", gustMph: null, gustKph: null }],
};
const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status });

describe("fetchForecast", () => {
  it("calls our own endpoint with the place and date, never the provider", async () => {
    const fetchImpl = vi.fn(async () => json(REPORT));
    const result = await fetchForecast("nashville, tn", "2026-12-07", fetchImpl as unknown as typeof fetch);
    expect(result).toEqual({ ok: true, report: REPORT });
    const url = String((fetchImpl.mock.calls[0] as unknown[])[0]);
    expect(url).toBe("/api/forecast?q=nashville%2C%20tn&date=2026-12-07");
    expect(url).not.toMatch(/weatherapi|key/);
  });

  it("a reply for a different day than asked is treated as no forecast (never shown)", async () => {
    const wrongDay = json({ ...REPORT, date: "2026-12-05" });
    expect(await fetchForecast("x", "2026-12-07", (async () => wrongDay) as unknown as typeof fetch)).toEqual({ ok: false, error: "out_of_range" });
  });

  it.each([
    ["bad_query", 400], ["bad_date", 400], ["not_found", 404], ["out_of_range", 422], ["unavailable", 502],
  ] as const)("passes the plain error %s through", async (error, status) => {
    expect(await fetchForecast("x", "2026-12-07", (async () => json({ error }, status)) as unknown as typeof fetch)).toEqual({ ok: false, error });
  });

  it("unknown error text becomes 'unavailable'", async () => {
    expect(await fetchForecast("x", "2026-12-07", (async () => json({ error: "weird" }, 500)) as unknown as typeof fetch)).toEqual({ ok: false, error: "unavailable" });
  });

  it("an HTML page, malformed data or an empty hour list is not a forecast", async () => {
    for (const body of ["<html>404</html>", JSON.stringify({ ...REPORT, hours: [] }), JSON.stringify({ ...REPORT, hours: [{ time: "7am" }] }), "null"]) {
      const r = await fetchForecast("x", "2026-12-07", (async () => new Response(body, { status: 200 })) as unknown as typeof fetch);
      expect(r.ok).toBe(false);
    }
  });

  it("offline, blocked or timed out becomes 'unavailable' and never throws", async () => {
    expect(await fetchForecast("x", "2026-12-07", (async () => { throw new TypeError("Failed to fetch"); }) as unknown as typeof fetch)).toEqual({ ok: false, error: "unavailable" });
    expect(await fetchForecast("x", "2026-12-07", (async () => { throw new DOMException("t", "TimeoutError"); }) as unknown as typeof fetch)).toEqual({ ok: false, error: "unavailable" });
  });

  it("gives the request a time limit", async () => {
    const fetchImpl = vi.fn(async () => json(REPORT));
    await fetchForecast("x", "2026-12-07", fetchImpl as unknown as typeof fetch);
    expect(((fetchImpl.mock.calls[0] as unknown[])[1] as RequestInit).signal).toBeInstanceOf(AbortSignal);
  });
});

describe("isForecastReport", () => {
  it("accepts a good report and checks the date when one is expected", () => {
    expect(isForecastReport(REPORT)).toBe(true);
    expect(isForecastReport(REPORT, "2026-12-07")).toBe(true);
    expect(isForecastReport(REPORT, "2026-12-08")).toBe(false);
  });
  it("rejects out-of-range wind degrees and negative speeds", () => {
    const bad = (hour: object) => ({ ...REPORT, hours: [{ ...REPORT.hours[0]!, ...hour }] });
    expect(isForecastReport(bad({ windDegree: 400 }))).toBe(false);
    expect(isForecastReport(bad({ windMph: -3 }))).toBe(false);
    expect(isForecastReport(bad({ time: "7:00" }))).toBe(false);
  });
});

describe("ForecastCache", () => {
  it("keeps a forecast for ten minutes, then forgets it", () => {
    const cache = new ForecastCache();
    cache.set("a|2026-12-07", REPORT, 1000);
    expect(cache.get("a|2026-12-07", 1000 + FORECAST_CACHE_TTL_MS - 1)).toBe(REPORT);
    expect(cache.get("a|2026-12-07", 1000 + FORECAST_CACHE_TTL_MS)).toBeNull();
  });
  it("is keyed by place and date and holds a bounded number", () => {
    const cache = new ForecastCache();
    for (let i = 0; i < 30; i++) cache.set(`p${i}|d`, REPORT, 0);
    expect(cache.get("p0|d", 1)).toBeNull();
    expect(cache.get("p29|d", 1)).toBe(REPORT);
    expect(cache.get("other|d", 1)).toBeNull();
  });
  it("a clock that went backwards doesn't keep entries alive", () => {
    const cache = new ForecastCache();
    cache.set("a|d", REPORT, 5000);
    expect(cache.get("a|d", 100)).toBeNull();
  });
  it("clear forgets everything", () => {
    const cache = new ForecastCache();
    cache.set("a|d", REPORT, 0);
    cache.clear();
    expect(cache.get("a|d", 1)).toBeNull();
  });
});
