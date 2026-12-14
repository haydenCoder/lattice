import test from 'node:test';
import assert from 'node:assert/strict';
import {solveMatchingNetwork} from '../001-core/rf.mjs';
import {buildComponentPerturbationGrid} from './component-perturbation.mjs';

test('valid design frequency at the 300 GHz model ceiling still computes the nominal grid point',()=>{
 const load={re:20,im:-40},frequencyHz=300_000_000_000;
 const network=solveMatchingNetwork(load,frequencyHz,50);
 const grid=buildComponentPerturbationGrid(network,load,{designFrequencyHz:frequencyHz,referenceOhms:50});
 assert.equal(grid.rows.length,25);
 assert.ok(grid.rows.every(row=>row.frequencyHz===frequencyHz));
 assert.ok(grid.rows.every(row=>Number.isFinite(row.reflectionMagnitude)&&row.reflectionMagnitude<=1));
 assert.ok(Math.abs(grid.rows[12].inputImpedanceOhms.re-50)<1e-8);
 assert.ok(Math.abs(grid.rows[12].inputImpedanceOhms.im)<1e-8);
});
