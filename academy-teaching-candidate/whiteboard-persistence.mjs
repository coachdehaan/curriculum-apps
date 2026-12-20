// Debounced, revision-aware Medulla persistence. A failed save remains unconfirmed.
export function createWhiteboardPersistence({request,getScope,apply,status=()=>{}}){
  const entries=new Map();let active=null;
  const scopeKey=s=>s.learner+'|'+s.session_id;
  const hash=async id=>[...new Uint8Array(await crypto.subtle.digest('SHA-256',new TextEncoder().encode(id)))].map(n=>n.toString(16).padStart(2,'0')).join('');
  const send=async(e,operation,payload,requestId)=>{
    const body={operation,request_id:requestId,learner:e.scope.learner,session_id:e.scope.session_id,payload};
    let r;
    for(let i=0;i<3;i++){
      r=await request('/api/medulla/whiteboard',{method:'POST',body,timeoutMs:18000});
      if(!['pending','claimed'].includes(r?.status))break;
    }
    return r?.status==='completed'?r.result:null;
  };
  async function load(e){
    if(e.loading)return e.loading;
    e.loading=(async()=>{
      try{
        e.key??=await hash(e.id);
        const r=await send(e,'whiteboard.get',{board_key:e.key},crypto.randomUUID());
        if(!r?.ok)throw Error('unavailable');
        e.revision=r.state?.revision||0;e.loaded=true;e.blocked=false;e.loadFailures=0;
        if(active===e&&!e.dirty&&r.state)apply(r.state);
        if(e.dirty&&r.state){
          const all=[...r.state.marks,...e.value.marks],unique=[...new Map(all.map(m=>[JSON.stringify(m),m])).values()];
          if(unique.length>24){e.blocked=true;status('Board has too many saved marks to merge. Reopen it before saving.');return false}
          e.value={...e.value,marks:unique};if(active===e)apply({...e.value,revision:e.revision});
        }
        return true;
      }catch{
        e.loadFailures=(e.loadFailures||0)+1;
        if(active===e&&e.loadFailures<3){status('Reconnecting board storage.');setTimeout(()=>{if(active===e&&!e.loaded)void load(e).then(ok=>{if(ok&&e.dirty)void flush(e)})},1500*e.loadFailures)}
        else if(active===e)status('Board saving is unavailable. Your changes remain on this page.');return false
      }
      finally{e.loading=null}
    })();return e.loading;
  }
  async function flush(e){
    if(e.timer){clearTimeout(e.timer);e.timer=null}
    if(!e.dirty||e.saving||e.blocked)return;
    e.saving=true;
    try{
      if(!e.loaded&&!await load(e))return;
      while(e.dirty&&!e.blocked){
        const version=e.version,value=structuredClone(e.value);
        if(!e.pending)e.pending={id:crypto.randomUUID(),payload:{board_key:e.key,expected_revision:e.revision,...value},version};
        const r=await send(e,'whiteboard.save',e.pending.payload,e.pending.id);
        if(r?.error_code==='whiteboard_revision_conflict'){
          e.blocked=true;e.pending=null;if(active===e)status('Board changed in another session. Reopen it before saving.');return;
        }
        if(!r?.saved||!Number.isSafeInteger(r.state?.revision))throw Error('unconfirmed');
        e.revision=r.state.revision;const savedVersion=e.pending.version;e.pending=null;
        if(e.version===savedVersion)e.dirty=false;
        if(active===e&&!e.dirty)status('Board changes saved to Medulla.');
      }
    }catch{if(active===e)status('Board save unconfirmed. Make another change to retry.')}
    finally{e.saving=false}
  }
  function open(id){
    const s=getScope();if(!s.active||!id||id==='empty'){active=null;return}
    const k=scopeKey(s)+'|'+id;if(active?.k===k)return;
    if(active?.dirty)void flush(active);
    let e=entries.get(k);
    if(!e){e={k,id,scope:{learner:s.learner,session_id:s.session_id},revision:0,version:0,dirty:false};entries.set(k,e)}
    active=e;
    if(e.blocked){e.blocked=false;e.loaded=false;e.dirty=false;e.pending=null}
    status('');
    if(e.loaded){return}
    void load(e).then(ok=>{if(ok&&e.dirty)void flush(e)});
  }
  function change(id,value){
    const s=getScope();if(!s.active||!active||active.id!==id||active.k!==scopeKey(s)+'|'+id)return;
    const e=active;e.value=structuredClone(value);e.version++;e.dirty=true;
    if(e.timer)clearTimeout(e.timer);e.timer=setTimeout(()=>void flush(e),1200);
  }
  return{open,change,flush:()=>active?flush(active):Promise.resolve()};
}
