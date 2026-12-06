import { COURSES } from "../courses";
import { formatMiles } from "../courses/format";
import type { CourseData } from "../courses/types";
import { formatDistanceLabel, formatDuration, type RaceCalculation } from "../engine";
import { formatTenths } from "../display";
import { formatPacePerMile } from "../adjust/format";
import { EXPOSURE, type Exposure } from "../wind/model";
import { coursesFor, FORECAST_MAX_DAYS_AHEAD } from "../wind/plan";
import {
  EFFECT_LABEL,
  describeImpact,
  describeRange,
  describeShares,
  formatDegrees,
  formatImpact,
  formatMph,
} from "../wind/format";
import type { WindDescription } from "../wind/weather";
import type { WindAdjust } from "../state/useWindAdjust";
import { SegmentedControl } from "./SegmentedControl";

const EXPOSURE_LABEL: Record<Exposure, string> = {
  open: "Open (fields, wide roads)",
  typical: "Typical (parks, edge of town)",
  sheltered: "Sheltered (trees, buildings)",
};

function addDays(date: string, days: number): string {
  const d = new Date(Date.UTC(Number(date.slice(0, 4)), Number(date.slice(5, 7)) - 1, Number(date.slice(8, 10)) + days));
  return d.toISOString().slice(0, 10);
}

function windPhrase(wind: WindDescription): string {
  return `${formatMph(wind.speedMph)} from ${wind.fromCompass} (${formatDegrees(wind.fromDegrees)}), blowing toward ${wind.towardCompass}`;
}

function Field({
  id,
  label,
  value,
  onChange,
  error,
  hint,
  placeholder,
  type = "text",
  min,
  max,
}: {
  id: string;
  label: string;
  value: string;
  onChange: (value: string) => void;
  error?: string;
  hint?: string;
  placeholder?: string;
  type?: "text" | "date";
  min?: string;
  max?: string;
}) {
  const describedBy = [hint ? `${id}-hint` : null, error ? `${id}-error` : null].filter(Boolean).join(" ") || undefined;
  return (
    <div className="field">
      <label htmlFor={id} className="label">
        {label}
      </label>
      <input
        id={id}
        className="input"
        type={type}
        inputMode="text"
        autoComplete="off"
        autoCapitalize="off"
        autoCorrect="off"
        spellCheck={false}
        placeholder={placeholder}
        value={value}
        min={min}
        max={max}
        onChange={(event) => onChange(event.target.value)}
        aria-invalid={error ? true : undefined}
        aria-describedby={describedBy}
      />
      {hint ? (
        <p id={`${id}-hint`} className="hint">
          {hint}
        </p>
      ) : null}
      {error ? (
        <div id={`${id}-error`} className="field-error" role="alert">
          <p>{error}</p>
        </div>
      ) : null}
    </div>
  );
}

interface WindAdjustCardProps {
  wind: WindAdjust;
  /** The last calculated race (read only). */
  race: RaceCalculation | null;
  raceIsStale?: boolean;
  courses?: readonly CourseData[];
}

/**
 * Weather-Adjusted Pacing. Off by default. It reads the calculated race and shows a separate, labelled estimate beside it:
 * the athlete's original targets are never replaced, and nothing in the Race Pacer calculation changes when this is on or off.
 */
