import test from 'node:test';
import assert from 'node:assert/strict';
import {
  CASCADE_Q_THRESHOLD, cascadeEligibility, singleSectionLoadedQ,
  solveCascadeMatchingNetwork, serializeCascadeCsv
} from './cascade.mjs';
import {sampleNetworkFrequencyResponse, solveMatchingNetworks, gammaFromImpedance} from '../001-core/rf.mjs';

const A = 1e-9;
const near = (value, expected, tolerance = A) =>
  assert.ok(Math.abs(value - expected) < tolerance, `expected ${value} ~ ${expected} (tol ${tolerance})`);
const applySteps = (start, steps) => {
  let z = {...start};
  for (const step of steps) {
    if (step.kind === 'series') z = {re: z.re, im: z.im + step.reactanceChange};
    else if (step.kind === 'shunt') {
      const y = {re: 1 / 1, im: 0};
      const inverted = divideOne(z);
      y.re = inverted.re; y.im = inverted.im;
      y.im += step.susceptanceChange;
      z = divideOne(y);
    } else throw new TypeError(`unexpected step kind ${step.kind}`);
  }
  return z;
};
function divideOne(z) {
  const d = z.re * z.re + z.im * z.im;
  return {re: z.re / d, im: -z.im / d};
}

test('the cascade threshold is a stated constant and the single-section Q formulas are exact', () => {
  assert.equal(CASCADE_Q_THRESHOLD, 3);
  // Resistive below-reference: Q = sqrt(Z0/R - 1); ratio 10:1 lands exactly on 3.
  near(singleSectionLoadedQ({re: 5, im: 0}, 50), 3, 1e-12);
  near(singleSectionLoadedQ({re: 20, im: 0}, 50), Math.sqrt(1.5), 1e-12);
  // Resistive above-reference uses the same symmetric ratio form.
  near(singleSectionLoadedQ({re: 500, im: 0}, 50), 3, 1e-12);
  near(singleSectionLoadedQ({re: 300, im: 0}, 50), Math.sqrt(5), 1e-12);
  // Reactive above-reference loads raise the shunt-node Q: sqrt(|Z|^2/(Z0 R) - 1).
  // |100 + j200|^2/(50*100) = 10, so Q = 3 exactly.
  near(singleSectionLoadedQ({re: 100, im: 200}, 50), 3, 1e-12);
});

test('eligibility is bounded, explained and never offered where a single section already suffices', () => {
  for (const [load, expected] of [
    [{re: 5, im: 0}, true], [{re: 500, im: 0}, true], [{re: 600, im: 0}, true],
    [{re: 20, im: 0}, false], [{re: 100, im: 0}, false], [{re: 300, im: 0}, false],
    [{re: 5, im: -40}, true], [{re: 50, im: 0}, false], [{re: 50, im: -25}, false],
    [{re: 50, im: 500}, false], [{re: 0, im: 10}, false]
  ]) {
    const eligibility = cascadeEligibility(load, 100_000_000, 50);
    assert.equal(eligibility.eligible, expected, `${load.re}${load.im ? '+j' + load.im : ''} eligibility`);
    assert.equal(typeof eligibility.reason, 'string');
    assert.ok(eligibility.reason.length > 0);
    assert.equal(eligibility.cascadeQThreshold, CASCADE_Q_THRESHOLD);
  }
  const eligibility = cascadeEligibility({re: 5, im: 0}, 100_000_000, 50);
  near(eligibility.singleSectionLoadedQ, 3, 1e-12);
  near(eligibility.intermediateResistanceOhms, Math.sqrt(250), 1e-12);
  assert.match(eligibility.reason, /reaches the stated cascade threshold/);
  const refused = cascadeEligibility({re: 20, im: 0}, 100_000_000, 50);
  assert.match(refused.reason, /below the stated cascade threshold/);
  assert.equal(refused.intermediateResistanceOhms, null);
  // Invalid inputs throw rather than silently returning ineligible.
  assert.throws(() => cascadeEligibility({re: NaN, im: 0}, 100_000_000, 50), /finite/);
  assert.throws(() => cascadeEligibility({re: -5, im: 0}, 100_000_000, 50), /nonnegative/);
  assert.throws(() => cascadeEligibility({re: 5, im: 0}, 100_000_000, 0), /positive/);
  assert.throws(() => cascadeEligibility({re: 5, im: 0}, 0, 50), /Frequency/);
});

