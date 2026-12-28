import {neutral,Tracker,facePoint,smooth} from './look-motion.mjs?v=2';
export function controls(canvas) {
  const scene=canvas.parentElement;
  scene.classList.add('look-scene');
  const panel=document.createElement('section');
  panel.className='look-tools';
  panel.setAttribute('aria-label','Perspective experiment');
  panel.innerHTML=`
    <div class="look-head"><strong>Perspective lab · v2</strong><span data-mode>Off</span></div>
    <div class="look-row">
      <button data-camera>Start camera</button>
      <button data-pointer>Try pointer</button>
      <button data-stop disabled>Stop</button>
    </div>
    <div class="look-feedback"><span class="look-axis" aria-hidden="true"><i></i></span>
      <div><output aria-live="polite">Sit centered, then start. Or move a pointer over Mr. Vox.</output>
      <small data-stats></small></div></div>
    <div class="look-row"><label>Effect <select><option value="both">Depth + gaze</option><option value="depth">Depth only</option><option value="gaze">Gaze only</option></select></label>
      <button data-center disabled>Recenter</button></div>
    <label class="look-strength">Strength <input type="range" min="0" max="140" step="5" value="85"><span>85%</span></label>
    <small>Camera starts only by choice. The detector downloads once per browser cache. This control processes video locally, with no recording or mic access. Stop releases the camera.</small>`;
  (document.querySelector('#look-controls')||scene.parentElement).insertBefore(panel,
    document.querySelector('#look-controls')?null:scene.nextSibling);
  const $=s=>panel.querySelector(s), start=$('[data-camera]'), pointer=$('[data-pointer]'),
    stop=$('[data-stop]'), center=$('[data-center]'), status=$('output'), stats=$('[data-stats]'),
    strength=$('input'), effect=$('select'),dot=$('i');
  const tracker=new Tracker(), zero=neutral(), pose={view:neutral(),neck:neutral(),gaze:neutral()};
  let mode='off', worker, stream, video, timer, deadline, seq=0, point=neutral(), last=0, active=true;
  function say(s){if(status.textContent!==s)status.textContent=s}
  function change(next){
    mode=next;
    start.disabled=next==='loading'||next==='camera';pointer.disabled=next==='pointer';
    stop.disabled=next==='off';center.disabled=next!=='camera';
    $('[data-mode]').textContent=({off:'Off',pointer:'Pointer',camera:'Camera on',loading:'Starting'})[next];
    scene.classList.toggle('look-pointer',next==='pointer');
    panel.dataset.live=String(next==='camera');
  }
  function release(message='Off. Camera released.'){
    ++seq;clearTimeout(timer);clearTimeout(deadline);
    worker?.terminate();worker=null;
    stream?.getTracks().forEach(t=>t.stop());stream=null;
    if(video){video.pause();video.srcObject=null;video=null}
    tracker.reset();point=neutral();stats.textContent='';change('off');say(message);
    dot.style.transform='none';
    scene.style.setProperty('--look-x','0px');scene.style.setProperty('--look-y','0px');
    for(const p of Object.values(pose))Object.assign(p,zero);
  }
  function stillVisible(){
    return active&&!document.hidden&&canvas.isConnected&&!canvas.hidden&&!canvas.closest('[hidden]')&&
      !document.querySelector('.lesson-camera video[src]')&&
      !document.querySelector('.lesson-camera video')?.srcObject;
  }
  function guard(){if(mode!=='off'&&!stillVisible())release('Paused. Start again when Mr. Vox is visible.')}
  async function enable(){
    release();
    if(!stillVisible())return say('Show the 3D teacher and close any lesson camera first.');
    if(!navigator.mediaDevices?.getUserMedia||!window.Worker||!window.createImageBitmap||!window.OffscreenCanvas)
      return say('Camera tracking unavailable here. Try pointer mode.');
    const id=seq;
    change('loading');say('Loading the face detector…');
    const fail=msg=>{if(id===seq)release(msg)};
    let first=0,frames=0,missing=0;
    const arm=(ms,msg)=>{clearTimeout(deadline);deadline=setTimeout(()=>fail(msg),ms)};
    async function frame(){
      if(id!==seq)return;
      guard();if(id!==seq)return;
      try{
        const stamp=performance.now();
        arm(6500,'Detector stalled. Camera stopped.');
        const bitmap=await createImageBitmap(video);
        if(id!==seq){bitmap.close();return}
        worker.postMessage({frame:bitmap,stamp},[bitmap]);
      }catch{fail('Camera frame unavailable. Try pointer mode.')}
    }
    async function open(){
      clearTimeout(deadline);say('Allow camera access, then face the screen.');
      try{
        const incoming=await navigator.mediaDevices.getUserMedia({audio:false,video:{
          facingMode:'user',width:{ideal:480},height:{ideal:360},frameRate:{ideal:15,max:24}}});
        if(seq!==id){incoming.getTracks().forEach(t=>t.stop());return}
        stream=incoming;
        stream.getVideoTracks()[0].onended=()=>fail('Camera disconnected.');
        video=document.createElement('video');video.muted=true;video.playsInline=true;
        video.srcObject=incoming;arm(9000,'Camera startup timed out.');await video.play();
        if(id!==seq)return;
        change('camera');say('Hold still to set your center.');first=performance.now();frame();
      }catch(e){fail(e.name==='NotAllowedError'?'Permission declined. Try pointer mode.':'Camera unavailable. Close other camera apps or try pointer mode.')}
    }
    try{
      worker=new Worker(new URL('./look-worker.js',import.meta.url));
      arm(45000,'Detector download timed out. Try pointer mode.');
      worker.onerror=()=>fail('Detector unavailable. Try pointer mode.');
      worker.onmessage=({data})=>{
        if(seq!==id)return;
        if(data.kind==='ready'){open();return}
        if(data.kind!=='result')return fail('Detector could not start or read frames. Try pointer mode.');
        clearTimeout(deadline);
        const now=performance.now(), lag=now-data.stamp;
        const p=lag<550?facePoint(data.box,data.w,data.h):null;
        const tracking=tracker.sample(p,now);
        if(p)missing=0;
        else if(!missing)missing=now;
        if(missing&&now-missing>30000)return fail('No single face for 30 seconds. Camera stopped.');
        say(tracking?'Tracking. Lean sideways, up or closer.':p?'Hold still to set your center.':
          data.count>1?'Multiple faces. Tracking paused.':lag>=550?'Detector too slow. Try pointer mode.':'Move your face into view.');
        frames++;
        if(now-first>=1000){
          stats.textContent=(frames*1000/(now-first)).toFixed(1)+' samples/s · last frame '+Math.round(lag)+' ms';
          first=now;frames=0;
        }
        clearTimeout(timer);timer=setTimeout(frame,Math.max(12,84-lag));
      };
    }catch{fail('Detector could not load. Try pointer mode.')}
  }
  const ac=new AbortController(), options={signal:ac.signal};
  start.onclick=enable;stop.onclick=()=>release();
  center.onclick=()=>{tracker.reset();say('Hold still to reset your center.')};
  strength.oninput=()=>{$('.look-strength span').textContent=strength.value+'%'};
  pointer.onclick=()=>{release();change('pointer');say('Move across the portrait. Scroll over it to lean in or out.')};
  scene.addEventListener('pointermove',e=>{
    if(mode!=='pointer')return;
    const b=scene.getBoundingClientRect();
    point.x=Math.max(-1,Math.min(1,2*(e.clientX-b.left)/b.width-1));
    point.y=Math.max(-1,Math.min(1,1-2*(e.clientY-b.top)/b.height));
  },options);
  scene.addEventListener('pointerleave',()=>{point=neutral()},options);
  scene.addEventListener('wheel',e=>{
    if(mode!=='pointer'||e.ctrlKey)return;
    e.preventDefault();point.z=Math.max(-1,Math.min(1,point.z-e.deltaY*.002));
  },{...options,passive:false});
  document.addEventListener('visibilitychange',guard,options);
  document.addEventListener('click',e=>{if(e.target.closest?.('[data-camera-start],#owner-logout'))release()}, {...options,capture:true});
  for(const event of ['pagehide','academy-owner-disconnected'])window.addEventListener(event,()=>release(),options);
  window.addEventListener('academy-state',guard,options);
  window.addEventListener('keydown',e=>{if(e.key==='Escape'&&mode!=='off')release()},options);
  return {
    visible(v){active=v;guard()},
    tick(phase){
      if(mode==='off'||mode==='loading')return null;
      const now=performance.now(), dt=(now-last)/1000;last=now;
      const target=mode==='pointer'?point:tracker.target(now);
      const scale=Number(strength.value)/100;
      const p={x:target.x*scale,y:target.y*scale,z:target.z*scale};
      const gaze=effect.value==='depth'?zero:p;
      smooth(pose.view,effect.value==='gaze'?zero:p,dt,.105);
      smooth(pose.neck,gaze,dt,phase==='speaking' ? .28 : .22);
      smooth(pose.gaze,gaze,dt,phase==='listening' ? .035 : .048);
      dot.style.transform='translate('+target.x*19+'px,'+(-target.y*12)+'px)';
      scene.style.setProperty('--look-x',pose.view.x*24+'px');
      scene.style.setProperty('--look-y',-pose.view.y*15+'px');
      return pose;
    },
    destroy(){release();ac.abort();panel.remove()}
  };
}
