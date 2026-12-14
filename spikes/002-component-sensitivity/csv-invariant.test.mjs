import test from 'node:test';
import assert from 'node:assert/strict';
import {solveMatchingNetworks} from '../001-core/rf.mjs';
import {buildComponentPerturbationGrid,serializeComponentPerturbationCsv} from './component-perturbation.mjs';

test('CSV rejects a claimed infinite ideal return loss when reflection is nonzero',()=>{
 const load={re:20,im:-40};
 const [network]=solveMatchingNetworks(load,100_000_000,50);
 const grid=buildComponentPerturbationGrid(network,load,{designFrequencyHz:100_000_000,referenceOhms:50});
 const original=JSON.stringify(grid);
 const row=grid.rows[0];
 assert.ok(row.reflectionMagnitude>0);
 assert.ok(Number.isFinite(row.returnLossDb));
 const invalid={...grid,rows:[{...row,returnLossDb:null}]};
 assert.throws(()=>serializeComponentPerturbationCsv(invalid),error=>/infinite ideal/i.test(error.message)&&/zero reflection/i.test(error.message));
 assert.equal(JSON.stringify(grid),original,'the rejected mutation must not change generated source data');
});
