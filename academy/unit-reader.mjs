// One reusable board for note cues and temporary teaching activities.
export function createUnitReader({request,getScope,escape:esc}){
  let state={scope:'',view:null,status:'',opened:false,busy:false,operations:new Map()};
  const key=()=>{const s=getScope();return s.active?s.learner+'|'+s.session_id:''};
  function sync(){const k=key();if(k!==state.scope)state={scope:k,view:null,status:'',opened:false,busy:false,operations:new Map()}}
  const button=(label,action,extra='')=>'<button type="button" class="secondary" data-unit-action="'+action+'" '+extra+'>'+label+'</button>';
  function panel(){
    sync();if(!state.scope)return '';
    const v=state.view;
    if(!v)return '<div id="unit-board"><section class="card lesson-board"><div class="card-body"><h2>Stoichiometry</h2><p role="status">'+esc(state.status||'Opening lesson notes…')+'</p>'+button('Open lesson','open')+'</div></section></div>';
    const a=v.anchor,s=v.segment,activity=v.activity,latest=v.recent_evidence||[];
    let content='';
    if(activity){
      content=activity.problems.map((p,i)=>{
        const evidence=latest.find(e=>e.problem_id===p.id);
        return '<article class="unit-problem"><h3>'+(activity.format==='worked'?'Worked example':'Practice')+' '+(i+1)+'</h3><p>'+esc(p.prompt)+'</p>'+
          (p.solution?'<ol>'+p.solution.map(x=>'<li>'+esc(x)+'</li>').join('')+'</ol>':
            (activity.format==='guided'?'<p><strong>Hint</strong> '+esc(p.focus)+'</p>':'')+'<form data-unit-answer="'+esc(p.id)+'"><label class="form-label">Answer<input class="standard" name="value" type="text" inputmode="text" placeholder="Number or scientific notation" required maxlength="32"></label><label class="form-label">Unit<select name="unit"><option value="">Choose a unit</option>'+['mol','g','L','particles','%'].map(u=>'<option value="'+esc(u)+'">'+esc(u)+'</option>').join('')+'</select></label><button type="submit" class="secondary">Check and save</button></form>'+
            (evidence?'<p role="status">'+(evidence.result.correct?'Correct. Continue or try another problem.':esc(evidence.result.unit_correct?'Review the conversion pathway and try again.':'Check the requested unit and try again.'))+'</p>':''))+'</article>';
      }).join('')+'<div class="form-actions">'+button('Return to notes','resume')+'</div>';
    }else{
      content='<p class="eyebrow">SECTION '+(a.section_index+1)+' OF '+v.section_count+' · CUE '+(a.cue_index+1)+' OF '+v.cue_count+'</p>'+
        '<h3>'+esc(v.section_title)+'</h3><ol class="unit-outline">'+v.outline.map((x,i)=>'<li'+(i===a.cue_index?' aria-current="step"':'')+'>'+esc(x)+'</li>').join('')+'</ol>'+
        '<h3>'+esc(s.label)+'</h3><p>'+esc(s.note)+'</p><p><strong>Discuss</strong> '+esc(s.check)+'</p>'+
        '<p class="subtle">'+esc(v.provenance.source_label)+(v.provenance.source_section?' · section '+v.provenance.source_section:'')+'</p>';
    }
    const outline='<details class="unit-outline-menu"><summary>Unit outline</summary><ol>'+v.sections.map((x,i)=>'<li>'+button(esc(x),'revisit','data-section="'+i+'"')+'</li>').join('')+'</ol></details>';
    const practice='<details class="unit-practice-menu"><summary>Request an example or practice</summary><form id="unit-practice-form">'+
      '<label class="form-label">Request in your own words<input class="standard" name="request" maxlength="160" placeholder="For example, another easier worked example"></label>'+
      '<label class="form-label">Format<select name="format"><option value="independent">Independent practice</option><option value="guided">Guided practice</option><option value="worked">Worked example</option></select></label>'+
      '<label class="form-label">Difficulty<select name="difficulty"><option value="standard">Standard</option><option value="foundation">Foundation</option><option value="challenge">Challenge</option></select></label>'+
      '<label class="form-label">Count<select name="count"><option>1</option><option>2</option><option>3</option></select></label><button class="secondary" type="submit">Show on board</button></form></details>';
    return '<div id="unit-board"><section class="card lesson-board"><div class="card-body"><p class="eyebrow">CHEMISTRY · STOICHIOMETRY</p>'+
      (v.paused?'<p role="status">Lesson paused. Your place is saved.</p>':'')+content+
      '<div class="form-actions">'+button('← Previous','previous')+button(v.paused?'Resume lesson':'Continue →',v.paused?'resume':'next')+
      button('Pause','pause')+'<button type="button" class="secondary" id="board-ask-question">Ask Mr. Vox a question</button></div>'+
      '<div class="form-actions">'+button('Worked example','worked')+button('Guided practice','guided')+button('Independent practice','independent')+'</div>'+practice+outline+'<p role="status" class="subtle">'+esc(state.status)+'</p></div></section></div>';
  }
  function draw(){const el=document.getElementById('unit-board');if(el)el.outerHTML=panel()}
  async function post(action,extra={}){
    sync();const current=state,s=getScope();if(!current.scope||current.busy)return null;
    current.busy=true;current.status='';
    try{
      const data=await request('/api/unit/lesson',{method:'POST',body:{action,learner:s.learner,session_id:s.session_id,...extra},timeoutMs:18000});
      if(current!==state)return null;
      if(data.view){current.view=data.view;current.status=action==='answer'?(data.result.correct?'Answer saved.':'Attempt saved. Review the units and try again.'):'';
        window.academyLiveVoice?.updateLessonContext?.(data.view.teacher_board);
        window.dispatchEvent?.(new Event('academy-board-step'))}
      return data;
    }catch(e){if(current===state)current.status=e.message;return null}
    finally{current.busy=false;draw()}
  }
  function ensureOpen(){sync();if(state.scope&&!state.view&&!state.opened){state.opened=true;void post('open')}}
  async function navigateRelative(direction){
    sync();if(!state.view||!['next','previous','resume','pause'].includes(direction))return null;
    const data=await post('navigate',{direction,expected_version:state.view.version});
    return data?.view||null;
  }
  async function requestPractice(args){
    sync();if(!state.view)return null;
    const id=args.request_id||crypto.randomUUID();
    const {objective_id,topic,difficulty,misconception,count,format}=args;
    const data=await post('practice',{objective_id,topic,difficulty,misconception,count,format,request_id:id});
    return data?.view||null;
  }
  async function getContext(kind){
    const data=await post('context',{kind});return data?.context||null;
  }
  document.addEventListener('click',async e=>{
    const b=e.target.closest?.('[data-unit-action]');if(!b)return;
    e.preventDefault();sync();const action=b.dataset.unitAction;
    if(action==='open'){state.opened=true;await post('open');return}
    if(['worked','guided','independent'].includes(action)&&state.view){await requestPractice({objective_id:state.view.objective,topic:state.view.topic,difficulty:'standard',misconception:'none',count:1,format:action});return}
    if(action==='revisit'&&state.view){await post('revisit',{section_index:Number(b.dataset.section),cue_index:0,expected_version:state.view.version});return}
    await navigateRelative(action);
  });
  document.addEventListener('submit',async e=>{
    const f=e.target;if(f.id!=='unit-practice-form'&&!f.dataset.unitAnswer)return;
    e.preventDefault();sync();if(!state.view)return;
    const data=new FormData(f);
    if(f.dataset.unitAnswer){
      const value=Number(String(data.get('value')).trim()),unit=String(data.get('unit')||''),problem_id=f.dataset.unitAnswer;
      if(!Number.isFinite(value)||value<0){state.status='Enter a valid number.';draw();return}
      const k=JSON.stringify([problem_id,value,unit]);if(!state.operations.has(k))state.operations.set(k,crypto.randomUUID());
      await post('answer',{problem_id,value,unit,operation_id:state.operations.get(k)});return;
    }
    const text=String(data.get('request')||'').toLowerCase();
    const format=/worked|solved|example|show.*solution/.test(text)?'worked':String(data.get('format'));
    const difficulty=/hard|challenge|advanced/.test(text)?'challenge':/easy|easier|foundation|basic/.test(text)?'foundation':String(data.get('difficulty'));
    const misconception=/invert|reverse.*ratio/.test(text)?'ratio_inverted':/limiting/.test(text)?'limiting_mass':/yield/.test(text)?'yield_inverted':/unit|convert/.test(text)?'units':'none';
    await requestPractice({objective_id:state.view.objective,topic:state.view.topic,difficulty,misconception,count:Number(data.get('count')),format});
  });
  return {panel,ensureOpen,navigateRelative,requestPractice,getContext,context:()=>{sync();return state.view},
    board:()=>{sync();return state.view?.teacher_board||null},preparationScope:()=>{sync();return state.view?.teacher_scope||''}};
}
