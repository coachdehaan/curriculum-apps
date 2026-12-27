import {createUnitReader} from './unit-reader.mjs?build=teaching-candidate-r8';
import {ownerSession} from './owner-session.mjs?build=teaching-candidate-r8';
import {createPhase3UI} from './phase3-ui.mjs?build=teaching-candidate-r8';
import {readLearnerRecall} from './learner-recall.mjs?build=teaching-candidate-r8';
import {applyVoiceReceipt,chooseLocalNarrationVoice,syncNotesScroll} from './live-view.mjs?build=teaching-candidate-r8';
import {CLASSROOM_DIAGRAMS,CLASSROOM_SIMULATIONS,calculateSimulationCounts,simulationDraftKey,simulationAttemptFromValues,updateSimulationCard} from './classroom-tools.mjs?build=teaching-candidate-r8';
import {completedOwnerMemoryTurns,ownerMemoryEvaluationInput,ownerMemoryFinalBatches,ownerMemoryTopicRegistry} from './owner-memory-client.mjs?build=teaching-candidate-r8';
import {VOX_PERSONA_BASELINE,VOX_PERSONA_FIELDS} from './vox-persona.mjs?build=teaching-candidate-r8';
import {createDeviceContinuity} from './device-continuity.mjs?build=teaching-candidate-r8';
'use strict';
const $=s=>document.querySelector(s),esc=x=>String(x??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const uid=()=>crypto.randomUUID();
const continuity=createDeviceContinuity({request:(...args)=>api(...args),storage:localStorage,
  report:message=>{const node=document.getElementById('owner-summary-status');if(node)node.textContent=message}});
const ownerDevice='mr_vox_owner';
let loginContext=null,loginPromise=null;
let deviceCatalog=null;
const backgroundStatus=new Map(),backgroundLoads=new Map();let backgroundEpoch=0;
const delay=ms=>new Promise(resolve=>setTimeout(resolve,ms));
function backgroundContext(user,id,{open=false}={}){
  const key=user+'|'+id;if(backgroundLoads.has(key))return backgroundLoads.get(key);
  const epoch=backgroundEpoch,current=()=>epoch===backgroundEpoch&&ownerSession.connected&&(user===ownerDevice||user===learner&&id===sid);
  const work=(async()=>{
    for(let i=0;i<3&&current();i++){
      const started=performance.now();backgroundStatus.set(key,{state:'loading',ms:0});
      try{
        const ctx=await continuity.load(user,id,{open});
        if(!current())return;
        backgroundStatus.set(key,{state:ctx.outcome,ms:Math.round(performance.now()-started)});
        if(['included','absent'].includes(ctx.outcome)){
          if(user===ownerDevice&&ownerConversation?.session_id===id)applyDeviceOwner(ownerConversation,ctx);
          else if(user===learner)void unitReader.resumeLearning(ctx.scope_key);
          window.dispatchEvent(new Event('academy-state'));return ctx;
        }
      }catch{if(current())backgroundStatus.set(key,{state:'unavailable',ms:Math.round(performance.now()-started)})}
      if(i<2)await delay([2000,6000][i]);
    }
    if(current())window.dispatchEvent(new Event('academy-state'));
  })().finally(()=>{if(backgroundLoads.get(key)===work)backgroundLoads.delete(key)});
  backgroundLoads.set(key,work);return work;
}
async function preloadDeviceClass(user,id){
  if(!id)return;
  void backgroundContext(user,id);
  try{
    const r=await api('/api/unit/lesson',{method:'POST',body:{action:'catalog',query:'',learner:user,session_id:id}});
    const topics=r.catalog.lessons.flatMap(l=>l.sections.map(s=>[s.objective_id,s.topic]));
    if(id===sid&&user===learner)deviceCatalog={id,user,topics};
  }catch{}
}
async function loadSharedPersona(id){
  const operation_id=uid(),started=performance.now(),epoch=backgroundEpoch;
  for(let i=0;i<3&&ownerSession.connected&&epoch===backgroundEpoch;i++){
    try{
      const r=(await api('/api/voice/conversation_persona',{method:'POST',body:{action:'get',conversation_id:id,operation_id},timeoutMs:8000})).result;
      if(!ownerSession.connected||epoch!==backgroundEpoch)return;
      const value=r?.status==='completed'?r.result:null;
      if(value?.ok){
        loginContext={persona:value.found?value.persona:null,persona_revision:value.revision||0,persona_outcome:value.found?'included':'absent'};
        backgroundStatus.set('persona',{state:loginContext.persona_outcome,ms:Math.round(performance.now()-started)});
        window.dispatchEvent(new Event('academy-state'));return;
      }
    }catch{}
    if(epoch!==backgroundEpoch)return;
    backgroundStatus.set('persona',{state:'pending',ms:Math.round(performance.now()-started)});
    if(i<2)await delay([2000,6000][i]);
  }
}
async function openDeviceOwner(current){
  const ctx=await backgroundContext(ownerDevice,current.session_id,{open:true});
  if(ctx&&ownerConversation===current)applyDeviceOwner(current,ctx);
}
function applyDeviceOwner(current,ctx){
  current.automatic_profile=ctx.automatic_profile;
  current.memory_revision=ctx.revision;current.memory_generation=ctx.generation;
  current.continuity_status='Medulla context '+ctx.outcome+'.';
  current.memory_status='Device memory '+ctx.outcome+'.';
  current.summary_status='Local summaries will be saved when context is confirmed.';
}
async function deviceReady(){
  if(!ownerSession.connected)throw Error('Sign in to the Academy first.');
  if(!ownerConversation&&(!state||!sid))throw Error('Open the classroom first.');
  if(ownerConversation){if(!continuity.get(ownerDevice,ownerConversation.session_id))void backgroundContext(ownerDevice,ownerConversation.session_id,{open:true})}
  else if(!continuity.get(learner,sid))void backgroundContext(learner,sid);
  // Optional memory and persona load independently in the background.
}
function deviceTurn(user,assistant){
  if(ownerConversation)continuity.record(ownerDevice,ownerConversation.session_id,user,assistant);
  else if(state&&sid)continuity.record(learner,sid,user,assistant);
}
async function preloadDeviceOwner(){
  const id=uid();loginContext=null;void loadSharedPersona(id);
}
let cloudSelected=globalThis.__voxTeachingR9===true;
let bootstrap=null,state=null,ownerConversation=null,entryMode='home',learner='student_alpha',sid='',tab=location.hash.slice(1)||'lesson',busy=false,connected=false,lastResult=null,lastAction='',drafts={},follow=true,notesScroll=0,lastNotesCueKey=null,pending=null,generation=0,dismissedDiagramEventId=null,dismissedSimulationEventId=null,simulationSaving=false;const simulationDrafts=new Map();
const boundNotesBoxes=new WeakSet();
let learnerRecall={scope:'',status:'idle',evidence:[]};const confirmedLearnerSaves=new Set();
const phase3UI=createPhase3UI({request:api,escape:esc,getScope:()=>({active:!!state&&state.session.purpose==='LEARNING',learner,session_id:sid,ownerSession:ownerConversation?.session_id||''})});
const unitReader=createUnitReader({useDevice:()=>!cloudSelected,request:api,escape:esc,selectLearner:switchClassLearner,getScope:()=>({active:entryMode==='class'&&!!state&&state.session.purpose==='LEARNING',learner,session_id:sid,scope_key:continuity.get(learner,sid)?.scope_key})});
let catalogBrowser={scope:'',status:'Not connected yet.',items:[],selected:null,busy:false};
function catalogPanel(){
  const c=catalogBrowser;
  return `<p class="subtle">Owner-only screened metadata. Source documents, answer keys and private locations remain unavailable.</p>
    <form id="catalog-search-form"><label class="form-label" for="catalog-query">Topic or resource type</label>
    <input class="standard" id="catalog-query" name="query" maxlength="80" value="Stoichiometry" required>
    <div class="form-actions"><button type="submit" class="secondary" ${c.busy?'disabled':''}>Search all subjects</button>
    <button type="button" class="secondary" id="catalog-status" ${c.busy?'disabled':''}>Check catalog connection</button></div></form>
    <p role="status" id="catalog-result-status">${esc(c.status)}</p>
    <div>${c.items.map(r=>`<div class="record"><b>${esc(r.subject)} · ${esc(r.topic)} · ${esc(r.resource_type)}</b>
      <small>${esc(r.resource_id)} · revision ${r.revision}</small><button type="button" class="secondary" data-catalog-id="${esc(r.resource_id)}" data-catalog-revision="${r.revision}" ${c.busy?'disabled':''}>View metadata reference</button></div>`).join('')}</div>
    ${c.selected?`<p class="subtle">Selected reference ${esc(c.selected.resource_id)} · revision ${c.selected.revision}. Content approval is required.</p>`:''}`;
}
async function runCatalog(operation,payload={}){
  const session=ownerConversation?.session_id;if(!session||catalogBrowser.busy)return;
  if(catalogBrowser.scope!==session)catalogBrowser={scope:session,status:'',items:[],selected:null,busy:false};
  const current=catalogBrowser;current.busy=true;current.status='Checking the local catalog…';updateCatalogPanel();
  const body={operation,session_id:session,request_id:uid(),payload};
  try{
    let data;for(let attempt=0;attempt<3;attempt++){
      data=await api('/api/medulla/catalog',{method:'POST',body,timeoutMs:18000});
      if(!['pending','claimed'].includes(data.status))break;
    }
    if(ownerConversation?.session_id!==session||catalogBrowser!==current)return;
    const result=data?.result;
    current.items=operation==='catalog.search'?(result?.items||[]):operation==='catalog.get'?current.items:[];
    current.selected=operation==='catalog.get'?result?.item||null:null;
    current.status=result?.ok?(operation==='catalog.status'?`Catalog connected · ${result.record_count} screened records.`:operation==='catalog.search'?`${result.total??current.items.length} matching records.`:result.status==='found'?'Reference verified.':'Reference unavailable or stale.'):
      ['pending','claimed'].includes(data?.status)?'Catalog request is still pending. Try again.':'Catalog disconnected or unavailable. No source content was opened.';
  }catch{current.status='Catalog connection could not be confirmed.'}
  finally{current.busy=false;updateCatalogPanel()}
}
function updateCatalogPanel(){const el=document.getElementById('owner-catalog-content');if(el)el.innerHTML=catalogPanel()}
const sessions=new Map(),pendingByLearner=new Map();let recoveryStorageAvailable=true,voice=null,voices=[],remoteVoicePhase='disconnected';
function notice(message,bad=false){const warning=pending&&!recoveryStorageAvailable?' Temporary browser storage is unavailable. Keep this page open until the save is reconciled; reloading or closing it can lose this recovery ID.':'';$('#notice').innerHTML=message?`<div class="notice ${bad?'bad':''}">${esc(message+warning)}${pending?' <button class="text-button" id="check-pending">Check saved action</button> <button class="text-button" id="retry-pending">Retry original action safely</button>':''}</div>`:''}
function keepPending(value){pending=value;if(value)pendingByLearner.set(learner,value);else pendingByLearner.delete(learner);try{if(value)sessionStorage.setItem('academy-web-pending:'+learner,JSON.stringify(value));else sessionStorage.removeItem('academy-web-pending:'+learner);recoveryStorageAvailable=true}catch{recoveryStorageAvailable=false}}
function recallPending(){if(pendingByLearner.has(learner))return pendingByLearner.get(learner);try{const value=JSON.parse(sessionStorage.getItem('academy-web-pending:'+learner)||'null');if(value)pendingByLearner.set(learner,value);return value}catch{recoveryStorageAvailable=false;return null}}
function sessionValue(value){sessions.set(learner,value);try{if(value)sessionStorage.setItem('academy-web:'+learner,value);else sessionStorage.removeItem('academy-web:'+learner)}catch{}}
function oldSession(){try{return sessionStorage.getItem('academy-web:'+learner)||sessions.get(learner)||''}catch{return sessions.get(learner)||''}}
function controls(){
  document.querySelectorAll('button,input,select,textarea').forEach(e=>e.disabled=busy);
  $('#connection').textContent=connected?(bootstrap?.storage==='HOSTED_D1'?'Connected to cloud database':'Local SQLite connected'):'Reconnect required';$('#connection').classList.toggle('bad',!connected);
  $('#open-lesson').disabled=busy||!connected;
  document.querySelectorAll('[data-mutate]').forEach(e=>e.disabled=busy||!connected||!!pending);
  $('#open-lesson').disabled=busy||!connected||!!pending;
  document.querySelectorAll('[data-tab]').forEach(e=>{e.disabled=busy||!connected||!state||state.session.purpose==='RETENTION';e.title=!state?'Open lesson to access':''});
  const navHelp=$('#session-nav-help');if(navHelp)navHelp.hidden=!!state;
  const next=$('#next-cue');if(next)next.disabled=busy||!connected||!!pending||state?.session.mode!=='LESSON'||state.progress.cue_index>=state.lesson.instruction_flow.length-1;
  const previous=$('#previous-cue');if(previous)previous.disabled=busy||!connected||!!pending||state?.session.mode!=='LESSON'||state.progress.cue_index===0;
  document.querySelectorAll('[data-cue]').forEach(e=>e.disabled=busy||!connected||!!pending||state?.session.mode!=='LESSON');
  const read=$('#read-cue');if(read)read.disabled=busy||!connected||!!pending||voices.length===0;
  const retention=$('#start-retention');if(retention)retention.disabled=busy||!connected||!!pending||!state?.retention_eligible;
  const startLive=$('#start-live-entry');
  if(startLive){startLive.disabled=busy||!connected||!!pending||!bootstrap?.voice_experiment?.enabled||!window.academyLiveVoice;if(globalThis.__voxTeachingR9)startLive.textContent='Start Live Class · Cedar (uses API)'}
  const simulationSave=document.querySelector('[data-simulation-save]');if(simulationSave)simulationSave.disabled=busy||!!pending||simulationSaving||!window.academyLiveVoice?.runId?.();
  $('#opening').hidden=true;
  for(const id of ['enter-live-conversation','enter-live-class']){const e=document.getElementById(id);if(e)e.disabled=busy||!connected||!!pending;}
  document.querySelectorAll('[data-tab]').forEach(e=>e.classList.toggle('active',e.dataset.tab===tab));
  if(window.academyVoiceHost&&typeof window.dispatchEvent==='function'&&typeof queueMicrotask==='function')queueMicrotask(()=>window.dispatchEvent(new Event('academy-state')));
}
function setConnected(value){if(connected===value)return;connected=value;controls()}
async function api(path,{method='GET',body,timeoutMs=12000}={}){
  if(!cloudSelected){
    if(path==='/api/ai-text/send'||path==='/api/ai-text/practice-intent'){
      if(!ownerSession.connected||!window.academyLiveVoice?.text)return {status:'FAILED_DEFINITE'};
      return window.academyLiveVoice.text(path,body);
    }
    if(path.startsWith('/api/ai-text/')||/^\/api\/voice\/(start|conversation_start|liveavatar_start|conversation_memory_evaluate)$/.test(path))
      throw Error('This action requires the OpenAI backup.');
  }
  const controller=new AbortController(),timer=setTimeout(()=>controller.abort(),timeoutMs);
  try{
    if(!ownerSession.connected)throw Object.assign(Error('Connect your owner account to use the private Academy.'),{status:401});
    const response=await ownerSession.request(path,{method,headers:{...(body?{'Content-Type':'application/json'}:{}),...(cloudSelected?{'X-Vox-Cloud-Backup':'1'}:{})},body:body?JSON.stringify(body):undefined,signal:controller.signal});
    const data=await response.json();
    if(!response.ok){const e=Error(data.error||'The request was not completed');e.status=response.status;e.noCommit=data.no_commit===true;throw e}setConnected(true);return data;
  }catch(e){if(e.status===401)setConnected(false);if(!e.status){throw Error(method==='POST'?'No response was confirmed. The action may already be saved. Check it before resubmitting.':'The owner-connected Academy could not be reached. Retry when the connection returns.')}throw e}
  finally{clearTimeout(timer)}
}
function captureDrafts(){document.querySelectorAll('#classroom input,#classroom textarea,#classroom select').forEach(e=>{if(e.id&&!['follow-notes'].includes(e.id))drafts[e.id]=e.type==='checkbox'?e.checked:e.value});notesScroll=$('#notes-scroll')?.scrollTop??notesScroll}
function syncSimulation(){const card=document.querySelector('[data-simulation-id]');if(!card)return;const key=simulationDraftKey(learner,sid,card.dataset.simulationId);updateSimulationCard(card,{values:simulationDrafts.get(key),canSave:!simulationSaving&&!!window.academyLiveVoice?.runId?.()})}
function restoreDrafts(){for(const[id,value]of Object.entries(drafts)){const e=document.getElementById(id);if(e){if(e.type==='checkbox')e.checked=value;else e.value=value}}}
async function mutate(action,fields={},newSession=false){
  if(busy||!connected)return;if(pending){notice('Resolve the earlier action before starting another. The original operation ID will be reused for a retry.',true);return}captureDrafts();busy=true;controls();const epoch=generation;
  const body={learner,...(!newSession?{session_id:sid}:{}),operation_id:uid(),...fields};keepPending({action,body});
  try{const data=await api('/api/'+action,{method:'POST',body});if(epoch!==generation)return;
    if(data.result.session_id){sid=data.result.session_id;sessionValue(sid);drafts={};lastResult=null;tab='lesson';window.history.replaceState(null,'','#lesson')}
    state=data.state;lastResult=data.result;lastAction=action;keepPending(null);
    if(action==='question')delete drafts['student-question'];if(action==='note')delete drafts['personal-note'];
    render();notice(action==='question'?'Question and curriculum-based explanation saved. Live AI is not connected.':'Saved to the lesson timeline.');
  }catch(e){if(e.noCommit)keepPending(null);notice(e.message,true)}finally{busy=false;controls()}
}
async function reconnect(){if(busy)return;captureDrafts();busy=true;controls();try{
  bootstrap=await api('/api/bootstrap');setConnected(true);if(!sid)sid=oldSession();if(!pending)pending=recallPending();
  if(sid){try{state=(await api(`/api/state?learner=${learner}&session_id=${encodeURIComponent(sid)}`)).state}catch(e){if(![400,403].includes(e.status))throw e;sid='';sessionValue('');state=null;drafts={}}}
  render();notice(pending?'A previous action needs reconciliation. Check its saved result or retry the identical operation ID.':bootstrap.storage==='LOCAL_SQLITE'?'Local application • actual SQLite storage • local owner test identity. Online deployment is not yet published.':'Connected to your authenticated private Academy and durable database.');return true;
}catch(e){if(e.status===401)setConnected(false);notice(e.message,true);return false}finally{busy=false;controls()}}
async function openAuthorizedClassroom(){
  if(!ownerSession.connected||!connected||busy)return;
  entryMode='class';ownerConversation=null;tab='lesson';document.body.dataset.authState='unlocked';
  window.history.replaceState(null,'','#lesson');
  if(!pending&&(!state||state.session.purpose!=='LEARNING'))await mutate('session',{purpose:'LEARNING'},true);
  render();window.academyLiveVoice?.sync?.();
  if(sid)void preloadDeviceClass(learner,sid);
}
async function checkPending(){if(!pending)return;const operation=pending;try{
  const result=await api(`/api/operation?id=${encodeURIComponent(operation.body.operation_id)}&learner=${encodeURIComponent(operation.body.learner)}&session_id=${encodeURIComponent(operation.body.session_id||'')}`);
  if(!result.found){notice('No committed action was found. Reconnect before manually trying again; no automatic replay occurred.',true);return}
  if(result.result.session_id){sid=result.result.session_id;sessionValue(sid)}keepPending(null);await reconnect();notice('The earlier action was already saved. It was not submitted again.');
}catch(e){notice(e.message,true)}}
async function retryPending(){if(!pending||busy||!connected)return;const original=pending;busy=true;controls();try{const data=await api('/api/'+original.action,{method:'POST',body:original.body});if(data.result.session_id){sid=data.result.session_id;sessionValue(sid)}state=data.state;lastResult=data.result;lastAction=original.action;keepPending(null);render();notice('Original operation confirmed using the same ID; no duplicate objective event was created.')}catch(e){if(e.noCommit)keepPending(null);notice(e.message,true)}finally{busy=false;controls()}}
function cue(){return state.lesson.instruction_flow[state.progress.cue_index]}
const segmentId=index=>`CHEM-01:0.1:segment:${index}`;
function teacher(){return '<div data-teacher-slot></div>'}
function courseNotes(){return`<section class="card"><div class="card-header notes-head"><h2>Lesson notes</h2><label class="follow"><input type="checkbox" id="follow-notes" ${follow?'checked':''}> Follow teacher</label></div><div class="notes-scroll" id="notes-scroll">${state.lesson.instruction_flow.map((c,i)=>`<article class="note-segment ${i===state.progress.cue_index?'active':''}" id="${segmentId(i)}" data-segment="${i}"><span class="small-label">${String(i+1).padStart(2,'0')} • CURRICULUM DRAFT</span><h3>${esc(c.label)}</h3><p>${esc(c.text)}</p></article>`).join('')}</div><div class="teacher-controls"><button class="secondary" id="previous-cue" data-mutate>← Back</button><button class="secondary" id="next-cue" data-mutate>Next section →</button></div><div class="segment-strip">${state.lesson.instruction_flow.map((c,i)=>`<button class="segment-button ${i===state.progress.cue_index?'active':state.completed_cues.includes(i)?'visited':''}" data-cue="${i}" aria-label="Open lesson section ${i+1}: ${esc(c.label)}">${i+1}</button>`).join('')}</div><div class="note-foot">${follow?'Synchronized with the active teacher segment.':'Manual reading. Re-enable Follow teacher to synchronize.'} Personal notes stay separate.</div></section>`}
function tutor(){const replies=state.events.filter(e=>e.kind==='teacher.explained'),latest=replies.at(-1),question=latest&&state.events.find(e=>e.id===latest.parent_id);return`<section class="card"><div class="card-header"><div class="tutor-meta"><span class="initials">V</span><div><p>Ask Mr. Vox</p><small>Curriculum explanations • live AI not connected</small></div></div><span class="small-label">TUTOR</span></div><div class="card-body">${latest?`<div class="question"><span class="source-tag">YOUR SAVED QUESTION</span>${esc(question?.payload.message||'')}</div><div class="explanation"><span class="source-tag">${esc(latest.payload.source_kind.replaceAll('_',' '))} • UNGRADED</span>${esc(latest.payload.text)}</div><button class="text-button" id="save-explanation" data-event="${latest.id}" data-mutate>Add explanation to personal notes ↗</button>`:'<p class="empty">Ask about oxygen counting, coefficients versus subscripts, or balancing. The current answers are fixed curriculum-based explanations, clearly labeled—not simulated AI.</p>'}<div class="input-row"><textarea id="student-question" aria-label="Fictional student question" maxlength="600" placeholder="Why do we change coefficients rather than subscripts?"></textarea><button class="primary" id="ask-question" data-mutate>Ask ↗</button></div><p class="subtle">Questions are saved in this fictional learner’s timeline. A question pauses the same lesson segment.</p><button class="secondary" id="resume-lesson" data-mutate>Resume same segment</button></div></section>`}
function notes(){return`<section class="card"><div class="card-header"><h2>Your personal notes <span class="small-label">${state.notes.length}</span></h2><span class="small-label">SEPARATE FROM CURRICULUM</span></div><div class="card-body">${state.notes.length?state.notes.map(n=>`<article class="record"><span class="source-tag">${esc(n.kind)} • ${esc(n.provenance.replaceAll('_',' '))} • REV ${n.revision}</span><p class="note-text">${esc(n.text)}</p><small>Segment ${n.cue_index+1} • ${esc(new Date(n.updated_at).toLocaleString())}</small>${n.source_event_id?`<small class="record-id">Derived from ${esc(n.source_event_id)}</small>`:''}${n.historical_source_id?'<small>Historical source does not validate a manual correction.</small>':''}<details><summary>Edit or remove this personal note</summary><label class="form-label" for="note-edit-${n.id}">Personal text</label><textarea class="standard" id="note-edit-${n.id}" maxlength="2000">${esc(n.text)}</textarea><label class="form-label" for="note-reason-${n.id}">Reason for manual correction</label><input class="standard" id="note-reason-${n.id}" maxlength="500"><div class="form-actions"><button class="secondary" data-edit-note="${n.id}" data-revision="${n.revision}" data-mutate>Save correction</button><button class="text-button danger" data-delete-note="${n.id}" data-revision="${n.revision}" data-mutate>Delete from retrieval</button></div></details></article>`).join(''):'<p class="empty">No personal notes yet. Save an explanation or add your own annotation. Nothing here can rewrite the course notes or assign a grade.</p>'}<label class="form-label" for="personal-note">Annotate the current segment</label><textarea class="standard" id="personal-note" maxlength="2000" placeholder="Record a fictional question, observation or personal explanation."></textarea><div class="form-actions"><button class="secondary" id="save-annotation" data-mutate>Save annotation</button></div><p class="subtle">Manual corrections are marked unverified. No AI-added notes exist while AI is disconnected.</p></div></section>`}
function diagramCard(){
  const event=state?.events?.filter(e=>e.kind==='classroom.diagram_shown').at(-1),diagram=event&&CLASSROOM_DIAGRAMS[event.payload.diagram_id];
  if(!event||!diagram||event.id===dismissedDiagramEventId)return'';
  return`<section class="card classroom-diagram"><div class="card-body"><div class="teacher-controls"><h3>${esc(diagram.title)}</h3><button class="text-button" id="dismiss-diagram" data-event="${esc(event.id)}">Dismiss</button></div><p>${esc(diagram.description)}</p>${diagram.svg}<small class="source-tag">FIXED COURSE DIAGRAM • EVENT ${esc(event.id)}</small></div></section>`;
}
function simulationCard(){
  const event=state?.events?.filter(e=>e.session_id===sid&&e.kind==='classroom.simulation_opened').at(-1),simulation=event&&CLASSROOM_SIMULATIONS[event.payload.simulation_id];
  if(!event||!simulation||event.id===dismissedSimulationEventId)return'';
  const saved=state.events.filter(e=>e.session_id===sid&&e.kind==='classroom.simulation_attempt'&&e.payload.simulation_id===simulation.id).at(-1);
  const coefficients=saved?.payload.coefficients||simulation.initialCoefficients,calculation=calculateSimulationCounts(simulation,coefficients);
  const terms=simulation.terms.map((term,index)=>`${term.side==='products'?'<span class="simulation-arrow" aria-hidden="true">→</span>':index?'<span aria-hidden="true">+</span>':''}<label class="simulation-term"><span class="sr-only">Coefficient before ${esc(term.formula)}</span><input id="simulation-coefficient-${index}" data-simulation-coefficient="${index}" type="number" min="1" max="6" step="1" value="${esc(coefficients[index])}" inputmode="numeric" aria-label="Coefficient before ${esc(term.formula)}"><b>${esc(term.formula)}</b></label>`).join('');
  const counts=side=>simulation.elements.map(element=>`${element}: ${calculation.counts[side][element]}`).join(' · ');
  const last=saved?`<p class="subtle">Last saved attempt: ${saved.payload.balanced?'atom counts matched':'atom counts did not match'} (${esc(saved.event_id||saved.id)}). This remains ungraded practice.</p>`:'';
  return`<section class="card classroom-simulation" data-simulation-id="${esc(simulation.id)}"><div class="card-body"><div class="teacher-controls"><h3>${esc(simulation.title)}</h3><button class="text-button" id="dismiss-simulation" data-event="${esc(event.id)}">Dismiss</button></div><p>${esc(simulation.description)}</p><p class="simulation-equation">${terms}</p><div class="simulation-counts"><div><b>Reactants</b><span data-simulation-reactants>${counts('reactants')}</span></div><div><b>Products</b><span data-simulation-products>${counts('products')}</span></div></div><p class="simulation-status" data-simulation-status data-balanced="${calculation.balanced}" role="status" aria-live="polite">${calculation.balanced?'Atom counts match.':'Atom counts do not match yet.'}</p><div class="form-actions"><button type="button" class="secondary" id="save-simulation-attempt" data-simulation-save data-simulation="${esc(simulation.id)}" ${simulationSaving||!window.academyLiveVoice?.runId?.()?'disabled':''}>Save ungraded attempt</button></div><p class="subtle">The browser calculates atom counts locally. Saving records only the coefficients and counts in this learner’s Academy timeline; no score or mastery changes.</p>${last}<small class="source-tag">FIXED SANDBOX • OPEN EVENT ${esc(event.event_id||event.id)}</small></div></section>`;
}
function learnerRecallContents(){
  if(state&&connected&&learnerRecall.scope!==JSON.stringify([learner,sid]))queueMicrotask(()=>void loadLearnerRecall());
  const candidates=(state?.events||[]).filter(e=>['practice.graded','activity.saved','assessment.graded','retention.graded'].includes(e.kind)&&e.payload?.result).slice(-5).reverse();
  const saved=new Set((state?.events||[]).filter(e=>e.kind==='learning.medulla_saved').map(e=>e.payload.source_event_id));
  const evidence=learnerRecall.evidence||[];
  return `<div class="card-body"><h3>Fictional learner memory</h3><p class="subtle">Select a checked result to save its fixed success, struggle and next-step evidence to this learner’s Medulla record. Free text and voice transcripts are excluded.</p>
    ${candidates.map(e=>`<div class="record"><small>${esc(e.kind)} · ${esc(e.payload.result.code||String(e.payload.result.score??'')+'/5')}</small><button class="secondary" data-save-learner-evidence="${esc(e.id)}" ${saved.has(e.id)||confirmedLearnerSaves.has(e.id)?'disabled':''}>${saved.has(e.id)||confirmedLearnerSaves.has(e.id)?'Saved to Medulla':'Save selected evidence'}</button></div>`).join('')||'<p class="subtle">No checked results yet.</p>'}
    <div class="form-actions"><button class="secondary" id="refresh-learner-recall">Refresh Medulla recall</button><button class="secondary" id="fresh-fictional-session">Start fresh fictional session</button></div><p class="subtle" role="status">Recall status: ${esc(learnerRecall.status)}</p>
    ${evidence.map(item=>`<div class="record"><b>${esc(item.topic)}</b>${(item.observations||[]).map(o=>`<p><small>${esc(o.category)}</small> ${esc(o.text)}</p>`).join('')}<small>Source ${esc(item.source_event_id)}</small></div>`).join('')}</div>`;
}
function updateLearnerRecallPanel(){const panel=$('#learner-recall-panel');if(panel)panel.innerHTML=learnerRecallContents()}
async function loadLearnerRecall(force=false){
  if(!state||state.session.purpose!=='LEARNING'||!connected)return;
  const scope=JSON.stringify([learner,sid]);if(!force&&learnerRecall.scope===scope)return;
  const request={scope,status:'checking',evidence:[]};learnerRecall=request;updateLearnerRecallPanel();
  const targetLearner=learner,targetSession=sid;
  try{const result=await readLearnerRecall({isCurrent:()=>learnerRecall===request&&learner===targetLearner&&sid===targetSession,
      read:async()=>(await api('/api/voice/learner_memory_read',{method:'POST',body:{learner:targetLearner,session_id:targetSession,topic_id:''},timeoutMs:12000})).result});
    if(!result||learnerRecall!==request)return;learnerRecall={scope,status:result.status,evidence:result.evidence||[]};
  }catch(e){if(learnerRecall!==request)return;learnerRecall={scope,status:'unconfirmed',evidence:[]}}
  updateLearnerRecallPanel();
}
async function saveLearnerEvidence(id){
  const targetLearner=learner,targetSession=sid;
  try{const data=await api('/api/voice/learner_memory_save',{method:'POST',body:{learner:targetLearner,session_id:targetSession,operation_id:uid(),source_event_id:id,operator_approval:'APPROVED_MOCK'},timeoutMs:12000});
    if(learner!==targetLearner||sid!==targetSession)return;
    if(data.result.saved){confirmedLearnerSaves.add(id);notice('Fictional evidence saved to Medulla.');void loadLearnerRecall(true)}
    else notice('Medulla save is '+data.result.status+'. Retry this evidence to confirm it.',true);
  }catch(e){notice(e.message,true)}updateLearnerRecallPanel();
}
function checkedWaterPractice(){
  const q=state?.lesson?.assessment?.find(item=>item.id==='Q1');if(!q)return'';
  return `<section class="card"><div class="card-body"><details ${lastAction==='practice'?'open':''}><summary>Checked water-balancing practice</summary><p class="subtle">Enter coefficients for the fixed water equation. The Academy checks the result and adds a fictional learning record.</p>
    ${vector(q,'practice')}<button class="secondary" id="submit-practice" data-question="${esc(q.id)}" data-mutate>Check practice</button>${lastAction==='practice'?resultPanel():''}</details></div></section>`;
}
function activeBoardAid(){
  const e=state?.events?.filter(x=>x.session_id===sid&&['classroom.diagram_shown','classroom.simulation_opened'].includes(x.kind)).at(-1);
  if(!e)return '';
  if(e.kind==='classroom.simulation_opened'&&e.id!==dismissedSimulationEventId)return simulationCard();
  if(e.kind==='classroom.diagram_shown'&&e.id!==dismissedDiagramEventId)return diagramCard();
  return '';
}
function studio(){return '<div class="teacher-layout">'+teacher()+'<aside class="teacher-notes">'+(unitReader.panel())+'</aside></div>'}
function classroomOverview(){return '<section class="card"><div class="card-body"><h2>Owner lesson tools and records</h2><p class="subtle">Draft review, planning and fictional learner evidence.</p><div class="form-actions"><button type="button" class="secondary" data-tab="lesson">Return to lesson</button><button type="button" class="secondary" id="return-owner-conversation">Return to private conversation</button><button type="button" class="secondary" id="open-simulation">Open coefficient sandbox</button><button type="button" class="secondary" data-phase3-action="review">Review source references</button></div><div id="phase3-admin-review"></div></div></section>'+progressCard()+simulationCard()+diagramCard()+courseNotes()+checkedWaterPractice()+'<section class="card" id="learner-recall-panel">'+learnerRecallContents()+'</section>'}
function syncBoardHeader(){
  if(!state||ownerConversation)return;
  const board=tab==='lesson'?unitReader.context():null,title=$('#page-title h1'),eyebrow=$('#page-title .eyebrow');
  $('#page-title').hidden=tab==='lesson'&&!board;
  if(!board&&tab==='lesson')return;
  if(title)title.textContent=board?.title||(tab==='overview'?'Curriculum and progress':'Stoichiometry');
  if(eyebrow)eyebrow.textContent=board?'CHEMISTRY · LESSON':tab==='overview'?'OWNER OVERVIEW':'CHEMISTRY · LESSON 01';
  if(board){const total=board.total_cues,position=board.segment_index+1,review=board.navigation?.mode==='review';
    $('#progress-label').textContent=(review?'Temporary review · ':'')+'Section '+(board.anchor.section_index+1)+' of '+board.section_count+' · Cue '+(board.anchor.cue_index+1)+' of '+board.cue_count;
    $('#progress-bar').style.width=(review?0:(board.completed_sections?.length||0)/board.section_count*100)+'%';
    $('.lesson-meta>span').textContent=String(position).padStart(2,'0')+' / '+total+' cues'}
}
window.addEventListener('academy-board-step',()=>{syncBoardHeader();window.dispatchEvent?.(new Event('academy-state'))});
function vector(q,prefix){const formulas=[...q.reactants,...q.products];return`<div class="equation-inputs">${formulas.map((f,i)=>`${i===q.reactants.length?'<span>→</span>':i?'<span>+</span>':''}<label><input id="${prefix}-${i}" data-vector="${prefix}" data-index="${i}" inputmode="numeric" maxlength="5" value="1" aria-label="${esc(prefix)} coefficient before ${esc(f)}"><span>${esc(f)}</span></label>`).join('')}</div>`}
function coefficients(prefix){const values=[...document.querySelectorAll(`[data-vector="${prefix}"]`)].map(e=>{if(!/^[0-9]{1,5}$/.test(e.value.trim()))throw Error('Use positive whole-number coefficients.');const n=Number(e.value);if(n<1||n>10000)throw Error('Use coefficients from 1 through 10,000.');return n});return{coefficients:values}}
function resultPanel(){const f=lastResult?.feedback;if(!f)return'';return`<div class="result-box"><span class="source-tag">SAVED BACKEND RESULT • NOT MODEL GRADED</span><h3>${typeof f.score==='number'?`Quiz: ${f.score} / ${f.out_of}`:esc(f.code.replaceAll('_',' '))}</h3>${f.mastery_state?`<p class="subtle">${esc(f.mastery_state.replaceAll('_',' '))}. This is not permanent human mastery.</p>`:''}${f.results?`<ul>${Object.entries(f.results).map(([id,r])=>`<li>${esc(id)} — ${esc(r.code.replaceAll('_',' '))}</li>`).join('')}</ul>`:''}${f.atom_counts?`<table class="counts-table"><thead><tr><th>Element</th><th>Reactants</th><th>Products</th></tr></thead><tbody>${Object.entries(f.atom_counts).map(([e,v])=>`<tr><td>${esc(e)}</td><td>${v.reactants}</td><td>${v.products}</td></tr>`).join('')}</tbody></table>`:''}<p class="record-id">Evidence ${esc(lastResult.event_id)}</p></div>`}
function worksheet(activity=false){const q=state.adaptive.question;return`<div class="content-grid"><section class="card"><div class="card-body"><p class="eyebrow">${activity?'OBSERVABLE ACTIVITY':'WORKSHEET'} • ${esc(q.id)}</p><h2>${activity?'Count, change, observe.':'Balance without changing identity.'}</h2><p class="subtle">${esc(state.adaptive.notice)}</p><span class="source-tag">${esc(state.adaptive.source)} • ${esc(state.adaptive.basis.replaceAll('_',' '))} • CODE-VALIDATED KEY</span>${vector(q,activity?'activity':'practice')}${activity?'<label class="form-label" for="activity-observation">Fictional observation: what changed when you adjusted coefficients?</label><textarea class="standard" id="activity-observation" maxlength="600"></textarea><p class="subtle">Your observation is saved, not automatically marked scientifically correct. The coefficient answer is checked independently.</p>':''}<div class="form-actions"><button class="primary" id="${activity?'submit-activity':'submit-practice'}" data-question="${esc(q.id)}" data-mutate>${activity?'Save activity & checked evidence':'Check & save practice'}</button>${activity?'':'<button class="secondary" id="download-worksheet">Download blank worksheet</button>'}</div>${['practice','activity'].includes(lastAction)?resultPanel():''}</div></section>${progressCard()}</div>`}
function assessment(){return`<div class="content-grid"><section class="card"><div class="card-body"><p class="eyebrow">DETERMINISTIC SCIENCE ASSESSMENT</p><h2>Show your reasoning in the atoms.</h2><p class="subtle">Five fixed DRAFT items. At least 4/5 including the identity action and scientific reason creates provisional evidence. A separate retention response is still required.</p>${state.lesson.assessment.filter(q=>q.kind==='balance').map(q=>`<div class="record"><h3>${esc(q.id)}</h3>${vector(q,q.id)}</div>`).join('')}<div class="record"><h3>Q5. ${esc(state.lesson.assessment[4].prompt)}</h3><label class="form-label" for="quiz-choice">Permissible action</label><select class="standard" id="quiz-choice"><option value="">Choose an action</option>${Object.entries(state.lesson.assessment[4].choices).map(([k,v])=>`<option value="${k}">${esc(v)}</option>`).join('')}</select><label class="form-label" for="quiz-reason">Scientific reason</label><select class="standard" id="quiz-reason"><option value="">Choose a reason</option>${Object.entries(state.lesson.assessment[4].reasons).map(([k,v])=>`<option value="${k}">${esc(v)}</option>`).join('')}</select></div><button class="primary" id="submit-quiz" data-mutate>Grade & save assessment</button>${lastAction==='quiz'?resultPanel():''}</div></section>${progressCard()}</div>`}
function progressCard(){return`<aside class="stack"><section class="card"><div class="card-body"><p class="eyebrow">SAVED PROGRESS</p><h2>${esc(state.mastery.replaceAll('_',' '))}</h2><p class="subtle">Evidence reports what was observed in this software path. It does not establish lasting human mastery.</p><div class="mini-stat"><span>Visited lesson segments</span><strong>${state.completed_cues.length} / 7</strong></div><div class="mini-stat"><span>Objective records / activities</span><strong>${state.counts.objective}</strong></div><div class="mini-stat"><span>Saved questions</span><strong>${state.counts.questions}</strong></div><div class="mini-stat"><span>Personal notes</span><strong>${state.counts.notes}</strong></div><div class="form-actions"><button class="secondary" id="start-retention" data-mutate>Open independent retention</button></div><p class="subtle">Retention has no course notes, tutor, old feedback or personal memory. It is one-use and bound to the qualifying quiz. Outside help cannot be excluded by this software.</p></div></section>${memoryPanel()}</aside>`}
function readings(){return`<div class="content-grid"><section class="card"><div class="card-body rich-copy"><p class="eyebrow">VERSIONED COURSE READING • DRAFT 0.1</p><div class="teacher-controls"><button class="secondary" id="read-cue" data-mutate>Read current section</button><button class="secondary" id="stop-voice">Stop device narration</button><small id="voice-status">Local device narration only</small></div><h2>${esc(state.lesson.title)}</h2>${state.lesson.instruction_flow.filter((_,i)=>[1,2,6].includes(i)).map(c=>`<h3>${esc(c.label)}</h3><p>${esc(c.text)}</p>`).join('')}<details><summary>Optional interpretation • ungraded</summary><p>${esc(state.lesson.optional_worldview_reflection.text)}</p><small>Separate from empirical chemistry. Pending Mr. D’s review; no score effect.</small></details></div></section>${notes()}</div>`}
function research(){return`<section class="card"><div class="card-body"><p class="eyebrow">RESEARCH RESOURCES • CHEM-01 VERSION 0.1</p><h2>Follow the evidence further.</h2><p class="subtle">These external resources were located and verified as source pages. They are optional readings, not approved Academy curriculum or automatic scoring authorities. No external lesson widget or old Firebase classroom connection is embedded.</p><article class="record"><h3>Writing and balancing chemical equations</h3><p class="subtle">OpenStax Chemistry 2e • section 4.1 • source reading</p><a href="https://openstax.org/books/chemistry-2e/pages/4-1-writing-and-balancing-chemical-equations" target="_blank" rel="noopener noreferrer">Open source reading ↗</a></article><article class="record"><h3>Balancing Chemical Equations</h3><p class="subtle">University of Colorado PhET • optional interactive exploration</p><a href="https://phet.colorado.edu/en/simulations/balancing-chemical-equations" target="_blank" rel="noopener noreferrer">Open research activity ↗</a></article><p class="subtle">AI-generated research leads are unavailable while the model is disconnected. Any later lead must remain unverified until reviewed.</p></div></section>`}
function memoryPanel(){const evidence=state.events.filter(e=>['practice.graded','assessment.graded','activity.saved','retention.graded'].includes(e.kind));return`<section class="card"><div class="card-body"><h3>Selective learning memory</h3><p class="subtle">Owner review of fictional evidence only. Per-attempt support, historical links and manual corrections remain distinct.</p>${state.memories.map(m=>`<div class="record"><span class="source-tag">${esc(m.interpretation_state)} • REV ${m.revision}</span><p>${esc(m.summary)}</p><small>Support: ${esc(m.evidence_ids.join(', ')||'none')}</small><small>Historical: ${esc(m.historical_evidence_ids.join(', ')||'none')}</small>${m.correction_reason?`<small>${esc(m.correction_reason)}</small>`:''}<details><summary>Correct / delete memory</summary><select class="standard" id="memory-topic-${m.id}">${['oxygen_count','coefficient_vs_subscript','general_review'].map(t=>`<option value="${t}" ${m.topic===t?'selected':''}>${t.replaceAll('_',' ')}</option>`).join('')}</select><textarea class="standard" id="memory-summary-${m.id}" maxlength="500">${esc(m.summary)}</textarea><input class="standard" id="memory-reason-${m.id}" maxlength="500" placeholder="Reason for manual correction"><label class="follow"><input type="checkbox" id="memory-approved-${m.id}"> Approve fictional correction/deletion</label><div class="form-actions"><button class="secondary" data-memory-correct="${m.id}" data-revision="${m.revision}" data-mutate>Correct</button><button class="text-button danger" data-memory-delete="${m.id}" data-revision="${m.revision}" data-mutate>Delete</button></div></details></div>`).join('')}<details><summary>Approve a new memory from stored evidence</summary><label class="form-label" for="memory-evidence">Objective event IDs, comma separated</label><textarea class="standard" id="memory-evidence" maxlength="1200"></textarea><label class="form-label" for="memory-topic">Fixed topic</label><select class="standard" id="memory-topic"><option value="oxygen_count">Oxygen count</option><option value="coefficient_vs_subscript">Coefficient vs subscript</option><option value="general_review">General review</option></select><label class="form-label" for="memory-summary">Fictional summary</label><textarea class="standard" id="memory-summary" maxlength="500"></textarea><label class="follow"><input type="checkbox" id="memory-approved"> I reviewed and approve this fictional memory.</label><button class="secondary" id="memory-add" data-mutate>Save approved memory</button><small class="subtle">${evidence.length} objective events available. Copy IDs from learning history.</small></details></div></section>`}
function historySummary(event,byId){
  const {kind,payload}=event;
  if(kind==='ai_text.requested')return (payload.input_kind==='camera_frame'?'Frame question':'Text question')+' · '+payload.text;
  if(kind==='ai_text.completed'){
    const request=byId.get(event.parent_id);
    return (request?.payload.input_kind==='camera_frame'?'Frame response':'Text response')+' · '+payload.text;
  }
  if(kind==='ai_text.failed')return payload.outcome+' · '+payload.message;
  if(kind==='voice.assistant_transcript'||kind==='voice.question_transcript')return payload.text;
  if(kind==='note.saved'&&event.parent_id)return 'Personal note saved from event '+event.parent_id;
  if(kind==='question.asked')return payload.message;
  if(kind==='teacher.explained')return payload.text;
  if(kind==='assessment.graded')return `Quiz ${payload.result.score}/5 — ${payload.result.mastery_state}`;
  if(kind==='practice.graded'||kind==='activity.saved')return payload.result.code;
  if(kind==='cue.changed')return state.lesson.instruction_flow[event.cue_index].label;
  return payload.provenance||payload.interpretation_state||payload.source||'Saved lesson event';
}
function historyView(){
  const byId=new Map(state.events.map(event=>[event.id,event]));
  return`<div class="content-grid"><section class="card"><div class="card-body"><p class="eyebrow">ONE LESSON TIMELINE • SCHEMA ${state.timeline_schema_version}</p><h2>Teaching, questions &amp; evidence.</h2><p class="subtle">Server sequence/time and source provenance. Objective events are append-only; personal text stays in editable notes. Cursor ${state.cursor}.</p>${state.events.length?state.events.map(e=>`<article class="timeline-row"><span class="sequence">${e.sequence}</span><div><b>${esc(e.kind.replaceAll('.',' / '))}</b><p>${esc(historySummary(e,byId))}</p><small>${e.session_id===state.session.id?'This session':'Earlier session'} • ${esc(e.source_type)} • ${esc(e.review_state)} • segment ${e.cue_index+1} • ${esc(new Date(e.created_at).toLocaleString())}</small><small class="record-id">${esc(e.event_id)}</small><details><summary>Inspect event provenance</summary><pre>${esc(JSON.stringify(e,null,2))}</pre></details></div></article>`).join(''):'<p class="empty">No history yet.</p>'}</div></section>${progressCard()}</div>`}
function retention(){const q=state.retention_question;return`<section class="card"><div class="card-body"><p class="eyebrow">INDEPENDENT RETENTION • SEPARATE SESSION</p><h2>Balance without the learning tools.</h2><p class="subtle">${esc(q.prompt)} This response is bound to one qualifying quiz. Course notes, tutor, personal notes and prior feedback are not sent in this session.</p>${state.session.consumed?'<p class="result-box">Response consumed. Open a new learning session to inspect evidence.</p>':`${vector(q,'retention')}<button class="primary" id="submit-retention" data-mutate>Submit independent response once</button>`}${lastAction==='retention'?resultPanel():''}<div class="form-actions"><button class="secondary" id="return-learning" data-mutate>Return to learning</button></div><p class="subtle">This controlled software path cannot prove a person had no outside help. One observation is not permanent mastery.</p></div></section>`}
function notesHelp(){const help=$('#classroom .note-foot');if(help)help.textContent=follow?'Synchronized with the active teacher segment. Personal notes stay separate.':'Manual reading. Re-enable Follow teacher to synchronize. Personal notes stay separate.'}
function syncNotes({force=false}={}){const box=$('#notes-scroll');if(!box)return;notesHelp();
  const cueKey=state?`${state.session.id}:${state.progress.cue_index}`:'none';
  const next=syncNotesScroll({box,cueKey,follow,force,lastCueKey:lastNotesCueKey,scrollTop:notesScroll});
  lastNotesCueKey=next.cueKey;notesScroll=next.scrollTop;
  if(!boundNotesBoxes.has(box)){const manual=()=>{follow=false;const c=$('#follow-notes');if(c)c.checked=false;notesScroll=box.scrollTop;notesHelp()};box.addEventListener('wheel',manual,{passive:true});box.addEventListener('touchstart',manual,{passive:true});boundNotesBoxes.add(box)}
}
function completedOwnerTurnPairs(){return ownerConversation?completedOwnerMemoryTurns(ownerConversation.transcripts):[]}
function completedOwnerTurns(){return completedOwnerTurnPairs().length}
function newOwnerConversation({memory_revision=0,memory_generation=0,automatic_profile=null,memory_status='Medulla memory check is waiting for the first voice connection.',continuity_status='Medulla memory check will run before Vox speaks.',summary_status='Automatic profile status is waiting for completed turns.'}={}){
  return{session_id:crypto.randomUUID(),purpose:'OWNER_CONVERSATION',view:'conversation',transcripts:[],memory_status,continuity_status,memory_revision,memory_generation,memory_saved_turn:0,memory_requests:{},final_memory_saved:false,final_memory_utterance_count:0,memory_pending:false,memory_promise:null,memory_save_failed:false,memory_next_action:'rotate',finalizing:false,finalize_promise:null,automatic_profile,summary_status,persona:{revision:0,record:null,history:[],loaded:false,loading:false,status:'Load the shared Mr. Vox persona from Medulla.',draft:{...VOX_PERSONA_BASELINE},change_reason:''},archive:{collection:'observations',items:[],cursor:'',hasMore:false,loading:false,searchResults:null,profileRevision:memory_revision,status:'Load a page or search the complete archive.'}};
}
function ownerPersonaMarkup(){
  const p=ownerConversation.persona,content=p.draft||VOX_PERSONA_BASELINE;
  const panelOpen=document.getElementById('owner-persona-panel')?.open===true;
  const fields=VOX_PERSONA_FIELDS.map(([key,label])=>`<label class="form-label" for="owner-persona-${key}">${esc(label)}</label><textarea class="standard" id="owner-persona-${key}" maxlength="${key==='role'?240:1800}">${esc(content[key]||'')}</textarea>`).join('');
  const restorable=p.history.filter(item=>item.revision<p.revision).map(item=>`<option value="${item.revision}">Revision ${item.revision} · ${esc(item.provenance||'published')} · ${esc((item.created_at||'').slice(0,10))}</option>`).join('');
  return`<details class="owner-memory" id="owner-persona-panel" ${panelOpen?'open':''}><summary>Shared Mr. Vox identity (versioned in Medulla)</summary><p class="subtle">This shared character definition is separate from personal memories. Publish creates an immutable revision; restore publishes a new revision from an earlier one. Fixed privacy, identity, and memory rules cannot be changed here.</p><p class="subtle" id="owner-persona-status" role="status" aria-live="polite">${esc(p.status)}</p><div class="form-actions"><button type="button" class="secondary" id="load-owner-persona" ${p.loading?'disabled':''}>Load current persona</button><span>Current revision: ${p.revision||'source baseline only'}</span></div><div id="owner-persona-fields">${fields}<label class="form-label" for="owner-persona-reason">Change reason (required)</label><input class="standard" id="owner-persona-reason" maxlength="300" value="${esc(p.change_reason||'')}" placeholder="Why this revision is being published"><div class="form-actions"><button type="button" class="secondary" id="publish-owner-persona" ${p.loading?'disabled':''}>Publish new version</button></div></div><h3>Revision history</h3><div class="form-actions"><label class="form-label" for="owner-persona-restore-target">Restore from revision</label><select class="standard" id="owner-persona-restore-target" ${restorable?'':'disabled'}>${restorable||'<option value="">No earlier published revision yet</option>'}</select><button type="button" class="secondary" id="restore-owner-persona" ${restorable?'':'disabled'}>Restore as new version</button></div><ol>${p.history.slice(0,8).map(item=>`<li>r${item.revision}: ${esc(item.change_reason||item.provenance||'published')}${item.rollback_of_revision?` (restored from r${item.rollback_of_revision})`:''}</li>`).join('')||'<li>No Medulla persona revisions yet.</li>'}</ol></details>`;
}
function setOwnerPersonaStatus(message){if(!ownerConversation)return;ownerConversation.persona.status=message;const status=document.getElementById('owner-persona-status');if(status)status.textContent=message}
async function ownerPersonaRequest(action,fields={}){
  const conversationId=ownerConversation?.session_id;if(!conversationId)throw Error('Open the private owner conversation first.');
  const operationId=uid();let response;
  for(let attempt=0;attempt<13;attempt++){
    response=await api('/api/voice/conversation_persona',{method:'POST',body:{conversation_id:conversationId,operation_id:operationId,action,...fields},timeoutMs:12000});
    const receipt=response.result||{};
    if(receipt.status==='completed')return receipt.result||{ok:false,error_code:'empty_result'};
    if(!['pending','claimed'].includes(receipt.status))return{ok:false,status:receipt.status||'unavailable',error_code:receipt.error_code||receipt.status||'unavailable'};
    setOwnerPersonaStatus(`Medulla is processing the persona request (${receipt.status}).`);
    await new Promise(resolve=>setTimeout(resolve,650));
    if(ownerConversation?.session_id!==conversationId)throw Error('The owner conversation changed before Medulla replied.');
  }
  return{ok:false,status:response?.result?.status||'pending',error_code:'not_confirmed'};
}
async function loadOwnerPersona(){
  if(!ownerConversation)return;const persona=ownerConversation.persona;persona.loading=true;setOwnerPersonaStatus('Loading the shared persona from Medulla…');
  const conversationId=ownerConversation.session_id;render();
  try{
    const result=await ownerPersonaRequest('get');if(ownerConversation?.session_id!==conversationId)return;
    persona.loading=false;persona.loaded=result.ok===true;
    if(result.ok&&result.found){persona.record=result;persona.revision=result.revision;persona.history=Array.isArray(result.history)?result.history:[];persona.draft={...result.persona};persona.change_reason='';persona.status=`Loaded Medulla persona revision ${result.revision}.`}
    else if(result.ok&&result.found===false){persona.record=null;persona.revision=0;persona.history=[];persona.draft={...VOX_PERSONA_BASELINE};persona.change_reason='';persona.status='No shared persona is published yet. The current source baseline is shown; publish it deliberately to create revision 1.'}
    else{persona.status=`Medulla persona is unavailable (${result.status||result.error_code||'not confirmed'}). Vox continues using the local source baseline.`}
  }catch(error){if(ownerConversation?.session_id===conversationId){persona.loading=false;persona.status=`Medulla persona load was not confirmed (${error.message}). Vox continues using the local source baseline.`}}
  if(ownerConversation?.session_id===conversationId)render();
}
async function publishOwnerPersona(){
  if(!ownerConversation)return;const p=ownerConversation.persona,reason=p.change_reason.trim();
  if(!reason){setOwnerPersonaStatus('Add a short change reason before publishing.');return}
  p.loading=true;setOwnerPersonaStatus('Publishing a new immutable persona revision…');render();
  try{const result=await ownerPersonaRequest('publish',{expected_revision:p.revision,persona:p.draft,change_reason:reason});
    if(result.ok&&result.saved){p.loading=false;setOwnerPersonaStatus(`Medulla confirmed persona revision ${result.revision} is saved.`);await loadOwnerPersona()}
    else{p.loading=false;setOwnerPersonaStatus(`Persona publish was not confirmed (${result.error_code||result.status||'unavailable'}). Reload the current revision before retrying.`);render()}
  }catch(error){p.loading=false;setOwnerPersonaStatus(`Persona publish was not confirmed (${error.message}). Reload before retrying.`);render()}
}
async function restoreOwnerPersona(){
  if(!ownerConversation)return;const p=ownerConversation.persona,target=Number(document.getElementById('owner-persona-restore-target')?.value);
  if(!Number.isSafeInteger(target)||target<1||target>=p.revision){setOwnerPersonaStatus('Choose an earlier published revision to restore.');return}
  const reason=`Restore from revision ${target}`;p.loading=true;setOwnerPersonaStatus(`Restoring revision ${target} as a new version…`);render();
  try{const result=await ownerPersonaRequest('restore',{expected_revision:p.revision,target_revision:target,change_reason:reason});
    if(result.ok&&result.saved){p.loading=false;setOwnerPersonaStatus(`Medulla confirmed restore as new persona revision ${result.revision}.`);await loadOwnerPersona()}
    else{p.loading=false;setOwnerPersonaStatus(`Restore was not confirmed (${result.error_code||result.status||'unavailable'}). Reload before retrying.`);render()}
  }catch(error){p.loading=false;setOwnerPersonaStatus(`Restore was not confirmed (${error.message}). Reload before retrying.`);render()}
}
function ownerMemoryStatus(message){if(!ownerConversation)return;ownerConversation.summary_status=message;const status=document.getElementById('owner-summary-status');if(status)status.textContent=message;const retry=document.getElementById('retry-owner-memory');if(retry){retry.hidden=!ownerConversation.memory_save_failed;retry.disabled=!!ownerConversation.finalizing;retry.textContent=ownerConversation.memory_next_action==='close'?'Retry save and end conversation':'Retry save and start a fresh conversation'}}
function latestOwnerSession(profile){return(Array.isArray(profile?.sessions)?profile.sessions:[]).slice().sort((a,b)=>Date.parse(b.updated_at||'')-Date.parse(a.updated_at||''))[0]||null}
function ownerContinuityMessage(profile,outcome='included',factsCount=0){
  if(outcome==='timeout'||outcome==='error')return`Medulla memory check could not be confirmed (${outcome}). Vox will start without claiming a saved recap.`;
  const latest=latestOwnerSession(profile);
  if(latest?.summary)return`Medulla memory check confirmed. Last saved session: ${latest.summary}`;
  const entries=Array.isArray(profile?.entries)?profile.entries.length:0;
  return`Medulla memory check confirmed: ${factsCount} explicit fact(s), ${entries} automatic profile observation(s), and no saved session recap yet. Starting fresh.`;
}
async function refreshOwnerMemoryProfile(current){
  const data=await api('/api/voice/conversation_memory_profile',{method:'POST',body:{conversation_id:current.session_id},timeoutMs:10000}),result=data.result||{},outcome=['included','absent','timeout','error'].includes(result.outcome)?result.outcome:'error',profile=result.automatic_profile&&typeof result.automatic_profile==='object'?result.automatic_profile:null;
  const factsCount=Number.isSafeInteger(result.facts_count)?result.facts_count:0;
  if(outcome==='included'&&profile){
    current.automatic_profile=profile;
    current.memory_revision=Number.isSafeInteger(profile.revision)?profile.revision:current.memory_revision;
    current.continuity_status=ownerContinuityMessage(profile,'included',factsCount);
    current.memory_status=`Medulla memory check confirmed: ${factsCount} explicit fact(s), ${profile.entries?.length||0} automatic observation(s), profile revision ${current.memory_revision}.`;
    current.summary_status=profile.sessions?.length?`Loaded ${profile.sessions.length} saved session recap(s); latest profile revision ${current.memory_revision}.`:'No prior session recap is saved yet.';
    const node=document.getElementById('owner-auto-profile-content');if(node)node.innerHTML=ownerProfileMarkup(profile);
  }else{
    current.continuity_status=outcome==='absent'?'Medulla found no saved owner context. Starting fresh.':`Medulla memory check could not be confirmed (${outcome}). Vox will not claim a saved recap.`;
    current.memory_status=outcome==='absent'?'Medulla memory check confirmed: no saved owner context was found.':`Medulla memory check was not confirmed (${outcome}).`;
    current.summary_status=outcome==='absent'?'No saved session recap is available yet.':'Saved session recaps could not be confirmed.';
    if(!current.automatic_profile){const node=document.getElementById('owner-auto-profile-content');if(node)node.innerHTML=ownerProfileMarkup(null)}
  }
  const continuity=document.getElementById('owner-continuity-check');if(continuity)continuity.textContent=current.continuity_status;
  const status=document.getElementById('owner-memory-status');if(status)status.textContent=current.memory_status;
  const summaryStatus=document.getElementById('owner-summary-status');if(summaryStatus)summaryStatus.textContent=current.summary_status;
  return outcome==='included'&&!!profile;
}
async function checkOwnerMemoryOnEntry(current){
  current.memory_status='Checking saved Medulla context before Vox speaks…';current.continuity_status='Checking for the latest saved context…';current.summary_status='Checking saved session recaps…';render();
  try{await refreshOwnerMemoryProfile(current)}catch(error){if(ownerConversation!==current)return;const code=Number.isSafeInteger(error?.status)?`HTTP ${error.status}`:'request_failed';current.memory_status=`Medulla memory check was not confirmed (${code}). Vox will not claim a saved recap.`;current.continuity_status=current.memory_status;current.summary_status='Saved session recaps could not be confirmed.';const continuity=document.getElementById('owner-continuity-check');if(continuity)continuity.textContent=current.continuity_status;const status=document.getElementById('owner-memory-status');if(status)status.textContent=current.memory_status;const summaryStatus=document.getElementById('owner-summary-status');if(summaryStatus)summaryStatus.textContent=current.summary_status}
}
function ownerProfileMarkup(profile){const entries=Array.isArray(profile?.entries)?profile.entries:[],sessions=Array.isArray(profile?.sessions)?profile.sessions:[];return entries.length||sessions.length?`${entries.length?`<h3>Profile observations</h3><ul>${entries.map(item=>`<li><b>${esc(item.topic||'General')}</b> • ${esc(item.category)} (${esc(item.evidence||'unspecified')}, confidence ${esc(item.confidence??'—')}, revision ${esc(item.revision??'—')})<br><small>Updated ${esc(item.updated_at||'unknown')}; turns ${esc((item.turn_numbers||[]).join(', ')||'not recorded')}</small><label class="sr-only" for="owner-auto-memory-${esc(item.id)}">Edit automatic memory observation</label><input class="standard" id="owner-auto-memory-${esc(item.id)}" data-owner-memory-input="${esc(item.id)}" maxlength="240" value="${esc(item.text)}"><div class="form-actions"><button type="button" class="secondary" data-auto-memory-action="replace" data-auto-memory-id="${esc(item.id)}">Save edit</button><button type="button" class="secondary" data-auto-memory-action="delete" data-auto-memory-id="${esc(item.id)}">Remove</button></div></li>`).join('')}</ul>`:''}${sessions.length?`<h3>Recent sessions</h3><ul>${sessions.map(item=>`<li>${esc(item.summary)}<br><small>Updated ${esc(item.updated_at||'unknown')}; session revision ${esc(item.revision??'—')}</small></li>`).join('')}</ul>`:''}`:'<p class="subtle">No automatic profile observations or session summaries have been saved yet.</p>'}
function ownerArchiveMarkup(archive){
  const items=Array.isArray(archive?.items)?archive.items:[],collection=archive?.collection||'observations';
  if(Array.isArray(archive?.searchResults))return archive.searchResults.length?archive.searchResults.map(item=>`<article class="owner-archive-record"><p><b>${esc((item.topics||[]).join(' · ')||item.topic||item.category||item.type||'Memory')}</b> <span class="source-tag">${esc(item.category||item.type||'record')}</span></p><p>${esc(item.text||item.summary||'')}</p><small>${esc(item.provenance||'Medulla')} • ${esc(item.updated_at||item.started_at||'date unavailable')} • session ${esc(item.session_id||'not linked')}${item.matched_terms?.length?` • matched ${esc(item.matched_terms.join(', '))}`:''}</small></article>`).join(''):'<p class="subtle">No matching saved memory was found. Vox has no matching archive record to rely on.</p>';
  if(!archive?.loaded)return'<p class="subtle">Load a page to browse the complete saved archive. Each page is bounded and loaded on demand.</p>';
  let rows='';
  if(collection==='observations')rows=items.map(item=>`<article class="owner-archive-record"><p><b>${esc(item.topic||'General')}</b> • ${esc(item.category||'fact')} <span class="source-tag">${esc(item.evidence||'unspecified')}</span></p><p>${esc(item.text||'')}</p><small>Saved ${esc(item.updated_at||'unknown')} • revision ${esc(item.revision??'—')} • session ${esc(item.session_id||'unknown')}</small><label class="sr-only" for="owner-archive-memory-${esc(item.id)}">Edit saved memory</label><input class="standard" id="owner-archive-memory-${esc(item.id)}" data-archive-memory-input="${esc(item.id)}" maxlength="240" value="${esc(item.text||'')}"><div class="form-actions"><button type="button" class="secondary" data-archive-memory-action="replace" data-archive-memory-id="${esc(item.id)}">Save edit</button><button type="button" class="secondary" data-archive-memory-action="delete" data-archive-memory-id="${esc(item.id)}">Remove from active memory</button></div></article>`).join('');
  else if(collection==='sessions')rows=items.map(item=>`<article class="owner-archive-record"><p><b>${esc(new Date(item.started_at||item.updated_at||'').toLocaleString())}</b></p><p>${esc(item.summary||'')}</p><small>Updated ${esc(item.updated_at||'unknown')} • revision ${esc(item.revision??'—')} • ${item.final_session?'whole-session recap':'checkpoint'}</small></article>`).join('');
  else if(collection==='facts')rows=items.map(item=>`<article class="owner-archive-record"><p><b>${esc(item.category||'fact')}</b></p><p>${esc(item.text||'')}</p><small>Updated ${esc(item.updated_at||'unknown')} • revision ${esc(item.revision??'—')} • ${esc(item.provenance||'')}</small></article>`).join('');
  else rows=items.map(item=>`<article class="owner-archive-record"><p><b>${esc(item.topic||item.topic_id||'Topic')}</b></p><small>Categories: ${esc((item.categories||[]).join(', '))} • updated ${esc(item.updated_at||'unknown')}</small></article>`).join('');
  return`${rows||'<p class="subtle">No records in this page.</p>'}${archive.hasMore?'<div class="form-actions"><button type="button" class="secondary" data-owner-archive-more>Load next page</button></div>':''}`;
}
function renderOwnerArchive(){const archive=ownerConversation?.archive;if(!archive)return;const content=document.getElementById('owner-archive-content');if(content)content.innerHTML=ownerArchiveMarkup(archive);const status=document.getElementById('owner-archive-status');if(status)status.textContent=archive.status;const load=document.getElementById('load-owner-archive');if(load)load.disabled=archive.loading;const search=document.querySelector('#owner-memory-search-form button[type="submit"]');if(search)search.disabled=archive.loading;const select=document.getElementById('owner-archive-collection');if(select)select.disabled=archive.loading}
async function searchOwnerMemoryArchive(){
  const current=ownerConversation,archive=current?.archive;if(!current||!archive||archive.loading)return;
  const form=document.getElementById('owner-memory-search-form');if(!form)return;
  const value=id=>form.elements.namedItem(id)?.value?.trim()||'';
  const body={conversation_id:current.session_id,operation_id:uid().replaceAll('-',''),query:value('query'),topic:value('topic'),category:value('category'),from_date:value('from_date'),to_date:value('to_date')};
  if(!body.query){archive.status='Enter a topic or phrase to search.';renderOwnerArchive();return}
  archive.loading=true;archive.loaded=true;archive.items=[];archive.searchResults=[];archive.hasMore=false;archive.status='Searching all saved observations, facts, and session recaps…';renderOwnerArchive();
  try{
    let result=(await api('/api/voice/conversation_memory_search',{method:'POST',body,timeoutMs:18000})).result||{};
    for(let attempt=0;!result.searched&&['pending','claimed'].includes(result.status)&&result.request_id&&attempt<12;attempt++){
      await new Promise(resolve=>setTimeout(resolve,500));result=(await api('/api/voice/conversation_memory_result',{method:'POST',body:{conversation_id:current.session_id,request_id:result.request_id},timeoutMs:7000})).result||result;
    }
    if(ownerConversation!==current)return;
    if(result.searched!==true||!Array.isArray(result.results)){archive.status=`Medulla search was not confirmed (${result.error_code||result.status||'unavailable'}).`;archive.searchResults=[];return}
    archive.searchResults=result.results;archive.status=result.found?`Found ${result.total_matches} matching active memories; showing ${result.results.length} ranked results.`:'Search completed. No matching active memories were found.';
  }catch(error){archive.searchResults=[];archive.status=`Medulla search was not confirmed (${Number.isSafeInteger(error?.status)?`HTTP ${error.status}`:'request_failed'}).`}
  finally{archive.loading=false;renderOwnerArchive()}
}
async function loadOwnerMemoryArchive({more=false,collection=null}={}){
  const current=ownerConversation;if(!current||current.archive?.loading)return;
  const archive=current.archive||{collection:'observations',items:[],cursor:'',hasMore:false,profileRevision:current.memory_revision};current.archive=archive;
  const chosen=collection||document.getElementById('owner-archive-collection')?.value||archive.collection||'observations';
  if(!more){archive.collection=chosen;archive.items=[];archive.cursor='';archive.hasMore=false;archive.loaded=true;archive.searchResults=null}
  archive.loading=true;archive.status=`Loading ${chosen} from Medulla…`;renderOwnerArchive();
  try{
    let result=(await api('/api/voice/conversation_memory_archive',{method:'POST',body:{conversation_id:current.session_id,operation_id:uid().replaceAll('-',''),collection:chosen,page_size:10,cursor:more?archive.cursor:''},timeoutMs:15000})).result||{};
    for(let attempt=0;['pending','claimed'].includes(result.status)&&result.request_id&&attempt<20;attempt++){
      await new Promise(resolve=>setTimeout(resolve,500));
      result=(await api('/api/voice/conversation_memory_result',{method:'POST',body:{conversation_id:current.session_id,request_id:result.request_id},timeoutMs:7000})).result||result;
    }
    if(ownerConversation!==current)return;
    if(result.saved!==true||!Array.isArray(result.items)){archive.status=`Medulla archive page was not confirmed (${result.error_code||result.status||'unavailable'}).`;return}
    const byId=new Map((more?archive.items:[]).map(item=>[item.id,item]));for(const item of result.items)byId.set(item.id,item);
    archive.items=[...byId.values()];archive.cursor=result.next_cursor||'';archive.hasMore=result.has_more===true;archive.profileRevision=Number.isSafeInteger(result.profile_revision)?result.profile_revision:archive.profileRevision;
    current.memory_revision=Math.max(current.memory_revision||0,archive.profileRevision||0);
    archive.status=`Loaded ${archive.items.length} ${chosen}; ${archive.hasMore?'more pages are available.':'end of this archive.'}`;
  }catch(error){archive.status=`Medulla archive page was not confirmed (${Number.isSafeInteger(error?.status)?`HTTP ${error.status}`:'request_failed'}).`}
  finally{archive.loading=false;renderOwnerArchive()}
}
async function editOwnerArchivedMemory(entry,action){
  const current=ownerConversation,archive=current?.archive;if(!current||!archive||archive.loading)return;
  const input=[...document.querySelectorAll('[data-archive-memory-input]')].find(node=>node.dataset.archiveMemoryInput===entry.id),text=action==='replace'?input?.value.trim()||'':'';
  if(action==='replace'&&!text){archive.status='An edited memory cannot be empty.';renderOwnerArchive();return}
  archive.loading=true;archive.status=action==='delete'?'Removing this memory from active context…':'Saving the memory edit…';renderOwnerArchive();
  try{
    let result=(await api('/api/voice/conversation_memory_edit',{method:'POST',body:{conversation_id:current.session_id,operation_id:uid().replaceAll('-',''),entry_id:entry.id,action,expected_profile_revision:archive.profileRevision,expected_entry_revision:entry.revision,text},timeoutMs:10000})).result||{};
    for(let attempt=0;!result.saved&&['pending','claimed'].includes(result.status)&&attempt<15;attempt++){
      await new Promise(resolve=>setTimeout(resolve,500));result=(await api('/api/voice/conversation_memory_result',{method:'POST',body:{conversation_id:current.session_id,request_id:result.request_id},timeoutMs:7000})).result||result;
    }
    if(ownerConversation!==current)return;
    if(result.saved!==true){archive.status=`Medulla did not confirm the memory change (${result.error_code||result.status||'unavailable'}).`;return}
    archive.profileRevision=Number.isSafeInteger(result.memory_revision)?result.memory_revision:archive.profileRevision+1;current.memory_revision=archive.profileRevision;
    if(action==='delete')archive.items=archive.items.filter(item=>item.id!==entry.id);else archive.items=archive.items.map(item=>item.id===entry.id?{...item,text,revision:entry.revision+1,evidence:'directly_stated',confidence:1,provenance:'OWNER_EDITED_AUTO_MEMORY'}:item);
    archive.status=action==='delete'?'Removed from active memory; the archived version and linked session history are retained.':'Medulla confirmed the memory edit and retained its prior revision.';
  }catch(error){archive.status=`Medulla did not confirm the memory change (${Number.isSafeInteger(error?.status)?`HTTP ${error.status}`:'request_failed'}).`}
  finally{archive.loading=false;renderOwnerArchive()}
}
async function requestOwnerMemoryEvaluation({final=false}={}){
  const current=ownerConversation;if(!current)return {saved:false,status:'not_owner'};
  if(current.memory_promise)return current.memory_promise;
  const task=(async()=>{
    try{
      if(!continuity.get(ownerDevice,current.session_id))await openDeviceOwner(current);
      const input=ownerMemoryEvaluationInput(current.transcripts);
      if(input.turns.length||input.unpaired_utterances.length){
        const turns=[...input.turns,...input.unpaired_utterances.map(t=>({turn_number:t.turn_number,user:t.speaker==='user'?t.text:'',assistant:t.speaker==='assistant'?t.text:''}))].sort((a,b)=>a.turn_number-b.turn_number);
        continuity.syncTurns(ownerDevice,current.session_id,turns);
      }
      const result=await continuity.checkpoint(ownerDevice,current.session_id,{final});
      if(ownerConversation!==current)return result;
      if(result.saved){current.final_memory_saved=final;current.last_memory_result=result;ownerMemoryStatus('Medulla confirmed the device summary save.')}
      else if(!result.skipped){current.memory_save_failed=true;ownerMemoryStatus('Device memory is pending. Reconnect Medulla and retry the save.')}
      return result;
    }catch{current.memory_save_failed=true;ownerMemoryStatus('Device memory save is unconfirmed.');return {saved:false,status:'unconfirmed'}}
  })();
  current.memory_promise=task;
  try{return await task}finally{current.memory_promise=null}
}
async function finalizeOwnerConversation({conversation_id,rotate=false,drain=false,retry=false}={}){
  const current=ownerConversation;if(!current||current.session_id!==conversation_id)return{saved:false,status:'conversation_changed'};
  if(current.finalize_promise)return current.finalize_promise;
  current.finalizing=true;current.memory_next_action=rotate?'rotate':'close';current.memory_save_failed=false;controls();
  const task=(async()=>{
    if(drain)try{await window.academyLiveVoice?.stopAndDrain?.('owner_stop')}catch{}
    let memory=current.final_memory_saved?(current.last_memory_result||{saved:true,status:'saved',final_session:true}):await requestOwnerMemoryEvaluation({final:true,retry});
    const noTranscript=memory.status==='not_due'&&memory.skipped===true;
    if(memory.saved!==true&&!noTranscript){current.memory_save_failed=true;ownerMemoryStatus(`Save is still unconfirmed (${memory.error_code||memory.status||'unavailable'}). The transcript is being held in this page. Retry to reconcile it before starting another voice session.`);controls();return memory}
    try{await api('/api/voice/conversation_stop',{method:'POST',body:{conversation_id,operation_id:uid()},timeoutMs:7000})}
    catch(error){current.memory_save_failed=true;memory={...memory,saved:false,status:'close_unconfirmed',error_code:Number.isSafeInteger(error?.status)?`HTTP ${error.status}`:'close_unconfirmed'};ownerMemoryStatus('The memory result is saved, but closing the old voice session was not confirmed. Retry to reconcile the session before starting again.');controls();return memory}
    if(ownerConversation!==current)return{...memory,status:'conversation_changed'};
    const retiredVoice=await window.academyLiveVoice?.retireOwnerConversation?.({conversation_id});
    if(retiredVoice?.retired===false){ownerMemoryStatus('Memory save and session closure are confirmed, but the old voice connection is still stopping. Wait before starting fresh.');controls();return{...memory,status:'voice_shutdown_pending'}}
    if(rotate){
      const savedText=memory.saved===true?`Previous session saved at Medulla revision ${memory.memory_revision??current.memory_revision}. A fresh context check will run before Vox speaks.`:'No conversation transcript needed saving. A fresh context check will run before Vox speaks.';
      const queueNote=retiredVoice?.discarded_events?` ${retiredVoice.discarded_events} old voice-status event(s) remained unconfirmed after the session closed; the saved memory is preserved.`:'';
      ownerConversation=newOwnerConversation({memory_revision:current.memory_revision,memory_generation:current.memory_generation,automatic_profile:current.automatic_profile,memory_status:savedText,continuity_status:'Medulla context will be checked fresh before Vox speaks.',summary_status:savedText+queueNote});if(current.private_classroom)ownerConversation.private_classroom=current.private_classroom;render();notice(memory.saved===true?'Whole-session memory saved. A fresh voice session is ready.':'Voice stopped. A fresh voice session is ready.');
    }else{ownerConversation=null;await openAuthorizedClassroom();const memoryText=memory.saved===true?`Whole-session memory saved at revision ${memory.memory_revision??current.memory_revision}.`:noTranscript?'There was no transcript to save.':`Automatic memory was not confirmed (${memory.error_code||memory.status||'unavailable'}).`;notice('Conversation ended. '+memoryText,memory.saved!==true&&!noTranscript)}
    return memory;
  })().catch(error=>{current.memory_save_failed=true;const code=Number.isSafeInteger(error?.status)?`HTTP ${error.status}`:'finalization_failed';ownerMemoryStatus(`Conversation finalization was not confirmed (${code}); the current transcript remains in this page. Retry before starting a fresh voice session.`);controls();return{saved:false,status:'unconfirmed',error_code:code}}).finally(()=>{
    if(ownerConversation===current){current.finalizing=false;current.finalize_promise=null;const retryButton=document.getElementById('retry-owner-memory');if(retryButton)retryButton.disabled=false;controls()}
  });
  current.finalize_promise=task;return task;
}
async function retryOwnerMemoryFinalization(){
  const current=ownerConversation;if(!current||!current.memory_save_failed||current.finalizing)return;
  return await finalizeOwnerConversation({conversation_id:current.session_id,rotate:current.memory_next_action!=='close',retry:true});
}
async function editOwnerMemoryEntry(entry,action){
  const current=ownerConversation;if(!current||current.memory_pending)return;
  const input=[...document.querySelectorAll('[data-owner-memory-input]')].find(node=>node.dataset.ownerMemoryInput===entry.id),text=action==='replace'?input?.value.trim()||'':'';
  if(action==='replace'&&!text){ownerMemoryStatus('An edited profile observation cannot be empty.');return}
  ownerMemoryStatus(action==='delete'?'Removing this observation and its session recap from Medulla…':'Saving the edited observation to Medulla…');
  const operationId=uid().replaceAll('-','');let result;
  try{
    const data=await api('/api/voice/conversation_memory_edit',{method:'POST',body:{conversation_id:current.session_id,operation_id:operationId,entry_id:entry.id,action,expected_profile_revision:current.memory_revision,expected_entry_revision:entry.revision,text},timeoutMs:10000});result=data.result||{};
    for(let attempt=0;!result.saved&&['pending','claimed'].includes(result.status)&&attempt<15;attempt++){await new Promise(resolve=>setTimeout(resolve,700));result=(await api('/api/voice/conversation_memory_result',{method:'POST',body:{conversation_id:current.session_id,request_id:result.request_id},timeoutMs:5000})).result||result}
    if(result.saved!==true){ownerMemoryStatus(`Medulla did not confirm the profile change (${result.error_code||result.status||'unavailable'}).`);return}
    const profile=current.automatic_profile||{revision:0,entries:[],sessions:[]};current.memory_revision=result.memory_revision;profile.revision=result.memory_revision;profile.entries=profile.entries.filter(item=>item.id!==entry.id);if(action==='replace')profile.entries.push({...entry,text,evidence:'directly_stated',confidence:1,revision:entry.revision+1,updated_at:new Date().toISOString(),provenance:'OWNER_EDITED_AUTO_MEMORY'});profile.sessions=profile.sessions.filter(item=>item.session_id!==entry.session_id);current.automatic_profile=profile;
    ownerMemoryStatus(`Medulla confirmed the ${action==='delete'?'removal':'edit'} at profile revision ${current.memory_revision}. The linked recap remains in history and is no longer part of the active context.`);
    const panel=document.getElementById('owner-auto-profile-content');if(panel)panel.innerHTML=ownerProfileMarkup(profile);
  }catch(error){ownerMemoryStatus(`Medulla did not confirm the profile change (${error.message}).`)}
}
function render(){
  notesScroll=$('#notes-scroll')?.scrollTop??notesScroll;
  window.academyTeacherStage?.park();
  if(entryMode==='home'){
    document.body.dataset.authState='locked';document.body.dataset.focusMode='home';
    $('#page-title').hidden=true;$('.breadcrumb').hidden=true;$('.learner-field').hidden=true;
    $('#classroom').innerHTML='';controls();return;
  }
  if(ownerConversation){
    if(catalogBrowser.scope!==ownerConversation.session_id)catalogBrowser={scope:ownerConversation.session_id,status:'Not connected yet.',items:[],selected:null,busy:false};
    document.body.dataset.authState='unlocked';document.body.dataset.focusMode='conversation';$('#page-title').hidden=true;
    $('.breadcrumb').hidden=true;$('.learner-field').hidden=true;$('#reconnect').hidden=true;
    $('#classroom').innerHTML=`<section class="card owner-conversation-card"><div class="card-body"><p class="eyebrow">PRIVATE OWNER CONVERSATION</p><h1>Talk with Mr. Vox</h1><p class="subtle">This conversation is separate from lessons, learner records, notes, and grades. Live voice is started only when you choose Start voice conversation.</p><div class="owner-conversation-stage" data-conversation-teacher-slot></div><form id="device-owner-form"><label class="form-label">Message Mr. Vox<input class="standard" name="message" maxlength="1000" required></label><button class="secondary" type="submit">Send</button><p id="device-owner-reply" role="status" aria-live="polite"></p></form><p class="subtle">Medulla context is requested only for the owner namespace. On Stop, completed turns and usable unpaired speech are evaluated together; concise categorized observations and a session recap are persisted. Spoken text and raw transcripts remain in this browser session.</p><p class="owner-continuity" id="owner-continuity-check" role="status" aria-live="polite">Medulla memory check will run before Vox speaks.</p><p class="subtle" id="owner-memory-status" role="status" aria-live="polite">Medulla memory check is waiting for the first voice connection.</p><p class="subtle" id="owner-summary-status" role="status" aria-live="polite">Automatic profile status is waiting for completed turns.</p><button type="button" class="secondary" id="retry-owner-memory" hidden>Retry memory save</button><details class="owner-memory"><summary>Automatic profile from Medulla</summary><div id="owner-auto-profile-content"><p class="subtle">The latest profile and session summaries appear after Medulla context is loaded.</p></div></details>${ownerPersonaMarkup()}<details class="owner-memory"><summary>Save a fact for future conversations</summary><p class="subtle">Only the fact you write below or explicitly ask Mr. Vox to remember is sent to owner-scoped Medulla. Voice transcripts are not saved.</p><label class="form-label" for="owner-context-summary">Fact or preference (maximum 240 characters)</label><textarea class="standard" id="owner-context-summary" maxlength="240" placeholder="A preference or fact you want Mr. Vox to remember."></textarea><div class="form-actions"><button type="button" class="secondary" id="save-owner-context">Save fact to Medulla</button><span id="owner-context-status" role="status" aria-live="polite"></span></div></details><button type="button" class="secondary" id="end-owner-conversation">End conversation &amp; return to Academy</button></div></section>`;
    const archivePanel=document.createElement('details');archivePanel.className='owner-memory';archivePanel.id='owner-medulla-archive';archivePanel.innerHTML=`<summary>Search and browse the Medulla archive</summary><p class="subtle">Topics are personal and flexible. Record categories keep the same evidence meaning for every user. Search checks saved observations, facts, and session recaps across the full archive; results stay within this owner account.</p><form id="owner-memory-search-form"><label class="form-label" for="owner-archive-query">Search all saved memory</label><input class="standard" id="owner-archive-query" name="query" type="search" maxlength="160" placeholder="A topic, decision, or earlier conversation" required><div class="form-actions"><label class="form-label" for="owner-archive-topic">User topic</label><input class="standard" id="owner-archive-topic" name="topic" maxlength="64" placeholder="Optional topic filter"><label class="form-label" for="owner-archive-category">Record category</label><select class="standard" id="owner-archive-category" name="category"><option value="">All categories</option>${['fact','preference','goal','success','struggle','correction','next_step','session'].map(value=>`<option value="${value}">${value.replaceAll('_',' ')}</option>`).join('')}</select><label class="form-label" for="owner-archive-from">From date</label><input class="standard" id="owner-archive-from" name="from_date" type="date"><label class="form-label" for="owner-archive-to">Through date</label><input class="standard" id="owner-archive-to" name="to_date" type="date"><button type="submit" class="secondary" ${ownerConversation.archive.loading?'disabled':''}>Search archive</button></div></form><div class="form-actions"><label class="form-label" for="owner-archive-collection">Browse archive section</label><select class="standard" id="owner-archive-collection">${[['observations','Memory observations'],['sessions','Session history'],['facts','Saved facts'],['topics','Topics']].map(([value,label])=>`<option value="${value}" ${ownerConversation.archive.collection===value?'selected':''}>${label}</option>`).join('')} </select><button type="button" class="secondary" id="load-owner-archive" ${ownerConversation.archive.loading?'disabled':''}>Load page</button></div><p class="subtle" id="owner-archive-status" role="status" aria-live="polite">${esc(ownerConversation.archive.status)}</p><div id="owner-archive-content">${ownerArchiveMarkup(ownerConversation.archive)}</div>`;document.getElementById('owner-auto-profile-content')?.closest('details')?.after(archivePanel);
    const catalogDetails=document.createElement('details');catalogDetails.className='owner-memory';
    catalogDetails.innerHTML='<summary>Browse the Curriculum Library</summary><div id="owner-catalog-content">'+catalogPanel()+'</div>';
    archivePanel.after(catalogDetails);
    const teachingDetails=document.createElement('details');teachingDetails.className='owner-memory';teachingDetails.id='phase3-teaching-details';teachingDetails.open=phase3UI.ownerExpanded();teachingDetails.addEventListener('toggle',()=>{if(teachingDetails.isConnected)phase3UI.setOwnerExpanded(teachingDetails.open)});teachingDetails.innerHTML='<summary>Curate teaching knowledge</summary><div id="phase3-teaching">'+phase3UI.ownerPanel()+'</div>';catalogDetails.after(teachingDetails);
    $('#owner-continuity-check').textContent=ownerConversation.continuity_status||'Medulla memory check will run before Vox speaks.';$('#owner-memory-status').textContent=ownerConversation.memory_status||'Medulla memory check is waiting for the first voice connection.';
    $('#owner-summary-status').textContent=ownerConversation.summary_status||'No automatic summary saved in this conversation.';
    const retry=document.getElementById('retry-owner-memory');retry.hidden=!ownerConversation.memory_save_failed;retry.disabled=!!ownerConversation.finalizing;retry.textContent=ownerConversation.memory_next_action==='close'?'Retry save and end conversation':'Retry save and start a fresh conversation';
    controls();return;
  }
  document.body.dataset.authState='unlocked';document.body.dataset.focusMode='voice-medulla';$('#page-title').hidden=false;
  $('.breadcrumb').hidden=false;$('.learner-field').hidden=false;$('#reconnect').hidden=false;
  if(!state||!['lesson','overview','readings','worksheet','activity','assessment','research','history','notes'].includes(tab)){tab='lesson';if(location.hash!=='#lesson')window.history.replaceState(null,'','#lesson')}
  if(!state){$('#progress-label').textContent='Open the lesson to retrieve saved progress';$('#progress-bar').style.width='0%';$('.lesson-meta>span').textContent='00 / 07 segments';$('#classroom').innerHTML="<div class=\"teacher-layout\"><div data-teacher-slot></div><aside class=\"teacher-notes\"><section class=\"card\"><div class=\"card-header\"><h2>Lesson notes</h2></div><div class=\"card-body\"><p class=\"subtle\">Notes load with your saved lesson. The current section will be highlighted here.</p></div></section></aside></div>";controls();return}
  const isRetention=state.session.purpose==='RETENTION';$('#classroom').innerHTML=isRetention?retention():tab==='lesson'?studio():tab==='overview'?classroomOverview():tab==='readings'?readings():tab==='worksheet'?worksheet():tab==='activity'?worksheet(true):tab==='assessment'?assessment():tab==='research'?research()+tutor():tab==='notes'?notes():historyView();
  if(!isRetention){$('#progress-label').textContent=`${state.completed_cues.length} of 7 segments visited • ${state.counts.objective} objective records saved`;$('#progress-bar').style.width=`${Math.round(state.completed_cues.length/7*100)}%`;$('.lesson-meta>span').textContent=`${String(state.progress.cue_index+1).padStart(2,'0')} / 07 segments`;}
  if(tab==='lesson'&&!isRetention&&!unitReader.pendingPath)unitReader.pendingPath=unitReader.recallPath().finally(()=>{unitReader.pendingPath=null});
  if(!isRetention)syncBoardHeader();
  restoreDrafts();controls();syncSimulation();syncNotes();$('#integrations').innerHTML=bootstrap?`<div class="service-list"><h3>Actual connection state</h3><p>Storage: ${esc(bootstrap.storage)} • identity: ${esc(bootstrap.identity)}. This is ${bootstrap.storage==='LOCAL_SQLITE'?'a local real-SQLite application, not an online deployment':'the authenticated hosted application'}.</p>${Object.entries(bootstrap.integrations).map(([k,v])=>`<p><b>${esc(k.replaceAll('_',' '))}</b> — ${esc(v.replaceAll('_',' '))}</p>`).join('')}<p>No provider keys are in browser code. Historical provider runs do not establish a current Academy connection.</p></div>`:'';
}
function updateVoices(){voices=window.speechSynthesis?window.speechSynthesis.getVoices().filter(v=>v.localService):[];const status=$('#voice-status');if(status)status.textContent=voices.length?'Local device voice available':'No local device voice available';controls()}
async function stopVoice(){if(!voice)return;const v=voice;voice=null;window.speechSynthesis.cancel();if(state?.session.id===v.sid)await mutate('speech',{phase:'cancelled',cue_index:v.cue,playhead_ms:Math.round(performance.now()-v.started)})}
async function readVoice(){if(!state||!voices.length||busy)return;await stopVoice();const c=cue(),index=state.progress.cue_index,snapshot=sid,u=new SpeechSynthesisUtterance(c.text);u.voice=chooseLocalNarrationVoice(voices);u.rate=.95;const token={sid:snapshot,cue:index,started:performance.now()};voice=token;
  u.onstart=()=>{if(voice===token)mutate('speech',{phase:'started',cue_index:index,playhead_ms:0})};
  const finish=phase=>{if(voice!==token)return;voice=null;if(sid===snapshot)mutate('speech',{phase,cue_index:index,playhead_ms:Math.round(performance.now()-token.started)})};u.onend=()=>finish('ended');u.onerror=()=>finish('error');window.speechSynthesis.speak(u);}
document.addEventListener('click',async event=>{const b=event.target.closest('button');if(!b||b.disabled)return;try{
  if(b.id==='enter-live-conversation'){
    if(busy||pending||!connected||entryMode!=='home')return;
    entryMode='conversation';ownerConversation=newOwnerConversation();render();
    await openDeviceOwner(ownerConversation);
    window.academyLiveVoice?.sync?.();await window.academyLiveVoice?.start?.();return;
  }
  if(b.id==='enter-live-class'){
    if(busy||pending||!connected||entryMode!=='home')return;
    entryMode='class';tab='lesson';window.history.replaceState(null,'','#lesson');
    if(!state||state.session.purpose!=='LEARNING')await mutate('session',{purpose:'LEARNING'},true);
    else render();
    if(!state||state.session.purpose!=='LEARNING'){entryMode='home';render();return}
    const board=await unitReader.ensureOpen();
    if(board){window.academyLiveVoice?.sync?.();await window.academyLiveVoice?.start?.()}
    return;
  }
  if(b.id==='back-to-home'){
    if(busy||pending)return;
    const result=await window.academyLiveVoice?.stopAndDrain?.('left_lesson');
    await window.academyLiveVoice?.whenIdle?.();
    if(result?.drained===false||window.academyLiveVoice?.hasUnconfirmedSaves?.()){
      notice('The previous voice session has unconfirmed saves. Retry them before leaving.',true);return;
    }
    entryMode='home';render();return;
  }
  if(b.id==='catalog-status')return await runCatalog('catalog.status');
  if(b.dataset.catalogId)return await runCatalog('catalog.get',{resource_id:b.dataset.catalogId,revision:Number(b.dataset.catalogRevision)});
  if(b.dataset.autoMemoryAction){const entry=ownerConversation?.automatic_profile?.entries?.find(item=>item.id===b.dataset.autoMemoryId);if(!entry)return;await editOwnerMemoryEntry(entry,b.dataset.autoMemoryAction);return}
  if(b.id==='load-owner-archive')return await loadOwnerMemoryArchive();
  if(b.hasAttribute('data-owner-archive-more'))return await loadOwnerMemoryArchive({more:true});
  if(b.dataset.archiveMemoryAction){const entry=ownerConversation?.archive?.items?.find(item=>item.id===b.dataset.archiveMemoryId);if(!entry)return;await editOwnerArchivedMemory(entry,b.dataset.archiveMemoryAction);return}
  if(b.id==='integrations-toggle'){$('#integrations').hidden=!$('#integrations').hidden;return}
  if(b.id==='load-owner-persona')return await loadOwnerPersona();
  if(b.id==='publish-owner-persona')return await publishOwnerPersona();
  if(b.id==='restore-owner-persona')return await restoreOwnerPersona();
  if(b.id==='save-owner-context'){
    if(!ownerConversation)return;
    const summary=$('#owner-context-summary').value.trim(),status=$('#owner-context-status');
    if(!summary){status.textContent='Write a short note first.';return}
    b.disabled=true;status.textContent='Sending your note to owner-scoped Medulla…';
    try{
      const data=await api('/api/voice/conversation_memory_save',{method:'POST',body:{conversation_id:ownerConversation.session_id,operation_id:uid(),summary},timeoutMs:5000});
      const result=data.result||{};status.textContent=result.saved===true?`Saved to Medulla (${result.provenance}; ${result.fact?.revision?'revision '+result.fact.revision:'confirmed'}).`:result.status==='pending'||result.status==='claimed'?`Queued for Medulla (${result.request_id}); save is not confirmed yet.`:`Medulla did not confirm the save (${result.error_code||result.status||'unavailable'}).`;
      if(result.saved===true&&ownerConversation){ownerConversation.memory_status='Medulla confirmed a saved owner fact. Start a new conversation to verify recall.';const memoryStatus=document.getElementById('owner-memory-status');if(memoryStatus)memoryStatus.textContent=ownerConversation.memory_status}
    }catch(e){status.textContent=`Save was not confirmed: ${e.message}`}
    finally{b.disabled=false}
    return;
  }
  if(b.id==='return-owner-conversation'){
    if(busy||pending||!connected)return;
    b.disabled=true;const result=await window.academyLiveVoice?.stopAndDrain?.('left_lesson');await window.academyLiveVoice?.whenIdle?.();
    if(result?.drained===false||window.academyLiveVoice?.hasUnconfirmedSaves?.()){notice('The previous voice session has unconfirmed saves. Retry them before leaving.',true);b.disabled=false;return}
    entryMode='conversation';ownerConversation=newOwnerConversation();render();await openDeviceOwner(ownerConversation);window.academyLiveVoice?.sync?.();return;
  }
  if(b.id==='end-owner-conversation'){
    if(ownerConversation)await window.academyVoiceHost?.closeOwnerConversation?.({conversation_id:ownerConversation.session_id});
    return;
  }
  if(b.id==='retry-owner-memory')return await retryOwnerMemoryFinalization();
  if(b.id==='board-ask-question')return window.academyLiveVoice?.askQuestion?.();
  if(b.dataset.saveLearnerEvidence)return await saveLearnerEvidence(b.dataset.saveLearnerEvidence);
  if(b.id==='refresh-learner-recall')return await loadLearnerRecall(true);
  if(b.id==='fresh-fictional-session'){
    if(busy||pending||!connected)return;
    b.disabled=true;await window.academyLiveVoice?.stopAndDrain?.('new_session');await window.academyLiveVoice?.whenIdle?.();
    await mutate('session',{purpose:'LEARNING'},true);return;
  }
  if(b.id==='dismiss-simulation'){dismissedSimulationEventId=b.dataset.event;render();return}
  if(b.id==='save-simulation-attempt'){
    const card=b.closest('[data-simulation-id]'),simulation=CLASSROOM_SIMULATIONS[b.dataset.simulation];
    const attempt=simulation&&updateSimulationCard(card,{canSave:true});
    if(!attempt||simulationSaving)return;
    simulationSaving=true;b.disabled=true;
    try{const result=await window.academyLiveVoice.classroomAction('save_simulation_attempt',{simulation_id:simulation.id,coefficients:attempt.coefficients});if(!result?.ok)throw Error('The attempt was not confirmed.');notice('Ungraded simulation attempt saved.')}finally{simulationSaving=false;render()}return;
  }
  if(b.id==='open-simulation'){
    const result=await window.academyLiveVoice?.classroomAction('open_simulation',{simulation_id:'balance_hydrogen_oxygen'});if(!result?.ok)throw Error('The simulation was not confirmed.');dismissedSimulationEventId=null;render();return;
  }
  if(b.id==='dismiss-diagram'){dismissedDiagramEventId=b.dataset.event;render();return}
  if(b.id==='reconnect')return await reconnect();if(b.id==='check-pending')return await checkPending();if(b.id==='retry-pending')return await retryPending();
  if(b.id==='start-live-entry'){
    if(!bootstrap?.voice_experiment?.enabled||!window.academyLiveVoice||busy||pending||!connected)return;
    const targetLearner=learner;
    if(!state)await mutate('session',{purpose:'LEARNING'},true);
    if(learner===targetLearner&&state?.session.purpose==='LEARNING'&&!pending)await window.academyLiveVoice.start();
    return;
  }
  if(b.id==='open-lesson'||b.id==='return-learning')return await mutate('session',{purpose:'LEARNING'},true);
  if(b.dataset.tab){if(!state)return;captureDrafts();tab=b.dataset.tab;lastResult=null;lastAction='';render();const tools=b.closest?.('.secondary-tools');if(tools){tools.open=false;tools.querySelector('summary')?.focus()}window.history.replaceState(null,'','#'+tab);window.scrollTo({top:0,behavior:'instant'});return}
  if(b.id==='read-cue')return await readVoice();if(b.id==='stop-voice')return await stopVoice();
  if(b.id==='ask-question'){await stopVoice();return await mutate('question',{message:$('#student-question').value})}
  if(b.id==='resume-lesson')return await mutate('resume');
  if(b.id==='next-cue'||b.id==='previous-cue'||b.dataset.cue!==undefined){const i=b.dataset.cue!==undefined?Number(b.dataset.cue):state.progress.cue_index+(b.id==='next-cue'?1:-1);return await mutate('cue',{cue_index:i,playhead_ms:0})}
  if(b.id==='save-explanation'){const e=state.events.find(e=>e.id===b.dataset.event);return await mutate('note',{text:e.payload.text,source_event_id:e.id,cue_index:e.cue_index,kind:'personal'})}
  if(b.id==='save-annotation')return await mutate('note',{text:$('#personal-note').value,source_event_id:null,cue_index:state.progress.cue_index,kind:'annotation'});
  if(b.dataset.editNote)return await mutate('edit_note',{note_id:b.dataset.editNote,revision:Number(b.dataset.revision),text:$('#note-edit-'+b.dataset.editNote).value,reason:$('#note-reason-'+b.dataset.editNote).value});
  if(b.dataset.deleteNote)return await mutate('delete_note',{note_id:b.dataset.deleteNote,revision:Number(b.dataset.revision)});
  if(b.id==='submit-practice')return await mutate('practice',{question_id:b.dataset.question,answer:coefficients('practice')});
  if(b.id==='submit-activity')return await mutate('activity',{question_id:b.dataset.question,answer:coefficients('activity'),observation:$('#activity-observation').value});
  if(b.id==='submit-quiz'){const answers=Object.fromEntries(['Q1','Q2','Q3','Q4'].map(id=>[id,coefficients(id)]));answers.Q5={choice:$('#quiz-choice').value,reason:$('#quiz-reason').value};return await mutate('quiz',{answers})}
  if(b.id==='start-retention'){await stopVoice();lastResult=null;drafts={};return await mutate('session',{purpose:'RETENTION'},true)}
  if(b.id==='submit-retention')return await mutate('retention',{answer:coefficients('retention')});
  if(b.id==='memory-add'){if(!$('#memory-approved').checked)throw Error('Review the fictional evidence and approve first.');return await mutate('memory_add',{evidence_ids:$('#memory-evidence').value.split(',').map(s=>s.trim()).filter(Boolean),topic:$('#memory-topic').value,summary:$('#memory-summary').value,operator_approval:'APPROVED_MOCK'})}
  if(b.dataset.memoryCorrect||b.dataset.memoryDelete){const id=b.dataset.memoryCorrect||b.dataset.memoryDelete;if(!$('#memory-approved-'+id).checked)throw Error('Approve the fictional correction/deletion first.');const fields={memory_id:id,revision:Number(b.dataset.revision),operator_approval:'APPROVED_MOCK'};if(b.dataset.memoryCorrect)Object.assign(fields,{topic:$('#memory-topic-'+id).value,summary:$('#memory-summary-'+id).value,reason:$('#memory-reason-'+id).value});return await mutate(b.dataset.memoryCorrect?'memory_correct':'memory_delete',fields)}
  if(b.id==='download-worksheet'){const q=state.adaptive.question,text=`Mr. Vox Academy • CHEM-01 DRAFT\nBalance: ${q.reactants.join(' + ')} -> ${q.products.join(' + ')}\n\nCoefficients: ____________________\n\nElement / Reactant atoms / Product atoms\n______________________________________\n\nExplain why subscripts stay unchanged:\n______________________________________\n\nOptional interpretation is not part of the science score.`;const a=document.createElement('a');a.href=URL.createObjectURL(new Blob([text],{type:'text/plain'}));a.download='CHEM-01-worksheet.txt';a.click();setTimeout(()=>URL.revokeObjectURL(a.href),1000)}
}catch(e){notice(e.message,true)}});
document.addEventListener('submit',async event=>{
  if(event.target?.id==='device-owner-form'){
    event.preventDefault();const form=event.target,current=ownerConversation,message=form.elements.namedItem('message').value.trim();
    if(!current||!message)return;
    const output=form.querySelector('[role=status]'),button=form.querySelector('button');button.disabled=true;output.textContent='Mr. Vox is thinking on this device...';
    try{
      await deviceReady();
      if(!window.academyLiveVoice?.ask)throw Error('Device text is unavailable while the voice backup is selected.');
      const reply=await window.academyLiveVoice.ask(message);
      if(ownerConversation===current){output.textContent=reply;form.reset()}
    }catch(error){if(ownerConversation===current)output.textContent=error.message}
    finally{button.disabled=false}
    return;
  }
  if(event.target?.id==='catalog-search-form'){event.preventDefault();const query=event.target.elements.namedItem('query').value.trim();
    return await runCatalog('catalog.search',{query,subject:'',topic:'',resource_type:'',limit:25})}
  if(event.target?.id!=='owner-memory-search-form')return;event.preventDefault();await searchOwnerMemoryArchive(event)
});
document.addEventListener('input',event=>{const target=event.target;
  if(target.dataset?.simulationCoefficient!==undefined){const card=target.closest('[data-simulation-id]'),key=simulationDraftKey(learner,sid,card?.dataset.simulationId);if(key){simulationDrafts.set(key,[...card.querySelectorAll('[data-simulation-coefficient]')].map(e=>e.value));updateSimulationCard(card,{canSave:!!window.academyLiveVoice?.runId?.()})}return}if(target.id&&target.closest('#owner-persona-panel')&&ownerConversation){if(target.id==='owner-persona-reason')ownerConversation.persona.change_reason=target.value;else{const key=target.id.replace('owner-persona-','');if(VOX_PERSONA_FIELDS.some(([field])=>field===key))ownerConversation.persona.draft[key]=target.value}return}if(target.id&&target.closest('#classroom'))drafts[target.id]=target.type==='checkbox'?target.checked:target.value});
document.addEventListener('change',event=>{if(event.target.id==='follow-notes'){follow=event.target.checked;if(!follow)notesScroll=$('#notes-scroll')?.scrollTop??notesScroll;syncNotes({force:follow})}});
async function switchClassLearner(next){
  if(!['student_alpha','student_beta'].includes(next)||busy)return false;
  if(!await unitReader.flushLearning()){ $('#learner').value=learner;notice('Save or resolve the current document before switching learners.',true);return false }
  if(next===learner)return true;
  await stopVoice();generation++;learner=next;$('#learner').value=next;sid=oldSession();state=null;drafts={};lastResult=null;
  pending=recallPending();tab='lesson';render();await reconnect();
  if(!state&&connected&&!pending)await openAuthorizedClassroom();
  if(sid&&state)void preloadDeviceClass(learner,sid);
  return !!state&&state.session.purpose==='LEARNING';
}
$('#learner').addEventListener('change',()=>void switchClassLearner($('#learner').value));
if(window.speechSynthesis)window.speechSynthesis.addEventListener('voiceschanged',updateVoices);
window.academyVoiceHost={
  deviceLearner:()=>ownerConversation?'':unitReader.deviceLearner(),
  deviceReady,onDeviceTurn:deviceTurn,
  flushDeviceMemory:()=>ownerConversation?continuity.checkpoint(ownerDevice,ownerConversation.session_id):
    state&&sid?continuity.checkpoint(learner,sid):Promise.resolve({skipped:true}),
  deviceVoice:()=>chooseLocalNarrationVoice((window.speechSynthesis?.getVoices()||[]).filter(v=>v.localService&&/^en(-|$)/i.test(v.lang))),
  deviceContext:()=>{
    const ctx=ownerConversation?continuity.get(ownerDevice,ownerConversation.session_id):continuity.get(learner,sid);
    const profile=ctx?.automatic_profile||ownerConversation?.automatic_profile;
    const memory=[...(profile?.entries||[]).slice(-8).map(e=>e.text),...(profile?.sessions||[]).slice(-3).map(s=>s.summary),...(ctx?.facts||[]).map(f=>f.text||f.summary||''),...(!ownerConversation?(state?.notes||[]).slice(-4).map(n=>n.text):[])].filter(Boolean);
    return {persona:ctx?.persona||ownerConversation?.persona?.record?.persona||loginContext?.persona||VOX_PERSONA_BASELINE,
      persona_revision:ctx?.persona_revision||ownerConversation?.persona?.revision||loginContext?.persona_revision||0,
      profile_revision:profile?.revision||0,evidence_sources:{profile,facts:ctx?.facts||[],notes:!ownerConversation?state?.notes||[]:[]},
      memory,curriculum:!ownerConversation&&deviceCatalog?.id===sid?deviceCatalog.topics:[],board:ownerConversation?undefined:unitReader.readBoard().view};
  },
  deviceReceipt:()=>{
    const key=ownerConversation?ownerDevice+'|'+ownerConversation.session_id:learner+'|'+sid;
    const m=backgroundStatus.get(key)||{state:'pending',ms:0},p=backgroundStatus.get('persona')||{state:'baseline',ms:0};
    return 'Medulla '+m.state+' '+m.ms+' ms / identity '+p.state+' '+p.ms+' ms';
  },
  deviceCommand:message=>unitReader.deviceCommand(message),
  deviceTopics:async()=>{
    const id=sid,user=learner;
    if(deviceCatalog?.id===id&&deviceCatalog.user===user)return deviceCatalog.topics;
    const r=await api('/api/unit/lesson',{method:'POST',body:{action:'catalog',query:'',learner:user,session_id:id}});
    if(id!==sid||user!==learner||entryMode!=='class')throw Error('Class changed.');
    return r.catalog.lessons.flatMap(l=>l.sections.map(s=>[s.objective_id,s.topic]));
  },
  pathReady:()=>unitReader.pendingPath,
  classroomBoard:()=>unitReader.board(),
  refreshControls:controls,
  presentation:()=>{if(entryMode==='home')return{view:'home',opened:false,voice_phase:remoteVoicePhase};if(ownerConversation)return{view:'conversation',opened:true,cue_index:0,cue_label:'Private owner conversation',voice_phase:remoteVoicePhase};const board=tab==='lesson'?unitReader.context():null;return{view:state?.session.purpose==='RETENTION'?'retention':state?tab:'lesson',opened:!!state,cue_index:board?.segment_index??state?.progress?.cue_index??0,cue_label:board?.segment?.label||state?.lesson?.instruction_flow?.[state?.progress?.cue_index||0]?.label||'',voice_phase:remoteVoicePhase}},
  onVoiceState:phase=>{remoteVoicePhase=phase;if(typeof window.dispatchEvent==='function')window.dispatchEvent(new Event('academy-teacher-state'))},
snapshot:()=>entryMode==='home'?null:ownerConversation?{learner:'mr_vox_owner',session_id:ownerConversation.session_id,purpose:'OWNER_CONVERSATION',cue_index:0,context_revision:ownerConversation.memory_revision,private_classroom:ownerConversation.private_classroom,view:'conversation',connected,busy:busy||ownerConversation.finalizing,pending:ownerConversation.memory_save_failed||ownerConversation.finalizing}:state?{learner,session_id:sid,purpose:state.session.purpose,cue_index:state.progress?.cue_index,teacher_scope:unitReader.preparationScope()||undefined,context_revision:JSON.stringify([(state.notes||[]).map(n=>[n.id,n.revision]),(learnerRecall.evidence||[]).map(e=>e.id||e.source_id)]),view:tab,connected,busy,pending:!!pending}:null,
  providerCatalog:()=>api('/api/voice/providers'),
  voiceReadiness:()=>api('/api/voice/status'),
  enabled:()=>bootstrap?.voice_experiment?.enabled===true,
  medullaEnabled:()=>bootstrap?.integrations?.medulla==='configured_unverified'||bootstrap?.integrations?.medulla==='connected',
  reason:()=>bootstrap?.voice_experiment?.reason,
  prefetchContext:async body=>{if(busy||pending)throw Error('Resolve the pending Academy action first');return await api('/api/voice/prefetch',{method:'POST',body,timeoutMs:5000})},
  prefetchOwnerConversation:async body=>api('/api/voice/conversation_prefetch',{method:'POST',body,timeoutMs:5000}),
  prepareContext:async (body,ownerMode)=>api('/api/voice/'+(ownerMode?'conversation_prepare':'prepare'),{method:'POST',body,timeoutMs:14000}),
  voiceEvents:()=>ownerConversation?.transcripts||state?.events?.filter(e=>['voice.assistant_transcript','voice.question_transcript'].includes(e.kind))||[],
  flushOwnerMemory:async()=>ownerConversation?finalizeOwnerConversation({conversation_id:ownerConversation.session_id,rotate:true,drain:true}):{saved:false,status:'not_owner'},
  onConversationTranscript:event=>{if(!ownerConversation||ownerConversation.session_id!==event.conversation_id)return;ownerConversation.transcripts.push({id:event.event_key,kind:event.phase==='assistant_transcript'?'voice.assistant_transcript':'voice.question_transcript',turn_id:event.turn_id||null,turn_order:event.turn_order||null,payload:{text:event.text},session_id:event.conversation_id,learner:'mr_vox_owner'});if(completedOwnerTurnPairs().filter(turn=>turn.turn_number>ownerConversation.memory_saved_turn).length>=3)void requestOwnerMemoryEvaluation();window.dispatchEvent(new Event('academy-state'))},
  onOwnerMemoryReceipt:receipt=>{
    if(!ownerConversation)return;
    const outcome=['included','absent','timeout','error'].includes(receipt?.outcome)?receipt.outcome:'error';
    const count=Number.isSafeInteger(receipt?.facts_count)?Math.min(50,Math.max(0,receipt.facts_count)):0;
    const profile=receipt?.automatic_profile&&typeof receipt.automatic_profile==='object'?receipt.automatic_profile:null;
    ownerConversation.memory_revision=Number.isSafeInteger(profile?.revision)?profile.revision:0;
    ownerConversation.automatic_profile=profile;
    ownerConversation.continuity_status=ownerContinuityMessage(profile,outcome,count);
    ownerConversation.memory_status=outcome==='included'?('Medulla context included: '+count+' explicit owner fact(s), '+(profile?.entries?.length||0)+' automatic profile observation(s), profile revision '+ownerConversation.memory_revision+'.'):outcome==='absent'?'Medulla found no saved owner context. Starting fresh.':'Medulla context was not confirmed ('+outcome+'). Vox will not claim saved memory.';
    const continuity=document.getElementById('owner-continuity-check');if(continuity)continuity.textContent=ownerConversation.continuity_status;
    const status=document.getElementById('owner-memory-status');if(status)status.textContent=ownerConversation.memory_status;
    const summaryStatus=document.getElementById('owner-summary-status');if(summaryStatus&&!ownerConversation.memory_pending)summaryStatus.textContent=profile?.sessions?.length?('Loaded '+profile.sessions.length+' saved session recap(s); latest automatic profile revision '+ownerConversation.memory_revision+'.'):'No prior session recap is saved yet; a recap will appear after completed turns.';
    const profileContent=document.getElementById('owner-auto-profile-content');if(profileContent)profileContent.innerHTML=ownerProfileMarkup(profile);
  },
  closeOwnerConversation:async({conversation_id}={})=>finalizeOwnerConversation({conversation_id,rotate:false,drain:false}),
  visionEnabled:()=>bootstrap?.ai_text?.vision_enabled===true,
  textEnabled:()=>bootstrap?.ai_text?.enabled===true,
  textEvents:()=>state?.events?.filter(e=>['ai_text.requested','ai_text.completed','ai_text.failed'].includes(e.kind))||[],
  textPost:async(action,body)=>{if(busy||pending)throw Error('Resolve the pending Academy action first');const data=await api('/api/ai-text/'+action,{method:'POST',body,timeoutMs:22000});if(data.state&&body.learner===learner&&body.session_id===sid){state=data.state;render()}return data},
  textResult:async body=>{const data=await api('/api/ai-text/result?'+new URLSearchParams({learner:body.learner,session_id:body.session_id,operation_id:body.operation_id}));if(data.state&&body.learner===learner&&body.session_id===sid){state=data.state;render()}return data},
  classroomTool:async call=>{
    if(busy||pending)throw Error('The Academy is resolving an earlier save; the classroom action was not confirmed.');
    if(call.learner!==learner||call.session_id!==sid||!call.run_id||!call.call_id||!call.operation_id)throw Error('The classroom action is not bound to the active lesson.');
      if(call.name==='learning_document_action')return await unitReader.learningAction(call.arguments);
      if(call.name==='get_whiteboard_context'){
        const result=unitReader.readBoard(),image=unitReader.captureImage();
        result.image_attached=!!image&&window.academyLiveVoice?.sendBoardImage?.(image,result.view)===true;return result;
      }
      if(call.name==='read_whiteboard_document')return await unitReader.readDocument(call.arguments?.target,call.arguments?.display===true);
      if(call.name==='teaching_workspace')return await unitReader.workspaceAction(call.arguments);
      if(call.name==='whiteboard_view')return unitReader.setBoardView(call.arguments);
      if(call.name==='whiteboard_markup')return unitReader.markBoard(call.arguments);
      if(call.name==='highlight_whiteboard')return unitReader.highlightBoard(call.arguments);
      if(call.name==='show_library_source')return await unitReader.showLibrary(call.arguments?.query||'');
      if(call.name==='record_media_feedback')return unitReader.mediaFeedback(call.arguments?.feedback);
      if(call.name==='return_from_media')return unitReader.returnFromMedia();
      if(call.name==='show_curriculum_media')return unitReader.showMedia(call.arguments);
      if(call.name==='curriculum_source')return unitReader.readLibrary(call.arguments);
      if(call.name==='show_curriculum_notes'&&call.arguments?.objective_id&&!unitReader.context())return unitReader.showLibrary(call.arguments.objective_id);
      if(call.name==='curriculum_catalog'&&call.arguments?.query?.trim()){
        const library=await unitReader.searchLibrary(call.arguments.query),registered=await unitReader.catalog(call.arguments.query).catch(()=>null);
        return {...library,registered};
      }
      if(!unitReader.context()){
        if(call.name==='get_unit_context'||call.name==='curriculum_catalog')return {ok:true,context:unitReader.board()};
        if(call.name==='show_curriculum_notes')return unitReader.showLibrary(call.arguments?.query||call.arguments?.objective_id||'');
        if(['navigate_to','advance_lesson'].includes(call.name)){
          if(!unitReader.hasPath())return {ok:false,error:'No confirmed saved lesson. Ask what to study.'};
          const restored=await unitReader.ensureOpen();
          if(!restored)return {ok:false,error:'Saved lesson unavailable.'};
          if(call.name==='advance_lesson'&&call.arguments?.direction==='resume')return {ok:true,lesson:unitReader.board()};
        }
        else if(!['get_teaching_guidance','get_lesson_app_context','get_student_context'].includes(call.name))return {ok:false,error:'No resource selected. Follow the learner’s topic or search the Curriculum Library.'};
      }
      if(call.name==='notebook_action')return await unitReader.notebookAction(call.arguments,{origin:'vox_assisted',requestId:call.operation_id});
      if(call.name==='show_curriculum_notes')return await unitReader.showNotes(call.arguments?.objective_id);
      if(call.name==='find_teaching_excerpt'){const excerpts=await unitReader.findExcerpts(call.arguments?.query);return{ok:true,excerpts}}
      if(call.name==='save_teaching_excerpt')return await unitReader.saveExcerpt(call.arguments?.source_event_id,call.arguments?.text,call.operation_id);
      if(call.name==='curriculum_catalog'){const r=await unitReader.catalog(call.arguments?.query||'');return r?{ok:true,...unitReader.voiceCatalog(r)}:{ok:false,error:'Curriculum unavailable.'}}
      if(call.name==='curriculum_preview'){const r=await unitReader.preview(call.arguments?.target);return r?{ok:true,...r}:{ok:false,error:'Target unavailable.'}}
      if(call.name==='navigate_to'){const r=await unitReader.navigateTo(call.arguments?.mode,call.arguments?.target);return r?{ok:true,board:unitReader.board()}:{ok:false,error:'Navigation was not confirmed.'}}
      if(call.name==='generate_practice'){const v=await unitReader.generatePractice({...call.arguments,request_id:call.operation_id});return v?{ok:true,activity:v.activity,anchor:v.anchor,navigation:v.navigation}:{ok:false,error:'Practice could not be opened.'}}
      if(call.name==='practice_help'){const r=await unitReader.problemHelp(call.arguments?.kind,call.arguments?.problem_index);return r?{ok:true,help:r}:{ok:false,error:'Help unavailable.'}}
      if(call.name==='check_coefficients'){const r=await unitReader.checkCoefficients(call.arguments?.problem_index,call.arguments?.values,{operationId:call.operation_id,respond:false});return r?{ok:true,...r}:{ok:false,error:'Coefficients could not be checked.'}}

      if(call.name==='check_practice'){
        const r=await unitReader.checkAnswer(call.arguments?.problem_id,call.arguments?.value,call.arguments?.unit,{operationId:call.operation_id,respond:false});
        return r?{ok:true,...r}:{ok:false,error:'Practice answer could not be confirmed.'};
      }
      if(call.name==='show_diagram'&&unitReader.context()){
        const b=unitReader.showDiagram(call.arguments?.diagram_id);return b?{ok:true,board:b}:{ok:false,error:'Diagram unavailable.'};
      }
      if(call.name==='remember_learning_event'&&unitReader.context())return await unitReader.notebookAction({action:'save',text:call.arguments?.summary},{origin:'vox_assisted',requestId:call.operation_id});
      if(call.name==='get_student_context'&&unitReader.context())return await unitReader.notebookAction({action:'review',query:'current'},{origin:'vox_assisted',requestId:call.operation_id});
      if(call.name==='get_unit_context'){const r=await unitReader.getContext(call.arguments?.kind);return r?{ok:true,context:r}:{ok:false,error:'Lesson context unavailable.'}}
      if(call.name==='request_practice'){const v=await unitReader.requestPractice({...call.arguments,request_id:call.operation_id});return v?{ok:true,activity:v.activity,anchor:v.anchor}:{ok:false,error:'Practice could not be opened for the current objective.'}}
      if(call.name==='advance_lesson'&&unitReader.context()){
        const context=await unitReader.navigateRelative(call.arguments?.direction);
        return context?{ok:true,lesson:context}:{ok:false,error:'The current board step cannot be advanced yet.'};
      }
      if(call.name==='get_lesson_app_context'){
        if(!call.arguments||Object.keys(call.arguments).length)throw Error('Invalid activity context request.');
        const card=document.querySelector('[data-simulation-id]'),simulation=CLASSROOM_SIMULATIONS[card?.dataset.simulationId];
          if(!simulation)return{ok:true,app:unitReader.board()?{teacher_board:unitReader.board()}:null};
        const opened=state?.events?.some(e=>e.session_id===sid&&e.kind==='classroom.simulation_opened'&&e.payload.simulation_id===simulation.id&&e.payload.run_id===call.run_id);
        if(!opened)return{ok:true,app:null};
        const attempt=simulationAttemptFromValues(simulation,[...card.querySelectorAll('[data-simulation-coefficient]')].map(input=>input.value));
        call={...call,name:'read_simulation_context',arguments:{simulation_id:simulation.id,coefficients:attempt?.coefficients??null}};
      }
    const body={learner:call.learner,session_id:call.session_id,operation_id:call.operation_id,run_id:call.run_id,call_id:call.call_id,name:call.name,arguments:call.arguments};
    const data=await api('/api/voice/tool',{method:'POST',body,timeoutMs:22000});
      if(data.state&&call.learner===learner&&call.session_id===sid){state=data.state;if(call.name!=='read_simulation_context'){if(call.name==='show_diagram')dismissedDiagramEventId=null;if(call.name==='open_simulation')dismissedSimulationEventId=null;render()}}
    return data.tool_result;
  },
  ownerMemoryTool:async call=>{
    if(!ownerConversation||call.conversation_id!==ownerConversation.session_id||!call.operation_id||!call.call_id)throw Error('Owner memory action is not bound to the active conversation.');
    const args=call.arguments||{};let data;
    if(call.name==='save_owner_session_summary'&&Object.keys(args).sort().join('|')==='summary'&&typeof args.summary==='string'&&ownerConversation.summary_pending){
      const nextGeneration=ownerConversation.summary_generation+1;
      data=await api('/api/voice/conversation_summary_save',{method:'POST',body:{conversation_id:call.conversation_id,operation_id:call.operation_id,summary:args.summary,expected_revision:ownerConversation.summary_revision,generation:nextGeneration},timeoutMs:7000});
      const result=data.result||{};if(result.saved===true){ownerConversation.summary_revision=Number.isSafeInteger(result.summary_revision)?result.summary_revision:ownerConversation.summary_revision+1;ownerConversation.summary_generation=nextGeneration;ownerConversation.summary_saved_turn=completedOwnerTurns();ownerConversation.summary_status='Medulla confirmed the latest conversation summary is saved.';if(ownerConversation.summary_timer){clearTimeout(ownerConversation.summary_timer);ownerConversation.summary_timer=null}}
      else ownerConversation.summary_status=`Summary not confirmed (${result.error_code||result.status||'unavailable'}).`;
      const status=document.getElementById('owner-summary-status');if(status)status.textContent=ownerConversation.summary_status;
      return{ok:result.saved===true,saved:result.saved===true,status:result.status||'unavailable',summary_revision:result.summary_revision??null,error_code:result.error_code||null};
    }
    if(call.name==='remember_owner_fact'&&Object.keys(args).sort().join('|')==='category|fact'&&typeof args.fact==='string'&&['fact','preference'].includes(args.category)){
      data=await api('/api/voice/conversation_memory_save',{method:'POST',body:{conversation_id:call.conversation_id,operation_id:call.operation_id,summary:args.fact,category:args.category},timeoutMs:7000});
      const result=data.result||{};if(result.saved===true&&ownerConversation){ownerConversation.memory_status='Medulla confirmed a saved owner fact. Start a new conversation to verify recall.';const status=document.getElementById('owner-memory-status');if(status)status.textContent=ownerConversation.memory_status}return{ok:result.saved===true,saved:result.saved===true,status:result.status||'unavailable',provenance:result.provenance||null,fact:result.fact||null,error_code:result.error_code||null};
    }
    if(call.name==='correct_owner_fact'&&Object.keys(args).sort().join('|')==='category|expected_revision|fact|fact_id'&&typeof args.fact==='string'&&typeof args.fact_id==='string'&&Number.isSafeInteger(args.expected_revision)&&['fact','preference'].includes(args.category)){
      data=await api('/api/voice/conversation_memory_correct',{method:'POST',body:{conversation_id:call.conversation_id,operation_id:call.operation_id,fact_id:args.fact_id,expected_revision:args.expected_revision,fact:args.fact,category:args.category},timeoutMs:7000});
      const result=data.result||{};if(result.corrected===true&&ownerConversation){ownerConversation.memory_status='Medulla confirmed a correction to a saved owner fact.';const status=document.getElementById('owner-memory-status');if(status)status.textContent=ownerConversation.memory_status}return{ok:result.corrected===true,corrected:result.corrected===true,status:result.status||'unavailable',provenance:result.provenance||null,fact:result.fact||null,error_code:result.error_code||null};
    }
    if(call.name==='search_memory'&&['query','category|query','query|topic','category|query|topic'].includes(Object.keys(args).sort().join('|'))&&typeof args.query==='string'&&args.query.trim()&&args.query.length<=160&&(!Object.hasOwn(args,'topic')||typeof args.topic==='string'&&args.topic.length<=64)&&(!Object.hasOwn(args,'category')||['fact','preference','goal','success','struggle','correction','next_step','session'].includes(args.category))){
      const started=performance.now();let result={},outcome='error';
      try{
        data=await api('/api/voice/conversation_memory_search',{method:'POST',body:{conversation_id:call.conversation_id,operation_id:call.operation_id,query:args.query.trim(),topic:args.topic||'',category:args.category||''},timeoutMs:18000});
        result=data.result||{};
        for(let attempt=0;!result.searched&&['pending','claimed'].includes(result.status)&&result.request_id&&attempt<12;attempt++){
          await new Promise(resolve=>setTimeout(resolve,500));result=(await api('/api/voice/conversation_memory_result',{method:'POST',body:{conversation_id:call.conversation_id,request_id:result.request_id},timeoutMs:7000})).result||result;
        }
        outcome=result.searched===true?(result.found===true?'found':'empty'):'unconfirmed';
        return{ok:result.searched===true,searched:result.searched===true,found:result.found===true,total_matches:Number.isSafeInteger(result.total_matches)?result.total_matches:0,results:Array.isArray(result.results)?result.results:[],error_code:result.error_code||null};
      }finally{
        if(call.run_id)try{await api('/api/voice/conversation_event',{method:'POST',body:{conversation_id:call.conversation_id,operation_id:uid(),run_id:call.run_id,event_key:'memory-search-'+call.operation_id,phase:'memory_search_receipt',text:JSON.stringify({outcome,elapsed_ms:Math.min(120000,Math.round(performance.now()-started)),match_count:Number.isSafeInteger(result.total_matches)?result.total_matches:0})},timeoutMs:4000})}catch{}
      }
    }
    return{ok:false,error:'Unsupported owner memory request. Do not claim it was saved.'};
  },
  post:async(action,body)=>{if(action.startsWith('conversation_'))return await api('/api/voice/'+action,{method:'POST',body});if(action!=='event'&&(busy||pending))throw Error('Resolve the pending Academy action first');const data=await api('/api/voice/'+action,{method:'POST',body});if(!busy&&!pending)applyVoiceReceipt({data,body,learner,sessionId:sid,update:next=>{state=next;controls()}});return data}
};
window.addEventListener('academy-owner-connected',async()=>{loginPromise=preloadDeviceOwner();generation++;learner=$('#learner').value;sid='';state=null;pending=null;lastResult=null;drafts={};ownerConversation=null;entryMode='home';render();if(await reconnect())await openAuthorizedClassroom()});
window.addEventListener('academy-owner-disconnected',()=>{backgroundEpoch++;continuity.clear();backgroundStatus.clear();backgroundLoads.clear();loginContext=null;loginPromise=null;window.academyLiveVoice?.stop();window.speechSynthesis?.cancel();location.reload()});
render();updateVoices();void ownerSession.restore();

await import('./teacher-stage.mjs?build=teaching-candidate-r8');
function installDeviceAI({mountDevice}){
  window.academyLiveVoice=mountDevice(window.academyVoiceHost,async()=>{
    cloudSelected=true;
    try{await import('./voice-ui.mjs?build=teaching-candidate-r8')}catch(error){cloudSelected=false;throw error}
  });
  controls();
}
if(cloudSelected)await import('./voice-ui.mjs?build=teaching-candidate-r9');
else await import('./device-ai.mjs?build=teaching-candidate-r8').then(installDeviceAI);

if(globalThis.__voxTeachingR9){
  await import('./biology-prepared.mjs?build=teaching-candidate-r9').then(m=>m.mountPreparedBiology({host:window.academyVoiceHost,voice:()=>window.academyLiveVoice,board:()=>unitReader}));
}
if(new URLSearchParams(location.search).get('development')==='1'){
  const notice=document.createElement('p');notice.className='subtle';notice.setAttribute('role','status');
  notice.textContent=new URLSearchParams(location.search).get('localVox')==='1'
    ?'Development mode - paid providers are disabled. Vox document explanations use the device model.'
    :'Development mode - paid providers are disabled. Vox document explanations use a labeled simulation.';
  document.body.prepend(notice);
}
