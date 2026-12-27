import {summarizeLocally,createDeviceMemoryQueue} from './local-memory.mjs?build=teaching-candidate-r8';

export function createDeviceContinuity({request,storage,report=()=>{},now=()=>performance.now()}){
  const queue=createDeviceMemoryQueue({storage,request}),contexts=new Map(),loads=new Map(),timers=new Map(),pendingTurns=new Map();
  let epoch=0;
  const key=(learner,id)=>learner+'|'+id;
  async function load(learner,id,{open=false}={}){
    const k=key(learner,id);
    if(loads.has(k))return loads.get(k);
    const start=now(),generation=epoch;
    const task=(async()=>{
      const owner=learner==='mr_vox_owner',path=owner?'/api/voice/conversation_device_context':'/api/voice/learner_device_context';
      const body=owner?{conversation_id:id,open}:{learner,session_id:id};
      let result=(await request(path,{method:'POST',body,timeoutMs:25000})).result;
      if(generation!==epoch)throw Error('Account changed.');
      if(!result||!/^[a-f0-9]{64}$/.test(result.scope_key||''))throw Error('Device context was not confirmed.');
      if(!['included','absent'].includes(result.outcome))return {outcome:result.outcome||'error',elapsed_ms:Math.round(now()-start)};
      if(queue.pending(result.scope_key)){
        const receipt=await queue.flush(result.scope_key);
        if(receipt.saved)result=(await request(path,{method:'POST',body,timeoutMs:25000})).result;
        else report('A previous memory save is pending. It will be retried after reconnecting.');
      }
      if(generation!==epoch)throw Error('Account changed.');
      const old=contexts.get(k),profile=result.automatic_profile;
      const session=profile?.sessions?.find(s=>s.session_id===id);
      const ctx={...result,learner,id,revision:profile?.revision||old?.revision||0,generation:session?.generation||old?.generation||0,
        turns:old?.turns||[],stagedCount:old?.stagedCount,finalStaged:old?.finalStaged,dirty:old?.dirty,elapsed_ms:Math.round(now()-start)};
      contexts.set(k,ctx);
      if(pendingTurns.has(k)){
        ctx.turns.push(...pendingTurns.get(k));pendingTurns.delete(k);
        if(ctx.turns.length){ctx.dirty=ctx.turns.length;void checkpoint(learner,id)}
      }
      report(result.outcome==='included'?'Medulla context loaded on this device.':
        result.outcome==='absent'?'Medulla found no saved context.':'Medulla context is unconfirmed.');
      return ctx;
    })().finally(()=>{if(loads.get(k)===task)loads.delete(k)});
    loads.set(k,task);return task;
  }
  function get(learner,id){return contexts.get(key(learner,id))}
  async function checkpoint(learner,id,{final=false,defer=false}={}){
    const ctx=get(learner,id);if(!ctx)return {saved:false,status:'context_unavailable'};
    const memory=summarizeLocally(ctx.turns);
    if(!memory)return {saved:false,skipped:true,status:'not_due'};
    const owner=learner==='mr_vox_owner',identity=owner?{conversation_id:id}:{learner,session_id:id};
    try{
      if(ctx.stagedCount!==ctx.turns.length||(owner&&final&&!ctx.finalStaged)){
        queue.stage(ctx.scope_key,{path:owner?'/api/voice/conversation_device_memory':'/api/voice/learner_device_memory',
          identity,memory,final:owner&&final,generation:++ctx.generation,revision:ctx.revision});
        ctx.stagedCount=ctx.turns.length;ctx.finalStaged=owner&&final;
      }
      if(defer)return {saved:false,status:'buffered'};
      clearTimeout(timers.get(key(learner,id)));timers.delete(key(learner,id));
      const result=await queue.flush(ctx.scope_key);
      if(result.saved){if(Number.isSafeInteger(result.revision))ctx.revision=result.revision;ctx.dirty=0}
      report(result.saved?'Medulla confirmed the device memory save.':'Memory is pending on this device.');
      return result;
    }catch{return {saved:false,status:'local_storage_unavailable'}}
  }
  function record(learner,id,user,assistant){
    const ctx=get(learner,id);if(!user?.trim()||!assistant?.trim())return;
    if(!ctx){
      const k=key(learner,id),rows=pendingTurns.get(k)||[];
      if(rows.length<40)rows.push({turn_number:rows.length+1,user:String(user).slice(0,10000),assistant:String(assistant).slice(0,10000)});
      pendingTurns.set(k,rows);return;
    }
    ctx.turns.push({turn_number:ctx.turns.length+1,user:String(user).slice(0,10000),assistant:String(assistant).slice(0,10000)});
    ctx.dirty=(ctx.dirty||0)+1;
    void checkpoint(learner,id,{defer:true});
    const k=key(learner,id);
    if(ctx.dirty>=3)void checkpoint(learner,id);
    else if(!timers.has(k))timers.set(k,setTimeout(()=>void checkpoint(learner,id),15000));
  }
  function syncTurns(learner,id,turns){
    const ctx=get(learner,id);if(ctx&&turns.length>ctx.turns.length)ctx.turns=turns;
  }
  function clear(){epoch++;for(const timer of timers.values())clearTimeout(timer);timers.clear();contexts.clear();loads.clear();pendingTurns.clear()}
  return {load,get,record,checkpoint,syncTurns,clear};
}
