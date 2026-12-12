import assert from 'node:assert/strict';
import {mkdir,writeFile} from 'node:fs/promises';
import {solveMatchingNetwork} from './rf.mjs';

// Analytic worked-example values, not network-analyzer captures or certificates of antenna match.
const lowSample='! Synthetic analytical 20 - j40 ohm worked example; no VNA capture\n# MHz S RI R 50\n100 -0.07692307692307693 -0.6153846153846153\n';
const highSample='! Synthetic analytical 100 + j0 ohm worked example; no VNA capture\n# MHz S RI R 50\n100 0.3333333333333333 0\n';
const lowLoad={re:20,im:-40},highLoad={re:100,im:0};
const low=solveMatchingNetwork(lowLoad,100_000_000,50);
const high=solveMatchingNetwork(highLoad,100_000_000,50);
function near(actual,expected,epsilon=1e-8){assert.ok(Number.isFinite(actual)&&Math.abs(actual-expected)<epsilon,`${actual} != ${expected}`);}
for(const result of [low,high]){
 near(result.finalImpedance.re,50);near(result.finalImpedance.im,0);
 near(Math.hypot(result.matchedGamma.re,result.matchedGamma.im),0,1e-9);
}
assert.deepEqual(low.viewFromLoad.map(step=>step.kind),['series','shunt']);
assert.deepEqual(high.viewFromLoad.map(step=>step.kind),['shunt','series']);
console.log(JSON.stringify({
 source:'Analytic worked loads; no VNA capture or RF hardware read',
 lowResistance:{loadOhms:lowLoad,seriesInductorNH:low.series.value*1e9,shuntInductorNH:low.shunt.value*1e9,shuntPlacement:low.shunt.placement,viewFromLoad:low.viewFromLoad.map(step=>step.kind),finalImpedance:low.finalImpedance,matchedGammaMagnitude:Math.hypot(low.matchedGamma.re,low.matchedGamma.im)},
 highResistance:{loadOhms:highLoad,seriesInductorNH:high.series.value*1e9,shuntCapacitorPF:high.shunt.value*1e12,shuntPlacement:high.shunt.placement,viewFromLoad:high.viewFromLoad.map(step=>step.kind),finalImpedance:high.finalImpedance,matchedGammaMagnitude:Math.hypot(high.matchedGamma.re,high.matchedGamma.im)},
 idealLossless:true
},null,2));
for(const [name,sample] of [['worked-example.s1p',lowSample],['high-resistance-example.s1p',highSample]]){
 const url=new URL(`../../samples/${name}`,import.meta.url);
 await mkdir(new URL('./',url),{recursive:true});
 await writeFile(url,sample,'utf8');
}
