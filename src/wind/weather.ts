import { normalizeDegrees, windBlowingToward, compassPoint, mpsToMph, type CompassPoint } from "./geometry";

/**
 * The weather the wind model reads. It does not matter where it came from (a provider forecast or numbers the coach typed);
 * the `source` field records which, so the screen can always say so.
 */

export type WeatherSource = "forecast" | "manual";

/** Wind and air conditions at one moment. Speeds are m/s; the wind direction is where it blows FROM (meteorological). */
export interface WindSample {
  /** Local clock time at the race, as seconds after midnight. Meaningless (and ignored) for a single manual sample. */
  secondsOfDay: number;
  /** Wind speed as the forecast reports it, at 10 m height. */
  speedMps: number;
  fromDegrees: number;
  /** Gust speed, or null when the provider gave none. */
  gustMps: number | null;
  tempC: number | null;
  humidity: number | null;
  condition: string | null;
}

export interface RaceWeather {
  source: WeatherSource;
  /** "Nashville, Tennessee" for a forecast, null for manual entry. */
  place: string | null;
  /** Ascending by time, at least one sample. */
  samples: readonly WindSample[];
}

/**
 * The weather at a clock time. Between two samples the wind is interpolated as a VECTOR (so 350 degrees and 10 degrees
 * blend through north, not through south), and the other numbers linearly. Outside the sampled range the nearest sample is
 * used. A single sample (manual entry) applies at every time.
 */
export function sampleWeather(weather: RaceWeather, secondsOfDay: number): WindSample {
  const samples = weather.samples;
  const first = samples[0]!;
  const last = samples[samples.length - 1]!;
  if (samples.length === 1 || !(secondsOfDay > first.secondsOfDay)) return first;
  if (secondsOfDay >= last.secondsOfDay) return last;

  let i = 0;
  while (i < samples.length - 2 && samples[i + 1]!.secondsOfDay <= secondsOfDay) i++;
  const a = samples[i]!;
  const b = samples[i + 1]!;
  const t = (secondsOfDay - a.secondsOfDay) / (b.secondsOfDay - a.secondsOfDay);

  const vector = (s: WindSample) => {
    const radians = (s.fromDegrees * Math.PI) / 180;
    return { east: Math.sin(radians) * s.speedMps, north: Math.cos(radians) * s.speedMps };
  };
  const va = vector(a);
  const vb = vector(b);
  const east = va.east + (vb.east - va.east) * t;
  const north = va.north + (vb.north - va.north) * t;
  const mix = (x: number | null, y: number | null): number | null => (x === null || y === null ? (x ?? y) : x + (y - x) * t);

  return {
    secondsOfDay,
    speedMps: Math.hypot(east, north),
    fromDegrees: Math.hypot(east, north) < 1e-9 ? a.fromDegrees : normalizeDegrees((Math.atan2(east, north) * 180) / Math.PI),
    gustMps: mix(a.gustMps, b.gustMps),
    tempC: mix(a.tempC, b.tempC),
    humidity: mix(a.humidity, b.humidity),
    condition: t < 0.5 ? a.condition : b.condition,
  };
}

/** What the weather card shows for one sample, in the units coaches use. Display only. */
export interface WindDescription {
  speedMph: number;
  gustMph: number | null;
  /** Where the wind comes from, "NW", with its bearing. */
  fromCompass: CompassPoint;
  fromDegrees: number;
  /** Where it is heading, "SE". Shown so the coach can check the direction against another weather app. */
  towardCompass: CompassPoint;
}

export function describeWind(sample: WindSample): WindDescription {
  return {
    speedMph: mpsToMph(sample.speedMps),
    gustMph: sample.gustMps === null ? null : mpsToMph(sample.gustMps),
    fromCompass: compassPoint(sample.fromDegrees),
    fromDegrees: normalizeDegrees(sample.fromDegrees),
    towardCompass: compassPoint(windBlowingToward(sample.fromDegrees)),
  };
}
