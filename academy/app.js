import {createUnitReader} from './unit-reader.mjs?build=teachers-first-v84';
import {ownerSession} from './owner-session.mjs?build=teachers-first-v84';
import {createPhase3UI} from './phase3-ui.mjs?build=teachers-first-v84';
import {readLearnerRecall} from './learner-recall.mjs?build=teachers-first-v84';
import {applyVoiceReceipt,chooseLocalNarrationVoice,syncNotesScroll} from './live-view.mjs?build=teachers-first-v84';
import {CLASSROOM_DIAGRAMS,CLASSROOM_SIMULATIONS,calculateSimulationCounts,simulationDraftKey,simulationAttemptFromValues,updateSimulationCard} from './classroom-tools.mjs?build=teachers-first-v84';
import {completedOwnerMemoryTurns,ownerMemoryEvaluationInput,ownerMemoryFinalBatches,ownerMemoryTopicRegistry} from './owner-memory-client.mjs?build=teachers-first-v84';
import {VOX_PERSONA_BASELINE,VOX_PERSONA_FIELDS} from './vox-persona.mjs?build=teachers-first-v84';
'use strict';
const $=s=>document.querySelector(s),esc=x=>String(x??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const uid=()=>crypto.randomUUID();
let bootstrap=null,state=null,ownerConversation=null,entryMode='home',learner='student_alpha',sid='',tab=location.hash.slice(1)||'lesson',busy=false,connected=false,lastResult=null,lastAction='',drafts={},follow=true,notesScroll=0,lastNotesCueKey=null,pending=null,generation=0,dismissedDiagramEventId=null,dismissedSimulationEventId=null,simulationSaving=false;const simulationDrafts=new Map();
const boundNotesBoxes=new WeakSet();
let learnerRecall={scope:'',status:'idle',evidence:[]};const confirmedLearnerSaves=new Set();
const phase3UI=createPhase3UI({request:api,escape:esc,getScope:()=>({active:!!state&&state.session.purpose==='LEARNING',learner,session_id:sid,ownerSession:ownerConversation?.session_id||''})});
const unitReader=createUnitReader({request:api,escape:esc,getScope:()=>({active:entryMode==='class'&&!!state&&state.session.purpose==='LEARNING',learner,session_id:sid})});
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
  if(startLive)startLive.disabled=busy||!connected||!!pending||!bootstrap?.voice_experiment?.enabled||!window.academyLiveVoice;
  const simulationSave=document.querySelector('[data-simulation-save]');if(simulationSave)simulationSave.disabled=busy||!!pending||simulationSaving||!window.academyLiveVoice?.runId?.();
  $('#opening').hidden=true;
  for(const id of ['enter-live-conversation','enter-live-class']){const e=document.getElementById(id);if(e)e.disabled=busy||!connected||!!pending;}
  document.querySelectorAll('[data-tab]').forEach(e=>e.classList.toggle('active',e.dataset.tab===tab));
  if(window.academyVoiceHost&&typeof window.dispatchEvent==='function'&&typeof queueMicrotask==='function')queueMicrotask(()=>window.dispatchEvent(new Event('academy-state')));
}
function setConnected(value){if(connected===value)return;connected=value;controls()}
async function api(path,{method='GET',body,timeoutMs=12000}={}){
  const controller=new AbortController(),timer=setTimeout(()=>controller.abort(),timeoutMs);
  try{
    if(!ownerSession.connected)throw Object.assign(Error('Connect your owner account to use the private Academy.'),{status:401});
    const response=await ownerSession.request(path,{method,headers:body?{'Content-Type':'application/json'}:{},body:body?JSON.stringify(body):undefined,signal:controller.signal});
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
function notes(){return`<section class="card"><div class="card-header"><h2>Your personal notes <span class="small-label">${state.notes.length}</span></h2><span class="small-label">SEPARATE FROM CURRICULUM</span></div><div class="card-body">${state.notes.length?state.notes.map(n=>`<article class="record"><span class="source-tag">${esc(n.kind)} • ${esc(n.provenance.replaceAll('_',' '))} • REV ${n.revision}</span><p class="note-text">${esc(n.text)}</p><small>Segment ${n.cue_index+1} • ${esc(new Date(n.updated_at).toLocaleString())}</small>${n.source_event_id?`<small class="record-id">Derived from ${esc(n.source_event_id)}</small>`:''}${n.historical_source_id?'<small>Historical source does not validate a manual correction.</small>':''}<details><summary>Edit or remove this personal note</summary><label class="form-label" for="note-edit-${n.id}">Personal text</label><textarea class="standard" id="note-edit-${n.id}" maxlength="2000">${esc(n.text)}</textarea><label class="form-label" for="note-reason-${n.id}">Reason for manual correction</label><input class="standard" id="note-reason-${n.id}" maxlength="500"><div class="form-actions"><button class="secondary" data-edit-note="${n.id}" data-revision="${n.revision}" data-mutate>Save correction</button><button class="text-button danger" data-delete-note="${n.id}" data-revision="${n.revision}" data-mutate>Delete from retrieval</button></div></details></article>`).join(''):'<p class="empty">No personal notes yet. Save an explanation or add your own annotation. Nothing here can rewrite the course notes or assign a grade.</p>'}<label class="form-label" for="personal-note">Annotate the current segment</label><textarea class="standard" id="personal-note" maxlength="2000" placeholder="Record a fictional question, observation or tem.matched_terms?.length?` • matched ${esc(item.matched_terms.join(', '))}`:''}</small></article>`).join(''):'<p class="subtle">No matching saved memory was found. Vox has no matching archive record to rely on.</p>';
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
async function requestOwnerLongMemoryEvaluation(current,batches,retry){
  const chain=current.final_memory_chain||=( {batches,index:0,prior_summary:'',awaiting_readback:false} );
  while(chain.index<chain.batches.length){
    if(chain.awaiting_readback){
      let confirmed=false;try{confirmed=await refreshOwnerMemoryProfile(current)}catch{}
      const session=current.automatic_profile?.sessions?.find(item=>item.session_id===current.session_id&&item.generation===current.memory_generation);
      if(!confirmed||!session?.summary)return{saved:false,status:'summary_readback_unconfirmed'};
      chain.prior_summary=session.summary;chain.awaiting_readback=false;chain.index++;
      continue;
    }
    const segment={...chain.batches[chain.index],index:chain.index,total:chain.batches.length,prior_summary:chain.prior_summary};
    const result=await requestOwnerMemoryEvaluation({final:true,retry,segment});
    if(result.saved!==true)return result;
    if(chain.index===chain.batches.length-1)return result;
    const session=current.automatic_profile?.sessions?.find(item=>item.session_id===current.session_id&&item.generation===current.memory_generation);
    if(!current.last_memory_result?.profile_readback||!session?.summary){chain.awaiting_readback=true;return{saved:false,status:'summary_readback_unconfirmed'}}
    chain.prior_summary=session.summary;chain.index++;
  }
  return current.last_memory_result||{saved:false,status:'summary_readback_unconfirmed'};
}
async function requestOwnerMemoryEvaluation({final=false,retry=false,segment=null}={}){
  const current=ownerConversation;if(!current)return Promise.resolve({saved:false,status:'not_owner'});
  if(current.memory_pending){const pending=current.memory_promise||Promise.resolve({saved:false,status:'pending'});return final?Promise.resolve(pending).then(()=>ownerConversation===current?requestOwnerMemoryEvaluation({final:true}):{saved:false,status:'conversation_closed'}):pending}
  const input=ownerMemoryEvaluationInput(current.transcripts);
  if(final&&!segment){const batches=ownerMemoryFinalBatches(input);if(batches.length>1)return requestOwnerLongMemoryEvaluation(current,batches,retry)}
  const allTurns=input.turns,batch=segment?segment.turns:final?allTurns:allTurns.filter(turn=>turn.turn_number>current.memory_saved_turn).slice(0,3),unpaired=segment?segment.unpaired_utterances:final?input.unpaired_utterances:[];
  const lastSegment=!segment||segment.index===segment.total-1;
  const transcriptCount=batch.length+unpaired.length;
  if(final&&current.final_memory_saved&&current.final_memory_utterance_count===transcriptCount)return Promise.resolve(current.last_memory_result||{saved:true,status:'saved',final_session:true});
  if(!transcriptCount){if(final)ownerMemoryStatus('No usable transcript was received for a whole-session recap.');return Promise.resolve({saved:false,skipped:true,status:'not_due'})}
  if(!final&&batch.length<3)return Promise.resolve({saved:false,skipped:true,status:'not_due'});
  const range=`${final?'final':'checkpoint'}-${segment?`part${segment.index}-`:''}${batch.length}-${unpaired.length}-${batch[0]?.turn_number??0}-${batch.at(-1)?.turn_number??0}`;
  if(current.memory_failed_range===range&&!retry)return Promise.resolve(current.last_memory_result||{saved:false,status:'previous_attempt_failed'});
  current.memory_requests||={};
  if(current.memory_failed_range===range&&retry){
    const prior=current.memory_requests[range];
    if(prior?.request_id){try{
      const reconciled=(await api('/api/voice/conversation_memory_result',{method:'POST',body:{conversation_id:current.session_id,request_id:prior.request_id},timeoutMs:7000})).result||{};
      if(reconciled.saved===true){
        current.memory_saved_turn=Math.max(current.memory_saved_turn,batch.at(-1)?.turn_number||0);current.memory_generation=prior.generation;current.memory_revision=Number.isSafeInteger(reconciled.memory_revision)?reconciled.memory_revision:current.memory_revision+1;
        current.final_memory_saved=final&&lastSegment;current.final_memory_utterance_count=transcriptCount;let readback=false;try{readback=await refreshOwnerMemoryProfile(current)}catch{}
        current.last_memory_result={...reconciled,final_session:final,memory_revision:current.memory_revision,profile_readback:readback};current.memory_failed_range=null;current.memory_save_failed=false;
        ownerMemoryStatus(`Medulla confirmed the prior save at revision ${current.memory_revision}; a fresh profile readback ${readback?'also succeeded':'is still unconfirmed'}.`);return reconciled;
      }
      if(reconciled.status==='failed')current.memory_requests[range]={request_id:uid().replaceAll('-',''),generation:current.memory_generation+1};
    }catch{}}
    current.memory_failed_range=null;current.memory_save_failed=false;
  }
  if(!current.memory_requests[range])current.memory_requests[range]={request_id:uid().replaceAll('-',''),generation:current.memory_generation+1};
  const {request_id:requestId,generation}=current.memory_requests[range];current.memory_pending=true;
  if(final)current.memory_save_failed=false;
  ownerMemoryStatus(final?`Reviewing ${batch.length} completed turn pair(s) and ${unpaired.length} usable unpaired utterance(s) for a whole-session recap…`:'Evaluating a short completed-turn checkpoint separately from live voice…');
  const task=(async()=>{
    const data=await api('/api/voice/conversation_memory_evaluate',{method:'POST',body:{conversation_id:current.session_id,operation_id:requestId,expected_revision:current.memory_revision,generation,final_session:final,turns:batch,unpaired_utterances:unpaired,topic_registry:ownerMemoryTopicRegistry(current.automatic_profile),...(segment?.prior_summary?{prior_summary:segment.prior_summary}:{})},timeoutMs:45000});
    let result=data.result||{};if(result.request_id)current.memory_request_id=result.request_id;
    for(let attempt=0;!result.saved&&['pending','claimed','processing'].includes(result.status)&&attempt<7;attempt++){
      await new Promise(resolve=>setTimeout(resolve,Math.min(500*2**attempt,5000)));
      const receipt=await api('/api/voice/conversation_memory_result',{method:'POST',body:{conversation_id:current.session_id,request_id:result.request_id},timeoutMs:5000});result=receipt.result||result;
    }
    if(result.saved===true){
      current.memory_saved_turn=Math.max(current.memory_saved_turn,batch.at(-1)?.turn_number||0);current.memory_generation=generation;current.memory_revision=Number.isSafeInteger(result.memory_revision)?result.memory_revision:current.memory_revision+1;
      if(final){current.final_memory_saved=lastSegment;current.final_memory_utterance_count=transcriptCount;current.memory_failed_range=null;current.memory_save_failed=false}
      let readback=false;try{readback=await refreshOwnerMemoryProfile(current)}catch{}
      ownerMemoryStatus(readback?(final?`Whole-session Medulla save and fresh readback confirmed at revision ${current.memory_revision} from ${transcriptCount} transcript item(s).`:`Medulla checkpoint and fresh profile readback confirmed at revision ${current.memory_revision}.`):`Medulla acknowledged revision ${current.memory_revision}, but a fresh profile readback was not confirmed. No local placeholder records were created.`);
      current.last_memory_result={...result,final_session:final,memory_revision:current.memory_revision,profile_readback:readback};
    }else{
      current.memory_failed_range=range;if(final)current.memory_save_failed=true;
      ownerMemoryStatus(`Automatic memory was not confirmed (${result.error_code||result.status||'unavailable'}). The ordered transcript remains only in this browser session; retry the save before starting a fresh voice session.`);
      current.last_memory_result={...result,saved:false};
    }
    return result;
  })().catch(error=>{current.memory_failed_range=range;if(final)current.memory_save_failed=true;const code=Number.isSafeInteger(error?.status)?`HTTP ${error.status}`:(error?.code||'request_failed');ownerMemoryStatus(`Automatic memory was not confirmed (${code}). The ordered transcript remains only in this browser session; retry the save before starting a fresh voice session.`);current.last_memory_result={saved:false,status:'unconfirmed',error_code:code};return current.last_memory_result}).finally(()=>{
    if(ownerConversation===current){current.memory_pending=false;current.memory_promise=null}
  });
  current.memory_promise=task;return task;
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
    $('#classroom').innerHTML=`<section class="card owner-conversation-card"><div class="card-body"><p class="eyebrow">PRIVATE OWNER CONVERSATION</p><h1>Talk with Mr. Vox</h1><p class="subtle">This conversation is separate from lessons, learner records, notes, and grades. Live voice is started only when you choose Start voice conversation.</p><div class="owner-conversation-stage" data-conversation-teacher-slot></div><p class="subtle">Medulla context is requested only for the owner namespace. On Stop, completed turns and usable unpaired speech are evaluated together; concise categorized observations and a session recap are persisted. Spoken text and raw transcripts remain in this browser session.</p><p class="owner-continuity" id="owner-continuity-check" role="status" aria-live="polite">Medulla memory check will run before Vox speaks.</p><p class="subtle" id="owner-memory-status" role="status" aria-live="polite">Medulla memory check is waiting for the first voice connection.</p><p class="subtle" id="owner-summary-status" role="status" aria-live="polite">Automatic profile status is waiting for completed turns.</p><button type="button" class="secondary" id="retry-owner-memory" hidden>Retry memory save</button><details class="owner-memory"><summary>Automatic profile from Medulla</summary><div id="owner-auto-profile-content"><p class="subtle">The latest profile and session summaries appear after Medulla context is loaded.</p></div></details>${ownerPersonaMarkup()}<details class="owner-memory"><summary>Save a fact for future conversations</summary><p class="subtle">Only the fact you write below or explicitly ask Mr. Vox to remember is sent to owner-scoped Medulla. Voice transcripts are not saved.</p><label class="form-label" for="owner-context-summary">Fact or preference (maximum 240 characters)</label><textarea class="standard" id="owner-context-summary" maxlength="240" placeholder="A preference or fact you want Mr. Vox to remember."></textarea><div class="form-actions"><button type="button" class="secondary" id="save-owner-context">Save fact to Medulla</button><span id="owner-context-status" role="status" aria-live="polite"></span></div></details><button type="button" class="secondary" id="end-owner-conversation">End conversation &amp; return to Academy</button></div></section>`;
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
    void checkOwnerMemoryOnEntry(ownerConversation);void loadOwnerPersona();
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
    entryMode='conversation';ownerConversation=newOwnerConversation();render();void checkOwnerMemoryOnEntry(ownerConversation);void loadOwnerPersona();window.academyLiveVoice?.sync?.();return;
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
  if(event.target?.id==='catalog-search-form'){event.preventDefault();const query=event.target.elements.namedItem('query').value.trim();
    return await runCatalog('catalog.search',{query,subject:'',topic:'',resource_type:'',limit:25})}
  if(event.target?.id!=='owner-memory-search-form')return;event.preventDefault();await searchOwnerMemoryArchive(event)
});
document.addEventListener('input',event=>{const target=event.target;
  if(target.dataset?.simulationCoefficient!==undefined){const card=target.closest('[data-simulation-id]'),key=simulationDraftKey(learner,sid,card?.dataset.simulationId);if(key){simulationDrafts.set(key,[...card.querySelectorAll('[data-simulation-coefficient]')].map(e=>e.value));updateSimulationCard(card,{canSave:!!window.academyLiveVoice?.runId?.()})}return}if(target.id&&target.closest('#owner-persona-panel')&&ownerConversation){if(target.id==='owner-persona-reason')ownerConversation.persona.change_reason=target.value;else{const key=target.id.replace('owner-persona-','');if(VOX_PERSONA_FIELDS.some(([field])=>field===key))ownerConversation.persona.draft[key]=target.value}return}if(target.id&&target.closest('#classroom'))drafts[target.id]=target.type==='checkbox'?target.checked:target.value});
document.addEventListener('change',event=>{if(event.target.id==='follow-notes'){follow=event.target.checked;if(!follow)notesScroll=$('#notes-scroll')?.scrollTop??notesScroll;syncNotes({force:follow})}});
$('#learner').addEventListener('change',async()=>{await stopVoice();generation++;learner=$('#learner').value;sid=oldSession();state=null;drafts={};lastResult=null;pending=recallPending();tab='lesson';render();await reconnect()});
if(window.speechSynthesis)window.speechSynthesis.addEventListener('voiceschanged',updateVoices);
window.academyVoiceHost={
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
window.addEventListener('academy-owner-connected',async()=>{generation++;learner=$('#learner').value;sid='';state=null;pending=null;lastResult=null;drafts={};ownerConversation=null;entryMode='home';render();if(await reconnect())await openAuthorizedClassroom()});
window.addEventListener('academy-owner-disconnected',()=>{window.academyLiveVoice?.stop();window.speechSynthesis?.cancel();location.reload()});
render();updateVoices();void ownerSession.restore();

await import('./teacher-stage.mjs?build=teachers-first-v84');
await import('./voice-ui.mjs?build=teachers-first-v84');
