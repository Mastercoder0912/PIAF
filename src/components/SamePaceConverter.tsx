import { formatDistanceLabel } from "../engine";
import { TextField } from "./TextField";
import { formatTenths } from "../display";
import { COMMON_CONVERTER_METERS, type SamePaceErrors } from "../effort/samePace";
import { CUSTOM } from "../state/useEffortCalculator";
import type { SamePaceConverter as SamePaceState } from "../state/useSamePaceConverter";

/** A message belongs under a field only once something has been typed there; an empty field is just "not filled in yet". */
function shownError(errors: SamePaceErrors, field: keyof SamePaceErrors, text: string): string[] | undefined {
  const message = errors[field];
  return message && text.trim() !== "" ? [message] : undefined;
}

function DistanceChoice({
  id,
  label,
  choice,
  text,
  onChoose,
  onEdit,
  error,
}: {
  id: string;
  label: string;
  choice: string;
  text: string;
  onChoose: (choice: string) => void;
  onEdit: (text: string) => void;
  error: string[] | undefined;
}) {
  return (
    <div className="group">
      <div className="field">
        <label htmlFor={`${id}-select`} className="label">
          {label}
        </label>
        <select id={`${id}-select`} className="input" value={choice} onChange={(event) => onChoose(event.target.value)}>
          {COMMON_CONVERTER_METERS.map((meters) => (
            <option key={meters} value={String(meters)}>
              {meters} m
            </option>
          ))}
          <option value={CUSTOM}>Custom distance…</option>
        </select>
      </div>
      {choice === CUSTOM ? (
        <TextField
          id={`${id}-custom`}
          label={`${label} in meters`}
          value={text}
          onChange={onEdit}
          errors={error}
          placeholder="e.g. 1500"
          inputMode="decimal"
        />
      ) : null}
    </div>
  );
}

/**
 * Same-Pace Distance Converter: a time for one distance becomes the time for another at exactly the same pace.
 * Recalculates on every change. Independent of the effort calculator next to it: no values are shared.
 */
export function SamePaceConverter({ conv }: { conv: SamePaceState }) {
  const { outcome } = conv;
  const errors: SamePaceErrors = outcome.ok ? {} : outcome.errors;
  const result = outcome.ok ? outcome.result : null;

  const missing: string[] = [];
  if (errors.originalDistance) missing.push("the original distance");
  if (errors.originalTime) missing.push("the original time");
  if (errors.newDistance) missing.push("the new distance");

  return (
    <div className="stack same-pace">
      <section className="card converter-card" aria-labelledby="converter-heading">
        <p className="course-kicker">Same-Pace Distance Converter</p>
        <h2 id="converter-heading" className="course-title">
          The same pace over a different distance
        </h2>
        <p>Enter a time for one distance, and choose another distance. You get the time for it at exactly the same pace.</p>

        <DistanceChoice
          id="converter-original"
          label="Original distance"
          choice={conv.originalChoice}
          text={conv.originalDistanceText}
          onChoose={conv.chooseOriginal}
          onEdit={conv.editOriginalDistance}
          error={shownError(errors, "originalDistance", conv.originalDistanceText)}
        />

        <div className="group">
          <TextField
            id="converter-time"
            label="Original time"
            value={conv.originalTimeText}
            onChange={conv.editOriginalTime}
            errors={shownError(errors, "originalTime", conv.originalTimeText)}
            hint="Minutes and seconds, with tenths if you have them. For example 2:45.0"
            placeholder="e.g. 2:45.0"
            inputMode="text"
          />
        </div>

        <DistanceChoice
          id="converter-new"
          label="New distance"
          choice={conv.newChoice}
          text={conv.newDistanceText}
          onChoose={conv.chooseNew}
          onEdit={conv.editNewDistance}
          error={shownError(errors, "newDistance", conv.newDistanceText)}
        />

        <div className="actions">
          <button type="button" className="btn btn-secondary" onClick={conv.reset} disabled={conv.isInitial}>
            Reset
          </button>
        </div>
      </section>

      <section className="card converter-card" aria-labelledby="converter-results-heading">
        <h2 id="converter-results-heading" className="group-title">
          Equivalent time <span className="estimate-pill">Same pace</span>
        </h2>
        {result ? (
          <>
            <div className="equivalent" aria-live="polite">
              <p className="equivalent-label">{formatDistanceLabel(result.newMeters)} at the same pace</p>
              <p className="equivalent-time" data-testid="equivalent-time">
                {formatTenths(result.equivalentSeconds)}
              </p>
              <p className="hint" data-testid="converter-from">
                {result.newMeters === result.originalMeters
                  ? `The same distance as the original, so the time is unchanged (${formatTenths(result.originalSeconds)}).`
                  : `From ${formatDistanceLabel(result.originalMeters)} in ${formatTenths(result.originalSeconds)}.`}
              </p>
            </div>

            <dl className="summary">
              <div className="stat">
                <dt className="stat-label">Pace per kilometer</dt>
                <dd className="stat-value" data-testid="pace-km">
                  {formatTenths(result.secondsPerKm)}
                  <span className="stat-unit"> /km</span>
                </dd>
              </div>
              <div className="stat">
                <dt className="stat-label">Pace per mile</dt>
                <dd className="stat-value" data-testid="pace-mile">
                  {formatTenths(result.secondsPerMile)}
                  <span className="stat-unit"> /mi</span>
                </dd>
              </div>
            </dl>

            <h3 className="group-title">Splits at this pace</h3>
            <div className="table-wrap">
              <table className="splits effort-table" data-testid="converter-table">
                <caption className="sr-only">Time at each distance, at the same pace</caption>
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
                  {result.rows.map((row) => (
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
            <p className="hint">Times are rounded to the nearest tenth of a second; the calculation keeps full precision.</p>
            <p className="estimate-note">
              A same-pace mathematical conversion, not a prediction of how the athlete would actually race the new distance. It does not account for
              fatigue, acceleration or race strategy.
            </p>
          </>
        ) : (
          <p className="hint" data-testid="converter-waiting" role="status">
            Still needed to show the equivalent time: {missing.join(", ")}.
          </p>
        )}
      </section>
    </div>
  );
}
