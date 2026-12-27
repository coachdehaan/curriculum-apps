// Replaceable browser-only GLB face renderer. Vox owns replies; this module owns appearance.
import {AVATAR_RENDERER_VERSION} from './avatar-renderer.mjs?build=teaching-candidate-r8';
export const DEFAULT_AVATAR_URL='https://raw.githubusercontent.com/memoriesrohit/avatar-studio/2fd9ec82fbe1613d40ae38aadcca3f410725f740/models/daniel_formal.glb';
export const MAX_AVATAR_BYTES=25*1024*1024;
const clamp=(v,min=0,max=1)=>Math.max(min,Math.min(max,Number.isFinite(v)?v:0));

export function validateGLB(buffer){
  if(!(buffer instanceof ArrayBuffer)||buffer.byteLength<20||buffer.byteLength>MAX_AVATAR_BYTES)throw Error('Choose a GLB face model under 25 MiB.');
  const view=new DataView(buffer);
  if(view.getUint32(0,true)!==0x46546c67||view.getUint32(4,true)!==2||view.getUint32(8,true)!==buffer.byteLength)throw Error('This is not a supported glTF 2 binary model.');
  return buffer;
}

export function speechChannels(samples,frequencyData){
  if(!samples?.length)return{jawOpen:0,mouthFunnel:0,mouthPucker:0,mouthSmileLeft:0,mouthSmileRight:0};
  let sum=0;for(let i=0;i<samples.length;i++){const v=Number.isFinite(samples[i])?samples[i]:0;sum+=v*v}
  const open=clamp((Math.sqrt(sum/samples.length)-.006)*6.2,0,.85);
  let low=0,high=0;
  if(frequencyData?.length){
    const split=Math.min(frequencyData.length,48);
    for(let i=2;i<split;i++){const db=frequencyData[i];const energy=Number.isFinite(db)?Math.pow(10,db/20):0;if(i<16)low+=energy;else high+=energy}
  }
  const spread=low+high?clamp(high/(low+high)*1.25):.5,round=1-spread;
  return{jawOpen:open,mouthFunnel:open*round*.34,mouthPucker:open*round*.2,mouthSmileLeft:open*spread*.16,mouthSmileRight:open*spread*.16};
}

export function faceChannels(phase,speech={},blink=0,expression='neutral'){
  const out={...speech,eyeBlinkLeft:blink,eyeBlinkRight:blink};
  if(phase!=='speaking')out.jawOpen=out.mouthFunnel=out.mouthPucker=0;
  if(phase==='listening'||phase==='interrupted'){out.browInnerUp=phase==='interrupted' ? .2 : .12;out.eyeWideLeft=out.eyeWideRight=.06}
  if(phase==='responding'){out.browInnerUp=.06;out.browDownLeft=out.browDownRight=.08}
  if(phase==='speaking'){out.mouthSmileLeft=Math.max(out.mouthSmileLeft||0,.04);out.mouthSmileRight=Math.max(out.mouthSmileRight||0,.04)}
  if(expression==='warm'){out.mouthSmileLeft=Math.max(out.mouthSmileLeft||0,.2);out.mouthSmileRight=Math.max(out.mouthSmileRight||0,.2)}
  if(expression==='curious'){out.browInnerUp=Math.max(out.browInnerUp||0,.24);out.eyeWideLeft=out.eyeWideRight=.12}
  if(expression==='thinking'){out.browDownLeft=out.browDownRight=.14}
  return out;
}

function openStore(indexedDB){
  return new Promise((resolve,reject)=>{
    if(!indexedDB){reject(Error('This browser cannot save a local face model.'));return}
    const request=indexedDB.open('mr-vox-avatar-local',1);
    request.onupgradeneeded=()=>request.result.createObjectStore('face');
    request.onsuccess=()=>resolve(request.result);request.onerror=()=>reject(request.error||Error('Local face storage is unavailable.'));
  });
}
async function storeFace(indexedDB,operation,value){
  const db=await openStore(indexedDB);
  try{return await new Promise((resolve,reject)=>{
    const tx=db.transaction('face','readwrite'),store=tx.objectStore('face');
    const request=operation==='get'?store.get('primary'):operation==='put'?store.put(value,'primary'):store.delete('primary');
    request.onsuccess=()=>resolve(request.result);request.onerror=()=>reject(request.error||Error('Local face storage failed.'));
    tx.onabort=()=>reject(tx.error||Error('Local face storage failed.'));
  })}finally{db.close()}
}