test('a 5 ohm load against 50 ohms synthesizes two equal-Q sections through the geometric-mean resistance', () => {
  const frequencyHz = 100_000_000, omega = 2 * Math.PI * frequencyHz;
  const result = solveCascadeMatchingNetwork({re: 5, im: 0}, frequencyHz, 50);
  const rv = Math.sqrt(5 * 50);
  near(result.intermediateResistanceOhms, rv, 1e-12);
  assert.equal(result.cascade, true);
  assert.equal(result.alreadyMatched, false);
  assert.equal(result.referenceOhms, 50);
  assert.equal(result.sections.length, 2);
  assert.deepEqual(result.viewFromLoad.map(step => step.kind), ['series', 'shunt', 'series', 'shunt']);
  // Both sections carry exactly the same bounded loaded Q.
  near(result.sections[0].loadedQ, Math.sqrt(rv / 5 - 1), 1e-12);
  near(result.sections[1].loadedQ, Math.sqrt(50 / rv - 1), 1e-12);
  near(result.sections[0].loadedQ, result.sections[1].loadedQ, 1e-12);
  // Section 1: series capacitor absorbing the transformation, then a shunt inductor
  // at the intermediate node. Analytic reactance -sqrt(R(Rv-R)); shunt removes X'/(R Rv).
  const xPrime = Math.sqrt(5 * (rv - 5));
  const series1 = result.sections[0].series, shunt1 = result.sections[0].shunt;
  assert.equal(series1.type, 'capacitor');
  near(series1.reactanceOhms, -xPrime, 1e-12);
  near(series1.value, -1 / (omega * -xPrime), 1e-15);
  assert.equal(shunt1.type, 'inductor');
  near(shunt1.susceptanceChange, -xPrime / (5 * rv), 1e-12);
  near(shunt1.value, -1 / (omega * shunt1.susceptanceChange), 1e-15);
  assert.match(shunt1.placement, /intermediate node/);
  // Section 2: the same resistive transformation continued from Rv to Z0.
  const xPrime2 = Math.sqrt(rv * (50 - rv));
  assert.equal(result.sections[1].series.type, 'capacitor');
  near(result.sections[1].series.reactanceOhms, -xPrime2, 1e-12);
  assert.equal(result.sections[1].shunt.type, 'inductor');
  assert.match(result.sections[1].shunt.placement, /reference input/);
  // Each section independently lands on its own target.
  const afterSection1 = applySteps({re: 5, im: 0}, result.viewFromLoad.slice(0, 2));
  near(afterSection1.re, rv, 1e-12);
  near(afterSection1.im, 0, 1e-12);
  // The composed end-to-end check matches Z0 and is reported explicitly.
  near(result.finalImpedance.re, 50, 1e-12);
  near(result.finalImpedance.im, 0, 1e-12);
  assert.equal(result.matchedImpedanceCheck.withinTolerance, true);
  assert.ok(result.matchedImpedanceCheck.deviationOhms < 1e-9);
  assert.ok(result.matchedImpedanceCheck.toleranceOhms > 0);
  near(Math.hypot(result.matchedGamma.re, result.matchedGamma.im), 0, 1e-12);
  assert.equal(result.requiresMeasurementValidation, true);
  assert.match(result.limitations, /not a built network/i);
});

test('a 500 ohm load against 50 ohms cascades shunt-first sections and still lands on Z0', () => {
  const frequencyHz = 100_000_000;
  const result = solveCascadeMatchingNetwork({re: 500, im: 0}, frequencyHz, 50);
  const rv = Math.sqrt(500 * 50);
  near(result.intermediateResistanceOhms, rv, 1e-12);
  assert.deepEqual(result.viewFromLoad.map(step => step.kind), ['shunt', 'series', 'shunt', 'series']);
  assert.match(result.viewFromLoad[0].placement ?? '', /load/);
  near(result.sections[0].loadedQ, Math.sqrt(rv / 50 - 1), 1e-12);
  near(result.sections[0].loadedQ, result.sections[1].loadedQ, 1e-12);
  assert.equal(result.sections[0].shunt.type, 'capacitor');
  assert.equal(result.sections[0].series.type, 'inductor');
  assert.equal(result.sections[1].shunt.type, 'capacitor');
  assert.equal(result.sections[1].series.type, 'inductor');
  const afterSection1 = applySteps({re: 500, im: 0}, result.viewFromLoad.slice(0, 2));
  near(afterSection1.re, rv, 1e-12);
  near(afterSection1.im, 0, 1e-12);
  near(result.finalImpedance.re, 50, 1e-12);
  near(result.finalImpedance.im, 0, 1e-12);
  assert.equal(result.matchedImpedanceCheck.withinTolerance, true);
});

test('an extreme reactive load keeps the bounded Q trigger and composes to Z0', () => {
  const frequencyHz = 100_000_000;
  const result = solveCascadeMatchingNetwork({re: 5, im: -40}, frequencyHz, 50);
  assert.equal(result.cascade, true);
  assert.equal(result.viewFromLoad.length, 4);
  near(result.sections[0].loadedQ, Math.sqrt(Math.sqrt(250) / 5 - 1), 1e-12);
  const composed = applySteps({re: 5, im: -40}, result.viewFromLoad);
  near(composed.re, 50, 1e-12);
  near(composed.im, 0, 1e-12);
  assert.equal(result.matchedImpedanceCheck.withinTolerance, true);
  // Every step carries its own component so the response sampler needs no guessing.
  for (const step of result.viewFromLoad) {
    assert.ok(step.component, 'each cascade step carries its component');
    assert.ok(step.component.value > 0);
    assert.ok(['inductor', 'capacitor'].includes(step.component.type));
  }
});

