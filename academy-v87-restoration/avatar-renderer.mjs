export const AVATAR_RENDERER_VERSION=1;
const REQUIRED=['setVoiceState','setAudioStream','setExpression','setVisible','destroy'];

// Appearance is a replaceable surface. It cannot access Academy records or authorize tools.
export function assertAvatarRenderer(renderer){
  if(!renderer||renderer.contractVersion!==AVATAR_RENDERER_VERSION)
    throw new TypeError('Avatar renderer contract version 1 is required.');
  for(const method of REQUIRED)if(typeof renderer[method]!=='function')
    throw new TypeError(`Avatar renderer is missing ${method}().`);
  const c=renderer.capabilities;
  if(!c||typeof c.audioDrivenLipSync!=='string'||typeof c.expressions!=='boolean'||
    typeof c.gaze!=='boolean'||typeof c.blink!=='boolean')
    throw new TypeError('Avatar renderer capabilities are required.');
  return renderer;
}
