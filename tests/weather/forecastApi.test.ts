import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { GET, OPTIONS } from "../../api/forecast";
import type { ForecastReport } from "../../src/weather/forecastTypes";

const KEY = "test-key-abc123-SECRET";
const NOW = new Date("2026-12-05T18:00:00Z"); // Saturday afternoon in Nashville
const DATE = "2026-12-07";

function hour(h: number, over: object = {}) {
  const time = `${DATE} ${String(h).padStart(2, "0")}:00`;
  return {
    time_epoch: 1,
    time,
    temp_c: 5.5,
    temp_f: 41.9,
    condition: { text: "Partly cloudy ", icon: "//cdn.weatherapi.com/x.png", code: 1003 },
    wind_mph: 11.2,
    wind_kph: 18,
    wind_degree: 315,
    wind_dir: "NW",
    gust_mph: 19.5,
    gust_kph: 31.4,
    humidity: 64,
    chance_of_rain: 10,
    ...over,
  };
}

function upstreamBody(over: { location?: object; days?: object[] } = {}) {
  return {
    location: { name: "Nashville", region: "Tennessee", country: "United States of America", lat: 36.17, lon: -86.78, tz_id: "America/Chicago" },
    forecast: { forecastday: over.days ?? [{ date: DATE, day: { maxtemp_f: 50 }, hour: [hour(7), hour(8), hour(9)] }] },
    ...over,
  };
}

const reply = (body: unknown, status = 200) => new Response(typeof body === "string" ? body : JSON.stringify(body), { status });

function call(q: string | null, date: string | null = DATE) {
  const url = new URL("https://app.test/api/forecast");
  if (q !== null) url.searchParams.set("q", q);
  if (date !== null) url.searchParams.set("date", date);
  return GET(new Request(url));
}

let fetchMock: ReturnType<typeof vi.fn>;
let errorLog: ReturnType<typeof vi.spyOn>;

beforeEach(() => {
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(NOW);
  vi.stubEnv("WEATHERAPI_KEY", KEY);
  fetchMock = vi.fn(async () => reply(upstreamBody()));
  vi.stubGlobal("fetch", fetchMock);
  errorLog = vi.spyOn(console, "error").mockImplementation(() => {});
});

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

const upstreamUrl = () => new URL(String(fetchMock.mock.calls[0]?.[0]));

describe("forecast proxy: a successful lookup", () => {
  it("asks WeatherAPI.com forecast.json for exactly that day, with the server-side key", async () => {
    await call("Nashville, TN");
    expect(fetchMock).toHaveBeenCalledTimes(1);
    const url = upstreamUrl();
    expect(url.origin + url.pathname).toBe("https://api.weatherapi.com/v1/forecast.json");
    expect(url.searchParams.get("key")).toBe(KEY);
    expect(url.searchParams.get("q")).toBe("nashville, tn");
    expect(url.searchParams.get("dt")).toBe(DATE);
    expect(url.searchParams.get("days")).toBe("1");
  });

  it("returns only the small hourly report, with wind degrees, compass and gusts", async () => {
    const response = await call("Nashville");
    expect(response.status).toBe(200);
    const report = (await response.json()) as ForecastReport;
    expect(report.place).toBe("Nashville, Tennessee");
    expect(report.date).toBe(DATE);
    expect(report.hours).toHaveLength(3);
    expect(report.hours[0]).toEqual({
      time: "07:00",
      tempC: 5.5,
      tempF: 41.9,
      humidity: 64,
      condition: "Partly cloudy",
      windMph: 11.2,
      windKph: 18,
      windDegree: 315,
      windDir: "NW",
      gustMph: 19.5,
      gustKph: 31.4,
    });
    expect(JSON.stringify(report)).not.toMatch(/chance_of_rain|icon|lat|tz_id/);
  });

  it("never puts the key in a response, even for errors", async () => {
    for (const q of ["Nashville", "nowhere-land"]) {
      const text = await (await call(q)).text();
      expect(text).not.toContain(KEY);
    }
  });

  it("shares successes with the host's CDN for ten minutes and never caches errors", async () => {
    expect((await call("Nashville")).headers.get("Cache-Control")).toContain("s-maxage=600");
    expect((await call("Nashville", "not a date")).headers.get("Cache-Control")).toBe("no-store");
  });

  it("sorts hours and leaves gusts null when the provider gives none", async () => {
    fetchMock.mockResolvedValueOnce(reply(upstreamBody({ days: [{ date: DATE, hour: [hour(9, { gust_mph: undefined, gust_kph: undefined }), hour(7)] }] })));
    const report = (await (await call("Nashville")).json()) as ForecastReport;
    expect(report.hours.map((h) => h.time)).toEqual(["07:00", "09:00"]);
    expect(report.hours[1]).toMatchObject({ gustMph: null, gustKph: null });
  });

  it("picks the requested day even if the provider returns several", async () => {
    const other = { date: "2026-12-06", hour: [{ ...hour(7), time: "2026-12-06 07:00", wind_mph: 99 }] };
    fetchMock.mockResolvedValueOnce(reply(upstreamBody({ days: [other, { date: DATE, hour: [hour(7)] }] })));
    const report = (await (await call("Nashville")).json()) as ForecastReport;
    expect(report.date).toBe(DATE);
    expect(report.hours[0]!.windMph).toBe(11.2);
  });
});

