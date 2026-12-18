// Browser measurements for the shared board. Coordinates are normalized to the source surface.
const clamp=(n,lo=0,hi=1)=>Math.min(hi,Math.max(lo,Number.isFinite(n)?n:lo));
const short=(s,n)=>String(s??'').slice(0,n);
function rect(el){try{const r=el?.getBoundingClientRect?.();return r&&r.width>0&&r.height>0?r:null}catch{return null}}
function overlap(a,b){return !!a&&!!b&&a.right>b.left&&a.left<b.right&&a.bottom>b.top&&a.top<b.bottom}
export function captureBoardView({root,descriptor,pending,revision=0,settings={},marks=[],win=globalThis.window}){
  const content=root?.querySelector?.('[data-board-content]'),matched=!!content&&content.dataset?.boardId===descriptor.id;
  const viewport=root?.querySelector?.('[data-board-viewport]'),bounds=rect(viewport)||rect(content);
  const screen={left:0,top:0,right:win?.innerWidth||0,bottom:win?.innerHeight||0};
  const clip=bounds?{left:Math.max(bounds.left,screen.left),top:Math.max(bounds.top,screen.top),right:Math.min(bounds.right,screen.right),bottom:Math.min(bounds.bottom,screen.bottom)}:null;
  const inView=matched&&!!clip&&clip.right>clip.left&&clip.bottom>clip.top&&overlap(rect(content),clip);
  const blocks=matched?[...(content.querySelectorAll?.('[data-board-block]')||[])].filter(el=>overlap(rect(el),clip)).slice(0,12).map(el=>({
    index:Number(el.dataset.boardBlock),text:short(el.textContent,500)})):[];
  const pdfText=matched?[...(content.querySelectorAll?.('[data-board-pdf] .textLayer span')||[])].filter(el=>overlap(rect(el),clip)).map(el=>el.textContent).join(' '):'';
  const media=matched?content.querySelector?.('[data-teacher-media], [data-board-page], .board-visual'):null;
  const mediaState=media?.dataset?.boardMediaState||media?.dataset?.mediaState||(media?'loading':null);
  const selection=win?.getSelection?.();let selected='';
  if(selection&&!selection.isCollapsed&&content?.contains?.(selection.anchorNode)&&content?.contains?.(selection.focusNode))selected=short(selection.toString(),500);
  const surface=rect(content);
  return {id:descriptor.id,kind:descriptor.kind,title:short(descriptor.title,160),source:short(descriptor.source,300),
    source_revision:descriptor.revision??null,section:short(descriptor.section,100),part:descriptor.part??null,
    revision,request:pending?{revision:pending.revision,kind:pending.kind,query:pending.query}:null,
    rendered:matched&&(!media||['displayed','rendered','player_ready','playing','frame_loaded'].includes(mediaState)),in_view:inView,media_state:mediaState,media_in_view:!!media&&overlap(rect(media),clip),
    failure:short(media?.dataset?.boardFailure,100)||null,
    zoom:clamp(settings.zoom||1,.75,3),position:{x:viewport?clamp(viewport.scrollLeft/Math.max(1,viewport.scrollWidth-viewport.clientWidth)):0,
      y:viewport?clamp(viewport.scrollTop/Math.max(1,viewport.scrollHeight-viewport.clientHeight)):0},
    visible_region:surface&&clip?{x:clamp((clip.left-surface.left)/surface.width),y:clamp((clip.top-surface.top)/surface.height),
      right:clamp((clip.right-surface.left)/surface.width),bottom:clamp((clip.bottom-surface.top)/surface.height)}:null,
    visible_text:short(pdfText||blocks.map(b=>b.text).join('\n')|| (inView?descriptor.text:''),4000),blocks,selection:selected,
    marks:marks.map(m=>({...m})),selected_block:settings.selectedBlock??null};
}
export function validMark(m){
  const point=p=>p&&Number.isFinite(p.x)&&Number.isFinite(p.y)&&p.x>=0&&p.x<=1&&p.y>=0&&p.y<=1;
  return !!m&&['point','circle','highlight','draw'].includes(m.kind)&&point(m)&&point({x:m.x2,y:m.y2})&&
    (m.kind!=='draw'||Array.isArray(m.points)&&m.points.length>=2&&m.points.length<=64&&m.points.every(point));
}
// Typed controls use the same board operations as the voice tools.
export function parseWhiteboardCommand(message){
  const t=String(message||'').trim().replace(/[.!]$/,'');
  let m=t.match(/^(?:please )?(undo|clear) (?:the )?whiteboard marks?$/i);
  if(m)return {type:'mark',args:{action:m[1].toLowerCase()}};
  m=t.match(/^(?:please )?zoom (?:the )?whiteboard to (\d{2,3})%$/i);
  if(m&&Number(m[1])>=75&&Number(m[1])<=300)return {type:'view',args:{action:'zoom',zoom:Number(m[1])/100}};
  if(/^(?:please )?fit (?:the )?whiteboard$/i.test(t))return {type:'view',args:{action:'fit'}};
  m=t.match(/^(?:please )?scroll (?:the )?whiteboard (up|down)$/i);
  if(m)return {type:'view',args:{action:m[1].toLowerCase()}};
  m=t.match(/^(?:please )?highlight (?:the )?whiteboard text ["“](.{2,160})["”]$/i);
  if(m)return {type:'text',args:{text:m[1]}};
  m=t.match(/^(?:please )?(circle|highlight) (?:the )?whiteboard from (\d{1,3})%\s*,\s*(\d{1,3})% to (\d{1,3})%\s*,\s*(\d{1,3})%$/i);
  if(m&&m.slice(2).every(n=>Number(n)<=100))return {type:'mark',args:{action:m[1].toLowerCase(),x:+m[2]/100,y:+m[3]/100,x2:+m[4]/100,y2:+m[5]/100}};
  m=t.match(/^(?:please )?point on (?:the )?whiteboard at (\d{1,3})%\s*,\s*(\d{1,3})%$/i);
  if(m&&+m[1]<=100&&+m[2]<=100)return {type:'mark',args:{action:'point',x:+m[1]/100,y:+m[2]/100,x2:+m[1]/100,y2:+m[2]/100}};
  return null;
}
export function markSvg(marks=[]){
  const p=n=>Math.round(n*1000);
  const shapes=marks.filter(validMark).map(m=>{
    const x=p(m.x),y=p(m.y),x2=p(m.x2),y2=p(m.y2),left=Math.min(x,x2),top=Math.min(y,y2),w=Math.max(3,Math.abs(x2-x)),h=Math.max(3,Math.abs(y2-y));
    if(m.kind==='point')return '<circle cx="'+x+'" cy="'+y+'" r="9" fill="#cf432d"/>';
    if(m.kind==='circle')return '<ellipse cx="'+(left+w/2)+'" cy="'+(top+h/2)+'" rx="'+w/2+'" ry="'+h/2+'" fill="none" stroke="#cf432d" stroke-width="4"/>';
    if(m.kind==='highlight')return '<rect x="'+left+'" y="'+top+'" width="'+w+'" height="'+h+'" fill="#ffd34d" opacity=".35"/>';
    return '<polyline points="'+m.points.map(q=>p(q.x)+','+p(q.y)).join(' ')+'" fill="none" stroke="#cf432d" stroke-width="4" stroke-linecap="round" stroke-linejoin="round"/>';
  });
  return '<svg class="board-mark-layer" viewBox="0 0 1000 1000" preserveAspectRatio="none" aria-hidden="true">'+shapes.join('')+'</svg>';
}
// Capture only an inspectable image or PDF canvas, never an iframe or the learner's camera.
export function captureBoardImage(root,maxChars=90000){
  const canvas=root?.querySelector?.('canvas[data-board-page-canvas]'),img=root?.querySelector?.('img[data-teacher-image],img[data-board-inspectable]');
  const source=canvas||img;if(!source)return null;
  const w=canvas?.width||img?.naturalWidth,h=canvas?.height||img?.naturalHeight;if(!w||!h)return null;
  try{
    const out=root.ownerDocument.createElement('canvas'),scale=Math.min(1,900/w,900/h);
    out.width=Math.max(1,Math.round(w*scale));out.height=Math.max(1,Math.round(h*scale));
    const ctx=out.getContext('2d');ctx.fillStyle='#fff';ctx.fillRect(0,0,out.width,out.height);ctx.drawImage(source,0,0,out.width,out.height);
    for(const q of [.78,.6,.42]){const data=out.toDataURL('image/jpeg',q);if(data.length<=maxChars)return data}
  }catch{}return null;
}