test('the cascade is refused outside its stated bound and for unsupported loads', () => {
  assert.throws(() => solveCascadeMatchingNetwork({re: 20, im: 0}, 100_000_000, 50), /below the stated cascade threshold/);
  assert.throws(() => solveCascadeMatchingNetwork({re: 50, im: 0}, 100_000_000, 50), /already matched|matched/);
  assert.throws(() => solveCascadeMatchingNetwork({re: 50, im: -25}, 100_000_000, 50), /series-reactance cancellation/);
  assert.throws(() => solveCascadeMatchingNetwork({re: 0, im: 10}, 100_000_000, 50), /zero|nonnegative/i);
  assert.throws(() => solveCascadeMatchingNetwork({re: 5, im: 0}, 100_000_000, -50), /positive/);
});

test('the cascade stays a separate explicit selector and never disturbs the single-section selector', () => {
  const load = {re: 5, im: 0};
  const before = solveMatchingNetworks(load, 100_000_000, 50);
  assert.equal(before.length, 2);
  assert.equal(before.some(candidate => candidate.cascade), false);
  solveCascadeMatchingNetwork(load, 100_000_000, 50);
  const after = solveMatchingNetworks(load, 100_000_000, 50);
  assert.equal(after.length, 2);
  assert.deepEqual(after, before);
});

test('the nominal frequency response accepts the four-step cascade and samples it exactly', () => {
  const frequencyHz = 100_000_000;
  const load = {re: 5, im: 0};
  const cascade = solveCascadeMatchingNetwork(load, frequencyHz, 50);
  const response = sampleNetworkFrequencyResponse(load, cascade, {
    startFrequencyHz: 80e6, endFrequencyHz: 120e6, sampleCount: 9,
    referenceOhms: 50, designFrequencyHz: frequencyHz
  });
  assert.equal(response.topology, cascade.topology);
  assert.equal(response.points.length, 9);
  for (const point of response.points) {
    assert.equal(point.viewFromLoad.length, 4);
    assert.ok(Number.isFinite(point.reflectionMagnitude));
    assert.ok(point.reflectionMagnitude <= 1);
  }
  const design = response.points.find(point => point.frequencyHz === frequencyHz);
  assert.ok(design.reflectionMagnitude < 1e-9, 'design frequency stays matched');
  // Off-design points move away from the match exactly as ideal reactance scaling demands.
  const off = response.points[0];
  assert.ok(off.reflectionMagnitude > 1e-6);
  // A fabricated five-step view is rejected by the updated bounded validation.
  const fabricated = {...cascade, viewFromLoad: [...cascade.viewFromLoad, cascade.viewFromLoad[0]]};
  assert.throws(() => sampleNetworkFrequencyResponse(load, fabricated, {
    startFrequencyHz: 80e6, endFrequencyHz: 120e6, sampleCount: 3, referenceOhms: 50
  }), /view from the load/);
  // The single-section networks keep their exact previous behavior.
  const single = solveMatchingNetworks(load, frequencyHz, 50)[0];
  const singleResponse = sampleNetworkFrequencyResponse(load, single, {
    startFrequencyHz: 80e6, endFrequencyHz: 120e6, sampleCount: 3, referenceOhms: 50
  });
  assert.equal(singleResponse.points[0].viewFromLoad.length, 2);
});

test('the cascade CSV export carries per-section components and the ordered step list', () => {
  const cascade = solveCascadeMatchingNetwork({re: 5, im: 0}, 100_000_000, 50);
  const csv = serializeCascadeCsv(cascade);
  const lines = csv.trimEnd().split('\n');
  assert.equal(lines.length, 5);
  assert.equal(lines[0], 'section,step_order_from_load,kind,placement,type,value,value_unit,reactance_change_ohm,susceptance_change_s,start_resistance_ohm,start_reactance_ohm,end_resistance_ohm,end_reactance_ohm,section_reference_ohm,section_loaded_q');
  const row1 = lines[1].split(','), row4 = lines[4].split(',');
  assert.equal(row1[0], '1'); assert.equal(row1[1], '1'); assert.equal(row1[2], 'series');
  assert.equal(Number(row1[13]), Math.sqrt(250));
  assert.equal(row4[0], '2'); assert.equal(row4[2], 'shunt');
  assert.equal(Number(row4[13]), 50);
  assert.ok(Number(row1[5]) > 0);
  assert.ok(Number(row4[5]) > 0);
  assert.throws(() => serializeCascadeCsv(solveMatchingNetworks({re: 5, im: 0}, 100_000_000, 50)[0]), /two-section cascade/);
  assert.throws(() => serializeCascadeCsv(null), /two-section cascade/);
  const fabricated = {...cascade, sections: [...cascade.sections, cascade.sections[0]]};
  assert.throws(() => serializeCascadeCsv(fabricated), /two-section cascade/);
});
