// Runs in the browser. Only short, grounded observations leave the device.
const stop=new Set('about after again also been could from have just more that their them then there these they this want were what when where which will with would your'.split(' '));
const clean=s=>String(s||'').replace(/[\u0000-\u001f<>]/g,' ').replace(/\s+/g,' ').trim();
const classify=s=>{
  if(/\b(actually|correction|instead|was wrong|incorrect)\b/i.test(s))return 'correction';
  if(/\b(struggl\w*|confus\w*|don.t understand|difficult|stuck|unsure)\b/i.test(s))return 'struggle';
  if(/\b(next|tomorrow|plan to|will try|need to|should)\b/i.test(s))return 'next_step';
  if(/\b(goal|want to|working on|aim to)\b/i.test(s))return 'goal';
  if(/\b(understand|figured out|got it|success|solved|can now)\b/i.test(s))return 'success';
  if(/\b(prefer|like to|my preference|rather)\b/i.test(s))return 'preference';
  return 'fact';
};
function topic(s){
  const words=s.toLowerCase().match(/[a-z]{4,}/g)||[];
  return (words.filter(w=>!stop.has(w)).slice(0,3).join(' ')||'General').slice(0,64);
}
export function summarizeLocally(turns=[],unpaired=[]){
  const rows=[...turns.map(t=>({n:t.turn_number,text:t.user})),...unpaired.filter(t=>t.speaker==='user').map(t=>({n:t.turn_number,text:t.text}))]
    .sort((a,b)=>a.n-b.n);
  const observations=[],seen=new Set(),summaries=[];
  for(const row of rows){
    if(!Number.isSafeInteger(row.n)||row.n<1)continue;
    for(const sentence of clean(row.text).split(/(?<=[.!?])\s+/)){
      const s=sentence.replace(/^(?:please\s+)?(?:remember(?: that)?\s*[:,]?\s*)/i,'').trim();
      if(s.length<6||/^(?:hello|thank you|thanks|goodbye|bye)\b/i.test(s))continue;
      const key=s.toLowerCase();if(seen.has(key))continue;seen.add(key);
      const category=classify(s);
      // Questions are useful session context, but do not establish facts.
      if(s.endsWith('?')||/^(?:explain|describe|show|tell|help|can you|please explain)\b/i.test(s)){
        summaries.push(s.slice(0,180));continue;
      }
      if(s.length<12){summaries.push(s);continue}
      summaries.push(s.slice(0,180));
      if(observations.length<8)observations.push({category,topic:topic(s),text:s.slice(0,240),evidence:'directly_stated',confidence:1,turn_numbers:[row.n]});
    }
  }
  const lastReply=String(turns.at(-1)?.assistant||'').replace(/\s+/g,' ').trim().slice(0,220);
  const summary=summaries.length?[summaries.slice(-4).join(' '),lastReply?'Vox replied: '+lastReply:''].filter(Boolean).join(' ').slice(0,800):'';
  return summary?{summary,observations}:null;
}

// Persist only bounded summaries until the authenticated scope confirms a save.
export function createDeviceMemoryQueue({storage,request,makeId=()=>crypto.randomUUID()}){
  const key=scope=>'vox-pending-memory-v1:'+scope;
  const read=scope=>{try{const a=JSON.parse(storage.getItem(key(scope))||'[]');return Array.isArray(a)?a:[]}catch{return []}};
  const write=(scope,items)=>{if(items.length)storage.setItem(key(scope),JSON.stringify(items));else storage.removeItem(key(scope))};
  const active=new Map();
  function stage(scope,{path,identity,memory,final=false,generation=1,revision=0}){
    if(!/^[a-f0-9]{64}$/.test(scope)||!memory)return;
    const items=read(scope),last=items.at(-1);
    const item={path,identity,memory,final,generation,revision,operation_id:makeId().replaceAll('-',''),attempted:false};
    if(last&&!last.attempted&&JSON.stringify(last.identity)===JSON.stringify(identity))items[items.length-1]=item;
    else items.push(item);
    if(items.length>20)throw Error('Pending memory storage is full. Reconnect to Medulla before continuing.');
    write(scope,items);
  }
  function flush(scope){
    if(active.has(scope))return active.get(scope);
    const work=(async()=>{
      let revision=null,lastGeneration=null;
      for(;;){
        const items=read(scope),item=items[0];if(!item)return {saved:true,revision,generation:lastGeneration};
        if(!item.attempted){
          if(revision!==null)item.revision=revision;
          if(lastGeneration&&(item.identity.conversation_id||item.identity.session_id)===lastGeneration.id)item.generation=Math.max(item.generation,lastGeneration.value+1);
          item.attempted=true;write(scope,items);
        }
        let response;
        try{response=await request(item.path,{method:'POST',body:{...item.identity,operation_id:item.operation_id,expected_revision:item.revision,
          generation:item.generation,final_session:item.final,...item.memory}})}catch{return {saved:false,status:'unconfirmed'}}
        const result=response?.result||{};
        if(result.saved!==true)return {saved:false,status:result.status||result.error_code||'unconfirmed'};
        revision=result.memory_revision;lastGeneration={id:item.identity.conversation_id||item.identity.session_id,value:item.generation};
        const current=read(scope);if(current[0]?.operation_id!==item.operation_id)return {saved:false,status:'queue_changed'};
        current.shift();write(scope,current);
      }
    })().finally(()=>active.delete(scope));
    active.set(scope,work);return work;
  }
  return {stage,flush,pending:scope=>read(scope).length};
}
