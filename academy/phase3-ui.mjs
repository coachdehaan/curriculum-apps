// The public shell contains no private sources or approved text. All data is owner-authenticated.
export function createPhase3UI({request,getScope,escape:esc}){
  const lesson='CHEM-01-STOICH';
  let walk={scope:'',data:null,status:''},teaching={scope:'',items:[],entries:[],selected:null,status:'',expanded:false,query:'Stoichiometry',draftText:'',approved:false};
  const scopeKey=()=>{const s=getScope();return s.active?s.learner+'|'+s.session_id:''};
  const ownerKey=()=>getScope().ownerSession||'';
  function sync(){
    const k=scopeKey();if(walk.scope!==k)walk={scope:k,data:null,status:''};
    const o=ownerKey();if(teaching.scope!==o)teaching={scope:o,items:[],entries:[],selected:null,status:'',expanded:false,query:'Stoichiometry',draftText:'',approved:false};
  }
  const button=(label,action,extra='')=>'<button type="button" class="secondary" data-phase3-action="'+action+'" '+extra+'>'+label+'</button>';
  function walkthroughPanel(){
    sync();if(!walk.scope)return '';
    const d=walk.data,c=d?.context;
    if(!c)return '<section class="card"><div class="card-body"><p class="eyebrow">OWNER REVIEW · DRAFT</p><h2>Stoichiometry walkthrough</h2><p>Explore the draft with Mr. Vox. Progress is saved for the selected fictional learner.</p>'+button('Open draft walkthrough','resume')+'<p role="status">'+esc(walk.status)+'</p></div></section>';
    const s=c.segment,e=d.last_evidence;
    const visual=s.visual_ref==='atom_conservation'?'<p class="subtle">Visual reference · H: 4 and O: 2 on both sides. The existing atom conservation diagram is available in the classroom.</p>':
      '<table class="counts-table"><thead><tr><th>Substance</th><th>Rounded molar mass</th></tr></thead><tbody><tr><td>H₂</td><td>2 g/mol</td></tr><tr><td>O₂</td><td>32 g/mol</td></tr><tr><td>H₂O</td><td>18 g/mol</td></tr></tbody></table>';
    return '<section class="card"><div class="card-body"><p class="eyebrow">OWNER REVIEW · DRAFT 0.1 · '+(c.segment_index+1)+'/4</p><h2>'+esc(s.label)+'</h2><p>'+esc(s.note)+'</p>'+visual+
      '<p class="subtle">Mr. D leads · Mr. Vox supports. Teaching context: '+esc(c.teaching_status)+' · '+c.approved_teaching.length+' approved entries.</p>'+
      '<div class="form-actions">'+(c.segment_index?button('Previous','navigate','data-index="'+(c.segment_index-1)+'"'):'')+
      (c.segment_index<3?button('Next segment','navigate','data-index="'+(c.segment_index+1)+'"'):'')+button('Close walkthrough','close')+'</div>'+
      (c.segment_index===3?'<form id="phase3-check"><label class="form-label">Moles of water from 1 mol oxygen<input class="standard" name="water_moles" type="number" min="0" max="1000" step="1" required></label><label class="form-label">Mass of 2 mol water in grams<input class="standard" name="mass_grams" type="number" min="0" max="1000" step="1" required></label><button class="secondary" type="submit">Check and save evidence</button></form>':'')+
      (e?'<p class="subtle">Latest saved draft evidence · '+esc(e.event_id)+' · '+e.result.score+'/'+e.result.out_of+' · '+(e.session_id===getScope().session_id?'this session':'previous session')+' · '+esc(e.result.next_step)+'</p>':'')+
      button('Review source references','review')+'<div id="phase3-review">'+reviewMarkup(walk.review)+'</div><p role="status">'+esc(walk.status)+'</p></div></section>';
  }
  function reviewMarkup(m){
    if(!m)return '';
    return '<p class="subtle">'+esc(m.source_scope)+'</p><ul>'+m.candidates.map(x=>'<li>'+esc(x.resource_type)+' · '+esc(x.resource_id)+' · rev '+x.revision+' · '+esc(x.scope)+'</li>').join('')+'</ul>';
  }
  function ownerPanel(){
    sync();if(!teaching.scope)return '';
    const t=teaching,selected=t.selected===null?null:t.items[t.selected];
    return '<form id="phase3-teaching-search"><label class="form-label">Search private owner archive<input class="standard" name="query" maxlength="80" value="'+esc(t.query)+'" required></label><button type="submit" class="secondary">Find teaching candidates</button></form>'+
      '<p class="subtle">Select a source revision, write a teaching-only summary, and explicitly approve it for this draft. Private conversations are never shared automatically.</p>'+
      t.items.map((x,i)=>'<article class="owner-archive-record"><b>'+esc(x.topic)+'</b><p>'+esc(x.text)+'</p><small>'+esc(x.source.collection)+' · '+esc(x.source.id)+' · rev '+x.source.revision+' · '+esc(x.provenance)+'</small>'+button('Select this revision','select','data-index="'+i+'"')+'</article>').join('')+
      (selected?'<form id="phase3-approve"><p>Selected '+esc(selected.source.id)+' · rev '+selected.source.revision+'</p><label class="form-label">Teaching-only summary<textarea class="standard" name="text" maxlength="240" required>'+esc(t.draftText)+'</textarea></label><label class="follow"><input type="checkbox" name="approved" required '+(t.approved?'checked':'')+'> I approve this summary for the draft lesson.</label><button type="submit" class="secondary">Approve selected revision</button></form>':'')+
      button('Refresh approvals','list')+t.entries.map((x,i)=>'<article class="owner-archive-record"><p>'+esc(x.text)+'</p><small>'+esc(x.entry_id)+' · rev '+x.revision+' · '+(x.active&&x.source_current?'active':'inactive or stale')+'</small><label class="follow"><input type="checkbox" id="phase3-revoke-'+i+'"> Confirm revocation</label>'+button('Revoke approval','revoke','data-index="'+i+'"')+'</article>').join('')+
      '<p role="status">'+esc(t.status)+'</p>';
  }
  function redrawWalk(){const el=document.getElementById('phase3-walk');if(el)el.innerHTML=walkthroughPanel()}
  function redrawOwner(){const el=document.getElementById('phase3-teaching');if(el)el.innerHTML=ownerPanel()}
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
    sync();const current=walk,s=getScope();if(!current.scope)return;
    current.status='Loading draft…';redrawWalk();
    try{
      const r=await request('/api/phase3/walkthrough',{method:'POST',body:{action,learner:s.learner,session_id:s.session_id,...extra},timeoutMs:18000});
      if(walk!==current)return;
      if(action==='close'){current.data=null;current.review=null;current.status='Walkthrough closed.'}
      else if(action==='review'){current.review=r.manifest;current.status='Metadata candidates only. Source content still requires review.'}
      else{current.data=r;current.status=action==='check'?'Evidence saved.':'Draft ready.'}
    }catch(e){if(walk===current)current.status=e.message}
    redrawWalk();
  }
  document.addEventListener('input',e=>{const f=e.target.closest?.('form');if(!f)return;sync();if(f.id==='phase3-teaching-search')teaching.query=e.target.value;else if(f.id==='phase3-approve'){if(e.target.name==='text')teaching.draftText=e.target.value;if(e.target.name==='approved')teaching.approved=e.target.checked}});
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
    const form=e.target;if(!['phase3-check','phase3-teaching-search','phase3-approve'].includes(form.id))return;
    e.preventDefault();sync();const f=new FormData(form);
    if(form.id==='phase3-check')return await walkRequest('check',{operation_id:crypto.randomUUID(),answer:{water_moles:Number(f.get('water_moles')),mass_grams:Number(f.get('mass_grams'))}});
    const t=teaching;
    try{
      if(form.id==='phase3-teaching-search'){
        t.status='Searching owner archive…';const r=await teach('teaching.search',{query:String(f.get('query')).trim()});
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
  return {walkthroughPanel:()=>'<div id="phase3-walk">'+walkthroughPanel()+'</div>',ownerPanel,ownerExpanded:()=>{sync();return teaching.expanded},setOwnerExpanded:value=>{sync();teaching.expanded=!!value}};
}

