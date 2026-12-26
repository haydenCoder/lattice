import test from 'node:test';
import assert from 'node:assert/strict';
import {
  parseBatchText, analyseBatchText, serializeBatchCsv, serializeBatchJson,
  MAX_ROWS, MAX_BYTES, SUPPORTED_BRANCH_NAMES
} from './batch.mjs';

const A = 1e-8;

test('exports a bounded API and supported branch names', () => {
  assert.equal(MAX_ROWS, 100);
  assert.equal(MAX_BYTES, 20 * 1024);
  assert.deepEqual(SUPPORTED_BRANCH_NAMES, ['primary', 'reactance-sign alternate']);
});

test('parses 4-field data rows and evaluates exact analytic scalars', () => {
  const analysis = analyseBatchText('20,-40,100,50');
  assert.equal(analysis.rows.length, 1);
  const row = analysis.rows[0];
  assert.equal(row.kind, 'data');
  assert.equal(row.lineNo, 1);
  assert.ok(Math.abs(row.resistanceOhms - 20) < A);
  assert.ok(Math.abs(row.reactanceOhms - (-40)) < A);
  assert.ok(Math.abs(row.frequencyHz - 100e6) < A);
  assert.ok(Math.abs(row.referenceOhms - 50) < A);
  // The 20 - j40 ohm load has |G| = 5/sqrt(65), an analytic value, not measured.
  assert.ok(Math.abs(row.reflectionMagnitude - 5 / Math.sqrt(65)) < A);
  assert.ok(Math.abs(row.reflectionCoefficient.re - (-0.07692307692307693)) < A);
  assert.ok(Math.abs(row.reflectionCoefficient.im - (-0.6153846153846153)) < A);
  assert.ok(Math.abs(row.returnLossDb - (-20 * Math.log10(5 / Math.sqrt(65)))) < A);
  assert.ok(Math.abs(row.vswrValue - ((1 + 5 / Math.sqrt(65)) / (1 - 5 / Math.sqrt(65)))) < A);
  // The synthesized primary network must actually match the entered load.
  assert.ok(Math.abs(row.matchedImpedanceOhms.re - 50) < A);
  assert.ok(Math.abs(row.matchedImpedanceOhms.im) < A);
  assert.equal(row.branchIndex, 0);
  assert.equal(row.branch, 'primary');
});

test('accepts an optional exact branch field of 0 or 1 and synthesizes the selected branch', () => {
  const analysis = analyseBatchText('20,-40,100,50,1');
  assert.equal(analysis.rows[0].branchIndex, 1);
  assert.equal(analysis.rows[0].branch, 'reactance-sign alternate');
  assert.ok(Math.abs(analysis.rows[0].matchedImpedanceOhms.re - 50) < A);
  assert.ok(Math.abs(analysis.rows[0].matchedImpedanceOhms.im) < A);
  assert.throws(() => analyseBatchText('20,-40,100,50,2'), /branch field must be exactly 0/);
  assert.throws(() => analyseBatchText('20,-40,100,50,x'), /branch field must be exactly 0/);
});

test('rejects malformed rows with the exact line number', () => {
  assert.throws(() => analyseBatchText('20,-40,100\n'), /Line 1: a data row must be R,X,f,Z0/);
  assert.throws(() => analyseBatchText('# only a comment\n\n'), /Batch input contains no data or precedent rows/);
  assert.throws(() => analyseBatchText('20,-40,100,50\nabc,def,ghi,jkl'), /Line 2: load resistance must be a finite number/);
  assert.throws(() => analyseBatchText('0,-40,100,50'), /Line 1: A zero-resistance load requires/);
  assert.throws(() => analyseBatchText('20,-40,-1,50'), /Line 1: frequency must be positive/);
  assert.throws(() => analyseBatchText('20,-40,100,-5'), /Line 1: reference impedance must be positive/);
  assert.throws(() => analyseBatchText('20,-40,100,50,0.5'), /branch field must be exactly 0/);
  assert.throws(() => analyseBatchText('20,-40,100,50,0,9'), /a data row must be R,X,f,Z0/);
});

test('respects the bounded row and byte limits', () => {
  const ninetyNine = Array.from({length: 99}, (_, i) => `${30 + i},0,${100 + i},50`).join('\n');
  const full = analyseBatchText(ninetyNine + '\n20,-40,100,50');
  assert.equal(full.rows.length, 100);
  assert.equal(full.dataRowCount, 100);
  assert.equal(full.precedentCount, 0);
  assert.throws(() => analyseBatchText(ninetyNine + '\n20,-40,100,50\n21,0,100,50'), /exceed the bounded limit of 100 rows/);
  const long = `${'3'.repeat(20500)},0,100,50`;
  assert.throws(() => analyseBatchText(long), /exceeds the bounded/);
  const longOk = `0.${'3'.repeat(14998)},0,100,50`;
  assert.equal(analyseBatchText(longOk).rows.length, 1);
});

