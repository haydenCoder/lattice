import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {wireBatchPage} from './batch-page.mjs';

class Element {
 constructor(tag='div',id=''){this.tagName=tag;this.id=id;this.value='';this.textContent='';this.children=[];this.hidden=false;this.disabled=false;this.style={};this.dataset={};this.attrs={};this.listeners={};}
 appendChild(child){this.children.push(child);return child;}
 replaceChildren(...children){this.children=[...children];}
 addEventListener(kind,handler){this.listeners[kind]=handler;}
 setAttribute(key,value){this.attrs[key]=String(value);}
}
function fakeDocument(){
 const ids=['batch-text','calculate-batch','batch-table','batch-results','batch-error','batch-basis','selected-row','batch-csv','batch-json'];
 const nodes=new Map(ids.map(id=>[id,new Element(id==='batch-text'?'textarea':'div',id)]));
 for(const [id,value] of Object.entries({'batch-text':''}))nodes.get(id).value=value;
 return {createElement:tag=>new Element(tag),getElementById:id=>{if(!nodes.has(id))throw new Error('unknown id '+id);return nodes.get(id);}};
}
const leaves=node=>[node,...node.children.flatMap(leaves)];

test('the page controller builds a full table, exports and retains its accepted batch on an invalid recalculation',()=>{
 const document=fakeDocument(),page=wireBatchPage(document);
 assert.throws(()=>page.serializeCsv());
 document.getElementById('batch-text').value='20,-40,100,50\n50,0,100,50\nR=1,0,2';
 assert.equal(page.calculate(),true);
 assert.equal(document.getElementById('batch-table').children.length,4);
 assert.equal(leaves(document.getElementById('batch-table')).filter(node=>node.tagName==='button').length,3);
 const json=JSON.parse(page.serializeJson());
 assert.equal(json.schema,'lattice.batch-what-if.1');
 assert.equal(json.page,'batch-what-if');
 assert.equal(json.analysis.rows.length,3);
 const csvLines=page.serializeCsv().trimEnd().split('\n');
 assert.equal(csvLines.length,4);
 assert.equal(csvLines[1].split(',')[0],'data');
 assert.equal(csvLines[3].split(',')[0],'precedent');
 assert.match(document.getElementById('batch-basis').textContent,/2 data rows and 1 stored-network precedent/);
 const selected=()=>leaves(document.getElementById('batch-table')).filter(node=>node.tagName==='button'&&node.attrs['aria-pressed']==='true');
 assert.equal(selected().length,1);
 assert.equal(selected()[0].dataset.index,'0');
 assert.match(document.getElementById('selected-row').textContent,/Selected row 1/);
 // Clicking the third row's button selects the precedent row.
 leaves(document.getElementById('batch-table')).filter(node=>node.tagName==='button')[2].listeners.click();
 assert.equal(page.selectRow(2),true);
 assert.equal(selected()[0].dataset.index,'2');
 assert.match(document.getElementById('selected-row').textContent,/Selected row 3 \(precedent/);
 // An invalid recalculation retains the last accepted batch and selection state.
 const oldState=page.state,table=document.getElementById('batch-table').children[0];
 document.getElementById('batch-text').value='not,a,valid,row';
 assert.equal(page.calculate(),false);
 assert.match(document.getElementById('batch-error').textContent,/not applied/);
 assert.match(document.getElementById('batch-error').textContent,/last accepted batch is retained/);
 assert.deepEqual(page.state,oldState);
 assert.equal(page.state.analysis,oldState.analysis);
 assert.equal(document.getElementById('batch-table').children[0],table);
 // A valid recalculation replaces the accepted batch.
 document.getElementById('batch-text').value='20,-40,100,50';
 assert.equal(page.calculate(),true);
 assert.equal(page.state.analysis.rows.length,1);
 assert.equal(document.getElementById('batch-error').hidden,true);
});

test('actual feature page and main application provide matching wired controls and honest wording',()=>{
 const html=readFileSync(new URL('../../batch-what-if.html',import.meta.url),'utf8');
 const main=readFileSync(new URL('../../index.html',import.meta.url),'utf8');
 for(const id of ['batch-text','calculate-batch','batch-table','selected-row','batch-csv','batch-json'])assert.match(html,new RegExp(`id="${id}"`));
 assert.match(html,/not measured|not a measured|no measured/i);
 assert.match(html,/not manufacturing tolerance|not a manufacturing tolerance|not an instrument sweep/i);
 assert.match(html,/batch-page\.mjs/);
 assert.match(main,/batch-what-if\.html/);
});

test('the Pages workflow packages the batch feature page, its stylesheet and modules',()=>{
 const workflow=readFileSync(new URL('../../.github/workflows/deploy.yml',import.meta.url),'utf8');
 const page=readFileSync(new URL('../../batch-what-if.html',import.meta.url),'utf8');
 assert.ok(workflow.includes('cp index.html style.css component-perturbation.html component-perturbation.css batch-what-if.html batch-what-if.css site/'),'feature HTML and CSS must be explicitly packaged');
 assert.ok(workflow.includes('cp -R samples spikes docs site/'));
 assert.ok(page.includes('href="./batch-what-if.css"'));
 assert.ok(page.includes('src="./spikes/003-batch-analysis/batch-page.mjs"'));
});
