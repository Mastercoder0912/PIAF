import { useState } from "react";
import { CalculatorScreen } from "./screens/CalculatorScreen";
import { CompareCoursesScreen } from "./screens/CompareCoursesScreen";
import { CourseExplorerScreen } from "./screens/CourseExplorerScreen";
import { EffortCalculatorScreen, type EffortTab } from "./screens/EffortCalculatorScreen";
import { useEffortCalculator } from "./state/useEffortCalculator";
import { useSamePaceConverter } from "./state/useSamePaceConverter";
import type { Clock } from "./live/stopwatch";
import { PacerModeScreen, type PacerView } from "./screens/PacerModeScreen";
import { useCalculator } from "./state/useCalculator";
import { useLiveSession } from "./state/useLiveSession";
import { useWeather } from "./state/useWeather";
import { useWindAdjust } from "./state/useWindAdjust";
import { WindAdjustCard } from "./components/WindAdjustCard";
import { WeatherCard } from "./components/WeatherCard";
import { useLocations } from "./state/useLocations";
import { sessionPhase } from "./live/session";

type Screen = "calculator" | "pacer";
/** The top-level modes. Race Pacer is everything that existed before; the others are separate from it. */
type Mode = "race" | "course" | "compare" | "effort";

/** `clock` is only for tests; the app uses the browser's monotonic clock. */
export default function App({ clock }: { clock?: Clock } = {}) {
  const [mode, setMode] = useState<Mode>("race");
  // The Race Effort Calculator is separate from everything else; its inputs live here only so they survive switching sections.
  const effort = useEffortCalculator();
  const converter = useSamePaceConverter();
  const [effortTab, setEffortTab] = useState<EffortTab>("effort");
  const [screen, setScreen] = useState<Screen>("calculator");
  const [pacerView, setPacerView] = useState<PacerView>("setup");

  // Both live here (not inside a screen) so inputs, results and locations survive switching screens.
  // Pacing locations are kept separate from the calculator's split results.
  const locations = useLocations();
  const calc = useCalculator({
    // Reset clears the locations too, so it asks first when there are any.
    hasExtraData: locations.count > 0,
    onReset: locations.clear,
  });
  const race = calc.result?.calculation ?? null;
  // Weather-adjusted pacing only READS the calculated race; it is off until the coach switches it on.
  const windAdjust = useWindAdjust(race);
  // The live session (stopwatch and recorded times) is separate from both of the above.
  const live = useLiveSession(clock);
  // Weather is optional and independent of everything above: nothing else reads it.
  const weather = useWeather();
  const liveActive = sessionPhase(live.state) !== "idle";

  return (
    <div className="app">
      <header className="app-header">
        <div className="brand">
          Running <span className="brand-accent">Pacer</span>
        </div>
        {mode === "race" ? (
          <nav aria-label="Primary" className="nav">
            <button
              type="button"
              className="nav-btn"
              aria-current={screen === "calculator" ? "page" : undefined}
              onClick={() => setScreen("calculator")}
            >
              Calculator
            </button>
            <button
              type="button"
              className="nav-btn"
              aria-current={screen === "pacer" ? "page" : undefined}
              onClick={() => setScreen("pacer")}
            >
              Pacer Mode
              {liveActive ? (
                <>
                  <span className="nav-live" aria-hidden="true" />
                  {" "}
                  <span className="sr-only">(live session in progress)</span>
                </>
              ) : null}
            </button>
          </nav>
        ) : null}
      </header>

      <nav aria-label="Sections" className="mode-nav">
        <div className="mode-switch">
          <button
            type="button"
            className="mode-btn"
            aria-current={mode === "race" ? "page" : undefined}
            onClick={() => setMode("race")}
          >
            Race Pacer
            {liveActive && mode !== "race" ? (
              <>
                <span className="nav-live" aria-hidden="true" />
                {" "}
                <span className="sr-only">(live session in progress)</span>
              </>
            ) : null}
          </button>
          <button
            type="button"
            className="mode-btn"
            aria-current={mode === "course" ? "page" : undefined}
            onClick={() => setMode("course")}
          >
            Explore a Course
          </button>
          <button
            type="button"
            className="mode-btn"
            aria-current={mode === "compare" ? "page" : undefined}
            onClick={() => setMode("compare")}
          >
            Compare Courses
          </button>
          <button
            type="button"
            className="mode-btn"
            aria-current={mode === "effort" ? "page" : undefined}
            onClick={() => setMode("effort")}
          >
            Effort Calculator
          </button>
        </div>
      </nav>

      <main className="container">
        {mode !== "race" ? (
          <>
            {liveActive ? (
              <p className="live-banner" role="status">
                A live pacing session is still running.{" "}
                <button
                  type="button"
                  className="btn btn-secondary btn-small"
                  onClick={() => {
                    setMode("race");
                    setScreen("pacer");
                    setPacerView("live");
                  }}
                >
                  Back to the live pacer
                </button>
              </p>
            ) : null}
            {mode === "course" ? (
              <CourseExplorerScreen
                race={race}
                raceIsStale={calc.isStale}
                onOpenCalculator={() => {
                  setMode("race");
                  setScreen("calculator");
                }}
              />
            ) : mode === "compare" ? (
              <CompareCoursesScreen />
            ) : (
              <EffortCalculatorScreen calc={effort} converter={converter} tab={effortTab} onTabChange={setEffortTab} />
            )}
          </>
        ) : screen === "calculator" ? (
          <CalculatorScreen
            calc={calc}
            pacingLocationCount={locations.count}
            below={<WindAdjustCard wind={windAdjust} race={race} raceIsStale={calc.isStale} />}
          />
        ) : (
          <PacerModeScreen
            race={race}
            isStale={calc.isStale}
            locations={locations}
            live={live}
            view={pacerView}
            onViewChange={setPacerView}
            onOpenCalculator={() => setScreen("calculator")}
            weatherSlot={<WeatherCard weather={weather} />}
          />
        )}
      </main>
    </div>
  );
}
