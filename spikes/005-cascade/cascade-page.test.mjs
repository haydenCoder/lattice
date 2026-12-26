import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {
  SMITH_CX, SMITH_CY, SMITH_RADIUS,
  candidateListWithCascade, solutionOptionLabel, renderSolutionOptions,
  cascadeSummaryEntries, networkComponentContext, stepTracePoints
} from './cascade-page.mjs';
import * as rf from '../001-core/rf.mjs';
import * as equivalence from '../004-equivalence/equivalence.mjs';
import * as cascadePage from './cascade-page.mjs';
import {solveMatchingNetworks} from '../001-core/rf.mjs';

class Element {
  constructor(tag = 'div', id = '') {
    this.tagName = tag; this.id = id; this.value = ''; this.textContent = '';
    this.children = []; this.hidden = false; this.disabled = false;
    this.style = {}; this.dataset = {}; this.attrs = {}; this.listeners = {};
  }
  appendChild(child) { this.children.push(child); return child; }
  replaceChildren(...children) { this.children = [...children]; }
  addEventListener(kind, handler) { this.listeners[kind] = handler; }
  setAttribute(key, value) { this.attrs[key] = String(value); }
}
function fakeSelect() { return new Element('select', 'solution'); }

test('the explicit cascade selector appends the cascade without disturbing single-section candidates', () => {
  const extreme = candidateListWithCascade({re: 5, im: 0}, 100_000_000, 50);
  assert.equal(extreme.candidates.length, 3);
  assert.equal(extreme.eligibility.eligible, true);
  assert.deepEqual(extreme.candidates.slice(0, 2), solveMatchingNetworks({re: 5, im: 0}, 100_000_000, 50));
  assert.equal(extreme.candidates[2].cascade, true);
  assert.equal(extreme.candidates[2].viewFromLoad.length, 4);
  const ordinary = candidateListWithCascade({re: 20, im: -40}, 100_000_000, 50);
  assert.equal(ordinary.candidates.length, 2);
  assert.equal(ordinary.eligibility.eligible, false);
  assert.equal(ordinary.candidates.some(candidate => candidate.cascade), false);
});

test('solution labels stay stable for single-section choices and name the cascade explicitly', () => {
  const extreme = candidateListWithCascade({re: 5, im: 0}, 100_000_000, 50).candidates;
  assert.deepEqual(extreme.map((candidate, index) => solutionOptionLabel(candidate, index)),
    ['Primary computed branch', 'Reactance-sign alternate', 'Two-section bounded cascade']);
  const ordinary = candidateListWithCascade({re: 20, im: -40}, 100_000_000, 50).candidates;
  assert.deepEqual(ordinary.map((candidate, index) => solutionOptionLabel(candidate, index)),
    ['Primary computed branch', 'Reactance-sign alternate']);
});

test('rendering the selector with a stub document builds one labeled option per candidate', () => {
  const select = fakeSelect();
  const extreme = candidateListWithCascade({re: 5, im: 0}, 100_000_000, 50).candidates;
  assert.equal(renderSolutionOptions({createElement: tag => new Element(tag)}, select, extreme), 3);
  assert.equal(select.children.length, 3);
  assert.deepEqual(select.children.map(option => option.value), ['0', '1', '2']);
  assert.equal(select.children[2].textContent, 'Two-section bounded cascade');
  const ordinary = candidateListWithCascade({re: 20, im: -40}, 100_000_000, 50).candidates;
  renderSolutionOptions({createElement: tag => new Element(tag)}, select, ordinary);
  assert.equal(select.children.length, 2);
  assert.equal(select.children[0].textContent, 'Primary computed branch');
  assert.throws(() => renderSolutionOptions({createElement: tag => new Element(tag)}, select, []), /candidate list/);
});

test('cascade summary rows name Rv, per-section components, both loaded Q values and the matched check', () => {
  const cascade = candidateListWithCascade({re: 5, im: 0}, 100_000_000, 50).candidates[2];
  const entries = cascadeSummaryEntries(cascade);
  const labels = entries.map(([label]) => label);
  for (const expected of [
    'Cascade intermediate resistance Rv', 'Single-section loaded Q without the cascade',
    'Section 1 (load to Rv) loaded Q', 'Section 1 series component', 'Section 1 shunt component',
    'Section 2 (Rv to Z0) loaded Q', 'Section 2 series component', 'Section 2 shunt component',
    'Overall matched impedance check'
  ]) assert.ok(labels.includes(expected), expected);
  const rvRow = entries.find(([label]) => label === 'Cascade intermediate resistance Rv');
  assert.match(rvRow[1], new RegExp(Math.sqrt(250).toPrecision(7).slice(0, 8)));
  assert.match(rvRow[1], /geometric mean/);
  const checkRow = entries.find(([label]) => label === 'Overall matched impedance check');
  assert.match(checkRow[1], /passed/);
  assert.match(checkRow[1], /50\.00000/);
  const componentRows = entries.filter(([label]) => label.endsWith('component'));
  assert.equal(componentRows.length, 4);
  for (const [, value] of componentRows) assert.match(value, /nH|pF/);
  assert.throws(() => cascadeSummaryEntries(solveMatchingNetworks({re: 5, im: 0}, 100_000_000, 50)[0]), /two-section cascade/);
});

