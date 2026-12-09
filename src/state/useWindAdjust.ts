import { useCallback, useMemo, useRef, useState } from "react";
import { COURSES } from "../courses";
import type { CourseData } from "../courses/types";
import type { RaceCalculation } from "../engine/types";
import { normalizePlaceQuery } from "../weather/client";
import { ForecastCache, fetchForecast } from "../weather/forecastClient";
import {
  INITIAL_WIND_FORM,
  buildPlan,
  forecastKey,
  type ForecastState,
  type Plan,
  type WindForm,
} from "../wind/plan";
import { parseRaceDate } from "../wind/input";

export function localDateText(now: Date): string {
  const pad = (n: number) => String(n).padStart(2, "0");
  return `${now.getFullYear()}-${pad(now.getMonth() + 1)}-${pad(now.getDate())}`;
}

/**
 * State for the Weather-Adjusted Pacing card. Held in <App> so it survives switching sections.
 * It READS the calculated race and never writes to it. Turning the feature off clears nothing but hides the adjustment.
 */
export function useWindAdjust(race: RaceCalculation | null, options: { courses?: readonly CourseData[]; now?: () => Date } = {}) {
  const courses = options.courses ?? COURSES;
  const now = options.now ?? (() => new Date());
  const [form, setForm] = useState<WindForm>(INITIAL_WIND_FORM);
  const [forecast, setForecast] = useState<ForecastState>({ status: "idle" });
  const cache = useRef(new ForecastCache());
  const latest = useRef(0);

  const update = useCallback(<K extends keyof WindForm>(field: K, value: WindForm[K]) => {
    setForm((current) => ({ ...current, [field]: value }));
  }, []);
  const updateManual = useCallback((field: keyof WindForm["manual"], value: string) => {
    setForm((current) => ({ ...current, manual: { ...current.manual, [field]: value } }));
  }, []);

  const load = useCallback(
    async (useCache: boolean) => {
      const key = forecastKey(form);
      const place = normalizePlaceQuery(form.place);
      const date = parseRaceDate(form.date);
      if (key === null || place === null || !date.ok) return;
      const id = ++latest.current;
      const cached = useCache ? cache.current.get(key, Date.now()) : null;
      if (cached) {
        setForecast({ status: "ready", key, report: cached });
        return;
      }
      setForecast({ status: "loading", key });
      const result = await fetchForecast(place, date.value);
      if (id !== latest.current) return; // a newer request owns the screen
      if (result.ok) {
        cache.current.set(key, result.report, Date.now());
        setForecast({ status: "ready", key, report: result.report });
      } else {
        setForecast({ status: "error", key, problem: result.error });
      }
    },
    [form],
  );

  const today = localDateText(now());
  const plan: Plan = useMemo(
    () => buildPlan({ form, race, forecast, courses, today }),
    [form, race, forecast, courses, today],
  );

  return {
    form,
    plan,
    forecast,
    today,
    update,
    updateManual,
    getForecast: () => load(true),
    refreshForecast: () => load(false),
  };
}

export type WindAdjust = ReturnType<typeof useWindAdjust>;
