import assert from 'node:assert/strict';
import {mkdir, writeFile} from 'node:fs/promises';
import {solveCascadeMatchingNetwork} from './cascade.mjs';
import {sampleNetworkFrequencyResponse} from '../001-core/rf.mjs';

// Deterministic probe for the bounded two-section cascade. Both worked loads
// are analytic synthetic values; nothing here is a measurement, a VNA capture
// or a claim that any antenna was matched.
const frequencyHz = 100e6;
const cases = [];
for (const load of [{re: 5, im: 0}, {re: 500, im: 0}, {re: 5, im: -40}]) {
  const cascade = solveCascadeMatchingNetwork(load, frequencyHz, 50);
  assert.equal(cascade.matchedImpedanceCheck.withinTolerance, true, JSON.stringify(load));
  assert.equal(cascade.viewFromLoad.length, 4);
  const response = sampleNetworkFrequencyResponse(load, cascade, {
    startFrequencyHz: 80e6, endFrequencyHz: 120e6, sampleCount: 9,
    referenceOhms: 50, designFrequencyHz: frequencyHz
  });
  const design = response.points.find(point => point.frequencyHz === frequencyHz);
  assert.ok(design.reflectionMagnitude < 1e-9);
  cases.push({
    loadOhms: load,
    intermediateResistanceOhms: cascade.intermediateResistanceOhms,
    singleSectionLoadedQ: cascade.singleSectionLoadedQ,
    sectionLoadedQ: cascade.sections.map(section => section.loadedQ),
    steps: cascade.viewFromLoad.map(step => ({
      section: step.componentSection, kind: step.kind, placement: step.placement,
      component: step.component ? {type: step.component.type, value: step.component.value, unit: step.component.unit} : null
    })),
    composedFinalImpedanceOhms: cascade.matchedImpedanceCheck.composedImpedanceOhms,
    deviationOhms: cascade.matchedImpedanceCheck.deviationOhms,
    toleranceOhms: cascade.matchedImpedanceCheck.toleranceOhms,
    designReflectionMagnitude: design.reflectionMagnitude
  });
  console.log(`cascade ${load.re} ${load.im >= 0 ? '+' : '-'} j${Math.abs(load.im)} ohm -> Rv ${cascade.intermediateResistanceOhms.toPrecision(10)} ohm, section Q ${cascade.sections.map(section => section.loadedQ.toPrecision(10)).join(' / ')}, composed ${cascade.finalImpedance.re.toPrecision(10)} ${cascade.finalImpedance.im >= 0 ? '+' : '-'} j${Math.abs(cascade.finalImpedance.im).toPrecision(3)} ohm, deviation ${cascade.matchedImpedanceCheck.deviationOhms.toExponential(3)} ohm`);
}
await mkdir(new URL('../../docs/evidence/', import.meta.url), {recursive: true});
await writeFile(
  new URL('../../docs/evidence/cascade-verification.json', import.meta.url),
  JSON.stringify({
    source: 'Analytic synthetic loads at 100 MHz against a 50 ohm reference; no VNA capture or RF hardware read',
    model: 'bounded ideal lossless two-section L cascade',
    intermediateResistanceModel: 'geometric mean sqrt(Rlow * Rhigh)',
    cascadeQThreshold: 3,
    cases,
    idealLossless: true,
    notABuiltNetwork: true,
    requiresMeasurementValidation: true
  }, null, 2) + '\n',
  'utf8'
);
