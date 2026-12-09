import { matchesCourse } from "../adjust/project";
import { formatMiles } from "../courses/format";
import type { CourseData } from "../courses/types";
import type { RaceCalculation } from "../engine/types";
import { forecastToWeather } from "../weather/forecastClient";
import { normalizePlaceQuery } from "../weather/client";
import type { ForecastErrorCode, ForecastReport } from "../weather/forecastTypes";
import { adjustRace, type AdjustmentResult } from "./adjust";
import {
  DEFAULT_MASS_KG,
  EXPOSURE,
  defaultParams,
  type Exposure,
  type WindModelParams,
} from "./model";
import {
  daysUntil,
  parseDirection,
  parseManualWeather,
  parseOptional,
  parseRaceDate,
  parseStartTime,
  type ManualWeatherText,
} from "./input";
import type { RouteDirection } from "./route";
import { describeWind, sampleWeather, type RaceWeather, type WindDescription } from "./weather";

/**
 * Everything the Weather-Adjusted Pacing card needs, worked out from what the coach has entered. Pure: no network, no clock
 * (today's date is passed in), so every situation can be tested with controlled inputs.
 */

export type WeatherMode = "forecast" | "manual";
export type DirectionMode = "course" | "single" | "outAndBack" | "unknown";

export interface WindForm {
  enabled: boolean;
  weatherMode: WeatherMode;
  place: string;
  date: string;
  startTime: string;
  manual: ManualWeatherText;
  directionMode: DirectionMode;
  courseId: string;
  bearingText: string;
  exposure: Exposure;
  weightLbText: string;
}

export const INITIAL_WIND_FORM: WindForm = {
  enabled: false,
  weatherMode: "forecast",
  place: "",
  date: "",
  startTime: "",
  manual: { speed: "", from: "", gust: "", tempF: "", humidity: "" },
  directionMode: "unknown",
  courseId: "",
  bearingText: "",
  exposure: "typical",
  weightLbText: "",
};

export type ForecastState =
  | { status: "idle" }
  | { status: "loading"; key: string }
  | { status: "ready"; key: string; report: ForecastReport }
  | { status: "error"; key: string; problem: ForecastErrorCode };

/** What a forecast request is for. Null until the place and date are usable. */
export function forecastKey(form: Pick<WindForm, "place" | "date">): string | null {
  const place = normalizePlaceQuery(form.place);
  const date = parseRaceDate(form.date);
  return place !== null && date.ok ? `${place}|${date.value}` : null;
}

/** Window the weather provider is documented to cover; the plan on the account can be shorter (see the docs). */
export const FORECAST_MAX_DAYS_AHEAD = 14;
/** Beyond this many days ahead a failed lookup gets an extra hint, because many plans only forecast a few days. */
export const TYPICAL_FREE_FORECAST_DAYS = 3;

export function forecastProblemMessage(problem: ForecastErrorCode, daysAhead: number | null): string {
  switch (problem) {
    case "bad_query":
      return "Enter a city or a ZIP/postal code for the race.";
    case "bad_date":
      return "Choose the race date.";
    case "not_found":
      return "That place wasn't found. Try a city name or a ZIP code.";
    case "out_of_range":
      return daysAhead !== null && daysAhead < 0
        ? "That date has already passed, so there is no forecast for it. Enter the weather yourself if you want to see the effect."
        : "A forecast isn't available for that date yet. Forecasts only reach a limited number of days ahead, and the limit depends on the weather account's plan. Enter the weather yourself, or come back closer to race day.";
    case "unavailable":
      return daysAhead !== null && daysAhead > TYPICAL_FREE_FORECAST_DAYS
        ? "The forecast couldn't be retrieved. A date this far ahead may be beyond what the weather account's plan includes. Your original targets are unchanged. You can enter the weather yourself."
        : "The forecast couldn't be retrieved right now. Your original targets are unchanged. Try Refresh, or enter the weather yourself.";
  }
}

export function unavailableMessage(reason: Exclude<AdjustmentResult, { kind: "ok" }>["reason"]): string {
  switch (reason) {
    case "no_race":
      return "Calculate a race first. The wind adjustment is applied to the race you calculated.";
    case "no_weather":
      return "No weather yet.";
    case "no_direction":
      return "Choose which way the course runs. Without a direction the wind can't be turned into a headwind or tailwind, so no adjustment is made. The wind is still shown above.";
    case "course_mismatch":
      return "This course isn't about the same length as your race, so it can't be used for direction.";
    case "no_start_time":
      return "Enter the start time so the forecast hours that match the race can be used.";
  }
}

/** The measured/forecast weather, as shown in the compact summary. Nothing in it is calculated by the model. */
export interface WeatherSummary {
  source: RaceWeather["source"];
  place: string | null;
  start: WindDescription;
  /** The wind when the race is expected to finish, for a forecast that changes during the race; otherwise null. */
  finish: WindDescription | null;
  tempF: number | null;
  humidity: number | null;
  condition: string | null;
}

export interface Plan {
  /** The weather in use, when there is some. */
  weather: RaceWeather | null;
  summary: WeatherSummary | null;
  /** A plain-language reason there is no weather (or that it is on its way). Null when weather is in use. */
  weatherMessage: string | null;
  manualErrors: Partial<Record<keyof ManualWeatherText, string>>;
  fieldErrors: { place?: string; date?: string; startTime?: string; bearing?: string; weight?: string };
  route: RouteDirection;
  params: WindModelParams;
  /** Null when the feature is off. */
  result: AdjustmentResult | null;
  /** Why there is no adjustment (never set when result is ok). */
  message: string | null;
}

