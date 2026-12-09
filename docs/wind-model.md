# Weather-adjusted pacing: the wind model

This document explains exactly what the wind estimate in Race Pacer calculates, which numbers it assumes, where those numbers come
from, and what it cannot know. The code is in `src/wind/`; it only **reads** the calculated race and never changes it.

**Status: a physics-based estimate that has not been validated against real race data.** Treat the output as "roughly how much the
wind could matter", not as a prediction. The app labels it an estimate everywhere it appears.

## What it answers

"If the athlete runs at the same effort as their target pace in calm air, how much slower or faster is the same course in this wind?"

It does **not** use a fixed percentage ("headwind = 3% slower"). The effect depends on wind speed, the athlete's speed, the direction
of travel at every point on the course, and a few body and air settings.

## Directions (the part that is easy to get backwards)

- A **bearing** is a compass direction in degrees clockwise from north: 0 = N, 90 = E, 180 = S, 270 = W.
- **Wind direction is where the wind comes FROM** (the meteorological convention). A 270° wind comes from the west and blows toward the east.
- Relative angle: `θ = wind-from bearing − travel bearing`, wrapped to (−180°, 180°].
- Along-track component: `h = W · cos θ`. Positive is a **headwind**, negative a **tailwind**.
- Across-track component: `c = W · |sin θ|`.
- Check: running north (0°) with wind from the north (0°) gives θ = 0, h = +W (pure headwind). Wind from the south (180°) gives h = −W (pure tailwind). Wind from the east (90°) gives h = 0, c = W (pure crosswind).
- The card shows the wind as "from NW (315°), blowing toward SE" so a coach can check it against any other weather app.

**Classification** (per ~50 m piece): |θ| ≤ 45° head, |θ| ≥ 135° tail, otherwise cross; below 1 m/s (about 2 mph) forecast wind it is "calm".
A leg or the whole race is labelled with one effect when that effect covers at least 70% of the distance with a known direction, otherwise **Mixed**.

**Open item:** WeatherAPI.com's documentation pages I could read did not state the `wind_degree` convention explicitly. The app assumes the
standard "from" convention (their sample data pairs 315° with NW, consistent with it). The forecast proxy also drops any hour whose
degrees and compass label disagree by more than one 16-point step. This needs one real-world check: compare a forecast's "from NW"
against another weather app on the same day.

## The model

For each piece of the course (about 50 m, and always split at the turn of an out-and-back) with runner speed `v` along the path:

1. **Air speed along the path:** `u = v + h`. With a crosswind `c`, total air speed is `|v_air| = √(u² + c²)`.
2. **Drag along the path:** `F = ½ · ρ · CdA · |v_air| · u` (drag acts opposite the air velocity; this is the form used by Pugh 1971 and Mureika 2001, extended to include a crosswind through `|v_air|`).
3. **Extra aerodynamic power vs. calm air at the same speed:** `ΔP = F·v − ½ρ·CdA·v³`.
4. **Extra metabolic power** = `ΔP / e`, where `e` is the apparent efficiency against the wind: **0.35 for ΔP > 0 (headwind)** and **1.2 for ΔP < 0 (tailwind)** (Davies 1980). A following wind therefore gives back less than the same headwind costs.
5. **Equal effort:** total metabolic power = `Cr · m · v + extra`. The athlete holds the same total as at the target pace in calm air, `Cr · m · v₀`. The model solves for `v` (bisection).
6. A piece's time is `length / v`. A leg's adjusted time is the sum of its pieces. The race total is the sum of the legs.

The target speed `v₀` for each leg is that leg's own distance ÷ time from the Race Pacer result, so uneven target splits stay uneven.

### Wind in time
A forecast gives hourly wind for the race day. Each piece uses the wind at the clock time the athlete is expected to be there (start time +
the **original** target time to that point), interpolated between hours as a vector (so 350° and 10° blend through north). Before the
first or after the last forecast hour of the day, the nearest hour is used. Manual entry is one steady wind.

### Gusts
Gusts are **not** folded into the estimate. When the provider gives gusts, the card shows one extra line: the impact if the wind blew at its gust speed for the whole race. It is a worst-case sensitivity.

## Numbers the model assumes

| Setting | Default | Range / options | Basis |
|---|---|---|---|
| Body mass `m` | 70 kg (154 lb) | user entry | assumption |
| Running cost `Cr` | 4.0 J·kg⁻¹·m⁻¹ | fixed | commonly cited net cost of flat running (about 1 kcal·kg⁻¹·km⁻¹, Margaria 1963); **not re-checked against the paper this session** |
| Drag area `CdA` | 0.30 m² | 0.20 – 0.40 m² (shown as the plausible range) | **the least certain input.** Published drag shares of running cost differ about 2×: Pugh reports roughly 8% at 6 m/s, Davies roughly 4% at 6 m/s. 0.2–0.4 spans both |
| Efficiency vs. headwind | 0.35 | fixed | Davies 1980 |
| Efficiency with tailwind | 1.2 | fixed | Davies 1980 |
| Air density `ρ` | from temperature at sea-level pressure (1.225 kg/m³ at 15 °C); 15 °C if no temperature | — | ideal gas law. Humidity (under 1%) and altitude are ignored |
| Wind exposure | typical = 0.5 | open 0.6, typical 0.5, sheltered 0.35 | **my assumption.** Forecast wind is for 10 m height; a runner is about 1 m up. Factors come from a standard logarithmic wind profile with roughness lengths of 0.03 m (open), 0.1 m (typical) and 0.3 m (sheltered). Not validated for runners |