export function matchBoardTextSegments(segments,needle){
  const normalize=s=>String(s||'').replace(/\s+/g,' ').trim().toLowerCase();
  const target=normalize(needle);if(!target)return [];
  let text='',positions=[];
  for(let i=0;i<segments.length;i++){
    const raw=String(segments[i]||'');
    if(text&&!text.endsWith(' ')){text+=' ';positions.push(null)}
    for(let j=0;j<raw.length;j++){
      const c=raw[j].toLowerCase();
      if(/\s/.test(c)){if(text&&!text.endsWith(' ')){text+=' ';positions.push(null)}}
      else{for(const ch of c){text+=ch;positions.push({segment:i,offset:j})}}
    }
  }
  const matches=[];let at=0;
  while((at=text.indexOf(target,at))>=0){
    const bySegment=new Map();
    for(const p of positions.slice(at,at+target.length))if(p){
      const prior=bySegment.get(p.segment);if(prior)prior.end=p.offset+1;else bySegment.set(p.segment,{segment:p.segment,start:p.offset,end:p.offset+1});
    }
    matches.push([...bySegment.values()]);at+=target.length;
  }
  return matches;
}
// PDF.js text spans are positioned over the actual source page.
export function findPdfTextMark(root,needle){
  const active=root?.querySelector?.('[data-board-pdf][data-active]');
  const host=active?active.querySelector('[data-board-mark-host]'):root?.querySelector?.('[data-board-pdf] [data-board-mark-host]'),layer=host?.querySelector('.textLayer');
  if(!host||!layer)return {status:'text_layer_unavailable'};
  const nodes=[...layer.querySelectorAll('span')].filter(e=>e.firstChild?.nodeType===3&&e.textContent.trim());
  const matches=matchBoardTextSegments(nodes.map(e=>e.firstChild.textContent),needle);
  if(matches.length!==1)return {status:matches.length?'ambiguous_text':'text_unavailable'};
  const bounds=host.getBoundingClientRect();if(!bounds.width||!bounds.height)return {status:'page_unavailable'};
  const marks=[];
  for(const part of matches[0]){
    const node=nodes[part.segment].firstChild,range=host.ownerDocument.createRange();
    range.setStart(node,part.start);range.setEnd(node,part.end);
    for(const r of range.getClientRects()){
      const clamp=n=>Math.min(1,Math.max(0,n)),x=clamp((r.left-bounds.left)/bounds.width),y=clamp((r.top-bounds.top)/bounds.height),
        x2=clamp((r.right-bounds.left)/bounds.width),y2=clamp((r.bottom-bounds.top)/bounds.height);
      if(x2>x&&y2>y)marks.push({kind:'highlight',x,y,x2,y2});
    }
  }
  const merged=[];
  for(const m of marks.sort((a,b)=>a.y-b.y||a.x-b.x)){
    const last=merged.at(-1);
    if(last&&Math.abs(last.y-m.y)<.003&&Math.abs(last.y2-m.y2)<.003&&m.x-last.x2<.015){
      last.x2=Math.max(last.x2,m.x2);last.x=Math.min(last.x,m.x);
    }else merged.push({...m});
  }
  return merged.length?{status:'found',host,element:nodes[matches[0][0].segment],marks:merged}:{status:'text_unavailable'};
}
