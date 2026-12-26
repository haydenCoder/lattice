// Finite complex-number and bounded passive-S11 calculations.
const PI = Math.PI;
function point(z, name = 'point') {
  if (!z || !Number.isFinite(z.re) || !Number.isFinite(z.im)) throw new TypeError(`${name} needs finite real and imaginary parts.`);
  return z;
}
function reference(value) {
  if (!Number.isFinite(value) || value <= 0) throw new RangeError('Reference impedance must be finite and positive.');
  return value;
}
function add(a,b) { return {re: a.re + b.re, im: a.im + b.im}; }
function divide(a,b) {
  const d = b.re * b.re + b.im * b.im;
  if (d === 0) throw new RangeError('A perfect open circuit has no finite impedance.');
  return {re:(a.re*b.re + a.im*b.im)/d, im:(a.im*b.re - a.re*b.im)/d};
}
function inverse(z) { return divide({re:1,im:0}, z); }
export function admittanceFromImpedance(z) {
  load(z);
  if (z.re === 0 && z.im === 0) throw new RangeError('A zero-impedance point has no finite admittance.');
  return inverse(z);
}
export function impedanceFromAdmittance(y) {
  return load(inverse(point(y, 'Admittance')));
}
function load(z) {
  point(z, 'Load');
  if (z.re < 0) throw new RangeError('This bounded passive-load model requires nonnegative resistance.');
  return z;
}

export function gammaFromImpedance(z, referenceOhms = 50) {
  load(z); reference(referenceOhms);
  return divide({re:z.re-referenceOhms,im:z.im},{re:z.re+referenceOhms,im:z.im});
}
export function impedanceFromGamma(gamma, referenceOhms = 50) {
  const z = point(gamma, 'Gamma'); reference(referenceOhms);
  const result = divide({re:1+z.re,im:z.im},{re:1-z.re,im:-z.im});
  return {re: result.re * referenceOhms, im: result.im * referenceOhms};
}
export function vswr(gamma) {
  const magnitude = Math.hypot(point(gamma, 'Gamma').re, gamma.im);
  if (magnitude > 1 + 1e-12) throw new RangeError('Reflection magnitude exceeds the bounded passive S11 range.');
  if (magnitude === 0) return 1;
  if (Math.abs(1 - magnitude) < Number.EPSILON) return Infinity;
  return (1 + magnitude) / (1 - magnitude);
}
export function returnLossDb(gamma) {
  const magnitude = Math.hypot(point(gamma, 'Gamma').re, gamma.im);
  if (magnitude === 0) return Infinity;
  if (magnitude > 1 + 1e-12) throw new RangeError('Reflection magnitude exceeds the bounded passive S11 range.');
  return -20 * Math.log10(magnitude);
}

