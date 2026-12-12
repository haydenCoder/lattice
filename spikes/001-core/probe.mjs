import {mkdir,writeFile} from 'node:fs/promises';
import {gammaFromImpedance,solveLowPassL} from './rf.mjs';

// Analytic worked-example value, not a network-analyzer capture or a certificate of antenna match.
const sample='! Synthetic analytical 20 - j40 ohm worked example; no VNA capture\n# MHz S RI R 50\n100 -0.07692307692307693 -0.6153846153846153\n';
const result=solveLowPassL({re:20,im:-40},100_000_000,50);
console.log(JSON.stringify({source:'Analytic published worked load',initialGamma:gammaFromImpedance({re:20,im:-40},50),seriesInductorNH:result.series.value*1e9,shuntInductorNH:result.shunt.value*1e9,finalImpedance:result.finalImpedance,idealLossless:true},null,2));
const url=new URL('../../samples/worked-example.s1p',import.meta.url);
await mkdir(new URL('./',url),{recursive:true});
await writeFile(url,sample,'utf8');
