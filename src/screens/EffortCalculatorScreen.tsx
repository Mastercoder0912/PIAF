import { formatDistanceLabel } from "../engine";
import { SegmentedControl } from "../components/SegmentedControl";
import { TextField } from "../components/TextField";
import { formatTenths } from "../display";
import { COMMON_RACE_METERS, type EffortErrors } from "../effort/effort";
import { CUSTOM, type EffortCalculator } from "../state/useEffortCalculator";
import type { SamePaceConverter as SamePaceState } from "../state/useSamePaceConverter";
import { SamePaceConverter } from "../components/SamePaceConverter";

const DISTANCE_OPTIONS = [
  ...COMMON_RACE_METERS.map((meters) => ({ value: String(meters), label: `${meters} m` })),
  { value: CUSTOM, label: "Custom" },
];
const EFFORT_OPTIONS = [
  ...[80, 85, 90, 95].map((percent) => ({ value: String(percent), label: `${percent}%` })),
  { value: CUSTOM, label: "Custom" },
];

/** A message belongs under a field only once something has been typed there; an empty field is just "not filled in yet". */
function shownError(errors: EffortErrors, field: keyof EffortErrors, text: string): string[] | undefined {
  const message = errors[field];
  return message && text.trim() !== "" ? [message] : undefined;
}

/** "25% slower than", or "the same as" at 100%. */
function describeEffort(effortPercent: number): string {
  const slowerPercent = (100 / effortPercent - 1) * 100;
  if (Math.abs(slowerPercent) < 0.05) return "the same as the personal best";
  return `${Number(slowerPercent.toFixed(1))}% slower than the personal best`;
}

export type EffortTab = "effort" | "same-pace";

const TAB_OPTIONS: { value: EffortTab; label: string }[] = [
  { value: "effort", label: "Effort percentage" },
  { value: "same-pace", label: "Same-pace converter" },
];

/**
 * The Race Effort Calculator section: two separate calculators behind a switch. They share no inputs or results.
 */
export function EffortCalculatorScreen({
  calc,
  converter,
  tab,
  onTabChange,
}: {
  calc: EffortCalculator;
  converter: SamePaceState;
  tab: EffortTab;
  onTabChange: (tab: EffortTab) => void;
}) {
  return (
    <div className="stack effort-section">
      <SegmentedControl legend="Calculator" value={tab} options={TAB_OPTIONS} onChange={onTabChange} />
      {tab === "effort" ? <EffortByPercentage calc={calc} /> : <SamePaceConverter conv={converter} />}
    </div>
  );
}

/**
 * Race Effort Calculator: from a distance, a personal best and an effort percentage, the target time at each
 * stretch of the race. Recalculates on every change. Separate from the Race Pacer: nothing here is shared with it.
 */
