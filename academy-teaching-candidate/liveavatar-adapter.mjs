import {loadLiveKit} from './livekit-sdk.mjs?build=teaching-candidate-r1';

const LIVEKIT_RATE=24000,OPEN=1;
const uuid=()=>globalThis.crypto?.randomUUID?.()||`${Date.now()}-${Math.random().toString(16).slice(2)}`;

function pcm24kBase64(input,sourceRate,btoaImpl=globalThis.btoa){
  const ratio=sourceRate/LIVEKIT_RATE,count=Math.floor(input.length/ratio),samples=new Int16Array(count);
  for(let i=0;i<count;i++){
    const from=Math.floor(i*ratio),to=Math.max(from+1,Math.min(input.length,Math.floor((i+1)*ratio)));
    let sum=0;for(let j=from;j<to;j++)sum+=input[j];
    const value=Math.max(-1,Math.min(1,sum/(to-from)));
    samples[i]=value<0?Math.round(value*32768):Math.round(value*32767);
  }
  let binary='';const bytes=new Uint8Array(samples.buffer);
  for(let i=0;i<bytes.length;i+=0x8000)binary+=String.fromCharCode(...bytes.subarray(i,Math.min(i+0x8000,bytes.length)));
  return btoaImpl(binary);
}

export class LiveAvatarOutputBridge{
  constructor({liveKit=null,loadSDK=loadLiveKit,WebSocketCtor=globalThis.WebSocket,AudioContextCtor=globalThis.AudioContext||globalThis.webkitAudioContext,
    MediaStreamCtor=globalThis.MediaStream,btoaImpl=globalThis.btoa,onRemoteVideoStream=()=>{},onRemoteAudioStream=()=>{},onEvent=()=>{},onStatus=()=>{},win=globalThis.window,doc=globalThis.document}={}){
    Object.assign(this,{liveKit,loadSDK,WebSocketCtor,AudioContextCtor,MediaStreamCtor,btoaImpl,onRemoteVideoStream,onRemoteAudioStream,onEvent,onStatus,win,doc});
    this.socketReady=false;this.sending=false;this.utteranceId=null;this.tracks=new Map();
  }
  async connect(session){
    if(!this.WebSocketCtor||!this.AudioContextCtor||!this.MediaStreamCtor)throw new Error('LiveAvatar needs secure browser audio/video support.');
    this.liveKit=this.liveKit||await this.loadSDK({win:this.win,doc:this.doc});
    if(typeof this.liveKit?.Room!=='function'||!this.liveKit.RoomEvent)throw new Error('LiveKit browser SDK is incomplete.');
    this.room=new this.liveKit.Room({adaptiveStream:true,dynacast:false});
    this.room.on(this.liveKit.RoomEvent.TrackSubscribed,track=>this.attachTrack(track));
    this.room.on(this.liveKit.RoomEvent.TrackUnsubscribed,track=>this.detachTrack(track));
    const socket=this.socket=new this.WebSocketCtor(session.ws_url);
    const socketReady=new Promise((resolve,reject)=>{
      const timer=setTimeout(()=>reject(new Error('LiveAvatar control channel timed out.')),20000);
      socket.addEventListener('message',event=>{
        let message;try{message=JSON.parse(event.data)}catch{return}
        if(message.type==='session.state_updated'&&message.state==='connected'){
          clearTimeout(timer);this.socketReady=true;resolve(true);this.keepAlive=setInterval(()=>this.send({type:'session.keep_alive'}),60000);
          if(this.voiceState)this.send({type:this.voiceState==='listening'?'agent.start_listening':'agent.stop_listening'});
        }
        if(message.type==='error')this.onEvent({phase:'renderer_error',event_key:message.event_id||uuid(),text:JSON.stringify({provider:'liveavatar',error_type:message.error?.type||'provider_error'})});
      });
      socket.addEventListener('error',()=>{clearTimeout(timer);reject(new Error('LiveAvatar control channel failed.'))},{once:true});
      socket.addEventListener('close',()=>{clearTimeout(timer);this.socketReady=false;if(!this.closing)reject(new Error('LiveAvatar control channel closed.'))},{once:true});
    });
    try{await Promise.all([this.room.connect(session.livekit_url,session.livekit_client_token),socketReady]);this.onStatus('connected');}
    catch(error){await this.stop();throw error}
  }
  attachTrack(track){
    const mediaTrack=track?.mediaStreamTrack;if(!mediaTrack||!['audio','video'].includes(track.kind))return;
    const stream=new this.MediaStreamCtor([mediaTrack]);this.tracks.set(track,stream);
    if(track.kind==='video')this.onRemoteVideoStream(stream);else this.onRemoteAudioStream(stream);
  }
  detachTrack(track){
    const stream=this.tracks.get(track);this.tracks.delete(track);
    if(track?.kind==='video')this.onRemoteVideoStream(null);else if(track?.kind==='audio')this.onRemoteAudioStream(null);
    for(const media of stream?.getTracks?.()||[])media.stop?.();
  }
  send(message){if(this.socketReady&&this.socket?.readyState===OPEN)try{this.socket.send(JSON.stringify(message));return true}catch{}return false}
  setVoiceState(state){
    this.voiceState=state;
    if(state==='listening'||state==='interrupted')this.send({type:'agent.start_listening'});
    else if(state==='speaking'||state==='responding')this.send({type:'agent.stop_listening'});
  }
  startUtterance(){this.sending=true;this.utteranceId=uuid()}
  endUtterance(){
    const id=this.utteranceId;this.sending=false;this.utteranceId=null;
    if(id)this.send({type:'agent.speak_end',event_id:id});
  }
  interrupt(){
    if(!this.sending&&!this.utteranceId)return false;
    const eventId=this.utteranceId||uuid();this.sending=false;this.utteranceId=null;
    return this.send({type:'agent.interrupt',event_id:eventId});
  }
  setSourceAudioStream(stream){
    this.releaseAudioGraph();if(!stream)return;
    const context=this.audioContext=new this.AudioContextCtor({latencyHint:'interactive'});
    const source=this.audioSource=context.createMediaStreamSource(stream),processor=this.processor=context.createScriptProcessor(4096,1,1),gain=this.silentGain=context.createGain();
    gain.gain.value=0;
    processor.onaudioprocess=event=>{
      if(!this.sending||!this.utteranceId||!this.socketReady||!this.socket||this.socket.bufferedAmount>512*1024)return;
      const audio=pcm24kBase64(event.inputBuffer.getChannelData(0),context.sampleRate,this.btoaImpl);
      this.send({type:'agent.speak',event_id:this.utteranceId,audio});
    };
    source.connect(processor);processor.connect(gain);gain.connect(context.destination);
    context.resume?.().catch?.(()=>{});
  }
  releaseAudioGraph(){
    if(this.processor)this.processor.onaudioprocess=null;
    try{this.audioSource?.disconnect()}catch{}try{this.processor?.disconnect()}catch{}try{this.silentGain?.disconnect()}catch{}
    this.audioSource=null;this.processor=null;this.silentGain=null;
    const context=this.audioContext;this.audioContext=null;context?.close?.().catch?.(()=>{});
  }
  async stop(){
    this.closing=true;this.sending=false;this.utteranceId=null;clearInterval(this.keepAlive);this.keepAlive=null;this.releaseAudioGraph();
    const socket=this.socket;this.socket=null;this.socketReady=false;
    try{socket?.close(1000,'owner stopped')}catch{}
    const room=this.room;this.room=null;
    try{await room?.disconnect()}catch{}
    for(const track of [...this.tracks.keys()])this.detachTrack(track);
    this.closing=false;this.onStatus('disconnected');
  }
}