// For R < Z0, choose the smaller series-reactance branch. Load-view math is
// series then shunt, but Yin = 1/(Zload + jXseries) + jBshunt places that
// shunt at the reference input, not across the load. This is bounded, not universal matching.
export function solveLowPassL(z, frequencyHz, referenceOhms = 50) {
  load(z); reference(referenceOhms);
  if (!Number.isFinite(frequencyHz) || frequencyHz <= 0) throw new RangeError('Frequency must be positive.');
  if (z.re === 0) throw new RangeError('A zero-resistance load requires a different topology; a finite match is not claimed.');
  const initialGamma = gammaFromImpedance(z, referenceOhms);
  if (Math.hypot(initialGamma.re, initialGamma.im) < 1e-15) {
    const finalImpedance = {...z};
    return {alreadyMatched:true, topology:'already matched', frequencyHz, referenceOhms,
      series:null, shunt:null, normalizedSeriesReactance:0, normalizedShuntSusceptance:0,
      initialGamma, matchedGamma:initialGamma, intermediateImpedance:{...finalImpedance},
      finalImpedance, viewFromLoad:[]};
  }
  const r = z.re / referenceOhms;
  const x = z.im / referenceOhms;
  if (r >= 1) throw new RangeError(`This L-network topology requires load resistance below ${referenceOhms} ohms.`);
  const omega = 2 * PI * frequencyHz;
  const mid = -Math.sqrt(r * (1-r));
  const seriesXNormalized = -x + mid;
  const totalX = x + seriesXNormalized;
  const shuntBNormalized = -totalX / r;
  const seriesOhms = seriesXNormalized * referenceOhms;
  const series = Math.abs(seriesOhms) < 1e-15 ? null : seriesOhms > 0 ? {
    placement:'series', type:'inductor', reactanceOhms:seriesOhms, value:seriesOhms / omega, unit:'H'
  } : {
    placement:'series', type:'capacitor', reactanceOhms:seriesOhms, value:-1/(omega * seriesOhms), unit:'F'
  };
  const shunt = {
    placement:'shunt at the reference input (source side)', type:'inductor',
    susceptance:shuntBNormalized / referenceOhms,
    susceptanceChange:-shuntBNormalized / referenceOhms,
    value:referenceOhms / (omega * shuntBNormalized), unit:'H'
  };
  const afterSeries = {re:z.re, im:z.im + seriesOhms};
  const beforeShuntY = inverse(afterSeries);
  const finalY = {re:beforeShuntY.re, im:beforeShuntY.im + shunt.susceptanceChange};
  const finalImpedance = inverse(finalY);
  return {alreadyMatched:false, topology:'series-reactance plus reference-input shunt-inductor', frequencyHz, referenceOhms,
    series, shunt, normalizedSeriesReactance:seriesXNormalized,
    normalizedShuntSusceptance:shunt.susceptanceChange * referenceOhms,
    afterSeries, intermediateImpedance:{...afterSeries}, finalImpedance, initialGamma,
    matchedGamma:gammaFromImpedance(finalImpedance, referenceOhms),
    viewFromLoad:[
      {kind:'series',start:{...z},end:{...afterSeries},reactanceChange:seriesOhms},
      {kind:'shunt',start:{...afterSeries},end:{...finalImpedance},startAdmittance:beforeShuntY,endAdmittance:finalY,susceptanceChange:shunt.susceptanceChange}
    ]};
}

// Supported bounded branches: R < Z0 delegates to the network above; R > Z0
// transforms the load-side shunt node before adding series reactance toward the reference.
export function solveMatchingNetwork(z, frequencyHz, referenceOhms = 50) {
  load(z); reference(referenceOhms);
  if (!Number.isFinite(frequencyHz) || frequencyHz <= 0) throw new RangeError('Frequency must be positive.');
  const r = z.re / referenceOhms;
  if (r < 1 || (r === 1 && z.im === 0)) return solveLowPassL(z, frequencyHz, referenceOhms);
  const omega = 2 * PI * frequencyHz;
  const initialGamma = gammaFromImpedance(z, referenceOhms);
  if (r === 1) {
    const seriesOhms = -z.im;
    const series = seriesOhms > 0 ? {
      placement:'series', type:'inductor', reactanceOhms:seriesOhms, value:seriesOhms / omega, unit:'H'
    } : {
      placement:'series', type:'capacitor', reactanceOhms:seriesOhms, value:-1 / (omega * seriesOhms), unit:'F'
    };
    const finalImpedance = {re:z.re, im:z.im + seriesOhms};
    return {alreadyMatched:false, topology:'series-reactance cancellation', frequencyHz, referenceOhms,
      series, shunt:null, normalizedSeriesReactance:seriesOhms / referenceOhms, normalizedShuntSusceptance:0,
      intermediateImpedance:{...finalImpedance}, finalImpedance, initialGamma,
      matchedGamma:gammaFromImpedance(finalImpedance, referenceOhms),
      viewFromLoad:[{kind:'series',start:{...z},end:{...finalImpedance},reactanceChange:seriesOhms}]};
  }
  const initialY = admittanceFromImpedance(z);
  // A shunt preserves the actual load-node conductance. For X=0 this is 1/R;
  // for X!=0 it is R/(R^2+X^2), required by Zin = 1/(Yload+jBshunt) + jXseries.
  const loadConductance = initialY.re;
  const referenceConductance = 1 / referenceOhms;
  const afterB = Math.sqrt(referenceConductance * loadConductance - loadConductance * loadConductance);
  const susceptanceChange = afterB - initialY.im;
  const afterShuntY = {re:initialY.re, im:initialY.im + susceptanceChange};
  const afterShunt = impedanceFromAdmittance(afterShuntY);
  const seriesOhms = -afterShunt.im;
  const series = {
    placement:'series between the reference input and load-side shunt', type:'inductor',
    reactanceOhms:seriesOhms, value:seriesOhms / omega, unit:'H'
  };
  const shunt = Math.abs(susceptanceChange) < 1e-15 ? null : susceptanceChange > 0 ? {
    placement:'shunt across the load (load side)', type:'capacitor',
    susceptanceChange, value:susceptanceChange / omega, unit:'F'
  } : {
    placement:'shunt across the load (load side)', type:'inductor',
    susceptanceChange, value:-1 / (omega * susceptanceChange), unit:'H'
  };
  const finalImpedance = {re:afterShunt.re, im:afterShunt.im + seriesOhms};
  return {alreadyMatched:false, topology:'load-side shunt plus series-inductor', frequencyHz, referenceOhms,
    series, shunt, normalizedSeriesReactance:seriesOhms / referenceOhms,
    normalizedShuntSusceptance:susceptanceChange * referenceOhms,
    intermediateImpedance:{...afterShunt}, finalImpedance, initialGamma,
    matchedGamma:gammaFromImpedance(finalImpedance, referenceOhms),
    viewFromLoad:[
      {kind:'shunt',start:{...z},end:{...afterShunt},startAdmittance:initialY,endAdmittance:afterShuntY,susceptanceChange},
      {kind:'series',start:{...afterShunt},end:{...finalImpedance},reactanceChange:seriesOhms}
    ]};
}

