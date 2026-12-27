// Provider-independent classroom turn policy. Playback completion owns the handoff.
export class TeacherFloor{
  constructor({send=()=>false,changed=()=>{}}={}){this.send=send;this.changed=changed;this.reset()}
  reset(){this.armed=false;this.queued=null;this.busy=false;this.responseId=null;this.waitingPlayback=false;this.closed=false;this.notify()}
  snapshot(){return{armed:this.armed,queued:this.queued,busy:this.busy,waitingPlayback:this.waitingPlayback,closed:this.closed}}
  notify(){this.changed(this.snapshot())}
  raiseHand(){if(this.closed||this.queued)return false;this.armed=!this.armed;this.notify();return this.armed}
  continueLesson(){if(this.closed||this.queued||this.armed)return false;this.queued='continue';this.flush();return true}
  askAboutView(){if(this.closed||this.queued||this.armed)return false;this.queued='visual';this.flush();return true}
  cancelPending(){this.queued=null;this.armed=false;this.notify()}
  commitQuestion(){if(this.closed||!this.armed||this.queued)return false;this.armed=false;this.queued='question';this.flush();return true}
  responseRequested(){this.busy=true;this.waitingPlayback=false;this.notify()}
  responseCreated(id){this.busy=true;this.responseId=id;this.waitingPlayback=false;this.notify()}
  responseDone(id,{hasAudio,hasTools=false}={}){
    if(this.closed||this.responseId!==id)return;
    if(hasTools){this.waitingPlayback=false;this.notify();return}
    if(hasAudio===false){this.release(id);return}
    this.waitingPlayback=true;this.notify();
  }
  playbackEnded(id){if(!this.closed&&this.responseId===id)this.release(id)}
  release(id){if(this.responseId!==id)return;this.busy=false;this.responseId=null;this.waitingPlayback=false;this.flush()}
  flush(){
    if(!this.closed&&!this.busy&&this.queued){const action=this.queued;this.queued=null;this.busy=true;this.responseId=null;try{if(this.send(action)===false)this.busy=false}catch{this.busy=false}}
    this.notify();
  }
  close(){this.closed=true;this.armed=false;this.queued=null;this.busy=false;this.responseId=null;this.waitingPlayback=false;this.notify()}
}
