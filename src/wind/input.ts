import { compassBearing, mphToMps, normalizeDegrees } from "./geometry";
import type { RaceWeather } from "./weather";

/**
 * Turning what a coach types into numbers for the wind model. Every parser returns a plain-English message instead of throwing,
 * and none of them guesses: text that isn't clearly a value is rejected.
 */

export type Parsed<T> = { ok: true; value: T } | { ok: false; message: string };

const ok = <T>(value: T): Parsed<T> => ({ ok: true, value });
const fail = (message: string): Parsed<never> => ({ ok: false, message });

const NUMBER = /^-?\d+(\.\d+)?$/;

function parseNumber(text: string): number | null {
  const t = text.trim();
  return NUMBER.test(t) ? Number(t) : null;
}

/** A compass direction typed as a name ("NW", "nne") or as degrees ("315", "315°"). 360 means north. */
export function parseDirection(text: string, what: string): Parsed<number> {
  const t = text.trim().replace(/°$/, "").trim();
  if (t === "") return fail(`Enter ${what}.`);
  const named = compassBearing(t);
  if (named !== null) return ok(named);
  const degrees = parseNumber(t);
  if (degrees === null || degrees < 0 || degrees > 360) {
    return fail(`${capitalize(what)} should be a compass point like NW, or degrees from 0 to 360 (0 = north, 90 = east).`);
  }
  return ok(normalizeDegrees(degrees));
}

const capitalize = (s: string): string => s.charAt(0).toUpperCase() + s.slice(1);

export const MAX_WIND_MPH = 80;

export function parseWindSpeedMph(text: string): Parsed<number> {
  if (text.trim() === "") return fail("Enter the wind speed in mph.");
  const value = parseNumber(text);
  if (value === null || value < 0 || value > MAX_WIND_MPH) return fail(`Wind speed should be a number from 0 to ${MAX_WIND_MPH} mph.`);
  return ok(value);
}

/** Blank = not provided (null). */
export function parseOptional(text: string, label: string, min: number, max: number, unit: string): Parsed<number | null> {
  if (text.trim() === "") return ok(null);
  const value = parseNumber(text);
  if (value === null || value < min || value > max) return fail(`${label} should be a number from ${min} to ${max}${unit}, or left blank.`);
  return ok(value);
}

/** "7:30", "07:30", "7:30 am", "7:30 PM", "19:05" -> seconds after midnight. */
export function parseStartTime(text: string): Parsed<number> {
  const match = /^(\d{1,2}):(\d{2})\s*([ap]m)?$/i.exec(text.trim());
  if (!match) return fail("Enter the start time like 7:30 AM or 19:05.");
  let hours = Number(match[1]);
  const minutes = Number(match[2]);
  const meridiem = match[3]?.toLowerCase();
  if (minutes > 59) return fail("Enter the start time like 7:30 AM or 19:05.");
  if (meridiem) {
    if (hours < 1 || hours > 12) return fail("With AM or PM the hour should be 1 to 12.");
    hours = (hours % 12) + (meridiem === "pm" ? 12 : 0);
  } else if (hours > 23) {
    return fail("Enter the start time like 7:30 AM or 19:05.");
  }
  return ok(hours * 3600 + minutes * 60);
}

/** "2026-12-12" -> the same text, if it is a real calendar date. */
export function parseRaceDate(text: string): Parsed<string> {
  const t = text.trim();
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(t);
  if (!match) return fail("Choose the race date.");
  const [year, month, day] = [Number(match[1]), Number(match[2]), Number(match[3])];
  const date = new Date(Date.UTC(year, month - 1, day));
  if (date.getUTCFullYear() !== year || date.getUTCMonth() !== month - 1 || date.getUTCDate() !== day) return fail("That isn't a real date.");
  return ok(t);
}

/** Whole days from `today` (a YYYY-MM-DD local date) to `date`. Negative = in the past. */
export function daysUntil(date: string, today: string): number {
  const toUtc = (s: string) => Date.UTC(Number(s.slice(0, 4)), Number(s.slice(5, 7)) - 1, Number(s.slice(8, 10)));
  return Math.round((toUtc(date) - toUtc(today)) / 86_400_000);
}

export interface ManualWeatherText {
  speed: string;
  from: string;
  gust: string;
  tempF: string;
  humidity: string;
}

/** Manual weather is one steady wind for the whole race. Returns every problem at once so the form can show them together. */
export function parseManualWeather(text: ManualWeatherText): { ok: true; weather: RaceWeather } | { ok: false; errors: Partial<Record<keyof ManualWeatherText, string>> } {
  const errors: Partial<Record<keyof ManualWeatherText, string>> = {};
  const speed = parseWindSpeedMph(text.speed);
  if (!speed.ok) errors.speed = speed.message;
  const from = parseDirection(text.from, "the direction the wind is coming from");
  if (!from.ok) errors.from = from.message;
  const gust = parseOptional(text.gust, "Gust speed", 0, MAX_WIND_MPH, " mph");
  if (!gust.ok) errors.gust = gust.message;
  else if (gust.value !== null && speed.ok && gust.value < speed.value) errors.gust = "Gusts can't be lower than the wind speed.";
  const temp = parseOptional(text.tempF, "Temperature", -40, 130, " °F");
  if (!temp.ok) errors.tempF = temp.message;
  const humidity = parseOptional(text.humidity, "Humidity", 0, 100, "%");
  if (!humidity.ok) errors.humidity = humidity.message;

  if (!speed.ok || !from.ok || !gust.ok || !temp.ok || !humidity.ok || errors.gust) return { ok: false, errors };
  return {
    ok: true,
    weather: {
      source: "manual",
      place: null,
      samples: [
        {
          secondsOfDay: 0,
          speedMps: mphToMps(speed.value),
          fromDegrees: from.value,
          gustMps: gust.value === null ? null : mphToMps(gust.value),
          tempC: temp.value === null ? null : ((temp.value - 32) * 5) / 9,
          humidity: humidity.value,
          condition: null,
        },
      ],
    },
  };
}
