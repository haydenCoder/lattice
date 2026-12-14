import {sampleNetworkFrequencyResponse} from '../001-core/rf.mjs';

const MIN_FACTOR=0.9,MAX_FACTOR=1.1;
function factor(value,name) {
 if(!Number.isFinite(value)||value<MIN_FACTOR||value>MAX_FACTOR)throw new RangeError(`${name} must be a finite factor from 0.90 to 1.10.`);
 return value;
}
function scaled(component,value) {
 return component===null?null:{...component,value:component.value*value};
}

export function analyseComponentPerturbation(loadPoint,network,{seriesFactor=1,shuntFactor=1,designFrequencyHz=100_000_000,referenceOhms=50}={}) {
 if(!loadPoint||!network||!Array.isArray(network.viewFromLoad))throw new TypeError('A fixed complex load and a bounded synthesized network are required.');
 seriesFactor=factor(seriesFactor,'seriesFactor');
 shuntFactor=factor(shuntFactor,'shuntFactor');
 const perturbed={...network,series:scaled(network.series,seriesFactor),shunt:scaled(network.shunt,shuntFactor)};
 const response=sampleNetworkFrequencyResponse(loadPoint,perturbed,{
  startFrequencyHz:designFrequencyHz*0.8,
  endFrequencyHz:Math.min(300_000_000_000,designFrequencyHz*1.2),
  sampleCount:3,
  designFrequencyHz,
  referenceOhms
 });
 const point=response.points.find(row=>row.frequencyHz===designFrequencyHz);
 if(!point)throw new RangeError('The nominal design frequency could not be evaluated.');
 return {
  model:'nominal-component-perturbation',
  seriesFactor,shuntFactor,frequencyHz:designFrequencyHz,referenceOhms,
  sourceLoadPoint:{...loadPoint},
  fixedOriginalLoad:true,
  nominalTopology:network.topology,
  nominalComponents:{series:network.series,shunt:network.shunt},
  perturbedComponents:{series:perturbed.series,shunt:perturbed.shunt},
  inputImpedanceOhms:point.inputImpedanceOhms,
  reflectionCoefficient:point.reflectionCoefficient,
  reflectionMagnitude:point.reflectionMagnitude,
  returnLossDb:point.returnLossDb,
  viewFromLoad:point.viewFromLoad,
  requiresMeasurementValidation:true,
  limitations:'Deterministic scaling of nominal ideal L/C values, not manufacturing tolerance or measured RF. Constant complex load; no ESR, parasitics, frequency-dependent antenna model, calibration, production guarantee or measured VNA data.'
 };
}


const DEFAULT_FACTORS=[0.9,0.95,1,1.05,1.1];
function factorList(values,name) {
 if(!Array.isArray(values)||values.length<1||values.length>11)throw new RangeError(`${name} must contain 1 to 11 bounded factors.`);
 return values.map(value=>factor(value,name));
}

export function buildComponentPerturbationGrid(network,loadPoint,options={}) {
 const seriesFactors=factorList(options.seriesFactors??DEFAULT_FACTORS,'seriesFactors');
 const shuntFactors=factorList(options.shuntFactors??DEFAULT_FACTORS,'shuntFactors');
 const designFrequencyHz=options.designFrequencyHz??network.frequencyHz??100_000_000;
 const referenceOhms=options.referenceOhms??network.referenceOhms??50;
 const rows=[];
 for(const seriesFactor of seriesFactors){
  for(const shuntFactor of shuntFactors){
   const row=analyseComponentPerturbation(loadPoint,network,{seriesFactor,shuntFactor,designFrequencyHz,referenceOhms});
   rows.push({index:rows.length,...row});
  }
 }
 return {
  model:'nominal-component-perturbation-grid',
  schema:'lattice.component-perturbation-grid.1',
  sourceLoadPoint:{...loadPoint},designFrequencyHz,referenceOhms,
  seriesFactors,shuntFactors,rows,
  maximumReflectionMagnitude:Math.max(...rows.map(row=>row.reflectionMagnitude)),
  modelLimits:'Deterministic ideal nominal component variations only; not manufacturing tolerance, calibrated RF measurement, Monte Carlo analysis or production guarantee.',
  requiresMeasurementValidation:true
 };
}

export function serializeComponentPerturbationCsv(grid) {
 if(grid?.model!=='nominal-component-perturbation-grid'||!Array.isArray(grid.rows)||grid.rows.length<1||grid.rows.length>121)throw new TypeError('A bounded generated component-perturbation grid is required for CSV export.');
 const header='frequency_hz,series_factor,shunt_factor,input_resistance_ohm,input_reactance_ohm,gamma_real,gamma_imag,reflection_magnitude,return_loss_db_or_infinite_ideal,exact_computed_match';
 const lines=grid.rows.map(row=>{
  const values=[row.frequencyHz,row.seriesFactor,row.shuntFactor,row.inputImpedanceOhms?.re,row.inputImpedanceOhms?.im,row.reflectionCoefficient?.re,row.reflectionCoefficient?.im,row.reflectionMagnitude];
  if(!values.every(Number.isFinite)||!Number.isFinite(grid.referenceOhms)||grid.referenceOhms<=0)throw new RangeError('Every numeric component-perturbation export value must be finite.');
  if(row.reflectionMagnitude<0||row.reflectionMagnitude>1)throw new RangeError('Reflection magnitude must remain within bounded passive model limits.');
  if(row.returnLossDb===null&&row.reflectionMagnitude!==0)throw new RangeError('Infinite ideal return loss requires exact zero reflection.');
  if(row.returnLossDb!==null&&!Number.isFinite(row.returnLossDb))throw new RangeError('Return loss must be finite or exactly computed zero-reflection infinity.');
  return [...values,row.returnLossDb===null?'infinite ideal':String(row.returnLossDb),String(row.reflectionMagnitude===0)].join(',');
 });
 return header+'\n'+lines.join('\n')+'\n';
}
