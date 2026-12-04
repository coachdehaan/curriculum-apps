import {studioFetch as fetch,draftClipURL} from '../pages-studio-store.mjs';
const el = id => document.getElementById(id);
const status = message => { el('status').textContent = message; };
let stream, recorder, context, frame, clip, replayURL, drafts = [], pending = false, generation = 0;
function release() {
  generation++;
  stream?.getTracks().forEach(track => track.stop());
  stream = null;
  el('preview').srcObject = null;
  cancelAnimationFrame(frame);
  context?.close().catch(()=>{}); context = null;
  el('level').value = 0;
  el('start').disabled = false; el('record').disabled = el('stop').disabled = true;
  el('camera').disabled = el('mic').disabled = false;
}
function clearClip() {
  if (replayURL) URL.revokeObjectURL(replayURL);
  replayURL = null; clip = null; el('replay').removeAttribute('src'); el('replay').load(); el('replay').hidden = true;
  el('keep').disabled = el('discard').disabled = el('save').disabled = true;
}
async function devices() {
  const all = await navigator.mediaDevices.enumerateDevices();
  for (const [id,kind] of [['camera','videoinput'],['mic','audioinput']]) {
    const select = el(id), previous = select.value;
    select.length = 1;
    for (const d of all.filter(d=>d.kind===kind)) select.add(new Option(d.label || kind+' '+select.length,d.deviceId));
    select.value = previous;
  }
}
async function preview() {
  release();
  const attempt = generation;
  el('start').disabled = true;
  try {
    const source = id => el(id).value ? {deviceId:{exact:el(id).value}} : true;
    const media = await navigator.mediaDevices.getUserMedia({video:source('camera'),audio:source('mic')});
    if (attempt !== generation) { media.getTracks().forEach(t=>t.stop()); return; }
    stream = media; el('preview').srcObject = media;
    context = new AudioContext(); const analyser = context.createAnalyser();
    context.createMediaStreamSource(media).connect(analyser);
    const samples = new Uint8Array(analyser.fftSize);
    function meter() { analyser.getByteTimeDomainData(samples); let peak=0; for(const n of samples) peak=Math.max(peak,Math.abs(n-128)/128); el('level').value=peak; frame=requestAnimationFrame(meter); }
    meter(); await devices(); if (attempt !== generation) return;
    el('record').disabled = !!clip; el('stop').disabled = false;
    status('Preview ready. Check framing and microphone level.');
  } catch(e) { if(attempt===generation){ release(); status('Could not start preview ('+e.name+'). Check browser permissions or select another device.'); } }
}
el('start').onclick = preview;
for(const id of ['camera','mic']) el(id).onchange = ()=>{if(stream)preview();};
el('record').onclick = ()=>{
  try {
    recorder = new MediaRecorder(stream); const parts=[];
    recorder.ondataavailable = e=>{if(e.data.size)parts.push(e.data);};
    recorder.onstop = ()=>{
      const recorded = new Blob(parts,{type:recorder.mimeType}); recorder=null; release();
      if(!recorded.size){status('No media captured. Try another device.');return;}
      clip=recorded; replayURL=URL.createObjectURL(clip);
      el('replay').src=replayURL; el('replay').hidden=false;
      el('keep').disabled=el('discard').disabled=false; status('Replay the clip, then keep or discard it.');
    };
    recorder.start(); el('record').disabled=el('camera').disabled=el('mic').disabled=true; status('Recording…');
  } catch(e){release();status('Recording failed: '+e.message);}
};
el('stop').onclick=()=>{if(recorder?.state==='recording'){el('stop').disabled=true;recorder.stop();}else{release();status('Preview stopped.');}};
el('keep').onclick=()=>{el('save').disabled=false;el('keep').disabled=true;status('Clip kept. Add a title and save the draft.');};
el('discard').onclick=()=>{clearClip();if(stream)el('record').disabled=false;status('Clip discarded.');};
async function refresh(selected) {
  const response=await fetch('drafts');if(!response.ok)throw Error('Draft list unavailable.');
  drafts=await response.json();el('drafts').replaceChildren(...drafts.map(d=>new Option(d.title,d.id)));if(selected)el('drafts').value=selected;
  el('open').disabled=!drafts.length;
}
el('save').onclick=async()=>{
  if(pending)return;
  const title=el('title').value.trim(), prompt=el('question').value.trim();
  if(!title||!prompt){status('Enter a title and balancing question.');return;}
  pending=true;el('save').disabled=true;el('discard').disabled=true;
  try{
    const data=new FormData();data.set('title',title);data.set('prompt',prompt);data.set('clip',clip,'recording');
    const response=await fetch('drafts',{method:'POST',body:data});
    if(!response.ok)throw Error(await response.text());
    const saved=await response.json();clearClip();await refresh(saved.id);status('Saved in this browser only. Download a clip backup; clearing site data removes drafts.');
  }catch(e){status(e.message);if(clip)el('save').disabled=el('discard').disabled=false;}finally{pending=false;}
};
el('open').onclick=async()=>{try{
  const draft=drafts.find(d=>d.id===el('drafts').value);if(!draft)return;
  const exercise=el('exercise');exercise.hidden=false;exercise.querySelector('h3').textContent=draft.title;
  exercise.querySelector('p').textContent=draft.prompt;const url=await draftClipURL(draft.id);exercise.querySelector('video').src=url;el('download-clip').href=url;
  exercise.querySelectorAll('input').forEach(i=>i.value='');el('feedback').textContent='';
}catch(e){status(e.message)}};
el('check').onclick=()=>{
  const [h,o,w]=Array.from(el('exercise').querySelectorAll('input'),i=>i.valueAsNumber);
  el('feedback').textContent=[h,o,w].every(n=>Number.isSafeInteger(n)&&n>0)&&h===w&&2*o===w?'Balanced. Both sides have the same H and O counts.':'Count H and O on each side and try again.';
};
window.addEventListener('pagehide',()=>{if(recorder?.state==='recording')recorder.stop();release();});
devices().catch(()=>{});refresh().catch(e=>status(e.message));

el('import-clip').onchange=()=>{const file=el('import-clip').files[0];if(!file)return;if(!/^video\/(webm|mp4)(;|$)/i.test(file.type)||file.size>32*1024*1024){status('Choose WebM or MP4 up to 32 MiB.');return;}if(recorder?.state==='recording'){status('Stop recording before importing a clip.');return;}release();clearClip();clip=file;replayURL=URL.createObjectURL(file);el('replay').src=replayURL;el('replay').hidden=false;el('keep').disabled=el('discard').disabled=false;status('Imported locally. Replay, then keep or discard.');el('import-clip').value='';};
