import {captureBoardView,captureBoardImage,validMark,markSvg,parseWhiteboardCommand,findPdfTextMark} from './whiteboard-view.mjs?build=teaching-candidate-r8';
import {readBoardPdf,mountBoardPdf} from './whiteboard-pdf.mjs?build=teaching-candidate-r8';
import {createWhiteboardPersistence} from './whiteboard-persistence.mjs?build=teaching-candidate-r8';
import {createLearningDocument} from './learning-document.mjs?build=teaching-candidate-r8';
import {createBoardRequests,describeBoard,boardElementMatches,renderSourceBlocks,pdfPageFraction,pdfPageScrollTop} from './whiteboard-state.mjs?build=teaching-candidate-r8';
import {CLASSROOM_DIAGRAMS} from './classroom-tools.mjs?build=teaching-candidate-r8';
import {UNIT_VISUALS} from './unit-visuals.mjs?build=teaching-candidate-r8';
import {teacherMediaFigure,activateTeacherMedia,pauseTeacherMedia,prepareTeacherMedia} from './teacher-media-ui.mjs?build=teaching-candidate-r8';
// Exact document titles open at the first indexed part, even when a later page matches the title.
export function exactLibraryTitle(title,query){
  const normalize=value=>String(value||'').toLowerCase().replace(/[^a-z0-9]+/g,' ').trim();
  return !!normalize(title)&&normalize(title)===normalize(query);
}
// Extract only explicitly numbered problems. Ambiguous drafts stay in full view.
export function extractDraftProblem(content,number){
  const text=String(content||''),rows=[...text.matchAll(/(?:^|\n)\s*(?:\*\*)?(?:(\d+)[.)]|(?:question|problem)\s+(\d+)[:.)-])(?:\*\*)?\s+/gi)];
  const matches=rows.map((m,i)=>({number:Number(m[1]||m[2]),start:m.index,end:rows[i+1]?.index??text.length}));
  if(matches.length<2||new Set(matches.map(x=>x.number)).size!==matches.length)return null;
  return matches.find(x=>x.number===number)?text.slice(matches.find(x=>x.number===number).start,matches.find(x=>x.number===number).end).trim():null;
}
// A single board and action dispatcher for spoken and typed classroom requests.
export function createUnitReader({request,getScope,escape:esc,useDevice,selectLearner}){
  const params=new URLSearchParams(globalThis.location?.search||'');
  const editablePilot=params.get('editablePilot')!=='0';
  const acceptanceClass=params.get('class')==='biology-acceptance';
  const selectedPilot=new URLSearchParams(globalThis.location?.search||'').get('pilotDelivery');
  const pilotRoute=['local','cloud'].includes(selectedPilot)?selectedPilot:null;
  const fresh=scope=>({scope,view:null,overlay:null,status:'',opened:false,openingPromise:null,busy:false,operations:new Map(),pendingText:null,help:{},lastPractice:null,mediaGeneration:0,mediaHistory:[],mediaReceipt:null,mediaExplanation:'',mediaStart:0,viewRevision:0,viewSettings:{zoom:1},marks:[],markOwner:'',pageAssets:new Map()});
  let state=fresh('');
  const learning=createLearningDocument({escape:esc,useDevice,getBoardView:()=>snapshot(),simulateVox:acceptanceClass&&params.get('development')==='1'&&params.get('localVox')!=='1',
    ownerCall:(action,payload)=>pilotCall(action,acceptanceClass?{...payload,class_id:'biology-acceptance'}:payload),
    contextChanged:()=>{notifyBoard();void refreshLearningContext()},
    changed:()=>{state.overlay={format:'learning_document'};publish();void refreshLearningContext()}});
  let contextRequest=0;
  async function refreshLearningContext(){
    const current=state,doc=learning.context(),scope=getScope(),serial=++contextRequest;
    current.learningContext=null;
    if(!doc||!scope.active||scope.learner!=='student_'+doc.learner||!scope.session_id)return;
    try{
      const r=await request('/api/medulla/learning-document-context',{method:'POST',body:{
        learner:scope.learner,session_id:scope.session_id,kind:doc.kind,version:doc.base_version,
        class_id:acceptanceClass?'biology-acceptance':null}});
      const latest=learning.context(),s=getScope();
      if(serial!==contextRequest||current!==state||!latest||s.learner!==scope.learner||s.session_id!==scope.session_id||
        latest.kind!==doc.kind||latest.base_version!==doc.base_version||latest.revision!==doc.revision)return;
      if(r.result?.ok&&r.result.revision===doc.revision){
        current.learningContext=r.result;
        window.academyLiveVoice?.updateLessonContext?.(board());
      }
    }catch{}
  }
  let openIntent=0,resumeTask=null,explicitOpening=false;
  const resumeKey=s=>acceptanceClass&&(params.get('deviceCandidate')==='1'||globalThis.__voxTeachingR9)&&/^[a-f0-9]{64}$/.test(s.scope_key||'')?
    'vox-biology-resume:'+s.scope_key:'';
  function rememberLearning(scope){
    const key=resumeKey(scope),doc=learning.context();
    if(!key||!doc||scope.learner!=='student_'+doc.learner||state.overlay?.format!=='learning_document')return;
    try{localStorage.setItem(key,JSON.stringify({kind:doc.kind,version:doc.base_version}))}catch{}
  }
  function resumeLearning(scopeKey){
    sync();const scope=getScope(),key=resumeKey(scope),current=state;
    if(!key||scope.scope_key!==scopeKey||!scope.active||!['student_alpha','student_beta'].includes(scope.learner))return Promise.resolve(false);
    if(learning.active()){rememberLearning(scope);return Promise.resolve(false)}
    if(current.resumeAttempted||current.overlay||resumeTask||explicitOpening)return resumeTask||Promise.resolve(false);
    current.resumeAttempted=true;
    let saved;try{saved=JSON.parse(localStorage.getItem(key)||'null')}catch{return Promise.resolve(false)}
    if(!saved||!['notes','lab'].includes(saved.kind)||!Number.isInteger(saved.version)||saved.version<1||saved.version>100)return Promise.resolve(false);
    const intent=openIntent,view=current.view,learner=scope.learner.slice(8);
    const stillCurrent=()=>{const s=getScope();return current===state&&intent===openIntent&&s.active&&
      s.learner===scope.learner&&s.session_id===scope.session_id&&s.scope_key===scopeKey&&!current.overlay&&current.view===view};
    const task=learning.open(saved.kind,learner,saved.version,{stillCurrent}).then(ok=>{if(ok)rememberLearning(getScope());return ok});
    resumeTask=task;void task.finally(()=>{
      if(resumeTask===task)resumeTask=null;
      const s=getScope();if(s.active&&s.scope_key&&s.scope_key!==scopeKey)void resumeLearning(s.scope_key);
    });return task;
  }
  async function openLearning(kind,learner,version=null){
    if(!['alpha','beta'].includes(learner))return false;
    const intent=++openIntent;explicitOpening=true;
    try{
      if(resumeTask)await resumeTask;
      if(intent!==openIntent)return false;
      if(getScope().learner!=='student_'+learner){
        if(!await learning.flush()||!selectLearner||!await selectLearner('student_'+learner))return false;
        sync();
      }
      if(!getScope().active||getScope().learner!=='student_'+learner)return false;
      const scope=getScope(),current=state;
      const ok=await learning.open(kind,learner,version,{stillCurrent:()=>current===state&&intent===openIntent&&
        getScope().active&&getScope().learner===scope.learner&&getScope().session_id===scope.session_id});
      if(ok)rememberLearning(getScope());return ok;
    }finally{if(intent===openIntent)explicitOpening=false}
  }
  const boardRequests=createBoardRequests();
  const beginBoard=(kind,query='')=>boardRequests.begin(kind,query);
  const isCurrent=(ticket,current)=>current===state&&boardRequests.current(ticket);
  const displayed=()=>describeBoard(state.view,state.overlay);
  const persistence=createWhiteboardPersistence({request,getScope,apply:restoreBoard,status:message=>{
    state.boardSaveStatus=message;refreshStatus();
  }});
  function saveBoard(){
    if(state.restoringBoard||!matchesBoard())return;
    state.restoredPosition=null;
    const v=snapshot(),vp=boardRoot()?.querySelector('[data-board-viewport]'),page=boardRoot()?.querySelector('[data-board-pdf][data-active]');
    if(state.overlay?.format==='library_excerpt'&&(!vp||!page||page.dataset.boardMediaState!=='rendered'))return;
    const position=page&&vp?{x:v.position.x,y:pdfPageFraction(page.getBoundingClientRect(),vp.getBoundingClientRect())}:v.position;
    persistence.change(displayed().id,{zoom:state.viewSettings.zoom||1,position,
      marks:state.marks,selected_block:state.selectedBoardBlock??null});
  }
  function restoreViewport(){
    const vp=boardRoot()?.querySelector?.('[data-board-viewport]'),p=state.restoredPosition;if(!vp||!p)return;
    const page=boardRoot()?.querySelector('[data-board-pdf][data-active]');
    if(state.overlay?.format==='library_excerpt'&&(!page||page.dataset.boardMediaState!=='rendered'))return;
    state.restoringBoard=true;
    vp.scrollLeft=p.x*Math.max(0,vp.scrollWidth-vp.clientWidth);
    vp.scrollTop=page?pdfPageScrollTop(vp.scrollTop,page.getBoundingClientRect(),vp.getBoundingClientRect(),p.y):p.y*Math.max(0,vp.scrollHeight-vp.clientHeight);
    state.restoredPosition=null;if(page)state.pdfOpening=false;
    const current=state;setTimeout(()=>{current.restoringBoard=false},350);
  }
  function restoreBoard(saved){
    if(!matchesBoard())return;
    state.marks=saved.marks||[];state.markOwner=displayed().id;state.viewSettings.zoom=saved.zoom||1;
    state.selectedBoardBlock=saved.selected_block??null;state.restoredPosition=state.overlay?.format==='library_excerpt'&&!state.pdfOpening?null:saved.position;
    const root=boardRoot(),pdf=root?.querySelector('[data-board-pdf]'),host=activeMarkHost(root);
    if(pdf){setPdfZoom(root,state.viewSettings.zoom);const active=root?.querySelector('[data-board-pdf][data-active]');if(active)pdfMounts.get(active)?.setMarks?.(state.marks)}
    else root?.querySelectorAll('[data-board-mark-host]').forEach(el=>{el.style.width=(state.viewSettings.zoom*100)+'%'});
    if(host){host.querySelector('.board-mark-layer')?.remove();host.insertAdjacentHTML('beforeend',markSvg(state.marks))}
    if(state.selectedBoardBlock!==null)for(const b of root.querySelectorAll('[data-board-block]'))b.classList.toggle('board-highlight',Number(b.dataset.boardBlock)===state.selectedBoardBlock);
    requestAnimationFrame(restoreViewport);scheduleView();
  }
  const matchesBoard=()=>boardElementMatches(document.getElementById('unit-board'),displayed().id);
  function traceBoard(stage,started,details={}){
    const entry={stage,elapsed_ms:Math.round(performance.now()-started),...details};
    (state.boardTrace??=[]).push(entry);state.boardTrace=state.boardTrace.slice(-20);
    try{window.dispatchEvent(new CustomEvent('academy-whiteboard-trace',{detail:entry}))}catch{}
  }
  const boardRoot=()=>document.getElementById('unit-board');
  function aiBoard(){
    const v=snapshot(),learning_document=board()?.learning_document;
    return {id:v.id,revision:v.revision,visible_text:v.visible_text,title:v.title,kind:v.kind,selection:v.selection,selected_block:v.selected_block,
      ...(learning_document?{learning_document}:{})};
  }
  function snapshot(){
    const descriptor=displayed(),marks=state.markOwner===descriptor.id?state.marks:[];
    return captureBoardView({root:boardRoot(),descriptor,pending:boardRequests.pending(),revision:state.viewRevision,
      settings:{...state.viewSettings,selectedBlock:state.selectedBoardBlock},marks,win:window});
  }
  function readBoard(){sync();const b=displayed(),context=board()?.learning_document,view={...snapshot(),...(context?{learning_document:context}:{})},rendered=view.rendered;
    return {ok:rendered,rendered,board:rendered?{...b,text:view.visible_text||b.text}:null,view,
      selected_block:state.selectedBoardBlock??null,pending:boardRequests.pending(),trace:state.boardTrace||[]}}
  let viewTimer=null,lastView='';
  function notifyBoard(){
    const view=snapshot(),signature=JSON.stringify({...view,revision:0});
    if(signature===lastView)return;
    lastView=signature;state.viewRevision++;const b=board();if(b)window.academyLiveVoice?.updateLessonContext?.(b);
  }
  function scheduleView(){if(viewTimer!==null)return;viewTimer=setTimeout(()=>{viewTimer=null;notifyBoard()},180)}
  if(typeof document.addEventListener==='function'){
    document.addEventListener('scroll',scheduleView,true);document.addEventListener('selectionchange',scheduleView);
    document.addEventListener('scroll',event=>{if(event.target?.matches?.('[data-board-viewport]'))saveBoard()},true);
    window.addEventListener?.('resize',scheduleView);window.addEventListener?.('scroll',scheduleView,{passive:true});
  }
  function setBoardView({action='',zoom=1,section=''}={}){
    sync();const root=boardRoot(),viewport=root?.querySelector?.('[data-board-viewport]');
    if(!viewport||!matchesBoard())return {ok:false,status:'board_unavailable'};
    if(action==='zoom'||action==='fit'){
      state.viewSettings.zoom=action==='fit'?1:Math.min(3,Math.max(.75,Number(zoom)||1));
      const pdf=root.querySelector('[data-board-pdf]');if(pdf)setPdfZoom(root,state.viewSettings.zoom);
      else root.querySelectorAll('[data-board-mark-host]').forEach(el=>{el.style.width=(state.viewSettings.zoom*100)+'%'});
    }else if(action==='section'){
      const needle=String(section).trim().toLowerCase();
      const pdfMatch=findPdfTextMark(root,needle);
      if(pdfMatch.status==='found'){pdfMatch.element.scrollIntoView?.({block:'nearest'});scheduleView();saveBoard();return {ok:true,view:snapshot()}}
      if(pdfMatch.status==='ambiguous_text')return {ok:false,status:'ambiguous_text'};
      const found=[...root.querySelectorAll('[data-board-block]')].find(el=>el.textContent.trim().toLowerCase().includes(needle));
      if(!needle||!found)return {ok:false,status:'section_unavailable'};
      found.scrollIntoView?.({block:'nearest'});state.selectedBoardBlock=Number(found.dataset.boardBlock);
    }else if(['up','down'].includes(action))viewport.scrollBy?.({top:(action==='up'?-1:1)*viewport.clientHeight*.75,behavior:'auto'});
    else return {ok:false,status:'invalid_view_action'};
    scheduleView();saveBoard();return {ok:true,view:snapshot()};
  }
  function markBoard({action='',x=0,y=0,x2=x,y2=y,points=[]}={}){
    sync();if(!matchesBoard())return {ok:false,status:'board_unconfirmed'};
    const id=displayed().id;if(state.markOwner!==id){state.marks=[];state.markOwner=id}
    if(action==='undo')state.marks.pop();
    else if(action==='clear')state.marks=[];
    else if(action==='select')return highlightBoard({text:String(points[0]?.text||'')});
    else{const mark={kind:action,x,y,x2,y2,...(action==='draw'?{points}:{})};
      if(!validMark(mark)||!activeMarkHost(boardRoot()))return {ok:false,status:'mark_target_unavailable'};
      if(state.marks.length>=24)return {ok:false,status:'mark_limit'};state.marks.push(mark)}
    const host=activeMarkHost(boardRoot());
    if(host){host.querySelector('.board-mark-layer')?.remove();host.insertAdjacentHTML?.('beforeend',markSvg(state.marks))}
    scheduleView();saveBoard();return {ok:true,view:snapshot()};
  }
  function highlightBoard({text='',index=-1}={}){
    sync();const root=document.getElementById('unit-board');if(!matchesBoard())return {ok:false,status:'board_unconfirmed'};
    const needle=String(text).trim().toLowerCase(),pdfMatch=needle?findPdfTextMark(root,needle):{status:'text_layer_unavailable'};
    if(pdfMatch.status==='found'){
      if(state.marks.length+pdfMatch.marks.length>24||!pdfMatch.marks.every(validMark))return {ok:false,status:'mark_limit'};
      state.marks.push(...pdfMatch.marks);state.markOwner=displayed().id;
      pdfMatch.host.querySelector('.board-mark-layer')?.remove();pdfMatch.host.insertAdjacentHTML('beforeend',markSvg(state.marks));
      pdfMatch.element.scrollIntoView?.({block:'nearest'});scheduleView();saveBoard();
      return {ok:true,text:String(text).slice(0,160),rectangles:pdfMatch.marks.length};
    }
    if(pdfMatch.status==='ambiguous_text')return {ok:false,status:'ambiguous_text'};
    const blocks=[...root.querySelectorAll('[data-board-block]')].filter(b=>!b.closest?.('[data-source-fallback]')||!root.querySelector('[data-board-pdf][data-board-media-state="rendered"]'));
    const block=needle?blocks.find(b=>b.textContent.toLowerCase().includes(needle)):blocks.find(b=>Number(b.dataset.boardBlock)===index);
    if(!block)return {ok:false,status:'block_unavailable'};
    for(const b of blocks)b.classList.toggle('board-highlight',b===block);
    state.selectedBoardBlock=Number(block.dataset.boardBlock);block.scrollIntoView?.({block:'nearest'});
    saveBoard();
    return {ok:true,index:state.selectedBoardBlock,text:block.textContent.slice(0,1100)};
  }
  function refreshStatus(){
    const root=document.getElementById('unit-board');if(!root)return;
    const answer=root.querySelector('[data-board-answer]'),status=root.querySelector('[data-board-status]');
    if(answer){answer.textContent=state.lastAnswer||'';answer.hidden=!state.lastAnswer}
    if(status)status.textContent=state.status||state.boardSaveStatus||'';
  }
  const key=()=>{const s=getScope();return s.active?s.learner+'|'+s.session_id:''};
  function sync(){const k=key();if(k!==state.scope){state.pdfController?.destroy();boardRequests.invalidate();learning.reset();state=fresh(k);
    if(k&&acceptanceClass&&(params.get('deviceCandidate')==='1'||globalThis.__voxTeachingR9)){const current=state;queueMicrotask(()=>void restoreQuietDraft(current))}}}
  async function restoreQuietDraft(current){
    const s=getScope(),anchor='draft-scope:'+s.learner,generation=current.workspaceGeneration||0;
    if(current!==state||!s.active||!s.session_id)return;
    try{
      const found=await workspaceRequest('workspace.search',{query:'@anchor:'+anchor});
      if(!found.ok||current!==state)return;
      const candidates=(found.items||[]).filter(x=>x.anchor===anchor&&x.status==='draft');
      const loaded=await Promise.all(candidates.map(x=>workspaceRequest('workspace.get',{id:x.id,revision:0})));
      if(current!==state||current.material||(current.workspaceGeneration||0)!==generation)return;
      const draft=loaded.filter(x=>x.ok&&x.material?.anchor===anchor&&x.material.status==='draft').map(x=>x.material)
        .sort((a,b)=>String(b.updated_at).localeCompare(String(a.updated_at)))[0];
      if(draft){current.material=draft;current.status='Private draft restored. Say “show draft” when ready.';refreshStatus()}
    }catch{}
  }
  function board(){sync();const whiteboard=snapshot();const o=state.overlay;
    const doc=learning.context(),scope=getScope(),cached=state.learningContext;
    const learning_document=o?.format==='learning_document'&&doc&&scope.active&&scope.learner==='student_'+doc.learner?
      {...(cached&&cached.kind===doc.kind&&cached.learner===doc.learner&&cached.base_version===doc.base_version&&cached.revision===doc.revision?cached:doc),
        section_context:learning.sectionContext(whiteboard)}:null;
    const overlay=!o?null:o.format==='teacher_media'?{format:o.format,key:o.item.key,title:o.item.title,source:o.item.source_url,evidence:o.item.evidence,state:o.displayState}:
      o.format==='library_excerpt'?{format:o.format,resource_id:o.resource_id,revision:o.revision,title:o.title,locator:o.locator,part:o.part}:
      o.format==='catalog'?{format:'catalog'}:{format:o.format};
    if(!state.scope)return null;
    if(!state.view)return {title:'Live Class',segment_index:0,segment:{label:'Open whiteboard',
      note:'No lesson selected. The learner chooses the topic. Saved course positions are background only. Distinguish observed results from inference. Ask what would test an idea. Use the learner’s own example and adapt to their reasoning.'},
      navigation:state.path||null,activity:overlay||null,whiteboard,...(learning_document?{learning_document}:{})};
    return state.view?{...state.view.teacher_board,...(overlay?{activity:overlay}:{}),whiteboard,...(learning_document?{learning_document}:{})}:null}
  function publish(){
    const el=boardRoot(),vp=el?.querySelector?.('[data-board-viewport]'),position=vp?{top:vp.scrollTop,left:vp.scrollLeft}:null;
    state.pdfController?.destroy();state.pdfController=null;
    const id=displayed().id,changed=state.markOwner!==id;
    if(changed){state.marks=[];state.markOwner=id;state.viewSettings={zoom:1};state.selectedBoardBlock=null;state.restoredPosition=null;state.boardSaveStatus=''}
    if(el)el.outerHTML=panel();
    const next=boardRoot()?.querySelector?.('[data-board-viewport]');
    if(next&&position&&!changed){next.scrollTop=position.top;next.scrollLeft=position.left}
    if(state.overlay?.format==='learning_document')persistence.open('empty');
    else if(matchesBoard())persistence.open(id);
    notifyBoard();queueMicrotask(()=>{activateMedia();activateBoardPdf();if(changed)void restoreTeachingInserts(id)});
    window.dispatchEvent?.(new Event('academy-board-step'));
  }
  const button=(label,action,extra='')=>'<button type="button" class="secondary" data-unit-action="'+action+'" '+extra+'>'+label+'</button>';
  const targetAttr=t=>'data-target="'+esc(JSON.stringify(t))+'"';
  function visualFigure(id){
    const v=UNIT_VISUALS[id];return v?'<figure class="board-visual"><figcaption><strong>'+esc(v.title)+'</strong></figcaption><div class="board-mark-host" data-board-mark-host>'+v.svg+'</div>'+'<p class="subtle">'+esc(v.description)+'</p></figure>':'';
  }
  function mediaFigure(media){
    if(media.source==='library')return visualFigure(media.visual_id);
    const items=media.items||[],index=state.mediaIndex||0,item=items[index];
    if(!item)return '<p role="status">'+(media.status==='unavailable'?'Wikimedia Commons is unavailable right now.':'No matching openly licensed media was found.')+'</p>';
    const content=item.type==='video'?'<video controls preload="none" '+(item.thumbnail?'poster="'+esc(item.thumbnail)+'"':'')+' src="'+esc(item.url)+'"></video>':
      '<img loading="lazy" src="'+esc(item.thumbnail||item.url)+'" alt="'+esc(item.title)+'">';
    return '<figure class="board-visual">'+content+'<figcaption>'+esc(item.title)+' · '+esc(item.artist)+' · <a target="_blank" rel="noopener noreferrer" href="'+esc(item.license_url)+'">'+esc(item.license)+'</a> · <a target="_blank" rel="noopener noreferrer" href="'+esc(item.source_url)+'">Source</a></figcaption></figure>'+
      (items.length>1?'<div class="form-actions">'+items.map((x,i)=>button('Media '+(i+1),'select-media','data-index="'+i+'"')).join('')+'</div>':'');
  }
  function mediaControls(objective){
    return '<details class="curriculum-visuals"><summary>Curriculum visuals</summary><div class="form-actions">'+
      button('Lesson diagram','media-library','')+button('Online images','media-image','')+button('Online videos','media-video','')+'</div>'+
      '<p class="subtle">Online media comes from selected Wikimedia Commons files with available license information.</p></details>';
  }
  function notebookArticle(n){
    return '<article class="unit-problem"><p>'+esc(n.text)+'</p><small>Revision '+n.revision+' · '+esc(n.provenance)+'</small>'+
      button('Edit note','edit-note','data-note="'+esc(n.note_id)+'"')+
      (state.editing===n.note_id?'<form data-unit-edit="'+esc(n.note_id)+'" data-revision="'+n.revision+'"><label class="form-label">Personal note<textarea class="standard" name="text" maxlength="1000" required>'+esc(n.text)+'</textarea></label><button class="secondary" type="submit">Save changes</button></form>':'')+'</article>';
  }
  function notebookOutline(outline,notes){
    return '<h3>Personal notebook</h3><p class="subtle">Curriculum outline with your annotations.</p>'+
      (outline?outline.sections.map(s=>'<section><h4>'+esc(s.title)+'</h4><ol class="unit-outline">'+s.cues.map(c=>{
        const linked=notes.filter(n=>n.anchor.lesson_id===c.anchor.lesson_id&&n.anchor.revision===c.anchor.revision&&n.anchor.section_index===c.anchor.section_index&&n.anchor.cue_index===c.anchor.cue_index);
        return '<li><strong>'+esc(c.label)+'</strong>'+linked.map(notebookArticle).join('')+'</li>';
      }).join('')+'</ol></section>').join(''):notes.map(notebookArticle).join(''))+
      (!notes.length?'<p>No personal annotations were found for this lesson.</p>':'');
  }
  function problemEntry(p,i,v,activity){
    const e=(v.recent_evidence||[]).find(x=>x.problem_id===p.id),help=state.help[p.id];
    const entry=p.kind==='coefficients'?'<form data-unit-vector="'+esc(p.id)+'"><div class="equation-inputs">'+
      [...p.reactants,...p.products].map((name,j)=>(j===p.reactants.length?'<span>→</span>':j?'<span>+</span>':'')+
        '<label><input name="coef" inputmode="numeric" type="number" min="1" max="30" required aria-label="Coefficient for '+esc(name)+'"><span>'+esc(name)+'</span></label>').join('')+
      '</div><button class="secondary" type="submit">Check coefficients</button></form>':
      '<form data-unit-answer="'+esc(p.id)+'"><label class="form-label">Answer<input class="standard" name="value" maxlength="32" required></label><label class="form-label">Unit<select name="unit" required><option value="">Choose unit</option>'+
      ['mol','g','L','particles','%','count','kJ','mol/s'].map(u=>'<option value="'+esc(u)+'">'+esc(u)+'</option>').join('')+'</select></label><button class="secondary" type="submit">Check answer</button></form>';
    return '<article class="unit-problem"><h3>'+(activity.format==='worked'?'Worked example':'Practice')+' '+(i+1)+'</h3><p>'+esc(p.prompt)+'</p>'+
      (p.solution?'<ol>'+p.solution.map(x=>'<li>'+esc(x)+'</li>').join('')+'</ol>':
        (activity.format==='guided'?'<p><strong>Hint</strong> '+esc(p.focus)+'</p>':'')+entry+
        '<div class="form-actions">'+button('Hint','help-hint','data-problem="'+esc(p.id)+'"')+button('Explain','help-explain','data-problem="'+esc(p.id)+'"')+'</div>')+
      (help?(help.hint?'<p><strong>Hint</strong> '+esc(help.hint)+'</p>':'<ol>'+help.steps.map(x=>'<li>'+esc(x)+'</li>').join('')+'</ol>'):'')+
      (e?'<p role="status">'+(e.result.correct?'Correct.':e.result.balanced?'Balanced. Reduce to the smallest whole numbers.':'Check the atom counts or conversion and try again.')+'</p>':'')+'</article>';
  }
  // Read only. Opening a unit writes progress even for a first-time visitor.
  async function recallPath(){
    sync();const current=state,scope=getScope();
    if(!current.scope||current.checked||current.view)return;
    current.checked=true;
    try{
      const r=await request('/api/unit/lesson',{method:'POST',body:{action:'catalog',query:'',learner:scope.learner,session_id:scope.session_id},timeoutMs:18000});
      sync();if(state!==current||current.view||!r.position)return;
      current.path={saved:r.position,progress:r.progress,sequence:r.catalog.lessons.map(l=>({
        id:l.lesson_id,title:l.title,sections:l.sections.map(x=>x.title)}))};
      window.academyLiveVoice?.updateLessonContext?.(board());
    }catch{if(current===state)current.checked=false}
  }
  async function libraryRequest(operation,payload){
    sync();const current=state,scope=getScope();
    if(!current.scope)return {ok:false,status:'scope_unavailable',items:[]};
    const body={operation,session_id:scope.session_id,request_id:crypto.randomUUID(),payload};
    const endpoint=pilotRoute?'/api/medulla/pilot':'/api/medulla/library';
    const wire=pilotRoute?{action:operation,route:pilotRoute,session_id:body.session_id,request_id:body.request_id,payload}:body;
    const started=performance.now();
    try{
      let r;
      for(let attempt=0;attempt<2;attempt++){
        for(let n=0;n<10;n++){
          try{r=await request(endpoint,{method:'POST',body:wire,timeoutMs:18000})}
          catch(error){
            traceBoard('library_request_retry',started,{request_id:body.request_id,operation,attempt:n+1,status:'transport_error'});
            if(n>=2)throw error;
            await new Promise(resolve=>setTimeout(resolve,750*(n+1)));continue;
          }
          sync();if(current!==state)return {ok:false,status:'scope_changed',items:[]};
          traceBoard('library_request_status',started,{request_id:body.request_id,operation,attempt:n+1,status:r.result?.status||r.status||'unknown'});
          if(r.status==='agent_offline'&&n<2){
            await new Promise(resolve=>setTimeout(resolve,1500*(n+1)));continue;
          }
          if(!['pending','claimed'].includes(r.status))break;
        }
        if(r.result?.status!=='scope_unavailable'||attempt===1)break;
        await new Promise(resolve=>setTimeout(resolve,500));body.request_id=crypto.randomUUID();wire.request_id=body.request_id;
      }
      if(['pending','claimed'].includes(r?.status))return {ok:false,status:'lookup_timed_out',items:[]};
      return r?.result||{ok:false,status:r?.status||'library_unavailable',items:[]};
    }catch{return {ok:false,status:'library_unavailable',items:[]}}
  }
  async function pilotCall(action,payload){
    const current=state,scope=getScope();
    if(!current.scope)return {ok:false,status:'scope_unavailable'};
    const r=await request('/api/medulla/pilot',{method:'POST',body:{action,payload,route:pilotRoute||'local',
      request_id:crypto.randomUUID(),session_id:scope.session_id},timeoutMs:18000});
    return current===state?r:{ok:false,status:'superseded'};
  }
  const courseKeys=value=>{
    const parts=String(value||'').split('/').map(x=>x.trim().toLowerCase().replace(/\s+/g,'-'));
    return parts.length===3&&parts.every(x=>/^[a-z0-9][a-z0-9_-]{0,63}$/.test(x))?
      {class_key:parts[0],unit_key:parts[1],topic_key:parts[2]}:null;
  };
  async function courseCommand(t){
    let match=t.match(/^open official (.+)$/i),action='open';
    if(!match){match=t.match(/^keep as official for (.+)$/i);action='select'}
    if(!match){match=t.match(/^revise course copy for ([^:]+):\s*(.+)$/is);action='draft'}
    if(!match){match=t.match(/^restore course revision ([a-f0-9-]{36}) for (.+)$/i);action='restore'}
    if(!match&&/^promote course draft[.!]?$/i.test(t))action='promote';
    if(!match&&action!=='promote')return null;
    const keys=action==='promote'?state.pilotDraft?.keys:courseKeys(action==='restore'?match[2]:match[1]);
    if(!keys)return {ok:false,status:'course_and_unit_required'};
    const opened=await pilotCall('course.open',keys),expected=opened.ok?opened.revision.revision_id:null;
    if(action==='open'){
      if(!opened.ok)return opened;
      const rev=opened.revision;
      if(rev.content!==null){state.overlay={format:'teaching_material',material:{title:rev.title,content:rev.content}};
        state.status='Official revision '+rev.revision_id;publish();return opened}
      return await readLibrary({resource_id:rev.resource_id,revision:rev.source_revision,display:true});
    }
    if(action==='select'||action==='draft'){
      const o=state.overlay;if(o?.format!=='library_excerpt')return {ok:false,status:'select_source_first'};
      const ref={resource_id:o.resource_id,revision:o.revision};
      const r=action==='select'?await pilotCall('course.select',{...keys,...ref,confirm:true,expected_active:expected}):
        await pilotCall('course.draft',{...keys,...ref,content:match[2].slice(0,6000),change_summary:'Owner revised the working copy'});
      if(r.ok&&action==='draft')state.pilotDraft={keys,revision:r.revision};
      state.status=r.ok?(action==='select'?'Official revision selected.':'Separate course draft saved. Say “promote course draft” to select it.'):'Course: '+r.status+'.';
      refreshStatus();return r;
    }
    const revision_id=action==='restore'?match[1]:state.pilotDraft?.revision.revision_id;
    if(!revision_id)return {ok:false,status:'draft_unavailable'};
    const r=await pilotCall('course.'+action,{...keys,revision_id,confirm:true,expected_active:expected});
    state.status=r.ok?'Official revision selected.':'Course: '+r.status+'.';refreshStatus();return r;
  }
  async function searchLibrary(input){
    const query=String(input||'').replace(/[^a-z0-9_ /-]/gi,' ').trim().slice(0,80);
    if(query.length<2)return {ok:false,status:'query_required',items:[]};
    return await libraryRequest('library.search',{query});
  }
  async function readLibrary({resource_id,revision,part=0,display=false,query=''}={},ticket=null){
    sync();const current=state;
    if(display&&!ticket)ticket=beginBoard('library',query);
    const q=String(query).replace(/[^a-z0-9_ /-]/gi,' ').trim().slice(0,80);
    const r=await libraryRequest('library.read',{resource_id,revision,part,...(q.length>=2?{query:q}:{})});
    const {page_image,source_figure,blocks,...receipt}=r;
    if(display&&!isCurrent(ticket,current))return {ok:false,status:'superseded',rendered:false};
    if(r.ok&&r.status==='content_read'&&display){
      if(r.item?.resource_id!==resource_id||r.item?.revision!==revision)return {ok:false,status:'source_mismatch',rendered:false};
      const prior=snapshotMediaBoard(current);current.mediaHistory.push(prior);
      current.overlay={format:'library_excerpt',resource_id,revision,title:r.item.title,locator:r.locator,text:r.text,blocks:r.blocks||[],page_image:r.page_image||null,source_figure:r.source_figure||null,parts:r.parts,part:r.part,documentIndex:{ok:true,status:'document_index',parts:r.parts,complete:r.parts<180,document_index:r.document_index||[]}};
      current.pdfOpening=true;current.status='';current.lastAnswer='';boardRequests.finish(ticket);publish();
      if(!matchesBoard()||!document.querySelector('#unit-board [data-library-excerpt]')){
        current.overlay=prior.overlay;current.mediaHistory.pop();return {...receipt,ok:false,status:'render_unconfirmed',rendered:false};
      }
      const images=document.querySelectorAll('#unit-board [data-library-excerpt] .source-page');
      for(const image of images)if(image.decode){try{await image.decode()}catch{image.remove()}}
      return {...receipt,rendered:isCurrent(ticket,current)&&matchesBoard()};
    }
    return {...receipt,rendered:false};
  }
  async function showLibrary(query){
    sync();const current=state,ticket=beginBoard('library',query),started=performance.now();
    current.status='Looking up curriculum sources…';refreshStatus();
    const found=await searchLibrary(query);
    traceBoard('library_search',started,{status:found.status||'unknown',matches:found.items?.length||0});
    if(!isCurrent(ticket,current))return {ok:false,status:'superseded'};
    if(!found.items?.length){boardRequests.finish(ticket);current.status=found.ok?'No matching curriculum source was found.':'Curriculum connection unavailable ('+(found.status||'unconfirmed')+').';refreshStatus();return {ok:false,status:found.ok?'no_matches':found.status||'library_unavailable'}}
    if(pilotRoute&&found.items.length>1){
      boardRequests.finish(ticket);
      current.status='Multiple sources: '+found.items.map(x=>x.title+' · '+(x.format||'source').toUpperCase()+' · revision '+x.revision).join('; ')+'. Specify the format or a more precise title.';
      refreshStatus();return {ok:false,status:'ambiguous_source',items:found.items};
    }
    let last;
    const ranked=[...found.items].sort((a,b)=>Number(exactLibraryTitle(b.title,query))-Number(exactLibraryTitle(a.title,query)));
    for(const item of ranked.slice(0,4)){
      const exact=exactLibraryTitle(item.title,query);
      const topic=String(query).replace(/\b(lab(?:oratory)?|activity|worksheet|handout|notes)\b/gi,' ').replace(/\s+/g,' ').trim();
      last=await readLibrary({resource_id:item.resource_id,revision:item.revision,part:exact?0:item.part,display:true,query:exact?'':topic},ticket);
      // A title match may contain terms absent from the document body. Use the search-ranked part.
      if(last.status==='part_unavailable'&&isCurrent(ticket,current)){
        last=await readLibrary({resource_id:item.resource_id,revision:item.revision,part:item.part,display:true},ticket);
      }
      traceBoard('library_display',started,{status:last.status||'unknown',rendered:last.rendered===true,resource_id:item.resource_id,revision:item.revision,part:last.part??item.part});
      if(!isCurrent(ticket,current))return {ok:false,status:'superseded'};
      if(last.ok&&last.rendered){
        if(pilotRoute){current.status='Candidate: '+item.title+' · revision '+item.revision+'. Keep as official, revise a course copy, or create a draft.';refreshStatus()}
        return last
      }
    }
    boardRequests.finish(ticket);current.status='Curriculum source could not be displayed ('+(last?.status||'render_unconfirmed')+').';refreshStatus();
    return {ok:false,status:last?.status||'part_unavailable',rendered:false};
  }
  function libraryContent(o){
    const image=typeof o.page_image==='string'&&/^data:image\/jpeg;base64,[A-Za-z0-9+/=]+$/.test(o.page_image)?'<img class="source-page" data-source-preview src="'+o.page_image+'" alt="Original source page preview">':'';
    const figure=typeof o.source_figure==='string'&&/^data:image\/(jpeg|png);base64,[A-Za-z0-9+/=]+$/.test(o.source_figure)?'<figure><img class="source-page" src="'+o.source_figure+'" alt="Figure from source slide"><figcaption>Figure from source slide</figcaption></figure>':'';
    return '<section data-library-excerpt><h3>'+esc(o.title)+'</h3><p class="subtle" data-source-locator>'+esc(o.locator)+'</p>'+
      '<div data-board-pdf data-board-media-state="'+esc(o.pageStatus||'loading')+'"></div>'+image+figure+
      '<div data-source-fallback>'+(o.blocks?.length?renderSourceBlocks(o.blocks,esc):'<p data-board-block="0">'+esc(o.text)+'</p>')+'</div></section>';
  }
  const pdfMounts=new WeakMap();
  function activeMarkHost(root){
    const active=root?.querySelector?.('[data-board-pdf][data-active]');
    return active?active.querySelector('[data-board-mark-host]'):root?.querySelector?.('[data-board-mark-host]');
  }
  function setPdfZoom(root,zoom){
    root?.querySelectorAll?.('[data-board-pdf]').forEach(host=>pdfMounts.get(host)?.setZoom?.(zoom));
  }
  function activateBoardPdf(){
    const host=boardRoot()?.querySelector?.('[data-board-pdf]'),o=state.overlay,current=state;
    if(!host||o?.format!=='library_excerpt'||pdfMounts.has(host))return;
    pdfMounts.set(host,{});host.dataset.active='';
    const initialPart=o.part,ref={resource_id:o.resource_id,revision:o.revision,part:initialPart};
    const valid=()=>current===state&&current.overlay===o&&host.isConnected;
    const loadAsset=async part=>{
      const reference={...ref,part},key=JSON.stringify(reference);
      let asset=current.pageAssets.get(key);
      if(!asset){asset=await readBoardPdf(libraryRequest,reference);if(!valid())throw Error('superseded');
        current.pageAssets.set(key,asset);
        if(current.pageAssets.size>8)current.pageAssets.delete(current.pageAssets.keys().next().value)}
      return asset;
    };
    const mount=(element,asset,part)=>{
      const instance=mountBoardPdf(element,asset,{zoom:current.viewSettings.zoom,
        marks:element.hasAttribute('data-active')?current.marks:(current.pageMarks?.get(part)||[]),
        onState:(status,detail)=>{
          if(!valid()||!element.isConnected)return;
          if(element.hasAttribute('data-active')){
            o.pageStatus=status;o.pageInfo=detail;
            if(status==='failed')current.status='Original page rendering failed. The readable source text remains available.';
            else{const fallback=boardRoot()?.querySelector('[data-source-fallback]');if(fallback)fallback.hidden=true;
              boardRoot()?.querySelector('[data-source-preview]')?.remove();
              if(current.restoredPosition){restoreViewport();current.restoredPosition=null}}
            refreshStatus();scheduleView();
          }
          if(status==='rendered')element.style.minHeight='';
        }});
      pdfMounts.set(element,instance);
    };
    (async()=>{
      try{
        const asset=await loadAsset(initialPart);if(!valid())return;
        mount(host,asset,initialPart);
        if(asset.pages<2||asset.pages>150)return;
        const index=o.documentIndex?.document_index.length?o.documentIndex:await libraryRequest('library.read',{...ref,index_only:true});
        if(!valid()||!index.ok||!index.complete)return;
        const rows=index.document_index||[],byPage=new Map();
        for(const row of rows){
          const match=row.locator.match(/^(?:page|slide) (\d+)$/);
          if(match&&!byPage.has(Number(match[1])))byPage.set(Number(match[1]),row.part);
        }
        if(byPage.size<2||!byPage.has(asset.page))return;
        byPage.set(asset.page,initialPart);
        const viewport=host.closest('[data-board-viewport]'),wrapper=document.createElement('div');
        if(!viewport||typeof IntersectionObserver!=='function')return;
        wrapper.dataset.boardPages='';host.replaceWith(wrapper);
        const entries=[],pending=new Set(),near=new Set();
        let observer,frame=0,closed=false,activePage=asset.page,queue=Promise.resolve();
        const height=Math.max(320,wrapper.clientWidth*1.3||host.clientWidth*1.3||520);
        for(let page=1;page<=asset.pages;page++){
          const element=page===asset.page?host:document.createElement('div');
          element.dataset.boardPdf='';element.dataset.pageNumber=String(page);
          if(page!==asset.page){
            element.dataset.boardMediaState='loading';element.style.minHeight=height+'px';
            element.textContent=byPage.has(page)?'Page '+page:'Page '+page+' has no indexed text.';
          }
          wrapper.append(element);entries.push({element,page,part:byPage.get(page)});
          if(byPage.has(page)){
            const id='library:'+ref.resource_id+':'+ref.revision+':'+byPage.get(page);
            const holder=page===asset.page?boardRoot()?.querySelector('[data-inserts-for]'):document.createElement('div');
            if(holder){holder.dataset.insertsFor=id;wrapper.append(holder);holder.innerHTML=teachingInsertHtml(current.inserts?.get(id)||[])}
          }
        }
        function activate(entry){
          if(closed||!valid()||entry.page===activePage||entry.part===undefined)return;
          current.pdfOpening=false;current.restoredPosition=null;saveBoard();
          current.pageMarks??=new Map();current.pageMarks.set(o.part,current.marks);
          for(const item of entries)item.element.removeAttribute('data-active');
          entry.element.dataset.active='';activePage=entry.page;
          o.part=entry.part;o.locator=(asset.page===entry.page?rows.find(r=>r.part===initialPart)?.locator:null)||
            (rows.find(r=>r.part===entry.part)?.locator||'page '+entry.page);
          o.text='';o.pageInfo={page:entry.page,pages:asset.pages};o.pageStatus=entry.element.dataset.boardMediaState;
          current.documentReadGeneration=(current.documentReadGeneration||0)+1;
          current.marks=current.pageMarks.get(o.part)||[];current.markOwner=displayed().id;
          pdfMounts.get(entry.element)?.setMarks?.(current.marks);
          const content=boardRoot()?.querySelector('[data-board-content]');if(content)content.dataset.boardId=current.markOwner;
          const label=boardRoot()?.querySelector('[data-source-locator]');if(label)label.textContent=o.locator;
          persistence.open(current.markOwner);notifyBoard();void restoreTeachingInserts(current.markOwner,true);
          const part=o.part;
          void libraryRequest('library.read',{...ref,part,text_only:true}).then(r=>{
            if(valid()&&o.part===part&&r.ok){o.text=r.text;scheduleView()}
          });
        }
        function update(){
          frame=0;if(closed||!valid())return;
          const bounds=viewport.getBoundingClientRect(),center=(bounds.top+bounds.bottom)/2;
          const candidates=entries.filter(x=>x.part!==undefined&&x.element.isConnected);
          candidates.sort((a,b)=>Math.abs((a.element.getBoundingClientRect().top+a.element.getBoundingClientRect().bottom)/2-center)-
            Math.abs((b.element.getBoundingClientRect().top+b.element.getBoundingClientRect().bottom)/2-center));
          if(candidates[0])activate(candidates[0]);
        }
        const onScroll=()=>{if(!frame)frame=requestAnimationFrame(update)};
        observer=new IntersectionObserver(records=>{
          for(const record of records){
            const entry=entries.find(x=>x.element===record.target);if(!entry)continue;
            if(record.isIntersecting){
              near.add(entry.page);
              if(entry.part===undefined||pdfMounts.has(entry.element)||pending.has(entry.page))continue;
              pending.add(entry.page);
              queue=queue.then(async()=>{
                if(closed||!valid()||!near.has(entry.page))return;
                const pageAsset=await loadAsset(entry.part);
                if(closed||!valid()||!near.has(entry.page))return;
                entry.element.replaceChildren();mount(entry.element,pageAsset,entry.part);
              }).catch(()=>{if(entry.element.isConnected){entry.element.textContent='Page '+entry.page+' could not be loaded.';entry.element.dataset.boardMediaState='failed'}})
                .finally(()=>pending.delete(entry.page));
            }else{
              near.delete(entry.page);
              if(entry.page!==activePage&&pdfMounts.has(entry.element)){
                pdfMounts.get(entry.element)?.destroy?.();pdfMounts.delete(entry.element);
                entry.element.replaceChildren();entry.element.style.minHeight=height+'px';
                entry.element.dataset.boardMediaState='loading';entry.element.textContent='Page '+entry.page;
              }
            }
          }
        },{root:viewport,rootMargin:'900px 0px'});
        for(const entry of entries)observer.observe(entry.element);
        viewport.addEventListener('scroll',onScroll,{passive:true});
        current.pdfController={destroy(){
          closed=true;observer.disconnect();viewport.removeEventListener('scroll',onScroll);
          if(frame)cancelAnimationFrame(frame);
          for(const entry of entries){pdfMounts.get(entry.element)?.destroy?.();pdfMounts.delete(entry.element)}
        }};
        if(asset.page>1){
          const bounds=host.getBoundingClientRect(),view=viewport.getBoundingClientRect();
          viewport.scrollTop+=bounds.top-view.top;
        }
      }catch(error){
        if(valid()){o.pageStatus='failed';host.dataset.boardMediaState='failed';
          const code=/^[a-z_]{2,48}$/.test(error?.message||'')?error.message:'original_page_unavailable';
          host.dataset.boardFailure=code;current.status='Original page unavailable ('+code+'). The source text remains available.';refreshStatus();scheduleView()}
      }
    })();
  }
  function libraryResults(a){
    return '<h3>'+esc(a.query||'Curriculum Library')+'</h3><p>'+esc(String(a.total||0))+' matching sources.</p><ul>'+(a.items||[]).map(x=>'<li>'+esc(x.title)+'</li>').join('')+'</ul>';
  }
  async function readDocument(target='',display=false){
    const current=state,o=current.overlay;
    if(o?.format!=='library_excerpt')return {ok:false,status:'no_library_document'};
    const generation=(current.documentReadGeneration||0)+1;current.documentReadGeneration=generation;
    const same=()=>current===state&&current.overlay===o&&current.documentReadGeneration===generation;
    const ref={resource_id:o.resource_id,revision:o.revision,part:o.part};
    const key=ref.resource_id+':'+ref.revision;
    current.documentIndexes??=new Map();
    let index=current.documentIndexes.get(key)||o.documentIndex;
    if(!index){
      index=await libraryRequest('library.read',{...ref,index_only:true});
      if(!same())return {ok:false,status:'superseded'};
      if(!index.ok||index.status!=='document_index')return {ok:false,status:index.status||'index_unavailable'};
      current.documentIndexes.set(key,index);
    }
    const q=String(target).trim().toLowerCase(),page=q.match(/^(?:the )?(?:page|slide)\s+(\d+)$/),
      last=/^(?:the )?last (?:page|slide)$/.test(q),next=/^(?:the )?next (?:page|slide)$/.test(q),
      previous=/^(?:the )?previous (?:page|slide)$/.test(q);
    const rows=index.document_index||[],pages=rows.filter(r=>/^(page|slide) \d+$/.test(r.locator));
    let selected;
    if(page||last||next||previous){
      if(!pages.length)return {ok:false,status:'page_mapping_unavailable'};
      if(last&&!index.complete)return {ok:false,status:'index_incomplete'};
      if(last&&o.pageInfo?.pages&&!pages.some(r=>Number(r.locator.split(' ')[1])===o.pageInfo.pages))return {ok:false,status:'page_text_unavailable'};
      const labels=[...new Set(pages.map(r=>r.locator))],at=labels.indexOf(o.locator);
      const label=last?labels.at(-1):page?labels.find(l=>Number(l.split(' ')[1])===Number(page[1])):labels[at+(next?1:-1)];
      selected=rows.filter(r=>r.locator===label);
    }else if(q){
      const query=String(target).replace(/[^a-z0-9_ /-]/gi,' ').trim().slice(0,80);
      if(query.length<2)return {ok:false,status:'query_required'};
      const hit=await libraryRequest('library.read',{...ref,query});
      if(!same())return {ok:false,status:'superseded'};
      if(!hit.ok)return {ok:false,status:hit.status||'text_unavailable'};
      selected=rows.filter(r=>r.part===hit.part);
    }else selected=rows.filter(r=>r.locator===o.locator);
    if(!selected?.length)return {ok:false,status:'page_unavailable'};
    if(display){
      if(!same())return {ok:false,status:'superseded'};
      return await readLibrary({...ref,part:selected[0].part,display:true});
    }
    const texts=[];
    for(const row of selected.slice(0,8)){
      const r=await libraryRequest('library.read',{...ref,part:row.part,text_only:true});
      if(!same())return {ok:false,status:'superseded'};
      if(!r.ok)return {ok:false,status:r.status||'text_unavailable'};
      texts.push(r.text);
    }
    current.lastDocumentRead={resource_id:o.resource_id,revision:o.revision,part:selected[0].part};
    return {ok:true,source:{resource_id:o.resource_id,revision:o.revision,part:selected[0].part},
      locator:selected[0].locator,text:texts.join('\n').slice(0,6000),complete:index.complete&&selected.length<=8&&texts.join('\n').length<=6000};
  }
  async function prepareQuietDraft(command){
    const current=state,generation=(current.draftGeneration||0)+1;current.draftGeneration=generation;
    let source=null,excerpt='',locator='';
    if(current.overlay?.format==='library_excerpt'){
      const target=/last page|last slide/i.test(command)?'last page':'';
      const read=await readDocument(target,false);
      if(!read.ok)return {ok:false,status:read.status};
      source=read.source;excerpt=read.text;locator=read.locator;
    }
    if(current!==state||current.draftGeneration!==generation)return {ok:false,status:'superseded'};
    const s=getScope(),operation_id=crypto.randomUUID(),message='PRIVATE_TEACHING_DRAFT_V1 '+String(command).slice(0,260);
    if(acceptanceClass&&params.get('deviceCandidate')==='1'){
      try{
        if(!window.academyLiveVoice?.prepareDraft)return {ok:false,status:'local_vox_unavailable'};
        const raw=await window.academyLiveVoice.prepareDraft(command,excerpt);
        if(current!==state||current.draftGeneration!==generation||
          (source&&(current.overlay?.resource_id!==source.resource_id||current.overlay?.revision!==source.revision)))return {ok:false,status:'superseded'};
        const draft=JSON.parse(raw.replace(/^```(?:json)?\s*|\s*```$/g,''));
        return await workspaceAction({action:'prepare',title:draft.title,topic:draft.topic,content:draft.content,answer_key:draft.answer_key,source});
      }catch{return {ok:false,status:'local_draft_unconfirmed'}}
    }
    try{
      const r=await request('/api/ai-text/send',{method:'POST',body:{learner:s.learner,session_id:s.session_id,operation_id,message,board_context:aiBoard(),...(source?{draft_source:{source,text:excerpt,locator}}:{})},timeoutMs:60000});
      if(current!==state||current.draftGeneration!==generation)return {ok:false,status:'superseded'};
      if(r.status!=='COMPLETED')return {ok:false,status:r.status==='FAILED_DEFINITE'?'draft_provider_failed':'draft_unconfirmed'};
      let draft;try{draft=JSON.parse(r.result.text.replace(/^```(?:json)?\s*|\s*```$/g,''))}catch{return {ok:false,status:'draft_format_unconfirmed'}}
      if(source){const o=current.overlay;if(o?.resource_id!==source.resource_id||o?.revision!==source.revision)return {ok:false,status:'superseded'}}
      return await workspaceAction({action:'prepare',title:draft.title,topic:draft.topic,content:draft.content,answer_key:draft.answer_key,source});
    }catch{
      try{
        const q=new URLSearchParams({learner:s.learner,session_id:s.session_id,operation_id});
        const r=await request('/api/ai-text/result?'+q,{timeoutMs:15000});
        if(r.status==='NOT_RECEIVED')return {ok:false,status:'draft_not_received'};
        if(r.status==='FAILED_DEFINITE')return {ok:false,status:'draft_provider_failed'};
        if(r.status==='COMPLETED'&&current===state&&current.draftGeneration===generation&&(!source||(current.overlay?.resource_id===source.resource_id&&current.overlay?.revision===source.revision))){
          const draft=JSON.parse(r.result.text.replace(/^```(?:json)?\s*|\s*```$/g,''));
          return await workspaceAction({action:'prepare',title:draft.title,topic:draft.topic,content:draft.content,answer_key:draft.answer_key,source});
        }
      }catch{}
      return {ok:false,status:'draft_unconfirmed'};
    }
  }
  async function restoreTeachingInserts(id,renderOnly=false){
    const current=state;if(!id.startsWith('library:'))return;
    current.insertLoads??=new Set();if(current.insertLoads.has(id))return;current.insertLoads.add(id);
    const found=await workspaceRequest('workspace.search',{query:'@anchor:'+id});
    if(!found.ok){current.insertLoads.delete(id);return}
    const materials=[];
    for(const item of (found.items||[]).slice(0,16)){
      const r=await workspaceRequest('workspace.get',{id:item.id,revision:item.revision});
      if(r.ok&&r.material)materials.push(r.material);
    }
    if(current!==state||!materials.length)return;
    current.inserts??=new Map();current.inserts.set(id,materials);
    if(renderOnly){for(const holder of boardRoot()?.querySelectorAll('[data-inserts-for]')||[])if(holder.dataset.insertsFor===id)holder.innerHTML=teachingInsertHtml(materials);return}
    if(displayed().id===id)publish();
  }
  async function workspaceRequest(operation,payload){
    const current=state,s=getScope(),fingerprint=JSON.stringify([operation,payload]);
    current.workspaceRequests??=new Map();
    let id=current.workspaceRequests.get(fingerprint)||'ws_'+crypto.randomUUID().replaceAll('-','');
    current.workspaceRequests.set(fingerprint,id);
    const body={operation,request_id:id,learner:s.learner,session_id:s.session_id,payload};
    let r;
    try{
      for(let i=0;i<4;i++){
        r=await request('/api/medulla/workspace',{method:'POST',body,timeoutMs:18000});
        if(!['pending','claimed'].includes(r?.status))break;
      }
    }catch{return {ok:false,status:'unconfirmed'}}
    if(current!==state)return {ok:false,status:'superseded'};
    if(r?.status!=='completed'||!r.result)return {ok:false,status:r?.status||'unconfirmed'};
    current.workspaceRequests.delete(fingerprint);
    return r.result;
  }
  async function workspaceAction(args={}){
    sync();const current=state,action=args.action,old=current.material||null;
    const generation=(current.workspaceGeneration||0)+1;current.workspaceGeneration=generation;
    const save=async (material,status=material.status)=>{
      const payload={id:material.id,expected_revision:material.revision||0,title:material.title,topic:material.topic,
        content:material.content,answer_key:material.answer_key||'',source:material.source||null,anchor:material.anchor||'',status};
      const r=await workspaceRequest('workspace.save',payload);
      if(r.ok&&r.saved&&current===state&&current.workspaceGeneration===generation){current.material=r.material;return r.material}
      return null;
    };
    if(action==='search'||action==='reopen'){
      const found=await workspaceRequest('workspace.search',{query:String(args.target||'').slice(0,120)});
      if(action==='search'||!found.ok)return found;
      if(found.items?.length!==1)return {ok:false,status:found.items?.length?'ambiguous_material':'material_unavailable',items:found.items||[]};
      const r=await workspaceRequest('workspace.get',{id:found.items[0].id,revision:found.items[0].revision});
      if(r.ok)current.material=r.material;
      return r;
    }
    if(action==='prepare'){
      if(!args.title||!args.topic||!args.content||typeof args.answer_key!=='string'||!args.answer_key.trim())return {ok:false,status:'draft_content_and_answers_required'};
      const priorRead=current.lastDocumentRead,source=args.source||(current.overlay?.format==='library_excerpt'?(priorRead?.resource_id===current.overlay.resource_id&&priorRead?.revision===current.overlay.revision?priorRead:{resource_id:current.overlay.resource_id,revision:current.overlay.revision,part:current.overlay.part}):null);
      const m=await save({id:crypto.randomUUID(),revision:0,title:String(args.title).slice(0,160),topic:String(args.topic).slice(0,120),
        content:String(args.content).slice(0,6000),answer_key:String(args.answer_key||'').slice(0,3000),source,
        anchor:acceptanceClass&&params.get('deviceCandidate')==='1'?'draft-scope:'+getScope().learner:'',status:'draft'});
      return m?{ok:true,id:m.id,revision:m.revision,status:'draft_saved'}:{ok:false,status:'draft_unconfirmed'};
    }
    if(!old)return {ok:false,status:'no_current_material'};
    if(action==='show'||action==='show_answers'){
      const prior=snapshotMediaBoard(current,'');current.mediaHistory.push(prior);
      current.overlay={format:'teaching_material',material:old,showAnswers:action==='show_answers',problemText:args.problemText||null,problemIndex:args.problemIndex||null};
      current.lastAnswer='';publish();return {ok:true,status:'displayed',id:old.id,revision:old.revision,content:old.content,...(action==='show_answers'?{answer_key:old.answer_key}:{})};
    }
    if(action==='add'){
      const boardId=displayed().id,section=String(args.target||'').trim();
      const anchor=(boardId+(section?'|'+section:'')).slice(0,120),m=await save({...old,anchor});
      if(!m)return {ok:false,status:'add_unconfirmed'};
      current.inserts??=new Map();const list=current.inserts.get(boardId)||[];
      current.inserts.set(boardId,[...list.filter(x=>x.id!==m.id),m]);publish();return {ok:true,status:'added',revision:m.revision};
    }
    if(action==='save'){const m=await save({...old,...(args.title?{title:String(args.title).slice(0,160)}:{})},'saved');return m?{ok:true,status:'saved',id:m.id,revision:m.revision}:{ok:false,status:'save_unconfirmed'}}
    if(action==='revise'){
      const m=await save({...old,...(args.title?{title:String(args.title).slice(0,160)}:{}),
        ...(args.content?{content:String(args.content).slice(0,6000)}:{}),...(args.answer_key!==undefined?{answer_key:String(args.answer_key).slice(0,3000)}:{})});
      if(m){if(current.overlay?.format==='teaching_material')current.overlay.material=m;for(const [id,list] of current.inserts||[])current.inserts.set(id,list.map(x=>x.id===m.id?m:x));publish()}
      return m?{ok:true,status:'revised',revision:m.revision}:{ok:false,status:'revision_unconfirmed'};
    }
    if(action==='undo'){
      if(old.revision<2)return {ok:false,status:'no_prior_revision'};
      const prior=await workspaceRequest('workspace.get',{id:old.id,revision:old.revision-1});
      if(!prior.ok)return prior;
      const m=await save({...prior.material,revision:old.revision},old.status);
      if(m){if(current.overlay?.format==='teaching_material')current.overlay.material=m;for(const [id,list] of current.inserts||[])current.inserts.set(id,list.map(x=>x.id===m.id?m:x));publish()}
      return m?{ok:true,status:'restored',revision:m.revision}:{ok:false,status:'undo_unconfirmed'};
    }
    if(action==='discard'||action==='restore'||action==='copy'){
      const m=await save(action==='copy'?{...old,id:crypto.randomUUID(),revision:0,anchor:''}:old,action==='discard'?'discarded':action==='copy'?'draft':'saved');
      if(m&&action==='discard'&&current.inserts){for(const [id,list] of current.inserts)current.inserts.set(id,list.filter(x=>x.id!==m.id));publish()}
      return m?{ok:true,status:m.status,id:m.id,revision:m.revision}:{ok:false,status:'change_unconfirmed'};
    }
    return {ok:false,status:'unsupported_action'};
  }
  function teachingMaterialView(o){return '<section class="board-answer"><h3>'+esc(o.material.title)+'</h3><p>'+esc(o.problemText||o.material.content)+'</p>'+(o.showAnswers?'<h4>Answer key</h4><p>'+esc(o.material.answer_key)+'</p>':'')+'</section>'}
  function teachingInsertHtml(inserts){
    return inserts.map(m=>'<section class="board-answer"><h3>'+esc(m.title)+'</h3>'+
      (m.anchor.includes('|')?'<small>Added below the source · '+esc(m.anchor.split('|').slice(1).join('|'))+'</small>':'')+
      '<p contenteditable="plaintext-only" role="textbox" aria-label="Edit '+esc(m.title)+'" data-teaching-edit="'+esc(m.id)+'">'+
      esc(state.unsyncedInserts?.get(m.id)??m.content)+'</p></section>').join('');
  }
  function boardWrap(content){
    const id=displayed().id,additions=teachingInsertHtml(state.inserts?.get(id)||[]);
    return '<div class="board-viewport" data-board-viewport><div data-board-content data-board-id="'+esc(id)+'">'+content+
      '<div data-inserts-for="'+esc(id)+'">'+additions+'</div></div></div>';
  }
  function biologyEditorControls(){
    if(!editablePilot)return '';
      return '<details class="biology-editor-controls"><summary>Biology notes and labs</summary>'+
        '<div class="form-actions"><label>Private pilot copy <select data-biology-learner><option value="alpha">Learner Alpha</option><option value="beta" '+(getScope().learner==='student_beta'?'selected':'')+'>Learner Beta</option></select></label>'+
      button('Open notes','biology-notes')+button('Open lab','biology-lab')+'</div></details>';
  }
  if(typeof document.addEventListener==='function'){
    document.addEventListener('input',event=>{
      const el=event.target?.closest?.('[data-teaching-edit]');if(!el)return;
      state.unsyncedInserts??=new Map();state.unsyncedInserts.set(el.dataset.teachingEdit,el.innerText.slice(0,6000));
    });
    document.addEventListener('focusout',async event=>{
      const el=event.target?.closest?.('[data-teaching-edit]');if(!el)return;
      const current=state,id=el.dataset.teachingEdit,text=current.unsyncedInserts?.get(id);
      if(!text?.trim())return;
      const boardId=el.closest('[data-inserts-for]')?.dataset.insertsFor||displayed().id,m=current.inserts?.get(boardId)?.find(x=>x.id===id);
      if(!m||text===m.content){current.unsyncedInserts?.delete(id);return}
      const r=await workspaceRequest('workspace.save',{id,expected_revision:m.revision,title:m.title,topic:m.topic,
        content:text,answer_key:m.answer_key||'',source:m.source||null,anchor:m.anchor||'',status:m.status});
      if(current!==state)return;
      if(r.ok&&r.saved){
        for(const [key,list] of current.inserts||[])current.inserts.set(key,list.map(x=>x.id===id?r.material:x));
        if(current.material?.id===id)current.material=r.material;
        if(current.unsyncedInserts?.get(id)===text)current.unsyncedInserts.delete(id);
        current.status='Teaching edit saved.';
      }else current.status='Teaching edit is unconfirmed. Return to the text and leave it again to retry.';
      refreshStatus();
    });
  }
  function panel(){
    sync();if(!state.scope)return '';
    const v=state.view;
    if(!v){
      const o=state.overlay,content=o?.format==='learning_document'?learning.render():o?.format==='teaching_material'?teachingMaterialView(o):o?.format==='library_excerpt'?libraryContent(o):o?.format==='teacher_media'?teacherMediaFigure(o.item,esc):o?.format==='local_visual'?visualFigure(o.visual_id):o?.format==='library'?libraryResults(o):o?.format==='answer'?'<p>'+esc(o.text)+'</p>':'';
      return '<div id="unit-board"><section class="card lesson-board"><div class="card-body"><h2>Whiteboard</h2>'+biologyEditorControls()+boardWrap(content)+
        '<form id="unit-message-form"><label class="form-label">Ask Mr. Vox<input class="standard" name="message" maxlength="1000" required></label><button class="secondary" type="submit">Send</button></form>'+
        (state.pendingText?button('Check earlier response','check-text'):'')+'<p class="board-answer" data-board-answer role="status"'+(!state.lastAnswer?' hidden':'')+'>'+esc(state.lastAnswer||'')+'</p><p data-board-status role="status">'+esc(state.status||state.boardSaveStatus||'')+'</p></div></section></div>';
    }
    const a=v.anchor,s=v.segment,activity=state.overlay||v.activity;
    const note='<p class="eyebrow">SECTION '+(a.section_index+1)+' OF '+v.section_count+' · CUE '+(a.cue_index+1)+' OF '+v.cue_count+'</p>'+
      '<h3>'+esc(v.section_title)+'</h3><ol class="unit-outline">'+v.outline.map((x,i)=>'<li'+(i===a.cue_index?' aria-current="step"':'')+'>'+esc(x)+'</li>').join('')+'</ol>'+
      '<h3>'+esc(s.label)+'</h3><p>'+esc(s.note)+'</p><p><strong>Discuss</strong> '+esc(s.check)+'</p>'+(!activity?visualFigure(v.visual)+mediaControls(v.objective):'')+'<p class="subtle">'+esc(v.provenance.source_label)+(v.provenance.source_section?' · section '+v.provenance.source_section:'')+'</p>';
    let content=note;
    if(activity?.format==='learning_document'){content=learning.render()}
    else if(activity?.format==='teaching_material'){content=teachingMaterialView(activity)}
    else if(activity?.format==='teacher_media'){content=teacherMediaFigure(activity.item,esc)}else if(activity?.format==='local_visual'){content=visualFigure(activity.visual_id)}else if(activity?.format==='library_excerpt'){content=libraryContent(activity)}else if(activity?.format==='library'){content=libraryResults(activity)}else if(activity?.format==='media'){
      content='<h3>Curriculum media</h3>'+mediaFigure(activity.media);
    }else if(activity?.format==='catalog'){
      const c=activity.catalog,items=c.matches||[];
      const groups=c.matches?items.map(x=>'<p>'+esc(x.unit_title)+' · '+esc(x.section_title)+' · '+esc(x.label)+' '+button('Preview','preview-target',targetAttr(x.anchor))+'</p>').join(''):
        c.lessons.map(l=>{const p=(activity.progress||[]).find(x=>x.lesson_id===l.lesson_id&&x.revision===l.revision);
          return '<details><summary>'+esc((l.number?'Unit '+l.number+' · ':'')+l.title)+(p?' · section '+(p.section_index+1)+' · '+p.completed_sections.length+' sections completed':' · not started')+'</summary>'+
          l.sections.map(s=>'<details><summary>'+esc(s.title)+'</summary>'+s.cues.map(q=>'<p>'+esc(q.label)+' '+button('Preview','preview-target',targetAttr(q.anchor))+'</p>').join('')+'</details>').join('')+'</details>'}).join('');
      content='<h3>Curriculum navigation</h3><p>Search lessons and the Curriculum Library across all subjects. Preview a cue, review it temporarily, or move your saved position.</p>'+
        '<form data-curriculum-search><label class="form-label">Topic or cue<input class="standard" name="query" maxlength="120" value="'+esc(activity.query||'')+'"></label><button class="secondary" type="submit">Search</button></form>'+
        groups+(c.matches&&!items.length?'<p>No matching lesson cues.</p>':'')+
        (c.library?.length?'<h4>Curriculum Library</h4><p class="subtle">Dec 11 catalog · file counts only</p>'+c.library.map(x=>'<p><b>'+esc(x.subject)+' · '+esc(x.topic)+'</b><br>'+esc(String(x.files))+' files · '+esc(x.types.join(', '))+'</p>').join(''):'')+(c.limited?'<p>Refine the search for more matches.</p>':'');
    }else if(activity?.format==='preview'){
      const p=activity.preview;content='<h3>Curriculum preview</h3><p>'+esc(p.title)+' · '+esc(p.section_title)+'</p><h4>'+esc(p.cue.label)+'</h4><p>'+esc(p.cue.note)+'</p>'+
        button('Review temporarily','review-target',targetAttr(p.anchor))+button('Move saved position here','move-target',targetAttr(p.anchor));
    }else if(activity?.format==='notes_excerpt'){
      const n=activity.notes;
      content='<section data-notes-rendered="true"><h3>'+esc(n.section_title)+'</h3>'+n.cues.map(c=>'<article class="unit-problem"><h4>'+esc(c.label)+'</h4><p>'+esc(c.note)+'</p><p><strong>Discuss</strong> '+esc(c.check)+'</p></article>').join('')+'</section>';
    }else if(activity?.format==='diagram'&&CLASSROOM_DIAGRAMS[activity.diagram_id]){
      const d=CLASSROOM_DIAGRAMS[activity.diagram_id];content=note+'<hr><h3>'+esc(d.title)+'</h3><p>'+esc(d.description)+'</p><div class="board-visual">'+d.svg+'</div>';
    }else if(activity?.format==='compose'){
      content=note+'<hr><h3>Personal note</h3><form data-unit-compose><label class="form-label">Your note<textarea class="standard" name="text" maxlength="1000" required>'+esc(activity.text||'')+'</textarea></label><button class="secondary" type="submit">Save to Medulla</button></form>';
    }else if(activity?.format==='notebook'){
      content=notebookOutline(activity.outline,activity.notes||[])+(activity.next_cursor?button('Load more annotations','more-notes'):'');
    }else if(activity?.format==='review'){
      content=note+'<hr><h3>Checked learning evidence</h3>'+(activity.evidence||[]).map(e=>'<p>'+esc(e.anchor.objective_id)+' · '+esc(e.outcome.replaceAll('_',' '))+'</p>').join('')+
        (!(activity.evidence||[]).length?'<p>No confirmed evidence was found for this selection.</p>':'');
    }else if(activity?.format==='answer'){
      content=note+'<hr><h3>Mr. Vox’s response</h3><p>'+esc(activity.text)+'</p><p class="subtle">AI explanation · unverified</p>';
    }else if(activity?.problems){
      content='<p class="eyebrow">'+esc(v.section_title)+' · '+esc(s.label)+'</p>'+activity.problems.map((p,i)=>problemEntry(p,i,v,activity)).join('');
    }
    return '<div id="unit-board"><section class="card lesson-board"><div class="card-body"><p class="eyebrow">'+esc(v.title)+' · CURRICULUM</p>'+biologyEditorControls()+
      (v.navigation?.mode==='review'?'<p role="status">Temporary review · saved position remains in place.</p>'+button('Return to saved position','return-saved'):'')+
      (v.paused?'<p role="status">Lesson paused. Your place is saved. You can still speak.</p>':'')+boardWrap(content)+
      (activity?button('Return to lesson notes','resume'):'')+
      '<form id="unit-message-form"><label class="form-label">Ask Mr. Vox<input class="standard" name="message" maxlength="1000" placeholder="Ask a question, request practice, or save a note" required></label><button type="submit" class="secondary">Send</button></form>'+
      (state.pendingText?button('Check earlier response','check-text'):'')+(state.pendingEvidence?button('Retry save','sync-evidence'):'')+
      '<p class="board-answer" data-board-answer role="status"'+(!state.lastAnswer?' hidden':'')+'>'+esc(state.lastAnswer||'')+'</p><p data-board-status role="status" class="subtle">'+esc(state.status||state.boardSaveStatus||'')+'</p></div></section></div>';
  }
  async function post(action,extra={},respond=true){
    sync();const current=state,s=getScope();if(!current.scope||current.busy)return null;
    current.busy=true;current.status='';
    try{
      const r=await request('/api/unit/lesson',{method:'POST',body:{action,learner:s.learner,session_id:s.session_id,...extra},timeoutMs:18000});
      if(current!==state)return null;
      if(r.view){current.view=r.view;current.overlay=null;current.editing=null;publish()}
      if(action==='answer'||action==='answer_coefficients'){current.pendingEvidence=r.medulla?.saved?null:r.operation_id;current.status=r.medulla?.saved?'Answer checked.':'Answer checked locally. Medulla save is unconfirmed.';if(respond)window.academyLiveVoice?.respondToBoard?.()}
      if(action==='sync_evidence'){current.pendingEvidence=r.medulla?.saved?null:extra.operation_id;current.status=r.medulla?.saved?'Saved.':'Medulla save remains unconfirmed.'}
      return r;
    }catch(e){if(current===state)current.status=e.message;return null}
    finally{current.busy=false;refreshStatus()}
  }
  function ensureOpen(){
    sync();const current=state;
    if(!current.scope||current.view)return Promise.resolve(current.view);
    if(current.openingPromise)return current.openingPromise;
    current.opened=true;
    current.openingPromise=post('open').then(r=>r?.view||null).finally(()=>{current.openingPromise=null});
    return current.openingPromise;
  }
  async function navigateRelative(direction){
    sync();if(!state.view||!['next','previous','resume','pause'].includes(direction))return null;
    boardRequests.invalidate();
    if(state.overlay&&['next','resume'].includes(direction)){
      state.overlay=null;state.editing=null;
      if(state.view.activity)return (await post('navigate',{direction:state.view.navigation?.mode==='review'?'next':'resume',expected_version:state.view.version}))?.view||null;
      publish();return state.view;
    }
    const r=await post('navigate',{direction,expected_version:state.view.version});return r?.view||null;
  }
  async function requestPractice(args){
    sync();if(!state.view)return null;
    const {objective_id,topic,difficulty,misconception,count,format}=args;
    const r=await post('practice',{objective_id,topic,difficulty,misconception,count,format,request_id:args.request_id||crypto.randomUUID()});
    return r?.view||null;
  }
  async function generatePractice(args){
    sync();if(!state.view)return null;
    const {objective_id,topic,difficulty='standard',count=1,format='independent',exercise_type='auto'}=args;
    const r=await post('generate',{objective_id,topic,difficulty,count,format,exercise_type,misconception:'none',
      request_id:args.request_id||crypto.randomUUID(),expected_scope:state.view.teacher_scope,expected_version:state.view.version});
    if(r?.view)state.lastPractice={objective_id,topic,difficulty,count,format,exercise_type};
    return r?.view||null;
  }
  async function problemHelp(kind,index=1){
    sync();const p=state.view?.activity?.problems?.[index-1];if(!p)return null;
    const r=await post('problem_help',{problem_id:p.id,kind});
    if(r?.help){state.help[p.id]=r.help;publish();return r.help}return null;
  }
  async function checkCoefficients(index,values,{operationId=null,respond=true}={}){
    sync();const p=state.view?.activity?.problems?.[index-1];if(!p||p.kind!=='coefficients')return null;
    const k=JSON.stringify([p.id,values]);if(!state.operations.has(k))state.operations.set(k,operationId||crypto.randomUUID());
    const r=await post('answer_coefficients',{problem_id:p.id,values,operation_id:state.operations.get(k)},respond);
    return r?{result:r.result,medulla:r.medulla,anchor:r.view?.anchor}:null;
  }
  function cancelMediaRequest(){
    sync();boardRequests.invalidate();state.mediaGeneration++;pauseTeacherMedia();
  }
  function snapshotMediaBoard(current,submitted=''){
    const el=document.getElementById('unit-board');
    const fields=el?[...el.querySelectorAll('input,textarea,select')].map((x,index)=>({index,name:x.name,value:x.name==='message'&&x.value.trim()===submitted.trim()?'':x.value,checked:x.checked})):[];
    return {overlay:current.overlay,fields,scroll:window.scrollY||0,view:current.view,explanation:current.mediaExplanation};
  }
  function returnFromMedia(){
    sync();cancelMediaRequest();const prior=state.mediaHistory.pop();
    if(!prior)return {ok:false,error:'No prior board is saved.'};
    if(prior.view!==state.view)return {ok:false,error:'The lesson has changed since this media opened.'};
    state.overlay=prior.overlay?.format==='teacher_media'?{...prior.overlay,generation:state.mediaGeneration,typedQuestion:''}:prior.overlay;
    state.mediaReceipt=null;state.mediaConfirmed=false;state.mediaStart=performance.now();
    state.mediaExplanation=prior.explanation;state.status='';publish();
    queueMicrotask(()=>{
      const el=document.getElementById('unit-board');
      if(el)for(const field of prior.fields){const x=[...el.querySelectorAll('input,textarea,select')][field.index];if(x&&x.name===field.name){x.value=field.value;if('checked' in x)x.checked=field.checked}}
      window.scrollTo(0,prior.scroll);
    });
    return {ok:true,restored:true};
  }
  function activateMedia(){
    const explanation=document.querySelector('[data-teacher-media] [data-media-explanation]');
    if(explanation&&state.mediaExplanation)explanation.textContent=state.mediaExplanation;
    const markHost=activeMarkHost(boardRoot());
    if(markHost&&!markHost.querySelector('.board-mark-layer'))markHost.insertAdjacentHTML('beforeend',markSvg(state.marks));
    activateTeacherMedia(document,{onReceipt:async(key,kind,figure)=>{
      const current=state,overlay=current.overlay;
      if(overlay?.format!=='teacher_media'||overlay.item.key!==key||overlay.generation!==current.mediaGeneration)return;
      overlay.displayState=kind==='link'?'source_link':kind;
      if(kind==='playing'){current.mediaPlaybackMs=Math.round(performance.now()-current.mediaStart);mediaMetric('playing',current.mediaPlaybackMs);notifyBoard();return}
      notifyBoard();
      const stamp=key+'|displayed';if(current.mediaReceipt===stamp)return;current.mediaReceipt=stamp;
      current.mediaDisplayMs=Math.round(performance.now()-current.mediaStart);mediaMetric('display',current.mediaDisplayMs);
      const usable=['displayed','player_ready','frame_loaded'].includes(kind);
      current.mediaReadyResolve?.({ok:true,rendered:usable&&matchesBoard(),status:overlay.displayState,source:overlay.item.provider,key,title:overlay.item.title,evidence:overlay.item.evidence});
      current.mediaReadyResolve=null;
      if(current.mediaWaited&&window.academyLiveVoice?.isClassConnected?.())window.academyLiveVoice?.respondToBoard?.();
      try{
        const scope=getScope(),r=await request('/api/unit/lesson',{method:'POST',body:{action:'teacher_media_confirm',learner:scope.learner,session_id:scope.session_id,key,feedback:'none'},timeoutMs:8000});
        if(current!==state||current.overlay!==overlay||!r.confirmed)return;
        current.mediaConfirmed=true;
        if(overlay.typedQuestion&&!current.mediaExplained){current.mediaExplained=true;await sendQuestion(overlay.typedQuestion,{mediaKey:key,mediaOverlay:overlay})}
      }catch{if(current===state)current.mediaConfirmed=false}
    },onFailure:(key,figure)=>{
      const current=state,o=current.overlay;if(o?.format!=='teacher_media'||o.item.key!==key||o.generation!==current.mediaGeneration)return;
      const next=o.items[o.index+1];if(!next){
        current.mediaReadyResolve?.({ok:false,rendered:false,status:'media_load_failed'});
        const prior=current.mediaHistory.pop();if(prior&&prior.view===current.view)current.overlay=prior.overlay;
        current.status='The requested media could not be loaded. The previous board was kept.';publish();return
      }
      current.overlay={...o,item:next,index:o.index+1,displayState:'loading'};current.mediaReceipt=null;current.mediaConfirmed=false;publish();
    }});
  }
  function mediaMetric(stage,elapsed){try{window.dispatchEvent(new CustomEvent('academy-teacher-media-metric',{detail:{stage,elapsed_ms:elapsed}}))}catch{}}
  const mediaWords=v=>String(v||'').toLowerCase().match(/[a-z0-9]{3,}/g)?.filter(w=>!['the','and','show','about','with','for','from','online','image','photo','diagram','video','animation'].includes(w))||[];
  async function showTeacherMedia({objective_id,source='auto',kind='any'},typedQuestion=''){
    sync();const current=state;if(!current.scope)return {ok:false,error:'Classroom session required.'};
    const topic=String(objective_id||'').replace(/_/g,' ').trim().slice(0,80);
    if(!/^[a-z0-9 /()-]{2,80}$/i.test(topic))return {ok:false,error:'A short scientific topic is required.'};
    const ticket=beginBoard('media',topic),generation=++current.mediaGeneration,start=performance.now();
    current.status='Looking for a suitable resource.';
    const valid=()=>isCurrent(ticket,current)&&generation===current.mediaGeneration;
    const words=mediaWords(topic),local=Object.entries(UNIT_VISUALS).map(([id,v])=>({id,score:words.filter(w=>(v.title+' '+v.description+' '+id).toLowerCase().includes(w)).length})).filter(x=>words.length&&x.score===words.length).sort((a,b)=>b.score-a.score)[0];
    const registered=source==='library'&&!!UNIT_VISUALS[objective_id];
    const showLocal=id=>{
      if(!valid())return {ok:false,status:'superseded'};
      current.mediaHistory.push(snapshotMediaBoard(current,typedQuestion));
      current.overlay={format:'local_visual',visual_id:id,title:UNIT_VISUALS[id].title,description:UNIT_VISUALS[id].description};current.pdfOpening=true;current.status='';current.lastAnswer='';boardRequests.finish(ticket);publish();
      const rendered=matchesBoard()&&!!document.querySelector('#unit-board .board-visual');
      return {ok:rendered,rendered,source:'library',visual_id:id,status:rendered?'displayed':'render_unconfirmed'};
    };
    if((source==='auto'||source==='library')&&['any','image','diagram'].includes(kind)&&(local||registered))return showLocal(local?.id||objective_id);
    const task=(async()=>{
      try{
        const scope=getScope(),r=await request('/api/unit/lesson',{method:'POST',body:{action:'teacher_media_lookup',learner:scope.learner,session_id:scope.session_id,topic,source,kind},timeoutMs:16000});
        mediaMetric('lookup',Math.round(performance.now()-start));
        if(!valid())return {ok:false,status:'superseded'};
        const m=r.media;
        if(m?.source==='library'&&m.visual_id&&UNIT_VISUALS[m.visual_id])return showLocal(m.visual_id);
      if(!m?.items?.length){boardRequests.finish(ticket);current.status='No suitable resource was confirmed ('+(m?.status||'unavailable')+').';refreshStatus();return {ok:false,status:m?.status||'unavailable'}}
        let index=-1;
        for(let i=0;i<m.items.length;i++){if(await prepareTeacherMedia(m.items[i])){index=i;break}if(!valid())return {ok:false,status:'superseded'}}
        if(!valid())return {ok:false,status:'superseded'};
        if(index<0){boardRequests.finish(ticket);current.status='Matching media could not be loaded. The previous board was kept.';refreshStatus();return {ok:false,status:'media_load_failed'}}
        current.mediaHistory.push(snapshotMediaBoard(current,typedQuestion));
        current.mediaStart=start;current.mediaReceipt=null;current.mediaConfirmed=false;current.mediaExplained=false;current.mediaExplanation='';
        current.overlay={format:'teacher_media',item:m.items[index],items:m.items,index,topic,typedQuestion,generation,displayState:'loading'};
        current.status='';current.mediaWaited=false;boardRequests.finish(ticket);
        const ready=new Promise(resolve=>{current.mediaReadyResolve=resolve});publish();
        return await Promise.race([ready,new Promise(resolve=>setTimeout(()=>resolve({ok:true,status:'pending',rendered:false}),8000))]);
      }catch{if(valid()){boardRequests.finish(ticket);current.status='Media lookup is unavailable.';publish()}return {ok:false,status:'unavailable'}}
    })();
    const result=await Promise.race([task,new Promise(resolve=>setTimeout(()=>resolve({ok:true,status:'pending',rendered:false}),11000))]);
    mediaMetric('tool_return',Math.round(performance.now()-start));
    if(result.status==='pending'&&current===state)current.mediaWaited=true;
    return result;
  }
  async function mediaFeedback(feedback){
    const o=state.overlay,s=getScope();if(o?.format!=='teacher_media'||!state.mediaConfirmed||!['helpful','unhelpful'].includes(feedback))return {ok:false,error:'No confirmed media is active.'};
    try{const r=await request('/api/unit/lesson',{method:'POST',body:{action:'teacher_media_confirm',learner:s.learner,session_id:s.session_id,key:o.item.key,feedback},timeoutMs:8000});return {ok:r.confirmed===true}}catch{return {ok:false}}
  }
  // Speech interrupts playback while a requested lookup continues.
  window.addEventListener('academy-learner-speech',()=>pauseTeacherMedia());
  if(typeof MutationObserver==='function'&&document.body){
    new MutationObserver(records=>{
      if(records.some(r=>[...r.addedNodes].some(n=>n.nodeType===1&&(n.matches?.('[data-teacher-media]')||n.querySelector?.('[data-teacher-media]')))))queueMicrotask(activateMedia);
    }).observe(document.body,{childList:true,subtree:true});
  }
  async function showMedia(args){return showTeacherMedia(args)}
  async function showNotes(query){
    sync();const current=state,ticket=beginBoard('notes',query);
    current.status='Looking up curriculum notes…';refreshStatus();
    if(!current.view)return await showLibrary(query);
    const r=await post('notes_preview',{query:String(query||'').slice(0,120)}),n=r?.notes;
    if(!isCurrent(ticket,current))return {ok:false,status:'superseded'};
    if(!n||n.status!=='found')return await showLibrary(query);
    current.mediaHistory.push(snapshotMediaBoard(current));
    current.overlay={format:'notes_excerpt',notes:n};current.status='';boardRequests.finish(ticket);publish();
    const rendered=matchesBoard()&&!!document.querySelector('#unit-board [data-notes-rendered]');
    return{ok:rendered,rendered,objective_id:n.objective_id,section_title:n.section_title,anchor:n.cues[0]?.anchor};
  }
  async function findExcerpts(query){
    const r=await post('transcript_search',{query:String(query||'').slice(0,160)});
    return r?.excerpts||[];
  }
  async function saveExcerpt(source_event_id,text,requestId=crypto.randomUUID()){
    const r=await post('transcript_resolve',{event_id:source_event_id}),source=r?.excerpt;
    if(!source)return{ok:false,error:'The explanation could not be linked to this session.'};
    return await notebookAction({action:'save',text,source},{origin:'vox_assisted',requestId});
  }
  async function practiceIntent(message){
    const s=getScope(),operation_id=crypto.randomUUID();
    state.busy=true;state.status='Interpreting the practice request…';
    let r;
    try{r=await request('/api/ai-text/practice-intent',{method:'POST',body:{learner:s.learner,session_id:s.session_id,operation_id,message},timeoutMs:22000})}
    catch(e){state.status=e.message;return null}finally{state.busy=false}
    if(r.status!=='COMPLETED'||typeof r.result?.text!=='string'){state.status='Practice interpretation was not confirmed.';return null}
    let intent;try{intent=JSON.parse(r.result.text)}catch{state.status='Practice request could not be interpreted.';return null}
    if(intent.action==='return')return await navigateRelative('resume');
    if(['hint','explain'].includes(intent.action))return await problemHelp(intent.action,intent.problem_index);
    if(intent.action!=='generate'||!intent.objective_id){state.status='Please name the curriculum topic and type of practice.';return null}
    const catalog=await catalogForObjective(intent.objective_id);if(!catalog){state.status='That objective is unavailable.';return null}
    return await generatePractice({...intent,topic:catalog.topic});
  }
  async function catalogForObjective(id){
    const r=await catalog('');if(!r)return null;
    for(const l of r.catalog.lessons)for(const s of l.sections)if(s.objective_id===id)return s;
    return null;
  }
  async function getContext(kind){const r=await post('context',{kind});return r?.context||null}
  async function catalog(query=''){const r=await post('catalog',{query:String(query).slice(0,120)});return r?{catalog:r.catalog,position:r.position,displayed:r.displayed,mode:r.mode,progress:r.progress}:null}
  function voiceCatalog(result){
    if(!result||result.catalog.matches)return result;
    return {...result,catalog:{lessons:result.catalog.lessons.map(l=>({lesson_id:l.lesson_id,revision:l.revision,title:l.title,number:l.number,entry_anchor:l.entry_anchor,
      sections:l.sections.map(s=>({section_index:s.section_index,title:s.title,objective_id:s.objective_id,cues:s.cues.map(q=>({cue_index:q.cue_index,label:q.label}))}))}))}};
  }
  async function preview(target){const r=await post('preview',{target});return r?.preview||null}
  async function navigateTo(mode,target){
    sync();if(!state.view)return null;
    boardRequests.invalidate();
    const r=await post('navigate_to',{mode,target:target||state.view.anchor,expected_version:state.view.version,expected_scope:state.view.teacher_scope});
    return r?.view||null;
  }
  async function browse(query=''){
    const result=await catalog(query);if(!result)return;
    state.overlay={format:'catalog',catalog:result.catalog,progress:result.progress,query};publish();
  }
  async function previewBoard(target){
    const p=await preview(target);if(!p)return;
    state.overlay={format:'preview',preview:p};publish();
  }
  function showDiagram(id){
    sync();const d=CLASSROOM_DIAGRAMS[id];if(!state.view||!d)return null;
    state.overlay={format:'diagram',diagram_id:id,title:d.title,description:d.description};publish();return board();
  }
  async function checkAnswer(problem_id,value,unit,{operationId=null,respond=true}={}){
    sync();if(!state.view||!Number.isFinite(value)||value<0)return null;
    const k=JSON.stringify([problem_id,value,unit]);
    if(!state.operations.has(k))state.operations.set(k,operationId||crypto.randomUUID());
    const r=await post('answer',{problem_id,value,unit,operation_id:state.operations.get(k)},respond);
    return r?{result:r.result,medulla:r.medulla,anchor:r.view?.anchor,version:r.view?.version}:null;
  }
  async function notebookAction(args,{origin='vox_assisted',requestId=crypto.randomUUID()}={}){
    sync();const current=state,v=current.view,s=getScope();
    if(!v||current.busy||!['show','review','save','edit'].includes(args?.action))return{ok:false,error:'Notebook unavailable.'};
    const {action}=args,anchor=args.source?.anchor||{...v.anchor,objective_id:v.objective},lesson={lesson_id:anchor.lesson_id,revision:anchor.revision};
    let operation,payload;
    if(action==='show'){operation='notebook.search';payload={...lesson,query:String(args.query||'').slice(0,120)}}
    if(action==='review'){operation='unit.evidence.get';payload={...lesson,objective_id:args.query==='current'?v.objective:''}}
    if(action==='save'){operation='notebook.save';payload={note_id:requestId,anchor,text:String(args.text||'').trim(),provenance:origin,...(args.source?{source_event_id:args.source.event_id}:{})}}
    if(action==='edit'){operation='notebook.edit';payload={note_id:args.note_id,expected_revision:args.expected_revision,text:String(args.text||'').trim(),provenance:origin}}
    const fingerprint=JSON.stringify([operation,action==='save'?{...payload,note_id:null}:payload]),write=['save','edit'].includes(action);
    if(write&&current.operations.has(fingerprint))requestId=current.operations.get(fingerprint);
    if(action==='save')payload.note_id=requestId;
    if(write)current.operations.set(fingerprint,requestId);
    current.busy=true;current.status='';
    try{
      const r=await request('/api/medulla/notebook',{method:'POST',body:{operation,request_id:'nb_'+requestId.replaceAll('-',''),learner:s.learner,session_id:s.session_id,payload},timeoutMs:18000});
      if(current!==state)return{ok:false,error:'Lesson changed.'};
      if(r.status!=='completed'||r.result?.ok!==true){
        current.status=write?'Notebook save unconfirmed. Retry the same change.':'Notebook retrieval is unconfirmed.';
        return{ok:false,status:r.status,error:r.result?.error_code||current.status};
      }
      if(write&&r.result.saved!==true){current.status='Notebook save was not confirmed.';return{ok:false,error:current.status}}
      if(write)current.operations.delete(fingerprint);
      let outline=null;
      if(action!=='review'){
        try{const o=await request('/api/unit/lesson',{method:'POST',body:{action:'notebook_outline',learner:s.learner,session_id:s.session_id,...lesson},timeoutMs:18000});outline=o.outline}catch{}
      }
      current.overlay=action==='review'?{format:'review',evidence:r.result.evidence||[]}:
        {format:'notebook',outline,lesson,query:String(args.query||''),notes:write?[r.result.note]:(r.result.notes||[]),next_cursor:write?'':r.result.next_cursor||''};
      current.editing=null;current.status=write?'Personal note saved to Medulla.':'';
      publish();return{ok:true,...r.result};
    }catch(e){if(current===state)current.status=write?'Notebook save unconfirmed. Retry the same change.':e.message;return{ok:false,error:current.status}}
    finally{current.busy=false;const el=document.getElementById('unit-board');if(el)el.outerHTML=panel()}
  }
  async function moreNotes(){
    sync();const current=state,a=current.overlay,s=getScope();
    if(current.busy||a?.format!=='notebook'||!a.next_cursor||!a.lesson)return;
    current.busy=true;
    try{
      const r=await request('/api/medulla/notebook',{method:'POST',body:{operation:'notebook.search',request_id:'nb_'+crypto.randomUUID().replaceAll('-',''),learner:s.learner,session_id:s.session_id,payload:{...a.lesson,query:a.query||'',cursor:a.next_cursor}},timeoutMs:18000});
      if(current!==state)return;
      if(r.status!=='completed'||r.result?.ok!==true){current.status='More annotations could not be loaded.';return}
      const byId=new Map([...a.notes,...(r.result.notes||[])].map(n=>[n.note_id,n]));
      a.notes=[...byId.values()];a.next_cursor=r.result.next_cursor||'';current.status='';publish();
    }catch{if(current===state)current.status='More annotations could not be loaded.'}
    finally{current.busy=false;const el=document.getElementById('unit-board');if(el)el.outerHTML=panel()}
  }
  async function learningAction({action,kind,learner,version=0,heading=''}={}){
    if(!editablePilot)return {ok:false,status:'pilot_disabled'};
    if(action==='open'){
      if(!['notes','lab'].includes(kind)||!['alpha','beta'].includes(learner)||!Number.isInteger(version)||version<0||version>100)
        return {ok:false,status:'invalid_request'};
      return {ok:await openLearning(kind,learner,version||null)};
    }
    if(state.overlay?.format!=='learning_document')return {ok:false,status:'open_a_private_copy_first'};
    if(action==='explain'&&typeof heading==='string'&&heading.length<=160)return learning.explain(heading);
    if(action==='practice'&&typeof heading==='string'&&heading.length<=160)return learning.practice(heading);
    if(action==='return')return learning.returnFromPractice();
    return {ok:false,status:'invalid_request'};
  }
  async function typed(message){
    sync();const v=state.view;if(!state.scope||!message.trim())return;
      if(editablePilot){
        const t=message.trim();
        const open=t.match(/^open (?:editable |my |latest )?(?:biology )?(notes|lab|labs)(?: as (alpha|beta))?(?: v(\d+))?[.!]?$/i)
          ||t.match(/^my (notes|labs)(?: as (alpha|beta))?[.!]?$/i);
        if(open&&(open[2]||learning.context())){
          const previous=learning.context(),kind=open[1].toLowerCase()==='notes'?'notes':'lab';
          const learner=open[2]?.toLowerCase()||previous?.learner;
          if(!learner){state.status='Choose pilot learner alpha or beta.';refreshStatus();return}
          const ok=await openLearning(kind,learner,open[3]?Number(open[3]):null);
          if(!ok){state.status='The private copy could not be opened. Check the save status.';refreshStatus()}return;
        }
        if(state.overlay?.format==='learning_document'&&params.get('deviceCandidate')==='1'){
          const command=await learning.practiceCommand(t);
          if(command)return command;
        }
        const practice=t.match(/^practice (?:under |the )?(?:heading )?["\u201c](.+?)["\u201d][.!]?$/i);
        if(practice&&state.overlay?.format==='learning_document')return learning.practice(practice[1]);
        if(/^(?:return to (?:my |the )?(?:notes|document)|back to (?:my |the )?document)[.!]?$/i.test(t)){
          const result=learning.returnFromPractice();if(result.ok)return result;
        }
        const explain=t.match(/^(?:mr\.? vox[, ]+|vox[, ]+)?(?:insert|add) (?:an? )?explanation under (?:the )?(?:heading )?["“](.+?)["”][.!]?$/i);
        if(explain&&state.overlay?.format==='learning_document'){
          const r=await learning.explain(explain[1]);if(!r.ok){state.status='Vox edit: '+r.status+'.';refreshStatus()}return r;
        }
        if(state.overlay?.format==='learning_document'&&!await learning.flush()){
          state.status='Save unconfirmed. Retry save before leaving this copy.';refreshStatus();return;
        }
      }
    const course=await courseCommand(message.trim());
    if(course){if(!course.ok){state.status='Course: '+course.status+'.';refreshStatus()}return course}
    const boardCommand=parseWhiteboardCommand(message);
    if(boardCommand){
      const result=boardCommand.type==='view'?setBoardView(boardCommand.args):boardCommand.type==='text'?highlightBoard(boardCommand.args):markBoard(boardCommand.args);
      state.status=result.ok?'':'That whiteboard action is unavailable on the current source.';
      refreshStatus();return result;
    }
    if(state.busy&&!/^(?:please )?(?:show|find|open|display|play|go back|return to|resume)/i.test(message.trim()))return sendQuestion(message.trim());
    const query=message.trim().match(/^(?:please )?(?:search|browse|find|check|show)(?: the| my)? (?:curriculum )?library(?: for| about| on)?[ :]+(.+)/i);
    if(query)return await showLibrary(query[1]);
    if(!v&&/^(resume|continue)( my| the)?( last| previous)?( lesson| class)?[.!]?$/i.test(message.trim())){
      if(state.path)return ensureOpen();
      state.status='No saved position confirmed. What would you like to study?';return;
    }
     const t=message.trim(),lower=t.toLowerCase();
    const docCommand=t.match(/^(?:please )?(go to|open|show|read|quietly read) (?:the )?((?:last|next|previous) (?:page|slide)|(?:page|slide) \d+)[.!]?$/i);
    if(docCommand){
      const display=!/^quietly read/i.test(t),r=await readDocument(docCommand[2],display);
      if(!r.ok)state.status='Document request: '+r.status+'.';
      else if(!display)state.status='Document read privately.';
      refreshStatus();return r;
    }
    if(/\bprepare\b/i.test(t)&&/\b(?:quietly|draft|problems?|questions?|examples?|solutions?|lab|notes|warm-up)\b/i.test(t)){
      const r=await prepareQuietDraft(t);state.status=r.ok?'Draft prepared privately.':'Draft: '+r.status+'.';refreshStatus();return r;
    }
    const single=t.match(/^(?:show|display) (?:draft )?(?:problem|question) (\d+)(?: from (?:the )?draft)?[.!]?$/i);
    if(single&&state.material){
      const problemText=extractDraftProblem(state.material.content,Number(single[1]));
      if(!problemText){state.status='That draft does not have a uniquely numbered problem at that position.';refreshStatus();return {ok:false,status:'problem_unavailable'}}
      return await workspaceAction({action:'show',problemText,problemIndex:Number(single[1])});
    }
    const reopen=t.match(/^(?:reopen|find|show) (?:saved )?(?:teaching material|draft|warm-up) (?:called |named |about |on )?(.+?)[.!]?$/i);
    if(reopen){const r=await workspaceAction({action:'reopen',target:reopen[1]});if(r.ok)await workspaceAction({action:'show'});else{state.status='Teaching material: '+r.status+'.';refreshStatus()}return r}
    if(/^(?:cancel|stop) (?:the )?(?:draft|preparation|background work)[.!]?$/i.test(t)){state.draftGeneration=(state.draftGeneration||0)+1;state.workspaceGeneration=(state.workspaceGeneration||0)+1;state.status='Draft canceled.';refreshStatus();return}
    if(/^(?:show|display) (?:the )?answer key[.!]?$/i.test(t)&&state.material)return await workspaceAction({action:'show_answers'});
    const editProblem=t.match(/^revise (?:draft )?problem (\d+)\s*:\s*(.+)$/i);
    if(editProblem&&state.material){
      const old=state.material.content,part=extractDraftProblem(old,Number(editProblem[1]));
      if(!part){state.status='That problem cannot be revised safely.';refreshStatus();return {ok:false,status:'problem_unavailable'}}
      const prefix=part.match(/^(?:\*\*)?(?:\d+[.)]|(?:question|problem)\s+\d+[:.)-])(?:\*\*)?\s+/i)?.[0]||'';
      const content=old.replace(part,prefix+editProblem[2]);
      if(content.length>6000){state.status='The revised draft is too long.';refreshStatus();return {ok:false,status:'draft_too_long'}}
      const r=await workspaceAction({action:'revise',content,answer_key:''});
      if(r.ok&&state.overlay?.format==='teaching_material'&&state.overlay.problemIndex===Number(editProblem[1])){state.overlay.problemText=extractDraftProblem(content,Number(editProblem[1]));publish()}
      state.status=r.ok?'Draft revision saved. Review the answer key.':'Draft: '+r.status+'.';refreshStatus();return r;
    }
    const reviseKey=t.match(/^revise (?:the )?answer key\s*:\s*(.+)$/i);
    if(reviseKey&&state.material){const r=await workspaceAction({action:'revise',answer_key:reviseKey[1]});state.status=r.ok?'Answer key revision saved.':'Draft: '+r.status+'.';refreshStatus();return r}
    const revise=t.match(/^revise (?:the |this )?draft\s*:\s*(.+)$/i);
    if(revise&&state.material)return await workspaceAction({action:'revise',content:revise[1],answer_key:''});
    const addUnder=t.match(/^add (?:the |this )?(?:draft|material) under (.+?)[.!]?$/i);
    if(addUnder&&state.material)return await workspaceAction({action:'add',target:addUnder[1]});
    const saveNamed=t.match(/^save (?:the |this )?(?:draft|material) as (.+?)[.!]?$/i);
    if(saveNamed&&state.material)return await workspaceAction({action:'save',title:saveNamed[1]});
    const ws=t.match(/^(?:please )?(show|add|save|undo|discard|restore|copy|bring back)(?: (?:the |my |that |this )?(?:draft|material|problem|problems|teaching copy))?[.!]?$/i);
    if(ws&&state.material){
      const action=({'bring back':'restore'})[ws[1].toLowerCase()]||ws[1].toLowerCase(),r=await workspaceAction({action});
      if(!r.ok){state.status='Teaching material: '+r.status+'.';refreshStatus()}return r;
    }
    const sourceRequest=t.match(/^(?:show|display|read)(?: me)? (?:the )?(?:curriculum |lesson )?notes (?:on|for|about) (.+?)[.!]?$/i);
    if(/^(?:go back|return to (?:the )?(?:previous|prior|lesson|board|whiteboard|lab|notes)(?: step| view)?|resume (?:the )?lesson)[.!]?$/i.test(t)&&state.mediaHistory.length)return returnFromMedia();
    const mediaRequest=t.match(/^(?:please )?(?:show|find|open|display|play)(?: me)? (?:an? |the )?(?:(?:online|web|local|saved|remembered) )?(animation|video|diagram|picture|image|photo|micrograph|simulation|research figure|paper|publication)(?:\s+(?:of|about|on|for))?\s+(.+?)[.!?]?$/i);
    if(mediaRequest){
      const noun=mediaRequest[1].toLowerCase(),topic=mediaRequest[2].replace(/\s+(?:functioning|working)[.!?]?$/i,'').replace(/[^a-z0-9 /()-]/gi,' ').trim().slice(0,80);
      const kind=['animation','video'].includes(noun)?'video':['photo','micrograph'].includes(noun)?'photo':noun==='diagram'?'diagram':noun==='simulation'?'interactive':['research figure','paper','publication'].includes(noun)?'research':'image';
      const source=/\b(saved|remembered)\b/i.test(t)?'saved':/\b(online|web)\b/i.test(t)?'online':/\b(local|library)\b/i.test(t)?'library':'auto';
      return await showTeacherMedia({objective_id:topic,source,kind},t);
    }
    if(/^(?:that (?:was|is) |it (?:was|is) )?(helpful|unhelpful)[.!]?$/i.test(t)&&state.overlay?.format==='teacher_media')return mediaFeedback(/unhelpful/i.test(t)?'unhelpful':'helpful');
    if(sourceRequest)return await showNotes(sourceRequest[1]);
    const labRequest=t.match(/^(?:please )?(?:show|display|open|read)(?: me)? (?:the |a )?(.+?) (lab(?:oratory)?(?: activity)?|worksheet|handout)[.!?]?$/i);
    if(labRequest)return await showLibrary((labRequest[1]+' '+labRequest[2]).replace(/[^a-z0-9 /-]/gi,' ').trim().slice(0,80));
    if(/^(?:what(?:'s| is) (?:currently )?on (?:the )?(?:whiteboard|board)|(?:read|describe|explain)(?: me)? (?:the )?(?:current |visible )?(?:whiteboard|board|screen))[.!?]?$/i.test(t)){
      const r=readBoard();state.lastAnswer=r.rendered?(r.board.title+(r.board.section?' · '+r.board.section:'')+(r.board.text?'\n'+r.board.text:'')):'The current board could not be confirmed.';refreshStatus();return r;
    }
    const earlyNotes=t.match(/^(?:show|display|open|read)(?: me)? (?:the )?(?:curriculum |lesson )?notes (?:on|for|about) (.+?)[.!]?$/i);
    if(earlyNotes)return await showNotes(earlyNotes[1]);
    if(window.academyLiveVoice?.isClassConnected?.()){
      state.status=window.academyLiveVoice.sendText(message)?'Message sent to Mr. Vox.':'Voice is busy. Your message was not sent.';return;
    }
    if(!v)return sendQuestion(t);
    const notesRequest=t.match(/^(?:show|display|open|read)(?: me)? (?:the )?(?:curriculum |lesson )?notes (?:on|for|about) (.+?)[.!]?$/i);
    if(notesRequest)return await showNotes(notesRequest[1]);
    const libraryRequest=t.match(/^(?:please )?(?:find|search|browse|check|show)(?: the| my)? (?:curriculum )?library(?: for| about| on)?[ :]+(.+?)[.!?]?$/i);
    if(libraryRequest){const query=libraryRequest[1],found=await catalog(query);if(found){state.overlay={format:'catalog',catalog:found.catalog,query};publish()}return}
    const saveEarlier=t.match(/^(?:save|remember) (?:your|the|that) (?:earlier )?explanation(?: (?:of|about|on))? (.+?)[.!]?$/i);
    if(saveEarlier){
      const matches=await findExcerpts(saveEarlier[1]);
      if(matches.length!==1){state.status='Please specify which earlier explanation to save.';publish();return}
      return await saveExcerpt(matches[0].event_id,matches[0].text.slice(0,1000));
    }
    if(/\b(diagram|picture|image|photo|video|visual)\b/.test(lower)&&/\b(show|find|open|display|see|give|online)\b/.test(lower)){
      const kind=/\bvideo\b/.test(lower)?'video':'image',source=/\b(online|web|video|picture|photo)\b/.test(lower)?'online':'library';
      const match=t.match(/\b(?:of|for|about|on)\s+(.+?)[.!]?$/i),query=match?.[1]?.replace(/^(the|a|an)\s+/i,'');
      let objective_id=v.objective;
      if(query){const r=await catalog(query),ids=[...new Set((r?.catalog?.matches||[]).map(x=>x.objective_id))];if(ids.length!==1){state.status='Please name a specific curriculum section for the visual.';return}objective_id=ids[0]}
      return await showMedia({objective_id,source,kind});
    }
    if(/^(?:explain|hint|give me (?:a )?hint|help with)(?:\s+(?:this|the|one|problem|question|[1-5]|first|second|third|fourth|fifth))*[.!]?$/.test(lower)){
      const words=['first','second','third','fourth','fifth'],found=words.findIndex(x=>lower.includes(x)),n=lower.match(/\b[1-5]\b/);
      return await problemHelp(/explain/.test(lower)?'explain':'hint',found>=0?found+1:n?Number(n[0]):1);
    }
    if(/^(go back to|return to|resume)( the)? (lecture|lesson|notes)[.!]?$/.test(lower))return await navigateRelative('resume');
    if(/\b(another|more|harder|easier)\b/.test(lower)&&state.lastPractice){
      const last=state.lastPractice,number=lower.match(/\b(one|two|three|four|five|[1-5])\b/),counts={one:1,two:2,three:3,four:4,five:5};
      return await generatePractice({...last,count:number?(counts[number[0]]||Number(number[0])):1,
        difficulty:/harder/.test(lower)?'challenge':/easier/.test(lower)?'foundation':last.difficulty});
    }
    if(/\b(practice|problem|problems|exercise|exercises|worked example|coefficient|coefficients|balance|balancing)\b/.test(lower)&&
      /\b(give|make|show|generate|want|need|practice|example|problem|exercise)\b/.test(lower))return await practiceIntent(t);
    if(/^(show|open|read)( my)?( stoichiometry| personal)? notes[.!]?$/.test(lower))return await notebookAction({action:'show',query:''},{origin:'learner_typed'});
    if(/^(return|go back|resume)( to)? (where (we|i) (were|was)|(?:the )?(?:saved |original )?(?:position|lesson|place|cue))[.!]?$/.test(lower))return await navigateTo('return');
    const destination=t.match(/^(jump to|go back to|back to|go to|move to|review|show|preview)\s+(.+?)[.!]?$/i);
    if(destination){
      const verb=destination[1].toLowerCase(),query=destination[2].replace(/^(the|a)\s+/i,'').replace(/\s+(section|unit|lesson)$/i,'');
      const found=await catalog(query),matches=found?.catalog?.matches||[];
      const named=found?.catalog?.lessons?.filter(l=>query.toLowerCase()===l.title.toLowerCase()||query.toLowerCase()==='unit '+l.number||query.toLowerCase()==='lesson '+l.number)||[];
      if(named.length===1){
        const l=named[0],p=found.progress.find(x=>x.lesson_id===l.lesson_id&&x.revision===l.revision);
        const target=p?{lesson_id:l.lesson_id,revision:l.revision,section_index:p.section_index,cue_index:p.cue_index}:l.entry_anchor;
        if(['jump to','go back to','back to','go to','move to'].includes(verb))return await navigateTo('move',target);
        if(verb==='preview')return await previewBoard(target);
        return await navigateTo('review',target);
      }
      const sections=new Set(matches.map(m=>m.lesson_id+'|'+m.revision+'|'+m.anchor.section_index));
      if(matches.length&&sections.size===1){
        const target=matches[0].anchor;
        if(['jump to','go back to','back to','go to','move to'].includes(verb))return await navigateTo('move',target);
        if(verb==='review'||verb==='show')return await navigateTo('review',target);
        return await previewBoard(target);
      }
      if(found){state.overlay={format:'catalog',catalog:found.catalog,query};publish()}return;
    }
    if(/^(continue|next)( lesson| cue)?[.!]?$/.test(lower))return await navigateRelative('next');
    if(/^(previous|back)( lesson| cue)?[.!]?$/.test(lower))return await navigateRelative('previous');
    if(/^(pause|resume)( lesson)?[.!]?$/.test(lower))return await navigateRelative(lower.startsWith('pause')?'pause':'resume');
    if(/^(show|open|read)( my)?( stoichiometry| personal)? notes[.!]?$/.test(lower))return await notebookAction({action:'show',query:''},{origin:'learner_typed'});
    if(/struggl|checked evidence|what.*missed/.test(lower))return await notebookAction({action:'review',query:''},{origin:'learner_typed'});
    if(/^(save|remember)( this)?( note)?\s*[:\-]/i.test(t))return await notebookAction({action:'save',text:t.replace(/^(save|remember)( this)?( note)?\s*[:\-]\s*/i,'')},{origin:'learner_typed'});
    if(/another example|give.*example/.test(lower))return await practiceIntent(t);
    return sendQuestion(t);
  }
  async function sendQuestion(t,{mediaKey=null,mediaOverlay=null}={}){
    const current=state,generation=current.mediaGeneration;
    if(!mediaOverlay&&current.overlay?.format==='teacher_media')current.mediaHistory.push(snapshotMediaBoard(current,t));
    if(current.pendingText){
      current.queuedQuestion={t,mediaKey,mediaOverlay,generation};
      current.status='The earlier response is finishing. Your latest question is queued.';
      return;
    }
    const s=getScope(),body={learner:s.learner,session_id:s.session_id,operation_id:crypto.randomUUID(),message:t,
      board_context:aiBoard(),...(mediaKey?{media_key:mediaKey}:{})};
    current.pendingText=body;current.busy=true;
    try{
      const r=await request('/api/ai-text/send',{method:'POST',body,timeoutMs:45000});
      sync();if(state!==current)return;
      if(r.status==='COMPLETED'&&typeof r.result?.text==='string'){
        if(r.teaching_intelligence)try{window.dispatchEvent(new CustomEvent('academy-teaching-receipt',{detail:r.teaching_intelligence}))}catch{}
        current.pendingText=null;
        if(generation!==current.mediaGeneration||(mediaOverlay&&current.overlay!==mediaOverlay))return;
        if(mediaOverlay){
          current.mediaExplanation=r.result.text;const p=document.querySelector('[data-teacher-media] [data-media-explanation]');
          if(p)p.textContent=r.result.text;current.status='';return;
        }
        current.lastAnswer=r.result.text;
        current.status='';refreshStatus();
      }else if(r.status==='FAILED_DEFINITE'&&window.academyLiveVoice?.text){
        current.pendingText=null;current.status='No device response. Check the Mr. Vox panel or choose OpenAI backup.';refreshStatus();
      }else if(generation===current.mediaGeneration)current.status='Text response is unconfirmed. Check the original response.';
    }catch{if(current===state&&generation===current.mediaGeneration)current.status='Text response is unconfirmed. Check the original response.'}
    finally{
      current.busy=false;
      const q=current.queuedQuestion;
      if(q&&!current.pendingText&&current===state){
        current.queuedQuestion=null;
        if(q.generation===current.mediaGeneration&&(!q.mediaOverlay||current.overlay===q.mediaOverlay))void sendQuestion(q.t,q);
      }
    }
  }
  async function checkText(){
    if(!state.pendingText||state.busy)return;const b=state.pendingText;state.busy=true;
    try{
      const q=new URLSearchParams({learner:b.learner,session_id:b.session_id,operation_id:b.operation_id});
      const r=await request('/api/ai-text/result?'+q);
      if(r.status==='COMPLETED'&&typeof r.result?.text==='string'){
        if(b.media_key){if(state.overlay?.format==='teacher_media'&&state.overlay.item.key===b.media_key){state.mediaExplanation=r.result.text;const p=document.querySelector('[data-teacher-media] [data-media-explanation]');if(p)p.textContent=r.result.text}}
        else state.lastAnswer=r.result.text;
        state.pendingText=null;state.status='';refreshStatus();
      }
      else state.status='Response remains unconfirmed.';
    }catch{state.status='Response remains unconfirmed.'}finally{state.busy=false;refreshStatus()}
  }
  document.addEventListener('click',async e=>{
    const b=e.target.closest?.('[data-unit-action]');if(!b)return;e.preventDefault();sync();const action=b.dataset.unitAction;
    if(action==='biology-notes'||action==='biology-lab'){
      const learner=boardRoot()?.querySelector('[data-biology-learner]')?.value||'alpha';
        const ok=await openLearning(action==='biology-notes'?'notes':'lab',learner);
      if(!ok){state.status='The private copy could not be opened. Check the save status.';refreshStatus()}return;
    }
    if(action==='open'){state.opened=true;await post('open');return}
    if(action==='revisit'&&state.view){await post('revisit',{section_index:Number(b.dataset.section),cue_index:0,expected_version:state.view.version});return}
    if(action==='edit-note'){state.editing=b.dataset.note;publish();return}
    if(action==='select-media'){state.mediaIndex=Number(b.dataset.index);publish();return}
    if(['media-library','media-image','media-video'].includes(action)&&state.view){
      await showMedia({objective_id:state.view.objective,source:action==='media-library'?'library':'online',kind:action==='media-video'?'video':'image'});return;
    }
    if(action==='help-hint'||action==='help-explain'){const i=state.view?.activity?.problems?.findIndex(p=>p.id===b.dataset.problem);if(i>=0)await problemHelp(action==='help-hint'?'hint':'explain',i+1);return}
    if(action==='browse'){await browse();return}
    if(action==='return-saved'){await navigateTo('return');return}
    if(['preview-target','review-target','move-target'].includes(action)){
      let target;try{target=JSON.parse(b.dataset.target)}catch{return}
      if(action==='preview-target')await previewBoard(target);
      else await navigateTo(action==='review-target'?'review':'move',target);
      return;
    }
    if(action==='compose'){state.overlay={format:'compose',text:''};publish();return}
    if(action==='show-notes'){await notebookAction({action:'show',query:''},{origin:'learner_typed'});return}
    if(action==='more-notes'){await moreNotes();return}
    if(action==='review-evidence'){await notebookAction({action:'review',query:''},{origin:'learner_typed'});return}
    if(action==='sync-evidence'){await post('sync_evidence',{operation_id:state.pendingEvidence});return}
    if(action==='check-text'){await checkText();return}
    await navigateRelative(action);
  });
  document.addEventListener('submit',async e=>{
    const f=e.target;if(f.id!=='unit-message-form'&&!f.dataset.unitAnswer&&!f.dataset.unitVector&&!f.dataset.unitEdit&&!f.hasAttribute('data-unit-compose')&&!f.hasAttribute('data-curriculum-search'))return;
    e.preventDefault();sync();if(!state.scope||(!state.view&&f.id!=='unit-message-form'))return;const data=new FormData(f);
    if(f.hasAttribute('data-curriculum-search')){await browse(String(data.get('query')||''));return}
    if(f.id==='unit-message-form'){const message=String(data.get('message')||'');f.reset();await typed(message);refreshStatus();return}
    if(f.hasAttribute('data-unit-compose')){const text=String(data.get('text')||'');state.overlay.text=text;await notebookAction({action:'save',text},{origin:'learner_typed'});return}
    if(f.dataset.unitEdit){await notebookAction({action:'edit',note_id:f.dataset.unitEdit,expected_revision:Number(f.dataset.revision),text:String(data.get('text'))},{origin:'learner_typed'});return}
    if(f.dataset.unitVector){const i=state.view.activity.problems.findIndex(p=>p.id===f.dataset.unitVector);if(i>=0)await checkCoefficients(i+1,data.getAll('coef').map(Number));return}
    const value=Number(String(data.get('value')).trim()),unit=String(data.get('unit')||''),problem_id=f.dataset.unitAnswer;
    if(!Number.isFinite(value)||value<0){state.status='Enter a valid number.';publish();return}
    await checkAnswer(problem_id,value,unit);
  });
  return{panel,resumeLearning,flushLearning:()=>learning.flush(),deviceLearner:()=>{const d=learning.context();return d&&getScope().learner==='student_'+d.learner?d.learner:''},learningAction,deviceCommand:async message=>{const before=state.lastAnswer,origin=state,result=await typed(message);if(origin!==state)return null;refreshStatus();if(result?.practiceReply!==undefined)return result.practiceReply;return state.lastAnswer!==before?state.lastAnswer:null},readBoard,highlightBoard,setBoardView,markBoard,readDocument,workspaceAction,captureImage:()=>captureBoardImage(boardRoot()),recallPath,searchLibrary,readLibrary,showLibrary,hasPath:()=>{sync();return !!state.path},ensureOpen,navigateRelative,navigateTo,catalog,voiceCatalog,preview,requestPractice,generatePractice,problemHelp,checkCoefficients,showMedia,showTeacherMedia,returnFromMedia,mediaFeedback,showNotes,findExcerpts,saveExcerpt,getContext,notebookAction,showDiagram,checkAnswer,board,
    context:()=>{sync();return state.view||null},preparationScope:()=>{sync();return state.view?.teacher_scope||''}};
}
