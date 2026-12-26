# Lattice

A local static-browser research prototype for finite complex impedance, passive one-port S11 data, a computed reflection-plane grid, and explicitly bounded ideal lossless L-matching.

## Current status

Research prototype 0.9.0. Core tests, a deterministic Node probe, and real Chromium checks have been run locally. The supplied S1P examples are analytic data with synthetic/no-VNA-capture comments, not measurements. No calibrated RF capture, physical antenna match, production readiness, or hardware validation is claimed.

## Supported ideal branches

The exported `solveMatchingNetwork` supports only these cases for a finite passive load and positive finite `Z0` and frequency:

- **`0 < R < Z0`:** series L or C plus a **reference-input (source-side) shunt L**. Viewed mathematically from the load, the transforms are series reactance then shunt admittance. The literal input-node equation is `Yin = 1 / (Zload + jXseries) + jBshunt`, so the shunt is not across the load. The original exported `solveLowPassL` retains its restrictive below-Z0 guard and numerical mapping.
- **`R > Z0`:** a **load-side shunt C or L** plus a series L between the reference input and that shunted load for the primary branch. The reactance-sign alternative uses the opposite shunt and series component types. Viewed from the load, the transforms are shunt admittance then series reactance, in the opposite order from the first branch. With `G0 = 1/Z0` and the actual shunt-node conductance `g = Re(1/Zload) = R/(R^2+X^2)`, it uses positive `Bafter = sqrt(G0*g - g^2)`, `susceptanceChange = Bafter - Im(1/Zload)`, then positive series reactance to cancel the resulting negative imaginary impedance. For `X = 0`, `g = 1/R`, giving the specified resistive-load formula; using `1/R` for a reactive load would not satisfy the literal shunt-node equation.
- **`R = Z0`, `X != 0`:** one series reactance cancels the load reactance; no shunt component is invented. Exactly `Z = Z0` remains `alreadyMatched` with an empty path.

Zero or negative load resistance remains unsupported for synthesis. Signed step data is exposed in `viewFromLoad`, including `series` or `shunt`, start/end states, `reactanceChange`, `susceptanceChange`, and the relevant admittances. Common results include `intermediateImpedance`; backward-compatible `afterSeries` is emitted only for the below-Z0 branch.

For the supported `R > Z0` case with both feasible signs, `solveMatchingNetworks` exposes independently reconstructed candidates where both signs are supported, including supported `R < Z0` alternatives as well as the described high-resistance branches. The application selector retains the original primary result while allowing an alternate solution to be inspected one at a time. A blanket low-pass/high-pass label would not be sufficient: inspect the explicit component type and load-side/source-side placement.

Other existing functions convert impedance/reflection and admittance/impedance, calculate return loss and VSWR, and parse bounded ASCII one-port Touchstone S11 input (Hz/kHz/MHz/GHz, RI/MA/DB). Imported points populate the load/frequency/reference controls. Results and signed ordered steps can be exported as JSON.

The drawing follows each ordered step rather than interpolating in the reflection plane: series samples vary reactance, shunt samples vary admittance and transform back to impedance. Each transformation uses at most 64 interpolation segments.

## Worked analytic results

At **100 MHz with Z0 = 50 Ω**:

| Load | Series component | Shunt component | Ordered path from load | Final computed input |
|---|---|---|---|---|
| **20 − j40 Ω** | **24.677137 nH L** | **64.974733 nH L at the reference input** | series → shunt | 50 Ω within floating-point tolerance |
| **100 + j0 Ω, primary** | **79.577472 nH L** | **15.915494 pF C across the load** | shunt → series | **50 + j0 Ω** |
| **100 + j0 Ω, alternate** | **31.8310 pF C** | **159.1549 nH L across the load** | shunt → series | **50 + j0 Ω** |

For the high-resistance primary case, the independent node calculation is `Yshunted = 1/Zload + jBshunt`, then `Zin = 1/Yshunted + jXseries`; its intermediate impedance is approximately `50 − j50 Ω`. These are ideal nominal values, not tested component choices or physical antenna results.

## 0.4.0 nominal frequency response

