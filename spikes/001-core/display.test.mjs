import {readFileSync} from 'node:fs';
import test from 'node:test';
import assert from 'node:assert/strict';
import {gammaFromImpedance, returnLossDb, vswr, solveMatchingNetwork} from './rf.mjs';

// Evaluate the same load-summary expression that renders the real page.
const html = readFileSync(new URL('../../index.html', import.meta.url), 'utf8');
const start=html.indexOf('for(const [k,v] of [[');
const end=html.indexOf('])textRow(k,v);',start);
const expression=start<0||end<start?null:html.slice(start+'for(const [k,v] of '.length,end+1);
function resultRows() {
  assert.ok(expression, 'The real load-summary rows remain identifiable.');
  const z={re:100,im:0}, z0=50, frequencyHz=100_000_000;
  const gamma=gammaFromImpedance(z,z0);
  const result=solveMatchingNetwork(z,frequencyHz,z0);
  return Function('z','gamma','returnLossDb','vswr','result','componentText','return '+expression)(
    z,gamma,returnLossDb,vswr,result,c=>'nominal'
  );
}

test('load VSWR is explicitly pre-match and has bounded display precision',()=>{
  const row=resultRows().find(([label])=>label.toLowerCase().includes('vswr'));
  assert.ok(row,'A VSWR result is present.');
  assert.deepEqual(row,['Load VSWR before matching','2.0000']);
});
