import {analyseBatchText, serializeBatchCsv, serializeBatchJson, MAX_ROWS} from './batch.mjs';

function complexZ(z){return `${z.re.toPrecision(7)} ${z.im<0?'−':'+'} j${Math.abs(z.im).toPrecision(7)} Ω`;}
function componentText(component){
 if(!component)return 'No added component';
 const unit=component.type==='inductor'?'nH':'pF';
 const value=component.type==='inductor'?component.value*1e9:component.value*1e12;
 return `${component.type} ${value.toFixed(4)} ${unit}`;
}
function branchLabel(row){return row.branch==='reactance-sign alternate'?'Reactance-sign alternate':row.branch==='primary'?'Primary computed branch':row.branch;}

export function wireBatchPage(doc){
 const $=id=>doc.getElementById(id);
 let current=null,cells=[];
 function pulseStatus(){return current?{...current}:null;}
 function selectRow(index){
  if(!current?.analysis.rows[index])return false;
  current.selectedIndex=index;
  for(const button of cells){
   const selected=Number(button.dataset.index)===index,row=current.analysis.rows[Number(button.dataset.index)];
   button.setAttribute('aria-pressed',String(selected));
   button.style.backgroundColor=selected?'':`rgba(22,116,125,${(0.07+0.38*(current.analysis.maximumReflectionMagnitude?row.reflectionMagnitude/current.analysis.maximumReflectionMagnitude:0)).toFixed(3)})`;
  }
  const row=current.analysis.rows[index];
  const loss=row.returnLossDb===null?'Infinity dB (computed exact zero reflection; not measured)':`${row.returnLossDb.toFixed(4)} dB ideal return loss`;
  const vswrCell=row.vswrValue===null?'Infinite (computed exact zero reflection)':row.vswrValue.toFixed(4);
  const applied=row.kind==='precedent'?` Applied result impedance of the stored steps: ${complexZ(row.matchedImpedanceOhms)}.`:'';
  $('selected-row').textContent=`Selected row ${index+1} (${row.kind}, source line ${row.lineNo}): ${row.sourceText}. Load state: ${complexZ({re:row.resistanceOhms,im:row.reactanceOhms})} at ${(row.frequencyHz/1e6).toPrecision(9)} MHz against ${row.referenceOhms} Ω. ${branchLabel(row)}: ${row.topology}; series ${componentText(row.series)}; shunt ${componentText(row.shunt)}. Γ = ${row.reflectionCoefficient.re.toPrecision(7)} ${row.reflectionCoefficient.im<0?'−':'+'} j${Math.abs(row.reflectionCoefficient.im).toPrecision(7)}; |Γ| = ${row.reflectionMagnitude.toPrecision(7)}; VSWR ${vswrCell}; ${loss}.${applied} Calculated nominal values, not VNA evidence.`;
  return true;
 }
 function buildTable(analysis,selectedIndex){
  const table=$('batch-table');
  const nextCells=[];
  const head=doc.createElement('tr');
  for(const label of ['Row','Kind','Load Z','MHz','Z0 Ω','Branch','Series','Shunt','|Γ|']) {
   const th=doc.createElement('th');th.textContent=label;head.appendChild(th);
  }
  table.replaceChildren(head);
  for(const [index,row] of analysis.rows.entries()){
   const tr=doc.createElement('tr'),cell=doc.createElement('td'),button=doc.createElement('button');
   button.type='button';
   button.textContent=String(index+1);
   button.dataset.index=String(index);
   button.setAttribute('aria-pressed',String(index===selectedIndex));
   button.setAttribute('aria-label',`Inspect batch row ${index+1} (${row.kind}), |G| ${row.reflectionMagnitude}`);
   if(index!==selectedIndex)button.style.backgroundColor=`rgba(22,116,125,${(0.07+0.38*(analysis.maximumReflectionMagnitude?row.reflectionMagnitude/analysis.maximumReflectionMagnitude:0)).toFixed(3)})`;
   button.addEventListener('click',()=>selectRow(index));
   cell.appendChild(button);tr.appendChild(cell);
   for(const text of [row.kind,complexZ({re:row.resistanceOhms,im:row.reactanceOhms}),(row.frequencyHz/1e6).toPrecision(9),String(row.referenceOhms),branchLabel(row),componentText(row.series),componentText(row.shunt),row.reflectionMagnitude.toPrecision(6)]){
    const td=doc.createElement('td');td.textContent=text;tr.appendChild(td);
   }
   table.appendChild(tr);nextCells.push(button);
  }
  return nextCells;
 }
 function calculate(){
  const previous=current;
  try{
   const text=$('batch-text').value;
   const analysis=analyseBatchText(text,{maxRows:MAX_ROWS});
   const selectedIndex=0;
   const next={analysis,selectedIndex};
   const nextCells=buildTable(analysis,selectedIndex);
   current=next;cells=nextCells;
   $('batch-basis').textContent=`Accepted basis: ${analysis.dataRowCount} data row${analysis.dataRowCount===1?'':'s'} and ${analysis.precedentCount} stored-network precedent${analysis.precedentCount===1?'':'s'}, ${analysis.rows.length} calculated row${analysis.rows.length===1?'':'s'} in source order. Worst-case |G| in this calculated set = ${analysis.maximumReflectionMagnitude.toPrecision(7)}; row shading is relative to that case maximum. Precedent rows apply the stored network's exact ordered steps to the precedent load state; they do not resynthesize a new network.`;
   $('batch-results').hidden=false;
   $('batch-error').hidden=true;
   $('batch-csv').disabled=false;$('batch-json').disabled=false;
   selectRow(selectedIndex);
   return true;
  }catch(error){
   current=previous;
   $('batch-error').hidden=false;
   $('batch-error').textContent=`New batch was not applied${previous?'; last accepted batch is retained':''}: ${error.message}`;
   return false;
  }
 }
 function serializeCsv(){if(!current)throw new Error('Calculate a batch analysis before exporting.');return serializeBatchCsv(current.analysis);}
 function serializeJson(){if(!current)throw new Error('Calculate a batch analysis before exporting.');return serializeBatchJson(current.analysis,{page:'batch-what-if',exportedAtRun:'current-session',limits:'Bounded pasted rows and stored-row precedents only. Not an instrument sweep, component-distribution study, measured RF evidence or a claim that any antenna was matched.'});}
 return {calculate,selectRow,serializeCsv,serializeJson,get state(){return pulseStatus();}};
}
if(typeof document!=='undefined'){
 const page=wireBatchPage(document);
 document.getElementById('calculate-batch').addEventListener('click',()=>page.calculate());
 function save(name,text,type){
  const url=URL.createObjectURL(new Blob([text],{type}));
  const link=document.createElement('a');link.href=url;link.download=name;
  document.body.appendChild(link);link.click();link.remove();
  setTimeout(()=>URL.revokeObjectURL(url),1200);
 }
 document.getElementById('batch-csv').addEventListener('click',()=>save('lattice-batch-what-if.csv',page.serializeCsv(),'text/csv;charset=utf-8'));
 document.getElementById('batch-json').addEventListener('click',()=>save('lattice-batch-what-if.json',page.serializeJson(),'application/json'));
}
