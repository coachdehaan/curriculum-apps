// Render only provider IDs and URLs validated by the Academy. No provider HTML is inserted.
const allowed=(value,hosts)=>{try{const u=new URL(value);return u.protocol==='https:'&&hosts.includes(u.hostname)&&!u.username&&!u.password?u.href:null}catch{return null}};
const players=new WeakMap(),activated=new WeakSet();
let youtubePromise;
function youtubeApi(){
  if(window.YT?.Player)return Promise.resolve(window.YT);
  if(!youtubePromise)youtubePromise=new Promise((resolve,reject)=>{
    const script=document.createElement('script');script.src='https://www.youtube.com/iframe_api';
    const timer=setTimeout(()=>reject(Error('player_unavailable')),12000);
    script.onerror=()=>{clearTimeout(timer);reject(Error('player_unavailable'))};
    const poll=setInterval(()=>{if(window.YT?.Player){clearInterval(poll);clearTimeout(timer);resolve(window.YT)}},100);
    setTimeout(()=>clearInterval(poll),13000);document.head.append(script);
  });
  return youtubePromise;
}
export function teacherMediaFigure(item,esc){
  const source=allowed(item.source_url,['commons.wikimedia.org','www.youtube.com','phet.colorado.edu','europepmc.org']);
  const license=allowed(item.license_url,['creativecommons.org']);
  if(!source||!(/^[a-f0-9]{24}$/.test(item.key||'')))return '<p>Source unavailable.</p>';
  let body='';
  if(item.provider==='youtube'&&/^[A-Za-z0-9_-]{11}$/.test(item.id||'')){
    const src='https://www.youtube-nocookie.com/embed/'+item.id+'?enablejsapi=1&origin='+encodeURIComponent(location.origin)+'&start='+Math.max(0,Math.min(3600,Number(item.start)||0));
    body='<iframe data-teacher-player title="'+esc(item.title)+'" src="'+esc(src)+'" allow="accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture; web-share" allowfullscreen referrerpolicy="strict-origin-when-cross-origin" style="width:100%;aspect-ratio:16/9;border:0"></iframe>';
  }else if(item.provider==='link'&&item.embed_url){
    const src=allowed(item.embed_url,['phet.colorado.edu']);
    if(src&&src==='https://phet.colorado.edu/sims/html/energy-forms-and-changes/latest/energy-forms-and-changes_all.html')body='<iframe data-teacher-simulation title="'+esc(item.title)+'" src="'+esc(src)+'" style="width:100%;height:420px;border:0"></iframe>';
  }else if(item.provider==='commons'){
    const url=allowed(item.url,['upload.wikimedia.org','commons.wikimedia.org']);
    if(url)body='<div class="board-mark-host" data-board-mark-host><img data-teacher-image crossorigin="anonymous" src="'+esc(url)+'" alt="'+esc(item.title)+'" style="max-width:100%;height:auto"></div>';
  }
  if(!body)body='<p><a target="_blank" rel="noopener noreferrer" href="'+esc(source)+'">Open original resource</a></p>';
  return '<figure class="board-visual" data-teacher-media="'+esc(item.key)+'">'+body+'<figcaption>'+esc(item.title)+' · '+esc(item.artist)+' · '+(license?'<a target="_blank" rel="noopener noreferrer" href="'+esc(license)+'">'+esc(item.license)+'</a>':esc(item.license))+' · <a target="_blank" rel="noopener noreferrer" href="'+esc(source)+'">Original source</a></figcaption><p data-media-fallback hidden><a target="_blank" rel="noopener noreferrer" href="'+esc(source)+'">Open the original source</a></p><p data-media-explanation></p></figure>';
}
// Image candidates are loaded before replacing the current board.
export function prepareTeacherMedia(item){
  if(item?.provider!=='commons')return Promise.resolve(true);
  const url=allowed(item.url,['upload.wikimedia.org','commons.wikimedia.org']);
  if(!url||typeof Image!=='function')return Promise.resolve(false);
  return new Promise(resolve=>{
    const img=new Image(),timer=setTimeout(()=>finish(false),6000);
    function finish(ok){clearTimeout(timer);img.onload=null;img.onerror=null;resolve(ok)}
    img.onload=()=>finish(img.naturalWidth>0);img.onerror=()=>finish(false);img.src=url;
  });
}
export function activateTeacherMedia(root,{onReceipt,onFailure}){
  for(const figure of root.querySelectorAll('[data-teacher-media]')){
    if(activated.has(figure))continue;activated.add(figure);
    const key=figure.dataset.teacherMedia,img=figure.querySelector('[data-teacher-image]'),frame=figure.querySelector('[data-teacher-player]'),simulation=figure.querySelector('[data-teacher-simulation]');
    const ready=kind=>{if(!figure.isConnected)return;figure.dataset.boardMediaState=kind;onReceipt(key,kind,figure)};
    const fail=()=>{if(!figure.isConnected)return;figure.dataset.boardMediaState='failed';figure.dataset.boardFailure='media_load_failed';const fallback=figure.querySelector('[data-media-fallback]');if(fallback)fallback.hidden=false;if(img)img.hidden=true;if(frame)frame.hidden=true;onFailure(key,figure)};
    if(img){const decoded=async()=>{try{if(img.decode)await img.decode();if(img.naturalWidth>0)ready('displayed');else fail()}catch{fail()}};
      if(img.complete)void decoded();else{img.addEventListener('load',decoded,{once:true});img.addEventListener('error',fail,{once:true})}}
    else if(frame)youtubeApi().then(YT=>{
      if(!figure.isConnected)return;
      const timer=setTimeout(fail,10000);
      const player=new YT.Player(frame,{events:{onReady:()=>{clearTimeout(timer);ready('player_ready')},onStateChange:e=>{if(e.data===1)ready('playing')},onError:()=>{clearTimeout(timer);fail()}}});
      players.set(figure,player);
    }).catch(fail);
    else if(simulation){simulation.addEventListener('load',()=>ready('frame_loaded'),{once:true});simulation.addEventListener('error',fail,{once:true})}
    else ready('link');
  }
}
export function pauseTeacherMedia(root=document){
  for(const figure of root.querySelectorAll('[data-teacher-media]')){try{players.get(figure)?.pauseVideo?.()}catch{}}
}
