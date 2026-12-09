import { useCallback, useMemo, useState } from "react";
import { convertSamePace, type SamePaceOutcome } from "../effort/samePace";
import { CUSTOM } from "./useEffortCalculator";

export interface SamePaceState {
  originalChoice: string;
  originalDistanceText: string;
  originalTimeText: string;
  newChoice: string;
  newDistanceText: string;
}

export const INITIAL_SAME_PACE_STATE: SamePaceState = {
  originalChoice: "800",
  originalDistanceText: "800",
  originalTimeText: "",
  newChoice: "400",
  newDistanceText: "400",
};

export interface SamePaceConverter extends SamePaceState {
  /** Recalculated on every change; never stale. */
  outcome: SamePaceOutcome;
  chooseOriginal: (choice: string) => void;
  editOriginalDistance: (text: string) => void;
  editOriginalTime: (text: string) => void;
  chooseNew: (choice: string) => void;
  editNewDistance: (text: string) => void;
  reset: () => void;
  isInitial: boolean;
}

/**
 * State for the Same-Pace Distance Converter. Like the effort calculator it lives in App so what was typed survives
 * switching sections, it is in memory only, and it shares no values with the effort calculator.
 */
export function useSamePaceConverter(): SamePaceConverter {
  const [state, setState] = useState<SamePaceState>(INITIAL_SAME_PACE_STATE);

  const outcome = useMemo(() => convertSamePace(state), [state]);

  // Choosing "Custom" keeps whatever is typed; a one-tap choice replaces it.
  const chooseOriginal = useCallback((choice: string) => {
    setState((s) => (choice === CUSTOM ? { ...s, originalChoice: CUSTOM } : { ...s, originalChoice: choice, originalDistanceText: choice }));
  }, []);
  const chooseNew = useCallback((choice: string) => {
    setState((s) => (choice === CUSTOM ? { ...s, newChoice: CUSTOM } : { ...s, newChoice: choice, newDistanceText: choice }));
  }, []);
  const editOriginalDistance = useCallback((text: string) => setState((s) => ({ ...s, originalDistanceText: text })), []);
  const editOriginalTime = useCallback((text: string) => setState((s) => ({ ...s, originalTimeText: text })), []);
  const editNewDistance = useCallback((text: string) => setState((s) => ({ ...s, newDistanceText: text })), []);
  const reset = useCallback(() => setState(INITIAL_SAME_PACE_STATE), []);

  const isInitial = (Object.keys(INITIAL_SAME_PACE_STATE) as (keyof SamePaceState)[]).every((k) => state[k] === INITIAL_SAME_PACE_STATE[k]);

  return { ...state, outcome, chooseOriginal, editOriginalDistance, editOriginalTime, chooseNew, editNewDistance, reset, isInitial };
}
