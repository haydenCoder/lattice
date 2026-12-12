import test from 'node:test';
import assert from 'node:assert/strict';
import {solveMatchingNetworks,sampleNetworkFrequencyResponse} from './rf.mjs';

test('An inserted off-grid design frequency preserves strictly increasing plot order', () => {
 const load={re:100,im:0};
 const [network]=solveMatchingNetworks(load,100e6,50);
 const response=sampleNetworkFrequencyResponse(load,network,{startFrequencyHz:80e6,endFrequencyHz:120e6,sampleCount:40});
 const frequencies=response.points.map(point=>point.frequencyHz);
 assert.equal(response.points.length,41);
 assert.equal(frequencies.at(-1),120e6);
 for(let index=1;index<frequencies.length;index++)assert.ok(frequencies[index]>frequencies[index-1],{index,previous:frequencies[index-1],current:frequencies[index]});
});
