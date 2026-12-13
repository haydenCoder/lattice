import test from 'node:test';
import assert from 'node:assert/strict';
import {solveMatchingNetworks,sampleNetworkFrequencyResponse,serializeS1PResponse,parseS1P,impedanceFromGamma} from './rf.mjs';

test('calculated selected-network input-plane response exports every frequency, gamma and impedance',()=>{
 const load={re:20,im:-40};
 const [network]=solveMatchingNetworks(load,100e6,50);
 const response=sampleNetworkFrequencyResponse(load,network,{startFrequencyHz:80e6,endFrequencyHz:120e6,sampleCount:41});
 const text=serializeS1PResponse(response,{networkLabel:'Ideal low-pass test network'});
 assert.ok(text.includes('# HZ S RI R 50'));
 assert.ok(text.toUpperCase().includes('NOT MEASURED'));
 const parsed=parseS1P(text);
 assert.equal(parsed.points.length,response.points.length);
 for(let index=0;index<parsed.points.length;index++){
  assert.ok(Math.abs(parsed.points[index].frequencyHz-response.points[index].frequencyHz)<1e-6);
  const expectedGamma=response.points[index].reflectionCoefficient;
  assert.ok(Math.abs(parsed.points[index].gamma.re-expectedGamma.re)<1e-12,`gamma real at point ${index}`);
  assert.ok(Math.abs(parsed.points[index].gamma.im-expectedGamma.im)<1e-12,`gamma imaginary at point ${index}`);
  const expectedImpedance=response.points[index].inputImpedanceOhms;
  const recovered=impedanceFromGamma(parsed.points[index].gamma,parsed.referenceOhms);
  assert.ok(Math.abs(recovered.re-expectedImpedance.re)<1e-8,`network input resistance at point ${index}`);
  assert.ok(Math.abs(recovered.im-expectedImpedance.im)<1e-8,`network input reactance at point ${index}`);
 }
});

function responseFor(load={re:20,im:-40}){
 const [network]=solveMatchingNetworks(load,100e6,50);
 return sampleNetworkFrequencyResponse(load,network,{startFrequencyHz:80e6,endFrequencyHz:120e6,sampleCount:41});
}

// Existing-contract regressions: these cases were green before the new serializer fixes.
test('an exact match exports bounded finite RI gamma without Infinity or NaN tokens',()=>{
 const response=responseFor({re:50,im:0});
 assert.ok(response.points.every(point=>point.returnLossDb===null));
 const text=serializeS1PResponse(response,{networkLabel:'Exact computed match'});
 assert.doesNotMatch(text,/\b(?:Infinity|NaN)\b/);
 const parsed=parseS1P(text);
 assert.equal(parsed.points.length,response.points.length);
 for(const point of parsed.points){
  assert.ok(Number.isFinite(point.gamma.re)&&Number.isFinite(point.gamma.im));
  assert.equal(point.gamma.re,0);
  assert.equal(point.gamma.im,0);
 }
});

test('invalid labels, line breaks and non-ASCII optional comments are rejected',()=>{
 const response=responseFor();
 for(const networkLabel of ['', '   ','line\nbreak','line\rbreak','tab\tlabel',('snowman '+String.fromCodePoint(0x2603)),'x'.repeat(161)]){
  assert.throws(()=>serializeS1PResponse(response,{networkLabel}),/label|ASCII|line breaks/i);
 }
 assert.equal(typeof serializeS1PResponse(response,{networkLabel:'x'.repeat(160)}),'string');
});

test('empty responses, non-finite exported values and invalid references are rejected',()=>{
 const response=responseFor();
 const original=response.points[0];
 assert.throws(()=>serializeS1PResponse({...response,points:[]}),/nonempty/i);
 for(const points of [
  [{...original,frequencyHz:NaN}],
  [{...original,frequencyHz:Infinity}],
  [{...original,reflectionCoefficient:{re:NaN,im:0}}],
  [{...original,reflectionCoefficient:{re:0,im:Infinity}}],
  [{...original,gamma:{re:0,im:0},reflectionCoefficient:undefined}]
 ])assert.throws(()=>serializeS1PResponse({...response,points}),/finite|reflection/i);
 for(const referenceOhms of [0,-50,NaN,Infinity,'50']){
  assert.throws(()=>serializeS1PResponse({...response,referenceOhms}),/reference.*finite.*positive/i);
 }
});

test('multiple exported points retain the calculated response ordering',()=>{
 const response=responseFor();
 const points=[response.points[0],response.points[20],response.points.at(-1)];
 const parsed=parseS1P(serializeS1PResponse({...response,points},{networkLabel:'Ordered subset'}));
 assert.deepEqual(parsed.points.map(point=>point.frequencyHz),points.map(point=>point.frequencyHz));
 assert.deepEqual(parsed.points.map(point=>point.gamma),points.map(point=>point.reflectionCoefficient));
});

// New requirements: the following assertions identify real baseline gaps when run RED.
test('comments identify input-plane S11 for the fixed original load network design, never a measurement',()=>{
 const text=serializeS1PResponse(responseFor(),{networkLabel:'Primary ideal network'});
 assert.match(text,/CALCULATED IDEAL LOSSLESS SELECTED-NETWORK INPUT-PLANE S11/);
 assert.match(text,/FIXED ORIGINAL COMPLEX LOAD NETWORK DESIGN/);
 assert.match(text,/NOT MEASURED/);
 assert.match(text,/NOT VNA EVIDENCE/);
 assert.match(text,/^! requiresMeasurementValidation: true;/m,'S1P must explicitly carry the validation-required machine-readable comment');
 assert.ok(text.split('\n').every(line=>[...line].every(character=>{
  const code=character.codePointAt(0);return code>=32&&code<=126;
 })));
});

test('every reflection magnitude greater than one is rejected, including values inside the parser tolerance',()=>{
 const response=responseFor();
 const point={...response.points[0],reflectionCoefficient:{re:1+5e-13,im:0}};
 assert.throws(()=>serializeS1PResponse({...response,points:[point]}),/bounded passive S11/i);
});
