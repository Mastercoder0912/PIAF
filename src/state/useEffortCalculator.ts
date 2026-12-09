import { useCallback, useMemo, useState } from "react";
import { calculateEffort, type EffortOutcome } from "../effort/effort";

/** "custom" means the text field is used; any other value is a one-tap choice and equals the text. */
export const CUSTOM = "custom";

export interface EffortState {
  distanceChoice: string;
  distanceText: string;
  personalBestText: string;
  effortChoice: string;
  effortText: string;
}

export const INITIAL_EFFORT_STATE: EffortState = {
  distanceChoice: "1600",
  distanceText: "1600",
  personalBestText: "",
  effortChoice: "80",
  effortText: "80",
};

export interface EffortCalculator extends EffortState {
  /** Recalculated on every change; never stale. */
  outcome: EffortOutcome;
  chooseDistance: (choice: string) => void;
  editDistance: (text: string) => void;
  editPersonalBest: (text: string) => void;
  chooseEffort: (choice: string) => void;
  editEffort: (text: string) => void;
  reset: () => void;
  isInitial: boolean;
}

/**
 * State for the Race Effort Calculator. It lives in App (not inside the screen) so what was typed survives
 * switching sections, and it is in memory only: nothing is saved, and it is separate from the race calculator.
 */
export function useEffortCalculator(): EffortCalculator {
  const [state, setState] = useState<EffortState>(INITIAL_EFFORT_STATE);

  const outcome = useMemo(() => calculateEffort(state), [state]);

  const chooseDistance = useCallback((choice: string) => {
    // Choosing "Custom" keeps whatever is typed; a one-tap choice replaces it.
    setState((s) => (choice === CUSTOM ? { ...s, distanceChoice: CUSTOM } : { ...s, distanceChoice: choice, distanceText: choice }));
  }, []);
  const editDistance = useCallback((text: string) => setState((s) => ({ ...s, distanceText: text })), []);
  const editPersonalBest = useCallback((text: string) => setState((s) => ({ ...s, personalBestText: text })), []);
  const chooseEffort = useCallback((choice: string) => {
    setState((s) => (choice === CUSTOM ? { ...s, effortChoice: CUSTOM } : { ...s, effortChoice: choice, effortText: choice }));
  }, []);
  const editEffort = useCallback((text: string) => setState((s) => ({ ...s, effortText: text })), []);
  const reset = useCallback(() => setState(INITIAL_EFFORT_STATE), []);

  const isInitial = (Object.keys(INITIAL_EFFORT_STATE) as (keyof EffortState)[]).every((k) => state[k] === INITIAL_EFFORT_STATE[k]);

  return { ...state, outcome, chooseDistance, editDistance, editPersonalBest, chooseEffort, editEffort, reset, isInitial };
}