`sampleNetworkFrequencyResponse` evaluates the selected series/shunt steps over an explicit bounded range. It scales ideal series inductor reactance as `2πfL` and capacitor reactance as `-1/(2πfC)`, with the corresponding shunt susceptances and admittance transforms. The selected complex load is fixed at every frequency; this is **not** measured S11, a frequency-dependent antenna model, or a bandwidth guarantee.

The grid accepts 3–201 regular points, within positive frequencies up to 300 GHz. An off-grid design point can add one extra point. A failed ordering regression caught the tendency to append that point; results are now strictly ascending in frequency and SVG path order. Return loss is plotted with an 80 dB ceiling. The JSON retains finite values and uses `null` for a computed zero-reflection return loss; the CSV identifies that case explicitly as infinite ideal response.

For the 100 Ω primary network, actual downloads yielded a 44,449-byte `lattice.prototype.4` JSON and a 5,254-byte CSV with 41 data rows plus a header. UI text identifies the selected load, matching components and fixed-load limitation beside the graph. Invalid sample counts and invalid S1P data preserve the accepted network/response. Additional tests cover low/high and alternate networks, a series-only case, exact existing matches, off-grid design inclusion and strictly increasing ordering.

## 0.5.0 calculated network S1P export

The new **Download calculated network S1P** control serializes the currently selected network response, rather than reusing the default branch or exporting original load S11. It follows the Reactance-sign alternate control and uses the actual input impedance and reflection coefficient of the selected ideal network at every sampled frequency. The fixed complex load remains fixed while ideal L/C reactances vary.

Files are bounded ASCII Touchstone one-port text with `# HZ S RI R 50` for the worked reference and explicit comments identifying **calculated selected-network input-plane S11**, **NOT MEASURED** data, **not VNA evidence**, the constant complex load, and `requiresMeasurementValidation: true`. Comments are printable ASCII without line breaks, with bounded labels. Invalid references, non-finite samples, empty responses and reflection magnitudes strictly above one are rejected rather than emitted. Actual browser checks reproduced a failed two-point recalculation after both alternate and exact-match acceptance: branch labels, selector values and retained response stayed consistent. The retained alternate S1P downloads matched byte-for-byte. A failed branch change restores the accepted branch, while a valid retry recreates the actual branches. Evidence is recorded in `docs/evidence/branch-error-retention-verification.json` and `docs/images/branch-selection-recovery.png`. UI failure handling never substitutes a phantom alternate or claims measured antenna performance. A new accepted calculation or branch change retires the previous download provenance; a new S1P export annotates the actual currently selected branch. Failure restoration also hides stale provenance while preserving the accepted numerical response and selector.

The regenerated native files are `docs/evidence/primary-calculated-response.s1p` (2,592 bytes), `alternate-calculated-response.s1p` (2,566 bytes) and `exact-match-calculated-response.s1p` (1,007 bytes), each with 41 points. A separate Node check parses the actual bytes through the existing `parseS1P`, compares every frequency/gamma to a freshly computed primary, alternate or exact network response, and checks reconstructed network-input impedance. Maximum gamma error was zero; maximum impedance error was approximately 1.4211e−14, 2.1316e−14 and 0 ohms respectively. Exact-match output contains finite zero RI reflection points rather than `Infinity` or `NaN` tokens.

For the 0.5 release line, the full command ran **34 tests**, covering branch response/serialization, a strict magnitude edge, finite exact matches, header/label bounds and UI wiring. Actual 0.5 UI checks exercised primary/alternate exports, exact-match export, invalid-load retention, and 390 px layout with controls measuring 333.625 px inside the viewport. `docs/evidence/s1p-export-verification.json` records the native parse and layout results; captures are `docs/images/s1p-export-desktop.png` and `s1p-export-mobile.png`. These remain analytical nominal network data—not measured antenna performance, an achieved match, or a hardware file captured by this application.

## 0.6.0 deterministic component perturbation

`component-perturbation.html` compares **25 deterministic scenarios** for a selected supported ideal L-network. Five series-value factors and five shunt-value factors span **0.90–1.10** of the existing nominal ideal component values. The original complex load remains fixed. Each cell is a calculated network-input-plane reflection magnitude at the design frequency, and selecting a cell displays its corresponding finite complex impedance and reflection coefficient. No random component-distribution or manufacturing-tolerance model is implied.

