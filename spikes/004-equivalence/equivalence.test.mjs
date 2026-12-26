import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {
  seriesParallelEquivalence, parallelToSeries,
  equivalenceRowsForResponse, serializeEquivalenceCsv, MAX_ROWS
} from './equivalence.mjs';
import {sampleNetworkFrequencyResponse, solveMatchingNetworks} from '../001-core/rf.mjs';

const A = 1e-12;

test('the matching bench wires the equivalence panel, import and export button', () => {
  const html = readFileSync(new URL('../../index.html', import.meta.url), 'utf8');
  for (const id of ['equivalence-panel', 'equivalence-summary', 'export-equivalence-csv']) {
    assert.match(html, new RegExp(`id="${id}"`), id);
  }
  assert.match(html, /spikes\/004-equivalence\/equivalence\.mjs/);
  assert.match(html, /lattice-equivalence\.csv/);
  assert.match(html, /not a measurement, not a calibrated instrument reading/);
});

test('the classic 20 - j40 ohm load maps to 100 || -j50 at Q = 2', () => {
  const row = seriesParallelEquivalence({re: 20, im: -40});
  assert.equal(row.model, 'series-parallel-equivalence');
  assert.equal(row.schema, 'lattice.equivalence.1');
  assert.equal(row.qualityFactor, 2);
  assert.ok(Math.abs(row.parallelOhms.re - 100) < A);
  assert.ok(Math.abs(row.parallelOhms.im - (-50)) < A);
  assert.equal(row.reactanceSignPreserved, true);
  assert.equal(row.requiresMeasurementValidation, true);
});

test('a purely resistive load reports Q zero with an explicit null parallel reactance', () => {
  const row = seriesParallelEquivalence({re: 50, im: 0});
  assert.equal(row.qualityFactor, 0);
  assert.ok(Math.abs(row.parallelOhms.re - 50) < A);
  assert.equal(row.parallelOhms.im, null);
  assert.equal(row.reactanceSignPreserved, true);
});

test('the reactance sign is preserved in both directions', () => {
  const positive = seriesParallelEquivalence({re: 30, im: 90});
  assert.ok(positive.parallelOhms.im > 0);
  const negative = seriesParallelEquivalence({re: 30, im: -90});
  assert.ok(negative.parallelOhms.im < 0);
  const back = parallelToSeries({re: positive.parallelOhms.re, im: positive.parallelOhms.im});
  assert.ok(Math.abs(back.seriesOhms.re - 30) < A);
  assert.ok(Math.abs(back.seriesOhms.im - 90) < A);
});

test('the inverse transformation round-trips both directions', () => {
  for (const [rs, xs] of [[10, 10], [20, -40], [75, 5], [4, -100]]) {
    const forward = seriesParallelEquivalence({re: rs, im: xs});
    const back = parallelToSeries(forward.parallelOhms);
    assert.ok(Math.abs(back.seriesOhms.re - rs) < 1e-9, `${rs} round-trip`);
    assert.ok(Math.abs(back.seriesOhms.im - xs) < 1e-9, `${xs} round-trip`);
    const again = seriesParallelEquivalence(back.seriesOhms);
    assert.ok(Math.abs(again.parallelOhms.re - forward.parallelOhms.re) < 1e-9);
    assert.ok(Math.abs(again.parallelOhms.im - forward.parallelOhms.im) < 1e-9);
  }
});

test('invalid inputs are rejected with explicit bounded messages', () => {
  assert.throws(() => seriesParallelEquivalence(null), /finite impedance object/);
  assert.throws(() => seriesParallelEquivalence({re: 0, im: 10}), /Series resistance must be positive/);
  assert.throws(() => seriesParallelEquivalence({re: -5, im: 10}), /Series resistance must be positive/);
  assert.throws(() => seriesParallelEquivalence({re: NaN, im: 10}), /Series resistance must be a finite number/);
  assert.throws(() => seriesParallelEquivalence({re: 20, im: Infinity}), /Series reactance must be a finite number/);
  assert.throws(() => parallelToSeries({re: 0, im: 10}), /Parallel resistance must be positive/);
  assert.throws(() => parallelToSeries({re: 50, im: 0}), /no separate transformation is defined/);
});

test('response rows follow the accepted frequency response point for point', () => {
  const load = {re: 20, im: -40};
  const networks = solveMatchingNetworks(load, 100e6, 50);
  const response = sampleNetworkFrequencyResponse(load, networks[0], {
    startFrequencyHz: 80e6, endFrequencyHz: 120e6, sampleCount: 9,
    referenceOhms: 50, designFrequencyHz: 100e6
  });
  const rows = equivalenceRowsForResponse(response);
  assert.equal(rows.length, response.points.length);
  for (const [index, row] of rows.entries()) {
    assert.equal(row.frequencyHz, response.points[index].frequencyHz);
    const direct = seriesParallelEquivalence(response.points[index].inputImpedanceOhms);
    assert.ok(Math.abs(row.seriesOhms.re - direct.seriesOhms.re) < A);
    assert.ok(Math.abs(row.qualityFactor - direct.qualityFactor) < A);
    assert.ok(Math.abs(row.parallelOhms.re - direct.parallelOhms.re) < A);
  }
  assert.throws(() => equivalenceRowsForResponse(null), /bounded accepted nominal frequency response/);
  assert.throws(() => equivalenceRowsForResponse({model: 'other', points: [{}]}), /bounded accepted nominal frequency response/);
  const oversize = {model: 'nominal-ideal-network-frequency-response', points: Array.from({length: MAX_ROWS + 1}, () => ({frequencyHz: 1e6, inputImpedanceOhms: {re: 50, im: 0}}))};
  assert.throws(() => equivalenceRowsForResponse(oversize), /at most 201 response points/);
});

test('the CSV export parses cell for cell with an explicit none cell for null reactance', () => {
  const load = {re: 20, im: -40};
  const networks = solveMatchingNetworks(load, 100e6, 50);
  const response = sampleNetworkFrequencyResponse(load, networks[0], {
    startFrequencyHz: 90e6, endFrequencyHz: 110e6, sampleCount: 5,
    referenceOhms: 50, designFrequencyHz: 100e6
  });
  const csv = serializeEquivalenceCsv(equivalenceRowsForResponse(response));
  const lines = csv.trimEnd().split('\n');
  assert.equal(lines.length, 6);
  assert.equal(lines[0], 'frequency_hz,series_resistance_ohm,series_reactance_ohm,parallel_resistance_ohm,parallel_reactance_ohm_or_none,quality_factor');
  const cells = lines[1].split(',');
  assert.equal(cells.length, 6);
  for (const cell of cells.slice(0, 3)) assert.ok(Number.isFinite(Number(cell)));
  assert.throws(() => serializeEquivalenceCsv(null), /bounded generated equivalence row list/);
  assert.throws(() => serializeEquivalenceCsv([]), /bounded generated equivalence row list/);
});
