import {markSvg} from './whiteboard-view.mjs?build=teaching-candidate-r7';
let pdfjs;
async function engine(){
  const base=new URL('./vendor/pdfjs/',import.meta.url).href;
  if(!pdfjs)pdfjs=import(new URL('pdf.min.mjs',base).href).then(m=>{
    m.GlobalWorkerOptions.workerSrc=new URL('pdf.worker.min.mjs',base).href;return m;
  }).catch(e=>{pdfjs=null;throw e});
  return await pdfjs;
}
// A single revision-bound page PDF is received through the authenticated Agent queue.
export async function readBoardPdf(fetchChunk,reference,signal){
  const get=async chunk=>{if(signal?.aborted)throw Error('superseded');const r=await fetchChunk('library.asset',{...reference,chunk});
    if(!r?.ok||r.status!=='asset_chunk'||!r.asset)throw Error(r?.status||'asset_unavailable');return r.asset};
  const first=await get(0),count=first.chunks;
  if(!Number.isInteger(count)||count<1||count>263||!Number.isSafeInteger(first.bytes)||first.bytes<1||
     first.bytes>4200000||count!==Math.ceil(first.bytes/16000))throw Error('asset_too_large');
  const parts=new Array(count);parts[0]=first.data;
  for(let i=1;i<count;i+=4){
    await Promise.all(Array.from({length:Math.min(4,count-i)},async(_,j)=>{
      const a=await get(i+j);if(a.sha256!==first.sha256||a.chunks!==count||a.chunk!==i+j)throw Error('asset_changed');parts[i+j]=a.data;
    }));
    if(count>120&&i+4<count)await new Promise(resolve=>setTimeout(resolve,1200));
  }
  const bytes=new Uint8Array(first.bytes);let offset=0;
  for(const part of parts){const raw=atob(part);for(let i=0;i<raw.length;i++)bytes[offset++]=raw.charCodeAt(i)}
  if(offset!==bytes.length)throw Error('asset_length');
  const hash=[...new Uint8Array(await crypto.subtle.digest('SHA-256',bytes))].map(x=>x.toString(16).padStart(2,'0')).join('');
  if(hash!==first.sha256)throw Error('asset_digest');
  return {bytes,page:first.page,pages:first.pages,sha256:hash};
}
export function mountBoardPdf(host,asset,{zoom=1,marks=[],onState=()=>{}}={}){
  let closed=false,task=null,doc=null,renderTask=null,resize=null,serial=0,lastWidth=0;
  async function render(){
    const generation=++serial;
    try{
      const pdf=await engine();if(closed||generation!==serial)return;
      if(!task)task=pdf.getDocument({data:asset.bytes.slice(),useSystemFonts:true,isEvalSupported:false});
      doc=await task.promise;const page=await doc.getPage(1);
      if(closed||generation!==serial)return;
      renderTask?.cancel();
      const base=page.getViewport({scale:1}),width=Math.max(240,host.clientWidth||400);
      lastWidth=width;
      const viewport=page.getViewport({scale:width/base.width*zoom});
      const ratio=Math.min(2,window.devicePixelRatio||1);
      const surface=document.createElement('div');surface.className='board-pdf-page';surface.dataset.boardMarkHost='';
      surface.style.width=viewport.width+'px';surface.style.height=viewport.height+'px';surface.style.setProperty('--scale-factor',viewport.scale);
      const canvas=document.createElement('canvas');canvas.dataset.boardPageCanvas='';
      canvas.width=Math.ceil(viewport.width*ratio);canvas.height=Math.ceil(viewport.height*ratio);
      canvas.style.width=viewport.width+'px';canvas.style.height=viewport.height+'px';surface.append(canvas);
      const ctx=canvas.getContext('2d',{alpha:false});
      renderTask=page.render({canvasContext:ctx,viewport,transform:ratio===1?null:[ratio,0,0,ratio,0,0]});
      await renderTask.promise;if(closed||generation!==serial)return;
      const layer=document.createElement('div');layer.className='textLayer';surface.append(layer);
      const text=await page.getTextContent();if(closed||generation!==serial)return;
      const textLayer=new pdf.TextLayer({textContentSource:text,container:layer,viewport});await textLayer.render();
      if(closed||generation!==serial)return;
      surface.insertAdjacentHTML('beforeend',markSvg(marks));
      host.replaceChildren(surface);host.dataset.boardMediaState='rendered';onState('rendered',{page:asset.page,pages:asset.pages});
    }catch(e){if(!closed&&generation===serial&&e?.name!=='RenderingCancelledException'){
      host.dataset.boardMediaState='failed';host.dataset.boardFailure='page_render_failed';onState('failed',{reason:'page_render_failed'});
    }}
  }
  if(typeof ResizeObserver==='function'){resize=new ResizeObserver(()=>{if(!closed&&Math.abs(host.clientWidth-lastWidth)>2)void render()});resize.observe(host)}
  void render();
  return {setZoom(value){zoom=Math.min(3,Math.max(.75,value));void render()},
    setMarks(next){marks=next;const surface=host.querySelector('[data-board-mark-host]');if(surface){surface.querySelector('.board-mark-layer')?.remove();surface.insertAdjacentHTML('beforeend',markSvg(marks))}},
    destroy(){closed=true;serial++;resize?.disconnect();renderTask?.cancel();task?.destroy()?.catch(()=>{})}};
}
