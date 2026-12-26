import assert from 'node:assert/strict';
import {mkdir, writeFile} from 'node:fs/promises';
import {seriesParallelEquivalence, parallelToSeries} from './equivalence.mjs';

// Analytic worked example on the accepted synthetic load: 20 - j40 ohms is
// algebraically 100 ohms || -j50 ohms at Q = 2. Not an instrument reading.
const forward = seriesParallelEquivalence({re: 20, im: -40});
assert.equal(forward.qualityFactor, 2);
assert.ok(Math.abs(forward.parallelOhms.re - 100) < 1e-12);
assert.ok(Math.abs(forward.parallelOhms.im - (-50)) < 1e-12);
const back = parallelToSeries(forward.parallelOhms);
assert.ok(Math.abs(back.seriesOhms.re - 20) < 1e-12);
assert.ok(Math.abs(back.seriesOhms.im - (-40)) < 1e-12);
console.log(JSON.stringify({
  source: 'Analytic 20 - j40 ohm accepted synthetic load; no VNA capture',
  seriesOhms: forward.seriesOhms,
  parallelOhms: forward.parallelOhms,
  qualityFactor: forward.qualityFactor,
  roundTripMaxError: Math.max(
    Math.abs(back.seriesOhms.re - 20),
    Math.abs(back.seriesOhms.im - (-40))
  ),
  idealLossless: true
}, null, 2));
await mkdir(new URL('../../docs/evidence/', import.meta.url), {recursive: true});
await writeFile(
  new URL('../../docs/evidence/equivalence-verification.json', import.meta.url),
  JSON.stringify({
    source: 'Analytic worked loads; no VNA capture or RF hardware read',
    forward,
    roundTrip: back,
    requiresMeasurementValidation: true
  }, null, 2) + '\n',
  'utf8'
);
