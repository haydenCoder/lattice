import test from 'node:test';
import assert from 'node:assert/strict';
import * as rf from './rf.mjs';

function near(actual,expected,epsilon=1e-8){assert.ok(Number.isFinite(actual)&&Math.abs(actual-expected)<epsilon,`${actual} != ${expected}`);}
function finiteComplex(z){assert.ok(Number.isFinite(z.re)&&Number.isFinite(z.im),`not finite: ${JSON.stringify(z)}`);}
function seriesReactance(component,frequencyHz){
 const omega=2*Math.PI*frequencyHz;
 return component.type==='inductor'?omega*component.value:-1/(omega*component.value);
}
function shuntSusceptance(component,frequencyHz){
 const omega=2*Math.PI*frequencyHz;
 return component.type==='capacitor'?omega*component.value:-1/(omega*component.value);
}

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

test('low-resistance matching uses a reference-input shunt and satisfies the literal input-node equation',()=>{
 const z={re:20,im:-40},frequencyHz=100_000_000;
 const out=rf.solveLowPassL(z,frequencyHz,50);
 assert.equal(out.shunt.placement,'shunt at the reference input (source side)');
 assert.deepEqual(out.viewFromLoad.map(step=>step.kind),['series','shunt']);
 const seriesX=seriesReactance(out.series,frequencyHz);
 const afterSeries={re:z.re,im:z.im+seriesX};
 finiteComplex(afterSeries);near(seriesX,out.series.reactanceOhms);
 const yBefore=rf.admittanceFromImpedance(afterSeries);
 // Reference port node: Yinput = 1 / (Zload + jXseries) + jBshunt.
 const addedB=shuntSusceptance(out.shunt,frequencyHz);
 const yInput={re:yBefore.re,im:yBefore.im+addedB};
 const zInput=rf.impedanceFromAdmittance(yInput);
 finiteComplex(zInput);near(addedB,out.viewFromLoad[1].susceptanceChange);
 near(zInput.re,50);near(zInput.im,0);
 near(out.finalImpedance.re,zInput.re);near(out.finalImpedance.im,zInput.im);
});

test('resistance above Z0 matches through a load-side shunt followed by series reactance toward the reference',()=>{
 const z={re:100,im:0},frequencyHz=100_000_000;
 const out=rf.solveMatchingNetwork(z,frequencyHz,50);
 assert.equal(out.alreadyMatched,false);
 assert.equal(out.shunt.placement,'shunt across the load (load side)');
 assert.deepEqual(out.viewFromLoad.map(step=>step.kind),['shunt','series']);
 assert.equal(out.series.type,'inductor');assert.equal(out.shunt.type,'capacitor');
 near(out.series.value,79.5774715e-9,1e-16);near(out.shunt.value,15.9154943e-12,1e-19);
 near(out.series.reactanceOhms,50);near(out.shunt.susceptanceChange,.01);
 const yLoad=rf.admittanceFromImpedance(z);
 // Load node: Yshunted = 1 / Zload + jBshunt; the input then adds jXseries.
 const yShunted={re:yLoad.re,im:yLoad.im+shuntSusceptance(out.shunt,frequencyHz)};
 const afterShunt=rf.impedanceFromAdmittance(yShunted);
 finiteComplex(afterShunt);near(afterShunt.re,50);near(afterShunt.im,-50);
 const zInput={re:afterShunt.re,im:afterShunt.im+seriesReactance(out.series,frequencyHz)};
 finiteComplex(zInput);near(zInput.re,50);near(zInput.im,0);
 near(out.intermediateImpedance.re,afterShunt.re);near(out.intermediateImpedance.im,afterShunt.im);
 near(out.finalImpedance.re,zInput.re);near(out.finalImpedance.im,zInput.im);
 finiteComplex(out.initialGamma);finiteComplex(out.matchedGamma);
 assert.equal(Object.hasOwn(out,'afterSeries'),false);
});

test('a reactive high-resistance load uses its actual shunt-node conductance in the literal node equation',()=>{
 const z={re:60,im:-200},frequencyHz=100_000_000;
 const out=rf.solveMatchingNetwork(z,frequencyHz,50);
 assert.equal(out.shunt.type,'capacitor');assert.ok(out.shunt.susceptanceChange>0);
 assert.deepEqual(out.viewFromLoad.map(step=>step.kind),['shunt','series']);
 // Parallel load-side shunt: a=R/(R^2+X^2)=Re(1/Z), not 1/R for X!=0.
 const yLoad=rf.admittanceFromImpedance(z);
 const yShunted={re:yLoad.re,im:yLoad.im+shuntSusceptance(out.shunt,frequencyHz)};
 const afterShunt=rf.impedanceFromAdmittance(yShunted);finiteComplex(afterShunt);
 const zInput={re:afterShunt.re,im:afterShunt.im+seriesReactance(out.series,frequencyHz)};
 finiteComplex(zInput);near(zInput.re,50);near(zInput.im,0);
 near(out.finalImpedance.re,zInput.re);near(out.finalImpedance.im,zInput.im);
});

test('R equal to Z0 with reactance needs only series-reactance cancellation',()=>{
 const z={re:50,im:-25},frequencyHz=100_000_000;
 const out=rf.solveMatchingNetwork(z,frequencyHz,50);
 assert.equal(out.alreadyMatched,false);assert.equal(out.shunt,null);
 assert.equal(out.series.type,'inductor');assert.deepEqual(out.viewFromLoad.map(step=>step.kind),['series']);
 const zInput={re:z.re,im:z.im+seriesReactance(out.series,frequencyHz)};
 finiteComplex(zInput);near(out.series.reactanceOhms,25);near(zInput.re,50);near(zInput.im,0);
 near(out.finalImpedance.re,50);near(out.finalImpedance.im,0);
 near(out.intermediateImpedance.re,out.finalImpedance.re);near(out.intermediateImpedance.im,out.finalImpedance.im);
});

test('nonzero reactance at R equal to Z0 always retains its sole cancellation component',()=>{
 const out=rf.solveMatchingNetwork({re:50,im:-1e-16},100_000_000,50);
 assert.ok(out.series);assert.equal(out.series.type,'inductor');assert.equal(out.shunt,null);
 assert.equal(out.alreadyMatched,false);assert.equal(out.viewFromLoad.length,1);
 near(out.series.reactanceOhms,1e-16,1e-30);near(out.finalImpedance.im,0,1e-30);
});

test('an exactly matched load remains already matched with an empty ordered path',()=>{
 const out=rf.solveMatchingNetwork({re:50,im:0},100_000_000,50);
 assert.equal(out.alreadyMatched,true);assert.equal(out.series,null);assert.equal(out.shunt,null);
 assert.deepEqual(out.viewFromLoad,[]);
 near(out.intermediateImpedance.re,50);near(out.intermediateImpedance.im,0);
 finiteComplex(out.initialGamma);finiteComplex(out.matchedGamma);finiteComplex(out.finalImpedance);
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
