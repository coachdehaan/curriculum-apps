export const CONVERSATION_ADAPTER_VERSION=1;
export const CONVERSATION_ADAPTER_METHODS=Object.freeze([
  'start','stop','interrupt','setMicrophoneEnabled','setOutputMuted','resumePlayback',
  'shareObservation','setContext','setTools','sendToolResult'
]);

const captureOwners=new Set(['adapter','host','none']);
const outputKinds=new Set(['remote-track','none']);

// Providers own transport only. Academy owns learner identity, policy, records and tool authorization.
export function assertConversationAdapter(adapter){
  if(!adapter||adapter.contractVersion!==CONVERSATION_ADAPTER_VERSION)
    throw new TypeError('Conversation adapter contract version 1 is required.');
  for(const method of CONVERSATION_ADAPTER_METHODS)
    if(typeof adapter[method]!=='function')throw new TypeError(`Conversation adapter is missing ${method}().`);
  const c=adapter.capabilities;
  if(!c||!c.input||!c.output||!c.features)throw new TypeError('Conversation adapter capabilities are required.');
  for(const kind of ['audio','video']){
    if(!captureOwners.has(c.input[kind]))throw new TypeError(`Invalid ${kind} input ownership.`);
    if(!outputKinds.has(c.output[kind]))throw new TypeError(`Invalid ${kind} output capability.`);
  }
  if(typeof c.input.acceptsHostTracks!=='boolean'||
    ((c.input.audio==='host'||c.input.video==='host')&&!c.input.acceptsHostTracks))
    throw new TypeError('Host-owned input tracks must be explicitly supported.');
  for(const feature of ['transcripts','turnEvents','interruption','contextUpdates','toolCalls'])
    if(typeof c.features[feature]!=='boolean')throw new TypeError(`Invalid ${feature} capability.`);
  return adapter;
}

export function isConversationEvent(event){
  return !!event&&typeof event.phase==='string'&&event.phase.length<=64&&
    typeof event.event_key==='string'&&event.event_key.length<=128&&
    typeof event.text==='string'&&event.text.length<=4096;
}
