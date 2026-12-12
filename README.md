# Lattice

A local static-browser tool for complex impedance, reflection, one-port Touchstone data, a computed Smith chart, and one explicitly bounded ideal matching-network topology.

## Current status

Research prototype 0.1.0. Calculations and rendered trajectories have been checked with a documented worked load and deterministic S1P fixtures. The example is analytic data, not a VNA capture. This is not a completed ten-hour-claim, calibrated antenna-matching service, or approved reward claim.

## What works

- Converts between finite complex impedance and reflection coefficient for a chosen positive reference impedance.
- Calculates reflection-based return loss and VSWR, with explicit short/open boundaries.
- Reads bounded ASCII one-port S11 files: Hz/kHz/MHz/GHz units, RI/MA/DB formats, and positive reference resistance.
- Maps an imported S11 point to impedance, resistance, reactance, frequency, and reference fields.
- Synthesizes an ideal lossless network consisting of series L or C followed by shunt L for positive finite load resistance below Z0.
- Draws a normalized impedance/reflection grid and two calculated network-step trajectories. Series samples vary reactance; shunt samples vary admittance and are converted back to impedance before plotting.
- Marks the intermediate point and the computed reference point, and exports the actual result as JSON.
- Keeps the last valid calculation visible after rejected input instead of silently replacing it with invalid data.

For the analytic load **20 − j40 Ω at 100 MHz with Z0 = 50 Ω**, the selected ideal branch produces approximately **24.677 nH series inductance** and **64.975 nH shunt inductance**. The final computed impedance agrees with 50 Ω within ordinary floating-point tolerance. No physical antenna or VNA was measured.

## Run and verify

```sh
npm ci
npm test
npm run probe
python3 -m http.server 8000
```

Open `http://localhost:8000/` and choose **Use worked synthetic example**, enter manual values, or select a local S1P file.

`npm test` currently runs eight core tests. They cover finite complex transformations, component values, an unsupported topology, passive/parameter errors, and preservation of conductance through ideal shunt matching. `npm run probe` regenerates the synthetic S1P and prints the actual synthesis result.

Real Chromium checks also covered transformed plot endpoints, an actual JSON download, invalid S1P recovery, and desktop/mobile layouts. The final shunt trajectory ends at the SVG reflection-plane centre `(320, 240)` after normal coordinate rounding. Captures are in `docs/images/`; those browser checks are separate from the eight core tests.

## Bounds

This is one bounded profile, not a general Touchstone or universal antenna-matching application. The source limit is 2 MiB and 20,000 points; one-port data uses three columns per point. S2P/multiport files, active reflection magnitudes above one, negative-resistance loads, zero-resistance synthesis, and load resistance at or above Z0 are outside the supported solver profile. Some pure boundary values intentionally reject non-finite inverse impedances/admittances.

Values are ideal, lossless nominal component estimates at one frequency. Parasitics, component tolerances, losses, bias dependency, bandwidth, calibration, VNA uncertainty, and physical antenna networks are not modeled. The tiled reference grid uses normalized impedance; it is not a claimed measurement display from a particular instrument. The app does not control a VNA, transmitter, tuner, or antenna relay.

No backend, account, autosave, online service-worker installation, or hidden upload is present. Refresh resets unsaved manual state.

## Reference and provenance

- [Touchstone File Format Specification Rev 1.1, IBIS Open Forum](https://ibis.org/connector/touchstone_spec11.pdf) informed option-line units, S-parameter formats, degrees, and the positive/default reference resistance.
- The ideal branch and nominal component values are independently exercised in the source tests; they are not adopted as evidence of measured antenna performance.
- Development and review were tool-assisted. Code, unit checks, browser evidence, and source provenance remain visible rather than being represented as a purported manual hardware exercise.
