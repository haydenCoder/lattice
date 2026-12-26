// Bounded batch what-if analysis for finite passive loads. Deterministic
// calculations on pasted rows; not an instrument sweep or measured RF data.
// One invalid row rejects the whole batch with its line number.
import {gammaFromImpedance, vswr, returnLossDb, solveMatchingNetworks, admittanceFromImpedance, impedanceFromAdmittance} from '../001-core/rf.mjs';

const MAX_ROWS = 100;
const MAX_BYTES = 20 * 1024;
const SUPPORTED_BRANCH_NAMES = ['primary', 'reactance-sign alternate'];

function requireFiniteNumber(value, name, lineNo) {
  if (typeof value !== 'number' || !Number.isFinite(value)) {
    throw new TypeError(`Line ${lineNo}: ${name} must be a finite number.`);
  }
  return value;
}

function parseRowLine(trimmed, index) {
  const lineNo = index + 1;
  const parts = trimmed.split(',').map(part => part.trim());
  if (parts.length !== 4 && parts.length !== 5) {
    throw new TypeError(`Line ${lineNo}: a data row must be R,X,f,Z0 with an optional branch field (4 or 5 comma-separated values).`);
  }
  const numbers = parts.slice(0, 4).map(token => Number(token));
  const names = ['load resistance', 'load reactance', 'frequency in MHz', 'reference impedance'];
  numbers.forEach((value, position) => requireFiniteNumber(value, names[position], lineNo));
  if (numbers[0] < 0) throw new TypeError(`Line ${lineNo}: load resistance must be nonnegative.`);
  if (numbers[2] <= 0) throw new TypeError(`Line ${lineNo}: frequency must be positive.`);
  if (numbers[3] <= 0) throw new RangeError(`Line ${lineNo}: reference impedance must be positive.`);
  const frequencyHz = numbers[2] * 1e6;
  if (!Number.isFinite(frequencyHz) || frequencyHz > 300e9) {
    throw new RangeError(`Line ${lineNo}: frequency must stay within the bounded analysis range of 300 GHz.`);
  }
  let branchRequest = null, branchRequestText = null;
  if (parts.length === 5) {
    if (parts[4] !== '0' && parts[4] !== '1') {
      throw new TypeError(`Line ${lineNo}: the optional branch field must be exactly 0 (primary) or 1 (reactance-sign alternate).`);
    }
    branchRequest = Number(parts[4]);
    branchRequestText = parts[4];
  }
  return {
    kind: 'data', lineNo, sourceText: trimmed,
    resistanceOhms: numbers[0], reactanceOhms: numbers[1], frequencyHz,
    referenceOhms: numbers[3], branchRequest, branchRequestText
  };
}

function parsePrecedentLine(trimmed, index, parsedCount, maxRows) {
  const lineNo = index + 1;
  const body = trimmed.slice(2).trim();
  const parts = body.split(',').map(part => part.trim());
  if (parts.length !== 3) {
    throw new TypeError(`Line ${lineNo}: a precedent marker must be R=<stored row>,<branch>,<precedent row> with exactly two commas.`);
  }
  const [stored, branch, precedent] = parts.map(token => Number(token));
  for (const [name, value] of [['stored row', stored], ['precedent row', precedent]]) {
    if (!Number.isInteger(value) || value < 1 || value > maxRows) {
      throw new TypeError(`Line ${lineNo}: ${name} must be an integer from 1 to ${maxRows}.`);
    }
    if (value > parsedCount) {
      throw new TypeError(`Line ${lineNo}: ${name} ${value} must be parsed before this line.`);
    }
  }
  if (!Number.isInteger(branch) || branch < 0 || branch > 1) {
    throw new TypeError(`Line ${lineNo}: branch must be 0 (primary) or 1 (reactance-sign alternate).`);
  }
  return {
    kind: 'precedent', lineNo, sourceText: trimmed,
    sourceRow: stored, sourceRowText: parts[0],
    branchIndex: branch, branchText: parts[1],
    precedentRow: precedent, precedentRowText: parts[2]
  };
}

export function parseBatchText(text, {maxRows = MAX_ROWS, maxBytes = MAX_BYTES} = {}) {
  if (typeof text !== 'string') throw new TypeError('Batch input must be text.');
  const byteLength = new TextEncoder().encode(text).length;
  if (byteLength > maxBytes) {
    throw new RangeError(`Batch text exceeds the bounded ${maxBytes} byte source size.`);
  }
  const requests = [];
  for (const [index, originalLine] of text.split(/\r?\n/).entries()) {
    const trimmed = originalLine.trim();
    if (!trimmed || trimmed.startsWith('#')) continue;
    if (requests.length >= maxRows) {
      throw new RangeError(`Line ${index + 1}: batch rows exceed the bounded limit of ${maxRows} rows.`);
    }
    if (trimmed.startsWith('R=')) {
      requests.push(parsePrecedentLine(trimmed, index, requests.length, maxRows));
    } else {
      requests.push(parseRowLine(trimmed, index));
    }
  }
  if (!requests.length) throw new TypeError('Batch input contains no data or precedent rows.');
  return requests;
}