export function parseS1P(text, {maxBytes = 2 * 1024 * 1024, maxPoints = 20000} = {}) {
  if (typeof text !== 'string') throw new TypeError('S1P input must be text.');
  if (new TextEncoder().encode(text).length > maxBytes) throw new RangeError('S1P exceeds the bounded source size.');
  for (const ch of text) {
    const code = ch.codePointAt(0);
    if (code > 126 || (code < 32 && code !== 9 && code !== 10 && code !== 13)) throw new TypeError('Touchstone input must use permitted ASCII characters.');
  }
  let unit = 'HZ', format = 'MA', referenceOhms = 50, headerFound = false;
  const points = [], pending = [];
  for (const [index, originalLine] of text.split(/\r?\n/).entries()) {
    const trimmed = originalLine.trim();
    if (!trimmed || trimmed.startsWith('!')) continue;
    if (trimmed.startsWith('#')) {
      if (headerFound) throw new TypeError('Multiple Touchstone option lines are not supported.');
      if (pending.length) throw new TypeError('Incomplete data before the option line.');
      const tokens = trimmed.toUpperCase().split(/\s+/);
      if (tokens.length !== 4 && tokens.length !== 6) throw new TypeError('Touchstone option line must include unit and format.');
      if (tokens[0] !== '#' || !['HZ','KHZ','MHZ','GHZ'].includes(tokens[1])) throw new TypeError('Unsupported Touchstone frequency unit.');
      if (tokens[2] !== 'S') throw new TypeError('This bounded S1P profile accepts S-parameters only.');
      if (!['RI','MA','DB'].includes(tokens[3])) throw new TypeError('Touchstone format must be RI, MA or DB.');
      if (tokens.length === 6) {
        if (tokens[4] !== 'R' || !Number.isFinite(Number(tokens[5])) || Number(tokens[5]) <= 0) throw new TypeError('Invalid reference impedance.');
        referenceOhms = Number(tokens[5]);
      }
      unit = tokens[1]; format = tokens[3]; headerFound = true; continue;
    }
    const values = trimmed.split('!')[0].trim().split(/\s+/).filter(Boolean);
    for (const token of values) {
      const value = Number(token);
      if (!Number.isFinite(value)) throw new TypeError(`Non-finite or invalid S1P number on line ${index + 1}.`);
      pending.push(value);
    }
    while (pending.length) {
      const group = pending.slice(0,3);
      pending.splice(0,3);
      if (group.length !== 3) throw new TypeError('S1P data points must have exactly three columns in this one-port profile.');
      if (points.length >= maxPoints) throw new RangeError('Too many S1P points for this bounded profile.');
      const frequency = group[0] * ({HZ:1,KHZ:1e3,MHZ:1e6,GHZ:1e9}[unit]);
      if (!Number.isFinite(frequency) || frequency <= 0 || frequency > 300e9) throw new RangeError('Frequency must be positive and within the bounded analysis range.');
      let gamma;
      if (format === 'RI') gamma = {re:group[1],im:group[2]};
      else {
        if (format === 'MA' && (group[1] < 0 || group[1] > 1 + 1e-12)) throw new RangeError('Reflection magnitude must be within the bounded passive S11 range.');
        if (format === 'DB' && group[1] > 0) throw new RangeError('Positive dB reflection magnitude is outside the passive profile.');
        const magnitude = format === 'MA' ? group[1] : 10 ** (group[1]/20);
        const angle = group[2] * PI/180;
        gamma = {re:magnitude * Math.cos(angle),im:magnitude * Math.sin(angle)};
      }
      if (Math.hypot(gamma.re,gamma.im) > 1 + 1e-12) throw new RangeError('Reflection magnitude must be within the bounded passive S11 range.');
      points.push({frequencyHz:frequency,gamma});
    }
  }
  if (!points.length) throw new TypeError('S1P contains no complete one-port data points.');
  return {frequencyUnit:unit,format,referenceOhms,points};
}


