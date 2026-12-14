import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';

test('S1P release presents 0.6 and uses the matching analytical report schema',()=>{
 const html=readFileSync(new URL('../../index.html',import.meta.url),'utf8');
 assert.ok(html.includes('PROTOTYPE 0.6'),'visible prototype version must match the release');
 assert.ok(html.includes("schema:'lattice.prototype.6'"),'JSON schema must match the current release');
 assert.ok(html.includes('requiresMeasurementValidation:true'),'JSON must explicitly require measurement validation');
});
