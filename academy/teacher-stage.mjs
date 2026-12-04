import {mountAITextPanel} from './ai-text-ui.mjs';
// Stage presentation and a separate Academy-backed text controller; no provider key here.
export function mountTeacherStage({host=window.academyVoiceHost,doc=document,win=window}={}){
  const stage=doc.getElementById('teacher-stage-shell'),dock=doc.getElementById('teacher-dock');
  const video=doc.getElementById('vox-teacher-video'),empty=stage.querySelector('[data-video-empty]');
  const videoStatus=stage.querySelector('[data-video-status]'),voiceStatus=stage.querySelector('[data-stage-voice]');
  const cue=stage.querySelector('[data-stage-cue]'),caption=stage.querySelector('[data-video-caption]');
  const phases={responding:'Vox is preparing a response',disconnected:'Voice not connected',connecting:'Voice connecting',listening:'Voice listening',speaking:'Vox speaking',interrupted:'Interrupted — listening',playback_blocked:'Audio needs a click',provider_error:'Voice provider error',error:'Voice connection failed'};
  const watchedTracks=new WeakSet();
  function place(parent){if(stage.parentNode!==parent)parent.append(stage)}
  function park(){place(dock)}
  function media(){
    const tracks=video.srcObject?.getVideoTracks?.()||[];
    for(const t of tracks)if(!watchedTracks.has(t)){watchedTracks.add(t);for(const event of ['ended','mute','unmute'])t.addEventListener?.(event,media)}
    const live=tracks.some(t=>t.readyState==='live'&&!t.muted&&t.enabled!==false)&&video.videoWidth>0&&video.readyState>=2;
    video.hidden=!live;empty.hidden=live;
    videoStatus.textContent=live?'Live video stream connected':'Teacher avatar';
    // A renderer must supply a live track and a decoded frame. A token is not video.
    if(live)videoStatus.dataset.connected='true';else videoStatus.dataset.connected='false';
    const p=host.presentation();
    stage.dataset.voicePhase=p.voice_phase;
    caption.textContent=live?'Teacher video connected.':
      p.voice_phase==='speaking'?'Mr. Vox is speaking. You can interrupt.':
      p.voice_phase==='listening'?'Listening for your question.':
      p.voice_phase==='responding'?'Preparing a chemistry response.':
      p.opened?'Your chemistry lesson is open.':'Open the lesson for synchronized notes. Live Vox is not connected.';
  }
  function sync(){
    const p=host.presentation(),slot=doc.querySelector('[data-teacher-slot]');
    if(p.view==='lesson'&&slot){place(slot);stage.hidden=false}else{park();stage.hidden=true}
    cue.textContent=p.opened?'Section '+(p.cue_index+1)+' · '+p.cue_label:'CHEM-01 · Open your lesson';
    voiceStatus.textContent=phases[p.voice_phase]||'Voice not connected';
    media();
  }
  for(const event of ['loadeddata','playing','emptied','ended'])video.addEventListener(event,media);
  video.addEventListener('error',()=>{video.hidden=true;empty.hidden=false;videoStatus.dataset.connected='false';videoStatus.textContent='Video playback error'});
  win.addEventListener('academy-state',sync);
  win.addEventListener('academy-teacher-state',sync);
  sync();
  return{park,sync,videoElement:video};
}
if(typeof window!=='undefined'&&window.academyVoiceHost){window.academyTeacherStage=mountTeacherStage();mountAITextPanel()}
