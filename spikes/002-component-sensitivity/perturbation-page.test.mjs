import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {wireComponentPerturbationPage} from './component-perturbation-page.mjs';

class Element {
 constructor(tag='div',id=''){this.tagName=tag;this.id=id;this.value='';this.textContent='';this.children=[];this.hidden=false;this.disabled=false;this.style={};this.dataset={};this.attrs={};this.listeners={};}
 appendChild(child){this.children.push(child);return child;}
 replaceChildren(...children){this.children=[...children];}
 addEventListener(kind,handler){this.listeners[kind]=handler;}
 setAttribute(key,value){this.attrs[key]=String(value);}
}
function fakeDocument(){
 const ids=['resistance','reactance','frequency','reference','perturbation-branch','perturbation-branch-setting','calculate-perturbations','perturbation-csv','perturbation-json','perturbation-results','perturbation-error','perturbation-grid','selected-point','nominal-basis'];
 const nodes=new Map(ids.map(id=>[id,new Element(id==='perturbation-branch'?'select':'div',id)]));
 for(const [id,value] of Object.entries({resistance:'20',reactance:'-40',frequency:'100',reference:'50','perturbation-branch':'0'}))nodes.get(id).value=value;
 return {createElement:tag=>new Element(tag),getElementById:id=>{if(!nodes.has(id))throw new Error('unknown id '+id);return nodes.get(id);}};
}
const leaves=node=>[node,...node.children.flatMap(leaves)];

test('real page controller computes 25 cells, exports and retains its accepted branch on an invalid recalculation',()=>{
 const document=fakeDocument(),page=wireComponentPerturbationPage(document);
 assert.throws(()=>page.serializeCsv());
 page.calculate();
 assert.equal(document.getElementById('perturbation-grid').children.length,6);
 assert.equal(leaves(document.getElementById('perturbation-grid')).filter(node=>node.tagName==='button').length,25);
 assert.equal(document.getElementById('perturbation-branch').children.length,2);
 assert.equal(page.state.rows.length,25);
 const center=page.state.rows[12];
 assert.ok(Math.abs(center.inputImpedanceOhms.re-50)<1e-8);
 assert.ok(Math.abs(center.inputImpedanceOhms.im)<1e-8);
 const csv=page.serializeCsv();
 assert.equal(csv.trimEnd().split('\n').length,26);
 const json=JSON.parse(page.serializeJson());
 assert.equal(json.selected.seriesFactor,1);
 assert.equal(json.selected.shuntFactor,1);
 assert.equal(json.requiresMeasurementValidation,true);
 document.getElementById('perturbation-branch').value='1';
 page.changeBranch();
 assert.equal(page.state.network.branch,'reactance-sign alternate');
 const oldState=page.state,table=document.getElementById('perturbation-grid').children[0];
 document.getElementById('frequency').value='';
 assert.equal(page.changeBranch(),false);
 assert.equal(document.getElementById('perturbation-error').hidden,false);
 assert.match(document.getElementById('perturbation-error').textContent,/required/);
 assert.deepEqual(page.state,oldState);
 assert.equal(page.state.network,oldState.network);
 assert.equal(page.state.grid,oldState.grid);
 assert.equal(document.getElementById('perturbation-branch').value,'1');
 assert.equal(document.getElementById('perturbation-grid').children[0],table);
 document.getElementById('frequency').value='100';
 page.calculate();
 assert.equal(page.state.rows.length,25);
 assert.equal(document.getElementById('perturbation-error').hidden,true);
 const button=leaves(document.getElementById('perturbation-grid')).find(node=>node.tagName==='button');
 button.listeners.click();
 assert.equal(page.state.selectedIndex,0);
 assert.match(document.getElementById('selected-point').textContent,/input impedance/i);
});

test('selected cells leave their inline heat fill clear for the explicit dark selected theme',()=>{
 const document=fakeDocument(),page=wireComponentPerturbationPage(document);
 page.calculate();
 const selected=()=>leaves(document.getElementById('perturbation-grid')).filter(node=>node.tagName==='button'&&node.attrs['aria-pressed']==='true');
 assert.equal(selected().length,1);
 const original=selected()[0];
 assert.equal(original.style.backgroundColor,'','selected state must allow its dark theme background to apply');
 page.selectCell(0);
 assert.equal(selected().length,1);
 assert.equal(selected()[0].dataset.index,'0');
 assert.equal(selected()[0].style.backgroundColor,'');
 assert.notEqual(original.style.backgroundColor,'','the deselected cell keeps its normal computed heat shading');
 assert.equal(page.state.rows[0].reflectionMagnitude,JSON.parse(page.serializeJson()).selected.reflectionMagnitude);
});

test('actual responsive feature page and main application provide matching wired controls',()=>{
 const html=readFileSync(new URL('../../component-perturbation.html',import.meta.url),'utf8');
 const main=readFileSync(new URL('../../index.html',import.meta.url),'utf8');
 for(const id of ['resistance','reactance','frequency','reference','perturbation-branch','calculate-perturbations','perturbation-grid','selected-point','perturbation-csv','perturbation-json'])assert.match(html,new RegExp(`id="${id}"`));
 assert.match(html,/not manufacturing tolerance|not a manufacturing tolerance/i);
 assert.match(html,/not measured|not a measured|no measured/i);
 assert.match(html,/component-perturbation-page\.mjs/);
 assert.match(html,/Minimum mobile cell size: 44 pixels|real numeric values|Deterministic/);
 assert.match(main,/component-perturbation\.html/);
});