describe("forecast proxy: what it refuses", () => {
  it.each([null, "", "a", "x&y=1", "<b>", "91,0", "a".repeat(81)])("a bad place %j is rejected without calling the provider", async (q) => {
    const response = await call(q);
    expect(response.status).toBe(400);
    expect(await response.json()).toEqual({ error: "bad_query" });
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it.each([null, "", "tomorrow", "2026-02-30", "12/07/2026", "2026-12-7"])("a bad date %j is rejected", async (date) => {
    const response = await call("Nashville", date);
    expect(response.status).toBe(400);
    expect(await response.json()).toEqual({ error: "bad_date" });
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("a date in the past or beyond the 14 days the provider documents is out of range, without spending a request", async () => {
    for (const date of ["2026-12-03", "2026-12-20", "2027-06-01"]) {
      const response = await call("Nashville", date);
      expect(response.status).toBe(422);
      expect(await response.json()).toEqual({ error: "out_of_range" });
    }
    expect(fetchMock).not.toHaveBeenCalled();
    // Edges that ARE allowed reach the provider: yesterday (time-zone slack) and exactly 14 days ahead.
    for (const date of ["2026-12-04", "2026-12-19"]) {
      fetchMock.mockClear();
      fetchMock.mockResolvedValueOnce(reply(upstreamBody({ days: [{ date, hour: [{ ...hour(7), time: `${date} 07:00` }] }] })));
      expect((await call("Nashville", date)).status).toBe(200);
      expect(fetchMock).toHaveBeenCalledTimes(1);
    }
  });

  it("answers for a different day than the one asked for are never passed on", async () => {
    fetchMock.mockResolvedValueOnce(reply(upstreamBody({ days: [{ date: "2026-12-05", hour: [{ ...hour(7), time: "2026-12-05 07:00" }] }] })));
    const response = await call("Nashville");
    expect(response.status).toBe(422);
    expect(await response.json()).toEqual({ error: "out_of_range" });
  });

  it("an hour whose compass label contradicts its degrees is dropped, not trusted", async () => {
    fetchMock.mockResolvedValueOnce(reply(upstreamBody({ days: [{ date: DATE, hour: [hour(7, { wind_degree: 315, wind_dir: "SE" }), hour(8)] }] })));
    const report = (await (await call("Nashville")).json()) as ForecastReport;
    expect(report.hours.map((h) => h.time)).toEqual(["08:00"]);
  });

  it("allows one compass step of rounding between degrees and label", async () => {
    fetchMock.mockResolvedValueOnce(reply(upstreamBody({ days: [{ date: DATE, hour: [hour(7, { wind_degree: 303, wind_dir: "WNW" })] }] })));
    expect(((await (await call("Nashville")).json()) as ForecastReport).hours).toHaveLength(1);
  });

  it("if every hour is unusable the answer is an error, not an empty forecast", async () => {
    fetchMock.mockResolvedValueOnce(reply(upstreamBody({ days: [{ date: DATE, hour: [hour(7, { wind_mph: "fast" }), hour(8, { humidity: 300 })] }] })));
    const response = await call("Nashville");
    expect(response.status).toBe(422);
    expect(await response.json()).toEqual({ error: "out_of_range" });
  });

  it("a place the provider doesn't know is not_found", async () => {
    fetchMock.mockResolvedValueOnce(reply({ error: { code: 1006, message: "No matching location found." } }, 400));
    const response = await call("zzzzzz");
    expect(response.status).toBe(404);
    expect(await response.json()).toEqual({ error: "not_found" });
  });
});

describe("forecast proxy: failures are plain, and never leak", () => {
  it("provider errors (bad key, quota, plan) become 'unavailable' and log only the code", async () => {
    fetchMock.mockResolvedValueOnce(reply({ error: { code: 2007, message: `quota for ${KEY}` } }, 403));
    const response = await call("Nashville");
    expect(response.status).toBe(502);
    expect(await response.json()).toEqual({ error: "unavailable" });
    const logged = errorLog.mock.calls.flat().join(" ");
    expect(logged).toMatch(/2007/);
    expect(logged).not.toContain(KEY);
  });

  it("a network failure or timeout is unavailable and the log has no URL (which holds the key)", async () => {
    fetchMock.mockRejectedValueOnce(Object.assign(new Error(`failed https://api.weatherapi.com/v1/forecast.json?key=${KEY}`), { name: "TimeoutError" }));
    const response = await call("Nashville");
    expect(response.status).toBe(502);
    expect(await response.json()).toEqual({ error: "unavailable" });
    const logged = errorLog.mock.calls.flat().join(" ");
    expect(logged).toMatch(/TimeoutError/);
    expect(logged).not.toContain(KEY);
  });

  it("an HTML or garbage reply is unavailable", async () => {
    fetchMock.mockResolvedValueOnce(reply("<html>Bad gateway</html>", 502));
    expect(await (await call("Nashville")).json()).toEqual({ error: "unavailable" });
    fetchMock.mockResolvedValueOnce(reply("<html>ok?</html>", 200));
    expect((await call("Nashville")).status).toBe(422);
  });

  it("a missing key on the server is unavailable and logged without any secret", async () => {
    vi.stubEnv("WEATHERAPI_KEY", "");
    const response = await call("Nashville");
    expect(response.status).toBe(503);
    expect(await response.json()).toEqual({ error: "unavailable" });
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("gives the provider a time limit", async () => {
    await call("Nashville");
    const init = fetchMock.mock.calls[0]?.[1] as RequestInit;
    expect(init.signal).toBeInstanceOf(AbortSignal);
  });
});

describe("forecast proxy: cross-origin access for the mobile apps", () => {
  it("allows any origin on a successful reply, without leaking the key", async () => {
    const response = await call("lubbock");
    expect(response.status).toBe(200);
    expect(response.headers.get("Access-Control-Allow-Origin")).toBe("*");
    expect(JSON.stringify([...response.headers.entries()])).not.toContain(KEY);
  });

  it("allows any origin on an error reply too (so the app can read the reason)", async () => {
    const response = await call(null);
    expect(response.status).toBe(400);
    expect(response.headers.get("Access-Control-Allow-Origin")).toBe("*");
    expect(response.headers.get("Cache-Control")).toBe("no-store");
  });

  it("answers a pre-flight check with 204 and GET-only methods", () => {
    const response = OPTIONS();
    expect(response.status).toBe(204);
    expect(response.headers.get("Access-Control-Allow-Origin")).toBe("*");
    expect(response.headers.get("Access-Control-Allow-Methods")).toBe("GET, OPTIONS");
  });
});