function signedSeriesComponent(reactanceOhms,omega,placement) {
 if(Math.abs(reactanceOhms)<1e-15)return null;
 return reactanceOhms>0?{
  placement,type:'inductor',reactanceOhms,value:reactanceOhms/omega,unit:'H'
 }:{
  placement,type:'capacitor',reactanceOhms,value:-1/(omega*reactanceOhms),unit:'F'
 };
}

function signedShuntComponent(susceptanceChange,omega,placement) {
 if(Math.abs(susceptanceChange)<1e-15)return null;
 return susceptanceChange>0?{
  placement,type:'capacitor',susceptanceChange,value:susceptanceChange/omega,unit:'F'
 }:{
  placement,type:'inductor',susceptanceChange,value:-1/(omega*susceptanceChange),unit:'H'
 };
}

// An alternative signed root of the same bounded L-network class. It is not a
// claim to synthesize arbitrary matching topologies or physical component choices.
function alternateMatchingNetwork(z,frequencyHz,referenceOhms) {
 const ratio=z.re/referenceOhms,omega=2*PI*frequencyHz;
 const initialGamma=gammaFromImpedance(z,referenceOhms);
 if(ratio<1){
  const afterSeries={re:z.re,im:Math.sqrt(z.re*referenceOhms-z.re*z.re)};
  const seriesOhms=afterSeries.im-z.im;
  const beforeShuntY=admittanceFromImpedance(afterSeries);
  const susceptanceChange=-beforeShuntY.im;
  const finalY={re:beforeShuntY.re,im:beforeShuntY.im+susceptanceChange};
  const finalImpedance=impedanceFromAdmittance(finalY);
  const placement='shunt at the reference input (source side)';
  const series=signedSeriesComponent(seriesOhms,omega,'series');
  const shunt=signedShuntComponent(susceptanceChange,omega,placement);
  return {alreadyMatched:false,topology:`alternate series-reactance plus reference-input shunt-${shunt?.type||'none'}`,
   frequencyHz,referenceOhms,series,shunt,branch:'reactance-sign alternate',
   normalizedSeriesReactance:seriesOhms/referenceOhms,normalizedShuntSusceptance:susceptanceChange*referenceOhms,
   afterSeries:{...afterSeries},intermediateImpedance:{...afterSeries},finalImpedance,initialGamma,
   matchedGamma:gammaFromImpedance(finalImpedance,referenceOhms),viewFromLoad:[
    {kind:'series',start:{...z},end:{...afterSeries},reactanceChange:seriesOhms},
    {kind:'shunt',start:{...afterSeries},end:{...finalImpedance},startAdmittance:beforeShuntY,endAdmittance:finalY,susceptanceChange}
   ]};
 }
 const initialY=admittanceFromImpedance(z);
 const targetIm=-Math.sqrt(initialY.re/referenceOhms-initialY.re*initialY.re);
 const susceptanceChange=targetIm-initialY.im;
 const afterShuntY={re:initialY.re,im:targetIm};
 const afterShunt=impedanceFromAdmittance(afterShuntY);
 const seriesOhms=-afterShunt.im;
 const series=signedSeriesComponent(seriesOhms,omega,'series between the reference input and load-side shunt');
 const shunt=signedShuntComponent(susceptanceChange,omega,'shunt across the load (load side)');
 const finalImpedance={re:afterShunt.re,im:afterShunt.im+seriesOhms};
 return {alreadyMatched:false,topology:`load-side shunt plus series-${series?.type||'reactance'}`,
  frequencyHz,referenceOhms,series,shunt,branch:'reactance-sign alternate',
  normalizedSeriesReactance:seriesOhms/referenceOhms,normalizedShuntSusceptance:susceptanceChange*referenceOhms,
  intermediateImpedance:{...afterShunt},finalImpedance,initialGamma,
  matchedGamma:gammaFromImpedance(finalImpedance,referenceOhms),viewFromLoad:[
   {kind:'shunt',start:{...z},end:{...afterShunt},startAdmittance:initialY,endAdmittance:afterShuntY,susceptanceChange},
   {kind:'series',start:{...afterShunt},end:{...finalImpedance},reactanceChange:seriesOhms}
  ]};
}

