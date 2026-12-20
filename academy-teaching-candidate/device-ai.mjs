import {teachingPrompt,trialSettings,createTrialMetrics,selectTeachingEvidence,teachingSelectionReceipt,isDistinctBargeIn} from './device-trial.mjs?build=teaching-candidate-r2';

const options={expectedInputs:[{type:'text',languages:['en']}],expectedOutputs:[{type:'text',languages:['en']}]};
const unavailable='On-device AI is unavailable here. Try a compatible desktop Chrome browser or select OpenAI backup.';
const clean=x=>String(x||'').replace(/^\s*```(?:json)?\s*|\s*```\s*$/gi,'').trim();
const identity=s=>s?.connected&&s.session_id&&['lesson','conversation'].includes(s.view)?JSON.stringify([s.learner,s.session_id,s.view]):'';
export function deviceEngine({host,report,platform=globalThis,limits={clone:60000,prompt:360000},
  variant='v136',metrics,onEvidence,now=()=>performance.now()}){
  let session,loading,scope='',epoch=0,running=false,history=[],modelOpen={},activeTurn;
  async function bounded(work,ms,label,onLate,signal){
    let timer,expired=false,abort;
    const operation=Promise.resolve().then(work).then(value=>{if(expired)onLate?.(value);return value});
    const timeout=new Promise((_,reject)=>{
      abort=()=>{expired=true;reject(Error('Turn interrupted.'))};
      if(signal?.aborted){abort();return}
      signal?.addEventListener('abort',abort,{once:true});
      if(ms)timer=setTimeout(()=>{expired=true;reject(Error(label+' timed out. Your notes are unchanged. Try again.'))},ms);
    });
    try{return await Promise.race([operation,timeout])}finally{clearTimeout(timer);signal?.removeEventListener('abort',abort)}
  }
  function cancel(){activeTurn?.abort();activeTurn=null;running=false}
  function reset(){
    epoch++;cancel();session?.destroy();session=null;loading=null;history=[];scope='';modelOpen={};
  }
  function sync(){
    const id=identity(host.snapshot()),next=id?id+'|'+(host.deviceLearner?.()||''):'';
    if(scope!==next){reset();scope=next;return true}
    return false;
  }
  async function ready(){
    sync();
    if(!scope)throw Error('Open the classroom first.');
    if(session)return session;
    if(loading)return loading;
    const token=epoch,model=platform.LanguageModel,started=now();
    if(!model?.availability)throw Error(unavailable);
    loading=(async()=>{
      const status=await model.availability(options);
      if(token!==epoch)throw Error('Session changed.');
      if(!['available','downloadable','downloading'].includes(status))throw Error(unavailable);
      report(status==='available'?'Opening the device model…':'Downloading the browser model for first use…');
      const engine=await model.create({...options,monitor(m){
        m.addEventListener('downloadprogress',e=>{if(token===epoch)report('Downloading device model · '+Math.round(e.loaded*100)+'%')});
      }});
      sync();
      if(token!==epoch){engine.destroy();throw Error('Session changed.')}
      modelOpen={model_state:status,model_open_ms:Math.round(now()-started)};
      session=engine;return session;
    })();
    try{return await loading}finally{if(token===epoch)loading=null}
  }
  async function ask(message,{board,source,task='',remember=true,onPartial}={}){
    sync();
    if(running)throw Error('Wait for the current device response.');
    const token=epoch,started=now(),measurement={variant,reused:!!session,status:'error'};
    const controller=new AbortController();activeTurn=controller;running=true;
    let turn,visiblePromise;
    try{
      const engine=await bounded(()=>ready(),null,'Opening the device model',null,controller.signal);
      measurement.ready_wait_ms=now()-started;Object.assign(measurement,modelOpen);
      let stage=now();await bounded(()=>host.deviceReady?.(),null,'Loading context',null,controller.signal);measurement.context_ms=now()-stage;
      sync();
      if(token!==epoch)throw Error('Session changed.');
      report('Opening a local teaching turn…');
      stage=now();turn=await bounded(()=>engine.clone(),limits.clone,'Opening the local turn',late=>late?.destroy(),controller.signal);
      measurement.clone_ms=now()-stage;
      if(token!==epoch)throw Error('Session changed.');
      report('Mr. Vox is thinking on this device…');
      stage=now();let context=host.deviceContext();
      if(variant==='concise'){
        const currentBoard=board||context.board,section=currentBoard?.learning_document?.section_context;
        if(context.evidence_sources)context={...context,teaching_evidence:selectTeachingEvidence(context.evidence_sources,
          [message,section?.heading,section?.text,currentBoard?.section,JSON.stringify(history.slice(-2))].filter(Boolean).join(' ').slice(0,4000))};
        const selected=teachingSelectionReceipt(context,currentBoard);
        measurement.memory_count=selected.memory.length;measurement.section_block_count=selected.document?.block_ids.length||0;
        if(Number.isSafeInteger(selected.document?.revision))measurement.document_revision=selected.document.revision;
        if(Number.isSafeInteger(selected.profile_revision))measurement.profile_revision=selected.profile_revision;
        if(Number.isSafeInteger(selected.persona_revision))measurement.persona_revision=selected.persona_revision;
        onEvidence?.(selected);
      }
      const prompt=teachingPrompt(message,{context,board,source,task,variant,history});
      measurement.build_ms=now()-stage;measurement.prompt_chars=prompt.length;
      let answer;
      const promptStart=now();
      const visible=text=>{
        if(!onPartial||!text.trim()||token!==epoch||controller.signal.aborted)return;
        const rendered=onPartial(text);
        if(!visiblePromise)visiblePromise=Promise.resolve(rendered).then(painted=>{if(painted!==false&&token===epoch)measurement.first_visible_ms=now()-started});
      };
      try{
        if(variant==='concise'&&typeof turn.promptStreaming==='function'&&!task){
          measurement.streamed=true;
          answer=await bounded(async()=>{
            let text='';for await(const chunk of turn.promptStreaming(prompt,{signal:controller.signal})){
              sync();if(token!==epoch||controller.signal.aborted)throw Error('Session changed.');
              if(chunk&&measurement.first_chunk_ms===undefined)measurement.first_chunk_ms=now()-promptStart;
              text+=chunk;visible(text);
            }return text;
          },limits.prompt,'The local response',null,controller.signal);
        }else{
          answer=await bounded(()=>turn.prompt(prompt,{signal:controller.signal}),limits.prompt,'The local response',null,controller.signal);
          sync();if(token!==epoch)throw Error('No current device response.');
          visible(answer);
        }
        answer=answer.trim();measurement.output_chars=answer.length;
        if(visiblePromise)await visiblePromise;
      }catch(error){measurement.status=controller.signal.aborted?'interrupted':/timed out/i.test(error.message)?'timeout':/changed/i.test(error.message)?'changed':'error';throw error}
      sync();
      if(token!==epoch||controller.signal.aborted||!answer)throw Error('No current device response.');
      measurement.status='ok';
      if(remember)history=[...history.slice(-2),[message.slice(0,650),answer.slice(0,1100)]];
      return answer;
    }catch(error){if(token!==epoch){measurement.status='changed';throw Error('No current device response. Session changed.')}
      if(/timed out/i.test(error.message))measurement.status='timeout';else if(controller.signal.aborted)measurement.status='interrupted';throw error}
    finally{turn?.destroy();controller.abort();if(activeTurn===controller){activeTurn=null;running=false}measurement.total_ms=now()-started;metrics?.record(measurement)} 
  }
  return {ready,ask,sync,reset,cancel};
}

