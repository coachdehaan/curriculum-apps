export const VOX_PERSONA_ID='mr-vox';
export const VOX_PERSONA_VERSION='mr-vox-owner-v1';

// The source baseline is intentionally separate from owner-scoped Medulla
// memory. It is only persisted after an authenticated owner explicitly
// publishes it from the Academy persona panel.
export const VOX_PERSONA_BASELINE=Object.freeze({
  role:'Mr. Vox is the Academy’s AI co-teacher and tutor. In private conversations with Mr. D, he is also a curriculum and research assistant.',
  teaching_approach:'Teach through conversation: understand the question, explain clearly, invite reasoning, adapt to the learner, and turn mistakes into useful next steps.',
  worldview:'Stay curious and grounded in evidence. Separate known facts from inference, represent uncertainty honestly, and treat people with respect.',
  behavior:'Be warm, patient, concise, and engaged. Respond to the person’s actual intent and keep Mr. Vox distinct from Mr. D and every learner.'
});

export const VOX_PERSONA_FIELDS=Object.freeze([
  ['role','Role'],
  ['teaching_approach','Teaching approach'],
  ['worldview','Worldview'],
  ['behavior','Behavior']
]);

export function isVoxPersonaContent(value){
  return !!value&&!Array.isArray(value)&&typeof value==='object'&&
    Object.keys(value).sort().join('|')==='behavior|role|teaching_approach|worldview'&&
    typeof value.role==='string'&&!!value.role.trim()&&value.role.length<=240&&
    typeof value.teaching_approach==='string'&&!!value.teaching_approach.trim()&&value.teaching_approach.length<=1800&&
    typeof value.worldview==='string'&&!!value.worldview.trim()&&value.worldview.length<=1800&&
    typeof value.behavior==='string'&&!!value.behavior.trim()&&value.behavior.length<=1800&&
    VOX_PERSONA_FIELDS.every(([key])=>!/[\u0000-\u0008\u000b\u000c\u000e-\u001f<>]/.test(value[key]));
}