export function createLiveAvatarAdapter({createConversation,host,getBinding,liveKit=null,WebSocketCtor,AudioContextCtor,MediaStreamCtor,btoaImpl,win=globalThis.window,doc=globalThis.document,
  onStatus=()=>{},onEvent=()=>{},onRemoteAudioStream=()=>{},onRemoteVideoStream=()=>{},onToolCall=()=>{},...conversationOptions}={}){
  if(typeof createConversation!=='function'||!host||typeof host.post!=='function')throw new TypeError('LiveAvatar requires the Academy OpenAI conversation and authenticated host.');
  let conversation,providerSession=null,closing=false,cleanupPromise=null;
  const bridge=new LiveAvatarOutputBridge({liveKit,WebSocketCtor,AudioContextCtor,MediaStreamCtor,btoaImpl,win,doc,
    onRemoteVideoStream,
    onRemoteAudioStream:stream=>{conversation?.setPlaybackStream?.(stream);onRemoteAudioStream(stream)},
    onEvent,onStatus:state=>{if(state==='connected')bridge.setVoiceState('listening')}});
  conversation=createConversation({...conversationOptions,
    onStatus:state=>{
      bridge.setVoiceState(state);onStatus(state);
      if(['disconnected','error','provider_error'].includes(state)&&!closing)void cleanupProviderSession();
    },
    onRemoteAudioStream:stream=>{onRemoteAudioStream(stream);try{bridge.setSourceAudioStream(stream)}catch(error){onEvent({phase:'renderer_error',event_key:uuid(),text:JSON.stringify({provider:'liveavatar',error_type:error?.name||'audio_bridge_error'})})}},
    onRemoteVideoStream:()=>{},
    onEvent:event=>{
      onEvent(event);
      if(event?.phase==='playback_started')bridge.startUtterance();
      else if(event?.phase==='playback_ended')bridge.endUtterance();
      else if(event?.phase==='interrupted')bridge.interrupt();
    },
    onToolCall
  });
  const cleanupProviderSession=()=>{
    if(cleanupPromise)return cleanupPromise;
    cleanupPromise=(async()=>{
      const session=providerSession;providerSession=null;
      await bridge.stop();
      if(session){
        const binding=session.binding;
        try{await host.post('liveavatar_stop',{learner:binding.learner,session_id:binding.session_id,operation_id:uuid(),run_id:session.runId,provider_session_id:session.session_id})}catch{}
      }
    })().finally(()=>{cleanupPromise=null});
    return cleanupPromise;
  };
  return{
    contractVersion:1,
    capabilities:{...conversation.capabilities,output:{...conversation.capabilities.output,video:'remote-track'}},
    async start(mint,options){
      closing=false;
      try{
        return await conversation.start(async()=>{
          const token=await mint(),binding=getBinding?.();
          if(!binding||!token?.run_id)throw new Error('OpenAI voice reservation is missing for LiveAvatar.');
          const result=await host.post('liveavatar_start',{learner:binding.learner,session_id:binding.session_id,operation_id:uuid(),run_id:token.run_id});
          providerSession={...result.session,runId:token.run_id,binding:{learner:binding.learner,session_id:binding.session_id}};
          await bridge.connect(result.session);
          return token;
        },options);
      }catch(error){conversation.stop('error');await cleanupProviderSession();throw error}
    },
    async stop(reason='disconnected'){closing=true;conversation.stop(reason);await cleanupProviderSession()},
    interrupt(reason){conversation.interrupt(reason);bridge.interrupt()},
    setMicrophoneEnabled(value){conversation.setMicrophoneEnabled(value)},
    setOutputMuted(value){conversation.setOutputMuted(value)},
    resumePlayback(){return conversation.resumePlayback()},
    shareObservation(text){return conversation.shareObservation(text)},
    setContext(value){return conversation.setContext(value)},
    setTools(value){return conversation.setTools(value)},
    sendToolResult(value){return conversation.sendToolResult(value)}
  };
}

export {pcm24kBase64};