export function mountAvatarRenderer({canvas,status,empty,controls,fileInput,saveButton,forgetButton,win=window,createWebGLRenderer=null}={}){
  const preview=new URLSearchParams(win.location?.search||'').get('voxAvatar')==='preview';
  if(controls)controls.hidden=!preview;
  if(saveButton)saveButton.hidden=true;if(forgetButton)forgetButton.hidden=true;
  let THREE=null,GLTFLoader=null,webgl=null,scene=null,camera=null,mixer=null,model=null,head=null,eyeBones=[];
  let frameId=null,action=null,last=0,stream=null,context=null,source=null,analyser=null,phase='idle',expression='neutral';
  let visible=true,localBytes=null,nextBlink=2.5,channelsCurrent={},voice={jawOpen:0,mouthFunnel:0,mouthPucker:0,mouthSmileLeft:0,mouthSmileRight:0};
  const timeData=new Float32Array(512),freqData=new Float32Array(512),eyeRest=[];
  const morphMeshes=[];
  const message=value=>{if(status)status.textContent=value};
  const nowSeconds=()=>((win.performance?.now?.()||Date.now())/1000);

  async function dependencies(){
    if(THREE&&GLTFLoader)return;
    const [t,l]=await Promise.all([import('./vendor/three/three.module.js'),import('./vendor/three/GLTFLoader.js')]);
    THREE=t;GLTFLoader=l.GLTFLoader;
  }
  function resize(){
    if(!webgl||!canvas)return;
    const width=canvas.clientWidth,height=canvas.clientHeight;if(!width||!height)return;
    webgl.setPixelRatio(Math.min(win.devicePixelRatio||1,2));webgl.setSize(width,height,false);
    camera.aspect=width/height;camera.updateProjectionMatrix();
  }
  function disposeTree(root){
    root?.traverse?.(o=>{o.geometry?.dispose?.();if(Array.isArray(o.material))o.material.forEach(m=>m.dispose?.());else o.material?.dispose?.()});
  }
  function transitionAnimation(){
    if(!mixer||!model?.animations?.length)return;
    const name=phase==='speaking'?'talk':'idle';
    const clip=model.animations.find(c=>name==='talk'?/talk/i.test(c.name):/idle/i.test(c.name))||model.animations[0];
    const next=mixer.clipAction(clip);
    if(next===action)return;
    next.reset().setEffectiveWeight(1).play();
    if(action)next.crossFadeFrom(action,.45,false);
    action=next;
  }
  function prepareModel(gltf){
    const nextRoot=gltf.scene;
    const nextMixer=new THREE.AnimationMixer(nextRoot),nextMorph=[];
    let nextHead=null,nextEyes=[];
    nextRoot.traverse(o=>{
      if(o.isMesh&&o.morphTargetDictionary)nextMorph.push(o);
      if(o.isBone&&o.name==='mixamorigHead')nextHead=o;
    });
    if(nextHead)for(const name of ['mixamorigLeftEye','mixamorigRightEye']){
      let bone=null;nextRoot.traverse(o=>{if(o.isBone&&o.name===name)bone=o});
      if(bone)nextEyes.push(bone);
    }
    const prev=model?.scene;
    if(prev)scene.remove(prev);
    model=gltf;mixer=nextMixer;head=nextHead;eyeBones=nextEyes;morphMeshes.splice(0,morphMeshes.length,...nextMorph);
    eyeRest.splice(0,eyeRest.length,...eyeBones.map(b=>b.quaternion.clone()));scene.add(nextRoot);
    nextRoot.updateMatrixWorld(true);
    let y=1.55;
    if(head){const p=new THREE.Vector3();head.getWorldPosition(p);y=p.y+.06}
    camera.position.set(.13,y+.015,.75);camera.lookAt(0,y,0);
    if(prev)disposeTree(prev);
    channelsCurrent={};if(empty)empty.hidden=true;if(canvas)canvas.hidden=false;
    message('Temporary licensed character loaded. Voice and conversation remain in Vox; no audio is sent to the model host.');
    resize();transitionAnimation();return gltf;
  }
  async function install(arrayBuffer){
    validateGLB(arrayBuffer);await dependencies();
    const loader=new GLTFLoader();
    const gltf=await new Promise((resolve,reject)=>loader.parse(arrayBuffer,'',resolve,reject));
    localBytes=arrayBuffer.slice(0);prepareModel(gltf);
    if(saveButton)saveButton.hidden=false;if(forgetButton)forgetButton.hidden=false;
    return gltf;
  }
  async function loadURL(url){
    await dependencies();
    const parsed=new URL(url,win.location.href);
    if(!['https:','http:'].includes(parsed.protocol)||(!['raw.githubusercontent.com',win.location.hostname].includes(parsed.hostname)))throw Error('The face model must come from this Academy or the approved asset host.');
    const loader=new GLTFLoader();
    const gltf=await loader.loadAsync(parsed.href,event=>{
      if(event.total>0)message('Loading temporary character · '+Math.round(event.loaded/event.total*100)+'%');
    });
    localBytes=null;prepareModel(gltf);return gltf;
  }
  async function restore(){
    try{
      const saved=await storeFace(win.indexedDB,'get');
      if(saved?.bytes instanceof ArrayBuffer){await install(saved.bytes);message('Saved replacement face loaded from this device.');return}
    }catch{if(preview)message('No local replacement saved. The licensed temporary character will load next.')}
    const url=canvas?.dataset?.avatarSrc||DEFAULT_AVATAR_URL;
    try{await loadURL(url)}
    catch(error){if(empty)empty.hidden=false;if(canvas)canvas.hidden=true;message(error.message||'The face model could not be loaded. Voice and text remain available.')}
  }
  function setExpression(value){expression=['warm','curious','thinking'].includes(value)?value:'neutral'}
  function setVoiceState(value){
    phase=value||'idle';if(['error','provider_error','disconnected'].includes(phase))setAudioStream(null);
    transitionAnimation();
    if(phase==='speaking')setExpression('warm');
    else if(phase==='responding')setExpression('thinking');
    else if(phase==='listening'||phase==='interrupted')setExpression('curious');
    else setExpression('neutral');
  }
  function setAudioStream(next){
    if(next===stream)return;
    try{source?.disconnect()}catch{}source=null;analyser=null;stream=next||null;
    if(!stream){if(context){context.close().catch(()=>{});context=null}return}
    try{
      const Ctx=win.AudioContext||win.webkitAudioContext;if(!Ctx)throw Error('Audio analysis is unavailable.');
      context=new Ctx();analyser=context.createAnalyser();analyser.fftSize=1024;
      source=context.createMediaStreamSource(stream);source.connect(analyser);
      if(context.state==='suspended')context.resume().catch(()=>{});
      stream.getAudioTracks?.().forEach(track=>track.addEventListener?.('ended',()=>{if(track.readyState==='ended')setAudioStream(null)},{once:true}));
    }catch{message('Face audio analysis is unavailable; voice remains independent.');setAudioStream(null)}
  }
  function updateFace(t,dt){
    if(!morphMeshes.length)return;
    if(analyser&&phase==='speaking'){analyser.getFloatTimeDomainData(timeData);analyser.getFloatFrequencyData(freqData);voice=speechChannels(timeData,freqData)}
    else if(phase==='speaking'&&!analyser){const pulse=.12+.15*Math.max(0,Math.sin(t*15))*Math.max(0,Math.sin(t*6));voice={jawOpen:pulse,mouthFunnel:pulse*.15,mouthPucker:0,mouthSmileLeft:0,mouthSmileRight:0}}else voice=speechChannels([]);
    let blink=0;
    if(t>nextBlink+.16)nextBlink=t+2.3+Math.random()*3.8;
    if(t>=nextBlink)blink=Math.sin(clamp((t-nextBlink)/.16)*Math.PI);
    const target=faceChannels(phase,voice,blink,expression),ease=1-Math.exp(-dt*10);
    for(const mesh of morphMeshes){
      const dict=mesh.morphTargetDictionary,weights=mesh.morphTargetInfluences;
      for(const [name,index] of Object.entries(dict)){
        const want=target[name]||0,current=channelsCurrent[name]||0,value=current+(want-current)*ease;
        channelsCurrent[name]=value;weights[index]=clamp(value,0,1);
      }
    }
  }
  function draw(ms){
    frameId=null;if(!visible||!webgl||!model)return;
    const t=ms/1000,dt=Math.min(.05,last?Math.max(0,t-last):0);last=t;
    mixer?.update(dt);updateFace(t,dt);
    if(head){const q=new THREE.Quaternion().setFromEuler(new THREE.Euler(Math.sin(t*.55)*.012,Math.sin(t*.38)*.02,0));head.quaternion.multiply(q)}
    eyeBones.forEach((bone,i)=>{
      bone.quaternion.copy(eyeRest[i]);
      bone.quaternion.multiply(new THREE.Quaternion().setFromEuler(new THREE.Euler(Math.sin(t*.65)*.008,Math.sin(t*.48)*.012,0)));
    });
    webgl.render(scene,camera);
    frameId=win.requestAnimationFrame(draw);
  }
  function start(){
    if(!visible||frameId||!model||!win.requestAnimationFrame)return;
    frameId=win.requestAnimationFrame(draw);
  }
  function stop(){
    if(frameId)win.cancelAnimationFrame?.(frameId);frameId=null;last=0;
  }
  async function onFile(){
    const file=fileInput?.files?.[0];if(!file)return;
    try{await install(await file.arrayBuffer());message('Replacement face loaded locally. Save is optional and remains on this device.')}
    catch(error){message(error.message||'Replacement face could not be loaded.')}
    finally{fileInput.value=''}
  }
  async function save(){
    if(!localBytes)return;
    try{await storeFace(win.indexedDB,'put',{bytes:localBytes.slice(0),savedAt:new Date().toISOString()});message('Replacement face saved on this device only. It was not uploaded.')}
    catch(error){message(error.message||'Replacement face could not be saved locally.')}
  }
  async function forget(){
    try{await storeFace(win.indexedDB,'delete');localBytes=null;await loadURL(canvas?.dataset?.avatarSrc||DEFAULT_AVATAR_URL);message('Local replacement removed; the licensed temporary character is active.')}
    catch(error){message(error.message||'Saved replacement could not be removed.')}
  }
  async function init(){
    if(!canvas)return;
    if(preview)message('Choose a local .glb replacement. Files stay on this device.');
    try{
      await dependencies();
      const make=createWebGLRenderer||((c)=>new THREE.WebGLRenderer({canvas:c,antialias:true,alpha:true,powerPreference:'high-performance'}));
      webgl=make(canvas);
      webgl.setPixelRatio(Math.min(win.devicePixelRatio||1,2));webgl.outputColorSpace=THREE.SRGBColorSpace;
      webgl.toneMapping=THREE.NeutralToneMapping;webgl.toneMappingExposure=1;
      scene=new THREE.Scene();
      camera=new THREE.PerspectiveCamera(28,1,.05,50);
      scene.add(new THREE.HemisphereLight(0xffffff,0x3e4857,1.5));
      const key=new THREE.DirectionalLight(0xfff1e0,2);key.position.set(1.8,3.2,2.6);scene.add(key);
      const rim=new THREE.DirectionalLight(0xc9d8ff,1.0);rim.position.set(-1.5,2.5,-3);scene.add(rim);
      const resizeObserver=win.ResizeObserver?new win.ResizeObserver(resize):null;
      if(resizeObserver)resizeObserver.observe(canvas);
      else win.addEventListener?.('resize',resize);
      fileInput?.addEventListener('change',onFile);saveButton?.addEventListener('click',save);forgetButton?.addEventListener('click',forget);
      resize();await restore();start();
    }catch(error){if(empty)empty.hidden=false;if(canvas)canvas.hidden=true;message(error.message||'WebGL face rendering is unavailable. Voice and text remain available.')}
  }
  if(canvas)canvas.hidden=false;
  if(empty)empty.hidden=false;
  init();
  return{
    contractVersion:AVATAR_RENDERER_VERSION,
    capabilities:{audioDrivenLipSync:'approximate-audio-envelope',expressions:true,gaze:true,blink:true},
    setVoiceState,setAudioStream,setExpression,
    setVisible(value){visible=!!value;if(visible)start();else stop()},
    install,loadURL,get hasAvatar(){return !!model},get localPreviewEnabled(){return preview},
    destroy(){setAudioStream(null);stop();webgl?.dispose?.();fileInput?.removeEventListener('change',onFile);saveButton?.removeEventListener('click',save);forgetButton?.removeEventListener('click',forget)}
  };
}
