import type { ForecastErrorBody, ForecastErrorCode, ForecastHour, ForecastReport } from "../src/weather/forecastTypes";

/**
 * Forecast proxy (Vercel serverless function): GET /api/forecast?q=<place>&date=YYYY-MM-DD
 *
 * Same rules as api/weather.ts: the WeatherAPI.com key is read here, from the server-side environment variable
 * WEATHERAPI_KEY, and is never put in a response, a log line or the app bundle. The reply is a small validated
 * ForecastReport for that ONE day (hourly), or { error } with a plain category.
 *
 * It never answers with a different day than the one asked for, and never falls back to current weather: if the provider
 * can't give that day (for example it is further ahead than the account's plan allows), the answer is an error.
 *
 * Kept self-contained on purpose (type-only imports), like api/weather.ts.
 */

const UPSTREAM_URL = "https://api.weatherapi.com/v1/forecast.json";
const UPSTREAM_TIMEOUT_MS = 6000;

const CACHE_OK = "public, max-age=60, s-maxage=600, stale-while-revalidate=300";
const CACHE_NONE = "no-store";

const MIN_QUERY_LENGTH = 2;
const MAX_QUERY_LENGTH = 80;
const UPSTREAM_NOT_FOUND = 1006;
/** WeatherAPI forecasts reach 14 days ahead at most (the plan may allow fewer). One day of slack for time zones. */
const MAX_DAYS_AHEAD = 14;
const MAX_DAYS_BEHIND = 1;

const COORDINATES = /^(-?\d{1,3}(?:\.\d+)?),\s*(-?\d{1,3}(?:\.\d+)?)$/;
const PLACE_TEXT = /^[\p{L}\p{N} .,'’-]+$/u;
const DATE_TEXT = /^(\d{4})-(\d{2})-(\d{2})$/;
const HOUR_TIME = /^(\d{4}-\d{2}-\d{2}) (\d{2}:\d{2})$/;

const COMPASS = ["N", "NNE", "NE", "ENE", "E", "ESE", "SE", "SSE", "S", "SSW", "SW", "WSW", "W", "WNW", "NW", "NNW"];

type ParsedQuery = { ok: true; q: string } | { ok: false };

function parseQuery(raw: string | null): ParsedQuery {
  const text = (raw ?? "").trim().replace(/\s+/g, " ");
  if (text.length < MIN_QUERY_LENGTH || text.length > MAX_QUERY_LENGTH) return { ok: false };

  const coordinates = COORDINATES.exec(text);
  if (coordinates) {
    const lat = Number(coordinates[1]);
    const lon = Number(coordinates[2]);
    if (!Number.isFinite(lat) || !Number.isFinite(lon) || Math.abs(lat) > 90 || Math.abs(lon) > 180) return { ok: false };
    return { ok: true, q: `${lat.toFixed(2)},${lon.toFixed(2)}` };
  }

  if (!PLACE_TEXT.test(text)) return { ok: false };
  return { ok: true, q: text.toLowerCase() };
}

/** A real calendar date as YYYY-MM-DD, or null. Returned as whole days since 1970 for range checks. */
function parseDate(raw: string | null): { text: string; day: number } | null {
  const text = (raw ?? "").trim();
  const match = DATE_TEXT.exec(text);
  if (!match) return null;
  const [year, month, date] = [Number(match[1]), Number(match[2]), Number(match[3])];
  const utc = new Date(Date.UTC(year, month - 1, date));
  if (utc.getUTCFullYear() !== year || utc.getUTCMonth() !== month - 1 || utc.getUTCDate() !== date) return null;
  return { text, day: Math.round(utc.getTime() / 86_400_000) };
}

/**
 * The iOS and Android apps load the page from the phone itself, so their requests are cross-origin. This is public weather data
 * with no cookies or login, and every caller gets the same reply, so "*" is correct (and safe with the CDN cache, since the reply
 * never varies by caller). The key is still never exposed.
 */
const CORS_HEADERS = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Methods": "GET, OPTIONS",
  "Access-Control-Max-Age": "86400",
};

/** Answers a browser's pre-flight check. Normal GET requests do not need one, but some clients send it anyway. */
export function OPTIONS(): Response {
  return new Response(null, { status: 204, headers: CORS_HEADERS });
}

function json(body: ForecastReport | ForecastErrorBody, status: number, cacheControl: string): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "Content-Type": "application/json; charset=utf-8", "Cache-Control": cacheControl, ...CORS_HEADERS },
  });
}

function fail(error: ForecastErrorCode, status: number): Response {
  return json({ error }, status, CACHE_NONE);
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null;
}

const finite = (value: unknown): value is number => typeof value === "number" && Number.isFinite(value);

/** Compass-point index (0..15) for a bearing in degrees. */
function compassIndex(degrees: number): number {
  return Math.floor((((degrees % 360) + 360) % 360 + 11.25) / 22.5) % 16;
}

/**
 * One hour, or null if anything we rely on is missing or odd. The direction check matters: the degrees and the compass
 * label must describe the same direction (within one 16-point step for rounding), or the hour is dropped rather than trusted.
 */
