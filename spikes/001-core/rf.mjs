// Finite complex-number and bounded passive-S11 calculations.
const PI = Math.PI;
function point(z, name = 'point') {
  if (!z || !Number.isFinite(z.re) || !Number.isFinite(z.im)) throw new TypeError(`${name} needs finite real and imaginary parts.`);
  return z;
}
function reference(value) {
  if (!Number.isFinite(value) || value <= 0) throw new RangeError('Reference impedance must be finite and positive.');
  return value;
}
function add(a,b) { return {re: a.re + b.re, im: a.im + b.im}; }
function divide(a,b) {
  const d = b.re * b.re + b.im * b.im;
  if (d === 0) throw new RangeError('A perfect open circuit has no finite impedance.');
  return {re:(a.re*b.re + a.im*b.im)/d, im:(a.im*b.re - a.re*b.im)/d};
}
function inverse(z) { return divide({re:1,im:0}, z); }
export function admittanceFromImpedance(z) {
  load(z);
  if (z.re === 0 && z.im === 0) throw new RangeError('A zero-impedance point has no finite admittance.');
  return inverse(z);
}
export function impedanceFromAdmittance(y) {
  return load(inverse(point(y, 'Admittance')));
}
function load(z) {
  point(z, 'Load');
  if (z.re < 0) throw new RangeError('This bounded passive-load model requires nonnegative resistance.');
  return z;
}

export function gammaFromImpedance(z, referenceOhms = 50) {
  load(z); reference(referenceOhms);
  return divide({re:z.re-referenceOhms,im:z.im},{re:z.re+referenceOhms,im:z.im});
}
export function impedanceFromGamma(gamma, referenceOhms = 50) {
  const z = point(gamma, 'Gamma'); reference(referenceOhms);
  const result = divide({re:1+z.re,im:z.im},{re:1-z.re,im:-z.im});
  return {re: result.re * referenceOhms, im: result.im * referenceOhms};
}
export function vswr(gamma) {
  const magnitude = Math.hypot(point(gamma, 'Gamma').re, gamma.im);
  if (magnitude > 1 + 1e-12) throw new RangeError('Reflection magnitude exceeds the bounded passive S11 range.');
  if (magnitude === 0) return 1;
  if (Math.abs(1 - magnitude) < Number.EPSILON) return Infinity;
  return (1 + magnitude) / (1 - magnitude);
}
export function returnLossDb(gamma) {
  const magnitude = Math.hypot(point(gamma, 'Gamma').re, gamma.im);
  if (magnitude === 0) return Infinity;
  if (magnitude > 1 + 1e-12) throw new RangeError('Reflection magnitude exceeds the bounded passive S11 range.');
  return -20 * Math.log10(magnitude);
}

// For R < Z0, choose the smaller branch of a series reactance, followed by a shunt inductor.
// This is one bounded ideal L-network topology, not universal matching or component accuracy.
export function solveLowPassL(z, frequencyHz, referenceOhms = 50) {
  load(z); reference(referenceOhms);
  if (!Number.isFinite(frequencyHz) || frequencyHz <= 0) throw new RangeError('Frequency must be positive.');
  if (z.re === 0) throw new RangeError('A zero-resistance load requires a different topology; a finite match is not claimed.');
  const initialGamma = gammaFromImpedance(z, referenceOhms);
  if (Math.hypot(initialGamma.re, initialGamma.im) < 1e-15) {
    return {alreadyMatched:true, series:null, shunt:null, initialGamma, matchedGamma:initialGamma, finalImpedance:{...z}};
  }
  const r = z.re / referenceOhms;
  const x = z.im / referenceOhms;
  if (r >= 1) throw new RangeError(`This L-network topology requires load resistance below ${referenceOhms} ohms.`);
  const omega = 2 * PI * frequencyHz;
  const mid = -Math.sqrt(r * (1-r));
  const seriesXNormalized = -x + mid;
  const totalX = x + seriesXNormalized;
  const shuntBNormalized = -totalX / r;
  const seriesOhms = seriesXNormalized * referenceOhms;
  const series = Math.abs(seriesOhms) < 1e-15 ? null : seriesOhms > 0 ? {
    placement:'series', type:'inductor', reactanceOhms:seriesOhms, value:seriesOhms / omega, unit:'H'
  } : {
    placement:'series', type:'capacitor', reactanceOhms:seriesOhms, value:-1/(omega * seriesOhms), unit:'F'
  };
  const shunt = {
    placement:'shunt across the load', type:'inductor',
    susceptance:shuntBNormalized / referenceOhms,
    value:referenceOhms / (omega * shuntBNormalized), unit:'H'
  };
  const afterSeries = {re:z.re, im:z.im + seriesOhms};
  const beforeShuntY = inverse(afterSeries);
  const finalImpedance = inverse({re:beforeShuntY.re, im:beforeShuntY.im - shuntBNormalized / referenceOhms});
  return {alreadyMatched:false, topology:'series-reactance plus shunt-inductor', frequencyHz, referenceOhms,
    series, shunt, normalizedSeriesReactance:seriesXNormalized,
    normalizedShuntSusceptance: -shuntBNormalized,
    afterSeries, finalImpedance, initialGamma, matchedGamma:gammaFromImpedance(finalImpedance, referenceOhms)};
}

