import {CLASSROOM_DIAGRAMS} from './classroom-tools.mjs';
// The public shell contains no private sources or approved text. All data is owner-authenticated.
export function createPhase3UI({request,getScope,escape:esc}){
  let lesson='CHEM-01-STOICH';
  let walk={scope:'',data:null,status:'',opening:false,opened:false,draft:'',operation:null,working:false},teaching={scope:'',items:[],entries:[],selected:null,status:'',expanded:false,query:'Stoichiometry',draftText:'',approved:false};
  const scopeKey=()=>{const s=getScope();return s.active?s.learner+'|'+s.session_id:''};
  const ownerKey=()=>getScope().ownerSession||'';
  function sync(){
    const k=scopeKey();if(walk.scope!==k)walk={scope:k,data:null,status:'',opening:false,opened:false,draft:'',operation:null,working:false};
    const o=ownerKey();if(teaching.scope!==o)teaching={scope:o,items:[],entries:[],selected:null,status:'',expanded:false,query:'Stoichiometry',draftText:'',approved:false};
  }
  const button=(label,action,extra='')=>'<button type="button" class="secondary" data-phase3-action="'+action+'" '+extra+'>'+label+'</button>';
  function walkthroughPanel(){
    sync();if(!walk.scope)return '';
    const d=walk.data,c=d?.context;
    if(!c)return '<section class="card"><div class="card-body"><h2>Stoichiometry lesson</h2><p role="status">'+esc(walk.status||'Loading lesson…')+'</p>'+(!walk.opening?button('Open lesson','resume'):'')+'</div></section>';
    const s=c.segment,i=c.segment_index,steps=d.last_steps||{},step=i===1?'ratio':i===2?'mass':null,receipt=step&&steps[step];
    const visual=i<2?CLASSROOM_DIAGRAMS.atom_conservation.svg:
      '<table class="counts-table"><thead><tr><th>Substance</th><th>Rounded molar mass</th></tr></thead><tbody><tr><td>H₂</td><td>2 g/mol</td></tr><tr><td>O₂</td><td>32 g/mol</td></tr><tr><td>H₂O</td><td>18 g/mol</td></tr></tbody></table>';
    const question=step==='ratio'?'With excess H₂ and complete reaction, how many moles of H₂O form from 1 mol O₂?':'Using M(H₂O) = 18 g/mol, what is the mass of 2 mol H₂O in grams?';
    const check=step?'<form id="phase3-step" data-step="'+step+'"><label class="form-label">'+question+'<input class="standard" name="value" type="number" min="0" max="1000" step="1" required value="'+esc(walk.draft)+'"></label><button class="secondary" type="submit" '+(walk.working?'disabled':'')+'>Check and save answer</button></form>':'';
    const result=receipt?'<p class="subtle" role="status">'+(receipt.result.correct?'Correct answer saved.':'Answer saved. Review the equation or mass and try again.')+(receipt.session_id===getScope().session_id?'':' Previous session evidence.')+'</p>':'';
    const review=i===3?'<p class="subtle">Ratio · '+(steps.ratio?(steps.ratio.result.correct?'correct':'needs review'):'not yet checked')+' · Mass · '+(steps.mass?(steps.mass.result.correct?'correct':'needs review'):'not yet checked')+'</p>':'';
    const note=i===1?'Read the coefficients in the balanced equation. Assume excess H₂ and that the reaction goes to completion.':i===2?'Multiply the amount of water in moles by its molar mass to find its mass.':s.note;
    return '<section class="card lesson-board"><div class="card-body"><p class="eyebrow">CHEMISTRY · STEP '+(i+1)+' OF 4</p><h2>'+esc(s.label)+'</h2><p>'+esc(note)+'</p><div class="board-visual">'+visual+'</div>'+check+result+review+
      '<div class="form-actions">'+(i?button('← Previous','navigate','data-index="'+(i-1)+'"'):'')+
      (i<3?button('Continue →','navigate','data-index="'+(i+1)+'" '+(step&&!receipt?.result?.correct?'disabled':'')):'')+
      '<button type="button" class="secondary" id="board-ask-question">Ask Mr. Vox a question</button></div><p role="status">'+esc(walk.status)+'</p></div></section>';
  }
  function reviewMarkup(m){
    if(!m)return '';
    return '<p class="subtle">'+esc(m.source_scope)+'</p><ul>'+m.candidates.map(x=>'<li>'+esc(x.resource_type)+' · '+esc(x.resource_id)+' · rev '+x.revision+' · '+esc(x.scope)+'</li>').join('')+'</ul>';
  }
  function ownerPanel(){
    sync();if(!teaching.scope)return '';
    const t=teaching,selected=t.selected===null?null:t.items[t.selected];
    const shared=lesson==='academy-shared-teaching-v1';
    return '<label class="form-label">Teaching sources<select class="standard" data-teaching-scope><option value="CHEM-01-STOICH" '+(!shared?'selected':'')+'>Stoichiometry draft</option><option value="academy-shared-teaching-v1" '+(shared?'selected':'')+'>Shared teaching library</option></select></label>'+
      '<form id="phase3-teaching-search"><label class="form-label">'+(lesson==='academy-shared-teaching-v1'?'Search curated teaching examples':'Search private owner archive')+'<input class="standard" name="query" maxlength="80" value="'+esc(t.query)+'" required></label><button type="submit" class="secondary">Find teaching candidates</button></form>'+
      '<p class="subtle">'+(shared?'Both teachers can use these general methods automatically. Search to view the library.':'Review private source revisions before approving a teaching note for this lesson. Private conversations are never shared automatically.')+'</p>'+
      t.items.map((x,i)=>'<article class="owner-archive-record"><b>'+esc(x.topic)+'</b><p>'+esc(x.text)+'</p>'+(x.example?'<p>Example: '+esc(x.example)+'</p><p>Counterexample: '+esc(x.counterexample)+'</p>':'')+'<small>'+esc(x.source.collection)+' · '+esc(x.source.id)+' · rev '+x.source.revision+' · '+esc(x.provenance)+'</small>'+(!shared?button('Select this revision','select','data-index="'+i+'"'):'')+'</article>').join('')+
      (!shared&&selected?'<form id="phase3-approve"><p>Selected '+esc(selected.source.id)+' · rev '+selected.source.revision+'</p><label class="form-label">Teaching-only summary<textarea class="standard" name="text" maxlength="240" required>'+esc(t.draftText||selected.text)+'</textarea></label><label class="follow"><input type="checkbox" name="approved" required '+(t.approved?'checked':'')+'> I approve this summary for the selected lesson.</label><button type="submit" class="secondary">Approve selected revision</button></form>':'')+
      (!shared?button('Refresh approvals','list')+t.entries.map((x,i)=>'<article class="owner-archive-record"><p>'+esc(x.text)+'</p><small>'+esc(x.entry_id)+' · rev '+x.revision+' · '+(x.active&&x.source_current?'active':'inactive or stale')+'</small><label class="follow"><input type="checkbox" id="phase3-revoke-'+i+'"> Confirm revocation</label>'+button('Revoke approval','revoke','data-index="'+i+'"')+'</article>').join(''):'')+
      '<p role="status">'+esc(t.status)+'</p>';
  }
  function redrawWalk(){const el=document.getElementById('phase3-walk');if(el)el.innerHTML=walkthroughPanel()}
  function redrawOwner(){const el=document.getElementById('phase3-teaching');if(el)el.innerHTML=ownerPanel()}
  document.addEventListener('change',e=>{
    if(!e.target.matches?.('[data-teaching-scope]'))return;
    lesson=e.target.value==='academy-shared-teaching-v1'?e.target.value:'CHEM-01-STOICH';
    teaching.items=[];teaching.entries=[];teaching.selected=null;teaching.draftText='';teaching.approved=false;teaching.status='Approval scope changed.';redrawOwner();
  });
  async function teach(operation,payload){
    sync();const current=teaching,id=crypto.randomUUID().replaceAll('-','');
    const body={operation,payload,request_id:id,session_id:current.scope};
    let data;
    for(let n=0;n<3;n++){
      data=await request('/api/medulla/teaching',{method:'POST',body,timeoutMs:18000});
      if(data.status==='completed')break;
      if(!['pending','claimed'].includes(data.status))break;
    }
    if(teaching!==current)return null;
    if(data?.status!=='completed'||!data.result?.ok)throw Error(data?.result?.status||data?.status||'Teaching request unconfirmed');
    return data.result;
  }
  async function walkRequest(action,extra={}){
    sync();const current=walk,s=getScope();if(!current.scope||current.working)return;
    current.working=true;let confirmed=false;if(action==='resume')current.opening=true;
    current.status=action==='check_step'?'Saving answer…':'Loading lesson…';redrawWalk();
    try{
      const r=await request('/api/phase3/walkthrough',{method:'POST',body:{action,learner:s.learner,session_id:s.session_id,...extra},timeoutMs:18000});
      if(walk!==current)return;
      confirmed=true;
      if(action==='close'){current.data=null;current.review=null;current.status='Walkthrough closed.'}
      else if(action==='review'){current.review=r.manifest;current.status='Metadata candidates only. Source content still requires review.'}
      else{current.data=r;current.status=action==='check_step'?'Answer saved.':'Lesson ready.';
        if(action==='navigate'||action==='check_step'){current.draft='';current.operation=null}
        if(['navigate','resume','check_step','check'].includes(action)&&r.teacher_board)window.academyLiveVoice?.updateLessonContext?.(r.teacher_board);
        window.dispatchEvent?.(new Event('academy-board-step'));
      }
    }catch(e){if(walk===current)current.status=e.message+(action==='check_step'?' Retry the same answer to confirm the original save.':'')}
    finally{current.working=false;current.opening=false}
    redrawWalk();
    const admin=document.getElementById('phase3-admin-review');if(admin)admin.innerHTML=reviewMarkup(current.review);
    return confirmed&&walk===current?current.data?.context||null:null;
  }
  function ensureOpen(){sync();if(walk.scope&&!walk.data&&!walk.opened){walk.opened=true;void walkRequest('resume')}}
  document.addEventListener('input',e=>{const f=e.target.closest?.('form');if(!f)return;sync();if(f.id==='phase3-step'){walk.draft=e.target.value;return}if(f.id==='phase3-teaching-search')teaching.query=e.target.value;else if(f.id==='phase3-approve'){if(e.target.name==='text')teaching.draftText=e.target.value;if(e.target.name==='approved')teaching.approved=e.target.checked}});
  document.addEventListener('click',async e=>{
    const b=e.target.closest?.('[data-phase3-action]');if(!b)return;
    e.preventDefault();sync();const action=b.dataset.phase3Action,index=Number(b.dataset.index);
    if(['resume','close','review'].includes(action))return await walkRequest(action);
    if(action==='navigate')return await walkRequest(action,{segment_index:index});
    const t=teaching;
    if(action==='select'){t.selected=index;t.draftText='';t.approved=false;t.status='Review the selected source and enter your own teaching summary.';redrawOwner();try{const r=await teach('teaching.list',{lesson_id:lesson});if(r)t.entries=r.entries||[]}catch(error){t.status=error.message}return redrawOwner()}
    try{
      if(action==='list'){const r=await teach('teaching.list',{lesson_id:lesson});if(r)t.entries=r.entries||[];t.status='Approvals refreshed.'}
      if(action==='revoke'){
        const entry=t.entries[index];if(!entry||!document.getElementById('phase3-revoke-'+index)?.checked)throw Error('Confirm revocation first.');
        await teach('teaching.revoke',{lesson_id:lesson,entry_id:entry.entry_id,expected_revision:entry.revision,owner_approved:true});
        const r=await teach('teaching.list',{lesson_id:lesson});if(r)t.entries=r.entries||[];t.status='Approval revoked.';
      }
    }catch(error){t.status=error.message}
    redrawOwner();
  });
  document.addEventListener('submit',async e=>{
    const form=e.target;if(!['phase3-step','phase3-check','phase3-teaching-search','phase3-approve'].includes(form.id))return;
    e.preventDefault();sync();const f=new FormData(form);
    if(form.id==='phase3-step'){
      const step=form.dataset.step,value=Number(f.get('value'));
      if(!walk.operation||walk.operation.step!==step||walk.operation.value!==value)walk.operation={operation_id:crypto.randomUUID(),step,value};
      return await walkRequest('check_step',walk.operation);
    }
    if(form.id==='phase3-check')return await walkRequest('check',{operation_id:crypto.randomUUID(),answer:{water_moles:Number(f.get('water_moles')),mass_grams:Number(f.get('mass_grams'))}});
    const t=teaching;
    try{
      if(form.id==='phase3-teaching-search'){
        t.status='Searching teaching sources…';const r=await teach('teaching.search',{query:String(f.get('query')).trim(),...(lesson==='academy-shared-teaching-v1'?{lesson_id:lesson}:{})});
        if(r){t.items=r.items||[];t.selected=null;t.draftText='';t.approved=false;t.status=t.items.length+' candidate revisions found.'}
      }else{
        const item=t.items[t.selected];if(!item||!f.get('approved'))throw Error('Select and approve a source revision first.');
        const prior=t.entries.find(x=>x.entry_id===item.source.collection+'__'+item.source.id);
        const r=await teach('teaching.approve',{lesson_id:lesson,source:item.source,text:String(f.get('text')).trim(),expected_revision:prior?.revision||0,owner_approved:true});
        if(r){t.selected=null;t.draftText='';t.approved=false;t.status='Approval saved at revision '+r.revision+'.';const list=await teach('teaching.list',{lesson_id:lesson});if(list)t.entries=list.entries||[]}
      }
    }catch(error){t.status=error.message+' · Refresh approvals before retrying.'}
    redrawOwner();
  });
  async function navigateRelative(direction){
    sync();const c=walk.data?.context;
    if(!c||!['next','previous'].includes(direction))return null;
    const i=c.segment_index,target=i+(direction==='next'?1:-1);
    if(target<0||target>3)return null;
    if(direction==='next'&&((i===1&&!walk.data.last_steps?.ratio?.result?.correct)||(i===2&&!walk.data.last_steps?.mass?.result?.correct)))return null;
    return await walkRequest('navigate',{segment_index:target});
  }
  return {walkthroughPanel:()=>'<div id="phase3-walk">'+walkthroughPanel()+'</div>',ensureOpen,navigateRelative,context:()=>{sync();return walk.data?.context||null},
    board:()=>{sync();return walk.data?.teacher_board||null},
    preparationScope:()=>{sync();return walk.data?.teacher_scope||''},
    ownerPanel,ownerExpanded:()=>{sync();return teaching.expanded},setOwnerExpanded:value=>{sync();teaching.expanded=!!value}};
}

