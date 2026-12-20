import {mergeLearningDraft} from './learning-merge.mjs?build=teaching-candidate-r7';
import {selectLearningSection} from './device-trial.mjs?build=teaching-candidate-r7';
// Shared editor for the isolated Biology pilot. The learner token stays in memory.
const ORIGIN='https://mr-vox-academy.candychina16.chatgpt.site';
const run=text=>[{text,bold:false,italic:false,underline:false,script:'normal'}];
const plain=b=>(b.runs||[]).map(r=>r.text).join('');
const clone=x=>structuredClone(x);
export function createLearningDocument({ownerCall,escape:esc,changed,contextChanged,useDevice,getBoardView,simulateVox=false}){
  let doc=null,token='',timer=null,saving=null,dirty=false,epoch=0,pending=null,undo=[],drawing=false,stroke=null,message='',busy=false,preview=null,practiceState=null,practicePosition=null,practiceDrafts=new Map(),base=null,conflict=false,storageWarning=false;
  let chosenHeading='',practicePending=null;
  const root=()=>document.querySelector('[data-learning-document]');
  const status=s=>{message=s;const el=root()?.querySelector('[data-learning-status]');if(el)el.textContent=s};
  async function call(action,payload){
    const response=await fetch(ORIGIN+'/api/learning-document',{method:'POST',mode:'cors',credentials:'omit',cache:'no-store',
      headers:{...(new URLSearchParams(globalThis.location?.search||'').get('development')==='1'?{'X-Vox-Development':'1'}:{}),...(action==='explain'&&!useDevice?.()?{'X-Vox-Cloud-Backup':'1'}:{}),'Content-Type':'application/json',Authorization:'Bearer '+token},body:JSON.stringify({action,payload}),
      signal:AbortSignal.timeout(30000)});
    const r=await response.json();if(!response.ok)throw Error(r.status||'connection_failed');return r;
  }
  const requireOk=r=>{if(!r?.ok)throw Error(r?.status||'unconfirmed');return r};
  function runsHtml(runs){
    return runs.map(r=>'<span'+(r.bold?' style="font-weight:bold"':'')+
      (r.italic?' class="learning-italic"':'')+'>'+
      (r.underline?'<u>':'')+(r.script==='sub'?'<sub>':r.script==='sup'?'<sup>':'')+
      esc(r.text).replaceAll('\n','<br>')+(r.script==='sub'?'</sub>':r.script==='sup'?'</sup>':'')+
      (r.underline?'</u>':'')+'</span>').join('');
  }
  function inkHtml(){
    return (doc?.ink||[]).map(line=>'<polyline points="'+line.map(([x,y])=>Math.round(x*1000)+','+Math.round(y*1000)).join(' ')+
      '" fill="none" stroke="#2563eb" stroke-width="2.5" vector-effect="non-scaling-stroke" stroke-linecap="round" stroke-linejoin="round"/>').join('');
  }
  function render(){
    if(!doc)return '';
    if(practiceState)return '<section data-learning-document><p class="eyebrow">BIOLOGY - SECTION PRACTICE</p>'+
      '<p data-learning-status role="status">'+esc(message)+'</p><h3 data-board-block="0">'+esc(practiceState.title)+'</h3>'+
      '<p data-board-block="1">'+esc(practiceState.question)+'</p>'+
      '<p class="subtle">Say or type “My answer is …”, “Give me a hint”, “Another question” or “Back to notes”.</p>'+
      '<details data-practice-hint><summary>Hint</summary><p>'+esc(practiceState.hint)+'</p></details>'+
      '<details><summary>Answer and explanation</summary><p>'+esc(practiceState.answer)+'</p></details>'+
      '<label class="form-label">Private practice response on this device<textarea class="standard" data-learning-practice-response maxlength="3000">'+
      esc(practiceState.response||'')+'</textarea></label>'+
      '<div role="status" data-practice-feedback style="white-space:pre-wrap">'+esc(practiceState.feedback||'')+'</div>'+
      '<div class="form-actions"><button type="button" class="secondary" data-learning-action="coach-response">Coach my answer</button>'+
      '<button type="button" class="secondary" data-learning-action="next-practice">Another question</button>'+
      '<button type="button" class="secondary" data-learning-action="return">Back to document</button>'+
      '<button type="button" class="secondary" data-learning-action="add-question">Add question to notes</button></div>'+
      (practiceState.past?.length?'<details><summary>Earlier attempts on this device ('+practiceState.past.length+')</summary>'+
        practiceState.past.map(p=>'<article><strong>'+esc(p.question)+'</strong><p>'+esc(p.response||'Skipped')+'</p><p>'+esc(p.feedback||'')+'</p></article>').join('')+'</details>':'')+
      '<small>Last 5 attempts per section on this device. Adding a question to notes clears this section’s practice.</small></section>';
    let lastPage=null;
    const blocks=doc.blocks.map((b,index)=>{
      const page=b.page&&b.page!==lastPage?'<small class="subtle" aria-label="Original source page">Source page '+b.page+'</small>':'';
      if(b.page)lastPage=b.page;
      if(b.kind==='table')return '<table data-board-block="'+index+'" data-learning-block="'+b.id+'"><tbody>'+b.rows.map((row,i)=>'<tr>'+row.map((cell,j)=>
        '<td contenteditable="true" role="textbox" aria-label="Table row '+(i+1)+' cell '+(j+1)+'" data-learning-cell="'+i+':'+j+'">'+runsHtml(cell)+'</td>').join('')+'</tr>').join('')+'</tbody></table>';
      const listed=b.kind==='list'||b.kind==='numbered';
      const tag=b.kind==='heading'?'h'+Math.min(6,Math.max(2,b.level+1)):listed?'li':'p';
      const html='<'+tag+' data-board-block="'+index+'" data-learning-block="'+b.id+'" contenteditable="true" role="textbox" aria-label="'+b.kind+' '+b.id+'">'+runsHtml(b.runs)+'</'+tag+'>';
      const attribution=doc.attributions?.[b.id];
      if(!listed)return page+html+(attribution?'<small class="subtle" contenteditable="false">'+(attribution==='fixture'?'Simulated Vox':attribution==='device'?'Device-generated Vox draft':'Vox draft')+'</small>':'');
      const numbered=b.kind==='numbered',listTag=numbered?'ol':'ul';
      let n=1;for(let i=index-1;i>=0&&doc.blocks[i].kind===b.kind;i--)n++;
      return page+'<'+listTag+(numbered?' start="'+n+'"':'')+' style="margin-left:'+(b.level*.65)+'rem">'+html+'</'+listTag+'>';
    }).join('');
    return '<section data-learning-document><p class="eyebrow">BIOLOGY · '+esc(doc.kind==='notes'?'MY NOTES':'LABS')+
      ' · '+esc(doc.learner)+' · V'+doc.base_version+'</p><p data-learning-status role="status">'+esc(message)+'</p>'+
      '<div class="form-actions"><button type="button" class="secondary" data-learning-action="draw">'+(drawing?'Finish drawing':'Draw')+
      '</button><button type="button" class="secondary" data-learning-action="undo">Undo</button>'+
      ['bold','italic','underline','subscript','superscript'].map(command=>'<button type="button" class="secondary" data-learning-format="'+command+'">'+command+'</button>').join('')+
      '<button type="button" class="secondary" data-learning-action="retry">Retry save</button>'+
      (conflict?'<button type="button" class="secondary" data-learning-action="reconcile">Review latest changes</button>'+
      '<button type="button" class="secondary" data-learning-action="export">Download draft</button>'+
      '<button type="button" class="secondary" data-learning-action="discard">Use saved copy</button>':'')+
      '<label class="form-label">Practice section <select data-learning-heading>'+doc.blocks.filter(b=>b.kind==='heading').map(b=>
        '<option value="'+b.id+'">'+esc(plain(b))+'</option>').join('')+'</select></label>'+
      '<button type="button" class="secondary" data-learning-action="explain">Ask Vox to explain</button>'+
      '<button type="button" class="secondary" data-learning-action="practice">Practice section</button><small>Or say “Quiz me on this section”.</small>'+
      (doc.latest_version>doc.base_version?'<button type="button" class="secondary" data-learning-action="review">Review latest version</button>':'')+
      (preview?'<button type="button" class="secondary" data-learning-action="upgrade">Confirm upgrade to V'+preview.version+'</button>':'')+
      '</div><div class="learning-paper'+(drawing?' drawing':'')+'" data-learning-paper>'+
      blocks+'<svg class="learning-ink" data-learning-ink viewBox="0 0 1000 1000" preserveAspectRatio="none" aria-label="Document ink">'+inkHtml()+'</svg></div>'+
      (preview?'<details open><summary>Review master V'+preview.version+'</summary>'+preview.blocks.map(b=>b.kind==='table'?
        '<table>'+b.rows.map(row=>'<tr>'+row.map(c=>'<td>'+runsHtml(c)+'</td>').join('')+'</tr>').join('')+'</table>':
        '<p>'+runsHtml(b.runs)+'</p>').join('')+'</details>':'')+'</section>';
  }
  function snapshot(){return doc?{blocks:clone(doc.blocks),ink:clone(doc.ink)}:null}
  const draftKey=()=>doc?.recovery_key?'vox-biology-draft:'+doc.recovery_key:'';
  const practiceKey=()=>doc?.recovery_key?'vox-biology-practice:'+doc.recovery_key:'';
  const positionKey=()=>doc?.recovery_key?'vox-biology-position:'+doc.recovery_key:'';
  let positionTimer=null;
  document.addEventListener('scroll',e=>{
    const viewport=e.target,section=root();
    if(!doc||practiceState||!section||!viewport?.matches?.('[data-board-viewport]')||!viewport.contains(section))return;
    clearTimeout(positionTimer);positionTimer=setTimeout(()=>{
      if(!doc||practiceState||!viewport.contains(root()))return;
      const top=viewport.getBoundingClientRect().top;
      const block=[...root().querySelectorAll('[data-learning-block]')].find(el=>el.getBoundingClientRect().bottom>top);
      if(block)try{localStorage.setItem(positionKey(),JSON.stringify({id:block.dataset.learningBlock,offset:block.getBoundingClientRect().top-top}))}catch{}
    },200);
  },true);
  function restorePosition(){
    const current=doc;
    try{
      const saved=JSON.parse(localStorage.getItem(positionKey())||'null');if(!saved?.id)return;
      requestAnimationFrame(()=>{
        if(doc!==current||practiceState)return;
        const section=root(),viewport=section?.closest('[data-board-viewport]');
        const block=[...(section?.querySelectorAll('[data-learning-block]')||[])].find(el=>el.dataset.learningBlock===saved.id);
        if(viewport&&block)viewport.scrollTop+=block.getBoundingClientRect().top-viewport.getBoundingClientRect().top-(Number(saved.offset)||0);
      });
    }catch{}
  }
  function savePractice(){
    const key=practiceKey();if(!key||!practiceState)return;
    practiceDrafts.set(practiceState.id,practiceState);
    try{localStorage.setItem(key,JSON.stringify([...practiceDrafts.values()].slice(-12)))}catch{status('Practice stays open here. Device storage is unavailable.')}
  }
  function restorePractice(){
    try{const saved=JSON.parse(localStorage.getItem(practiceKey())||'[]');
      for(const item of Array.isArray(saved)?saved.slice(-12):[])if(item?.id&&item?.question)practiceDrafts.set(item.id,item);
    }catch{}
  }
  function persistDraft(){
    const key=draftKey();if(!key)return;
    try{
      if(!dirty){localStorage.removeItem(key);return}
      localStorage.setItem(key,JSON.stringify({revision:doc.revision,base,document:snapshot(),actor:doc.actor||'learner',pending,conflict}));
      storageWarning=false;
    }catch{storageWarning=true}
  }
  function restoreDraft(){
    try{
      const saved=JSON.parse(localStorage.getItem(draftKey())||'null');if(!saved?.document||!saved.base)return;
      doc.blocks=clone(saved.document.blocks);doc.ink=clone(saved.document.ink);doc.actor=saved.actor;
      doc.revision=saved.revision;base=saved.base;pending=saved.pending;conflict=!!saved.conflict;
      epoch=2;if(pending)pending.epoch=JSON.stringify({blocks:pending.blocks,ink:pending.ink})===JSON.stringify(saved.document)?2:1;
      dirty=true;
      if(!pending&&saved.revision!==openedRevision)conflict=true;
      message=conflict?'A local draft needs review against the saved copy.':'Recovered an unconfirmed local draft. Saving…';
    }catch{storageWarning=true}
  }
  let openedRevision=0;
  function remember(){undo.push(snapshot());if(undo.length>40)undo.shift()}
  function mark(actor='learner'){
    if(!doc)return;dirty=true;epoch++;doc.actor=actor;persistDraft();status(storageWarning?'Local recovery unavailable. Keep this page open.':'Changes waiting to save…');
    clearTimeout(timer);timer=setTimeout(()=>void flush(),800);
  }
  async function flush(){
    clearTimeout(timer);if(saving){await saving;return dirty?flush():true}
    if(!dirty||!doc)return true;
    if(conflict){status('Another session changed this copy. Review the local draft.');return false}
    const current=doc;
    if(!pending){pending={id:crypto.randomUUID(),epoch,revision:current.revision,blocks:clone(doc.blocks),ink:clone(doc.ink),actor:doc.actor||'learner'};persistDraft()}
    const packet=pending;
    status('Saving…');
    saving=(async()=>{
      try{
        const r=await call('save',{kind:current.kind,base_version:current.base_version,expected_revision:packet.revision,
          save_id:packet.id,blocks:packet.blocks,ink:packet.ink,actor:packet.actor});
        if(!r.ok){if(r.status==='revision_conflict'){conflict=true;persistDraft();changed();status('Another session changed this copy. Review the local draft.')}else status('Save unconfirmed. Retry save.');return false}
        current.revision=r.revision;base={blocks:clone(packet.blocks),ink:clone(packet.ink)};pending=null;dirty=epoch!==packet.epoch;
        if(r.replayed&&r.current_revision>r.revision){dirty=true;conflict=true;persistDraft();changed();status('A newer saved revision needs review.');return false}
        persistDraft();
        status(dirty?'Changes waiting to save…':'Saved to your private '+current.kind+'.');contextChanged?.();return true;
      }catch{status('Save unconfirmed. Retry save.');return false}
    })();
    const ok=await saving;saving=null;
    if(ok&&dirty)return flush();return ok&&!dirty;
  }
  async function open(kind,learner,version=null,{stillCurrent=()=>true}={}){
    if(busy)return false;
    if(dirty&&!await flush())return false;
    busy=true;
    try{
      const issued=requireOk(await ownerCall('document.issue',{kind,learner}));
      if(!stillCurrent())return false;
      const old=token;token=issued.token;
      let r;try{r=requireOk(await call('open',{kind,version}))}catch(e){if(token===issued.token)token=old;throw e}
      if(!stillCurrent()){if(token===issued.token)token=old;return false}
      doc={...r,learner};practiceState=null;practicePosition=null;practiceDrafts.clear();chosenHeading='';practicePending=null;restorePractice();dirty=false;pending=null;undo=[];epoch=0;drawing=false;preview=null;conflict=false;storageWarning=false;
      openedRevision=r.revision;base=snapshot();message='Private copy opened · saved revision '+r.revision+'.';restoreDraft();
      changed();restorePosition();
      if(dirty&&!conflict)void flush();
      return true;
    }catch(e){status('Could not open the private copy ('+e.message+').');return false}
    finally{busy=false}
  }
  function readRuns(el){
    const out=[];
    function walk(node,style){
      if(node.nodeType===3){if(node.textContent)out.push({...style,text:node.textContent});return}
      if(node.nodeType!==1)return;
      const tag=node.tagName.toLowerCase(),s={...style};
      if(tag==='b'||tag==='strong'||node.style.fontWeight==='bold')s.bold=true;
      if(tag==='i'||tag==='em'||node.classList.contains('learning-italic')||node.style.fontStyle==='italic')s.italic=true;
      if(tag==='u')s.underline=true;
      if(tag==='sub'||tag==='sup')s.script=tag;
      if(tag==='br'){out.push({...s,text:'\n'});return}
      for(const child of node.childNodes)walk(child,s);
      if((tag==='div'||tag==='p')&&node!==el)out.push({...s,text:'\n'});
    }
    walk(el,{bold:false,italic:false,underline:false,script:'normal'});
    return out.length?out:run('');
  }
  let before=null;
  document.addEventListener('beforeinput',e=>{
    if(e.target.closest?.('[contenteditable=true]')&&e.target.closest('[data-learning-document]')&&!before)before=snapshot();
  });
  document.addEventListener('input',e=>{
    if(e.target.matches?.('[data-learning-practice-response]')&&practiceState){
      practiceState.response=e.target.value.slice(0,3000);practiceState.feedback='';
      const feedback=root()?.querySelector('[data-practice-feedback]');if(feedback)feedback.textContent='';
      savePractice();return;
    }
    const cell=e.target.closest?.('[data-learning-cell]'),el=e.target.closest?.('[data-learning-block]');
    if(!doc||!el||!el.closest('[data-learning-document]'))return;
    const b=doc.blocks.find(x=>x.id===el.dataset.learningBlock);if(!b)return;
    if(before){undo.push(before);if(undo.length>40)undo.shift();before=null}
    if(cell){const [i,j]=cell.dataset.learningCell.split(':').map(Number);b.rows[i][j]=readRuns(cell)}
    else b.runs=readRuns(el);
    mark();
  });
  document.addEventListener('paste',e=>{
    if(!e.target.closest?.('[data-learning-document] [contenteditable=true]'))return;
    e.preventDefault();document.execCommand('insertText',false,e.clipboardData.getData('text/plain'));
  });
  document.addEventListener('change',e=>{if(e.target.matches?.('[data-learning-heading]')&&root()?.contains(e.target))chosenHeading=e.target.value});
  document.addEventListener('click',async e=>{
    const format=e.target.closest?.('[data-learning-format]')?.dataset.learningFormat;
    if(format&&['bold','italic','underline','subscript','superscript'].includes(format)){
      const selection=window.getSelection(),el=selection?.anchorNode?.parentElement?.closest('[contenteditable=true]');
      if(el&&root()?.contains(el)){document.execCommand(format,false);el.dispatchEvent(new Event('input',{bubbles:true}))}return;
    }
    const action=e.target.closest?.('[data-learning-action]')?.dataset.learningAction;if(!action||!doc)return;
    if(action==='explain'){
      const section=selectLearningSection(doc.blocks,getBoardView?.());
      const id=chosenHeading||section?.block_ids[0]||root()?.querySelector('[data-learning-heading]')?.value,target=doc.blocks.find(b=>b.id===id);
      if(target)await explain(plain(target));return;
    }
    if(action==='practice'){await practice();return}
    if(action==='coach-response'||action==='next-practice'){await continuePractice(action);return}
    if(action==='add-question'&&practicePending){status('Wait for Vox or return to the document.');return}
    if(action==='add-question'){await addPracticeQuestion();return}
    if(action==='return'){returnFromPractice();return}
    if(action==='draw'){drawing=!drawing;changed();return}
    if(action==='retry'){await flush();return}
    if(action==='undo'){
      let prev=undo.pop();
      if(!prev&&!dirty&&doc.revision>0){
        const current=doc,at=epoch;
        try{prev=requireOk(await call('snapshot',{kind:doc.kind,base_version:doc.base_version,revision:doc.revision-1}));
          if(doc!==current||epoch!==at||dirty)return;
        }catch{status('Previous revision unavailable.');return}
      }
      if(prev){doc.blocks=prev.blocks;doc.ink=prev.ink;mark('undo');changed()}return;
    }
    if(action==='reconcile'&&conflict){
      const current=doc,at=epoch;
      try{
        const latest=requireOk(await call('open',{kind:doc.kind,version:doc.base_version}));
        if(doc!==current||epoch!==at)return;
        const merged=mergeLearningDraft(base,snapshot(),latest);
        if(!merged){status('The same section changed in both copies. Download your draft and review the saved copy.');return}
        base={blocks:clone(latest.blocks),ink:clone(latest.ink)};doc.revision=latest.revision;
        doc.blocks=merged.blocks;doc.ink=merged.ink;pending=null;conflict=false;mark();changed();await flush();
      }catch{status('Could not review the saved copy. Your draft remains here.')}return;
    }
    if(action==='export'&&conflict){
      const url=URL.createObjectURL(new Blob([JSON.stringify(snapshot(),null,2)],{type:'application/json'}));
      const a=document.createElement('a');a.href=url;a.download='biology-private-draft.json';a.click();setTimeout(()=>URL.revokeObjectURL(url),1000);return;
    }
    if(action==='discard'&&conflict&&window.confirm('Discard this local draft and open the saved copy? Download the draft first if you need it.')){
      const {kind,learner,base_version,recovery_key}=doc;
      try{
        const latest=requireOk(await call('open',{kind,version:base_version}));
        localStorage.removeItem('vox-biology-draft:'+recovery_key);doc={...latest,learner};
        dirty=false;pending=null;conflict=false;undo=[];epoch++;base=snapshot();message='Saved copy reopened.';changed();
      }catch{status('Could not open the saved copy. Your draft remains here.')}return;
    }
    if(action==='review'&&doc.latest_version>doc.base_version){
      if(!await flush())return;
      try{preview=requireOk(await call('preview',{kind:doc.kind,base_version:doc.base_version}));changed()}
      catch(e){status('Review unavailable ('+e.message+').')}return;
    }
    if(action==='upgrade'&&preview){
      if(!await flush())return;
      try{
        requireOk(await call('upgrade',{kind:doc.kind,base_version:doc.base_version,expected_revision:doc.revision,version:preview.version,confirm:true}));
        await open(doc.kind,doc.learner,preview.version);
      }catch(e){status('Upgrade needs review ('+e.message+'). The previous copy remains saved.')}return;
    }
  });
  document.addEventListener('mousedown',e=>{if(e.target.closest?.('[data-learning-format]'))e.preventDefault()});
  const point=(e,svg)=>{const r=svg.getBoundingClientRect();return [Math.max(0,Math.min(1,(e.clientX-r.left)/r.width)),Math.max(0,Math.min(1,(e.clientY-r.top)/r.height))]};
  document.addEventListener('pointerdown',e=>{
    const svg=e.target.closest?.('[data-learning-ink]');if(!svg||!drawing||!doc)return;
    e.preventDefault();remember();stroke=[point(e,svg)];svg.setPointerCapture(e.pointerId);
  });
  document.addEventListener('pointermove',e=>{
    const svg=e.target.closest?.('[data-learning-ink]');if(!svg||!stroke)return;
    if(stroke.length<100)stroke.push(point(e,svg));
    const pts=stroke.map(([x,y])=>Math.round(x*1000)+','+Math.round(y*1000)).join(' ');
    svg.innerHTML=inkHtml()+'<polyline points="'+pts+'" fill="none" stroke="#2563eb" stroke-width="2.5" vector-effect="non-scaling-stroke"/>';
  });
  const end=e=>{if(!stroke||!doc)return;if(stroke.length>=2&&doc.ink.length<100){doc.ink.push(stroke);mark()}stroke=null;const svg=root()?.querySelector('[data-learning-ink]');if(svg)svg.innerHTML=inkHtml()};
  document.addEventListener('pointerup',end);document.addEventListener('pointercancel',end);
  window.addEventListener('beforeunload',e=>{if(dirty){e.preventDefault();e.returnValue=''}});
  async function practice(heading=''){
    if(!doc||practiceState||practicePending)return {ok:false,status:'document_unavailable'};
    if(!await flush())return {ok:false,status:'save_unconfirmed'};
    const view=getBoardView?.(),section=selectLearningSection(doc.blocks,view);
    const id=heading?doc.blocks.find(b=>b.kind==='heading'&&plain(b).trim().toLowerCase()===heading.trim().toLowerCase())?.id:
      chosenHeading||section?.block_ids[0]||root()?.querySelector('[data-learning-heading]')?.value;
    const index=doc.blocks.findIndex(b=>b.id===id&&b.kind==='heading'),target=doc.blocks[index];
    if(!target)return {ok:false,status:'heading_not_found'};
    const existing=practiceDrafts.get(id);
    if(existing?.revision===doc.revision){
      practicePosition=root()?.closest('[data-board-viewport]')?.scrollTop||0;practiceState=existing;
      message='Private practice restored. Your document remains saved.';changed();return {ok:true,status:'practice_open'};
    }
    if(existing?.response){status('A practice response for this section is saved on this device. Keep the section revision to reopen it.');return {ok:false,status:'prior_practice_saved'}}
    const end=doc.blocks.findIndex((b,i)=>i>index&&b.kind==='heading');
    const blocks=doc.blocks.slice(index+1,end<0?undefined:end);
    const text=b=>b.kind==='table'?b.rows.map(row=>row.map(cell=>cell.map(r=>r.text).join('')).join(' | ')).join('\n'):plain(b);
    const notes=(!chosenHeading&&!heading&&section?.heading===plain(target)?section.text:blocks.map(text).join('\n')).slice(0,1600);
    const current=doc,at=epoch,request={};practicePending=request;status('Mr. Vox is preparing a private practice question…');
    try{
      if(!window.academyLiveVoice?.practiceForSection)throw Error('Local Vox is unavailable.');
      const result=await window.academyLiveVoice.practiceForSection(plain(target),notes);
      if(doc!==current||epoch!==at||dirty||practicePending!==request)return {ok:false,status:'target_changed'};
      practicePosition=root()?.closest('[data-board-viewport]')?.scrollTop||0;
      practiceState={id,title:plain(target),revision:doc.revision,...result,response:''};savePractice();
      message='Ungraded practice. Your document remains saved.';changed();return {ok:true,status:'practice_open'};
    }catch(e){if(doc===current)status('Practice unavailable ('+e.message+').');return {ok:false,status:'practice_unavailable'}}
    finally{if(practicePending===request)practicePending=null}
  }
  // Only explicit practice requests take over the board. Other questions stay conversational.
  async function practiceCommand(input){
    if(!doc)return null;
    const current=doc;
    const t=input.trim().replace(/^(?:mr\.?\s+)?vox[,:\s]+/i,'').replace(/^(?:please|can you|could you)\s+/i,'').replace(/[.!?]+$/,'').trim();
    const start=/^(?:quiz me|practice|let['’]s practice|give me (?:a |one )?(?:practice )?(?:question|problem))(?: (?:on |from |about )?(?:this|that|the current)(?: section| passage| topic)?)?$/i.test(t);
    const next=/^(?:(?:give me |ask me )?(?:another|next|one more)(?: practice)?(?: question| problem| one)?|try another)$/i.test(t);
    const say=practiceReply=>({practiceReply:current===doc?practiceReply:''});
    if(!practiceState){
      if(!start)return null;
      if(practicePending)return say('I’m still preparing the question.');
      const opened=await practice();
      if(current!==doc)return say('');
      if(!opened.ok){if(opened.status==='heading_not_found')status('Choose a section heading before practice.');return say(message||'I could not open practice.')}
      return say(practiceState?.question||'');
    }
    const item=practiceState;
    if(/^(?:back to|return to|go back to|resume) (?:my |the )?(?:notes|document|lesson|lab)$/i.test(t)){
      returnFromPractice();return say('Back to your notes.');
    }
    if(start||/^(?:repeat|read)(?: the| that)? question$/i.test(t))return say(item.question);
    if(/^(?:(?:give me|show me|read|tell me)(?: a| the)? )?hint$/i.test(t)){
      const hint=root()?.querySelector('[data-practice-hint]');if(hint)hint.open=true;
      return say(item.hint);
    }
    const attempt=t.match(/^(?:my answer is|my response is|i think the answer is|my answer:)\s+(.+)$/i);
    if(!next&&!attempt&&!/^(?:coach|check|review|help me with) my (?:answer|response|reasoning)$/i.test(t))return null;
    if(practicePending)return say('I’m still working on the last request.');
    if(attempt){
      const response=attempt[1].trim();
      if(response.length>3000)return say('Please shorten your answer to 3,000 characters.');
      item.response=response;item.feedback='';
      const box=root()?.querySelector('[data-learning-practice-response]');
      if(box)box.value=response;
      const feedback=root()?.querySelector('[data-practice-feedback]');if(feedback)feedback.textContent='';
      savePractice();
    }
    const response=item.response;
    await continuePractice(next?'next-practice':'coach-response');
    if(doc!==current||!practiceState)return say('');
    if(next&&practiceState!==item)return say(practiceState.question);
    if(practiceState!==item||item.response!==response)return say('');
    return say(!next&&item.feedback?item.feedback:message);
  }
  async function continuePractice(action){
    if(!doc||!practiceState||practicePending)return;
    const item=practiceState,current=doc,at=epoch,reply=item.response||'',coach=action==='coach-response';
    if(coach&&!reply.trim()){status('Write your reasoning first so Vox can give you a hint.');return}
    const index=doc.blocks.findIndex(b=>b.id===item.id&&b.kind==='heading');
    if(index<0||doc.revision!==item.revision||dirty){status('Reopen your notes to refresh the section.');return}
    const lines=[];
    for(const b of doc.blocks.slice(index+1)){
      if(b.kind==='heading')break;
      lines.push(b.kind==='table'?b.rows.map(row=>row.map(cell=>cell.map(r=>r.text).join('')).join(' | ')).join(' '):plain(b));
      if(lines.join(' ').length>=1200)break;
    }
    const notes=lines.join(' ').slice(0,1200),request={};
    const valid=()=>doc===current&&practiceState===item&&practicePending===request&&epoch===at&&!dirty;
    practicePending=request;
    status(coach?'Vox is reading your reasoning…':'Vox is preparing a new question…');
    try{
      const api=window.academyLiveVoice;
      if(coach){
        const feedback=await api.coachPractice(item.title,notes,item.question,reply);
        if(!valid())return;
        if(item.response!==reply){status('Your response changed. Ask Vox again for feedback.');return}
        item.feedback=feedback;
        const box=root()?.querySelector('[data-practice-feedback]');if(box)box.textContent=feedback;
        status('Feedback from Vox · ungraded');savePractice();return;
      }
      const past=[{question:item.question,response:reply,feedback:item.feedback||''},...(item.past||[])].slice(0,5);
      const next=await api.practiceForSection(item.title,notes,past.map(p=>p.question));
      if(!valid())return;
      if(item.response!==reply){status('Your response changed. Choose Another question when ready.');return}
      const key=q=>q.toLowerCase().replace(/[^a-z0-9]+/g,'');
      if(past.some(p=>key(p.question)===key(next.question))){status('Vox repeated a question. Your work is still here. Try again.');return}
      practiceState={id:item.id,title:item.title,revision:item.revision,...next,response:'',past};
      message='New question · ungraded';savePractice();changed();
      requestAnimationFrame(()=>{if(doc===current&&practiceState?.past===past)root()?.querySelector('[data-board-block="1"]')?.scrollIntoView({block:'nearest'})});
    }catch{if(valid())status('Vox could not finish. Your current question and response are unchanged.')}
    finally{if(practicePending===request)practicePending=null}
  }
  async function addPracticeQuestion(){
    if(!doc||!practiceState)return;
    const current=doc,practice=practiceState,at=epoch;
    if(!await flush())return;
    if(practice.revision!==doc.revision){status('The section changed. Reopen the document before adding this question.');return}
    const target=doc.blocks.find(b=>b.id===practice.id&&b.kind==='heading');
    if(!target||!window.confirm('Add this question to your private notes?\n\n'+practice.question))return;
    try{
      const proposal=requireOk(await call('propose_device',{kind:doc.kind,base_version:doc.base_version,block_id:target.id,
        expected_revision:doc.revision,text:'Practice question: '+practice.question}));
      if(doc!==current||epoch!==at||dirty||practiceState!==practice)return;
      const applied=requireOk(await call('apply',{kind:doc.kind,base_version:doc.base_version,proposal_id:proposal.proposal_id}));
      if(doc!==current||epoch!==at||dirty){status('The document changed. Reopen to reconcile.');return}
      const previous=snapshot(),index=doc.blocks.findIndex(b=>b.id===target.id),id='b'+proposal.proposal_id;
      doc.blocks.splice(index+1,0,{id,kind:'paragraph',page:target.page,level:0,runs:run(proposal.text)});
      (doc.attributions??={})[id]='device';undo.push(previous);doc.revision=applied.revision;base=snapshot();
      practiceDrafts.delete(practice.id);try{localStorage.setItem(practiceKey(),JSON.stringify([...practiceDrafts.values()].slice(-12)))}catch{}
      returnFromPractice();message='Question saved to your private document.';changed();
    }catch(e){status('Question save unconfirmed ('+e.message+'). Reopen the document to review.')}
  }
  function returnFromPractice(){
    if(!doc||!practiceState)return {ok:false,status:'practice_unavailable'};
    const top=practicePosition||0;practicePending=null;practiceState=null;message='Returned to your private document.';changed();
    requestAnimationFrame(()=>{const viewport=root()?.closest('[data-board-viewport]');if(viewport)viewport.scrollTop=top});
    return {ok:true,status:'document_restored'};
  }
  async function explain(heading){
    if(!doc||practiceState)return {ok:false,status:'open_a_private_copy_first'};
    if(!await flush())return {ok:false,status:'save_unconfirmed'};
    const target=doc.blocks.find(b=>b.kind==='heading'&&plain(b).trim().toLowerCase()===heading.trim().toLowerCase());
    if(!target)return {ok:false,status:'heading_not_found'};
    const current=doc,at=epoch;status('Mr. Vox is preparing an explanation…');
    try{
      let proposal;
      if(useDevice?.()&&!simulateVox){
        const index=doc.blocks.indexOf(target);
        const notes=doc.blocks.slice(index+1,index+4).filter(b=>b.kind!=='heading').map(plain).join(' ').slice(0,1200);
        const text=await window.academyLiveVoice.explainHeading(plain(target),notes);
        if(doc!==current||epoch!==at||dirty||!useDevice())throw Error('target_changed');
        if(!text||text.length>500)throw Error('Shorter explanation needed');
        if(!window.confirm(text+'\n\nAdd this device-generated explanation to your private copy?')){
          status('Private copy unchanged.');return {ok:false,status:'cancelled'};
        }
        proposal=requireOk(await call('propose_device',{kind:doc.kind,base_version:doc.base_version,block_id:target.id,expected_revision:doc.revision,text}));
      }else proposal=requireOk(await call('explain',{kind:doc.kind,base_version:doc.base_version,block_id:target.id,expected_revision:doc.revision}));
      if(doc!==current||epoch!==at||dirty){status('The document changed. Ask Vox again to recheck the heading.');return {ok:false,status:'target_changed'}}
      const previous=snapshot(),editable=[...(root()?.querySelectorAll('[contenteditable=true]')||[])];
      editable.forEach(el=>el.contentEditable='false');
      let applied;
      try{applied=requireOk(await call('apply',{kind:doc.kind,base_version:doc.base_version,proposal_id:proposal.proposal_id}))}
      finally{editable.forEach(el=>el.contentEditable='true')}
      if(doc!==current||epoch!==at||dirty){status('The document changed. Reopen to reconcile.');return {ok:false,status:'revision_conflict'}}
      const index=doc.blocks.findIndex(b=>b.id===target.id);
      doc.blocks.splice(index+1,0,{id:'b'+proposal.proposal_id,kind:'paragraph',page:target.page,level:0,runs:run(proposal.text)});
      (doc.attributions??={})['b'+proposal.proposal_id]=proposal.device?'device':proposal.simulated?'fixture':'openai';
      undo.push(previous);doc.revision=applied.revision;base=snapshot();persistDraft();message=proposal.simulated?'Simulated Vox explanation saved to your private copy.':proposal.device?'Device-generated Vox explanation saved to your private copy.':'Mr. Vox’s explanation saved to your private copy.';changed();
      return {ok:true,status:'saved'};
    }catch(e){status('Vox edit unconfirmed ('+e.message+').');return {ok:false,status:e.message}}
  }
  function reset(){clearTimeout(timer);clearTimeout(positionTimer);if(dirty)persistDraft();token='';doc=null;dirty=false;pending=null;undo=[];drawing=false;stroke=null;preview=null;practiceState=null;practicePosition=null;practicePending=null;chosenHeading='';practiceDrafts.clear();base=null;conflict=false;epoch++}
  function sectionContext(view){
    if(!doc)return null;
    if(practiceState)return {heading:practiceState.title,block_ids:[practiceState.id],source:'practice',
      text:'Current practice question: '+practiceState.question+'\nLearner attempt: '+(practiceState.response||'').slice(0,800),unsaved:dirty};
    const section=selectLearningSection(doc.blocks,view);
    if(section)return {...section,source:'visible',unsaved:dirty};
    try{
      const saved=JSON.parse(localStorage.getItem(positionKey())||'null'),index=doc.blocks.findIndex(b=>b.id===saved?.id);
      if(index<0)return null;
      const restored=selectLearningSection(doc.blocks,{rendered:true,in_view:true,blocks:[{index}],selected_block:index});
      return restored?{...restored,source:'saved_position',unsaved:dirty}:null;
    }catch{return null}
  }
  return {open,render,explain,practice,practiceCommand,returnFromPractice,flush,reset,sectionContext,active:()=>!!doc,
    context:()=>doc?{kind:doc.kind,learner:doc.learner,base_version:doc.base_version,revision:doc.revision,
    text:doc.blocks.map(b=>b.kind==='table'?b.rows.map(row=>row.map(cell=>cell.map(r=>r.text).join('')).join(' | ')).join('\n'):plain(b)).join('\n').slice(0,3000)}:null};
}
