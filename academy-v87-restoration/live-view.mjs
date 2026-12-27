// Keep high-frequency voice receipts away from the classroom renderer.
export function applyVoiceReceipt({data,body,learner,sessionId,update}){
  if(!data?.state||body?.learner!==learner||body?.session_id!==sessionId)return false;
  update(data.state);
  return true;
}

// Follow only a new lesson cue or an explicit request to resume following.
export function syncNotesScroll({box,cueKey,follow,force=false,lastCueKey=null,scrollTop=0}){
  if(!box)return{cueKey:lastCueKey,scrollTop};
  let nextScrollTop=Number.isFinite(scrollTop)?scrollTop:0;
  if(follow&&(force||cueKey!==lastCueKey)){
    const active=box.querySelector?.('.note-segment.active');
    if(active){
      nextScrollTop=Math.max(0,active.offsetTop-box.offsetTop-12);
      box.scrollTo?.({top:nextScrollTop,behavior:'smooth'});
    }
  }else box.scrollTop=nextScrollTop;
  return{cueKey,scrollTop:nextScrollTop};
}

const explicitMaleNames=/\b(male|david|mark|daniel|guy|alex|andrew|brian|davis|eric|fred|james|john|matthew|michael|onyx|tom)\b/i;
export function chooseLocalNarrationVoice(voices=[]){
  const english=voices.filter(voice=>typeof voice?.lang==='string'&&voice.lang.toLowerCase().startsWith('en'));
  return english.find(voice=>explicitMaleNames.test(voice.name||''))||english[0]||voices[0]||null;
}
