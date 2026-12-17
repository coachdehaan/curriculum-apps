import init from './voice-runtime/package/espeak-ng.js';
const mod=await init(),voice=new mod.eSpeakNGWorker();
voice.set_voice('en-us');voice.rate=156;
export function synth(text){
 if(typeof text!=='string'||!text.trim()||text.length>600)throw Error('Invalid sentence');
 const chunks=[],cues=[];
 voice.synthesize(text.replace(/[<>\[\]]/g,' '),(samples,events)=>{
   chunks.push(Buffer.from(samples.buffer,samples.byteOffset,samples.byteLength));
   for(const e of events)if(e.type==='phoneme')cues.push([e.audio_position,e.id.replace(/[\u02c8\u02cc\u02d0]/gu,'')])
 });
 const pcm=Buffer.concat(chunks);
 if(!pcm.length||!cues.length)throw Error('Missing audio');
 return {rate:voice.samplerate,audio:pcm.toString('base64'),cues}
}
