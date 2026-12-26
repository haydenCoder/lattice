// Bounded series/parallel impedance equivalence for finite passive loads.
// Deterministic algebra on entered or accepted values at one frequency; not an
// instrument measurement, RF reading or a claim that any antenna was matched.
const MAX_ROWS = 201;

function finite(value, name) {
  if (typeof value !== 'number' || !Number.isFinite(value)) {
    throw new TypeError(`${name} must be a finite number.`);
  }
  return value;
}

function finitePositive(value, name) {
  const checked = finite(value, name);
  if (checked <= 0) {
    throw new RangeError(`${name} must be positive; zero or negative resistance has no bounded equivalent in this model.`);
  }
  return checked;
}

export function seriesParallelEquivalence(z) {
  if (!z || typeof z !== 'object') {
    throw new TypeError('A finite impedance object with re and im parts is required.');
  }
  const rs = finitePositive(z.re, 'Series resistance');
  const xs = finite(z.im, 'Series reactance');
  const q = Math.abs(xs) / rs;
  const rp = rs * (1 + q * q);
  // A purely resistive series impedance has no finite parallel reactance.
  const xp = q === 0 ? null : xs * (1 + 1 / (q * q));
  return {
    model: 'series-parallel-equivalence',
    schema: 'lattice.equivalence.1',
    seriesOhms: {re: rs, im: xs},
    parallelOhms: {re: rp, im: xp},
    qualityFactor: q,
    reactanceSignPreserved: xp === null ? true : (xs >= 0 ? xp > 0 : xp < 0),
    requiresMeasurementValidation: true,
    limitations: 'Algebraic Rs+jXs to Rp||jXp equivalent with Q = |Xs|/Rs, exact for ideal lumped elements at one frequency. Not a measurement, not a calibrated instrument reading, not a VNA capture and not a claim that any antenna was matched.'
  };
}

export function parallelToSeries(p) {
  if (!p || typeof p !== 'object') {
    throw new TypeError('A finite parallel impedance object with re and im parts is required.');
  }
  const rp = finitePositive(p.re, 'Parallel resistance');
  const xp = finite(p.im, 'Parallel reactance');
  if (xp === 0) {
    throw new RangeError('A purely resistive parallel impedance is its own series equivalent with zero reactance; no separate transformation is defined here.');
  }
  const q = rp / Math.abs(xp);
  const rs = rp / (1 + q * q);
  const xs = xp * (q * q) / (1 + q * q);
  return {
    model: 'parallel-to-series-equivalence',
    schema: 'lattice.equivalence.1',
    parallelOhms: {re: rp, im: xp},
    seriesOhms: {re: rs, im: xs},
    qualityFactor: q,
    requiresMeasurementValidation: true,
    limitations: 'Algebraic Rp||jXp to Rs+jXs equivalent with Q = Rp/|Xp|, exact for ideal lumped elements at one frequency. Not a measurement, not a calibrated instrument reading and not a claim that any antenna was matched.'
  };
}

function asAcceptedResponse(response) {
  if (!response || response.model !== 'nominal-ideal-network-frequency-response' || !Array.isArray(response.points) || !response.points.length) {
    throw new TypeError('A bounded accepted nominal frequency response is required for the equivalence table.');
  }
  if (response.points.length > MAX_ROWS) {
    throw new RangeError(`The equivalence table accepts at most ${MAX_ROWS} response points.`);
  }
  return response;
}

export function equivalenceRowsForResponse(response) {
  const accepted = asAcceptedResponse(response);
  return accepted.points.map(point => {
    const impedance = point.inputImpedanceOhms;
    const row = seriesParallelEquivalence(impedance);
    if (!Number.isFinite(point.frequencyHz) || point.frequencyHz <= 0) {
      throw new RangeError('Every accepted response point must carry a positive finite frequency.');
    }
    return {
      frequencyHz: point.frequencyHz,
      seriesOhms: row.seriesOhms,
      parallelOhms: row.parallelOhms,
      qualityFactor: row.qualityFactor
    };
  });
}

export function serializeEquivalenceCsv(rows) {
  if (!Array.isArray(rows) || !rows.length || rows.length > MAX_ROWS) {
    throw new TypeError('A bounded generated equivalence row list is required for CSV export.');
  }
  const header = 'frequency_hz,series_resistance_ohm,series_reactance_ohm,parallel_resistance_ohm,parallel_reactance_ohm_or_none,quality_factor';
  const lines = rows.map(row => {
    const cells = [
      row.frequencyHz,
      row.seriesOhms.re,
      row.seriesOhms.im,
      row.parallelOhms.re,
      row.parallelOhms.im === null ? 'none' : row.parallelOhms.im,
      row.qualityFactor
    ];
    for (const cell of cells) {
      if (typeof cell === 'number' && !Number.isFinite(cell)) {
        throw new RangeError('Every numeric equivalence CSV value must be finite.');
      }
    }
    return cells.join(',');
  });
  return header + '\n' + lines.join('\n') + '\n';
}

export {MAX_ROWS};
