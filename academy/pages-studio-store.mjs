// Device-local drafts; no login, upload, account or shared storage is implied.
const db = new Promise((resolve,reject)=>{
  const r=indexedDB.open('vox-academy-studio-v1',1);
  r.onupgradeneeded=()=>r.result.createObjectStore('drafts',{keyPath:'id'});
  r.onsuccess=()=>resolve(r.result);r.onerror=()=>reject(r.error);
});
async function transact(mode,run){const database=await db;return new Promise((resolve,reject)=>{
  const tx=database.transaction('drafts',mode),request=run(tx.objectStore('drafts'));let value;
  request.onsuccess=()=>value=request.result;tx.oncomplete=()=>resolve(value);tx.onerror=tx.onabort=()=>reject(tx.error||Error('Browser storage unavailable.'));
});}
export async function studioFetch(path,options={}){
  try{
    if(path==='drafts'&&!options.method)return Response.json((await transact('readonly',s=>s.getAll())).map(({id,title,prompt})=>({id,title,prompt})));
    if(path==='drafts'&&options.method==='POST'){
      const form=options.body,title=String(form.get('title')||'').trim(),prompt=String(form.get('prompt')||'').trim(),clip=form.get('clip');
      if(!title||title.length>120||!prompt||prompt.length>1000||!clip?.size||clip.size>32*1024*1024||!/^video\/(webm|mp4)(;|$)/i.test(clip.type))throw Error('Use a title, question, and video clip up to 32 MiB.');
      const id=crypto.randomUUID();await transact('readwrite',s=>s.put({id,title,prompt,clip,updated:new Date().toISOString()}));return Response.json({id},{status:201});
    }
    throw Error('Unknown browser draft operation.');
  }catch(error){return new Response(error.message,{status:400});}
}
let currentURL;
export async function draftClipURL(id){const draft=await transact('readonly',s=>s.get(id));if(!draft)throw Error('Draft unavailable in this browser.');if(currentURL)URL.revokeObjectURL(currentURL);currentURL=URL.createObjectURL(draft.clip);return currentURL;}
