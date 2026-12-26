// Bounded two-section L-network cascade for extreme transformation ratios.
// The cascade is an explicit, separately selected synthesis: two back-to-back
// ideal L-sections through the geometric-mean intermediate resistance
// Rv = sqrt(Rlow * Rhigh), each with its own bounded loaded Q. It is nominal
// ideal lossless synthesis at one design frequency -- not a built network, not
// measured RF data and not a claim that any antenna was matched.
import {
  solveMatchingNetwork, admittanceFromImpedance, impedanceFromAdmittance,
  gammaFromImpedance
} from '../001-core/rf.mjs';

// The cascade is offered when the single L-section's required loaded Q reaches
// this threshold. For resistive loads sqrt(Z0/R - 1) = 3 is exactly a 10:1
// transformation ratio, which is the documented bound of this feature.
export const CASCADE_Q_THRESHOLD = 3;

function finiteImpedance(z, name = 'Load') {
  if (!z || typeof z !== 'object') throw new TypeError(`${name} needs finite real and imaginary parts.`);
  if (!Number.isFinite(z.re) || !Number.isFinite(z.im)) throw new TypeError(`${name} needs finite real and imaginary parts.`);
  if (z.re < 0) throw new RangeError('This bounded passive-load model requires nonnegative resistance.');
  return z;
}

function finiteReference(value) {
  if (!Number.isFinite(value) || value <= 0) throw new RangeError('Reference impedance must be finite and positive.');
  return value;
}

function finiteFrequency(value) {
  if (!Number.isFinite(value) || value <= 0) throw new RangeError('Frequency must be positive.');
  return value;
}

// Loaded Q a single bounded L-section must support to transform z to
// referenceOhms at its node equations:
// - below-reference branch (series first): Q = sqrt(Rref/R - 1). The load
//   reactance is absorbed into the series element and does not change this
//   resistive transformation Q.
// - above-reference branch (shunt first): Q = sqrt((1/Rref)/g - 1) with g the
//   actual load-node conductance R/(R^2 + X^2), so a reactive load raises the Q.
// R equal to Rref needs only series cancellation; no transformation Q applies.
export function singleSectionLoadedQ(z, referenceOhms) {
  finiteImpedance(z);
  finiteReference(referenceOhms);
  if (z.re === 0) throw new RangeError('A zero-resistance load has no bounded loaded Q in this model.');
  if (z.re === referenceOhms) {
    throw new RangeError('A load at the reference resistance needs only series cancellation; no transformation Q applies.');
  }
  if (z.re < referenceOhms) return Math.sqrt(referenceOhms / z.re - 1);
  const conductance = z.re / (z.re * z.re + z.im * z.im);
  return Math.sqrt(1 / (referenceOhms * conductance) - 1);
}

function alreadyMatchedGamma(z, referenceOhms) {
  const gamma = gammaFromImpedance(z, referenceOhms);
  return Math.hypot(gamma.re, gamma.im) < 1e-15;
}

// Decide, without synthesizing, whether the bounded cascade applies to this
// load. Returns an explicit reason either way so the bound is never hidden.
export function cascadeEligibility(z, frequencyHz, referenceOhms = 50) {
  finiteImpedance(z);
  finiteFrequency(frequencyHz);
  finiteReference(referenceOhms);
  if (z.re === 0) {
    return {eligible: false, reason: 'zero-resistance synthesis is outside the bounded model', singleSectionLoadedQ: null, cascadeQThreshold: CASCADE_Q_THRESHOLD, intermediateResistanceOhms: null};
  }
  if (alreadyMatchedGamma(z, referenceOhms)) {
    return {eligible: false, reason: 'the entered load is already matched; no network is required', singleSectionLoadedQ: null, cascadeQThreshold: CASCADE_Q_THRESHOLD, intermediateResistanceOhms: null};
  }
  if (z.re === referenceOhms) {
    return {eligible: false, reason: 'R equal to Z0 uses series-reactance cancellation only; no resistive transformation Q applies', singleSectionLoadedQ: null, cascadeQThreshold: CASCADE_Q_THRESHOLD, intermediateResistanceOhms: null};
  }
  const q = singleSectionLoadedQ(z, referenceOhms);
  if (q < CASCADE_Q_THRESHOLD) {
    return {eligible: false, reason: `the single-section loaded Q ${q.toPrecision(7)} is below the stated cascade threshold ${CASCADE_Q_THRESHOLD}`, singleSectionLoadedQ: q, cascadeQThreshold: CASCADE_Q_THRESHOLD, intermediateResistanceOhms: null};
  }
  return {
    eligible: true,
    reason: `the single-section loaded Q ${q.toPrecision(7)} reaches the stated cascade threshold ${CASCADE_Q_THRESHOLD}`,
    singleSectionLoadedQ: q,
    cascadeQThreshold: CASCADE_Q_THRESHOLD,
    intermediateResistanceOhms: Math.sqrt(z.re * referenceOhms)
  };
}

