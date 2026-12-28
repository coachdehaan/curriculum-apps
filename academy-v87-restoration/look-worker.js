// Classic worker so MediaPipe can load its WASM glue with importScripts.
// Load integrity-checked dependencies before opening the camera.
const base='https://cdn.jsdelivr.net/npm/@mediapipe/tasks-vision@0.10.22-rc.20250304/';
const model='https://storage.googleapis.com/mediapipe-models/face_detector/blaze_face_short_range/float16/1/blaze_face_short_range.tflite';
const hashes={
  'vision_bundle.mjs':'3252b10e0fd26c4095e4b6ee545c1c898120b3a3813388ecd4876abe6f1399a9',
  'vision_wasm_internal.js':'4a97e2520ba506c680ecd6ba6acfb146888afa0e2746d57f205352bc6ebb82eb',
  'vision_wasm_internal.wasm':'f00ec4731faa23b3e714d00e88d4d10e2df5c0a427d3a2b4ae6e3526fdd14ef7',
  'vision_wasm_nosimd_internal.js':'927def7b465c51b86e4b3060f93646aca4e27121f4b8fc0483786e407ea9cf1f',
  'vision_wasm_nosimd_internal.wasm':'3821ea9b1f7fb8c549ef2a064ef5c85750bf375c545a49fd6eea0df44a95f1f4',
  'blaze_face_short_range.tflite':'b4578f35940bf5a1a655214a1cce5cab13eba73c1297cd78e1a04c2380b0152f'
};
let detector;
async function checked(url){
  const res=await fetch(url,{credentials:'omit',referrerPolicy:'no-referrer'});
  if(!res.ok)throw Error('Download unavailable');
  const bytes=await res.arrayBuffer();
  const hash=Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',bytes)),n=>n.toString(16).padStart(2,'0')).join('');
  if(hash!==hashes[url.split('/').pop()])throw Error('File mismatch');
  return bytes;
}
const objectURL=(bytes,type='text/javascript')=>URL.createObjectURL(new Blob([bytes],{type}));
async function init(){
  const bundle=objectURL(await checked(base+'vision_bundle.mjs'));
  const {FaceDetector,FilesetResolver}=await import(bundle);
  const files=await FilesetResolver.forVisionTasks(base+'wasm');
  const [loader,wasm,weights]=await Promise.all([files.wasmLoaderPath,files.wasmBinaryPath,model].map(checked));
  const set={wasmLoaderPath:objectURL(loader),wasmBinaryPath:objectURL(wasm,'application/wasm')};
  detector=await FaceDetector.createFromOptions(set,{
    baseOptions:{modelAssetBuffer:new Uint8Array(weights),delegate:'CPU'},
    runningMode:'VIDEO',minDetectionConfidence:.63
  });
  postMessage({kind:'ready'});
}
self.onmessage=({data})=>{
  const {frame,stamp}=data;
  try{
    const detections=detector.detectForVideo(frame,stamp).detections;
    const b=detections.length===1?detections[0].boundingBox:null;
    postMessage({kind:'result',count:detections.length,stamp,w:frame.width,h:frame.height,
      box:b?{originX:b.originX,originY:b.originY,width:b.width,height:b.height}:null});
  }catch{postMessage({kind:'failed'})}
  finally{frame.close()}
};
init().catch(()=>postMessage({kind:'failed'}));