function evaluatedLoadState(request) {
  return {
    resistanceOhms: request.resistanceOhms,
    reactanceOhms: request.reactanceOhms,
    frequencyHz: request.frequencyHz,
    referenceOhms: request.referenceOhms
  };
}

function scalarMetrics(gamma) {
  const reflectionMagnitude = Math.hypot(gamma.re, gamma.im);
  return {
    reflectionCoefficient: {...gamma},
    reflectionMagnitude,
    vswrValue: Number.isFinite(vswr(gamma)) ? vswr(gamma) : null,
    returnLossDb: reflectionMagnitude === 0 ? null : returnLossDb(gamma)
  };
}

function evaluateDataRequest(request) {
  const state = evaluatedLoadState(request);
  const loadPoint = {re: state.resistanceOhms, im: state.reactanceOhms};
  let networks;
  try {
    networks = solveMatchingNetworks(loadPoint, state.frequencyHz, state.referenceOhms);
  } catch (error) {
    // A batch tool must report which row failed, with the honest core wording.
    throw new Error(`Line ${request.lineNo}: ${error.message}`);
  }
  const branchIndex = request.branchRequest ?? 0;
  if (branchIndex >= networks.length) {
    throw new RangeError(`Line ${request.lineNo}: requested branch ${branchIndex} is not available; this row supports ${networks.length} branch${networks.length === 1 ? '' : 'es'} in the bounded model.`);
  }
  const network = networks[branchIndex];
  return {
    request, state, networks, network, branchIndex,
    metrics: scalarMetrics(gammaFromImpedance({re: state.resistanceOhms, im: state.reactanceOhms}, state.referenceOhms))
  };
}

function evaluatePrecedentRequest(request, evaluated) {
  const stored = evaluated[request.sourceRow - 1];
  if (!stored?.networks) {
    throw new TypeError(`Line ${request.lineNo}: stored row ${request.sourceRow} could not provide its synthesized network.`);
  }
  if (request.branchIndex >= stored.networks.length) {
    throw new RangeError(`Line ${request.lineNo}: stored row ${request.sourceRow} supports only ${stored.networks.length} branch${stored.networks.length === 1 ? '' : 'es'}; branch ${request.branchIndex} is not available.`);
  }
  const network = stored.networks[request.branchIndex];
  const precedent = evaluated[request.precedentRow - 1];
  if (!precedent?.state) {
    throw new TypeError(`Line ${request.lineNo}: stored row ${request.precedentRow} could not provide its evaluated load state.`);
  }
  // Apply the stored network's exact ordered reactance/susceptance steps to the
  // precedent load state. Components are fixed values; no new synthesis occurs.
  let impedance = {re: precedent.state.resistanceOhms, im: precedent.state.reactanceOhms};
  if (Array.isArray(network.viewFromLoad)) {
    for (const step of network.viewFromLoad) {
      if (step.kind === 'series') {
        impedance = {re: impedance.re, im: impedance.im + step.reactanceChange};
      } else if (step.kind === 'shunt') {
        const admittance = admittanceFromImpedance(impedance);
        admittance.im += step.susceptanceChange;
        impedance = impedanceFromAdmittance(admittance);
      } else {
        throw new TypeError(`Line ${request.lineNo}: only the synthesized series/shunt steps are supported.`);
      }
    }
  }
  const state = {...precedent.state};
  return {
    request, state, network,
    appliedImpedanceOhms: {...impedance},
    metrics: scalarMetrics(gammaFromImpedance(impedance, state.referenceOhms))
  };
}