function EffortByPercentage({ calc }: { calc: EffortCalculator }) {
  const { outcome } = calc;
  const errors: EffortErrors = outcome.ok ? {} : outcome.errors;
  const plan = outcome.ok ? outcome.plan : null;

  const missing: string[] = [];
  if (errors.distance) missing.push("the race distance");
  if (errors.personalBest) missing.push("the personal best");
  if (errors.effort) missing.push("the effort");

  return (
    <div className="stack effort-calculator">
      <section className="card" aria-labelledby="effort-heading">
        <p className="course-kicker">Race Effort Calculator</p>
        <h2 id="effort-heading" className="course-title">
          Target times for a percentage effort
        </h2>
        <p>Enter the race distance, the athlete's personal best, and the effort. The times update as you type.</p>

        <div className="group">
          <h3 className="group-title" id="effort-distance-heading">
            Race distance
          </h3>
          <SegmentedControl
            legend="Race distance"
            value={calc.distanceChoice}
            options={DISTANCE_OPTIONS}
            onChange={calc.chooseDistance}
            className="segmented-grid"
          />
          {calc.distanceChoice === CUSTOM ? (
            <TextField
              id="effort-distance"
              label="Distance in meters"
              value={calc.distanceText}
              onChange={calc.editDistance}
              errors={shownError(errors, "distance", calc.distanceText)}
              placeholder="e.g. 1200"
              inputMode="decimal"
            />
          ) : null}
        </div>

        <div className="group">
          <h3 className="group-title" id="effort-pb-heading">
            Personal best
          </h3>
          <TextField
            id="effort-pb"
            label="Personal best for this distance"
            value={calc.personalBestText}
            onChange={calc.editPersonalBest}
            errors={shownError(errors, "personalBest", calc.personalBestText)}
            hint="Minutes and seconds, with tenths if you have them. For example 4:30.0"
            placeholder="e.g. 4:30.0"
            inputMode="text"
          />
        </div>

        <div className="group">
          <h3 className="group-title" id="effort-percent-heading">
            Effort
          </h3>
          <SegmentedControl
            legend="Effort percentage"
            value={calc.effortChoice}
            options={EFFORT_OPTIONS}
            onChange={calc.chooseEffort}
            className="segmented-grid"
          />
          {calc.effortChoice === CUSTOM ? (
            <TextField
              id="effort-percent"
              label="Effort (% of personal-best speed)"
              value={calc.effortText}
              onChange={calc.editEffort}
              errors={shownError(errors, "effort", calc.effortText)}
              hint={`From 10 to 100. For example 82.5`}
              placeholder="e.g. 82.5"
              inputMode="decimal"
            />
          ) : null}
        </div>

        <div className="actions">
          <button type="button" className="btn btn-secondary" onClick={calc.reset} disabled={calc.isInitial}>
            Reset
          </button>
        </div>
      </section>

      <section className="card estimate-card" aria-labelledby="effort-results-heading">
        <h2 id="effort-results-heading" className="group-title">
          Target times <span className="estimate-pill">Estimate</span>
        </h2>
        {plan ? (
          <>
            <p className="estimate-difference" data-testid="effort-summary" aria-live="polite">
              {formatDistanceLabel(plan.raceMeters)} at {Number(plan.effortPercent.toFixed(2))}% effort: target time{" "}
              <strong data-testid="effort-target">{formatTenths(plan.targetSeconds)}</strong>
            </p>
            <p className="hint" data-testid="effort-explain">
              Personal best {formatTenths(plan.personalBestSeconds)}. {Number(plan.effortPercent.toFixed(2))}% of personal-best speed is a
              time {describeEffort(plan.effortPercent)}.
            </p>
            <div className="table-wrap">
              <table className="splits effort-table" data-testid="effort-table">
                <caption className="sr-only">Estimated target time at each distance</caption>
                <thead>
                  <tr>
                    <th scope="col">Distance</th>
                    <th scope="col" className="col-time">
                      Split
                    </th>
                    <th scope="col" className="col-time">
                      Cumulative
                    </th>
                  </tr>
                </thead>
                <tbody>
                  {plan.rows.map((row) => (
                    <tr key={row.distanceMeters} className={row.isFinish ? "finish-row" : undefined}>
                      <th scope="row" className="col-distance">
                        <span className="distance-text">{row.label}</span>
                        {row.isFinish ? <span className="finish-pill">Finish</span> : null}
                      </th>
                      <td className="col-time">{formatTenths(row.splitSeconds)}</td>
                      <td className="col-time">{formatTenths(row.cumulativeSeconds)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            <p className="hint">
              <strong>Split</strong> is the time for that stretch; <strong>Cumulative</strong> is the time from the start. Times are rounded to the nearest tenth, so a split can
              differ by 0.1 s from the difference of two cumulative times.
            </p>
            <p className="estimate-note">
              An estimate. The effort is a share of personal-best speed, run evenly over the whole race. It is a proportional pace, not a measure of how hard
              the athlete is working.
            </p>
          </>
        ) : (
          <p className="hint" data-testid="effort-waiting" role="status">
            Still needed to show the target times: {missing.join(", ")}.
          </p>
        )}
      </section>
    </div>
  );
}