export interface PlanInput {
  form: WindForm;
  race: RaceCalculation | null;
  forecast: ForecastState;
  courses: readonly CourseData[];
  /** Today's local date, YYYY-MM-DD. */
  today: string;
}

const LB_PER_KG = 2.20462262;

export function routeFromForm(form: WindForm, courses: readonly CourseData[]): { route: RouteDirection; error?: string } {
  switch (form.directionMode) {
    case "unknown":
      return { route: { kind: "unknown" } };
    case "course": {
      const course = courses.find((c) => c.id === form.courseId);
      return course ? { route: { kind: "course", course } } : { route: { kind: "unknown" } };
    }
    case "single":
    case "outAndBack": {
      const bearing = parseDirection(form.bearingText, "the direction the athlete runs");
      // A typed direction that can't be read leaves the direction unknown: never a silent default.
      return bearing.ok
        ? { route: { kind: form.directionMode, bearing: bearing.value } }
        : { route: { kind: "unknown" }, error: bearing.message };
    }
  }
}

export function buildPlan({ form, race, forecast, courses, today }: PlanInput): Plan {
  const fieldErrors: Plan["fieldErrors"] = {};
  const { route, error: bearingError } = routeFromForm(form, courses);
  if (bearingError && form.bearingText.trim() !== "") fieldErrors.bearing = bearingError;

  const weight = parseOptional(form.weightLbText, "Body weight", 66, 440, " lb");
  if (!weight.ok) fieldErrors.weight = weight.message;
  const massKg = weight.ok && weight.value !== null ? weight.value / LB_PER_KG : DEFAULT_MASS_KG;
  const params = defaultParams({ massKg, exposureFactor: EXPOSURE[form.exposure] });

  const base: Plan = { weather: null, summary: null, weatherMessage: null, manualErrors: {}, fieldErrors, route, params, result: null, message: null };
  if (!form.enabled) return base;

  // 1. The weather: a forecast for the right place and date, or numbers the coach typed. Never a mix, never current conditions.
  let weather: RaceWeather | null = null;
  let weatherMessage: string | null = null;
  let startSeconds: number | null = null;

  if (form.weatherMode === "manual") {
    const parsed = parseManualWeather(form.manual);
    if (parsed.ok) weather = parsed.weather;
    else {
      base.manualErrors = parsed.errors;
      weatherMessage =
        form.manual.speed.trim() === "" && form.manual.from.trim() === ""
          ? "Enter the wind speed and the direction it is coming from."
          : "Check the highlighted weather fields.";
    }
  } else {
    const start = parseStartTime(form.startTime);
    if (start.ok) startSeconds = start.value;
    else if (form.startTime.trim() !== "") fieldErrors.startTime = start.message;
    const date = parseRaceDate(form.date);
    const key = forecastKey(form);
    const daysAhead = date.ok ? daysUntil(date.value, today) : null;

    if (key === null) {
      weatherMessage = "Enter the race place and date, then press Get forecast.";
    } else if (forecast.status === "idle" || forecast.key !== key) {
      weatherMessage = forecast.status === "idle" ? "Press Get forecast to load the forecast for the race." : "The place or date changed. Press Get forecast to update.";
    } else if (forecast.status === "loading") {
      weatherMessage = "Getting the forecast…";
    } else if (forecast.status === "error") {
      weatherMessage = forecastProblemMessage(forecast.problem, daysAhead);
    } else {
      weather = forecastToWeather(forecast.report);
    }
  }

  base.weather = weather;
  base.weatherMessage = weatherMessage;
  if (weather) {
    const first = sampleWeather(weather, startSeconds ?? 0);
    const finish = race && startSeconds !== null && weather.samples.length > 1 ? sampleWeather(weather, startSeconds + race.totalTimeSeconds) : null;
    base.summary = {
      source: weather.source,
      place: weather.place,
      start: describeWind(first),
      finish: finish ? describeWind(finish) : null,
      tempF: first.tempC === null ? null : (first.tempC * 9) / 5 + 32,
      humidity: first.humidity,
      condition: first.condition,
    };
  }

  // 2. The adjustment, or the single plain reason there isn't one.
  if (!race) {
    base.result = { kind: "unavailable", reason: "no_race" };
    base.message = unavailableMessage("no_race");
    return base;
  }
  if (!weather) {
    base.result = { kind: "unavailable", reason: "no_weather" };
    base.message = weatherMessage;
    return base;
  }
  if (form.directionMode === "course" && route.kind === "course" && !matchesCourse(race.totalDistanceMeters, route.course.distanceMeters)) {
    base.result = { kind: "unavailable", reason: "course_mismatch" };
    base.message = `This course is ${formatMiles(route.course.distanceMeters)} and your race is ${formatMiles(race.totalDistanceMeters)}, so it can't be used for direction.`;
    return base;
  }
  const result = adjustRace({ race, route, weather, startSecondsOfDay: startSeconds, params });
  base.result = result;
  if (result.kind === "unavailable") {
    base.message =
      result.reason === "no_direction" && bearingError && form.bearingText.trim() !== ""
        ? `${bearingError} Until the direction is clear, no adjustment is made.`
        : unavailableMessage(result.reason);
  }
  return base;
}

/** Courses that can be used for this race: about the same length, so the race maps onto the recorded route. */
export function coursesFor(race: RaceCalculation | null, courses: readonly CourseData[]): CourseData[] {
  return race ? courses.filter((c) => matchesCourse(race.totalDistanceMeters, c.distanceMeters)) : [];
}
