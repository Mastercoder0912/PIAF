/**
 * The forecast shape shared by the server function (api/forecast.ts) and the app.
 * One calendar day of hourly forecast for one place, as small as the wind feature needs.
 */
export interface ForecastHour {
  /** Local clock time at the place, "07:00". */
  time: string;
  tempC: number;
  tempF: number;
  /** Percent, 0 to 100 */
  humidity: number;
  /** "Partly cloudy" */
  condition: string;
  windMph: number;
  windKph: number;
  /** Where the wind comes FROM, in degrees (0 = north, 90 = east): the meteorological convention. */
  windDegree: number;
  /** 16-point compass abbreviation for the same direction. */
  windDir: string;
  /** Gust speed, or null when the provider gave none for that hour. */
  gustMph: number | null;
  gustKph: number | null;
}

export interface ForecastReport {
  /** "Nashville, Tennessee" */
  place: string;
  /** The forecast day, "2026-12-12". Always equals the day that was asked for. */
  date: string;
  /** Ascending by time, 1 to 24 entries. */
  hours: ForecastHour[];
}

/**
 * Why a forecast lookup failed. Plain categories only: the provider's raw messages never reach the app.
 *   out_of_range = the date is in the past, or further ahead than forecasts go, or the provider returned a different day.
 */
export type ForecastErrorCode = "bad_query" | "bad_date" | "not_found" | "out_of_range" | "unavailable";

export type ForecastErrorBody = { error: ForecastErrorCode };