test('the component context beside the response describes cascade sections or the single network', () => {
  const cascade = candidateListWithCascade({re: 5, im: 0}, 100_000_000, 50).candidates[2];
  const context = networkComponentContext(cascade);
  assert.match(context, /cascade section 1:.*capacitor/);
  assert.match(context, /cascade section 2:.*inductor/);
  const single = solveMatchingNetworks({re: 20, im: -40}, 100_000_000, 50)[0];
  assert.match(networkComponentContext(single), /series/);
  assert.equal(networkComponentContext({series: null, shunt: null}), 'No added matching components');
});

test('the page step trace renders four bounded trajectories ending at the matched reference', () => {
  const z0 = 50;
  for (const load of [{re: 5, im: 0}, {re: 500, im: 0}, {re: 5, im: -40}]) {
    const cascade = candidateListWithCascade(load, 100_000_000, z0).candidates[2];
    const traces = cascade.viewFromLoad.map(step => stepTracePoints(step, z0));
    assert.equal(traces.length, 4);
    for (const points of traces) {
      assert.equal(points.length, 65);
      for (const [x, y] of points) {
        assert.ok(Number.isFinite(x) && Number.isFinite(y));
        assert.ok(Math.hypot(x - SMITH_CX, y - SMITH_CY) <= SMITH_RADIUS + 1e-6, 'trace stays inside the chart');
      }
    }
    const [endX, endY] = traces[3][64];
    assert.ok(Math.abs(endX - SMITH_CX) < 0.02, `end x ${endX} centers the chart`);
    assert.ok(Math.abs(endY - SMITH_CY) < 0.02, `end y ${endY} centers the chart`);
  }
  assert.throws(() => stepTracePoints({kind: 'diagonal'}, 50), /series or shunt step/);
  assert.throws(() => stepTracePoints(candidateListWithCascade({re: 5, im: 0}, 100_000_000, 50).candidates[2].viewFromLoad[0], 50, 0), /segment count/);
  assert.throws(() => stepTracePoints(null, 50), /series or shunt step/);
});

test('the main bench wires the cascade selector, summary rows, step trace and exports', () => {
  const html = readFileSync(new URL('../../index.html', import.meta.url), 'utf8');
  assert.match(html, /spikes\/005-cascade\/cascade-page\.mjs/);
  assert.match(html, /candidateListWithCascade\(z,hz,z0\)/);
  assert.match(html, /renderSolutionOptions\(document,\$\('solution'\),candidates\)/);
  assert.match(html, /cascadeSummaryEntries\(result\)/);
  assert.match(html, /networkComponentContext\(current\.result\)/);
  assert.match(html, /stepTracePoints\(step,z0\)/);
  assert.match(html, /id="export-cascade-csv" disabled/);
  assert.match(html, /\$\('export-cascade-csv'\)\.addEventListener\('click'/);
  assert.match(html, /serializeCascadeCsv\(current\.result\)/);
  assert.match(html, /a\.download='lattice-cascade-components\.csv'/);
  assert.match(html, /lattice\.prototype\.9/);
  assert.match(html, /PROTOTYPE 0\.9/);
  assert.match(html, /not a built network/);
  assert.match(html, /Download cascade components CSV/);
});

test('every feature page carries the 0.9 release marker and the batch page stays intact', () => {
  for (const page of ['index.html', 'batch-what-if.html', 'component-perturbation.html']) {
    const html = readFileSync(new URL(`../../${page}`, import.meta.url), 'utf8');
    assert.match(html, /PROTOTYPE 0\.9/, page);
  }
  const workflow = readFileSync(new URL('../../.github/workflows/deploy.yml', import.meta.url), 'utf8');
  assert.ok(workflow.includes('cp -R samples spikes docs site/'), 'the cascade module ships through the existing spikes packaging');
});

// Full-page controller exercise through the established stub-document harness:
// the real index.html script runs with the real core, equivalence and cascade
// modules, so candidate selection, the four-step trajectory, exports and
// invalid-input retention are all wired paths, not assumed ones.
const html = readFileSync(new URL('../../index.html', import.meta.url), 'utf8');
const pageSource = html.match(/<script type="module">([\s\S]*?)<\/script>/)[1].replace(/^import[^\n]*\n/gm, '');

class PageElement {
  constructor(tagName) {
    this.tagName = tagName; this.children = []; this.dataset = {}; this.listeners = {};
    this.value = ''; this.hidden = false; this.disabled = false; this._textContent = '';
  }
  appendChild(child) { this.children.push(child); return child; }
  append(...children) { this.children.push(...children); }
  replaceChildren(...children) { this.children = [...children]; }
  setAttribute(name, value) { this[name] = String(value); }
  addEventListener(type, listener) { (this.listeners[type] ??= []).push(listener); }
  dispatchEvent(event) { for (const listener of this.listeners[event.type] ?? []) listener(event); }
  click() { this.dispatchEvent({type: 'click', target: this}); }
  get options() { return this.children.filter(child => child.tagName === 'option'); }
  get textContent() { return this._textContent + this.children.map(child => child.textContent).join(''); }
  set textContent(value) { this._textContent = String(value); this.children = []; }
}

function loadWiredPage() {
  const elements = {};
  for (const match of html.matchAll(/<[^>]+id="([^"]+)"[^>]*>/g)) {
    const element = new PageElement(match[0].match(/^<([^\s>]+)/)[1]);
    element.value = match[0].match(/\svalue="([^"]*)"/)?.[1] ?? '';
    element.hidden = /\shidden(?:\s|>)/.test(match[0]);
    element.disabled = /\sdisabled(?:\s|>)/.test(match[0]);
    elements[match[1]] = element;
  }
  const fakeDocument = {
    getElementById: id => elements[id],
    createElement: tag => new PageElement(tag),
    createElementNS: (_namespace, tag) => new PageElement(tag),
  };
  new Function(...Object.keys(rf), ...Object.keys(equivalence), ...Object.keys(cascadePage), 'document', pageSource)(
    ...Object.values(rf), ...Object.values(equivalence), ...Object.values(cascadePage), fakeDocument
  );
  return elements;
}

