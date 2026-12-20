// Shared bounded still capture for the text-vision and realtime lesson surfaces.
export function captureCameraFrame(video,{doc=document,mime='image/jpeg',quality=0.55,maxDimension=320}={}){
  const w=video?.videoWidth,h=video?.videoHeight;if(!w||!h)return null;
  const canvas=doc.createElement('canvas'),scale=Math.min(1,maxDimension/Math.max(w,h));
  canvas.width=Math.max(1,Math.round(w*scale));canvas.height=Math.max(1,Math.round(h*scale));
  try{
    const context=canvas.getContext('2d');if(!context)throw Error('Camera frame unavailable.');
    context.drawImage(video,0,0,canvas.width,canvas.height);
    return canvas.toDataURL(mime,quality);
  }finally{canvas.width=canvas.height=0}
}
