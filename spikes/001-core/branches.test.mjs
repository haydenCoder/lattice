import test from 'node:test';
import assert from 'node:assert/strict';
import * as rf from './rf.mjs';
function near(a,b,e=1e-8){assert.ok(Math.abs(a-b)<e,`${a} != ${b}`);}
function xOf(c,f){return !c?0:c.type==='inductor'?2*Math.PI*f*c.value:-1/(2*Math.PI*f*c.value);}
function bOf(c,f){return !c?0:c.type==='capacitor'?2*Math.PI*f*c.value:-1/(2*Math.PI*f*c.value);}
function exactMatch(out){near(out.finalImpedance.re,50);near(out.finalImpedance.im,0);near(Math.hypot(out.matchedGamma.re,out.matchedGamma.im),0,1e-9);}

test('low-resistance alternate branch is validated by the literal reference-input node equation',()=>{
 assert.equal(typeof rf.solveMatchingNetworks,'function');
 const z={re:20,im:-40},f=100_000_000,z0=50;
 const candidates=rf.solveMatchingNetworks(z,f,z0);
 assert.equal(candidates.length,2);
 const preferred=rf.solveMatchingNetwork(z,f,z0);
 near(candidates[0].series.value,preferred.series.value);
 const alternate=candidates[1];
 assert.equal(alternate.shunt.type,'capacitor');
 assert.ok(alternate.shunt.placement.includes('reference input'));
 assert.equal(alternate.series.type,'inductor');
 const expectedX=Math.sqrt(z.re*z0-z.re*z.re)-z.im;
 near(alternate.series.value,expectedX/(2*Math.PI*f));
 const after={re:z.re,im:z.im+xOf(alternate.series,f)};
 const y=rf.admittanceFromImpedance(after);
 const actual=rf.impedanceFromAdmittance({re:y.re,im:y.im+bOf(alternate.shunt,f)});
 near(actual.re,50);near(actual.im,0);
 exactMatch(alternate);
 assert.deepEqual(alternate.viewFromLoad.map(s=>s.kind),['series','shunt']);
});

test('high-resistance alternate branch computes the opposite reactance signs with a load-side shunt',()=>{
 assert.equal(typeof rf.solveMatchingNetworks,'function');
 const z={re:100,im:0},f=100_000_000;
 const alternate=rf.solveMatchingNetworks(z,f,50)[1];
 assert.equal(alternate.shunt.type,'inductor');
 assert.equal(alternate.series.type,'capacitor');
 assert.ok(alternate.shunt.placement.includes('load side'));
 assert.ok(alternate.series.reactanceOhms<0);
 const y=rf.admittanceFromImpedance(z);
 const after=rf.impedanceFromAdmittance({re:y.re,im:y.im+bOf(alternate.shunt,f)});
 const actual={re:after.re,im:after.im+xOf(alternate.series,f)};
 near(actual.re,50);near(actual.im,0);
 exactMatch(alternate);
 assert.deepEqual(alternate.viewFromLoad.map(s=>s.kind),['shunt','series']);
});

test('already matched and reactive reference-Z0 loads produce only their necessary single solution',()=>{
 assert.equal(typeof rf.solveMatchingNetworks,'function');
 const matched=rf.solveMatchingNetworks({re:50,im:0},100_000_000,50);
 const reactive=rf.solveMatchingNetworks({re:50,im:-25},100_000_000,50);
 assert.equal(matched.length,1);
 assert.equal(matched[0].alreadyMatched,true);
 assert.equal(matched[0].viewFromLoad.length,0);
 assert.equal(reactive.length,1);
 assert.equal(reactive[0].shunt,null);
 assert.deepEqual(reactive[0].viewFromLoad.map(s=>s.kind),['series']);
 exactMatch(reactive[0]);
});
