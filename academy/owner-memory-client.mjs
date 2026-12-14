const MAX_TURN_CHARS=1200;

export function boundOwnerMemoryText(value,maxChars=MAX_TURN_CHARS){
  const text=String(value??'').trim();
  if(text.length<=maxChars)return text;
  const marker=' …[middle omitted for memory check]… ';
  const room=Math.max(0,maxChars-marker.length),head=Math.ceil(room/2),tail=room-head;
  return text.slice(0,head)+marker+(tail?text.slice(-tail):'');
}

export function ownerMemoryEvaluationInput(transcripts=[]){
  const turns=new Map();let fallbackOrder=0;
  for(const event of transcripts){
    const kind=event?.kind,rawTurnId=event?.turn_id;
    if(!['voice.question_transcript','voice.assistant_transcript'].includes(kind))continue;
    const turnId=typeof rawTurnId==='string'&&rawTurnId?rawTurnId:`unpaired:${String(event?.id||event?.event_key||'')}`;
    if(turnId==='unpaired:')continue;
    let turn=turns.get(turnId);
    if(!turn){turn={turn_id:turnId,turn_order:Number.isSafeInteger(event.turn_order)&&event.turn_order>0?event.turn_order:null,user:[],assistant:[],fallback_order:++fallbackOrder};turns.set(turnId,turn)}
    if(turn.turn_order===null&&Number.isSafeInteger(event.turn_order)&&event.turn_order>0)turn.turn_order=event.turn_order;
    const text=String(event.payload?.text??'').trim();if(!text)continue;
    if(kind==='voice.question_transcript')turn.user.push(text);else turn.assistant.push(text);
  }
  const groups=[...turns.values()],known=groups.filter(turn=>Number.isSafeInteger(turn.turn_order)).sort((a,b)=>a.turn_order-b.turn_order||a.fallback_order-b.fallback_order),unknown=groups.filter(turn=>!Number.isSafeInteger(turn.turn_order)).sort((a,b)=>a.fallback_order-b.fallback_order);
  const firstKnownArrival=known.length?Math.min(...known.map(turn=>turn.fallback_order)):Number.MAX_SAFE_INTEGER;
  const ordered=[...unknown.filter(turn=>turn.fallback_order<firstKnownArrival),...known,...unknown.filter(turn=>turn.fallback_order>=firstKnownArrival)];
  const completed=[],unpaired_utterances=[];
  ordered.forEach((turn,index)=>{
    const turn_number=index+1;
    const user=turn.user.join('\n'),assistant=turn.assistant.join('\n');
    if(user&&assistant)completed.push({turn_number,user,assistant});
    else{
      if(user)unpaired_utterances.push({turn_number,speaker:'user',text:user});
      if(assistant)unpaired_utterances.push({turn_number,speaker:'assistant',text:assistant});
    }
  });
  // Keep all usable transcript text transiently. The Worker applies explicit
  // session and character limits and rejects overflow instead of dropping turns.
  return{turns:completed,unpaired_utterances};
}

export function completedOwnerMemoryTurns(transcripts=[]){return ownerMemoryEvaluationInput(transcripts).turns}

export function ownerMemoryTopicRegistry(profile){
  const topics=Array.isArray(profile?.entries)?profile.entries.map(item=>item?.topic):[];
  return[...new Set(topics.filter(value=>typeof value==='string').map(value=>value.trim()).filter(value=>value&&value.length<=64&&!/[\u0000-\u001f<>]/.test(value)))].slice(0,30);
}