The page exposes the primary and supported reactance-sign alternate branches, retains the accepted grid and branch after invalid calculations, and does not invent components when the entered load is already matched. Scalar factors, factor axes and output data are bounded. Native CSV contains every matrix row. Native JSON preserves the complete grid, selected point, selected branch and `requiresMeasurementValidation: true`. A null return-loss entry is accepted for CSV only with exact zero reflection; a false null label on a nonzero-reflection row is rejected by a failing-first regression.

The full command now runs **44 tests**. The review found two defects during development: the false infinite-loss invariant and an inline shading value overriding the selected-cell contrast. Selected states now clear their inline heat fill so the dark selected theme applies and deselected states retain their computed shading. Measured Chromium selected-cell contrast is **9.147:1**, with **390/390 px** document fit, **44 px-high** targets and a locally scrollable matrix. The screenshot/native exports are in `docs/images/component-perturbation-mobile.png` and `docs/evidence/component-perturbations.csv`, `component-perturbations.json`, and `exact-match-component-perturbations.csv`. `component-perturbation-verification.json` records the guarded browser proof; `component-perturbation-equations.json` records six literal equation comparisons.

This remains ideal, lossless, nominal component-value what-if analysis for a fixed complex load. It is **not manufacturing tolerance, Monte Carlo simulation, lossy/parasitic simulation, an antenna frequency model, a production guarantee or measured RF/VNA evidence**. Return loss and reflection belong to the computed model input plane only. The matching-bench JSON uses the **0.6** analytical report schema `lattice.prototype.6` from that release line; the feature exports have their own explicit component-perturbation schemas.

## 0.7.0 bounded batch what-if rows

`batch-what-if.html` adds a batch table for many pasted loads. Each line is `R,X,f,Z0` with an optional exact branch field (`0` primary, `1` reactance-sign alternate); `#` lines are comments. A precedent line `R=<stored row>,<branch>,<precedent row>` applies the stored row's already-synthesized network steps, in their exact order, to the precedent row's accepted load state and reference impedance: series steps add reactance, shunt steps transform through admittance. Precedents never resynthesize and never invent a component.

Every row reports its reflection coefficient, |Γ|, VSWR, return loss, selected branch, topology, components and matched impedance. One invalid line rejects the whole batch with its line number and retains the previously accepted table, selection and exports; exact-match rows report finite zero reflection, and infinite ideal return loss is named only where computed reflection is exactly zero. Limits: at most **100 rows** and **20 KiB** of text, all parsed and calculated locally in the page with nothing stored or sent.

The full command now runs **59 tests** (44 prior + 15 batch), including independent recomputation of a precedent's applied impedance from row 1's own step data, the |Γ| = |Z−Z0|/|Z+Z0| complex-divide invariant against a 75 Ω precedent reference, single-branch and integer-reference validation, exact analytic constants for the 20 − j40 Ω load (|Γ| = 5/√65), the 100-row and 20 KiB bounds, and full page-controller retention behavior. Native CSV exports all rows cell-for-cell; native JSON is `lattice.batch-what-if.1` with `requiresMeasurementValidation: true` and `notMeasured: true`. The matching-bench analytical report schema is now `lattice.prototype.7`.

This is deterministic per-row calculation on entered values — **not manufacturing tolerance, an instrument sweep, component-distribution study, measured RF/VNA evidence, or a claim that any antenna was matched**.

## 0.8.0 series/parallel equivalence bench

The matching bench now shows the algebraic series/parallel equivalence of the accepted load beside the frequency response: a series `Rs + jXs` maps to a parallel `Rp || jXp` with `Q = |Xs|/Rs`, `Rp = Rs(1+Q²)` and `Xp = Xs(1+1/Q²)`, sign-preserving and null for a purely resistive load. The inverse `parallelToSeries` uses `Q = Rp/|Xp|`. A CSV export carries the equivalence at every accepted response point (bounded to 201 rows), the analysis JSON gains the rows, and a probe regenerates `docs/evidence/equivalence-verification.json` from the analytic 20 − j40 Ω → 100 Ω ∥ −j50 Ω (Q = 2) worked example with a 1e-12 round-trip check.

