import {readFileSync} from 'node:fs';
import test from 'node:test';
import assert from 'node:assert/strict';

const html=readFileSync(new URL('../../index.html',import.meta.url),'utf8');

test('the real page has a specifically named S1P export disabled beside the response CSV control',()=>{
 const csv=html.indexOf('id="export-response-csv"');
 const s1p=html.indexOf('id="export-response-s1p"');
 assert.ok(csv>=0,'Existing response CSV control remains present.');
 assert.ok(s1p>csv,'Calculated response S1P control follows the CSV control.');
 const tag=html.slice(html.lastIndexOf('<button',s1p),html.indexOf('>',s1p)+1);
 assert.match(tag,/\sdisabled(?:\s|>)/);
 assert.match(html,/Download calculated network S1P/);
});

test('the S1P UI calls the core serializer with current response and exposes safe provenance',()=>{
 assert.match(html,/serializeS1PResponse/,'The page imports the real core serializer.');
 assert.match(html,/\$\('export-response-s1p'\)\.addEventListener\('click'/);
 assert.match(html,/serializeS1PResponse\(current\.response/,'The click path uses the current selected solution response.');
 assert.ok(html.includes('id="s1p-export-provenance"'),'Visible export provenance has a stable target.');
 assert.match(html,/\$\('s1p-export-provenance'\)\.textContent=/,'Provenance uses safe text assignment.');
 assert.match(html,/a\.download='lattice-nominal-response\.s1p'/);
});