const matchingPaths = elements => elements.smith.children.filter(node => node.tagName === 'path' && String(node.class ?? '').includes('matching-line'));

test('the wired bench offers the cascade on an extreme load and draws its four-step trajectory', () => {
  const elements = loadWiredPage();
  elements.resistance.value = '5'; elements.reactance.value = '0';
  elements.calculate.click();
  assert.equal(elements.error.textContent, '');
  assert.deepEqual(elements.solution.options.map(option => option.textContent),
    ['Primary computed branch', 'Reactance-sign alternate', 'Two-section bounded cascade']);
  assert.equal(matchingPaths(elements).length, 2);
  elements.solution.value = '2';
  elements.solution.dispatchEvent({type: 'change', target: elements.solution});
  assert.match(elements.topology.textContent, /two-section bounded L cascade/);
  assert.equal(matchingPaths(elements).length, 4);
  assert.equal(elements['export-cascade-csv'].disabled, false);
  assert.match(elements['response-metrics'].textContent, /cascade section 1:.*capacitor/);
  assert.match(elements['response-metrics'].textContent, /cascade section 2:.*inductor/);
  const labels = elements.summary.children.map(row => row.textContent);
  assert.ok(labels.some(text => text.startsWith('Cascade intermediate resistance Rv')));
  assert.ok(labels.some(text => text.startsWith('Overall matched impedance check') && text.includes('passed')));
  // The nominal response still works for the four-step cascade.
  assert.equal(elements['response-panel'].hidden, false);
  assert.equal(elements['export-response-s1p'].disabled, false);
});

test('an invalid recalculation retains the accepted cascade; a valid ordinary load retires it', () => {
  const elements = loadWiredPage();
  elements.resistance.value = '5'; elements.reactance.value = '0';
  elements.calculate.click();
  elements.solution.value = '2';
  elements.solution.dispatchEvent({type: 'change', target: elements.solution});
  const cascadeTopology = elements.topology.textContent;
  elements['response-count'].value = '2';
  elements.calculate.click();
  assert.equal(elements.error.hidden, false);
  assert.match(elements.error.textContent, /integer from 3 to 201 points/);
  assert.equal(elements.topology.textContent, cascadeTopology);
  assert.deepEqual(elements.solution.options.map(option => option.textContent),
    ['Primary computed branch', 'Reactance-sign alternate', 'Two-section bounded cascade']);
  assert.equal(matchingPaths(elements).length, 4);
  // A valid low-Q load drops back to the two single-section candidates.
  elements['response-count'].value = '41';
  elements.resistance.value = '20'; elements.reactance.value = '-40';
  elements.calculate.click();
  assert.equal(elements.error.hidden, true);
  assert.deepEqual(elements.solution.options.map(option => option.textContent),
    ['Primary computed branch', 'Reactance-sign alternate']);
  assert.equal(elements['export-cascade-csv'].disabled, true);
  assert.equal(matchingPaths(elements).length, 2);
});
