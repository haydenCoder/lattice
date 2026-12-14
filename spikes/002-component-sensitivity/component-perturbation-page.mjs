import {solveMatchingNetworks} from '../001-core/rf.mjs';
import {buildComponentPerturbationGrid,serializeComponentPerturbationCsv} from './component-perturbation.mjs';

const FACTORS=[0.9,0.95,1,1.05,1.1];
function complexZ(z){return `${z.re.toPrecision(7)} ${z.im<0?'−':'+'} j${Math.abs(z.im).toPrecision(7)} Ω`;}
function componentText(component){
 if(!component)return 'No added component';
 const unit=component.type==='inductor'?'nH':'pF';
 const value=component.type==='inductor'?component.value*1e9:component.value*1e12;
 return `${component.type} ${value.toFixed(4)} ${unit}`;
}
export function wireComponentPerturbationPage(doc){
 const $=id=>doc.getElementById(id);
 let current=null,cells=[];
 function pulseStatus(){return current?{...current}:null;}
 function selectCell(index){
  if(!current?.grid.rows[index])return false;
  current.selectedIndex=index;
  for(const button of cells){
   const selected=Number(button.dataset.index)===index,row=current.grid.rows[Number(button.dataset.index)];
   button.setAttribute('aria-pressed',String(selected));
   button.style.backgroundColor=selected?'':`rgba(22,116,125,${(0.07+0.38*(current.grid.maximumReflectionMagnitude?row.reflectionMagnitude/current.grid.maximumReflectionMagnitude:0)).toFixed(3)})`;
  }
  const row=current.grid.rows[index],gamma=row.reflectionCoefficient;
  const loss=row.returnLossDb===null?'Infinity dB (computed exact zero reflection; not measured)':`${row.returnLossDb.toFixed(4)} dB ideal return loss`;
  $('selected-point').textContent=`Selected scalar factors: series ${row.seriesFactor}, shunt ${row.shuntFactor}. Input impedance: ${complexZ(row.inputImpedanceOhms)}. Γ = ${gamma.re.toPrecision(7)} ${gamma.im<0?'−':'+'} j${Math.abs(gamma.im).toPrecision(7)}; |Γ| = ${row.reflectionMagnitude.toPrecision(7)}; ${loss}. Fixed original load: ${complexZ(current.grid.sourceLoadPoint)}. Calculated network-input-plane response, not VNA evidence.`;
  return true;
 }
 function buildTable(grid,selectedIndex){
  const table=$('perturbation-grid');
  const nextCells=[];
  const head=doc.createElement('tr'),corner=doc.createElement('th');
  corner.textContent='Series / shunt';head.appendChild(corner);
  for(const factor of grid.shuntFactors){
   const th=doc.createElement('th');th.textContent=`${(factor*100).toFixed(0)}%`;head.appendChild(th);
  }
  table.replaceChildren(head);
  for(const seriesFactor of grid.seriesFactors){
   const tr=doc.createElement('tr'),heading=doc.createElement('th');
   heading.textContent=`${(seriesFactor*100).toFixed(0)}%`;
   tr.appendChild(heading);
   for(const shuntFactor of grid.shuntFactors){
    const index=grid.rows.findIndex(row=>row.seriesFactor===seriesFactor&&row.shuntFactor===shuntFactor);
    const row=grid.rows[index],cell=doc.createElement('td'),button=doc.createElement('button');
    button.type='button';
    button.textContent=row.reflectionMagnitude.toPrecision(6);
    button.dataset.index=String(index);
    if(index!==selectedIndex)button.style.backgroundColor=`rgba(22,116,125,${(0.07+0.38*(grid.maximumReflectionMagnitude?row.reflectionMagnitude/grid.maximumReflectionMagnitude:0)).toFixed(3)})`;
    button.setAttribute('aria-pressed',String(index===selectedIndex));
    button.setAttribute('aria-label',`Series ${seriesFactor}, shunt ${shuntFactor}, reflection magnitude ${row.reflectionMagnitude}`);
    button.addEventListener('click',()=>selectCell(index));
    cell.appendChild(button);tr.appendChild(cell);nextCells.push(button);
   }
   table.appendChild(tr);
  }
  return nextCells;
 }
 function showBranches(networks,index){
  const select=$('perturbation-branch');select.replaceChildren();
  networks.forEach((network,i)=>{
   const option=doc.createElement('option');option.value=String(i);
   option.textContent=i===0?'Primary computed branch':'Reactance-sign alternate';
   select.appendChild(option);
  });
  select.value=String(index);$('perturbation-branch-setting').hidden=networks.length<2;
 }
 function calculate(){
  const previous=current;
  try{
   for(const id of ['resistance','reactance','frequency','reference'])if(!$(id).value.trim())throw new Error('Load resistance, reactance, frequency and reference are required.');
   const z={re:Number($('resistance').value),im:Number($('reactance').value)};
   const hz=Number($('frequency').value)*1e6,z0=Number($('reference').value);
   const networks=solveMatchingNetworks(z,hz,z0);
   let index=Number($('perturbation-branch').value);
   if(!Number.isInteger(index)||index<0||index>=networks.length)index=0;
   const network=networks[index];
   const grid=buildComponentPerturbationGrid(network,z,{seriesFactors:FACTORS,shuntFactors:FACTORS,designFrequencyHz:hz,referenceOhms:z0});
   const selectedIndex=Math.max(0,grid.rows.findIndex(row=>row.seriesFactor===1&&row.shuntFactor===1));
   const next={grid,rows:grid.rows,network,networks,branchIndex:index,selectedIndex};
   const nextCells=buildTable(grid,selectedIndex);
   current=next;cells=nextCells;
   showBranches(networks,index);
   const components=`Series: ${componentText(network.series)}; shunt: ${componentText(network.shunt)}`;
   $('nominal-basis').textContent=`Accepted basis: ${z.re} ${z.im<0?'−':'+'} j${Math.abs(z.im)} Ω, ${(hz/1e6).toPrecision(9)} MHz, reference ${z0} Ω. ${components}. 25 deterministic scenarios; cell shading is relative to the case maximum |Γ| = ${grid.maximumReflectionMagnitude.toPrecision(7)}. Cells use six significant digits; selected point and exports retain full numbers.${!network.series||!network.shunt?' No added matching component is invented: varying a factor for an absent component leaves that part unchanged.':''}`;
   $('perturbation-results').hidden=false;
   $('perturbation-error').hidden=true;
   $('perturbation-csv').disabled=false;$('perturbation-json').disabled=false;
   selectCell(selectedIndex);
   return true;
  }catch(error){
   current=previous;
   if(previous)$('perturbation-branch').value=String(previous.branchIndex);
   $('perturbation-error').hidden=false;
   $('perturbation-error').textContent=`New grid was not applied${previous?'; last accepted grid is retained':''}: ${error.message}`;
   return false;
  }
 }
 function serializeCsv(){if(!current)throw new Error('Calculate a component-perturbation grid before exporting.');return serializeComponentPerturbationCsv(current.grid);}
 function serializeJson(){if(!current)throw new Error('Calculate a component-perturbation grid before exporting.');return JSON.stringify({schema:'lattice.component-perturbation-export.1',grid:current.grid,selected:current.grid.rows[current.selectedIndex],selectedIndex:current.selectedIndex,branchIndex:current.branchIndex,selectedBranch:current.network.branch||'primary',selectedNetwork:current.network,requiresMeasurementValidation:true,notMeasured:true,modelLimits:'Only deterministic ideal nominal component-value variations. Original complex load remains fixed. No ESR, parasitics, component tolerances, random sampling, production guarantee or measured RF evidence.'},null,2);}
 return {calculate,changeBranch:calculate,selectCell,serializeCsv,serializeJson,get state(){return pulseStatus();}};
}
if(typeof document!=='undefined'){
 const page=wireComponentPerturbationPage(document);
 document.getElementById('calculate-perturbations').addEventListener('click',()=>page.calculate());
 document.getElementById('perturbation-branch').addEventListener('change',()=>page.changeBranch());
 function save(name,text,type){
  const url=URL.createObjectURL(new Blob([text],{type}));
  const link=document.createElement('a');link.href=url;link.download=name;
  document.body.appendChild(link);link.click();link.remove();
  setTimeout(()=>URL.revokeObjectURL(url),1200);
 }
 document.getElementById('perturbation-csv').addEventListener('click',()=>save('lattice-component-perturbations.csv',page.serializeCsv(),'text/csv;charset=utf-8'));
 document.getElementById('perturbation-json').addEventListener('click',()=>save('lattice-component-perturbations.json',page.serializeJson(),'application/json'));
}
