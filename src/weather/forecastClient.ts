import type { ForecastErrorCode, ForecastHour, ForecastReport } from "./forecastTypes";
import { apiUrl } from "./apiBase";
import { REQUEST_TIMEOUT_MS } from "./client";
import { mphToMps } from "../wind/geometry";
import type { RaceWeather } from "../wind/weather";

/**
 * Browser side of the forecast feature. Like the weather client it only talks to our own endpoint (/api/forecast), never to
 * WeatherAPI.com, and it checks everything it gets back. It never throws and never substitutes current weather for a forecast.
 */

export const FORECAST_ENDPOINT = "/api/forecast";
export const FORECAST_CACHE_TTL_MS = 10 * 60 * 1000;
const MAX_CACHE_ENTRIES = 20;

export type ForecastResult = { ok: true; report: ForecastReport } | { ok: false; error: ForecastErrorCode };

const isNumber = (value: unknown): value is number => typeof value === "number" && Number.isFinite(value);
const isText = (value: unknown): value is string => typeof value === "string";
const isNumberOrNull = (value: unknown): value is number | null => value === null || isNumber(value);

function isForecastHour(value: unknown): value is ForecastHour {
  if (typeof value !== "object" || value === null) return false;
  const v = value as Record<string, unknown>;
  return (
    isText(v.time) &&
    /^\d{2}:\d{2}$/.test(v.time) &&
    isNumber(v.tempC) &&
    isNumber(v.tempF) &&
    isNumber(v.humidity) &&
    isText(v.condition) &&
    isNumber(v.windMph) &&
    v.windMph >= 0 &&
    isNumber(v.windKph) &&
    isNumber(v.windDegree) &&
    v.windDegree >= 0 &&
    v.windDegree <= 360 &&
    isText(v.windDir) &&
    isNumberOrNull(v.gustMph) &&
    isNumberOrNull(v.gustKph)
  );
}

export function isForecastReport(value: unknown, expectedDate?: string): value is ForecastReport {
  if (typeof value !== "object" || value === null) return false;
  const v = value as Record<string, unknown>;
  return (
    isText(v.place) &&
    v.place.length > 0 &&
    isText(v.date) &&
    (expectedDate === undefined || v.date === expectedDate) &&
    Array.isArray(v.hours) &&
    v.hours.length > 0 &&
    v.hours.every(isForecastHour)
  );
}

function errorCodeOf(body: unknown): ForecastErrorCode {
  const code = typeof body === "object" && body !== null ? (body as { error?: unknown }).error : undefined;
  return code === "bad_query" || code === "bad_date" || code === "not_found" || code === "out_of_range" ? code : "unavailable";
}

/** Ask our endpoint for the hourly forecast of one day. Never throws: every failure becomes a plain error code. */
export async function fetchForecast(
  query: string,
  date: string,
  fetchImpl: typeof fetch = (...args) => fetch(...args),
): Promise<ForecastResult> {
  try {
    const response = await fetchImpl(`${apiUrl(FORECAST_ENDPOINT)}?q=${encodeURIComponent(query)}&date=${encodeURIComponent(date)}`, {
      signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
    });
    let body: unknown = null;
    try {
      body = await response.json();
    } catch {
      body = null; // not JSON, for example an HTML error page
    }
    // A reply for a different day than the one asked for is treated as "no forecast", never shown.
    if (response.ok && isForecastReport(body, date)) return { ok: true, report: body };
    return { ok: false, error: response.ok ? "out_of_range" : errorCodeOf(body) };
  } catch {
    return { ok: false, error: "unavailable" }; // offline, blocked or timed out
  }
}

/** Hourly forecast -> the weather the wind model reads. Speeds are converted to m/s here, once. */
export function forecastToWeather(report: ForecastReport): RaceWeather {
  return {
    source: "forecast",
    place: report.place,
    samples: report.hours.map((hour) => ({
      secondsOfDay: Number(hour.time.slice(0, 2)) * 3600 + Number(hour.time.slice(3, 5)) * 60,
      speedMps: Math.max(mphToMps(hour.windMph), 0),
      fromDegrees: hour.windDegree,
      gustMps: hour.gustMph === null ? null : mphToMps(hour.gustMph),
      tempC: hour.tempC,
      humidity: hour.humidity,
      condition: hour.condition,
    })),
  };
}


/** Small in-memory cache keyed by place and date, so refreshing on purpose is the only thing that spends quota. */
export class ForecastCache {
  private readonly entries = new Map<string, { report: ForecastReport; storedAt: number }>();

  constructor(private readonly ttlMs: number = FORECAST_CACHE_TTL_MS) {}

  get(key: string, now: number): ForecastReport | null {
    const entry = this.entries.get(key);
    if (!entry) return null;
    if (now - entry.storedAt >= this.ttlMs || now < entry.storedAt) {
      this.entries.delete(key);
      return null;
    }
    return entry.report;
  }

  set(key: string, report: ForecastReport, now: number): void {
    this.entries.delete(key);
    this.entries.set(key, { report, storedAt: now });
    while (this.entries.size > MAX_CACHE_ENTRIES) {
      const oldest = this.entries.keys().next().value;
      if (oldest === undefined) break;
      this.entries.delete(oldest);
    }
  }

  clear(): void {
    this.entries.clear();
  }
}
