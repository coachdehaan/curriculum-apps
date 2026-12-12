export const PROVIDERS=Object.freeze([
  Object.freeze({id:'openai_local',label:'OpenAI Realtime + Academy 3D face',kind:'conversation+local_renderer',
    summary:'Current owner-gated baseline. Vox/OpenAI supplies speech and the Academy renderer supplies the face.',
    studentEligibility:'owner_only',benchmarkPolicy:'synthetic_owner_baseline',reason:'No face video is returned by the current OpenAI transport.',adapterImplemented:true,secretName:'OPENAI_API_KEY',
    features:Object.freeze({audio:true,video:false,transcripts:true,turnEvents:true,interruption:true,contextUpdates:false,toolCalls:true})}),
  Object.freeze({id:'nuplex',label:'Nuplex audiovisual persona',kind:'conversation+renderer',
    summary:'Separate hosted audiovisual agent; its persona, voice and conversation model are coupled.',
    studentEligibility:'not_eligible_under_current_beta',benchmarkPolicy:'adult_terms_review_required',reason:'Current Beta excludes under-18 education; adult-only education use remains unconfirmed.',adapterImplemented:false,secretName:'NUANCE_API_KEY',
    features:Object.freeze({audio:true,video:true,transcripts:true,turnEvents:true,interruption:true,contextUpdates:true,toolCalls:true})}),
  Object.freeze({id:'tavus',label:'Tavus CVI',kind:'conversation+renderer',
    summary:'CVI supports configurable pipeline layers and an external LLM; no Academy adapter is installed.',
    studentEligibility:'not_eligible_under_18',benchmarkPolicy:'requires_age_and_data_review',reason:'Tavus states its service is not intended for people under 18.',adapterImplemented:false,secretName:'TAVUS_API_KEY',
    features:Object.freeze({audio:true,video:true,transcripts:true,turnEvents:true,interruption:true,contextUpdates:true,toolCalls:true})}),
  Object.freeze({id:'anam',label:'Anam avatar',kind:'renderer_or_conversation',
    summary:'Supports a custom agent or external audio pipeline; benchmark restrictions require terms review.',
    studentEligibility:'not_verified',benchmarkPolicy:'prohibited_by_current_terms',reason:'Terms prohibit competitive analysis or benchmarking; do not include in cross-provider scoring without written permission.',adapterImplemented:false,secretName:'ANAM_API_KEY',
    features:Object.freeze({audio:true,video:true,transcripts:false,turnEvents:false,interruption:true,contextUpdates:false,toolCalls:false})}),
  Object.freeze({id:'liveavatar',label:'HeyGen LiveAvatar LITE',kind:'avatar_renderer',
    summary:'LITE receives the existing OpenAI Realtime audio and returns synchronized avatar video.',
    studentEligibility:'not_verified',benchmarkPolicy:'requires_age_and_data_review',reason:'Owner-only sandbox renderer; education/minor terms are not yet verified.',adapterImplemented:true,secretName:'LIVEAVATAR_API_KEY',
    features:Object.freeze({audio:true,video:true,transcripts:true,turnEvents:true,interruption:true,contextUpdates:false,toolCalls:true})})
]);

export const BENCHMARK_CASES=Object.freeze([
  Object.freeze({id:'chem01-cue-01',prompt:'Explain conservation of atoms in one short paragraph, then ask one check-for-understanding question.'}),
  Object.freeze({id:'chem01-cue-03',prompt:'Explain why coefficients change molecule counts while subscripts change a substance, using one example.'}),
  Object.freeze({id:'chem01-barge-in',prompt:'Begin a brief explanation of balancing a chemical equation. The evaluator will interrupt after the first sentence.'})
]);

export function providerBenchmarkEligible(id){return PROVIDERS.some(p=>p.id===id&&!['prohibited_by_current_terms','adult_terms_review_required'].includes(p.benchmarkPolicy))}

export function unavailableProviderCatalog(){
  return PROVIDERS.map(definition=>({...definition,configured:false,adapterReady:definition.adapterImplemented,
    available:false,status:'readiness_unavailable',personas:[],voices:[],models:[],reason:''}));
}

const validStatus=new Set(['ready','needs_credentials','needs_primary_provider','adapter_pending','adult_only_terms_review','unavailable']);
export function normalizeProviderCatalog(payload,{openAIEnabled=false}={}){
  const supplied=new Map((Array.isArray(payload?.providers)?payload.providers:[]).filter(p=>typeof p?.id==='string').map(p=>[p.id,p]));
  return PROVIDERS.map(definition=>{
    const server=supplied.get(definition.id)||{};
    const configured=definition.id==='openai_local'?!!openAIEnabled:server.configured===true;
    const adapterReady=definition.adapterImplemented||server.adapter_ready===true;
    let status=validStatus.has(server.status)?server.status:(!configured?'needs_credentials':adapterReady?'ready':'adapter_pending');
    if(definition.id==='nuplex'&&status==='adapter_pending')status='adult_only_terms_review';
    const available=configured&&adapterReady&&server.available!==false;
    return{...definition,configured,adapterReady,available,status,
      studentEligibility:typeof server.student_eligibility==='string'?server.student_eligibility:definition.studentEligibility,
      personas:Array.isArray(server.personas)?server.personas.filter(x=>typeof x==='string').slice(0,30):[],
      voices:Array.isArray(server.voices)?server.voices.filter(x=>typeof x==='string').slice(0,30):[],
      models:Array.isArray(server.models)?server.models.filter(x=>typeof x==='string').slice(0,30):[],
      reason:typeof server.reason==='string'&&server.reason?server.reason.slice(0,240):definition.reason||''};
  });
}

export function providerStatusText(provider){
  if(provider.available)return 'Configured and available';
  if(provider.status==='readiness_unavailable')return 'Server readiness unavailable; reconnect to check.';
  if(provider.status==='adult_only_terms_review')return 'Adult-only research; terms review and adapter required';
  if(!provider.configured)return 'Server credential not configured';
  if(!provider.adapterReady)return 'Credential present; Academy adapter is not implemented';
  return provider.reason||'Unavailable';
}
