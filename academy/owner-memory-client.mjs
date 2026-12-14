const MAX_TURN_CHARS=1200;

export function boundOwnerMemoryText(value,maxChars=MAX_TURN_CHARS){
  const text=String(value??'').trim();
  if(text.length<=maxChars)return text;
  const marker=' …[middle omitted for memory check]… ';
  const room=Math.max(0,maxChars-marker.length),head=Math.ceil(room/2),tail=room-head;
  return text.slice(0,head)+marker+(tail?text.slice(-tail):'');
}

export function completedOwnerMemoryTurns(transcripts=[]){
  const turns=new Map();let fallbackOrder=0;
  for(const event of transcripts){
    const kind=event?.kind,turnId=event?.turn_id;
    if(!['voice.question_transcript','voice.assistant_transcript'].includes(kind)||typeof turnId!=='string'||!turnId)continue;
    let turn=turns.get(turnId);
    if(!turn){turn={turn_id:turnId,turn_order:Number.isSafeInteger(event.turn_order)&&event.turn_order>0?event.turn_order:null,user:[],assistant:[],fallback_order:++fallbackOrder};turns.set(turnId,turn)}
    if(turn.turn_order===null&&Number.isSafeInteger(event.turn_order)&&event.turn_order>0)turn.turn_order=event.turn_order;
    const text=String(event.payload?.text??'').trim();if(!text)continue;
    if(kind==='voice.question_transcript')turn.user.push(text);else turn.assistant.push(text);
  }
  return [...turns.values()]
    .filter(turn=>turn.user.length&&turn.assistant.length)
    .sort((a,b)=>(a.turn_order??Number.MAX_SAFE_INTEGER)-(b.turn_order??Number.MAX_SAFE_INTEGER)||a.fallback_order-b.fallback_order)
    // Keep the complete transient transcript for the whole-session Stop review.
    // The Worker applies an explicit session-size limit and rejects overflow;
    // silently dropping the middle would make the recap misleading.
    .map((turn,index)=>({turn_number:turn.turn_order??index+1,user:turn.user.join('\n'),assistant:turn.assistant.join('\n')}));
}

