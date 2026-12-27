// Only fixed labels and bounded timing can cross the diagnostic boundary.
export function normalizeVoiceDiagnostic(value,toolNames){
  if(!value||typeof value!=='object'||Array.isArray(value))return null;
  const elapsed=Number.isSafeInteger(value.elapsed_ms)&&value.elapsed_ms>=0&&value.elapsed_ms<=120000?value.elapsed_ms:null;
  if(value.kind==='tool'&&toolNames.includes(value.tool)&&['confirmed','unconfirmed','error'].includes(value.outcome))
    return {kind:'tool',tool:value.tool,outcome:value.outcome,elapsed_ms:elapsed};
  if(value.kind==='interruption'&&['requested','buffer_cleared'].includes(value.outcome)&&
     ['learner_interrupt','server_vad_speech_started','provider_buffer_cleared'].includes(value.reason))
    return {kind:'interruption',outcome:value.outcome,reason:value.reason,elapsed_ms:elapsed};
  return null;
}
