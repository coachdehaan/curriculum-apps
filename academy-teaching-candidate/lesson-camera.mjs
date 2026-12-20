import {captureCameraFrame} from './camera-frame.mjs?build=teaching-candidate-r4';
// Camera frames are sampled only after an explicit sharing action in a lesson.
export function mountLessonCamera({stage,host,win=window,doc=document,media=navigator.mediaDevices,setIntervalFn=setInterval,clearIntervalFn=clearInterval}={}){
  const panel=doc.createElement('section');panel.className='lesson-camera';panel.setAttribute('aria-label','Lesson camera');
  panel.innerHTML='<details><summary>Share a lesson camera view</summary><p>With your permission, a low-resolution still of your camera is sent to OpenAI during the active lesson. Avoid faces, private information and bystanders. Sharing stops when you stop voice or leave the lesson.</p><video muted playsinline hidden></video><div class="form-actions"><button type="button" data-camera-start>Start camera &amp; share sampled views</button><button type="button" data-camera-ask disabled>Ask Vox about the view</button><button type="button" data-camera-stop disabled>Stop camera sharing</button></div><p role="status" aria-live="polite" data-camera-status>Camera off. Nothing is shared.</p></details>';
  stage.append(panel);
  const $=s=>panel.querySelector(s),video=$('video'),status=$('[data-camera-status]'),start=$('[data-camera-start]'),stopButton=$('[data-camera-stop]'),ask=$('[data-camera-ask]');
  let stream=null,timer=null,epoch=0,scope='',lastStatus='';
  const lessonScope=()=>{const s=host.snapshot();return s?.view==='lesson'&&s.purpose==='LEARNING'?JSON.stringify([s.learner,s.session_id]):''};
  const voice=()=>win.academyLiveVoice;
  function controls(){start.disabled=!!scope||!media?.getUserMedia||!lessonScope()||!voice()?.canShareVisualFrames?.();stopButton.disabled=!scope;ask.disabled=!stream||lastStatus!=='sent'}
  function stop(reason='Camera off. Nothing is shared.'){
    ++epoch;if(timer!==null)clearIntervalFn(timer);timer=null;
    if(stream&&scope===lessonScope())voice()?.endVisualSharing?.();
    stream?.getTracks().forEach(track=>track.stop());stream=null;video.pause?.();video.srcObject=null;video.hidden=true;
    voice()?.clearVisualFrames?.();scope='';lastStatus='';status.textContent=reason;controls();
  }
  function sample(){
    if(!stream||scope!==lessonScope()||!voice()?.canShareVisualFrames?.()){stop('Sharing stopped because the lesson or voice session changed.');return}
    if(video.readyState<2||!video.videoWidth)return;
    try{
      const frame=captureCameraFrame(video,{doc});if(!frame)return;
      const result=voice().shareVisualFrame(frame);
      lastStatus=result;status.textContent=({sent:'A sampled view was sent to the voice session. Ask Vox what is visible.',queued:'Latest view is waiting for Vox to finish speaking.',rate_limited:'View rate limit reached. Waiting for the next sample.',backpressure:'Voice connection is busy. Waiting for the next sample.',limit_reached:'Session view limit reached. Stop and start a new voice session.'})[result]||'View was not sent. Check the voice connection.';
      if(result==='limit_reached'||result===false){stop(status.textContent);return}
    }catch{stop('Camera image could not be shared.');return}
    controls();
  }
  async function begin(){
    if(start.disabled)return;const attempt=++epoch;scope=lessonScope();status.textContent='Requesting camera permission…';controls();
    win.dispatchEvent(new Event('academy-provider-capture-start'));
    try{
      const captured=await media.getUserMedia({video:{width:{ideal:320},height:{ideal:240},frameRate:{ideal:5}},audio:false});
      if(attempt!==epoch||scope!==lessonScope()||!voice()?.canShareVisualFrames?.()){captured.getTracks().forEach(t=>t.stop());if(attempt===epoch)stop('Lesson voice changed before the camera was ready.');return}
      stream=captured;video.srcObject=stream;video.hidden=false;await video.play();
      if(attempt!==epoch)return;
      for(const track of stream.getVideoTracks())track.addEventListener?.('ended',()=>stop('Camera disconnected. Sharing stopped.'));
      sample();if(stream)timer=setIntervalFn(sample,5000);
    }catch{if(attempt===epoch)stop('Camera permission or playback failed. Nothing is shared.')}
  }
  start.addEventListener('click',begin);stopButton.addEventListener('click',()=>stop());
  ask.addEventListener('click',()=>{if(!voice()?.requestVisualReply?.())status.textContent='Vox is busy or voice is disconnected. Ask aloud when ready.'});
  const sync=()=>{panel.hidden=!lessonScope();if((stream||scope)&&scope!==lessonScope())stop('Sharing stopped because the lesson changed.');controls()};
  win.addEventListener('academy-state',sync);win.addEventListener('academy-teacher-state',sync);win.addEventListener('academy-class-stopped',()=>stop('Voice stopped. Camera sharing stopped.'));
  win.addEventListener('pagehide',()=>stop());doc.addEventListener('visibilitychange',()=>{if(doc.hidden&&(stream||scope))stop('Sharing stopped when the page was hidden.')});
  win.addEventListener('academy-visual-frame-status',e=>{if(!stream)return;lastStatus=e.detail?.status||'';status.textContent=lastStatus==='sent'?'A sampled view was sent to the voice session. Ask Vox what is visible.':'Camera sharing: '+lastStatus.replaceAll('_',' ')+'.';controls()});
  sync();return{stop,sync,begin,sample,panel};
}
