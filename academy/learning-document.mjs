// Shared editor for the isolated Biology pilot. The learner token stays in memory.
const ORIGIN='https://mr-vox-academy.candychina16.chatgpt.site';
const run=text=>[{text,bold:false,italic:false,underline:false,script:'normal'}];
const plain=b=>(b.runs||[]).map(r=>r.text).join('');
const clone=x=>structuredClone(x);
export function createLearningDocument({ownerCall,escape:esc,changed,contextChanged,useDevice}){
  let doc=null,token='',timer=null,saving=null,dirty=false,epoch=0,pending=null,undo=[],drawing=false,stroke=null,message='',busy=false,preview=null,metrics=null,practiceState=null,practicePosition=null,practiceDrafts=new Map();
  const root=()=>document.querySelector('[data-learning-document]');
  const status=s=>{message=s;const el=root()?.querySelector('[data-learning-status]');if(el)el.textContent=s};
  async function call(action,payload){
    const response=await fetch(ORIGIN+'/api/learning-document',{method:'POST',mode:'cors',credentials:'omit',cache:'no-store',
      headers:{...(new URLSearchParams(globalThis.location?.search||'').get('development')==='1'?{'X-Vox-Development':'1'}:{}),'Content-Type':'application/json',Authorization:'Bearer '+token},body:JSON.stringify({action,payload}),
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
      '<p data-board-block="1">Explain this section in your own words. What example or evidence supports your explanation?</p>'+
      '<label class="form-label">Practice response (this session only)<textarea class="standard" data-learning-practice-response>'+
      esc(practiceDrafts.get(practiceState.id)||'')+'</textarea></label>'+
      '<button type="button" class="secondary" data-learning-action="return">Back to document</button></section>';
    const blocks=doc.blocks.map((b,index)=>{
      if(b.kind==='table')return '<table data-board-block="'+index+'" data-learning-block="'+b.id+'"><tbody>'+b.rows.map((row,i)=>'<tr>'+row.map((cell,j)=>
        '<td contenteditable="true" role="textbox" aria-label="Table row '+(i+1)+' cell '+(j+1)+'" data-learning-cell="'+i+':'+j+'">'+runsHtml(cell)+'</td>').join('')+'</tr>').join('')+'</tbody></table>';
      const listed=b.kind==='list'||b.kind==='numbered';
      const tag=b.kind==='heading'?'h'+Math.min(6,Math.max(2,b.level+1)):listed?'li':'p';
      const html='<'+tag+' data-board-block="'+index+'" data-learning-block="'+b.id+'" contenteditable="true" role="textbox" aria-label="'+b.kind+' '+b.id+'">'+runsHtml(b.runs)+'</'+tag+'>';
      if(!listed)return html;
      const numbered=b.kind==='numbered',listTag=numbered?'ol':'ul';
      let n=1;for(let i=index-1;i>=0&&doc.blocks[i].kind===b.kind;i--)n++;
      return '<'+listTag+(numbered?' start="'+n+'"':'')+' style="margin-left:'+(b.level*.65)+'rem">'+html+'</'+listTag+'>';
    }).join('');
    return '<section data-learning-document><p class="eyebrow">BIOLOGY · '+esc(doc.kind==='notes'?'MY NOTES':'LABS')+
      ' · '+esc(doc.learner)+' · V'+doc.base_version+'</p><p data-learning-status role="status">'+esc(message)+'</p>'+(metrics?'<p class="subtle" data-learning-metrics>'+esc(metrics)+'</p>':'')+
      '<div class="form-actions"><button type="button" class="secondary" data-learning-action="draw">'+(drawing?'Finish drawing':'Draw')+
      '</button><button type="button" class="secondary" data-learning-action="undo">Undo</button>'+
      '<button type="button" class="secondary" data-learning-action="retry">Retry save</button>'+
      '<label class="form-label">Practice section <select data-learning-heading>'+doc.blocks.filter(b=>b.kind==='heading').map(b=>
        '<option value="'+b.id+'">'+esc(plain(b))+'</option>').join('')+'</select></label>'+
      '<button type="button" class="secondary" data-learning-action="practice">Practice section</button>'+
      (doc.latest_version>doc.base_version?'<button type="button" class="secondary" data-learning-action="review">Review latest version</button>':'')+
      (preview?'<button type="button" class="secondary" data-learning-action="upgrade">Confirm upgrade to V'+preview.version+'</button>':'')+
      '</div><div class="learning-paper'+(drawing?' drawing':'')+'" data-learning-paper>'+
      blocks+'<svg class="learning-ink" data-learning-ink viewBox="0 0 1000 1000" preserveAspectRatio="none" aria-label="Document ink">'+inkHtml()+'</svg></div>'+
      (preview?'<details open><summary>Review master V'+preview.version+'</summary>'+preview.blocks.map(b=>b.kind==='table'?
        '<table>'+b.rows.map(row=>'<tr>'+row.map(c=>'<td>'+runsHtml(c)+'</td>').join('')+'</tr>').join('')+'</table>':
        '<p>'+runsHtml(b.runs)+'</p>').join('')+'</details>':'')+'</section>';
  }
  function snapshot(){return doc?{blocks:clone(doc.blocks),ink:clone(doc.ink)}:null}
  function remember(){undo.push(snapshot());if(undo.length>40)undo.shift()}
  function mark(actor='learner'){
    if(!doc)return;dirty=true;epoch++;doc.actor=actor;status('Changes waiting to save…');
    clearTimeout(timer);timer=setTimeout(()=>void flush(),800);
  }
  async function flush(){
    clearTimeout(timer);if(saving){await saving;return dirty?flush():true}
    if(!dirty||!doc)return true;
    const current=doc;
    if(!pending)pending={id:crypto.randomUUID(),epoch,blocks:clone(doc.blocks),ink:clone(doc.ink),actor:doc.actor||'learner'};
    const packet=pending;
    status('Saving…');
    saving=(async()=>{
      try{
        const r=await call('save',{kind:current.kind,base_version:current.base_version,expected_revision:current.revision,
          save_id:packet.id,blocks:packet.blocks,ink:packet.ink,actor:packet.actor});
        if(!r.ok){status(r.status==='revision_conflict'?'Another session changed this copy. Your edits remain here.':'Save unconfirmed. Retry save.');return false}
        current.revision=r.revision;pending=null;dirty=epoch!==packet.epoch;
        status(dirty?'Changes waiting to save…':'Saved to your private '+current.kind+'.');contextChanged?.();return true;
      }catch{status('Save unconfirmed. Retry save.');return false}
    })();
    const ok=await saving;saving=null;
    if(ok&&dirty)return flush();return ok&&!dirty;
  }
  async function open(kind,learner,version=null){
    if(busy)return false;
    if(dirty&&!await flush())return false;
    busy=true;const started=performance.now();metrics=null;
    try{
      const issued=requireOk(await ownerCall('document.issue',{kind,learner}));
      const old=token;token=issued.token;
      let r;try{r=requireOk(await call('open',{kind,version}))}catch(e){token=old;throw e}
      doc={...r,learner};practiceState=null;practicePosition=null;practiceDrafts.clear();dirty=false;pending=null;undo=[];epoch=0;drawing=false;preview=null;message='Private copy opened · saved revision '+r.revision+'.';
      changed();
      const opened=doc;
      requestAnimationFrame(()=>{
        if(doc!==opened)return;
        const host=root(),readable=host?.querySelector('[data-learning-block]'),editable=host?.querySelector('[contenteditable=true]');
        const readableMs=readable&&readable.getBoundingClientRect().height>0?Math.round(performance.now()-started):null;
        const editableMs=editable&&editable.getBoundingClientRect().height>0?Math.round(performance.now()-started):null;
        if(readableMs!==null&&editableMs!==null){
          metrics='Open to rendered text: '+readableMs+' ms - Open to editable content: '+editableMs+' ms';
          let label=host.querySelector('[data-learning-metrics]');
          if(!label){label=document.createElement('p');label.className='subtle';label.dataset.learningMetrics='';host.querySelector('[data-learning-status]').after(label)}
          label.textContent=metrics;
        }
      });return true;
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
      practiceDrafts.set(practiceState.id,e.target.value);return;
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
  document.addEventListener('click',async e=>{
    const action=e.target.closest?.('[data-learning-action]')?.dataset.learningAction;if(!action||!doc)return;
    if(action==='practice'){await practice();return}
    if(action==='return'){returnFromPractice();return}
    if(action==='draw'){drawing=!drawing;changed();return}
    if(action==='retry'){await flush();return}
    if(action==='undo'&&undo.length){const prev=undo.pop();doc.blocks=prev.blocks;doc.ink=prev.ink;mark('undo');changed();return}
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
    if(!doc||practiceState)return {ok:false,status:'document_unavailable'};
    const selected=root()?.querySelector('[data-learning-heading]')?.value;
    const target=doc.blocks.find(b=>b.kind==='heading'&&(heading?plain(b).trim().toLowerCase()===heading.trim().toLowerCase():b.id===selected));
    if(!target)return {ok:false,status:'heading_not_found'};
    if(!await flush())return {ok:false,status:'save_unconfirmed'};
    practicePosition=root()?.closest('[data-board-viewport]')?.scrollTop||0;
    practiceState={id:target.id,title:plain(target)};message='Ungraded practice. Your document remains saved.';
    changed();return {ok:true,status:'practice_open'};
  }
  function returnFromPractice(){
    if(!doc||!practiceState)return {ok:false,status:'practice_unavailable'};
    const top=practicePosition||0;practiceState=null;message='Returned to your private document.';changed();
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
      if(useDevice?.()){
        const index=doc.blocks.indexOf(target);
        const notes=doc.blocks.slice(index+1,index+4).filter(b=>b.kind!=='heading').map(plain).join(' ').slice(0,1200);
        const text=await window.academyLiveVoice.explainHeading(plain(target),notes);
        if(doc!==current||epoch!==at||dirty||!useDevice())throw Error('target_changed');
        if(!text||text.length>500)throw Error('Shorter explanation needed');
        if(!window.confirm(text+'\n\nAdd this device-generated explanation to your private copy?')){
          status('Private copy unchanged.');return {ok:false,status:'cancelled'};
        }
        remember();
        doc.blocks.splice(index+1,0,{id:'b'+crypto.randomUUID(),kind:'paragraph',page:target.page,level:0,runs:run(text)});
        mark();changed();
        const saved=await flush();
        return {ok:saved,status:saved?'saved':'save_unconfirmed'};
      }
      const proposal=requireOk(await call('explain',{kind:doc.kind,base_version:doc.base_version,block_id:target.id,expected_revision:doc.revision}));
      if(doc!==current||epoch!==at||dirty){status('The document changed. Ask Vox again to recheck the heading.');return {ok:false,status:'target_changed'}}
      const previous=snapshot(),editable=[...(root()?.querySelectorAll('[contenteditable=true]')||[])];
      editable.forEach(el=>el.contentEditable='false');
      let applied;
      try{applied=requireOk(await call('apply',{kind:doc.kind,base_version:doc.base_version,proposal_id:proposal.proposal_id}))}
      finally{editable.forEach(el=>el.contentEditable='true')}
      if(doc!==current||epoch!==at||dirty){status('The document changed. Reopen to reconcile.');return {ok:false,status:'revision_conflict'}}
      const index=doc.blocks.findIndex(b=>b.id===target.id);
      doc.blocks.splice(index+1,0,{id:'b'+proposal.proposal_id,kind:'paragraph',page:target.page,level:0,runs:run(proposal.text)});
      undo.push(previous);doc.revision=applied.revision;message=proposal.simulated?'Simulated Vox explanation saved to your private copy.':'Mr. Vox’s explanation saved to your private copy.';changed();
      return {ok:true,status:'saved'};
    }catch(e){status('Vox edit unconfirmed ('+e.message+').');return {ok:false,status:e.message}}
  }
  function reset(){clearTimeout(timer);token='';doc=null;dirty=false;pending=null;undo=[];drawing=false;stroke=null;preview=null;practiceState=null;practicePosition=null;practiceDrafts.clear();metrics=null;epoch++}
  return {open,render,explain,practice,returnFromPractice,flush,reset,active:()=>!!doc,context:()=>doc?{kind:doc.kind,learner:doc.learner,base_version:doc.base_version,revision:doc.revision,
    text:doc.blocks.map(b=>b.kind==='table'?b.rows.map(row=>row.map(cell=>cell.map(r=>r.text).join('')).join(' | ')).join('\n'):plain(b)).join('\n').slice(0,3000)}:null};
}
