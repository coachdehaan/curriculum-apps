import {OpenAIRealtimeVoice} from './realtime-voice.mjs?build=vox-v1-20261211-r3';

// Stable controller; the existing Academy owns identity, state and timeline writes.
export function mountVoicePanel({host=window.academyVoiceHost,panel=document.getElementById('vox-live-panel'),doc=document,win=window,media=navigator.mediaDevices,Peer=window.RTCPeerConnection,createVoice=options=>new OpenAIRealtimeVoice(options)}={}){
  const $=selector=>panel.querySelector(selector),label=$('[data-voice-status]'),saved=$('[data-voice-save-status]'),rows=$('[data-voice-rows]');
  const supported=!!media?.getUserMedia&&typeof Peer==='function'&&win.isSecureContext;
  let binding=null,queue=[],flushing=null,transportState='disconnected',attempted=false,saveFailed=false,lastError='',micMuted=false,audioMuted=false;
  const observedTranscripts=new Map(),confirmedTranscripts=new Map();
  const scope=s=>s?JSON.stringify([s.learner,s.session_id]):'';
  const isTranscript=item=>item.action==='event'&&['assistant_transcript','question_transcript'].includes(item.body.phase);
  function record(map,key,id){if(!map.has(key))map.set(key,new Set());map.get(key).add(id)}
  const active=()=>['connecting','responding','listening','speaking','interrupted','playback_blocked'].includes(transportState);
  const phrases={responding:'Mr. Vox is preparing a response. You can interrupt.',connecting:'Connecting to Mr. Vox…',listening:'Listening — speak to Mr. Vox.',speaking:'Mr. Vox is speaking. You can interrupt.',playback_blocked:'Audio needs a click. Choose Play voice.',disconnected:'Microphone and voice stopped. You can continue by text.',error:'Voice connection failed. Microphone stopped. You can continue by text.',provider_error:'The voice provider reported an error. Microphone stopped. You can continue by text.'};
  function status(){
    const s=host.snapshot(),available=s&&s.view==='lesson'&&s.purpose==='LEARNING'&&s.connected!==false&&!s.busy&&!s.pending;
    $('[data-voice-start]').hidden=!s;
    $('[data-voice-start]').disabled=!supported||!host.enabled()||!available||active()||attempted||queue.length>0;
    // Stop remains usable during every Academy save and re-render.
    $('[data-voice-stop]').disabled=!active();
    $('[data-voice-interrupt]').disabled=!['responding','speaking'].includes(transportState);
    $('[data-voice-mic]').disabled=!active();
    $('[data-voice-audio]').disabled=!active();
    $('[data-voice-mic]').textContent=micMuted?'Unmute microphone':'Mute microphone';
    $('[data-voice-audio]').textContent=audioMuted?'Unmute audio':'Mute audio';
    $('[data-voice-mic]').setAttribute('aria-pressed',String(micMuted));
    $('[data-voice-audio]').setAttribute('aria-pressed',String(audioMuted));
    $('[data-voice-play]').hidden=transportState!=='playback_blocked';
    $('[data-voice-retry]').hidden=!saveFailed||queue.length===0;
    $('[data-voice-retry]').disabled=!!s?.busy||!!s?.pending||!!flushing;
    if(active()||attempted||lastError)label.textContent=lastError||(transportState==='interrupted'?'Interrupted — listening.':phrases[transportState]);
    else if(!supported)label.textContent='Microphone unavailable here. You can continue by text.';
    else if(!host.enabled())label.textContent='Live voice is not configured for this private classroom.';
    else if(!available)label.textContent='Open a learning lesson to talk to Mr. Vox.';
    else label.textContent='Ready to connect. The microphone starts only when you choose Start.';
    const key=scope(s),confirmed=confirmedTranscripts.get(key)?.size||0,observed=observedTranscripts.get(key)?.size||0;
    saved.textContent=saveFailed?'Timeline save unconfirmed. Retry the original save before leaving this page.':queue.length?'Saving voice timeline…':confirmed?`${confirmed} transcript${confirmed===1?'':'s'} confirmed saved; AI text remains unverified.`:observed?'Transcript observed; save not yet confirmed.':host.voiceEvents().some(e=>e.learner_id===s?.learner&&e.session_id===s?.session_id)?'Saved transcript history retrieved for this session.':binding?.reserved&&scope(binding)===key?'Voice session reserved. No transcript received or confirmed saved.':'No voice transcript received for this session.';
  }
  function flush(){
    if(flushing)return flushing;
    flushing=(async()=>{
      try{
        while(queue.length){
          const item=queue[0],receipt=await host.post(item.action,item.body);
          if(isTranscript(item)){
            const id=receipt?.result?.event_id;
            if(typeof id!=='string'||!id)throw Error('Transcript save receipt missing');
            record(confirmedTranscripts,scope(item.body),id);
          }
          queue.shift();
        }
        saveFailed=false;
      }catch{saveFailed=true}
      finally{flushing=null;sync()}
    })();
    return flushing;
  }
  function enqueue(action,fields,snapshot=binding){
    if(!snapshot)return;
    const item={action,body:{learner:snapshot.learner,session_id:snapshot.session_id,operation_id:crypto.randomUUID(),...fields}};
    if(isTranscript(item))record(observedTranscripts,scope(item.body),item.body.event_key);
    queue.push(item);
    status();flush();
  }
  const voice=createVoice({media:media||{},Peer:Peer||null,fetchImpl:win.fetch.bind(win),
    onStatus:s=>{
      const wasActive=active();
      transportState=s;
      if(!active())attempted=false;
      if(wasActive&&!active())win.dispatchEvent(new Event('academy-class-stopped'));
      host.onVoiceState?.(s);
      win.academyTeacherStage?.setVoiceState?.(s);
      if(s==='connecting')lastError='';
      status();
    },
    onRemoteAudioStream:stream=>win.academyTeacherStage?.setAudioStream?.(stream),
    onEvent:e=>{if(binding?.reserved)enqueue('event',{run_id:binding.run_id,...e})}
  });
  async function start(){
    status();if($('[data-voice-start]').disabled)return;
    const snapshot=host.snapshot(),run=binding={...snapshot,run_id:crypto.randomUUID(),reserved:false};
    try{
      await voice.start(async()=>{
        const current=host.snapshot();
        if(!current||current.view!=='lesson'||current.session_id!==run.session_id||current.learner!==run.learner||current.cue_index!==run.cue_index||current.purpose!=='LEARNING')throw Error('The lesson changed. Voice stayed stopped.');
        attempted=true;
        const token=await host.post('start',{learner:run.learner,session_id:run.session_id,operation_id:run.run_id});
        run.reserved=true;
        if(!active())enqueue('event',{run_id:run.run_id,event_key:'cancelled-before-connect',phase:'cancelled',text:'Stopped before voice connected.'},run);
        return token;
      });
    }catch(e){lastError=e.message}
    status();
  }
  function sync(){
    const s=host.snapshot(),slot=doc.querySelector('[data-vox-slot]'),dock=doc.getElementById('voice-dock');
    panel.hidden=!slot;
    if(slot)slot.append(panel);else if(dock)dock.append(panel);
    const termination=!s?'academy_state_missing':s.learner!==binding?.learner?'learner_changed':s.session_id!==binding?.session_id?'session_changed':s.connected===false?'connection_lost':s.purpose!=='LEARNING'?'session_purpose_changed':s.view!=='lesson'?'left_lesson':null;
    if(active()&&termination)voice.stop(termination);
    rows.replaceChildren();
    for(const event of host.voiceEvents()){
      const p=doc.createElement('p');
      p.textContent=(event.kind==='voice.assistant_transcript'?'Mr. Vox · AI draft: ':'You · unverified transcript: ')+event.payload.text;
      rows.append(p);
      if(event.kind==='voice.assistant_transcript'){
        const b=doc.createElement('button');b.textContent='Save draft to personal notes';
        const sameSession=event.session_id===s?.session_id;
        b.disabled=queue.length>0||!!s?.busy||!!s?.pending||s?.purpose!=='LEARNING'||!sameSession;
        if(!sameSession)b.textContent='Earlier-session draft (read only)';
        b.onclick=()=>{if(queue.length||b.disabled)return;enqueue('save_note',{source_event_id:event.id},host.snapshot())};
        rows.append(b);
      }
    }
    status();
  }
  $('[data-voice-start]').onclick=start;
  $('[data-voice-stop]').onclick=()=>voice.stop();
  $('[data-voice-interrupt]').onclick=()=>voice.interrupt();
  $('[data-voice-play]').onclick=()=>voice.resumePlayback();
  $('[data-voice-mic]').onclick=()=>{if(!active())return;micMuted=!micMuted;voice.setMicrophoneEnabled(!micMuted);status()};
  $('[data-voice-audio]').onclick=()=>{if(!active())return;audioMuted=!audioMuted;voice.setOutputMuted(audioMuted);status()};
  $('[data-voice-expand]').onclick=async()=>{
    const stage=doc.getElementById('teacher-stage-shell');
    try{if(doc.fullscreenElement)await doc.exitFullscreen();else if(stage?.requestFullscreen)await stage.requestFullscreen();else label.textContent='Teacher expansion is unavailable in this browser.'}catch{label.textContent='Teacher expansion was not allowed by this browser.'}
  };
  $('[data-voice-retry]').onclick=flush;
  win.addEventListener('academy-camera-observation',event=>{
    const observed=event.detail;
    if(active()&&binding?.reserved&&observed?.run_id===binding.run_id&&scope(observed)===scope(binding))
      voice.shareObservation(observed.text);
  });
  doc.getElementById('learner').addEventListener('change',()=>voice.stop());
  win.addEventListener('pagehide',()=>voice.stop());
  win.addEventListener('academy-state',sync);
  sync();
  return{sync,start,runId:()=>active()&&binding?.reserved?binding.run_id:null,stop:()=>voice.stop(),whenIdle:()=>flushing||Promise.resolve()};
}
if(typeof window!=='undefined'&&window.academyVoiceHost){
  window.academyLiveVoice=mountVoicePanel();
  window.academyVoiceHost.refreshControls?.();
}
