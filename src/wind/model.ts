/**
 * The wind-effect model: what a given wind does to the speed an athlete can hold for the SAME effort.
 *
 * It is a physics model, not a fixed percentage. Nothing here is a measurement of a specific runner; see
 * docs/wind-model.md for the sources, every assumption and the known limits.
 *
 * How it works, for one piece of road with a wind blowing at it:
 *   1. Air speed along the direction of travel is  u = v + h   (v = runner speed, h = headwind component; h < 0 is a tailwind).
 *      The crosswind c adds to the total air speed:  |v_air| = sqrt(u^2 + c^2).
 *   2. Drag acts opposite the air velocity, so along the path it is   F = 1/2 * rho * CdA * |v_air| * u .
 *   3. Compared with running at the same speed in calm air, the aerodynamic POWER changes by
 *        dP = F * v  -  1/2 * rho * CdA * v^3
 *   4. That extra mechanical power costs more (or less) metabolic power, using the apparent efficiencies Davies (1980)
 *      measured in a wind tunnel: about 0.35 against a head wind and about 1.2 with a following wind. A tailwind
 *      therefore gives back much less than the same headwind takes away.
 *   5. The athlete holds the SAME metabolic power as at the target pace in calm air. Solve for the speed that does that.
 */

export interface WindModelParams {
  /** Body mass, kg. Only matters through the ratio of aerodynamic cost to total running cost. */
  massKg: number;
  /** Net energy cost of running on the flat, J per kg per metre. */
  runningCostJPerKgM: number;
  /** Drag area (drag coefficient x frontal area), m^2. The least certain number in the model. */
  dragAreaM2: number;
  /** Apparent mechanical efficiency against a headwind (Davies 1980: about 0.35). */
  headwindEfficiency: number;
  /** Apparent efficiency with a following wind (Davies 1980: about 1.2). */
  tailwindEfficiency: number;
  /** Forecast winds are measured 10 m up. The runner is about 1 m up, where it is slower. This is the share that reaches them. */
  exposureFactor: number;
  /** Air density, kg/m^3. */
  airDensity: number;
}

/** Drag-area bounds. Published drag shares of running cost differ about 2x (Pugh ~8% vs Davies ~4% at 6 m/s). */
export const DRAG_AREA_LOW = 0.2;
export const DRAG_AREA_CENTRAL = 0.3;
export const DRAG_AREA_HIGH = 0.4;

export const DEFAULT_MASS_KG = 70;
export const RUNNING_COST_J_PER_KG_M = 4.0;
export const HEADWIND_EFFICIENCY = 0.35;
export const TAILWIND_EFFICIENCY = 1.2;

/** How much of the 10 m wind reaches a runner. From a log wind profile, an assumption (see docs/wind-model.md). */
export const EXPOSURE = {
  open: 0.6, // flat open ground / wide roads (roughness length ~0.03 m)
  typical: 0.5, // parks and edges of town (~0.1 m)
  sheltered: 0.35, // trees and buildings (~0.3 m)
} as const;
export type Exposure = keyof typeof EXPOSURE;
export const DEFAULT_EXPOSURE: Exposure = "typical";

/** Below this forecast wind speed (m/s, at 10 m) the app calls the wind "calm" and applies nothing. About 2.2 mph. */
export const CALM_WIND_MPS = 1;

/** Dry-air density from temperature at sea-level pressure. Humidity changes it by under 1%; altitude is not known. */
export function airDensityKgM3(tempC: number): number {
  if (!Number.isFinite(tempC)) return 1.2;
  const kelvin = Math.min(Math.max(tempC, -40), 50) + 273.15;
  return 101_325 / (287.05 * kelvin);
}

export function defaultParams(overrides: Partial<WindModelParams> = {}): WindModelParams {
  return {
    massKg: DEFAULT_MASS_KG,
    runningCostJPerKgM: RUNNING_COST_J_PER_KG_M,
    dragAreaM2: DRAG_AREA_CENTRAL,
    headwindEfficiency: HEADWIND_EFFICIENCY,
    tailwindEfficiency: TAILWIND_EFFICIENCY,
    exposureFactor: EXPOSURE[DEFAULT_EXPOSURE],
    airDensity: airDensityKgM3(15),
    ...overrides,
  };
}

/**
 * The speed (m/s) an athlete can hold for the same metabolic power as running `calmSpeed` in calm air, when the
 * air at runner height has an along-track component `headwind` (m/s, negative = tailwind) and a crosswind `crosswind`.
 * Both are the wind AT THE RUNNER: apply the exposure factor before calling.
 */
export function equalEffortSpeed(calmSpeed: number, headwind: number, crosswind: number, params: WindModelParams): number {
  if (!(calmSpeed > 0)) return calmSpeed;
  if (headwind === 0 && crosswind === 0) return calmSpeed;

  const k = 0.5 * params.airDensity * params.dragAreaM2;
  const baseCost = params.runningCostJPerKgM * params.massKg; // W per (m/s)

  // Extra metabolic power relative to calm air at the same speed v.
  const extraMetabolic = (v: number): number => {
    const along = v + headwind;
    const airSpeed = Math.hypot(along, crosswind);
    const extraMechanical = k * v * (airSpeed * along - v * v);
    return extraMechanical > 0 ? extraMechanical / params.headwindEfficiency : extraMechanical / params.tailwindEfficiency;
  };
  const totalCost = (v: number): number => baseCost * v + extraMetabolic(v);
  const budget = baseCost * calmSpeed;

  // totalCost rises with v, so bisect. The answer is never beyond 3x the calm speed (it would take a gale).
  let lo = calmSpeed * 0.05;
  let hi = calmSpeed * 3;
  for (let i = 0; i < 80; i++) {
    const mid = (lo + hi) / 2;
    if (totalCost(mid) > budget) hi = mid;
    else lo = mid;
  }
  return (lo + hi) / 2;
}

/** Convenience for docs and the UI: the pace change (seconds per mile) for one wind on one piece of road. */
export function paceChangeSecondsPerMile(calmSpeed: number, headwind: number, crosswind: number, params: WindModelParams): number {
  const adjusted = equalEffortSpeed(calmSpeed, headwind, crosswind, params);
  return 1609.344 / adjusted - 1609.344 / calmSpeed;
}