export function solveMatchingNetworks(z,frequencyHz,referenceOhms=50) {
 const preferred=solveMatchingNetwork(z,frequencyHz,referenceOhms);
 const ratio=z.re/referenceOhms;
 if(preferred.alreadyMatched||ratio===1)return [preferred];
 return [preferred,alternateMatchingNetwork(z,frequencyHz,referenceOhms)];
}

// Evaluate the selected network, not an assumed topology or an opposite branch.
// The complex load is deliberately frequency-independent. Only the ideal L/C
// reactances and susceptances vary. This is a nominal model, not an S11 sweep.
export function sampleNetworkFrequencyResponse(loadPoint,network,options={}) {
 load(loadPoint);
 // Up to two ordered steps per bounded L-section, so a synthesized two-section
 // cascade (four steps, each carrying its own component) is sampled exactly.
 if(!network||!Array.isArray(network.viewFromLoad)||network.viewFromLoad.length>4)throw new TypeError('A bounded synthesized L-network or two-section cascade with its exact view from the load, at most four ordered steps, is required.');
 const {startFrequencyHz,endFrequencyHz,sampleCount=41,designFrequencyHz:nominalFrequency=network.frequencyHz??null}=options;
 const z0=reference(options.referenceOhms??network.referenceOhms??50);
 const frequency=value=>{
  if(!Number.isFinite(value)||value<=0||value>300e9)throw new RangeError('Response frequencies must be finite, positive and no more than 300 GHz.');
  return value;
 };
 frequency(startFrequencyHz);frequency(endFrequencyHz);
 if(startFrequencyHz>=endFrequencyHz)throw new RangeError('The response end frequency must be greater than its start frequency.');
 if(!Number.isInteger(sampleCount)||sampleCount<3||sampleCount>201)throw new RangeError('The regular response grid must contain an integer from 3 to 201 points.');
 if(nominalFrequency!==null){frequency(nominalFrequency);if(nominalFrequency<startFrequencyHz||nominalFrequency>endFrequencyHz)throw new RangeError('The bounded response range must include the design frequency.');}
 const frequencies=Array.from({length:sampleCount},(_,i)=>startFrequencyHz+(endFrequencyHz-startFrequencyHz)*i/(sampleCount-1));
 if(nominalFrequency!==null){
  const tolerance=8*Number.EPSILON*Math.max(Math.abs(startFrequencyHz),Math.abs(endFrequencyHz));
  const existing=frequencies.findIndex(value=>Math.abs(value-nominalFrequency)<=tolerance);
  if(existing>=0)frequencies[existing]=nominalFrequency;else frequencies.push(nominalFrequency);
 }
 // An inserted design frequency can lie before the last grid endpoint.
 frequencies.sort((a,b)=>a-b);
 const componentValue=component=>{
  if(!component||!['inductor','capacitor'].includes(component.type)||!Number.isFinite(component.value)||component.value<=0)throw new TypeError('The selected nominal component must have an inductor/capacitor type and a positive finite value.');
  return component;
 };
 const seriesReactance=(component,hz)=>{
  const omega=2*Math.PI*hz;
  return component.type==='inductor'?omega*component.value:-1/(omega*component.value);
 };
 const shuntSusceptance=(component,hz)=>{
  const omega=2*Math.PI*hz;
  return component.type==='inductor'?-1/(omega*component.value):omega*component.value;
 };
 const at=frequencyHz=>{
  const impedance={...loadPoint},viewFromLoad=[];
  for(const step of network.viewFromLoad){
   const start={...impedance};
   // A cascade step names its own component; single-section steps fall back
   // to the network-level series/shunt component exactly as before.
   const stepComponent=Object.prototype.hasOwnProperty.call(step,'component')?step.component:(step.kind==='series'?network.series:network.shunt);
   if(step.kind==='series'){
    const added=Math.abs(step.reactanceChange)<1e-15&&!stepComponent?0:seriesReactance(componentValue(stepComponent),frequencyHz);
    if(!Number.isFinite(added))throw new RangeError('A component reactance is outside the finite analysis range.');
    impedance.im+=added;
   }else if(step.kind==='shunt'){
    const admittance=admittanceFromImpedance(impedance);
    const added=Math.abs(step.susceptanceChange)<1e-15&&!stepComponent?0:shuntSusceptance(componentValue(stepComponent),frequencyHz);
    if(!Number.isFinite(added))throw new RangeError('A component susceptance is outside the finite analysis range.');
    admittance.im+=added;
    const transformed=impedanceFromAdmittance(admittance);
    impedance.re=transformed.re;impedance.im=transformed.im;
   }else throw new TypeError('Only the synthesized series/shunt L-network steps are supported.');
   viewFromLoad.push({kind:step.kind,start,end:{...impedance}});
  }
  const reflectionCoefficient=gammaFromImpedance(impedance,z0),reflectionMagnitude=Math.hypot(reflectionCoefficient.re,reflectionCoefficient.im);
  return {frequencyHz,inputImpedanceOhms:{...impedance},reflectionCoefficient,reflectionMagnitude,
   returnLossDb:reflectionMagnitude===0?null:-20*Math.log10(reflectionMagnitude),viewFromLoad};
 };
 return {model:'nominal-ideal-network-frequency-response',loadModel:'frequency-independent-complex-load',
  componentModel:'ideal-inductor: X=2πfL; ideal-capacitor: X=-1/(2πfC)',referenceOhms:z0,
  startFrequencyHz,endFrequencyHz,requestedRegularSampleCount:sampleCount,designFrequencyHz:nominalFrequency,
  topology:network.topology,points:frequencies.map(at),requiresMeasurementValidation:true,
  limitations:'Nominal network response for a constant complex load. No frequency-dependent load model, component losses, parasitics, tolerances, calibration or measured VNA sweep.'};
  }

  // Serialize calculated S11 samples, not measured RF or instrument evidence.
  export function serializeS1PResponse(response,{networkLabel='Ideal selected network'}={}) {
  if(!response||response.model!=='nominal-ideal-network-frequency-response'||!Array.isArray(response.points)||response.points.length<1||response.points.length>20000)throw new TypeError('A nonempty bounded calculated network frequency response is required.');
  if(typeof networkLabel!=='string'||!networkLabel.trim()||networkLabel.length>160||Array.from(networkLabel).some(ch=>{const code=ch.codePointAt(0);return code<32||code>126;}))throw new TypeError('Network label must be nonempty printable ASCII without line breaks, up to 160 characters.');
  const z0=reference(response.referenceOhms??50);
  const number=value=>{
   if(!Number.isFinite(value))throw new RangeError('Touchstone data must be finite.');
   return value===0?'0':Number(value.toPrecision(17)).toString();
  };
  const rows=[
   '! CALCULATED IDEAL LOSSLESS SELECTED-NETWORK INPUT-PLANE S11 - NOT MEASURED RF DATA.',
   '! FIXED ORIGINAL COMPLEX LOAD NETWORK DESIGN; L/C REACTANCES VARY WITH FREQUENCY.',
   '! NOT VNA EVIDENCE, AN ACHIEVED ANTENNA MATCH, OR A MEASURED S1P.',
   '! CONSTANT COMPLEX LOAD; REQUIRES MEASUREMENT VALIDATION.',
   '! requiresMeasurementValidation: true; calculated nominal input-plane response, not VNA evidence.',
   `! NETWORK: ${networkLabel}`,
   `# HZ S RI R ${number(z0)}`
  ];
  for(const data of response.points){
   if(!Number.isFinite(data.frequencyHz)||data.frequencyHz<=0||data.frequencyHz>300e9)throw new RangeError('S1P frequencies must be finite, positive and no more than 300 GHz.');
   point(data.reflectionCoefficient,'Exported reflection coefficient');
    if(Math.hypot(data.reflectionCoefficient.re,data.reflectionCoefficient.im)>1)throw new RangeError('Exported reflection magnitude exceeds the bounded passive S11 range.');
    rows.push(`${number(data.frequencyHz)} ${number(data.reflectionCoefficient.re)} ${number(data.reflectionCoefficient.im)}`);
  }
  return rows.join('\n')+'\n';
  }
