import {captureCameraFrame} from './camera-frame.mjs?build=teaching-candidate-r4';
// The Academy owns identity, provider access and durable receipts. This surface has no key.
export function mountAITextPanel({host=window.academyVoiceHost,doc=document,win=window,storage}={}){
const teachingRoleField=()=>win.academyLiveVoice?.teachingRole?.()==='digital_mr_d'?{teacher_role:'digital_mr_d'}:{};
  const panel=doc.createElement('section');panel.className='card-body';panel.setAttribute('aria-label','Write to Mr. Vox');
  panel.innerHTML='<h3>Write to Mr. Vox</h3><p class="subtle">AI tutoring | unverified explanations | chemistry grades stay separate.</p><label class="form-label" for="vox-ai-question">Your chemistry question</label><textarea class="standard" id="vox-ai-question" maxlength="1000" rows="2" placeholder="Ask about this lesson or your saved learning history."></textarea><div class="form-actions"><button class="primary" data-ai-send>Ask Mr. Vox</button><button class="secondary" data-ai-check hidden>Check original result</button><button class="secondary" data-ai-retry hidden>Retry original request</button><button class="text-button" data-ai-new hidden>Leave unconfirmed request</button></div><p class="subtle" role="status" aria-live="polite" data-ai-status></p><fieldset><legend>Lesson camera</legend><button type="button" data-camera-on>Enable local preview</button><button type="button" data-camera-off disabled>Disable camera</button><video data-camera-preview muted playsinline hidden width="240" aria-label="Local camera preview"></video><button type="button" data-camera-send disabled>Capture and send one frame to OpenAI</button><p data-camera-status role="status">Camera off.</p></fieldset><details data-ai-history><summary>AI conversation history</summary><div data-ai-rows></div></details>';
  doc.getElementById('teacher-stage-shell').append(panel);
  const $=s=>panel.querySelector(s),question=$('#vox-ai-question'),status=$('[data-ai-status]'),rows=$('[data-ai-rows]');
  const key='academy-ai-text-pending-v1',drafts=new Map();let pending=null,working=false,lastScope='',message='',canRetry=false,canLeave=false,storageOK=true;
  try{storage??=win.sessionStorage;const p=JSON.parse(storage.getItem(key)||'null');if(p&&['send','vision','save_note'].includes(p.action)&&p.body&&typeof p.body.operation_id==='string'&&['student_alpha','student_beta'].includes(p.body.learner))pending=p}catch{storageOK=false}
  const scope=s=>s?JSON.stringify([s.learner,s.session_id]):'';
  function keep(value){pending=value;try{if(value)storage.setItem(key,JSON.stringify(value));else storage.removeItem(key)}catch{storageOK=false}}
  function eligible(){const s=host.snapshot();return s&&s.view==='lesson'&&s.purpose==='LEARNING'&&s.connected!==false&&!s.busy&&!s.pending}
  const preview=$('[data-camera-preview]'),cameraStatus=$('[data-camera-status]');
  let cameraEpoch=0,cameraScope='',stream=null;
  function stopCamera(reason='Camera off.'){
    cameraEpoch++;cameraScope='';
    stream?.getTracks().forEach(track=>track.stop());
    stream=null;preview.srcObject=null;preview.hidden=true;
    cameraStatus.textContent=reason;update();
  }
  $('[data-camera-off]').onclick=()=>stopCamera();
  $('[data-camera-on]').onclick=async()=>{
    if(!eligible()||cameraScope||!win.navigator?.mediaDevices?.getUserMedia)return;
    const epoch=++cameraEpoch;cameraScope=scope(host.snapshot());update();
    try{
      const acquired=await win.navigator.mediaDevices.getUserMedia({video:true,audio:false});
      if(epoch!==cameraEpoch){acquired.getTracks().forEach(track=>track.stop());return}
      stream=acquired;preview.srcObject=stream;preview.muted=true;preview.hidden=false;
      for(const track of stream.getTracks())track.addEventListener?.('ended',()=>{if(epoch===cameraEpoch)stopCamera()});
      await preview.play();
      if(epoch===cameraEpoch)cameraStatus.textContent='Local preview only. '+(host.visionEnabled?.()?'Sending requires a separate click.':'Frame sending is disabled.');
    }catch{if(epoch===cameraEpoch)stopCamera('Camera preview unavailable.')}
    update();
  };
  $('[data-camera-send]').onclick=()=>{
    if(!stream||!eligible()||scope(host.snapshot())!==cameraScope||working||pending||!host.visionEnabled?.()||!storageOK)return;
    const w=preview.videoWidth,h=preview.videoHeight;
    if(!w||!h){cameraStatus.textContent='Waiting for a camera frame.';return}
    const s=host.snapshot();
    try{
      const frame=captureCameraFrame(preview,{doc,mime:'image/png'});if(!frame)return;
      keep({action:'vision',body:{learner:s.learner,session_id:s.session_id,operation_id:crypto.randomUUID(),...teachingRoleField(),message:question.value.trim()||'Describe the visible chemistry setup. State what the image alone can establish.'}});
      if(!storageOK){keep(null);cameraStatus.textContent='Frame discarded. Recovery storage unavailable.';return}
      cameraStatus.textContent='One frame submitted. Waiting for the original result.';
      submit(frame);
    }catch{cameraStatus.textContent='Camera frame unavailable. Nothing was sent.'}
  };
  win.addEventListener('academy-class-stopped',()=>stopCamera());
  win.addEventListener('academy-provider-capture-start',()=>stopCamera('Camera preview stopped for the live conversation.'));
  win.addEventListener('pagehide',()=>stopCamera());
  doc.addEventListener?.('visibilitychange',()=>{if(doc.hidden)stopCamera()});
  function update(){
    const s=host.snapshot(),available=eligible(),enabled=host.textEnabled();
    $('[data-camera-on]').disabled=!available||!!cameraScope||!win.navigator?.mediaDevices?.getUserMedia;
    $('[data-camera-off]').disabled=!cameraScope;
    $('[data-camera-send]').disabled=!stream||!available||!host.visionEnabled?.()||working||!!pending||!storageOK;
    question.disabled=working||!!pending||!available||!enabled;
    $('[data-ai-send]').disabled=working||!!pending||!available||!enabled||!question.value.trim();
    $('[data-ai-check]').hidden=!pending;$('[data-ai-check]').disabled=working||s?.connected===false||!!s?.busy||!!s?.pending;
    $('[data-ai-retry]').hidden=!pending||!canRetry;$('[data-ai-retry]').disabled=working||s?.connected===false||!!s?.busy||!!s?.pending;
    $('[data-ai-new]').hidden=!pending||!canLeave;$('[data-ai-new]').disabled=working;
    status.textContent=message||(pending?'Earlier AI request is unconfirmed. Check its original result.':!enabled?'Live AI text is not configured for this private classroom.':!available?'Open a learning lesson to ask Mr. Vox.':'Ready for an AI-generated response.');
    if(pending&&!storageOK)status.textContent+=' Browser recovery storage is unavailable; keep this page open until reconciled.';
  }
  function sync(){
    const s=host.snapshot(),next=scope(s);
    if(cameraScope&&(cameraScope!==next||!eligible()))stopCamera();
    if(lastScope!==next){if(lastScope)drafts.set(lastScope,question.value);question.value=drafts.get(next)||'';lastScope=next;if(!pending)message=''}
    rows.replaceChildren();
    for(const event of host.textEvents().slice(-12)){
      const p=doc.createElement('p');p.className='subtle';
      p.textContent=(event.kind==='ai_text.completed'?'Mr. Vox | AI_GENERATED / UNVERIFIED: ':event.kind==='ai_text.requested'?'You | saved question: ':'AI request status: ')+(event.payload.text||event.payload.message||event.payload.outcome||'');rows.append(p);
      const source=doc.createElement('small');source.textContent='Source '+event.id+' | section '+(event.cue_index+1);rows.append(source);
      if(event.kind==='ai_text.completed'){
        const button=doc.createElement('button');button.className='text-button';const same=event.session_id===s?.session_id;
        button.textContent=same?'Save AI draft to personal notes':'Earlier-session AI draft (read only)';button.disabled=!same||working||!!pending||!eligible();
        button.onclick=()=>{if(button.disabled)return;keep({action:'save_note',body:{learner:s.learner,session_id:s.session_id,operation_id:crypto.randomUUID(),source_event_id:event.id}});submit()};rows.append(button);
      }
    }
    update();
  }
  function accept(data){
    const same=scope(host.snapshot())===scope(pending?.body);
    if(['send','vision'].includes(pending?.action)&&data.status==='COMPLETED'&&data.result?.request_id===pending.body.operation_id&&typeof data.result?.event_id==='string'&&data.result.event_id&&data.result?.provenance==='AI_DRAFT_UNVERIFIED'){
      if(pending.action==='vision'&&same)cameraStatus.textContent='Model response to the submitted frame received. Interpretation is unverified.';
      keep(null);if(same)$('[data-ai-history]').setAttribute('open','');message=!same?'Original request reconciled; return to its learner to read it.':data.result.provider_status==='incomplete'?'Partial AI response confirmed saved; it may be cut short and remains unverified.':'AI-generated response confirmed saved to this learner timeline. It remains unverified.';return true}
    if(pending?.action==='save_note'&&typeof data.result?.note_id==='string'&&data.result.note_id&&typeof data.result?.event_id==='string'&&data.result.event_id){keep(null);message=same?'AI draft explicitly saved to personal notes; still unverified.':'Original note save reconciled; return to its learner to read it.';return true}
    if(data.status==='UNKNOWN_OUTCOME'){canRetry=false;canLeave=false;message=data.error||'Original provider outcome remains unknown. Check the original result; do not send another question.';return false}
    if(data.found&&data.status==='FAILED_DEFINITE'&&data.event_id){keep(null);message=data.error||'AI provider request did not complete; the failure receipt is saved.';return true}
    if(pending?.action==='vision'&&data.found===false){
      canRetry=false;canLeave=true;message='No receipt found yet. Check again or explicitly leave this frame request. The frame cannot be resent.';return false;
    }
    canRetry=data.found===false;canLeave=false;
    message=canRetry?'No committed request was found. Retry the original request ID if you want to send it.':canLeave?'Earlier provider outcome is unknown. Leaving it keeps its audit record; a new question can make another provider call.':'AI request is still pending. Check its original result; do not resubmit.';return false;
  }
  async function submit(frame){
    if(!pending||working)return;working=true;canRetry=false;canLeave=false;message='Waiting for AI response and a durable save receipt.';sync();
    const request=pending,run=frame&&win.academyLiveVoice?.runId();
    try{
      const result=await host.textPost(request.action,frame?{...request.body,frame}:request.body);
      if(accept(result)&&run&&result.status==='COMPLETED'&&scope(host.snapshot())===scope(request.body))
        win.dispatchEvent(new CustomEvent('academy-camera-observation',{detail:{
          learner:request.body.learner,session_id:request.body.session_id,run_id:run,text:result.result.text
        }}));
    }
    catch(error){if(error.noCommit===true){keep(null);message=error.message}else message='AI save or provider outcome is unconfirmed. Check the original result; no automatic retry occurred.'}
    finally{working=false;sync()}
  }
  async function check(){
    if(!pending||working)return;working=true;update();try{accept(await host.textResult(pending.body))}catch{message='The original AI result could not be checked. Reconnect and check again.'}finally{working=false;sync()}
  }
  $('[data-ai-send]').onclick=()=>{if(!eligible()||!host.textEnabled()||working||pending||!question.value.trim())return;const s=host.snapshot();keep({action:'send',body:{learner:s.learner,session_id:s.session_id,operation_id:crypto.randomUUID(),...teachingRoleField(),message:question.value}});submit()};
  $('[data-ai-check]').onclick=check;
  $('[data-ai-retry]').onclick=()=>{if(canRetry)submit()};
  $('[data-ai-new]').onclick=()=>{if(!canLeave||working)return;keep(null);canLeave=false;canRetry=false;message='Earlier request remains unconfirmed in its timeline. A new question will use a new request ID.';sync()};
  question.addEventListener('input',update);win.addEventListener('academy-state',sync);sync();
  return{panel,sync,check,whenIdle:async()=>{while(working)await new Promise(resolve=>setTimeout(resolve,0))}};
}
