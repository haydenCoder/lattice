import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync,existsSync} from 'node:fs';

test('the Pages allowlist publishes every linked component-perturbation asset and its source modules',()=>{
 const workflow=readFileSync(new URL('../../.github/workflows/deploy.yml',import.meta.url),'utf8');
 const page=readFileSync(new URL('../../component-perturbation.html',import.meta.url),'utf8');
 const main=readFileSync(new URL('../../index.html',import.meta.url),'utf8');
 assert.ok(workflow.includes('cp index.html style.css component-perturbation.html component-perturbation.css batch-what-if.html batch-what-if.css site/'),'feature HTML and CSS must be explicitly packaged');
 assert.ok(workflow.includes('cp -R samples spikes docs site/'),'the imported RF and perturbation modules plus evidence must remain packaged');
 assert.ok(main.includes('href="./component-perturbation.html"'));
 assert.ok(page.includes('href="./component-perturbation.css"'));
 assert.ok(page.includes('src="./spikes/002-component-sensitivity/component-perturbation-page.mjs"'));
 for(const asset of ['component-perturbation.html','component-perturbation.css'])assert.ok(existsSync(new URL('../../'+asset,import.meta.url)),asset);
 assert.match(page,/swipe|scroll.*table|table.*scroll/i,'small-screen users need an explicit path to the off-panel columns');
});
