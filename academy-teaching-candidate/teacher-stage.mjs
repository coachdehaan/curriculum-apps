import {mountAITextPanel} from './ai-text-ui.mjs';
import {mountAvatarRenderer} from './vox-avatar.mjs';
import {assertAvatarRenderer} from './avatar-renderer.mjs?build=teaching-candidate-r1';
import {mountLessonCamera} from './lesson-camera.mjs?build=teaching-candidate-r1';

// Academy owns teacher identity and lesson placement. The replaceable renderer owns
// only the browser face; a decoded live teacher video always takes precedence.
export function mountTeacherStage({host=window.academyVoiceHost,doc=document,win=window,createAvatar=mountAvatarRenderer}={}){
  const stage=doc.getElementById('teacher-stage-shell'),dock=doc.getElementById('teacher-dock');
  const video=doc.getElementById('vox-teacher-video'),canvas=stage.querySelector('[data-avatar-canvas]');
  video.muted=true;video.playsInline=true;
  const empty=stage.querySelector('[data-video-empty]'),controls=stage.querySelector('[data-avatar-controls]');
  const fileInput=stage.querySelector('[data-avatar-file]'),saveButton=stage.querySelector('[data-avatar-save]');
  const forgetButton=stage.querySelector('[data-avatar-forget]'),avatarStatus=stage.querySelector('[data-avatar-status]');
  const videoStatus=stage.querySelector('[data-video-status]'),voiceStatus=stage.querySelector('[data-stage-voice]');
  const cue=stage.querySelector('[data-stage-cue]'),caption=stage.querySelector('[data-video-caption]');
  const canRender=typeof canvas?.getContext==='function'||createAvatar!==mountAvatarRenderer;
  const avatarRenderer=canRender?assertAvatarRenderer(createAvatar({canvas,status:avatarStatus,empty,controls,fileInput,saveButton,forgetButton,win})):null;
  const phases={responding:'Vox is preparing a response',disconnected:'Voice not connected',connecting:'Voice connecting',listening:'Voice listening',speaking:'Vox speaking',interrupted:'Interrupted — listening',playback_blocked:'Audio needs a click',provider_error:'Voice provider error',error:'Voice connection failed'};
  const watchedTracks=new WeakSet();
  function place(parent){if(stage.parentNode!==parent)parent.append(stage)}
  function park(){place(dock)}
  function media(){
    const tracks=video.srcObject?.getVideoTracks?.()||[];
    for(const t of tracks)if(!watchedTracks.has(t)){watchedTracks.add(t);for(const event of ['ended','mute','unmute'])t.addEventListener?.(event,media)}
    const live=tracks.some(t=>t.readyState==='live'&&!t.muted&&t.enabled!==false)&&video.videoWidth>0&&video.readyState>=2;
    const hasAvatar=avatarRenderer?.hasAvatar===true;
    video.hidden=!live;if(canvas)canvas.hidden=!hasAvatar||live;empty.hidden=live||hasAvatar;
    videoStatus.textContent=live?'Live video stream connected':hasAvatar?'Temporary licensed face model':'Loading licensed human model';
    videoStatus.dataset.connected=live?'true':'false';
    const p=host.presentation();
    stage.dataset.voicePhase=p.voice_phase;
    caption.textContent=live?'Teacher video connected.':
      p.voice_phase==='speaking'?'Mr. Vox is speaking. You can interrupt.':
      p.voice_phase==='listening'?'Listening for you.':
      p.voice_phase==='responding'?'Mr. Vox is preparing a response.':
      p.view==='conversation'?'Private owner conversation.':p.opened?'Your chemistry lesson is open.':'Open your lesson or start a private conversation.';
    avatarRenderer?.setVisible(!stage.hidden&&!live);
  }
  function sync(){
    const p=host.presentation(),slot=p.view==='conversation'?doc.querySelector('[data-conversation-teacher-slot]'):doc.querySelector('[data-teacher-slot]');
    if((p.view==='lesson'||p.view==='conversation')&&slot){place(slot);stage.hidden=false}else{park();stage.hidden=true}
    cue.textContent=p.view==='conversation'?'PRIVATE OWNER CONVERSATION':p.opened?'Section '+(p.cue_index+1)+' · '+p.cue_label:'CHEM-01 · Open your lesson';
    voiceStatus.textContent=phases[p.voice_phase]||'Voice not connected';
    media();
  }
  function setVideoStream(stream){
    if(video.srcObject===stream)return;
    video.srcObject=stream||null;
    if(stream)video.play?.().catch?.(()=>{videoStatus.textContent='Teacher video playback needs a click';media()});
    else video.pause?.();
    media();
  }
  for(const event of ['loadeddata','playing','emptied','ended'])video.addEventListener(event,media);
  video.addEventListener('error',()=>{videoStatus.textContent='Teacher video playback error';media()});
  win.addEventListener('academy-state',sync);
  win.addEventListener('academy-teacher-state',sync);
  sync();
  if(typeof doc.createElement==='function')mountLessonCamera({stage,host,win,doc});
  return{contractVersion:1,park,sync,videoElement:video,avatarRenderer,setVideoStream,
    setVoiceState(state){avatarRenderer?.setVoiceState(state)},
    setAudioStream(stream){avatarRenderer?.setAudioStream(stream)},
    setExpression(value){avatarRenderer?.setExpression(value)}};
}
if(typeof window!=='undefined'&&window.academyVoiceHost){window.academyTeacherStage=mountTeacherStage();mountAITextPanel()}
