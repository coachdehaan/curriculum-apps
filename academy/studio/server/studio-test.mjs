import {start} from './studio-local.mjs';
import {studioClient} from './studio-intent.mjs';
import assert from 'node:assert/strict';
import {SourceTextModule} from 'node:vm';
const fake={text:'Cold particles move more slowly.',intent:'nod'};
const {origin,server,ticket}=await start({port:0,apiKey:'test',fetchImpl:async()=>Response.json({output:[{type:'message',content:[{type:'output_text',text:JSON.stringify(fake)}]}]})});
try{
 const request=(path,opts)=>fetch(origin+path,{...opts,headers:{...opts.headers,Origin:origin}});
 const client=studioClient(()=>ticket,request);
 assert.deepEqual(await client({text:'Why does a balloon shrink?'},new AbortController().signal),fake);
 const json={method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({text:fake.text})};
 assert.equal((await request('/api/studio/speech',json)).status,403);
 json.headers.Authorization='Bearer '+ticket;
 const a=await (await request('/api/studio/speech',json)).json();
 assert(a.cues.length&&a.audio);
 for(const path of ['/','/owner']){
 const html=await (await fetch(origin+path)).text();
 assert(!html.includes(ticket));
 const code=html.split('<script type="module">')[1].split('</script>')[0];
 new SourceTextModule(code);
 const demo=JSON.parse(code.split('const demoSpeechD=')[1].split(';')[0]);
 assert.equal(Object.keys(demo).length,3);
 const shape=Function(code.slice(code.indexOf('function phonemeD'),code.indexOf('function unlockD'))+';return phonemeD')();
 for(const {cues,rate,audio} of Object.values(demo)){
 const pcm=Buffer.from(audio,'base64');let n=0,energy=0;
 const duration=pcm.length*500/rate;
 for(let i=0;i<cues.length;i++){
 const [ms,id]=cues[i];assert(ms<=duration+1);if(i)assert(ms>=cues[i-1][0]);
 if(!/^[bmp]$/.test(id))continue;
 assert(shape(cues,ms).seal);n++;
 let sum=0;for(let j=Math.floor(ms*rate/1000);j<Math.floor((ms+20)*rate/1000);j++)sum+=pcm.readInt16LE(j*2)**2;
 if(Math.sqrt(sum/(rate*.02))>328)energy++
 }
 if(path==='/')console.log('duration, cues, seals, above -40dB',duration.toFixed(),cues.length,n,energy)
 }
 }
 console.log('Simulated provider + real local synthesis and both pages passed')
}finally{server.close()}