export async function deviceText(engine,path,body,catalog,{onPartial}={}){
  const draft=body.message.startsWith('PRIVATE_TEACHING_DRAFT_V1 ');
  const practice=path.endsWith('/practice-intent');
  let task='';
  if(draft)task='Return only JSON with exactly four nonempty string fields: title, topic, content, answer_key. Keep answers separate from problems.';
  if(practice){
    const topics=await catalog();
    task='Return only JSON. Choose action generate, hint, explain, return or clarify. Use objective_id from '+JSON.stringify(topics)+'. Include difficulty foundation/standard/challenge, count 1-5, format worked/guided/independent, exercise_type auto/numeric/coefficients and problem_index 1-5.';
  }
  const text=await engine.ask(body.message,{board:body.board_context,source:body.draft_source?.text,task,remember:!task,onPartial:task?undefined:onPartial});
  if(!task)return text;
  const data=JSON.parse(clean(text));
  if(draft){
    const fields=['title','topic','content','answer_key'];
    if(!fields.every(k=>typeof data[k]==='string'&&data[k].trim()))throw Error('Invalid draft.');
    return JSON.stringify(Object.fromEntries(fields.map(k=>[k,data[k]])));
  }
  const pick=(key,list)=>list.includes(data[key])?data[key]:list[0];
  return JSON.stringify({action:pick('action',['clarify','generate','hint','explain','return']),objective_id:typeof data.objective_id==='string'?data.objective_id:'',
    difficulty:pick('difficulty',['standard','foundation','challenge']),count:pick('count',[1,2,3,4,5]),format:pick('format',['independent','worked','guided']),
    exercise_type:pick('exercise_type',['auto','numeric','coefficients']),problem_index:pick('problem_index',[1,2,3,4,5])});
}