function cascadePlacement(sectionIndex, shuntFirst, kind) {
  if (sectionIndex === 1) {
    if (kind === 'series') return shuntFirst ? 'series between the shunted load and the intermediate node' : 'series between the load and the intermediate node';
    return shuntFirst ? 'shunt across the load (load side)' : 'shunt at the intermediate node (section 1 source side)';
  }
  if (kind === 'series') return shuntFirst ? 'series between the reference input and the intermediate-node shunt' : 'series between the intermediate node and the reference input';
  return shuntFirst ? 'shunt across the intermediate node (load side of section 2)' : 'shunt at the reference input (source side)';
}

function sectionComponent(component, placement) {
  return component ? {...component, placement} : null;
}

function cascadeStep(step, component, sectionIndex, placement) {
  const rebuilt = {
    kind: step.kind,
    start: {...step.start},
    end: {...step.end},
    component: component ? {...component} : null,
    componentSection: sectionIndex,
    placement
  };
  if (step.kind === 'series') rebuilt.reactanceChange = step.reactanceChange;
  else {
    rebuilt.susceptanceChange = step.susceptanceChange;
    if (step.startAdmittance) rebuilt.startAdmittance = {...step.startAdmittance};
    if (step.endAdmittance) rebuilt.endAdmittance = {...step.endAdmittance};
  }
  return rebuilt;
}

function applyStep(impedance, step) {
  if (step.kind === 'series') return {re: impedance.re, im: impedance.im + step.reactanceChange};
  const admittance = admittanceFromImpedance(impedance);
  admittance.im += step.susceptanceChange;
  return impedanceFromAdmittance(admittance);
}

