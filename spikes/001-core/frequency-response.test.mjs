import test from 'node:test';
import assert from 'node:assert/strict';
import {solveMatchingNetworks, sampleNetworkFrequencyResponse} from './rf.mjs';

const options = {startFrequencyHz: 80e6, endFrequencyHz: 120e6, sampleCount: 41};

test('The selected low-resistance L-network matches at 100 MHz and its ideal components vary correctly off frequency', () => {
 const load = {re: 20, im: -40};
 const [network] = solveMatchingNetworks(load, 100e6, 50);
 const response = sampleNetworkFrequencyResponse(load, network, options);
 assert.equal(response.points.length, 41);
 assert.equal(response.points[0].frequencyHz, 80e6);
 assert.equal(response.points.at(-1).frequencyHz, 120e6);
 assert.equal(response.points[20].frequencyHz, 100e6);
 const centre = response.points[20];
 assert.ok(Math.abs(centre.inputImpedanceOhms.re - 50) < 1e-9);
 assert.ok(Math.abs(centre.inputImpedanceOhms.im) < 1e-9);
 assert.ok(centre.reflectionMagnitude < 1e-9);
 assert.ok(response.points[0].reflectionMagnitude > 1e-5);
 assert.ok(response.points.at(-1).reflectionMagnitude > 1e-5);
 assert.equal(response.model, 'nominal-ideal-network-frequency-response');
 assert.equal(response.loadModel, 'frequency-independent-complex-load');
	assert.equal(response.referenceOhms, 50);
});

test('Both selected alternative networks follow their shunt/series placement and a series-only case scales as 2 pi f L', () => {
 const load = {re: 100, im: 0};
 const networks = solveMatchingNetworks(load, 100e6, 50);
 for (const network of networks) {
  const response = sampleNetworkFrequencyResponse(load, network, options);
  const centre = response.points.find(point=>point.frequencyHz===100e6);
  assert.ok(centre.reflectionMagnitude < 1e-9);
  assert.ok(response.points[0].reflectionMagnitude > 1e-5);
 }
 const cancellationLoad = {re: 50, im: -25};
 const [cancellation] = solveMatchingNetworks(cancellationLoad, 100e6, 50);
 const response = sampleNetworkFrequencyResponse(cancellationLoad, cancellation, options);
 const first = response.points[0].inputImpedanceOhms;
 assert.ok(Math.abs(first.re - 50) < 1e-10);
 assert.ok(Math.abs(first.im - (cancellationLoad.im + 2*Math.PI*80e6*cancellation.series.value)) < 1e-10);
});

test('Frequency responses are bounded, include an off-grid design point, and preserve an exact existing match', () => {
 const exactLoad = {re: 50, im: 0};
 const [exact] = solveMatchingNetworks(exactLoad, 100e6, 50);
 const result = sampleNetworkFrequencyResponse(exactLoad, exact, {...options, sampleCount: 40});
 assert.equal(result.requestedRegularSampleCount, 40);
 assert.equal(result.points.length, 41);
 assert.ok(result.points.some(point=>point.frequencyHz===100e6));
 assert.ok(result.points.every(point=>point.reflectionMagnitude===0));
 assert.ok(result.points.every(point=>point.returnLossDb===null));
 const [network] = solveMatchingNetworks({re:20,im:-40},100e6,50);
 for (const invalid of [
  {...options,sampleCount:2}, {...options,sampleCount:202}, {...options,sampleCount:41.5},
  {...options,startFrequencyHz:0}, {...options,startFrequencyHz:130e6},
  {...options,endFrequencyHz:70e6}, {...options,designFrequencyHz:130e6}
 ]) assert.throws(()=>sampleNetworkFrequencyResponse({re:20,im:-40},network,invalid),RangeError);
});