test('a precedent row applies the stored branch network to the precedent load state', () => {
  // Row 1 is the classic 20 - j40 ohm load; row 2 is 100 + j0 ohm at 200 MHz.
  const text = '20,-40,100,50\n100,0,200,50\nR=1,0,2';
  const analysis = analyseBatchText(text);
  assert.equal(analysis.rows.length, 3);
  assert.equal(analysis.dataRowCount, 2);
  assert.equal(analysis.precedentCount, 1);
  const precedent = analysis.rows[2];
  assert.equal(precedent.kind, 'precedent');
  assert.equal(precedent.lineNo, 3);
  assert.equal(precedent.sourceRowNumber, 1);
  assert.equal(precedent.sourceBranchIndex, 0);
  assert.equal(precedent.precedentRowNumber, 2);
  // The precedent state is row 2's own load: 100 + j0 ohms at 200 MHz, Z0 50.
  assert.ok(Math.abs(precedent.resistanceOhms - 100) < A);
  assert.ok(Math.abs(precedent.reactanceOhms) < A);
  assert.ok(Math.abs(precedent.frequencyHz - 200e6) < A);
  // Row 1's exact steps applied to 100 + j0, recomputed here independently,
  // including the series reactance's own imaginary contribution:
  const seriesX = analysis.rows[0].series.reactanceOhms;
  const shuntB = analysis.rows[0].shunt.susceptanceChange;
  const z1 = {re: 100, im: seriesX};
  const d = z1.re * z1.re + z1.im * z1.im;
  const yRe = z1.re / d, yIm = -z1.im / d + shuntB;
  const m2 = yRe * yRe + yIm * yIm;
  const expectedRe = yRe / m2, expectedIm = -yIm / m2;
  assert.ok(Math.abs(precedent.matchedImpedanceOhms.re - expectedRe) < 1e-9, `got ${precedent.matchedImpedanceOhms.re}, expected ${expectedRe}`);
  assert.ok(Math.abs(precedent.matchedImpedanceOhms.im - expectedIm) < 1e-9, `got ${precedent.matchedImpedanceOhms.im}, expected ${expectedIm}`);
  // The applied network must move the plain-load reflection (100 ohms is 1/3).
  assert.ok(Math.abs(precedent.reflectionMagnitude - 1 / 3) > A, 'the applied network must change the plain-load reflection');
  assert.ok(precedent.appliedImpedanceOhms, 'a precedent row exposes its applied result impedance');
  assert.ok(precedent.topology.includes('series-reactance plus reference-input shunt'));
  assert.equal(precedent.branch, 'primary');
});

test('a precedent row evaluates with the precedent row reference impedance', () => {
  const text = '20,-40,100,50\n50,-50,100,75\nR=1,0,2';
  const analysis = analyseBatchText(text);
  const precedent = analysis.rows[2];
  assert.ok(Math.abs(precedent.referenceOhms - 75) < A);
  // Gamma must be computed against the precedent row's own 75 ohm reference.
  const applied = precedent.matchedImpedanceOhms;
  const diff = Math.hypot(applied.re - 75, applied.im);
  const sum = Math.hypot(applied.re + 75, applied.im);
  const expectedMagnitude = diff / sum;
  assert.ok(Math.abs(precedent.reflectionMagnitude - expectedMagnitude) < 1e-9, `got ${precedent.reflectionMagnitude}, expected ${expectedMagnitude}`);
  const g = precedent.reflectionCoefficient;
  // Full complex equality: gamma must equal the exact complex divide.
  const num = {re: applied.re - 75, im: applied.im};
  const den = {re: applied.re + 75, im: applied.im};
  const d2 = den.re * den.re + den.im * den.im;
  const gExp = {re: (num.re * den.re + num.im * den.im) / d2, im: (num.im * den.re - num.re * den.im) / d2};
  assert.ok(Math.abs(g.re - gExp.re) < 1e-9, `got re ${g.re}, expected ${gExp.re}`);
  assert.ok(Math.abs(g.im - gExp.im) < 1e-9, `got im ${g.im}, expected ${gExp.im}`);
});

test('precedent rows validate stored row and branch references', () => {
  assert.throws(() => analyseBatchText('R=1,0,1'), /stored row 1 must be parsed before this line/);
  assert.throws(() => analyseBatchText('20,-40,100,50\nR=2,0,1'), /stored row 2 must be parsed before this line/);
  assert.throws(() => analyseBatchText('20,-40,100,50\nR=1,0,2'), /precedent row 2 must be parsed before this line/);
  assert.throws(() => analyseBatchText('20,-40,100,50\nR=1,5,1'), /branch must be 0 \(primary\) or 1 \(reactance-sign alternate\)/);
  assert.throws(() => analyseBatchText('20,-40,100,50\nR=0,0,1'), /stored row must be an integer from 1 to 100/);
  assert.throws(() => analyseBatchText('20,-40,100,50\nR=1,0,1,9'), /exactly two commas/);
  // An R = Z0 load has exactly one branch; requesting its alternate must fail.
  assert.throws(() => analyseBatchText('50,10,100,50\nR=1,1,1'), /stored row 1 supports only 1 branch/);
  // An already-matched stored row has no network steps to apply; with itself
  // as precedent it is a legitimate identity evaluation.
  const identity = analyseBatchText('50,0,100,50\nR=1,0,1');
  assert.equal(identity.rows[1].kind, 'precedent');
  assert.ok(Math.abs(identity.rows[1].reflectionMagnitude) < A);
  assert.throws(() => analyseBatchText('20,-40,100,50\nR=1.5,0,1'), /stored row must be an integer/);
});

