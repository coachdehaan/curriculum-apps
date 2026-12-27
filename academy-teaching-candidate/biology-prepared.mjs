// Original draft for owner review. No learner data belongs in this entry.
export const BIOLOGY_SEGMENT=Object.freeze({
  id:'biology-cell-boundaries',revision:1,title:'Animal and plant cell boundaries',
  approval:'draft_for_owner_review',
  source:{title:'OpenStax Biology 2e, sections 4.3 and 4.6',urls:[
    'https://openstax.org/books/biology-2e/pages/4-3-eukaryotic-cells',
    'https://openstax.org/books/biology-2e/pages/4-6-connections-between-cells-and-cellular-activities']},
  misconception:'A cell membrane and a cell wall are the same structure.',
  audio:null,
  cues:[
    {start_ms:0,section:'cell membrane',label:'Both cells have a membrane',
      text:'Animal and plant cells both have a plasma membrane. This flexible boundary controls what enters and leaves the cell.'},
    {start_ms:11000,section:'cell wall',label:'Plants have an additional wall',
      text:'A plant cell also has a rigid wall outside its membrane. The wall helps support the cell and resist pressure as water enters.'},
    {start_ms:23000,section:'extracellular matrix',label:'Animal tissues use other support',
      text:'Animal cells do not have that rigid wall. Their flexible boundaries help them change shape, and many animal tissues gain support from an extracellular matrix. What might a rigid wall make harder for a moving cell?'}
  ]
});

