import {readFileSync} from 'node:fs';
import test from 'node:test';
import assert from 'node:assert/strict';
import * as rf from './rf.mjs';
import * as equivalence from '../004-equivalence/equivalence.mjs';
import * as cascadePage from '../005-cascade/cascade-page.mjs';

const html=readFileSync(new URL('../../index.html',import.meta.url),'utf8');
const source=html.match(/<script type="module">([\s\S]*?)<\/script>/)[1]
 .replace(/^import[^\n]*\n/gm,'');

class Element {
 constructor(tagName){
  this.tagName=tagName;this.children=[];this.dataset={};this.listeners={};
  this.value='';this.hidden=false;this.disabled=false;this._textContent='';
 }
 appendChild(child){this.children.push(child);return child;}
 append(...children){this.children.push(...children);}
 replaceChildren(...children){this.children=[...children];}
 setAttribute(name,value){this[name]=String(value);}
 addEventListener(type,listener){(this.listeners[type]??=[]).push(listener);}
 dispatchEvent(event){for(const listener of this.listeners[event.type]??[])listener(event);}
 click(){this.dispatchEvent({type:'click',target:this});}
 get options(){return this.children.filter(child=>child.tagName==='option');}
 get textContent(){return this._textContent+this.children.map(child=>child.textContent).join('');}
 set textContent(value){this._textContent=String(value);this.children=[];}
}

function loadPage(){
 const elements={};
 for(const match of html.matchAll(/<[^>]+id="([^"]+)"[^>]*>/g)){
  const element=new Element(match[0].match(/^<([^\s>]+)/)[1]);
  element.value=match[0].match(/\svalue="([^"]*)"/)?.[1]??'';
  element.hidden=/\shidden(?:\s|>)/.test(match[0]);
  element.disabled=/\sdisabled(?:\s|>)/.test(match[0]);
  elements[match[1]]=element;
 }
 const document={
  getElementById:id=>elements[id],
  createElement:tag=>new Element(tag),
  createElementNS:(_namespace,tag)=>new Element(tag),
 };
 new Function(...Object.keys(rf),...Object.keys(equivalence),...Object.keys(cascadePage),'document',source)(...Object.values(rf),...Object.values(equivalence),...Object.values(cascadePage),document);
 return elements;
}

function input(elements,id,value){
 elements[id].value=String(value);
 elements[id].dispatchEvent({type:'input',target:elements[id]});
}

function measurement(elements,label){
 const row=elements.summary.children.find(child=>child.textContent.startsWith(label));
 return row?.textContent;
}

test('a failed recalculation retains the displayed alternate and its branch selector',()=>{
 const elements=loadPage();
 elements.calculate.click();
 elements.solution.value='1';
 elements.solution.dispatchEvent({type:'change',target:elements.solution});
 const alternateTopology=elements.topology.textContent;
 const alternateSeries=measurement(elements,'Series component');
 assert.match(alternateTopology,/alternate/);

 input(elements,'resistance',50);
 input(elements,'reactance',0);
 input(elements,'response-count',2);
 elements.calculate.click();

 assert.equal(elements.error.hidden,false);
 assert.match(elements.error.textContent,/integer from 3 to 201 points/);
 assert.equal(elements.topology.textContent,alternateTopology);
 assert.equal(measurement(elements,'Series component'),alternateSeries);
 assert.deepEqual({
  hidden:elements['solution-setting'].hidden,
  value:elements.solution.value,
  options:elements.solution.options.map(option=>option.textContent),
 },{
  hidden:false,
  value:'1',
  options:['Primary computed branch','Reactance-sign alternate'],
 });
});

test('changing or restoring a branch retires stale download provenance',()=>{
 const elements=loadPage();
 elements.calculate.click();
 elements['export-response-s1p'].click();
 assert.match(elements['s1p-export-provenance'].textContent,/solution 1 \(primary\)/);
 assert.equal(elements['s1p-export-provenance'].hidden,false);
 elements.solution.value='1';
 elements.solution.dispatchEvent({type:'change',target:elements.solution});
 assert.match(elements.topology.textContent,/alternate/);
 assert.equal(elements['s1p-export-provenance'].hidden,true);
 assert.equal(elements['s1p-export-provenance'].textContent,'');
 elements['export-response-s1p'].click();
 assert.match(elements['s1p-export-provenance'].textContent,/solution 2 \(reactance-sign alternate\)/);
 input(elements,'resistance',50);
 input(elements,'reactance',0);
 input(elements,'response-count',2);
 elements.calculate.click();
 assert.equal(elements.solution.value,'1');
 assert.match(elements.topology.textContent,/alternate/);
 assert.match(elements.error.textContent,/integer from 3 to 201 points/);
 assert.equal(elements['s1p-export-provenance'].hidden,true);
 assert.equal(elements['s1p-export-provenance'].textContent,'');
});
