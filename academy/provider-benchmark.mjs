import {BENCHMARK_CASES,PROVIDERS,providerBenchmarkEligible} from './provider-catalog.mjs';

export const BENCHMARK_SCHEMA_VERSION=1;
export const BENCHMARK_STORAGE_KEY='vox-academy-provider-benchmarks-v1';
export const BENCHMARK_MAX_RECORDS=100;
export const BENCHMARK_EVIDENCE=Object.freeze(['offline_mock','provider_sandbox','owner_live']);
export const BENCHMARK_FAILURE_CODES=Object.freeze([
  'connect_failed','microphone_denied','session_timeout','provider_error',
  'playback_failed','video_missing','interruption_failed','other'
]);

const caseIds=new Set(BENCHMARK_CASES.map(test=>test.id));
const providerIds=new Set(PROVIDERS.map(provider=>provider.id));
const finiteMetric=(value,name,max=300000)=>{
  if(value==null)return null;
  if(typeof value!=='number'||!Number.isFinite(value)||value<0||value>max)
    throw new TypeError(`${name} must be a finite number between 0 and ${max}.`);
  return Math.round(value);
};
const rating=(value,name)=>{
  if(value==null)return null;
  if(!Number.isInteger(value)||value<1||value>5)throw new TypeError(`${name} must be an integer from 1 to 5.`);
  return value;
};
const isoTime=(value,name)=>{
  const stamp=Date.parse(value);
  if(typeof value!=='string'||!Number.isFinite(stamp))throw new TypeError(`${name} must be a valid timestamp.`);
  return new Date(stamp).toISOString();
};

// This record intentionally contains no prompt text, transcript, identity, or raw media.
export function createBenchmarkRecord(input={}){
  const providerId=input.providerId;
  if(!providerIds.has(providerId))throw new TypeError('Unknown benchmark provider.');
  if(!providerBenchmarkEligible(providerId)){
    const policy=PROVIDERS.find(provider=>provider.id===providerId)?.benchmarkPolicy;
    throw new TypeError(policy==='prohibited_by_current_terms'?'Current provider terms prohibit comparative benchmarking.':'Provider benchmarking requires terms review.');
  }
  if(!caseIds.has(input.caseId))throw new TypeError('Benchmark case must come from the synthetic prompt catalog.');
  if(!BENCHMARK_EVIDENCE.includes(input.evidenceKind))throw new TypeError('Benchmark evidence kind is required.');

  const startedAt=isoTime(input.startedAt,'startedAt');
  const endedAt=isoTime(input.endedAt,'endedAt');
  if(Date.parse(endedAt)<Date.parse(startedAt))throw new TypeError('endedAt cannot be earlier than startedAt.');
  const outcome=input.outcome;
  if(!['completed','failed','not_run'].includes(outcome))throw new TypeError('Invalid benchmark outcome.');
  const failureCode=input.failureCode??null;
  if(failureCode!==null&&!BENCHMARK_FAILURE_CODES.includes(failureCode))throw new TypeError('Invalid benchmark failure code.');
  if(outcome==='failed'&&!failureCode)throw new TypeError('A failed benchmark requires a safe failure code.');
  if(outcome!=='failed'&&failureCode)throw new TypeError('Only failed records may include a failure code.');

  const interruptCount=input.interruptCount??0,unhandledInterruptCount=input.unhandledInterruptCount??0;
  if(!Number.isInteger(interruptCount)||interruptCount<0||interruptCount>50||
    !Number.isInteger(unhandledInterruptCount)||unhandledInterruptCount<0||unhandledInterruptCount>interruptCount)
    throw new TypeError('Interruption counts are outside the supported range.');

  const cost=input.cost||{};
  const costBasis=cost.basis??'not_recorded';
  if(!['vendor_usage','owner_estimate','not_recorded'].includes(costBasis))throw new TypeError('Invalid cost basis.');
  let costAmount=null,costCurrency=null;
  if(costBasis==='not_recorded'){
    if(cost.amount!=null||cost.currency!=null)throw new TypeError('Unattributed cost values are not accepted.');
  }else{
    if(typeof cost.amount!=='number'||!Number.isFinite(cost.amount)||cost.amount<0||cost.amount>10000)
      throw new TypeError('Recorded cost must be a finite nonnegative amount.');
    if(typeof cost.currency!=='string'||!/^[A-Z]{3}$/.test(cost.currency))throw new TypeError('Cost currency must be a three-letter uppercase code.');
    costAmount=Math.round(cost.amount*10000)/10000;costCurrency=cost.currency;
  }

  const providerVersion=typeof input.providerVersion==='string'?input.providerVersion.trim():'';
  if(providerVersion.length>80||!/^[A-Za-z0-9._:+-]*$/.test(providerVersion)||/^(?:sk-|nk_|ek_|st_)/i.test(providerVersion))
    throw new TypeError('Provider version must be a short non-sensitive identifier.');
  return Object.freeze({
    schemaVersion:BENCHMARK_SCHEMA_VERSION,
    suite:'vox-synthetic-chem01-v1',
    synthetic:true,
    providerId,
    providerVersion,
    caseId:input.caseId,
    evidenceKind:input.evidenceKind,
    startedAt,
    endedAt,
    outcome,
    firstAudioMs:finiteMetric(input.firstAudioMs,'firstAudioMs'),
    firstVideoFrameMs:finiteMetric(input.firstVideoFrameMs,'firstVideoFrameMs'),
    turnCompleteMs:finiteMetric(input.turnCompleteMs,'turnCompleteMs'),
    interruptionToSilenceMs:finiteMetric(input.interruptionToSilenceMs,'interruptionToSilenceMs'),
    interruptCount,
    unhandledInterruptCount,
    visualSyncScore:rating(input.visualSyncScore,'visualSyncScore'),
    manualRealismScore:rating(input.manualRealismScore,'manualRealismScore'),
    cost:Object.freeze({amount:costAmount,currency:costCurrency,basis:costBasis}),
    failureCode
  });
}

function defaultStorage(){
  try{return globalThis.localStorage}catch{return null}
}

// Benchmark observations are synthetic owner-side measurements, kept in this
// browser only. Re-validation strips any accidentally added free text/identity.
export function loadBenchmarkRecords(storage=defaultStorage()){
  if(!storage||typeof storage.getItem!=='function')return [];
  let parsed;
  try{parsed=JSON.parse(storage.getItem(BENCHMARK_STORAGE_KEY)||'[]')}catch{return []}
  if(!Array.isArray(parsed))return [];
  const records=[];
  for(const item of parsed.slice(-BENCHMARK_MAX_RECORDS)){
    try{records.push(createBenchmarkRecord(item))}catch{}
  }
  return records;
}

export function saveBenchmarkRecord(input,storage=defaultStorage()){
  if(!storage||typeof storage.setItem!=='function')throw new Error('Browser-local benchmark storage is unavailable.');
  const record=createBenchmarkRecord(input);
  const records=[...loadBenchmarkRecords(storage),record].slice(-BENCHMARK_MAX_RECORDS);
  storage.setItem(BENCHMARK_STORAGE_KEY,JSON.stringify(records));
  return record;
}

export function clearBenchmarkRecords(storage=defaultStorage()){
  if(storage&&typeof storage.removeItem==='function')storage.removeItem(BENCHMARK_STORAGE_KEY);
}