export function mountPreparedBiology({host,voice,board,doc=document,win=window}){
  const entry=BIOLOGY_SEGMENT,synth=win.speechSynthesis;
  const panel=doc.createElement('section');panel.className='card card-body prepared-biology';
  panel.setAttribute('aria-label','Prepared Biology passage');
  panel.innerHTML='<h3>Prepared Biology passage</h3><p class="subtle">Draft for Mr. D’s review · local narration · no live AI during playback.</p>'+
    '<p data-prepared-cue role="status" aria-live="polite"></p><p data-prepared-text></p>'+
    '<div class="form-actions"><button type="button" data-prepared-play>Play / resume</button><button type="button" data-prepared-pause>Pause for question</button><button type="button" data-prepared-next>Next cue</button><button type="button" data-prepared-mic>Ask by voice (uses API)</button></div>'+
    '<form data-prepared-form><label class="form-label">Question about this passage<input class="standard" name="question" maxlength="1000" required></label><button type="submit">Ask Cedar (uses API)</button></form>'+
    '<p data-prepared-status role="status" aria-live="polite"></p><p data-prepared-answer></p><details><summary>Sources and review</summary><p data-prepared-sources></p><p>Sharing requires Mr. D’s approval. No learner history is included.</p></details>';
  const $=s=>panel.querySelector(s),status=t=>{$('[data-prepared-status]').textContent=t};
  const sources=$('[data-prepared-sources]');
  for(const url of entry.source.urls){const a=doc.createElement('a');a.href=url;a.target='_blank';a.rel='noopener noreferrer';a.textContent=url.includes('4-3')?'Eukaryotic cells':'Cell connections';sources.append(a,doc.createTextNode(' · '))}
  let index=0,offset=0,playing=false,utterance=null,saved=null,scope='',busy=false,remote=false,serial=0;
  const key=s=>s?.connected&&s.view==='lesson'&&s.purpose==='LEARNING'?JSON.stringify([s.learner,s.session_id]):'';
  const localVoice=()=>synth?.getVoices().find(v=>v.localService&&/^en(-|$)/i.test(v.lang));
  const cue=()=>entry.cues[index];
  function display(){
    $('[data-prepared-cue]').textContent='Cue '+(index+1)+' / '+entry.cues.length+' · '+cue().label;
    $('[data-prepared-text]').textContent=cue().text;
    $('[data-prepared-pause]').disabled=!playing;
    $('[data-prepared-next]').disabled=playing||index===entry.cues.length-1||busy;
    $('[data-prepared-play]').disabled=busy||playing;
    $('[data-prepared-mic]').disabled=busy||remote||playing;
    $('[data-prepared-form] button').disabled=busy||remote||playing;
  }
  function capture(){
    const view=board()?.readBoard()?.view,vp=doc.querySelector('#unit-board [data-board-viewport]');
    return {scope:key(host.snapshot()),id:view?.id,top:vp?.scrollTop,left:vp?.scrollLeft,index,offset,passage:entry.id,revision:entry.revision};
  }
  function restore(){
    if(!saved||saved.scope!==key(host.snapshot()))return;
    const view=board()?.readBoard()?.view,vp=doc.querySelector('#unit-board [data-board-viewport]');
    if(saved.id&&view?.id!==saved.id){status('The board changed. Return to the previous board before resuming.');return false}
    if(vp&&saved.id===view?.id){vp.scrollTop=saved.top??vp.scrollTop;vp.scrollLeft=saved.left??vp.scrollLeft}
    index=saved.index;offset=saved.offset;saved=null;return true;
  }
  function stopLocal(){
    serial++;playing=false;utterance=null;synth?.cancel();win.academyTeacherStage?.setVoiceState?.('disconnected');
  }
  function pause(){
    if(!playing)return;
    saved=capture();stopLocal();status('Paused. Ask a question, or resume at this cue.');display();
  }
  function speak(){
    if(busy||remote||!key(host.snapshot()))return;
    if(restore()===false)return;
    const v=localVoice();
    if(!synth||!v){status('No local English narration voice is available. Read the cue and use Next cue.');display();return}
    const token=++serial;playing=true;display();status('Playing local narration. Pause for a question.');
    const u=utterance=new SpeechSynthesisUtterance(cue().text.slice(offset));u.voice=v;u.lang=v.lang;
    u.onstart=()=>{
      if(token!==serial)return;
      win.academyTeacherStage?.setVoiceState?.('speaking');
      if(!offset)board()?.setBoardView({action:'section',section:cue().section});
    };
    const startOffset=offset;
    u.onboundary=e=>{if(token===serial&&Number.isInteger(e.charIndex))offset=startOffset+e.charIndex};
    u.onend=()=>{
      if(token!==serial)return;
      offset=0;
      if(index<entry.cues.length-1){index++;speak()}
      else{playing=false;win.academyTeacherStage?.setVoiceState?.('disconnected');status('Passage complete.');display()}
    };
    u.onerror=()=>{if(token!==serial)return;playing=false;win.academyTeacherStage?.setVoiceState?.('disconnected');status('Local narration failed. The written cue remains available.');display()};
    synth.speak(u);
  }
  async function beginQuestion(byVoice,message){
    if(busy||remote)return;
    if(playing)pause();
    saved=capture();busy=true;display();
    const context={passage:entry.id,revision:entry.revision,title:entry.title,cue:index,
      text:cue().text,source:entry.source.title,misconception:entry.misconception};
    try{
      status('Opening one Cedar session. Stop voice when finished.');
      const ok=byVoice?await voice()?.startQuestionVoice?.(context):await voice()?.askOnce?.(message,context);
      if(!ok)status('Voice is unavailable. Check the voice panel for the connection status.');
      else status(byVoice?'Ask one question. Voice stops after the answer, or choose Resume to stop early.':'Question submitted. The voice panel shows connection status.');
    }catch(e){status('Question session did not start: '+e.message)}
    finally{busy=false;display()}
  }
  $('[data-prepared-play]').onclick=async()=>{
    if(busy)return;
    busy=true;display();
    try{if(remote){const receipt=await voice()?.stopAndDrain?.('lesson_resume');if(receipt?.drained===false){status('Voice stopped. Some transcript saves remain unconfirmed.');remote=false;return}}remote=false}
    finally{busy=false}
    speak();
  };
  $('[data-prepared-pause]').onclick=pause;
  $('[data-prepared-next]').onclick=()=>{if(!playing&&index<entry.cues.length-1){index++;offset=0;saved=null;display();board()?.setBoardView({action:'section',section:cue().section})}};
  $('[data-prepared-mic]').onclick=()=>void beginQuestion(true);
  $('[data-prepared-form]').onsubmit=e=>{e.preventDefault();const q=e.currentTarget.elements.question.value.trim();if(q)void beginQuestion(false,q)};
  win.addEventListener('academy-prepared-answer',e=>{$('[data-prepared-answer]').textContent='Mr. Vox · '+String(e.detail?.text||'')});
  win.addEventListener('academy-teacher-state',()=>{
    const phase=host.presentation().voice_phase;
    const next=['connecting','responding','listening','speaking','interrupted','playback_blocked','stopping'].includes(phase);
    if(next&&!remote&&playing)pause();
    remote=next;display();
  });
  function sync(){
    const next=key(host.snapshot());
    if(next!==scope){if(playing)stopLocal();scope=next;index=0;offset=0;saved=null;remote=false;panel.remove();$('[data-prepared-answer]').textContent='';status('Ready for local narration.')}
    const root=doc.getElementById('unit-board');
    if(next&&root){if(panel.nextSibling!==root)root.before(panel)}else panel.remove();
    display();
  }
  win.addEventListener('academy-state',sync);
  win.addEventListener('pagehide',()=>{if(playing)stopLocal()});
  sync();
}
