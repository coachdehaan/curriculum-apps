import {createServer} from 'node:http';
import {readFileSync} from 'node:fs';
import {randomBytes} from 'node:crypto';
import {pathToFileURL} from 'node:url';
import {studioIntent,studioClient} from './studio-intent.mjs';
import {synth} from './studio-voice.mjs';

export async function start({apiKey=process.env.OPENAI_API_KEY,fetchImpl=fetch,port=8796}={}){
 const host='127.0.0.1',secret=()=>randomBytes(32).toString('hex');
 const ticket=secret(),expires=Date.now()+4*3600000,used=new Set();
 let origin,route;
 const page=readFileSync(new URL('../index.html',import.meta.url),'utf8');
 const samples=Object.fromEntries([...page.split('id="lineD"')[1].split('</select>')[0].matchAll(/<option>([^<]+)<\/option>/g)].map(([,line])=>[line,synth(line)]));
 const preview=page.replace('const demoSpeechD=null;',()=> 'const demoSpeechD='+JSON.stringify(samples)+';').replace('New sentences use a generic local voice and estimated word timing.','eSpeak NG preview with timed phonemes. Use the checkbox for the previous voice.');
 const server=createServer(async(req,res)=>{
  const reply=(status,body={},type='application/json')=>{
   res.writeHead(status,{'Content-Type':type,'Cache-Control':'no-store','Referrer-Policy':'no-referrer','X-Frame-Options':'DENY','X-Content-Type-Options':'nosniff'});
   res.end(typeof body==='string'?body:JSON.stringify(body))
  };
  if('http://'+req.headers.host!==origin||Date.now()>=expires)return reply(403);
  if(req.method==='GET'&&['/','/owner'].includes(req.url)){
   if(req.url==='/')return reply(200,preview,'text/html; charset=utf-8');
   const html=preview.replace("connect-src 'none'","connect-src 'self'")
    .replace('const studioAccessD=null;',`const studioAccessD=location.hash.slice(1);history.replaceState(null,'','/');\n${studioClient.toString()}`)
    .replace('New sentences use a generic local voice and estimated word timing.','Local eSpeak NG uses timed speech sounds.').replace('Local interaction test','Studio AI').replace('Text stays here. Simulated responses only.','Only your typed question goes to OpenAI.').replace('Vox offline','Studio AI').replace('>Test</button>','>Ask</button>');
   return reply(200,html,'text/html; charset=utf-8')
  }
  if(req.method!=='POST'||req.headers.origin!==origin||req.headers.authorization!=='Bearer '+ticket)return reply(403);
  if(req.headers['content-type']!=='application/json')return reply(415);
  const abort=new AbortController();res.on('close',()=>{if(!res.writableEnded)abort.abort()});
  try{
   let bytes=0,parts=[];
   for await(const chunk of req){bytes+=chunk.length;if(bytes>4096)return reply(413);parts.push(chunk)}
   const body=Buffer.concat(parts).toString();
   if(req.url==='/api/studio/speech')return reply(200,synth(JSON.parse(body).text));
   if(req.url!=='/api/studio/intent')return reply(404);
   const response=await route(new Request(origin+req.url,{method:'POST',body,headers:req.headers,signal:abort.signal}));
   reply(response.status,await response.text())
  }catch{reply(400)}
 });
 await new Promise((resolve,reject)=>server.once('error',reject).listen(port,host,resolve));
 origin='http://'+host+':'+server.address().port;
 route=studioIntent({origin,apiKey,fetchImpl,verify:async token=>token===ticket?{sub:'local-owner',role:'owner',aud:'studio',exp:expires/1000}:null,
 consume:async(_,id)=>{if(used.has(id)||used.size>=20)return false;used.add(id);return true}});
 return {server,origin,ticket}
}
if(process.argv[1]&&import.meta.url===pathToFileURL(process.argv[1]).href){
 const {origin,ticket}=await start();console.log(origin);
 console.log('Private local session link, valid four hours. Keep this terminal open.\n'+origin+'/owner#'+ticket)
}
