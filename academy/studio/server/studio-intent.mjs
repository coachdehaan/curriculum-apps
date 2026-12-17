// Separate server worker. Never mount in the Academy learner router.
// Inject trusted authorization and an atomic, per-owner quota function at deployment.
export function studioIntent({verify,consume,apiKey,origin,fetchImpl=fetch,model='gpt-4.1-mini'}){
  const gestures=['attend','nod','consider','question'];
  return async request=>{
    const u=new URL(request.url);
    const reply=(status,data={})=>Response.json(data,{status,headers:{'Cache-Control':'no-store','X-Content-Type-Options':'nosniff'}});
    if(u.pathname!=='/api/studio/intent'||u.search)return reply(404);
    if(request.method!=='POST')return reply(405);
    if(!origin||request.headers.get('origin')!==origin||u.origin!==origin)return reply(403);
    if(!apiKey||!verify||!consume)return reply(503);
    const auth=request.headers.get('authorization')||'';
    if(!/^Bearer [^\s]{16,4096}$/.test(auth))return reply(401);
    if(!/^application\/json(?:;|$)/i.test(request.headers.get('content-type')||''))return reply(415);
    try{
      const owner=await verify(auth.slice(7));
      if(!owner?.sub||owner.aud!=='studio'||owner.role!=='owner'||!Number.isFinite(owner.exp)||owner.exp<=Date.now()/1000)return reply(403);
      const reader=request.body?.getReader();if(!reader)return reply(400);
      let bytes=0,raw='';const utf=new TextDecoder();
      while(true){
        const {done,value}=await reader.read();if(done)break;
        if((bytes+=value.length)>4096){await reader.cancel();return reply(413)}
        raw+=utf.decode(value,{stream:true})
      }
      let b;try{b=JSON.parse(raw+utf.decode())}catch{return reply(400)}
      if(!b||Object.keys(b).sort().join()!=='id,text'||typeof b.id!=='string'||!/^[0-9a-f-]{36}$/.test(b.id)||typeof b.text!=='string'||!b.text.trim()||b.text.length>600)return reply(400);
      if(!await consume(owner.sub,b.id))return reply(429);
      const signal=AbortSignal.any([request.signal,AbortSignal.timeout(12000)]);
      const r=await fetchImpl('https://api.openai.com/v1/responses',{method:'POST',redirect:'error',signal,
        headers:{Authorization:'Bearer '+apiKey,'Content-Type':'application/json'},
        body:JSON.stringify({model,store:false,max_output_tokens:180,instructions:'Respond as a science teaching assistant in one short spoken sentence. Choose a matching visual gesture.',input:b.text,
          text:{format:{type:'json_schema',name:'studio_reply',strict:true,schema:{type:'object',additionalProperties:false,required:['text','intent'],properties:{text:{type:'string'},intent:{type:'string',enum:gestures}}}}}})});
      if(!r.ok||signal.aborted)return reply(502);
      const result=await r.json(),item=result.output?.find(x=>x.type==='message')?.content?.find(x=>x.type==='output_text');
      const answer=JSON.parse(item?.text||'null');
      if(signal.aborted||!answer||!gestures.includes(answer.intent)||typeof answer.text!=='string'||!answer.text.trim()||answer.text.length>600)return reply(502);
      return reply(200,{id:b.id,text:answer.text,intent:answer.intent})
    }catch{return reply(502)}
  }
}
export function studioClient(token,fetchImpl=fetch){
  return async({text},signal)=>{
    const id=crypto.randomUUID(),access=await token();
    if(!access||signal.aborted)throw Error('Offline');
    const r=await fetchImpl('/api/studio/intent',{method:'POST',redirect:'error',credentials:'omit',signal,
      headers:{'Content-Type':'application/json',Authorization:'Bearer '+access},body:JSON.stringify({id,text})});
    if(!r.ok)throw Error('Offline');
    const data=await r.json();
    if(signal.aborted||data.id!==id||Object.keys(data).sort().join()!=='id,intent,text'||typeof data.text!=='string'||!data.text.trim()||data.text.length>600||!['attend','nod','consider','question'].includes(data.intent))throw Error('Invalid response');
    return {text:data.text,intent:data.intent}
  }
}