export function parseS1P(text, {maxBytes = 2 * 1024 * 1024, maxPoints = 20000} = {}) {
  if (typeof text !== 'string') throw new TypeError('S1P input must be text.');
  if (new TextEncoder().encode(text).length > maxBytes) throw new RangeError('S1P exceeds the bounded source size.');
  for (const ch of text) {
    const code = ch.codePointAt(0);
    if (code > 126 || (code < 32 && code !== 9 && code !== 10 && code !== 13)) throw new TypeError('Touchstone input must use permitted ASCII characters.');
  }
  let unit = 'HZ', format = 'MA', referenceOhms = 50, headerFound = false;
  const points = [], pending = [];
  for (const [index, originalLine] of text.split(/\r?\n/).entries()) {
    const trimmed = originalLine.trim();
    if (!trimmed || trimmed.startsWith('!')) continue;
    if (trimmed.startsWith('#')) {
      if (headerFound) throw new TypeError('Multiple Touchstone option lines are not supported.');
      if (pending.length) throw new TypeError('Incomplete data before the option line.');
      const tokens = trimmed.toUpperCase().split(/\s+/);
      if (tokens.length !== 4 && tokens.length !== 6) throw new TypeError('Touchstone option line must include unit and format.');
      if (tokens[0] !== '#' || !['HZ','KHZ','MHZ','GHZ'].includes(tokens[1])) throw new TypeError('Unsupported Touchstone frequency unit.');
      if (tokens[2] !== 'S') throw new TypeError('This bounded S1P profile accepts S-parameters only.');
      if (!['RI','MA','DB'].includes(tokens[3])) throw new TypeError('Touchstone format must be RI, MA or DB.');
      if (tokens.length === 6) {
        if (tokens[4] !== 'R' || !Number.isFinite(Number(tokens[5])) || Number(tokens[5]) <= 0) throw new TypeError('Invalid reference impedance.');
        referenceOhms = Number(tokens[5]);
      }
      unit = tokens[1]; format = tokens[3]; headerFound = true; continue;
    }
    const values = trimmed.split('!')[0].trim().split(/\s+/).filter(Boolean);
    for (const token of values) {
      const value = Number(token);
      if (!Number.isFinite(value)) throw new TypeError(`Non-finite or invalid S1P number on line ${index + 1}.`);
      pending.push(value);
    }
    while (pending.length) {
      const group = pending.slice(0,3);
      pending.splice(0,3);
      if (group.length !== 3) throw new TypeError('S1P data points must have exactly three columns in this one-port profile.');
      if (points.length >= maxPoints) throw new RangeError('Too many S1P points for this bounded profile.');
      const frequency = group[0] * ({HZ:1,KHZ:1e3,MHZ:1e6,GHZ:1e9}[unit]);
      if (!Number.isFinite(frequency) || frequency <= 0 || frequency > 300e9) throw new RangeError('Frequency must be positive and within the bounded analysis range.');
      let gamma;
      if (format === 'RI') gamma = {re:group[1],im:group[2]};
      else {
        if (format === 'MA' && (group[1] < 0 || group[1] > 1 + 1e-12)) throw new RangeError('Reflection magnitude must be within the bounded passive S11 range.');
        if (format === 'DB' && group[1] > 0) throw new RangeError('Positive dB reflection magnitude is outside the passive profile.');
        const magnitude = format === 'MA' ? group[1] : 10 ** (group[1]/20);
        const angle = group[2] * PI/180;
        gamma = {re:magnitude * Math.cos(angle),im:magnitude * Math.sin(angle)};
      }
      if (Math.hypot(gamma.re,gamma.im) > 1 + 1e-12) throw new RangeError('Reflection magnitude must be within the bounded passive S11 range.');
      points.push({frequencyHz:frequency,gamma});
    }
  }
  if (!points.length) throw new TypeError('S1P contains no complete one-port data points.');
  return {frequencyUnit:unit,format,referenceOhms,points};
}