// Synthesize the bounded two-section cascade. Section 1 matches the load to
// Rv = sqrt(Rlow * Rhigh); section 2 is synthesized from the exact nominal Rv
// to Z0. The composed end-to-end result is checked against Z0 with a stated
// tolerance and reported explicitly rather than assumed.
export function solveCascadeMatchingNetwork(z, frequencyHz, referenceOhms = 50) {
  const eligibility = cascadeEligibility(z, frequencyHz, referenceOhms);
  if (!eligibility.eligible) {
    throw new RangeError(`The bounded two-section cascade is not offered for this load: ${eligibility.reason}.`);
  }
  const rv = eligibility.intermediateResistanceOhms;
  const section1 = solveMatchingNetwork(z, frequencyHz, rv);
  const section2 = solveMatchingNetwork({re: rv, im: 0}, frequencyHz, referenceOhms);
  const sectionSteps = [section1.viewFromLoad, section2.viewFromLoad];
  if (sectionSteps.some(steps => steps.length !== 2)) {
    throw new RangeError('The bounded cascade requires exactly two ordered steps in each section.');
  }
  const sectionResults = [section1, section2];
  const viewFromLoad = [];
  for (const [index, steps] of sectionSteps.entries()) {
    const shuntFirst = steps[0].kind === 'shunt';
    const sectionIndex = index + 1;
    for (const step of steps) {
      const component = step.kind === 'series' ? sectionResults[index].series : sectionResults[index].shunt;
      viewFromLoad.push(cascadeStep(step, component, sectionIndex, cascadePlacement(sectionIndex, shuntFirst, step.kind)));
    }
  }
  const composed = viewFromLoad.reduce((impedance, step) => applyStep(impedance, step), {...z});
  const toleranceOhms = 1e-6 * Math.max(1, referenceOhms);
  const deviationOhms = Math.hypot(composed.re - referenceOhms, composed.im);
  const sections = sectionResults.map((section, index) => ({
    index: index + 1,
    role: index === 0 ? 'load to intermediate resistance' : 'intermediate resistance to reference',
    referenceOhms: index === 0 ? rv : referenceOhms,
    synthesizedFromOhms: index === 0 ? {...z} : {re: rv, im: 0},
    synthesizedToOhms: index === 0 ? {re: rv, im: 0} : {re: referenceOhms, im: 0},
    topology: section.topology,
    loadedQ: singleSectionLoadedQ(index === 0 ? z : {re: rv, im: 0}, index === 0 ? rv : referenceOhms),
    series: sectionComponent(section.series, cascadePlacement(index + 1, section.viewFromLoad[0].kind === 'shunt', 'series')),
    shunt: sectionComponent(section.shunt, cascadePlacement(index + 1, section.viewFromLoad[0].kind === 'shunt', 'shunt')),
    viewFromLoad: section.viewFromLoad.map(step => ({
      kind: step.kind,
      start: {...step.start},
      end: {...step.end},
      ...(step.kind === 'series' ? {reactanceChange: step.reactanceChange} : {susceptanceChange: step.susceptanceChange})
    }))
  }));
  return {
    alreadyMatched: false,
    cascade: true,
    branch: 'two-section cascade',
    topology: 'two-section bounded L cascade through the geometric-mean intermediate resistance',
    frequencyHz,
    referenceOhms,
    intermediateResistanceOhms: rv,
    intermediateResistanceModel: 'geometric mean sqrt(Rlow * Rhigh)',
    singleSectionLoadedQ: eligibility.singleSectionLoadedQ,
    cascadeQThreshold: CASCADE_Q_THRESHOLD,
    sections,
    series: null,
    shunt: null,
    normalizedSeriesReactance: null,
    normalizedShuntSusceptance: null,
    initialGamma: gammaFromImpedance(z, referenceOhms),
    intermediateImpedance: {...viewFromLoad[1].end},
    finalImpedance: {...composed},
    matchedGamma: gammaFromImpedance(composed, referenceOhms),
    matchedImpedanceCheck: {
      targetImpedanceOhms: {re: referenceOhms, im: 0},
      composedImpedanceOhms: {...composed},
      deviationOhms,
      toleranceOhms,
      withinTolerance: deviationOhms <= toleranceOhms
    },
    viewFromLoad,
    model: 'bounded ideal lossless two-section L cascade',
    requiresMeasurementValidation: true,
    limitations: 'Ideal lossless nominal synthesis at one design frequency. The cascade bounds the per-section loaded Q; it does not model parasitics, losses, tolerances, bandwidth or hardware behavior, and it is not a built network, a measurement or a claim that any antenna was matched.'
  };
}

// Serialize the per-section component values together with the ordered step
// list, one row per synthesis step (four rows for a bounded cascade).
export function serializeCascadeCsv(result) {
  const valid = result && result.cascade === true
    && Array.isArray(result.sections) && result.sections.length === 2
    && Array.isArray(result.viewFromLoad) && result.viewFromLoad.length === 4;
  if (!valid) throw new TypeError('A bounded generated two-section cascade result is required for CSV export.');
  const header = 'section,step_order_from_load,kind,placement,type,value,value_unit,reactance_change_ohm,susceptance_change_s,start_resistance_ohm,start_reactance_ohm,end_resistance_ohm,end_reactance_ohm,section_reference_ohm,section_loaded_q';
  const finite = (value, name) => {
    if (!Number.isFinite(value)) throw new RangeError(`Every cascade CSV ${name} must be finite.`);
    return value;
  };
  const rows = result.viewFromLoad.map((step, index) => {
    const component = step.component;
    const section = result.sections[step.componentSection - 1];
    if (!section || section.index !== step.componentSection) {
      throw new TypeError('Every cascade step must reference its own declared section.');
    }
    const cells = [
      String(step.componentSection),
      String(index + 1),
      step.kind,
      step.placement,
      component ? component.type : 'none',
      component ? finite(component.value, 'component value') : 'none',
      component ? component.unit : 'none',
      step.kind === 'series' ? finite(step.reactanceChange, 'reactance change') : 'none',
      step.kind === 'shunt' ? finite(step.susceptanceChange, 'susceptance change') : 'none',
      finite(step.start.re, 'start resistance'),
      finite(step.start.im, 'start reactance'),
      finite(step.end.re, 'end resistance'),
      finite(step.end.im, 'end reactance'),
      finite(section.referenceOhms, 'section reference'),
      finite(section.loadedQ, 'section loaded Q')
    ];
    return cells.join(',');
  });
  return header + '\n' + rows.join('\n') + '\n';
}