test('an exact-match data row reports finite zero reflection and honest labels', () => {
  const analysis = analyseBatchText('50,0,100,50');
  const row = analysis.rows[0];
  assert.equal(row.topology, 'already matched');
  assert.equal(row.reflectionMagnitude, 0);
  assert.equal(row.returnLossDb, null);
  assert.equal(row.vswrValue, 1);
  assert.ok(Math.abs(row.matchedImpedanceOhms.re - 50) < A);
});

test('the CSV export parses cell-for-cell and guards infinite labels', () => {
  const analysis = analyseBatchText('20,-40,100,50\n50,0,100,50\nR=1,0,1');
  const csv = serializeBatchCsv(analysis);
  const lines = csv.trimEnd().split('\n');
  assert.equal(lines.length, 4);
  assert.equal(lines[0], 'row_kind,line_number,resistance_ohm,reactance_ohm,frequency_hz,reference_ohm,branch,series_component,shunt_component,matched_resistance_ohm,matched_reactance_ohm,gamma_real,gamma_imag,reflection_magnitude,vswr_or_infinite,return_loss_db_or_infinite_ideal');
  const data = lines[1].split(',');
  assert.equal(data[0], 'data');
  assert.equal(data[1], '1');
  assert.equal(data[1], String(analysis.rows[0].lineNo));
  assert.ok(Math.abs(Number(data[2]) - 20) < A);
  assert.equal(data[6], 'primary');
  assert.match(data[7], /^inductor_/);
  assert.match(data[8], /^inductor_/);
  assert.ok(Math.abs(Number(data[13]) - 5 / Math.sqrt(65)) < 1e-6);
  const matched = lines[2].split(',');
  assert.equal(matched[12], '0');
  assert.equal(matched[14], '1');
  assert.equal(matched[15], 'infinite ideal');
  const precedent = lines[3].split(',');
  assert.equal(precedent[0], 'precedent');
  assert.equal(precedent[1], '3');
  // A stored-network precedent of the exact-match row 2 evaluates finite or
  // with an honest explicit label; both finite numbers and 'infinite' pass.
  assert.ok(precedent[14] === 'infinite' || Number.isFinite(Number(precedent[14])), `got ${precedent[14]}`);
  assert.ok(precedent[15] === 'infinite ideal' || Number.isFinite(Number(precedent[15])), `got ${precedent[15]}`);
  assert.throws(() => serializeBatchCsv(null), /bounded generated batch analysis is required/);
  assert.throws(() => serializeBatchCsv({model: 'other', rows: [{}]}), /bounded generated batch analysis is required/);
});

test('the JSON export is valid, complete and explicitly unmeasured', () => {
  const analysis = analyseBatchText('20,-40,100,50\nR=1,0,1');
  const json = JSON.parse(serializeBatchJson(analysis, {page: 'batch-what-if'}));
  assert.equal(json.schema, 'lattice.batch-what-if.1');
  assert.equal(json.requiresMeasurementValidation, true);
  assert.equal(json.notMeasured, true);
  assert.equal(json.page, 'batch-what-if');
  assert.equal(json.analysis.lineCount, 2);
  assert.equal(json.rowSourceLines.length, 2);
  assert.equal(json.rowSourceLines[0], '20,-40,100,50');
  assert.equal(json.rowSourceLines[1], 'R=1,0,1');
  assert.equal(json.analysis.model, 'batch-what-if-analysis');
  assert.ok(json.analysis.rows[0].reflectionMagnitude > 0);
  assert.ok(json.analysis.maximumReflectionMagnitude > 0);
  assert.throws(() => serializeBatchJson(null), /bounded generated batch analysis is required/);
});

test('parsing exposes the bounded request structure used by the page', () => {
  const requests = parseBatchText('20,-40,100,50,1\n# comment\nR=1,0,1');
  assert.equal(requests.length, 2);
  assert.equal(requests[0].kind, 'data');
  assert.equal(requests[0].branchRequest, 1);
  assert.equal(requests[1].kind, 'precedent');
  assert.equal(requests[1].sourceRow, 1);
  assert.equal(requests[1].precedentRow, 1);
});