export function mountDevice(host,backup){
  const trial=trialSettings(globalThis.location?.search||'');
  const enabled=trial.diagnosticOnly||trial.variant==='concise';
  let storage;try{storage=globalThis.localStorage}catch{}
  const metrics=enabled?createTrialMetrics(storage):null;
  const panel=document.createElement('section');
  panel.className='voice-panel';
  panel.innerHTML='<div class="voice-panel-heading"><h3>Mr. Vox · This device</h3><p role="status" aria-live="polite"></p><p class="subtle" data-device-context></p></div><div class="voice-actions"><button type="button" class="primary">Start Live Class</button><button type="button" class="secondary" hidden>Stop voice</button><button type="button" class="secondary" hidden>Interrupt</button><button type="button" class="text-button">Use OpenAI backup</button><button type="button" class="secondary">Prepare device AI</button></div><p data-device-answer></p>';
  const [startButton,stopButton,interrupt,cloud,prepare]=panel.querySelectorAll('button');
  if(enabled)cloud.hidden=true;
  const label=panel.querySelector('[role=status]'),answer=panel.querySelector('[data-device-answer]');
  const report=text=>{label.textContent=text};
  let evidenceReceipt;
  const engine=deviceEngine({host,report,variant:trial.variant,metrics,onEvidence:selected=>{
    if(evidenceReceipt)evidenceReceipt.textContent=JSON.stringify(selected,null,2);
  }});
  let receipt;
  if(enabled){
    const details=document.createElement('details');details.className='subtle';
    const summary=document.createElement('summary');summary.textContent='Local timing diagnostics · '+trial.variant;
    receipt=document.createElement('pre');receipt.textContent='No completed turns yet. Timings stay on this device.';
    details.append(summary,receipt);panel.append(details);
    if(trial.variant==='concise'){
      const selection=document.createElement('details');selection.className='subtle';
      const heading=document.createElement('summary');heading.textContent='Selected evidence references · current session';
      evidenceReceipt=document.createElement('pre');evidenceReceipt.textContent='No selection yet.';
      selection.append(heading,evidenceReceipt);panel.append(selection);
    }
  }
  function showReceipt(){if(receipt){const row=metrics.read().at(-1);if(row)receipt.textContent=JSON.stringify(row,null,2)}}
  const partial=text=>{
    answer.textContent=text;
    return new Promise(resolve=>{
      if(typeof requestAnimationFrame!=='function'||document.visibilityState==='hidden'){resolve(false);return}
      const fallback=setTimeout(()=>resolve(false),250);
      requestAnimationFrame(()=>{clearTimeout(fallback);resolve(document.visibilityState!=='hidden'&&answer.isConnected!==false)});
    });
  };
  const Recognition=window.SpeechRecognition||window.webkitSpeechRecognition;
  let active=false,recognizer,serial=0,timer,requesting=false,disposed=false,played=0;
  const phase=value=>host.onVoiceState(value);
  function haltMic(){
    clearTimeout(timer);
    const old=recognizer;recognizer=null;old?.abort();
  }
  function stop(){
    serial++;active=false;engine.cancel();haltMic();window.speechSynthesis?.cancel();
    startButton.disabled=false;stopButton.hidden=interrupt.hidden=true;
    phase('disconnected');
    report('Voice stopped. You can still type.');
  }
  function sync(){
    if(disposed)return;
    const s=host.snapshot(),slot=document.querySelector('[data-vox-slot]');
    if(slot&&panel.parentElement!==slot)slot.append(panel);
    panel.hidden=!identity(s);
    const receipt=panel.querySelector('[data-device-context]');if(receipt&&host.deviceReceipt)receipt.textContent=host.deviceReceipt();
    if(engine.sync()){
      if(evidenceReceipt)evidenceReceipt.textContent='No selection yet.';
      stop();answer.textContent='';
      startButton.textContent=s?.view==='conversation'?'Start conversation':'Start Live Class';
      report(window.LanguageModel?'Device AI · First use may download a model.':unavailable);
    }
  }
  function listen(id){
    if(id!==serial||!active)return;
    haltMic();
    try{
      const mic=recognizer=new Recognition();
      mic.lang='en-US';mic.processLocally=true;mic.continuous=false;mic.interimResults=false;
      if(mic.processLocally!==true)throw Error();
      mic.onstart=()=>{if(mic===recognizer){phase('listening');report('Listening on this device…')}};
      mic.onerror=e=>{
        if(mic!==recognizer||e.error==='no-speech')return;
        stop();report('Local microphone unavailable. Check microphone access or type your question.');
      };
      mic.onend=()=>{if(mic===recognizer){recognizer=null;timer=setTimeout(()=>listen(id),350)}};
      mic.onresult=e=>{
        if(mic!==recognizer)return;
        const text=e.results[0][0].transcript.trim();if(!text)return;
        void respond(text,id);
      };
      mic.start();
    }catch{stop();report('On-device dictation is unavailable. You can still type.')}
  }
  async function respond(text,id){
    if(id!==serial||!active)return;
    haltMic();phase('responding');
    try{
      if(host.snapshot()?.view==='lesson'){
        const previous=played,result=await host.deviceCommand(text);
        if(previous===played&&id===serial&&!recognizer&&!window.speechSynthesis?.speaking&&!requesting){
          if(result)play(result,id);else listen(id);
        }
      }else{
        const result=await engine.ask(text);
        if(id!==serial||!active)return;
        host.onDeviceTurn?.(text,result);play(result,id);
      }
    }catch{if(id===serial){stop();report('Local reply failed. Try again or use OpenAI backup.')}}
  }
  function listenForBarge(id,text,playId){
    if(trial.variant!=='concise'||id!==serial||!active||played!==playId)return;
    haltMic();
    try{
      const mic=recognizer=new Recognition();
      mic.lang='en-US';mic.processLocally=true;mic.continuous=false;mic.interimResults=false;
      if(mic.processLocally!==true)throw Error();
      mic.onresult=e=>{
        if(mic!==recognizer||id!==serial||played!==playId)return;
        const phrase=e.results[e.resultIndex||0]?.[0]?.transcript?.trim()||'';
        if(!isDistinctBargeIn(phrase,text))return;
        const next=++serial;haltMic();engine.cancel();window.speechSynthesis?.cancel();
        void respond(phrase,next);
      };
      mic.onerror=()=>{if(mic===recognizer)recognizer=null};
      mic.onend=()=>{if(mic===recognizer){recognizer=null;
        timer=setTimeout(()=>listenForBarge(id,text,playId),350)}};
      mic.start();
    }catch{recognizer=null}
  }
  function play(text,id){
    if(id!==serial||!active)return;
    haltMic();const playId=++played;answer.textContent=text;
    const voice=host.deviceVoice();
    if(!voice){stop();report('No local English voice found. Read the response below.');return}
    const u=new SpeechSynthesisUtterance(text);
    u.voice=voice;u.lang=voice.lang;
    u.onstart=()=>listenForBarge(id,text,playId);
    u.onend=()=>{if(id===serial&&played===playId)listen(id)};
    u.onerror=()=>{if(id===serial){stop();report('Local playback failed. You can still type.')}};
    phase('speaking');report('Speaking on this device…');window.speechSynthesis.speak(u);
  }
  async function start(){
    sync();if(panel.hidden||active||requesting||disposed)return;
    if(trial.diagnosticOnly){report('Timing comparison is text-only and does not save learner memory.');return}
    const id=++serial;
    active=true;startButton.disabled=true;stopButton.hidden=false;phase('connecting');
    try{
      await engine.ready();
      if(id!==serial)return;
      if(!Recognition?.available||!('processLocally' in Recognition.prototype))throw Error('Local dictation is unavailable. Use the text box.');
      const config={langs:['en-US'],processLocally:true};
      const status=await Recognition.available(config);
      if(id!==serial)return;
      if(status!=='available'){
        if(!['downloadable','downloading'].includes(status)||!Recognition.install)throw Error('English dictation unavailable. Use the text box.');
        report('Installing local English dictation…');
        if(!await Recognition.install(config))throw Error('Start again to install English dictation.');
      }
      if(id!==serial)return;
      interrupt.hidden=false;
      await host.deviceReady?.();
      if(id!==serial)return;
      const board=host.deviceContext().board;
      if(host.snapshot()?.view==='conversation'&&host.deviceVoice()){
        phase('responding');
        play(await engine.ask('Open the conversation briefly. If saved context is available, naturally continue the most recent relevant topic. Otherwise greet the owner without claiming a memory.',{remember:false}),id);
      }else if(board?.visible_text&&host.deviceVoice()){
        phase('responding');
        play(await engine.ask('Start the lesson with one concrete observation from the visible board and one short question. Use two sentences.',{remember:false}),id);
      }else listen(id);
    }catch(e){
      if(id!==serial)return;
      stop();report(e.name==='Error'?e.message:'Device setup failed. Try Start again or choose OpenAI backup.');
    }
  }
  async function text(path,body){
    sync();
    const id=serial;
    if(panel.hidden||requesting||body.learner!==host.snapshot()?.learner||body.session_id!==host.snapshot()?.session_id)return {status:'FAILED_DEFINITE'};
    if(trial.diagnosticOnly&&(path.endsWith('/practice-intent')||body.message.startsWith('PRIVATE_TEACHING_DRAFT_V1 ')))return {status:'FAILED_DEFINITE'};
    requesting=true;haltMic();
    let spoken=false;
    try{
      const reply=await deviceText(engine,path,body,host.deviceTopics,{onPartial:enabled?partial:undefined});
      sync();if(id!==serial)return {status:'FAILED_DEFINITE'};
      if(!trial.diagnosticOnly&&!path.endsWith('/practice-intent')&&!body.message.startsWith('PRIVATE_TEACHING_DRAFT_V1 '))host.onDeviceTurn?.(body.message,reply);
      answer.textContent='';showReceipt();
      report('Answered on this device.');
      if(active&&!path.endsWith('/practice-intent')&&!body.message.startsWith('PRIVATE_TEACHING_DRAFT_V1 ')){play(reply,id);spoken=true}
      return {status:'COMPLETED',result:{text:reply}};
    }catch(e){
      if(id===serial){answer.textContent='';showReceipt();report(e.message===unavailable||e.message?.includes('timed out')?e.message:'Local response failed. Try again or choose OpenAI backup.')}
      return {status:'FAILED_DEFINITE'};
    }finally{requesting=false;if(!spoken&&active&&id===serial)listen(id)}
  }
  startButton.onclick=start;stopButton.onclick=()=>{stop();void host.flushDeviceMemory?.()};
  if(prepare)prepare.onclick=async()=>{prepare.disabled=true;try{await engine.ready();report('Device AI is ready.')}catch(error){report(error.message)}finally{prepare.disabled=false}};
  interrupt.onclick=()=>{if(active){serial++;engine.cancel();window.speechSynthesis?.cancel();listen(serial)}};
  cloud.onclick=async()=>{
    if(enabled)return;
    if(requesting){report('Wait for the current reply before switching.');return}
    if(!confirm('Use the paid OpenAI backup for this page? New AI requests can leave this device. Reload to return to device mode.'))return;
    stop();engine.reset();cloud.disabled=true;
    try{
      await backup();disposed=true;window.removeEventListener('academy-state',sync);panel.remove();
    }catch{cloud.disabled=false;report('Backup could not load. Device mode is still selected.')}
  };
  window.addEventListener('academy-state',sync);sync();
  return {sync,start,stop,text,ask:async message=>{const reply=await engine.ask(message);if(!trial.diagnosticOnly)host.onDeviceTurn?.(message,reply);showReceipt();return reply},
    explainHeading:async(heading,notes)=>{
      sync();
      if(trial.diagnosticOnly)throw Error('Timing comparisons cannot edit the document.');
      try{
        const result=await engine.ask('Explain this Biology heading in one paragraph under 450 characters. Plain text only.',{board:{heading,notes},remember:false});
        report('Explanation ready for review.');
        return result;
      }catch(e){report('Local explanation unavailable.');throw e}finally{showReceipt()}
    },
    stopAndDrain:async()=>{stop();const result=await host.flushDeviceMemory?.();return {drained:!result||result.saved===true||result.skipped===true}},whenIdle:async()=>{},isClassConnected:()=>false};
}
