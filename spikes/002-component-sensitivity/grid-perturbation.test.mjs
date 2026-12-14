import test from 'node:test';
import assert from 'node:assert/strict';
import {solveMatchingNetworks,solveMatchingNetwork} from '../001-core/rf.mjs';
import {buildComponentPerturbationGrid,serializeComponentPerturbationCsv} from './component-perturbation.mjs';

test('bounded grid preserves original factor ordering and evaluates the nominal center',()=>{
 const load={re:20,im:-40};
 const [network]=solveMatchingNetworks(load,100_000_000,50);
 const before=JSON.stringify(network);
 const grid=buildComponentPerturbationGrid(network,load,{designFrequencyHz:100_000_000,referenceOhms:50});
 assert.equal(grid.model,'nominal-component-perturbation-grid');
 assert.equal(grid.rows.length,25);
 assert.deepEqual(grid.seriesFactors,[0.9,0.95,1,1.05,1.1]);
 assert.deepEqual(grid.shuntFactors,[0.9,0.95,1,1.05,1.1]);
 assert.deepEqual(grid.sourceLoadPoint,load);
 assert.ok(grid.rows.every(row=>row.frequencyHz===100_000_000));
 assert.ok(grid.rows.every(row=>row.reflectionMagnitude>=0&&row.reflectionMagnitude<=1));
 const center=grid.rows[12];
 assert.equal(center.seriesFactor,1);
 assert.equal(center.shuntFactor,1);
 assert.ok(Math.abs(center.inputImpedanceOhms.re-50)<1e-8);
 assert.ok(Math.abs(center.inputImpedanceOhms.im)<1e-8,JSON.stringify(center.inputImpedanceOhms));
 assert.equal(JSON.stringify(network),before);
 const csv=serializeComponentPerturbationCsv(grid);
 const lines=csv.trimEnd().split('\n');
 assert.equal(lines.length,26);
 assert.equal(lines[0],'frequency_hz,series_factor,shunt_factor,input_resistance_ohm,input_reactance_ohm,gamma_real,gamma_imag,reflection_magnitude,return_loss_db_or_infinite_ideal,exact_computed_match');
 assert.equal(lines.length-1,grid.rows.length);
 const middle=lines[13].split(',');
 assert.equal(Number(middle[1]),1);
 assert.equal(Number(middle[2]),1);
 assert.ok(middle.every(field=>field!==''));
 assert.equal(grid.rows.every(row=>Number.isFinite(row.inputImpedanceOhms.re)),true);
});

test('already matched grids emit finite zero reflection and explicit infinite ideal loss',()=>{
 const load={re:50,im:0};
 const network=solveMatchingNetwork(load,100_000_000,50);
 const grid=buildComponentPerturbationGrid(network,load);
 assert.ok(grid.rows.every(row=>row.reflectionMagnitude===0));
 assert.ok(grid.rows.every(row=>row.returnLossDb===null));
 const lines=serializeComponentPerturbationCsv(grid).trimEnd().split('\n');
 assert.ok(lines.slice(1).every(line=>line.endsWith('infinite ideal,true')));
 assert.ok(!serializeComponentPerturbationCsv(grid).includes('NaN'));
});

test('bounded grid rejects invalid factors and serializer rejects a missing grid',()=>{
 const load={re:20,im:-40};
 const [network]=solveMatchingNetworks(load,100_000_000,50);
 for(const seriesFactors of [[0.89],[1.11],['1.05'],[NaN],[]]){
  assert.throws(()=>buildComponentPerturbationGrid(network,load,{seriesFactors}));
 }
 assert.throws(()=>buildComponentPerturbationGrid(network,load,{shuntFactors:Array(12).fill(1)}));
 assert.throws(()=>serializeComponentPerturbationCsv(null));
});
