import {OpenAIRealtimeVoice} from './realtime-voice.mjs?build=history-entry-20261217-r1';
import {assertConversationAdapter} from './conversation-adapter.mjs?build=diagnostics-20261215-r1';
import {normalizeProviderCatalog,providerStatusText,unavailableProviderCatalog,PROVIDERS} from './provider-catalog.mjs?build=vox-v1-20261211-r9';
import {createLiveAvatarAdapter} from './liveavatar-adapter.mjs?build=diagnostics-20261215-r1';
import {CLASSROOM_TOOL_DEFINITIONS} from './classroom-tools.mjs?build=history-entry-20261217-r1';
import {OWNER_MEMORY_TOOL_DEFINITIONS,OWNER_MEMORY_TOOL_NAMES} from './owner-memory-tools.mjs?build=vox-v1-20261214-search-r1';
import {CLASSROOM_TOOL_NAMES} from './classroom-tools.mjs?build=history-entry-20261217-r1';
import {normalizeVoiceDiagnostic} from './voice-diagnostics.mjs?build=diagnostics-20261215-r1';
import {mountProviderBenchmark} from './provider-benchmark-ui.mjs?build=vox-v1-20261211-r8';

// Stable controller; the existing Academy owns identity, state and timeline writes.
export function mountVoicePanel({host=window.academyVoiceHost,panel=document.getElementById('vox-live-panel'),doc=document,win=window,media=navigator.mediaDevices,Peer=window.RTCPeerConnection,createVoice=options=>new OpenAIRealtimeVoice(options),providerAdapters={}}={}){
  const $=selector=>panel.querySelector(selector),label=$('[data-voice-status]'),saved=$('[data-voice-save-status]'),rows=$('[data-voice-rows]');
  const providerSelect=$('[data-voice-provider]'),providerStatus=$('[data-provider-status]'),providerEligibility=$('[data-provider-eligibility]'),providerChoices=$('[data-provider-choices]');
  const supported=!!media?.getUserMedia&&typeof Peer==='function'&&win.isSecureContext;
  let binding=null,queue=[],flushing=null,transportState='disconnected',attempted=false,saveFailed=false,lastError='',micMuted=false,audioMuted=false,providerReadiness=null,providerReadinessState='not_checked',providerCatalogState='not_checked',providerRefreshEpoch=0;
  let queueFailure='',retryTimer=null,retryCount=0,rejectedDiagnostics=0;
  let medullaPrefetchScope='',medullaPrefetchId=null,medullaPrefetchPromise=null,contextDecisionScope='',teacherPreparation=null;
  let floorMode='tutor',floorState=null,floorScope='';
  let teachingRole='mr_vox',teachingReceipt=null;
  const toolOperations=new Map();
  let lastDiagnostic='No diagnostic events in this session.';
  function diagnostic(value,snapshot=binding){
    if(!snapshot?.reserved)return;
    const receipt=normalizeVoiceDiagnostic(value,isOwnerConversation(snapshot)?OWNER_MEMORY_TOOL_NAMES:CLASSROOM_TOOL_NAMES);
    if(!receipt)return;
    lastDiagnostic=receipt.kind==='tool'?`${receipt.tool} · ${receipt.outcome} · ${receipt.elapsed_ms??'unknown'} ms`:`Interruption · ${receipt.outcome.replaceAll('_',' ')}${receipt.elapsed_ms===null?'':` · ${receipt.elapsed_ms} ms`}`;
    const status=$('[data-voice-diagnostic]');if(status)status.textContent=lastDiagnostic;
    enqueue(isOwnerConversation(snapshot)?'conversation_event':'event',{run_id:snapshot.run_id,event_key:crypto.randomUUID(),phase:'diagnostic_receipt',text:JSON.stringify(receipt)},snapshot);
  }
  let selectedProviderId='openai_local',providerStates=typeof host.providerCatalog==='function'?unavailableProviderCatalog():normalizeProviderCatalog(null,{openAIEnabled:!!host.enabled()}),voice=null,adapterEpoch=0;
  const observedTranscripts=new Map(),confirmedTranscripts=new Map();
  const scope=s=>s?JSON.stringify([s.learner,s.session_id]):'';
  const isOwnerConversation=s=>s?.purpose==='OWNER_CONVERSATION';
  const isTranscript=item=>item.action==='event'&&['assistant_transcript','question_transcript'].includes(item.body.phase);
  function record(map,key,id){if(!map.has(key))map.set(key,new Set());map.get(key).add(id)}
  const active=()=>['connecting','responding','listening','speaking','interrupted','playback_blocked','stopping'].includes(transportState);
  const phrases={responding:'Mr. Vox is preparing a response. You can interrupt.',connecting:'Connecting to Mr. Vox…',listening:'Listening — speak to Mr. Vox.',speaking:'Mr. Vox is speaking. You can interrupt.',stopping:'Finishing the last transcript before saving memory…',playback_blocked:'Audio needs a click. Choose Play voice.',disconnected:'Microphone and voice stopped. You can continue by text.',error:'Voice connection failed. Microphone stopped. You can continue by text.',provider_error:'The voice provider reported an error. Microphone stopped. You can continue by text.'};
  const providerFor=id=>providerStates.find(p=>p.id===id)||providerStates[0];
  const benchmark=mountProviderBenchmark({panel,doc,win,getProvider:()=>providerFor(selectedProviderId),getVoice:()=>voice,isActive:active});
  const factoryFor=id=>id==='openai_local'?createVoice:id==='liveavatar'?(providerAdapters[id]||((options)=>createLiveAvatarAdapter({...options,createConversation:createVoice,host,getBinding:()=>binding,win,doc}))):providerAdapters[id];
  const adapterInstalled=id=>typeof factoryFor(id)==='function';
  function renderProviderSettings(){
    if(providerSelect)providerSelect.value=selectedProviderId;
    const selected=providerFor(selectedProviderId);if(!selected)return;
    const focusProviderPath=$('[data-focus-provider-path]');if(focusProviderPath)focusProviderPath.textContent=selected.label;
    const readiness=selected.available&&!adapterInstalled(selected.id)?'Server configured; browser adapter is not installed':providerStatusText(selected);
    const gateLabels={ready:'ready',enable_flag_ok:'enable flag',owner_approval_ok:'owner approval',api_key_present:'OpenAI key present',owner_binding_present:'owner binding configured',owner_binding_matches:'owner binding matches',model_allowed:'Realtime model allowed'};
    const gateFacts=Object.entries(providerReadiness||{}).filter(([key,value])=>key==='ready'||typeof value==='boolean').map(([key,value])=>`${gateLabels[key]||key}=${value?'yes':'no'}`);
    const diagnostics=!selected.available||!host.enabled()?` Runtime check: ${providerReadinessState}${gateFacts.length?` [${gateFacts.join(', ')}]`:''}; bootstrap availability=${host.enabled()?'yes':'no'}.`:'';
    if(providerStatus)providerStatus.textContent=`${selected.label}: ${readiness}.${selected.reason?' '+selected.reason:''}${diagnostics}`;
    if(providerEligibility)providerEligibility.textContent=selected.studentEligibility==='owner_only'?'Eligibility: owner-only test with fictional learners.':selected.studentEligibility==='not_eligible_under_current_beta'?'Eligibility: not available for learners under 18 under current published Beta policy.':`Eligibility: ${selected.studentEligibility.replaceAll('_',' ')}; student use remains disabled until verified.`;
    if(providerChoices){const choices=[['Personas',selected.personas],['Voices',selected.voices],['Models',selected.models]].filter(([,values])=>values.length).map(([name,values])=>`${name}: ${values.join(', ')}`);providerChoices.textContent=choices.length?choices.join(' · '):'Persona, voice and model choices will appear after the provider adapter is configured.'}
  }
  function makeAdapter(id){
    const factory=factoryFor(id);
    if(typeof factory!=='function')return null;
    const generation=++adapterEpoch;
    const adapter=assertConversationAdapter(factory({media:media||{},Peer:Peer||null,onInputState:()=>status(),
      onStatus:s=>{
        if(generation!==adapterEpoch)return;
        const wasActive=active(),previous=transportState;transportState=s;
        if(s==='listening'&&previous==='connecting'&&binding?.reserved&&!isOwnerConversation(binding)){
          const board=host.classroomBoard?.();if(board)voice?.setContext?.({type:'teaching_board',board});
        }
        if(!active())attempted=false;
        if(wasActive&&!active()){
          win.dispatchEvent(new Event('academy-class-stopped'));
          if(s!=='owner_stop'&&binding?.reserved&&isOwnerConversation(binding)&&typeof host.closeOwnerConversation==='function')void host.closeOwnerConversation({conversation_id:binding.session_id});
        }
        host.onVoiceState?.(s);win.academyTeacherStage?.setVoiceState?.(s);
        if(s==='connecting')lastError='';status();
      },
      onRemoteAudioStream:stream=>{if(generation===adapterEpoch)win.academyTeacherStage?.setAudioStream?.(stream)},
      onRemoteVideoStream:stream=>{if(generation===adapterEpoch)win.academyTeacherStage?.setVideoStream?.(stream)},
      onToolCall:async call=>{
        if(generation!==adapterEpoch||!binding?.reserved)return{ok:false,error:'The requested action could not be confirmed.'};
        const snapshot=binding,started=performance.now();let outcome='error';
        const key=`${binding.run_id}:${call.call_id}`;
        if(!toolOperations.has(key))toolOperations.set(key,crypto.randomUUID());
        while(toolOperations.size>100)toolOperations.delete(toolOperations.keys().next().value);
        try{
          const result=isOwnerConversation(snapshot)?(typeof host.ownerMemoryTool==='function'?await host.ownerMemoryTool({...call,operation_id:toolOperations.get(key),conversation_id:snapshot.session_id,run_id:snapshot.run_id}):{ok:false}):
            (typeof host.classroomTool==='function'?await host.classroomTool({...call,operation_id:toolOperations.get(key),learner:snapshot.learner,session_id:snapshot.session_id,run_id:snapshot.run_id}):{ok:false});
          outcome=result?.ok===true?'confirmed':'unconfirmed';return result;
        }finally{diagnostic({kind:'tool',tool:call.name,outcome,elapsed_ms:Math.min(120000,Math.max(0,Math.round(performance.now()-started)))},snapshot)}
      },
      onEvent:e=>{if(generation===adapterEpoch&&e.phase==='input_state'){status();return}if(generation===adapterEpoch&&e.phase==='teacher_floor_status'){try{floorState=JSON.parse(e.text);renderFloor()}catch{};status();return}if(generation===adapterEpoch&&e.phase==='visual_frame_status'){try{win.dispatchEvent(new CustomEvent('academy-visual-frame-status',{detail:JSON.parse(e.text)}))}catch{};return}if(generation===adapterEpoch&&binding?.reserved){
        if(e.phase==='interrupted'){try{const data=JSON.parse(e.text);diagnostic({kind:'interruption',outcome:'buffer_cleared',reason:data.reason,elapsed_ms:data.interruption_to_silence_ms??null})}catch{}}
        benchmark.observeEvent(e);
        if(isOwnerConversation(binding)){
          if(['assistant_transcript','question_transcript'].includes(e.phase))host.onConversationTranscript?.({...e,conversation_id:binding.session_id});
          else enqueue('conversation_event',{run_id:binding.run_id,...e},binding);
          return;
        }
        // Lesson events have a strict wire format. Provider turn metadata is
        // retained for owner conversations and must not invalidate this save.
        const {phase,event_key,text}=e;
        enqueue('event',{run_id:binding.run_id,phase,event_key,text:typeof text==='string'?text.slice(0,4000):''});
      }}
    }));
    if(adapter.capabilities.features.toolCalls)adapter.setTools(CLASSROOM_TOOL_DEFINITIONS);
    return adapter;
  }
  voice=makeAdapter(selectedProviderId);
  function renderFloor(){
    const box=$('[data-floor-controls]');if(box)box.hidden=true;
  }
  function status(){
    const s=host.snapshot(),conversation=isOwnerConversation(s),available=s&&(conversation?s.view==='conversation':s.view==='lesson'&&s.purpose==='LEARNING')&&s.connected!==false&&!s.busy&&!s.pending;
    const roleControl=$('[data-teaching-role-control]'),roleSelect=$('[data-teaching-role]'),teachingStatus=$('[data-teaching-status]'),teachingText=$('[data-teaching-status-text]');
    if(roleControl)roleControl.hidden=!s||conversation||s.purpose!=='LEARNING';
    if(roleSelect){roleSelect.value=teachingRole;roleSelect.disabled=active()||attempted||!!s?.busy||!!s?.pending}
    if(teachingStatus)teachingStatus.hidden=!s||conversation||s.purpose!=='LEARNING';
    if(teachingText){const r=teachingReceipt?.scope===preparationScope(s)?teachingReceipt:null,t=r?.teaching;
      teachingText.textContent=t?'Role '+t.role+' · '+t.version+' · methods '+(t.categories.join(', ')||'general')+' · approved examples '+t.approved_examples+' · '+r.inclusion+' · '+r.elapsed_ms+' ms'+
        (r.core?' · core '+r.core.source+' r'+r.core.revision:'')+(r.persona?' · persona '+r.persona.source+' r'+r.persona.revision:'')+
        (r.memory?' · learner memory '+r.memory:'')+(Number.isFinite(r.issuance_ms)?' · issuance '+r.issuance_ms+' ms':'')+'. Answer quality unmeasured.':'Teaching context has not been checked.'}
    const selected=providerFor(selectedProviderId),providerReady=!!selected?.available&&!!voice;
    const startButton=$('[data-voice-start]'),voiceActive=active(),gateSummary=`Start gates: browser=${supported?'ready':'blocked'}, provider=${providerReady?'ready':'blocked'}, connected=${s?.connected===false?'no':'yes'}, busy=${s?.busy?'yes':'no'}, pending=${s?.pending?'yes':'no'}, active=${voiceActive?'yes':'no'}, attempted=${attempted?'yes':'no'}, queue=${queue.length}`;
    startButton.hidden=!s||voiceActive;
    startButton.textContent=conversation?'Start voice conversation':'Start Live Class';
    const trial=panel.querySelector('.voice-trial-note');if(trial)trial.textContent=conversation?'Private owner conversation · up to 60 minutes':'Fictional learner lesson · up to 60 minutes';
    const boardReady=conversation||typeof s?.teacher_scope!=='string'||!!s.teacher_scope;
    startButton.disabled=!supported||!providerReady||!available||!boardReady||voiceActive||attempted||queue.length>0;
    startButton.title=gateSummary;
    const needsContext=!!s&&contextDecisionScope===preparationScope(s)&&!voiceActive;
    if($('[data-context-retry]'))$('[data-context-retry]').hidden=!needsContext;
    if($('[data-context-continue]'))$('[data-context-continue]').hidden=!needsContext;
    const prep=$('[data-teacher-preparation]');
    if(prep)prep.textContent=teacherPreparation?.scope===preparationScope(s)?teacherPreparation.text:'';
    // Stop remains usable during every Academy save and re-render.
    $('[data-voice-stop]').textContent=conversation?'Save session & start fresh':'End live class';
    $('[data-voice-stop]').hidden=!voiceActive;
    $('[data-voice-stop]').disabled=!active();
    $('[data-voice-interrupt]').hidden=!['responding','speaking'].includes(transportState);
    $('[data-voice-interrupt]').disabled=!['responding','speaking'].includes(transportState);
    $('[data-voice-mic]').hidden=!voiceActive;
    $('[data-voice-mic]').disabled=!active();
    $('[data-voice-audio]').disabled=!active();
    $('[data-voice-mic]').textContent=micMuted?'Unmute microphone':'Mute microphone';
    $('[data-voice-audio]').textContent=audioMuted?'Unmute audio':'Mute audio';
    $('[data-voice-mic]').setAttribute('aria-pressed',String(micMuted));
    $('[data-voice-audio]').setAttribute('aria-pressed',String(audioMuted));
    $('[data-voice-play]').hidden=transportState!=='playback_blocked';
    $('[data-voice-retry]').hidden=!saveFailed||queue.length===0;
    $('[data-voice-retry]').disabled=!!s?.busy||!!s?.pending||!!flushing;
    const input=voice?.inputState?.();
    const listeningText=micMuted?'Voice connected. Microphone muted.':input?.unavailable||!input?.enabled?'Voice connected. Microphone input is unavailable.':'Voice connected. Listening for your question.';
    if(voiceActive)label.textContent=lastError||(transportState==='listening'?listeningText:transportState==='interrupted'?'Interrupted. '+listeningText:phrases[transportState]);
    else if(lastError)label.textContent=lastError;
    else if(attempted)label.textContent='Voice start is still settling. Wait for the connection result before trying again. '+gateSummary;
    else if(!boardReady)label.textContent='Open the lesson board before starting voice.';
    else if(!supported)label.textContent='Microphone unavailable here. You can continue by text.';
    else if(!s)label.textContent='Open a private conversation to talk to Mr. Vox. '+gateSummary;
    else if(s.connected===false)label.textContent='Academy connection is unavailable. Reconnect before starting voice. '+gateSummary;
    else if(s.busy||s.pending)label.textContent='A save or session close is still being finalized. Wait for it to finish before starting voice. '+gateSummary;
    else if(queue.length)label.textContent=saveFailed?'A voice status update is not confirmed. Use Retry before starting another voice session. '+gateSummary:`Waiting to reconcile ${queue.length} voice status update(s) before starting. `+gateSummary;
    else if(!providerReady){const checks=Object.entries(providerReadiness||{}).filter(([,value])=>typeof value==='boolean').map(([key,value])=>key+'='+(value?'yes':'no')).join(', ');const enabled=typeof host.enabled==='function'&&host.enabled()===true;const catalog=' Provider catalog='+providerCatalogState+'; configured='+(selected?.configured===true?'yes':'no')+'; adapter='+(selected?.adapterReady===true?'yes':'no')+'; available='+(selected?.available===true?'yes':'no')+'; status='+(selected?.status||'unknown')+'.';const detail=' Runtime readiness='+providerReadinessState+(checks?' ['+checks+']':'')+'; bootstrap voice='+(enabled?'yes':'no')+'.'+catalog;label.textContent=(selected?.label||'Selected provider')+' is unavailable. '+(selected?providerStatusText(selected):'Choose an available provider.')+detail+' '+gateSummary}
    else if(!available)label.textContent=conversation?'Open a private conversation to talk to Mr. Vox. '+gateSummary:'Open a learning lesson to talk to Mr. Vox. '+gateSummary;
    else label.textContent=conversation?'Ready for a private conversation. The microphone starts only when you choose Start.':'Ready to connect. The microphone starts only when you choose Start.';
    const key=scope(s),confirmed=confirmedTranscripts.get(key)?.size||0,observed=observedTranscripts.get(key)?.size||0;
    saved.textContent=conversation?'Conversation transcripts stay in this page only; no learner record is created.':saveFailed?'Timeline save unconfirmed ('+queueFailure+'). Retry the original save before leaving this page.':queue.length?'Saving voice timeline…':confirmed?`${confirmed} transcript${confirmed===1?'':'s'} confirmed saved; AI text remains unverified.`:observed?'Transcript observed; save not yet confirmed.':host.voiceEvents().some(e=>e.learner_id===s?.learner&&e.session_id===s?.session_id)?'Saved transcript history retrieved for this session.':binding?.reserved&&scope(binding)===key?'Voice session reserved. No transcript received or confirmed saved.':'No voice transcript received for this session.';
    if(rejectedDiagnostics&&!conversation)saved.textContent+=' '+rejectedDiagnostics+' optional diagnostic receipt(s) were rejected.';
    renderProviderSettings();benchmark.refresh();renderFloor();
  }
  const preparationScope=s=>s?JSON.stringify([scope(s),s.teacher_scope||'',s.purpose,s.context_revision||0,isOwnerConversation(s)?s.private_classroom||'owner':teachingRole]):'';
  function ensureMedullaPrefetch(s=host.snapshot()){
    const ownerMode=isOwnerConversation(s);
    const prefetch=host.prefetchContext;
    const key=s&&((ownerMode&&s.view==='conversation')||s.view==='lesson'&&s.purpose==='LEARNING')&&s.connected!==false&&host.medullaEnabled?.()===true&&typeof prefetch==='function'?preparationScope(s):'';
    if(!key){medullaPrefetchScope='';medullaPrefetchId=null;medullaPrefetchPromise=null;teacherPreparation=null;return Promise.resolve(null)}
    if(key===medullaPrefetchScope)return medullaPrefetchPromise||Promise.resolve(medullaPrefetchId);
    medullaPrefetchScope=key;medullaPrefetchId=null;teacherPreparation={scope:key,text:'Preparing conversation context…'};contextDecisionScope='';
    medullaPrefetchPromise=Promise.resolve().then(()=>ownerMode?host.prefetchOwnerConversation({conversation_id:s.session_id}):host.prefetchContext({learner:s.learner,session_id:s.session_id})).then(result=>{
      const requestId=result?.result?.request_id||result?.request_id;
      if(medullaPrefetchScope===key&&typeof requestId==='string'&&/^[A-Za-z0-9_-]{1,64}$/.test(requestId))medullaPrefetchId=requestId;
      if(medullaPrefetchScope===key&&typeof host.prepareContext==='function'){
        const body=ownerMode?{conversation_id:s.session_id}:{learner:s.learner,session_id:s.session_id};
        if(ownerMode&&s.private_classroom)body.private_classroom=s.private_classroom;
        if(!ownerMode&&teachingRole!=='mr_vox')body.teacher_role=teachingRole;
        if(medullaPrefetchId)body.medulla_prefetch_id=medullaPrefetchId;
        if(!ownerMode&&s.teacher_scope)body.teacher_scope=s.teacher_scope;
        void host.prepareContext(body,ownerMode).then(response=>{
          if(medullaPrefetchScope!==key)return;
          const r=response?.result;
          if(!ownerMode&&r?.teaching)teachingReceipt={scope:key,teaching:r.teaching,inclusion:'prepared only',elapsed_ms:r.elapsed_ms,core:r.core,persona:r.persona,memory:r.memory};
          const sources=r?.core?' Core '+r.core.source+' r'+r.core.revision+'.':'';
          teacherPreparation={scope:key,text:r?.ready===true?'Context ready before voice · '+r.elapsed_ms+' ms.'+sources:'Context was not confirmed. Retry or start with available context.'};
          if(r?.ready!==true&&!active())contextDecisionScope=key;
          status();
        }).catch(()=>{
          if(medullaPrefetchScope!==key)return;
          teacherPreparation={scope:key,text:'Context check was not confirmed. Retry or start with available context.'};
          if(!active())contextDecisionScope=key;
          status();
        });
      }
      return medullaPrefetchId;
    }).catch(()=>null);
    return medullaPrefetchPromise;
  }
  async function readyMedullaPrefetch(s){
    let timer;
    try{return await Promise.race([ensureMedullaPrefetch(s),new Promise(resolve=>{timer=setTimeout(()=>resolve(null),1500)})])}
    finally{clearTimeout(timer)}
  }
  function flush(){
    if(flushing)return flushing;
    clearTimeout(retryTimer);retryTimer=null;
    flushing=(async()=>{
      try{
        while(queue.length){
          const item=queue[0];let receipt;
          try{receipt=await host.post(item.action,item.body)}
          catch(error){
            // A permanently rejected optional diagnostic cannot be repaired by
            // retrying it. Keep the rejection visible and continue saving
            // transcripts and session events with their original IDs.
            if(item.body.phase==='diagnostic_receipt'&&[400,409,422].includes(error?.status)){
              rejectedDiagnostics++;queue.shift();continue;
            }
            throw error;
          }
          if(isTranscript(item)){
            const id=receipt?.result?.event_id;
            if(typeof id!=='string'||!id)throw Error('Transcript save receipt missing');
            record(confirmedTranscripts,scope(item.body),id);
          }
          queue.shift();
        }
        saveFailed=false;queueFailure='';retryCount=0;
      }catch(error){
        saveFailed=true;
        const code=Number.isInteger(error?.status)?error.status:0;
        queueFailure=(queue[0]?.body?.phase||'event')+' · '+(code?'HTTP '+code:'connection unconfirmed');
        if((!code||code===429||code>=500)&&retryCount<4){
          const delay=Math.min(15000,1000*2**retryCount++);
          retryTimer=setTimeout(()=>{retryTimer=null;void flush()},delay);
        }
      }
      finally{flushing=null;sync()}
    })();
    return flushing;
  }
  function enqueue(action,fields,snapshot=binding){
    if(!snapshot)return;
    const body=isOwnerConversation(snapshot)?{conversation_id:snapshot.session_id,operation_id:crypto.randomUUID(),...fields}:{learner:snapshot.learner,session_id:snapshot.session_id,operation_id:crypto.randomUUID(),...fields};
    const item={action,body};
    if(isTranscript(item))record(observedTranscripts,scope(item.body),item.body.event_key);
    queue.push(item);
    status();flush();
  }
  async function refreshProviderCatalog(){
    if(typeof host.providerCatalog!=='function')return;
    const refresh=++providerRefreshEpoch;
    let catalog=null;
    try{catalog=await host.providerCatalog();providerCatalogState='received'}
    catch(error){providerCatalogState=Number.isSafeInteger(error?.status)&&error.status>=100&&error.status<=599?'http_'+error.status:'request_failed'}
    if(refresh!==providerRefreshEpoch)return;
    try{const diagnostic=await host.voiceReadiness?.();providerReadiness=diagnostic?.readiness||null;providerReadinessState=providerReadiness&&typeof providerReadiness==='object'?'received':typeof host.voiceReadiness==='function'?'response_missing':'not_available'}
    catch(error){providerReadiness=null;providerReadinessState=Number.isSafeInteger(error?.status)&&error.status>=100&&error.status<=599?'http_'+error.status:'request_failed'}
    if(refresh!==providerRefreshEpoch)return;
    providerStates=catalog?normalizeProviderCatalog(catalog,{openAIEnabled:host.enabled()===true&&providerReadiness?.ready===true}):unavailableProviderCatalog();
    renderProviderSettings();status();
  }
  async function selectProvider(id){
    if(!PROVIDERS.some(p=>p.id===id)||id===selectedProviderId)return;
    const old=voice,wasActive=active();voice=null;
    if(old)try{await old.stop('provider_switch')}catch{}
    benchmark.cancel('Provider changed; arm a new observation after selecting an available integration.');
    if(wasActive&&active()){transportState='disconnected';attempted=false;win.dispatchEvent(new Event('academy-class-stopped'))}
    ++adapterEpoch;
    win.academyTeacherStage?.setAudioStream?.(null);win.academyTeacherStage?.setVideoStream?.(null);
    selectedProviderId=id;transportState='disconnected';attempted=false;lastError='';micMuted=false;audioMuted=false;
    const selected=providerFor(id),factory=factoryFor(id);
    if(selected?.available&&typeof factory==='function')voice=makeAdapter(id);
    renderProviderSettings();status();
  }
  async function start(allowAvailable=false){
    status();if($('[data-voice-start]').disabled)return;
    rejectedDiagnostics=0;lastDiagnostic='No diagnostic events in this session.';const diagnosticStatus=$('[data-voice-diagnostic]');if(diagnosticStatus)diagnosticStatus.textContent=lastDiagnostic;
    benchmark.start();
    const snapshot=host.snapshot();contextDecisionScope='';void ensureMedullaPrefetch(snapshot);
    const run=binding={...snapshot,run_id:crypto.randomUUID(),reserved:false};
    try{
      if(voice.capabilities.features.toolCalls)voice.setTools(isOwnerConversation(run)?OWNER_MEMORY_TOOL_DEFINITIONS:CLASSROOM_TOOL_DEFINITIONS);
      if(voice.capabilities.input.video==='adapter')win.dispatchEvent(new Event('academy-provider-capture-start'));
      await voice.start(async()=>{
        const current=host.snapshot();
        if(isOwnerConversation(run)){
          if(!current||!isOwnerConversation(current)||current.session_id!==run.session_id||current.view!=='conversation')throw Error('The owner conversation changed. Voice stayed stopped.');
          attempted=true;
          const request={conversation_id:run.session_id,operation_id:run.run_id};
          if(run.private_classroom)request.private_classroom=run.private_classroom;
          await readyMedullaPrefetch(run);
          if(medullaPrefetchScope===preparationScope(run)&&medullaPrefetchId)request.medulla_prefetch_id=medullaPrefetchId;
          if(allowAvailable)request.context_policy='available';
          const token=await host.post('conversation_start',request);
           host.onOwnerMemoryReceipt?.(token?.medulla_receipt||null);
          run.reserved=true;
          if(!active())enqueue('conversation_event',{run_id:run.run_id,event_key:'cancelled-before-connect',phase:'cancelled',text:'Stopped before voice connected.'},run);
          return token;
        }
        if(!current||current.view!=='lesson'||current.session_id!==run.session_id||current.learner!==run.learner||current.cue_index!==run.cue_index||current.purpose!=='LEARNING')throw Error('The lesson changed. Voice stayed stopped.');
        attempted=true;
        await readyMedullaPrefetch(run);
        if(preparationScope(host.snapshot())!==preparationScope(run))throw Error('The lesson board changed. Voice stayed stopped.');
        const request={learner:run.learner,session_id:run.session_id,operation_id:run.run_id};
        if(teachingRole!=='mr_vox')request.teacher_role=teachingRole;
        if(run.teacher_scope)request.teacher_scope=run.teacher_scope;
        if(floorMode==='lecture'&&voice.capabilities.features.teacherFloor)request.interaction_mode='lecture';
        if(medullaPrefetchScope===preparationScope(run)&&medullaPrefetchId)request.medulla_prefetch_id=medullaPrefetchId;
        if(allowAvailable)request.context_policy='available';
        const token=await host.post('start',request);
        if(token?.teacher_preparation?.teaching){const r=token.teacher_preparation;teachingReceipt={scope:preparationScope(run),teaching:r.teaching,inclusion:'request issued',elapsed_ms:r.preparation_ms,core:r.core,persona:r.persona,memory:r.memory,issuance_ms:r.issuance_ms}}
        run.reserved=true;
        if(preparationScope(host.snapshot())!==preparationScope(run)){
          enqueue('event',{run_id:run.run_id,event_key:'board-changed-before-connect',phase:'cancelled',text:'Lesson board changed before voice connected.'},run);
          throw Error('The lesson board changed while connecting. Start voice again.');
        }
        if(!active())enqueue('event',{run_id:run.run_id,event_key:'cancelled-before-connect',phase:'cancelled',text:'Stopped before voice connected.'},run);
        return token;
      },{interactionMode:!isOwnerConversation(run)&&floorMode==='lecture'&&voice.capabilities.features.teacherFloor?'lecture':'tutor'});
    }catch(e){lastError=e.message;if(e.status===425)contextDecisionScope=preparationScope(run)}
    status();
  }
  function sync(){
    const s=host.snapshot(),slot=doc.querySelector('[data-vox-slot]'),dock=doc.getElementById('voice-dock');
    if(scope(s)!==floorScope){floorScope=scope(s);floorMode='tutor';floorState=null}
    panel.hidden=!slot;
    if(slot)slot.append(panel);else if(dock)dock.append(panel);
    void ensureMedullaPrefetch(s);
    const termination=!s?'academy_state_missing':isOwnerConversation(binding)?!isOwnerConversation(s)?'conversation_ended':s.session_id!==binding?.session_id?'conversation_changed':s.connected===false?'connection_lost':s.view!=='conversation'?'left_conversation':null:s.learner!==binding?.learner?'learner_changed':s.session_id!==binding?.session_id?'session_changed':s.connected===false?'connection_lost':s.purpose!=='LEARNING'?'session_purpose_changed':s.view!=='lesson'?'left_lesson':null;
    if(active()&&termination)voice?.stop(termination);
    rows.replaceChildren();
    for(const event of host.voiceEvents()){
      const p=doc.createElement('p');
      p.textContent=(event.kind==='voice.assistant_transcript'?'Mr. Vox · AI draft: ':'You · unverified transcript: ')+event.payload.text;
      rows.append(p);
    }
    status();
  }
  async function retireOwnerConversation({conversation_id}={}){
    const retired=binding;
    if(!retired||!isOwnerConversation(retired)||retired.session_id!==conversation_id)return{retired:true,skipped:true,discarded_events:0};
    await(flushing||Promise.resolve());
    if(active())return{retired:false,status:'voice_still_active',discarded_events:0};
    const runId=retired.run_id,key=scope(retired);
    const unconfirmedEvents=queue.filter(item=>item.action==='conversation_event'&&item.body?.conversation_id===conversation_id&&item.body?.run_id===runId);
    // Owner transcript text is evaluated and saved by the memory finalizer, never
    // placed in this queue. After the server confirms closure, retire only this
    // run's non-transcript status events so an old failed diagnostic cannot
    // disable the next voice session or be retried against a closed session.
    queue=queue.filter(item=>!(item.action==='conversation_event'&&item.body?.conversation_id===conversation_id&&item.body?.run_id===runId));
    if(binding===retired)binding=null;
    observedTranscripts.delete(key);confirmedTranscripts.delete(key);
    for(const operationKey of toolOperations.keys())if(operationKey.startsWith(`${runId}:`))toolOperations.delete(operationKey);
    attempted=false;transportState='disconnected';lastError='';micMuted=false;audioMuted=false;
    if(!queue.length)saveFailed=false;
    sync();
    return{retired:true,discarded_events:unconfirmedEvents.length};
  }
  $('[data-voice-start]').onclick=()=>start();
  if($('[data-context-retry]'))$('[data-context-retry]').onclick=()=>{medullaPrefetchScope='';medullaPrefetchId=null;medullaPrefetchPromise=null;contextDecisionScope='';lastError='';void ensureMedullaPrefetch();status()};
  if($('[data-context-continue]'))$('[data-context-continue]').onclick=()=>start(true);
  $('[data-floor-mode]')?.addEventListener('change',event=>{if(active()||attempted)return;floorMode=event.target.value==='lecture'?'lecture':'tutor';floorState=null;status()});
  $('[data-teaching-role]')?.addEventListener('change',event=>{
    if(active()||attempted)return;
    teachingRole=event.target.value==='digital_mr_d'?'digital_mr_d':'mr_vox';teachingReceipt=null;void ensureMedullaPrefetch(host.snapshot());status();
  });
  if($('[data-floor-hand]'))$('[data-floor-hand]').onclick=()=>{if(active()&&!micMuted)voice?.raiseHand?.();else if(micMuted)label.textContent='Unmute the microphone before raising your hand.';renderFloor()};
  if($('[data-floor-continue]'))$('[data-floor-continue]').onclick=()=>{if(active())voice?.continueLesson?.();renderFloor()};
  $('[data-voice-stop]').onclick=async()=>{if(isOwnerConversation(host.snapshot())){await host.flushOwnerMemory?.();return}voice?.stop('owner_stop')};
  $('[data-voice-interrupt]').onclick=()=>{benchmark.markInterrupt();if(voice?.interrupt())diagnostic({kind:'interruption',outcome:'requested',reason:'learner_interrupt'})};
  $('[data-voice-play]').onclick=()=>voice?.resumePlayback();
  $('[data-voice-mic]').onclick=()=>{if(!active())return;micMuted=!micMuted;voice?.setMicrophoneEnabled(!micMuted);status()};
  $('[data-voice-audio]').onclick=()=>{if(!active())return;audioMuted=!audioMuted;voice?.setOutputMuted(audioMuted);status()};
  $('[data-voice-expand]').onclick=async()=>{
    const stage=doc.getElementById('teacher-stage-shell');
    try{if(doc.fullscreenElement)await doc.exitFullscreen();else if(stage?.requestFullscreen)await stage.requestFullscreen();else label.textContent='Teacher expansion is unavailable in this browser.'}catch{label.textContent='Teacher expansion was not allowed by this browser.'}
  };
  $('[data-voice-retry]').onclick=flush;
  if(providerSelect)providerSelect.addEventListener('change',()=>selectProvider(providerSelect.value));
  $('[data-provider-refresh]').addEventListener?.('click',refreshProviderCatalog);
  win.addEventListener('academy-camera-observation',event=>{
    const observed=event.detail;
    if(active()&&binding?.reserved&&observed?.run_id===binding.run_id&&scope(observed)===scope(binding))
      voice.shareObservation(observed.text);
  });
  doc.getElementById('learner').addEventListener('change',()=>voice?.stop());
  win.addEventListener('pagehide',()=>voice?.stop());
  win.addEventListener('academy-state',sync);
  win.addEventListener('academy-owner-connected',refreshProviderCatalog);
  sync();
  refreshProviderCatalog();
  return{sync,start,selectProvider,refreshProviderCatalog,teachingRole:()=>teachingRole,
    askQuestion:()=>{
      if(!active()){label.textContent='Choose Start Live Class to speak with Mr. Vox.';const b=$('[data-voice-start]');b.focus?.();return}
      if(micMuted){micMuted=false;voice?.setMicrophoneEnabled(true);status()}
      if(['responding','speaking'].includes(transportState))voice?.interrupt?.();
      panel.scrollIntoView?.({block:'nearest'});status();
    },
    isClassConnected:()=>!!(active()&&binding?.reserved&&!isOwnerConversation(binding)&&scope(host.snapshot())===scope(binding)),
    sendText:text=>active()&&binding?.reserved&&!isOwnerConversation(binding)&&voice?.sendText?.(text)===true,
    respondToBoard:()=>!!(active()&&binding?.reserved&&!isOwnerConversation(binding)&&voice?.requestBoardReply?.()),
    updateLessonContext:context=>{if(active()&&binding?.reserved&&!isOwnerConversation(binding))voice?.setContext?.({type:'teaching_board',board:context})},
    canShareVisualFrames:()=>!!(active()&&binding?.reserved&&!isOwnerConversation(binding)&&scope(host.snapshot())===scope(binding)&&voice?.capabilities?.features?.imageInput&&typeof voice.shareObservation==='function'),
    shareVisualFrame:dataUrl=>{if(!active()||!binding?.reserved||isOwnerConversation(binding)||scope(host.snapshot())!==scope(binding)||!voice?.capabilities?.features?.imageInput)return false;return voice.shareObservation({type:'image',dataUrl})},
    clearVisualFrames:()=>voice?.clearVisualQueue?.(),
    endVisualSharing:()=>!!(active()&&binding?.reserved&&!isOwnerConversation(binding)&&scope(host.snapshot())===scope(binding)&&voice?.endVisualSharing?.()),
    requestVisualReply:()=>!!(active()&&binding?.reserved&&!isOwnerConversation(binding)&&scope(host.snapshot())===scope(binding)&&voice?.requestVisualReply?.()),
    classroomAction:async(name,args)=>{if(!active()||!binding?.reserved||isOwnerConversation(binding)||scope(host.snapshot())!==scope(binding)||typeof host.classroomTool!=='function')throw Error('Start the lesson voice session first.');return await host.classroomTool({name,arguments:args,call_id:crypto.randomUUID(),operation_id:crypto.randomUUID(),learner:binding.learner,session_id:binding.session_id,run_id:binding.run_id})},
    runId:()=>active()&&binding?.reserved?binding.run_id:null,stop:(reason='owner_stop')=>voice?.stop(reason),stopAndDrain:(reason='owner_stop')=>voice?.stopAndDrain?.(reason)||Promise.resolve(voice?.stop(reason)),whenIdle:()=>flushing||Promise.resolve(),hasUnconfirmedSaves:()=>!!(queue.length||saveFailed||flushing),retireOwnerConversation};
}
if(typeof window!=='undefined'&&window.academyVoiceHost){
  window.academyLiveVoice=mountVoicePanel();
  window.academyVoiceHost.refreshControls?.();
}
