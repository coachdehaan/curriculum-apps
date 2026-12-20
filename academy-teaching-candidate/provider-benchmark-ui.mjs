import {BENCHMARK_CASES,providerBenchmarkEligible} from './provider-catalog.mjs?build=teaching-candidate-r7';
import {clearBenchmarkRecords,loadBenchmarkRecords,saveBenchmarkRecord} from './provider-benchmark.mjs?build=teaching-candidate-r7';

const SILENCE_LIMIT_MS=2000;

// This recorder only observes a session the owner starts through the Academy.
// It never starts a provider, sends the synthetic prompt, or stores conversation data.
export function mountProviderBenchmark({panel,doc=globalThis.document,win=globalThis.window,getProvider=()=>null,getVoice=()=>null,isActive=()=>false,storage}={}){
  if(!panel||!doc)return{refresh(){},start(){},observeEvent(){},markInterrupt(){},cancel(){},videoFrame(){}};
  const $=selector=>panel.querySelector(selector);
  const caseSelect=$('[data-benchmark-case]'),prompt=$('[data-benchmark-prompt]');
  const status=$('[data-benchmark-status]'),metrics=$('[data-benchmark-live-metrics]');
  const armButton=$('[data-benchmark-arm]'),finishButton=$('[data-benchmark-finish]');
  const failedButton=$('[data-benchmark-failed]'),failureSelect=$('[data-benchmark-failure]');
  const syncSelect=$('[data-benchmark-sync]'),realismSelect=$('[data-benchmark-realism]');
  const costBasis=$('[data-benchmark-cost-basis]'),costAmount=$('[data-benchmark-cost-amount]');
  const providerVersion=$('[data-benchmark-version]'),recordsElement=$('[data-benchmark-records]');
  const exportButton=$('[data-benchmark-export]'),clearButton=$('[data-benchmark-clear]');
  let records=loadBenchmarkRecords(storage),armed=null,run=null;

  function selectedCase(){return BENCHMARK_CASES.find(item=>item.id===caseSelect?.value)||BENCHMARK_CASES[0]}
  function time(value){return value==null?'—':String(value)+' ms'}
  function score(value){return value==null?'Not rated':String(value)+'/5'}
  function valueOf(select){return select?.value===''||!select?null:Number(select.value)}
  function setStatus(message){if(status)status.textContent=message}
  function renderRecords(){
    if(!recordsElement)return;
    recordsElement.replaceChildren();
    for(const record of records.slice(-10).reverse()){
      const row=doc.createElement('p');
      row.textContent=record.providerId+' · '+record.caseId+' · '+record.outcome+' · first audio '+time(record.firstAudioMs)+' · first video '+time(record.firstVideoFrameMs)+' · turn '+time(record.turnCompleteMs)+' · interruption '+time(record.interruptionToSilenceMs)+' · sync '+score(record.visualSyncScore)+' · realism '+score(record.manualRealismScore);
      recordsElement.append(row);
    }
    if(exportButton)exportButton.disabled=records.length===0;
    if(clearButton)clearButton.disabled=records.length===0;
  }
  function render(){
    const item=selectedCase(),provider=getProvider();
    if(prompt)prompt.textContent=item?.prompt||'Select a synthetic lesson prompt.';
    if(caseSelect)caseSelect.disabled=!!run||!!armed;
    if(armButton)armButton.disabled=!!run||!!armed||isActive()||!provider?.available||!getVoice()||!providerBenchmarkEligible(provider.id);
    if(finishButton)finishButton.disabled=!run;
    if(failedButton)failedButton.disabled=!run;
    if(metrics){
      metrics.textContent=run?
        'First audio '+time(run.firstAudioMs)+' · first video '+time(run.firstVideoFrameMs)+' · completed turn '+time(run.turnCompleteMs)+' · interruption to silence '+time(run.interruptionToSilenceMs):
        'No observation is armed.';
    }
    if(armed&&status)status.textContent='Armed for '+armed.providerId+'. Start the regular Academy voice session to begin timing.';
    renderRecords();
  }
  function arm(){
    const provider=getProvider();
    if(!provider?.available||!getVoice()||!providerBenchmarkEligible(provider.id)){
      setStatus('This provider is not available for benchmarking under the current adapter and policy gates.');
      return;
    }
    if(isActive()){setStatus('Stop the current voice session before arming an observation.');return}
    armed={providerId:provider.id,caseId:selectedCase().id};
    setStatus('Armed for '+provider.id+'. This does not start a session or send a prompt.');
    render();
  }
  function start(){
    if(!armed)return;
    if(armed.providerId!==getProvider()?.id){armed=null;setStatus('Provider changed; arm a new observation.');render();return}
    const now=performance.now();
    run={...armed,evidenceKind:armed.providerId==='liveavatar'?'provider_sandbox':'owner_live',
      startedAt:new Date().toISOString(),startedMs:now,firstAudioMs:null,firstVideoFrameMs:null,
      turnCompleteMs:null,interruptionToSilenceMs:null,interrupts:[]};
    armed=null;
    setStatus('Timing '+run.caseId+' with '+run.providerId+'. Read the displayed synthetic prompt aloud.');
    render();
  }
  function resolveInterruption(now){
    const pending=run?.interrupts.find(item=>item.latencyMs===null);
    if(!pending)return;
    pending.latencyMs=Math.max(0,Math.round(now-pending.at));
    if(run.interruptionToSilenceMs===null)run.interruptionToSilenceMs=pending.latencyMs;
  }
  function observeEvent(event){
    if(!run||!event||typeof event.phase!=='string')return;
    const now=performance.now(),elapsed=Math.max(0,Math.round(now-run.startedMs));
    if(event.phase==='playback_started'&&run.firstAudioMs===null)run.firstAudioMs=elapsed;
    if(event.phase==='interrupted')resolveInterruption(now);
    if(event.phase==='playback_ended'){
      const pending=run.interrupts.some(item=>item.latencyMs===null);
      if(pending)resolveInterruption(now);
      else if(run.turnCompleteMs===null)run.turnCompleteMs=elapsed;
    }
    render();
  }
  function markInterrupt(){
    if(!run)return;
    run.interrupts.push({at:performance.now(),latencyMs:null});
    render();
  }
  function videoFrame(){
    if(run&&run.firstVideoFrameMs===null){
      run.firstVideoFrameMs=Math.max(0,Math.round(performance.now()-run.startedMs));
      render();
    }
  }
  function complete(outcome){
    if(!run)return;
    const endedAt=new Date().toISOString();
    const failureCode=outcome==='failed'?failureSelect?.value:null;
    if(outcome==='completed'&&run.firstAudioMs===null){
      setStatus('No first-audio event was observed. Save this as a failure if the session did not produce speech.');
      return;
    }
    if(outcome==='failed'&&!failureCode){setStatus('Choose a safe failure category before saving.');return}
    const basis=costBasis?.value||'not_recorded',amountText=costAmount?.value?.trim()||'';
    let cost={basis};
    if(basis!=='not_recorded'){
      if(!amountText||!Number.isFinite(Number(amountText))){setStatus('Enter the owner or vendor-reported USD amount, or choose “Not recorded”.');return}
      cost={basis,amount:Number(amountText),currency:'USD'};
    }
    const unresolved=run.interrupts.filter(item=>item.latencyMs===null||item.latencyMs>SILENCE_LIMIT_MS).length;
    try{
      const record=saveBenchmarkRecord({providerId:run.providerId,providerVersion:providerVersion?.value||'',
        caseId:run.caseId,evidenceKind:run.evidenceKind,startedAt:run.startedAt,endedAt,outcome,
        failureCode:outcome==='failed'?failureCode:null,firstAudioMs:run.firstAudioMs,
        firstVideoFrameMs:run.firstVideoFrameMs,turnCompleteMs:run.turnCompleteMs,
        interruptionToSilenceMs:run.interruptionToSilenceMs,interruptCount:run.interrupts.length,
        unhandledInterruptCount:unresolved,visualSyncScore:valueOf(syncSelect),manualRealismScore:valueOf(realismSelect),cost},storage);
      records=[...records,record].slice(-100);run=null;armed=null;
      setStatus('Saved '+record.evidenceKind+' observation in this browser only. No transcript or media was saved.');
      render();
    }catch(error){setStatus(error?.message||'The observation could not be saved.')}
  }
  function exportRecords(){
    if(!records.length||!win?.URL?.createObjectURL||typeof win.Blob!=='function')return;
    const blob=new win.Blob([JSON.stringify(records,null,2)],{type:'application/json'});
    const url=win.URL.createObjectURL(blob),link=doc.createElement('a');
    link.href=url;link.download='vox-synthetic-provider-benchmarks.json';link.click();
    win.URL.revokeObjectURL(url);
  }
  function clearRecords(){
    if(!records.length)return;
    if(typeof win?.confirm==='function'&&!win.confirm('Clear benchmark observations saved in this browser?'))return;
    clearBenchmarkRecords(storage);records=[];setStatus('Browser-local benchmark observations cleared.');render();
  }

  if(caseSelect){
    for(const item of BENCHMARK_CASES){const option=doc.createElement('option');option.value=item.id;option.textContent=item.id;caseSelect.append(option)}
    caseSelect.value=BENCHMARK_CASES[0].id;
  }
  armButton?.addEventListener('click',arm);
  finishButton?.addEventListener('click',()=>complete('completed'));
  failedButton?.addEventListener('click',()=>complete('failed'));
  exportButton?.addEventListener('click',exportRecords);
  clearButton?.addEventListener('click',clearRecords);
  for(const field of [caseSelect,failureSelect,syncSelect,realismSelect,costBasis,costAmount,providerVersion])
    field?.addEventListener('change',render);
  const video=doc.getElementById('vox-teacher-video');
  video?.addEventListener('loadeddata',videoFrame);
  video?.addEventListener('playing',videoFrame);
  render();
  return{refresh:render,start,observeEvent,markInterrupt,videoFrame,
    cancel(message='Observation cancelled.') {armed=null;run=null;setStatus(message);render()},
    finishFailed:()=>complete('failed')};
}