The "plausible range" on the card is the same calculation with `CdA` at 0.2 and 0.4. It reflects uncertainty in the drag area only, **not** in
exposure, mass, the forecast, or the model structure.

For orientation, at a 6:00/mile pace with a steady 3 m/s wind at runner height, the model gives roughly +16 / +23 / +30 s per mile
(low / central / high drag area) for a direct headwind and about −4 s per mile for the same tailwind at the central drag area (15 °C air, 70 kg;
the tests check exact values against an independent implementation).

## Sources and how far they were checked

I read abstracts and summaries, not the full papers, and could not reach every page I tried. Statements below are limited to what those sources said.

- **Pugh, L.G.C.E. (1970).** *Oxygen intake in track and treadmill running with observations on the effect of air resistance.* J Physiol 207:823–835. Air resistance is a few percent of running cost at middle-distance speeds and more at sprint speeds; the extra oxygen cost rises with the square of the wind speed.
- **Pugh, L.G.C.E. (1971).** *The influence of wind resistance in running and walking and the mechanical efficiency of work against horizontal or vertical forces.* J Physiol 213:255–276. Drag form and the effect of running behind another runner.
- **Davies, C.T.M. (1980).** J Appl Physiol 48(4):702–709, on how wind assistance and resistance affect a runner. Apparent efficiency of about 0.35 against a headwind and about 1.2 with a following wind, which is the origin of the asymmetry in this model. (I am giving the journal reference and the findings as I read them in the abstract; I am not certain of the exact title wording.)
- **Mureika, J.R. (2001).** *The legality of wind and altitude assisted performances in the sprints.* arXiv:physics/0102039. Drag as `½ρA·CdA(v − w)²` using only the along-track wind component.
- **WeatherAPI.com documentation** for the forecast endpoint (hourly wind speed, degrees, compass direction, gusts; documented forecast window up to 14 days, shorter on lower plans).

Not used: a running-coaching article that quotes smaller rules of thumb (about 12 s per mile for a headwind equal to running speed). I could not verify it and it disagrees with the physics sources above, so the model is not calibrated to it. That disagreement is exactly why real-world validation is needed.

## What it does not include

- Heat, humidity and sun (displayed only), and altitude.
- Hills (see *Explore a Course*), and any interaction between wind and slope.
- Drafting in a pack (Pugh measured a real benefit), and the wind-shadow of other runners.
- Gust-by-gust changes, buildings and trees (only the single exposure factor), and local effects such as a bridge or an open field.
- Crosswind effects on balance and stride beyond the added drag.
- Different athletes: one drag area, one running cost.
- Changes of effort. A real athlete may race harder into a headwind early and ease off, or run by feel; the model holds effort constant on every piece.

## Courses and direction

- **GPS course (Course Explorer):** the race is laid onto the recorded route in proportion (the course must be within 3% of the race distance, the same rule as the elevation estimate). The bearing of each ~50 m piece is the straight line between its two ends. Pieces over an unrecorded gap get **no adjustment** and the card reports the unknown share. A piece that straddles a sharp corner is read along the diagonal; the effect is small (a fraction of a second per corner in the tests).
- **One direction (manual):** a single bearing for the whole race. Only appropriate for a course that stays on one heading.
- **Out and back (manual):** the bearing out to half distance, then the opposite bearing back. The two halves are computed separately.
- **Unknown direction:** the wind is shown and **nothing is adjusted**. The app never defaults to a bearing, and never reduces a looping or multi-turn course to one bearing on its own.

## Forecast, not current weather

The app asks `/api/forecast?q=<place>&date=<race date>` (a server function that holds the WeatherAPI key; the key never reaches the browser).
It never falls back to current conditions. If the forecast cannot be provided — the date is past, further ahead than the account's plan
allows, the place is unknown, the service fails or times out — the card says so in plain language, keeps the athlete's original targets,
and offers manual entry. A forecast is only used for the exact place and date it was loaded for.

**Plan limit:** the WeatherAPI docs list forecasts of "3–14 days" depending on plan. I could not confirm the limit on this account. Expect "forecast
not available" for race dates more than a few days away on a free plan.

## Data that would improve it

1. Real race results with the measured wind (anemometer or nearby weather-station) for the same course and athletes: the only way to calibrate drag area and exposure.
2. Course-level shelter information (open road vs. tree-lined) instead of one exposure setting.
3. Athlete-specific values (frontal area, mass) and pace-by-effort data.
4. A weather source that reports wind near ground level, or a station network close to the course.
5. Pace and heart-rate files from athletes running the same course in different winds.

## How it is tested

Unit tests (`tests/wind/`, `tests/weather/forecast*.test.ts`, `tests/ui/windAdjust.test.tsx`) use fixed inputs and never call the live
API. Model values are checked against an independent Python implementation of the same equations. Cases covered: direct headwind, tailwind,
perpendicular crosswind, different wind speeds and course bearings, meteorological direction handling, out-and-back, a loop with several direction
changes, missing GPS/direction, missing or stale forecast, manual entry, forecast vs. manual, failed and timed-out requests, the feature disabled, and
unchanged Race Pacer results.