function tableRow(evaluatedRow) {
  const {request, state, network, branchIndex, metrics} = evaluatedRow;
  // A precedent row reports what the stored network actually produced on the
  // precedent state; a data row reports its own synthesized final impedance.
  const matched = evaluatedRow.appliedImpedanceOhms
    ? {...evaluatedRow.appliedImpedanceOhms}
    : {...network.finalImpedance};
  const row = {
    kind: request.kind,
    lineNo: request.lineNo,
    sourceText: request.sourceText,
    ...state,
    branchIndex,
    branch: network.branch || 'primary',
    topology: network.topology,
    series: network.series ? {...network.series} : null,
    shunt: network.shunt ? {...network.shunt} : null,
    matchedImpedanceOhms: matched,
    ...(evaluatedRow.appliedImpedanceOhms ? {appliedImpedanceOhms: {...evaluatedRow.appliedImpedanceOhms}} : {}),
    ...metrics,
    requiresMeasurementValidation: true
  };
  if (request.kind === 'precedent') {
    row.sourceRowNumber = request.sourceRow;
    row.sourceRowText = request.sourceRowText;
    row.sourceBranchIndex = request.branchIndex;
    row.sourceBranchText = request.branchText;
    row.precedentRowNumber = request.precedentRow;
    row.precedentRowText = request.precedentRowText;
    row.label = `precedent: synthesized network of stored row ${request.sourceRow} (branch ${request.branchIndex}), evaluated at the accepted load state of stored row ${request.precedentRow}`;
  } else {
    row.label = `entered load row ${request.lineNo}`;
  }
  return row;
}

export function analyseBatchText(text, options = {}) {
  const requests = parseBatchText(text, options);
  const evaluated = [];
  for (const request of requests) {
    if (request.kind === 'data') evaluated.push(evaluateDataRequest(request));
    else evaluated.push(evaluatePrecedentRequest(request, evaluated));
  }
  const rows = evaluated.map(tableRow);
  return {
    model: 'batch-what-if-analysis',
    schema: 'lattice.batch-what-if.1',
    lineCount: requests.length,
    dataRowCount: rows.filter(row => row.kind === 'data').length,
    precedentCount: rows.filter(row => row.kind === 'precedent').length,
    rows,
    maximumReflectionMagnitude: Math.max(...rows.map(row => row.reflectionMagnitude)),
    modelLimits: 'Deterministic per-row calculations on entered values and stored-row precedents. Not an instrument sweep, component-distribution study, measured RF evidence or a claim that any antenna was matched.',
    requiresMeasurementValidation: true
  };
}

export function serializeBatchCsv(analysis) {
  if (analysis?.model !== 'batch-what-if-analysis' || !Array.isArray(analysis.rows) || !analysis.rows.length) {
    throw new TypeError('A bounded generated batch analysis is required for CSV export.');
  }
  const header = 'row_kind,line_number,resistance_ohm,reactance_ohm,frequency_hz,reference_ohm,branch,series_component,shunt_component,matched_resistance_ohm,matched_reactance_ohm,gamma_real,gamma_imag,reflection_magnitude,vswr_or_infinite,return_loss_db_or_infinite_ideal';
  const component = componentOrNull => componentOrNull
    ? `${componentOrNull.type}_${componentOrNull.value}_${componentOrNull.unit}`
    : 'none';
  const finite = value => {
    if (!Number.isFinite(value)) throw new RangeError('Every numeric batch CSV export value must be finite.');
    return value;
  };
  const lines = analysis.rows.map(row => {
    const vswrCell = row.vswrValue === null ? 'infinite' : String(finite(row.vswrValue));
    const returnLossCell = row.returnLossDb === null ? 'infinite ideal' : String(finite(row.returnLossDb));
    if (row.reflectionMagnitude < 0 || row.reflectionMagnitude > 1) {
      throw new RangeError('Reflection magnitude must remain within bounded passive model limits.');
    }
    if (row.returnLossDb === null && row.reflectionMagnitude !== 0) {
      throw new RangeError('Infinite ideal return loss requires exact zero reflection.');
    }
    const cells = [
      row.kind, row.lineNo, finite(row.resistanceOhms), finite(row.reactanceOhms),
      finite(row.frequencyHz), finite(row.referenceOhms), row.branch,
      component(row.series), component(row.shunt),
      finite(row.matchedImpedanceOhms.re), finite(row.matchedImpedanceOhms.im),
      finite(row.reflectionCoefficient.re), finite(row.reflectionCoefficient.im),
      finite(row.reflectionMagnitude), vswrCell, returnLossCell
    ];
    return cells.join(',');
  });
  return header + '\n' + lines.join('\n') + '\n';
}

export function serializeBatchJson(analysis, meta = {}) {
  if (analysis?.model !== 'batch-what-if-analysis' || !Array.isArray(analysis.rows) || !analysis.rows.length) {
    throw new TypeError('A bounded generated batch analysis is required for JSON export.');
  }
  return JSON.stringify({
    schema: 'lattice.batch-what-if.1',
    analysis,
    rowSourceLines: analysis.rows.map(row => row.sourceText),
    requiresMeasurementValidation: true,
    notMeasured: true,
    ...meta
  }, null, 2);
}

export {MAX_ROWS, MAX_BYTES, SUPPORTED_BRANCH_NAMES};