This is ideal lumped-element algebra at one frequency — **not a measurement, not a calibrated instrument reading, not a VNA capture and not a claim that any antenna was matched**.

## 0.9.0 bounded two-section L-network cascade

For extreme transformation ratios the matching bench offers an explicit **two-section L cascade**. The stated bound: the cascade appears only when the required single-section loaded Q reaches **3** — for resistive loads exactly a 10:1 transformation ratio (5 ohm or 500 ohm against a 50 ohm reference). `solveCascadeMatchingNetwork` then synthesizes two back-to-back L-sections through the geometric-mean intermediate resistance `Rv = sqrt(Rlow * Rhigh)`: section 1 matches the load to Rv, section 2 matches the nominal Rv to Z0, both at the design frequency. Both sections carry the same loaded Q, `sqrt(sqrt(Z0/R) - 1)`, which is the bounded point of the geometric-mean choice.

Design decisions, documented: the cascade is a **separate explicit selector**, not a new member of `solveMatchingNetworks` — the two single-section candidates keep their existing meaning and indexes, so batch precedent rows and the component-perturbation page are untouched, and the cascade is appended as a third selectable choice labeled `Two-section bounded cascade`. The trigger is the loaded Q of the required resistive transformation: `sqrt(Z0/R - 1)` in the below-reference direction, where the load reactance is absorbed into the series element and does not change that Q, and `sqrt(|Z|^2/(Z0*R) - 1)` in the above-reference direction, where a reactive load raises the shunt-node Q. A load at R = Z0 (series cancellation only) and an already-matched load are never offered the cascade; zero or negative resistance stays unsupported.

`sampleNetworkFrequencyResponse` was extended rather than bypassed: it now accepts at most four ordered steps with per-step component resolution (a cascade step names its own component; single-section steps keep the exact previous network-level fallback), so a cascade gets the same nominal frequency response, response CSV and calculated S1P export as any single section. The result exposes per-section components with explicit placements (the section 1 shunt sits at the intermediate node in the low-R direction and across the load in the high-R direction), per-section loaded Q, the full ordered `viewFromLoad` list of four steps, and an overall matched-impedance check that composes the actual steps end to end and reports the deviation against a stated tolerance. A **Download cascade components CSV** export carries the per-section component values and the ordered step list, one row per step. The analysis JSON schema is now `lattice.prototype.9`. The Smith trajectory draws all four steps through the same step-sampling code as before, now extracted to `spikes/005-cascade/cascade-page.mjs` so stub-document page tests exercise the real drawing path; a wiring pass found the Smith-chart geometry constants were defined only inside the page script and they now come from that module. `npm run probe:cascade` regenerates `docs/evidence/cascade-verification.json` for the 5 ohm, 500 ohm and 5 - j40 ohm worked cascades; composed end-to-end deviations are near 1e-14 ohm.

This remains ideal lossless nominal synthesis at one design frequency — **not a built network, not RF or antenna hardware behavior, not measured data, not VNA evidence and not a claim that any antenna was matched**. The bound is on the modeled transformation Q only: large load reactances still produce large series-element values, and no bandwidth, tolerance, parasitic or production claim is made or implied.

## Run and verify

```sh
npm ci
npm test
npm run probe
npm run probe:cascade
python3 -m http.server 8000
```

Open `http://localhost:8000/`, enter manual values, choose **Use worked synthetic example**, or select a local S1P file such as `samples/high-resistance-example.s1p`.

`npm test` runs **86 tests**. They cover finite complex transformations, physical component placement, independent low/high node equations (including reactive high-R conductance), high-branch values, `R = Z0` cancellation (including small nonzero reactance), exact-match behavior, legacy topology rejection, bounded S1P parsing/errors, ideal shunt conductance preservation, alternative high-R reactance-sign reconstruction, pre-match VSWR labelling/display precision, the equivalence bench, batch rows and precedents, and the bounded two-section cascade: its stated Q threshold and eligibility reasons, exact analytic section values, equal per-section Q, the composed matched-impedance check, four-step frequency-response sampling, CSV serialization, selector/label/summary wiring, and full-page stub-document retention on invalid recalculation.

