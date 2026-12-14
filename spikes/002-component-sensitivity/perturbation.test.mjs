import test from 'node:test';
import assert from 'node:assert/strict';
import {solveMatchingNetworks} from '../001-core/rf.mjs';
import {analyseComponentPerturbation} from './component-perturbation.mjs';

test('series-inductor perturbation changes input reactance without changing the fixed load',()=>{
 const load={re:50,im:-40};
 const [network]=solveMatchingNetworks(load,100_000_000,50);
 assert.equal(network.shunt,null,'this test uses a series-only nominal network');
 assert.equal(network.series.type,'inductor','this capacitive nominal load needs positive series inductive reactance');
 assert.ok(Math.abs(network.series.value*2*Math.PI*100_000_000-40)<1e-8);
 const before=JSON.stringify(network);
 const result=analyseComponentPerturbation(load,network,{seriesFactor:1.10,shuntFactor:1,designFrequencyHz:100_000_000,referenceOhms:50});
 assert.ok(Math.abs(result.inputImpedanceOhms.re-50)<1e-9);
 assert.ok(Math.abs(result.inputImpedanceOhms.im-4)<1e-9,JSON.stringify(result.inputImpedanceOhms));
 assert.ok(Math.abs(result.reflectionMagnitude)<1);
 assert.equal(result.seriesFactor,1.1);
 assert.equal(result.shuntFactor,1);
 assert.ok(Math.abs(result.perturbedComponents.series.value-network.series.value*1.10)<1e-20);
 assert.equal(result.perturbedComponents.series.type,'inductor');
 assert.equal(result.requiresMeasurementValidation,true);
 assert.equal(result.model,'nominal-component-perturbation');
 assert.match(result.limitations,/not manufacturing tolerance or measured RF/);
 assert.equal(JSON.stringify(network),before);
 assert.deepEqual(load,{re:50,im:-40});
});
