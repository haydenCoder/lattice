import test from 'node:test';
import assert from 'node:assert/strict';
import * as rf from './rf.mjs';

function near(actual,expected,epsilon=1e-8){assert.ok(Math.abs(actual-expected)<epsilon,`${actual} != ${expected}`);}

test('the published worked load maps to the documented Smith point',()=>{
 const g=rf.gammaFromImpedance({re:20,im:-40},50);
 near(g.re,-0.08,0.01);near(g.im,-0.62,0.01);near(Math.hypot(g.re,g.im),0.62,0.01);
 const z=rf.impedanceFromGamma(g,50);near(z.re,20);near(z.im,-40);
});

test('matched, short, and open boundaries are explicit',()=>{
 near(Math.hypot(...Object.values(rf.gammaFromImpedance({re:50,im:0},50))),0);
 near(rf.vswr({re:0,im:0}),1);
 assert.equal(rf.vswr({re:-1,im:0}),Infinity);
 assert.throws(()=>rf.impedanceFromGamma({re:1,im:0},50),/open|infinite|finite/i);
 assert.throws(()=>rf.gammaFromImpedance({re:-1,im:5},50),/resist|passive|negative/i);
});

test('lossless L-network synthesis reproduces the published nominal inductors',()=>{
 const out=rf.solveLowPassL({re:20,im:-40},100_000_000,50);
 near(out.series.value,24.7e-9,0.1e-9);near(out.shunt.value,65.0e-9,0.1e-9);
 assert.equal(out.series.type,'inductor');assert.equal(out.shunt.type,'inductor');
 near(Math.hypot(out.matchedGamma.re,out.matchedGamma.im),0,1e-9);near(out.finalImpedance.re,50);near(out.finalImpedance.im,0);
});

test('L-networks with series capacitors are computed correctly',()=>{
 const out=rf.solveLowPassL({re:20,im:-10},100_000_000,50);
 assert.equal(out.series.type,'capacitor');assert.ok(out.series.value>0);near(Math.hypot(out.matchedGamma.re,out.matchedGamma.im),0,1e-9);
});

test('unsupported topology cases fail rather than claim a match',()=>{
 assert.throws(()=>rf.solveLowPassL({re:75,im:0},100_000_000,50),/topology|cannot|unsupported/i);
});

test('S1P files accept unit, comment, RI/MA/DB and degree handling under contracts',()=>{
 const rows=rf.parseS1P('! fixture\n# GHZ S RI R 50\n0.1 0.1 -0.05\n');
 assert.equal(rows.points.length,1);near(rows.points[0].frequencyHz,100000000);near(rows.points[0].gamma.re,.1);near(rows.points[0].gamma.im,-.05);
 const ma=rf.parseS1P('# MHz S MA R 75\n145.5 0.5 90\n').points[0].gamma;
 near(ma.re,0);near(ma.im,.5);
 const db=rf.parseS1P('# MHz S DB R 50\n1 -20 90\n').points[0].gamma;near(db.re,0);near(db.im,.1);
});

test('S1P rejects wrong port width, nonfinite values and non-passive reflection magnitudes',()=>{
 assert.throws(()=>rf.parseS1P('# MHz S RI R 50\n1 1 0 2\n'),/width|columns|point|tokens/i);
 assert.throws(()=>rf.parseS1P('# MHz S MA R 50\n1 1.1 0\n'),/passive|magnitude|reflection/i);
 assert.throws(()=>rf.parseS1P('# MHz S RI R 50\n1 NaN 0\n'),/finite|number/i);
});

test('admittance transforms preserve conductance through the ideal shunt matching step',()=>{
 const out=rf.solveLowPassL({re:20,im:-40},100_000_000,50);
 const y=rf.admittanceFromImpedance(out.afterSeries);
 const roundTrip=rf.impedanceFromAdmittance(y);
 near(roundTrip.re,out.afterSeries.re);near(roundTrip.im,out.afterSeries.im);
 for(const fraction of [0,.25,.5,.75,1]){
  const z=rf.impedanceFromAdmittance({re:y.re,im:y.im-out.shunt.susceptance*fraction});
  near(rf.admittanceFromImpedance(z).re,y.re);
 }
 const end=rf.impedanceFromAdmittance({re:y.re,im:y.im-out.shunt.susceptance});
 near(end.re,50);near(end.im,0);
 assert.throws(()=>rf.admittanceFromImpedance({re:0,im:0}),/finite|zero|open/);
});