function toHour(value: unknown, date: string): ForecastHour | null {
  if (!isRecord(value)) return null;
  const time = typeof value.time === "string" ? HOUR_TIME.exec(value.time) : null;
  if (!time || time[1] !== date) return null;
  const condition = isRecord(value.condition) ? value.condition.text : undefined;
  if (
    typeof condition !== "string" ||
    !condition.trim() ||
    !finite(value.temp_c) ||
    !finite(value.temp_f) ||
    !finite(value.humidity) ||
    value.humidity < 0 ||
    value.humidity > 100 ||
    !finite(value.wind_mph) ||
    !finite(value.wind_kph) ||
    value.wind_mph < 0 ||
    value.wind_kph < 0 ||
    !finite(value.wind_degree) ||
    value.wind_degree < 0 ||
    value.wind_degree > 360 ||
    typeof value.wind_dir !== "string"
  ) {
    return null;
  }
  const labelled = COMPASS.indexOf(value.wind_dir);
  if (labelled < 0) return null;
  const gap = Math.abs(labelled - compassIndex(value.wind_degree));
  if (Math.min(gap, 16 - gap) > 1) return null;

  const gustMph = finite(value.gust_mph) && value.gust_mph >= 0 ? value.gust_mph : null;
  const gustKph = finite(value.gust_kph) && value.gust_kph >= 0 ? value.gust_kph : null;
  return {
    time: time[2]!,
    tempC: value.temp_c,
    tempF: value.temp_f,
    humidity: value.humidity,
    condition: condition.trim(),
    windMph: value.wind_mph,
    windKph: value.wind_kph,
    windDegree: value.wind_degree,
    windDir: value.wind_dir,
    gustMph: gustMph !== null && gustKph !== null ? gustMph : null,
    gustKph: gustMph !== null && gustKph !== null ? gustKph : null,
  };
}

/** The reply for exactly `date`, or null if the provider's answer doesn't contain that day with usable hours. */
function toReport(body: unknown, date: string): ForecastReport | null {
  if (!isRecord(body) || !isRecord(body.location) || !isRecord(body.forecast)) return null;
  const { location, forecast } = body;
  const days = Array.isArray(forecast.forecastday) ? forecast.forecastday : [];
  const day = days.find((d): d is Record<string, unknown> => isRecord(d) && d.date === date);
  if (!day || !Array.isArray(day.hour)) return null;

  const name = typeof location.name === "string" ? location.name.trim() : "";
  const region = typeof location.region === "string" ? location.region.trim() : "";
  const country = typeof location.country === "string" ? location.country.trim() : "";
  const place = [name, region || country].filter(Boolean).join(", ");
  if (!place) return null;

  const hours = day.hour.map((h) => toHour(h, date)).filter((h): h is ForecastHour => h !== null);
  if (hours.length === 0) return null;
  hours.sort((a, b) => a.time.localeCompare(b.time));
  return { place, date, hours };
}

export async function GET(request: Request): Promise<Response> {
  const params = new URL(request.url).searchParams;
  const parsed = parseQuery(params.get("q"));
  if (!parsed.ok) return fail("bad_query", 400);
  const date = parseDate(params.get("date"));
  if (!date) return fail("bad_date", 400);

  const today = Math.floor(Date.now() / 86_400_000);
  if (date.day < today - MAX_DAYS_BEHIND || date.day > today + MAX_DAYS_AHEAD) return fail("out_of_range", 422);

  const key = process.env.WEATHERAPI_KEY;
  if (!key) {
    console.error("forecast: WEATHERAPI_KEY is not set on the server");
    return fail("unavailable", 503);
  }

  const url = new URL(UPSTREAM_URL);
  url.searchParams.set("key", key);
  url.searchParams.set("q", parsed.q);
  url.searchParams.set("days", "1");
  url.searchParams.set("dt", date.text);
  url.searchParams.set("aqi", "no");
  url.searchParams.set("alerts", "no");

  let upstream: Response;
  try {
    upstream = await fetch(url, { signal: AbortSignal.timeout(UPSTREAM_TIMEOUT_MS) });
  } catch (error) {
    // Log the kind of failure only. The error text can include the request URL, which contains the key.
    console.error(`forecast: upstream request failed (${error instanceof Error ? error.name : "unknown"})`);
    return fail("unavailable", 502);
  }

  let body: unknown;
  try {
    body = await upstream.json();
  } catch {
    body = null;
  }

  if (!upstream.ok) {
    const code = isRecord(body) && isRecord(body.error) ? body.error.code : undefined;
    if (code === UPSTREAM_NOT_FOUND) return fail("not_found", 404);
    console.error(`forecast: upstream returned HTTP ${upstream.status}, error code ${String(code ?? "none")}`);
    return fail("unavailable", 502);
  }

  const report = toReport(body, date.text);
  if (!report) {
    // A 200 that doesn't hold the requested day: not the day we were asked for, so it is never passed on.
    console.error("forecast: upstream reply did not contain usable hours for the requested date");
    return fail("out_of_range", 422);
  }
  return json(report, 200, CACHE_OK);
}