export function WindAdjustCard({ wind, race, raceIsStale = false, courses = COURSES }: WindAdjustCardProps) {
  const { form, plan, forecast, today, update, updateManual } = wind;
  const result = plan.result;
  const fitting = coursesFor(race, courses);
  const maxDate = addDays(today, FORECAST_MAX_DAYS_AHEAD);
  const forecastBusy = forecast.status === "loading";
  const canRequest = form.place.trim() !== "" && form.date !== "";

  // A course choice that no longer fits the race (the race changed) is shown as "choose" rather than silently kept.
  const courseValue = form.directionMode === "course" && fitting.some((c) => c.id === form.courseId) ? `course:${form.courseId}` : form.directionMode === "course" ? "unknown" : form.directionMode;
  const bearingMode = form.directionMode === "single" || form.directionMode === "outAndBack";

  function chooseDirection(value: string) {
    if (value.startsWith("course:")) {
      update("courseId", value.slice("course:".length));
      update("directionMode", "course");
    } else {
      update("directionMode", value as "single" | "outAndBack" | "unknown");
    }
  }

  return (
    <section className="card estimate-card wind-card" aria-labelledby="wind-heading">
      <div className="wind-head">
        <h2 id="wind-heading" className="group-title">
          Weather-adjusted pacing <span className="estimate-pill">Estimate</span>
        </h2>
        <label className="wind-toggle">
          <input type="checkbox" checked={form.enabled} onChange={(event) => update("enabled", event.target.checked)} />
          <span>Adjust for wind</span>
        </label>
      </div>

      {!form.enabled ? (
        <p className="hint wind-off">
          Off. When on, this shows what the wind could do to your target, next to the original. Your targets above never change.
        </p>
      ) : (
        <>
          <p className="estimate-lead">
            Shows roughly how the wind could change your splits if the athlete holds the same effort as at the target pace in calm air. It is an estimate, not a
            prediction, and your original targets are never changed.
          </p>
          {race && raceIsStale ? (
            <p className="estimate-note" role="status">
              You changed the race after calculating it. This uses the last calculated race.
            </p>
          ) : null}

          <h3 className="estimate-subtitle">1. Weather</h3>
          <SegmentedControl
            legend="Weather source"
            value={form.weatherMode}
            options={[
              { value: "forecast", label: "Forecast" },
              { value: "manual", label: "Enter manually" },
            ]}
            onChange={(value) => update("weatherMode", value)}
          />

          {form.weatherMode === "forecast" ? (
            <div className="wind-fields">
              <Field
                id="wind-place"
                label="Race place"
                value={form.place}
                onChange={(value) => update("place", value)}
                placeholder="City or ZIP code"
              />
              <Field
                id="wind-date"
                label="Race date"
                type="date"
                value={form.date}
                onChange={(value) => update("date", value)}
                min={today}
                max={maxDate}
              />
              <Field
                id="wind-start"
                label="Start time"
                value={form.startTime}
                onChange={(value) => update("startTime", value)}
                placeholder="8:00 AM"
                error={plan.fieldErrors.startTime}
                hint="Local time at the race."
              />
              <div className="wind-buttons">
                <button type="button" className="btn btn-primary btn-small" disabled={!canRequest || forecastBusy} onClick={() => void wind.getForecast()}>
                  {forecast.status === "ready" ? "Update forecast" : "Get forecast"}
                </button>
                {forecast.status === "ready" || forecast.status === "error" ? (
                  <button type="button" className="btn btn-secondary btn-small" disabled={forecastBusy} onClick={() => void wind.refreshForecast()}>
                    Refresh
                  </button>
                ) : null}
              </div>
            </div>
          ) : (
            <div className="wind-fields">
              <Field id="wind-m-speed" label="Wind speed (mph)" value={form.manual.speed} onChange={(v) => updateManual("speed", v)} error={plan.manualErrors.speed} placeholder="12" />
              <Field
                id="wind-m-from"
                label="Wind coming from"
                value={form.manual.from}
                onChange={(v) => updateManual("from", v)}
                error={plan.manualErrors.from}
                placeholder="NW or 315"
                hint="Where the wind blows FROM: a compass point or degrees (0 = north, 90 = east)."
              />
              <Field id="wind-m-gust" label="Gusts (mph, optional)" value={form.manual.gust} onChange={(v) => updateManual("gust", v)} error={plan.manualErrors.gust} />
              <Field id="wind-m-temp" label="Temperature (°F, optional)" value={form.manual.tempF} onChange={(v) => updateManual("tempF", v)} error={plan.manualErrors.tempF} />
              <Field id="wind-m-hum" label="Humidity (%, optional)" value={form.manual.humidity} onChange={(v) => updateManual("humidity", v)} error={plan.manualErrors.humidity} />
              <p className="hint wind-wide">Manual entry is one steady wind for the whole race.</p>
            </div>
          )}

          {plan.weatherMessage ? (
            <p className="wind-message" role="status" data-testid="wind-weather-message">
              {plan.weatherMessage}
            </p>
          ) : null}

          {plan.summary ? (
            <div className="wind-summary" data-testid="wind-summary">
              <p className="wind-summary-head">
                <span className="wind-source">{plan.summary.source === "forecast" ? "Forecast data" : "Entered by you"}</span>
                {plan.summary.source === "forecast" && plan.summary.place ? ` ${plan.summary.place}, ${form.date}` : ""}
              </p>
              <p data-testid="wind-start-line">
                <strong>{plan.summary.finish ? "At the start: " : "Wind: "}</strong>
                {windPhrase(plan.summary.start)}
                {plan.summary.start.gustMph !== null ? `, gusts to ${formatMph(plan.summary.start.gustMph)}` : ""}
              </p>
              {plan.summary.finish ? (
                <p data-testid="wind-finish-line">
                  <strong>Around the finish: </strong>
                  {windPhrase(plan.summary.finish)}
                </p>
              ) : null}
              <p className="readout-sub">
                {[
                  plan.summary.tempF === null ? null : `${Math.round(plan.summary.tempF)} °F`,
                  plan.summary.humidity === null ? null : `${Math.round(plan.summary.humidity)}% humidity`,
                  plan.summary.condition,
                ]
                  .filter(Boolean)
                  .join(" · ")}
              </p>
            </div>
          ) : null}

          <h3 className="estimate-subtitle">2. Which way is the course running?</h3>
          <div className="wind-fields">
            <div className="field">
              <label htmlFor="wind-direction" className="label">
                Course direction
              </label>
              <select id="wind-direction" className="input" value={courseValue} onChange={(event) => chooseDirection(event.target.value)}>
                <option value="unknown">Not chosen</option>
                {fitting.map((c) => (
                  <option key={c.id} value={`course:${c.id}`}>
                    GPS route: {c.name} ({formatMiles(c.distanceMeters)})
                  </option>
                ))}
                <option value="single">One direction</option>
                <option value="outAndBack">Out and back</option>
              </select>
              {race && fitting.length === 0 ? <p className="hint">No saved GPS route is about as long as this race.</p> : null}
            </div>
            {bearingMode ? (
              <Field
                id="wind-bearing"
                label={form.directionMode === "outAndBack" ? "Outbound direction" : "Direction the athlete runs"}
                value={form.bearingText}
                onChange={(value) => update("bearingText", value)}
                error={plan.fieldErrors.bearing}
                placeholder="E or 90"
                hint={
                  form.directionMode === "outAndBack"
                    ? "The return is the opposite way, with the turn at half distance."
                    : "A compass point or degrees (0 = north, 90 = east). Use this only for a course that stays on one heading."
                }
              />
            ) : null}
          </div>

          <details className="estimate-details wind-advanced">
            <summary>Model settings</summary>
            <div className="wind-fields">
              <div className="field">
                <label htmlFor="wind-exposure" className="label">
                  Wind exposure
                </label>
                <select id="wind-exposure" className="input" value={form.exposure} onChange={(event) => update("exposure", event.target.value as Exposure)}>
                  {(Object.keys(EXPOSURE) as Exposure[]).map((key) => (
                    <option key={key} value={key}>
                      {EXPOSURE_LABEL[key]}
                    </option>
                  ))}
                </select>
                <p className="hint">Forecast wind is measured about 10 m up; a runner feels less of it.</p>
              </div>
              <Field id="wind-weight" label="Athlete weight (lb)" value={form.weightLbText} onChange={(value) => update("weightLbText", value)} error={plan.fieldErrors.weight} placeholder="154 (typical)" hint="Leave blank to use 154 lb (70 kg)." />
            </div>
          </details>

          <h3 className="estimate-subtitle">3. Estimated effect (calculated)</h3>
          {result && result.kind === "ok" ? <WindResult plan={plan} wind={wind} /> : <p className="wind-message" role="status" data-testid="wind-unavailable">{plan.message}</p>}

          <ModelNotes />
        </>
      )}
    </section>
  );
}

