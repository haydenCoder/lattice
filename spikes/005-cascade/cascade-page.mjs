// Page-integration helpers for the bounded two-section cascade on the main
// matching bench: candidate selection with the explicit cascade selector,
// solution labels, per-section summary rows and the Smith-chart step trace.
// The helpers are kept DOM-light so they can be exercised with stub documents
// exactly like the batch page controller. Nominal ideal synthesis only; never
// a measurement, RF evidence or a claim that any antenna was matched.
import {solveMatchingNetworks, admittanceFromImpedance, impedanceFromAdmittance, gammaFromImpedance} from '../001-core/rf.mjs';
import {solveCascadeMatchingNetwork, cascadeEligibility, serializeCascadeCsv} from './cascade.mjs';

// Must match the index.html Smith-chart SVG viewBox and marker geometry.
export const SMITH_CX = 320, SMITH_CY = 240, SMITH_RADIUS = 205;

// Sample one ordered synthesis step into SVG pixel points, exactly as the page
// trajectory draws it: series steps vary reactance, shunt steps vary admittance
// and transform back to impedance, with a bounded segment count.
export function stepTracePoints(step, referenceOhms, segments = 64) {
  if (!step || (step.kind !== 'series' && step.kind !== 'shunt')) {
    throw new TypeError('A synthesized series or shunt step is required for the trajectory.');
  }
  if (!Number.isInteger(segments) || segments < 1 || segments > 512) {
    throw new RangeError('The trajectory segment count must be an integer from 1 to 512.');
  }
  const points = [];
  const startY = step.kind === 'shunt' ? admittanceFromImpedance(step.start) : null;
  for (let i = 0; i <= segments; i++) {
    const fraction = i / segments;
    const z = step.kind === 'series'
      ? {re: step.start.re, im: step.start.im + step.reactanceChange * fraction}
      : impedanceFromAdmittance({re: startY.re, im: startY.im + step.susceptanceChange * fraction});
    const gamma = gammaFromImpedance(z, referenceOhms);
    points.push([SMITH_CX + gamma.re * SMITH_RADIUS, SMITH_CY - gamma.im * SMITH_RADIUS]);
  }
  return points;
}

// The single-section candidates stay first and unchanged (indexes 0 and 1 keep
// their existing meaning); the cascade is appended as an explicit extra choice.
export function candidateListWithCascade(z, frequencyHz, referenceOhms) {
  const candidates = solveMatchingNetworks(z, frequencyHz, referenceOhms);
  const eligibility = cascadeEligibility(z, frequencyHz, referenceOhms);
  if (!eligibility.eligible) return {candidates, eligibility};
  return {candidates: [...candidates, solveCascadeMatchingNetwork(z, frequencyHz, referenceOhms)], eligibility};
}

export function solutionOptionLabel(candidate, index) {
  if (candidate?.cascade) return 'Two-section bounded cascade';
  if (candidate?.branch === 'reactance-sign alternate') return 'Reactance-sign alternate';
  return index === 0 ? 'Primary computed branch' : 'Reactance-sign alternate';
}

export function renderSolutionOptions(doc, selectElement, candidates) {
  if (!Array.isArray(candidates) || !candidates.length) {
    throw new TypeError('A bounded candidate list is required for the solution selector.');
  }
  selectElement.replaceChildren();
  candidates.forEach((candidate, index) => {
    const option = doc.createElement('option');
    option.value = String(index);
    option.textContent = solutionOptionLabel(candidate, index);
    selectElement.appendChild(option);
  });
  return candidates.length;
}

function complexText(z) {
  return `${z.re.toPrecision(7)} ${z.im < 0 ? '−' : '+'} j${Math.abs(z.im).toPrecision(7)} Ω`;
}

export function componentDescription(component) {
  if (!component) return 'No added component at this position';
  const scaled = component.type === 'inductor' ? `${(component.value * 1e9).toFixed(4)} nH` : `${(component.value * 1e12).toFixed(4)} pF`;
  return `${component.placement} ${component.type}: ${scaled}`;
}

// Per-section summary rows for an accepted cascade result, in display order.
export function cascadeSummaryEntries(result) {
  if (!result || result.cascade !== true || !Array.isArray(result.sections) || result.sections.length !== 2) {
    throw new TypeError('A bounded generated two-section cascade result is required for the cascade summary.');
  }
  const check = result.matchedImpedanceCheck;
  const [section1, section2] = result.sections;
  return [
    ['Cascade intermediate resistance Rv', `${result.intermediateResistanceOhms.toPrecision(7)} Ω (${result.intermediateResistanceModel} of the load resistance and reference)`],
    ['Single-section loaded Q without the cascade', `${result.singleSectionLoadedQ.toPrecision(7)} (stated cascade threshold ${result.cascadeQThreshold}, reached)`],
    ['Section 1 (load to Rv) loaded Q', section1.loadedQ.toPrecision(7)],
    ['Section 1 series component', componentDescription(section1.series)],
    ['Section 1 shunt component', componentDescription(section1.shunt)],
    ['Section 2 (Rv to Z0) loaded Q', section2.loadedQ.toPrecision(7)],
    ['Section 2 series component', componentDescription(section2.series)],
    ['Section 2 shunt component', componentDescription(section2.shunt)],
    ['Overall matched impedance check', `composed input ${complexText(check.composedImpedanceOhms)}; deviation ${check.deviationOhms.toExponential(3)} Ω against a ${check.toleranceOhms.toExponential(3)} Ω tolerance: ${check.withinTolerance ? 'passed' : 'not passed'}`],
    ['Cascade status', 'Nominal ideal synthesis, not a built network; no measured RF claim.']
  ];
}

// Component context beside the nominal frequency response, for either a
// single-section network or an accepted cascade.
export function networkComponentContext(result) {
  if (result?.cascade) {
    return result.sections.map(section => {
      const parts = [section.series, section.shunt].filter(Boolean).map(componentDescription);
      return `cascade section ${section.index}: ${parts.join(' and ') || 'no added components'}`;
    }).join('; ');
  }
  return [result?.series, result?.shunt].filter(Boolean).map(componentDescription).join('; ') || 'No added matching components';
}

export {serializeCascadeCsv};