`npm run probe` independently checks both worked targets, prints their actual values and ordered paths, and regenerates `samples/worked-example.s1p` and `samples/high-resistance-example.s1p`. Both files contain ASCII comments identifying the data as synthetic and not VNA captures.

Final local Chromium checks at `http://127.0.0.1:5182/` used native field input for both worked loads. They verified the displayed component values/placements, `series → shunt` versus `shunt → series` paths, 64 segments per transformation, and final SVG coordinates `(320, 240)` with zero displayed deviation (within the required 0.02 SVG-pixel tolerance). A separate native file-input check loaded the 108-byte analytic high-R S1P and reproduced the high-branch values. The resulting **1,541-byte JSON download** was read back and checked for schema, component values, ordered steps, final impedance, provenance, and `requiresMeasurementValidation: true`. The worked-example refresh captured no errors or unhandled rejections through its `error` and `unhandledrejection` listeners. These checks use synthetic inputs and do not access RF hardware.

## Evidence captures

- [20 − j40 Ω desktop view](docs/images/prototype-001.png) and its [390-pixel viewport](docs/images/prototype-mobile.png). The source-side shunt placement and both nominal inductors are visible.
- [100 Ω high-resistance desktop view](docs/images/high-resistance-matching.png) and its [390-pixel viewport](docs/images/high-resistance-mobile.png).
- [The original 1,541-byte browser JSON download](docs/evidence/high-resistance-analysis.json): primary 50 − j50 Ω intermediate and 50 + j0 Ω final input.
- [Alternative-branch desktop](docs/images/alternate-matching-desktop.png) and [390-pixel mobile view](docs/images/alternate-matching-mobile.png).
- [The actual alternate JSON download](docs/evidence/high-resistance-alternatives.json): chosen reactance-sign alternative, series C/shunt L, 50 + j50 Ω intermediate, and 50 + j0 Ω final input. It retains both available candidates and `requiresMeasurementValidation: true`. A live DOM check confirmed that the relocated `r2` grid label no longer overlaps `Z load`.
- [5 Ω two-section cascade desktop view](docs/images/cascade-desktop.png) and its [390-pixel viewport](docs/images/cascade-mobile.png): three selectable solutions, the selected cascade's four-step Smith trajectory, per-section components and the passed overall matched-impedance check.

- [Nominal-frequency-response desktop](frequency-response-desktop.png) and [390-pixel mobile view](frequency-response-mobile.png), with the selected load and components named beside the graph.
- [Actual 0.4.0 JSON export](frequency-response-analysis.json) and [41-row nominal-response CSV](nominal-frequency-response.csv) in the adjacent evidence directory. The response is ideal and uses a fixed complex load; it is not VNA evidence.

These are real Chromium captures of the local application, not instrument captures. The SVG labels are relatively small on a phone; no full accessibility certification or physical hardware validation is implied. The displayed VSWR is expressly for the load before matching, while the matched marker denotes the computed reference point.

## Bounds

This is not a general Touchstone or universal matching application. The source limit is 2 MiB and 20,000 points; this one-port profile uses three columns per point. S2P/multiport files, active reflection magnitudes above one, negative-resistance loads, and zero-resistance synthesis remain outside the supported profile. Some pure boundary values intentionally reject non-finite inverse impedances/admittances.

Values are ideal, lossless nominal component estimates at one frequency. Parasitics, component tolerances, losses, bias dependency, physical bandwidth, calibration, VNA uncertainty, and physical antenna networks are not modeled. The grid is normalized impedance, not an instrument display. The selectable alternatives are still ideal lossless solutions and do not add modeled parasitics, losses, bandwidth or component tolerance. The app does not control a VNA, transmitter, tuner, or antenna relay.

No backend, account, autosave, online service-worker installation, or hidden upload is present. Refresh resets unsaved manual state.

## Reference and provenance

- [Touchstone File Format Specification Rev 1.1, IBIS Open Forum](https://ibis.org/connector/touchstone_spec11.pdf) informed option-line units, S-parameter formats, degrees, and the positive/default reference resistance.
- Ideal transformations and nominal values are independently exercised in the source tests and probe; they are not evidence of measured antenna performance.
- Development and review were tool-assisted. Source, unit checks, browser checks, and synthetic-data provenance remain visible rather than being represented as manual hardware validation.