function WindResult({ plan, wind }: { plan: WindAdjust["plan"]; wind: WindAdjust }) {
  const result = plan.result;
  if (!result || result.kind !== "ok") return null;
  const sourceText = result.source === "forecast" ? "Based on forecast data" : "Based on weather you entered";
  return (
    <>
      <p className="wind-basis" data-testid="wind-basis">
        {sourceText}. Effect on the course: <strong data-testid="wind-effect">{EFFECT_LABEL[result.effect]}</strong>.
      </p>
      <dl className="course-facts estimate-compare">
        <div>
          <dt>Your target</dt>
          <dd data-testid="wind-original-pace">{formatPacePerMile(result.originalPace)}</dd>
          <dd className="readout-sub">Finish {formatTenths(result.originalSeconds)}</dd>
        </div>
        <div>
          <dt>With the wind</dt>
          <dd data-testid="wind-adjusted-pace">{formatPacePerMile(result.adjustedPace)}</dd>
          <dd className="readout-sub">Finish about {formatDuration(result.adjustedSeconds, 0)}</dd>
        </div>
      </dl>
      <p className="estimate-difference" data-testid="wind-impact">
        {formatImpact(result.impactSeconds)} · {describeImpact(result.impactSeconds, result.originalSeconds)}
      </p>
      <p className="hint" data-testid="wind-range">
        Plausible range: {describeRange(result.impactLowSeconds, result.impactHighSeconds)}. {describeShares(result.shares)}
      </p>
      {result.impactGustSeconds !== null ? (
        <p className="hint" data-testid="wind-gust">
          If it blew at the gust speed the whole way: {formatImpact(result.impactGustSeconds)} (a worst-case check, not the estimate).
        </p>
      ) : null}

      <div className="table-wrap">
        <table className="splits estimate-table wind-table">
          <caption className="sr-only">Original target and wind-adjusted time at each split, with the wind and its effect</caption>
          <thead>
            <tr>
              <th scope="col">Distance</th>
              <th scope="col" className="col-time">Target</th>
              <th scope="col" className="col-time">With wind</th>
              <th scope="col" className="wind-col-wide">Wind</th>
              <th scope="col" className="wind-col-wide">Effect</th>
              <th scope="col" className="col-time">Impact</th>
            </tr>
          </thead>
          <tbody>
            {result.rows.map((row) => (
              <tr key={row.id} className={row.isFinish ? "finish-row" : undefined}>
                <th scope="row" className="col-distance">
                  <span className="distance-text">{row.isFinish ? formatDistanceLabel(row.distanceMeters) : row.label}</span>
                  {row.isFinish ? <span className="finish-pill">Finish</span> : null}
                  <span className="wind-sub" aria-hidden="true">
                    {EFFECT_LABEL[row.effect]} · {formatMph(row.wind.speedMph)} {row.wind.fromCompass}
                  </span>
                </th>
                <td className="col-time">{formatTenths(row.originalSeconds)}</td>
                <td className="col-time">
                  <span className="estimate-time">≈ {formatTenths(row.adjustedSeconds)}</span>
                  <span className="estimate-leg">{formatPacePerMile(row.legAdjustedPace)}</span>
                </td>
                <td className="wind-col-wide" data-testid="wind-cell">
                  {formatMph(row.wind.speedMph)} from {row.wind.fromCompass}
                </td>
                <td className="wind-col-wide" data-testid="effect-cell">{EFFECT_LABEL[row.effect]}</td>
                <td className="col-time wind-impact">{formatImpact(row.legImpactSeconds)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <p className="hint">Under each “with wind” time: the pace for just that stretch. “Impact” is that stretch only (positive = slower).</p>
      {wind.forecast.status === "ready" && result.source === "forecast" ? (
        <p className="hint">Forecasts change. Press Refresh close to race day.</p>
      ) : null}
    </>
  );
}

function ModelNotes() {
  return (
    <details className="estimate-details" data-testid="wind-notes">
      <summary>How this estimate works, and what it can't know</summary>
      <ul className="course-notes">
        <li>
          The wind is split into the part along the athlete's path and the part across it for every ~50 m of the course, using the direction of travel at that
          point. A wind coming from straight ahead is a headwind, from behind a tailwind, from the side a crosswind.
        </li>
        <li>
          Air resistance grows with the square of the wind speed. The model keeps the athlete's effort the same as at the target pace in calm air and works out
          the speed that effort gives in that wind. A tailwind helps much less than the same headwind hurts.
        </li>
        <li>
          The physics comes from published wind-tunnel and treadmill work (Pugh 1970; Davies 1980). Two settings are assumptions: how much of the forecast wind
          reaches the runner, and the athlete's drag area. The plausible range above shows how far the answer moves when the drag area changes.
        </li>
        <li>
          Not included: heat and humidity, hills (see Explore a Course), drafting in a pack, changes in wind during gusts, and how the wind changes behind
          buildings and trees. The wind direction is read as the direction the wind comes FROM; check it against another weather app.
        </li>
        <li>Where the course direction is not known, nothing is adjusted. The full write-up is in docs/wind-model.md.</li>
      </ul>
    </details>
  );
}
