// Browser-only adapter for the existing Academy UI. No authentication or server authority.
import {checkCoefficients,gradeQuiz,questionView,fixedExplanation,proposePractice,canonical} from './domain.mjs';
export function createBrowserAPI(lesson,replies,{storage,key='vox-academy-browser-v1',now=()=>new Date().toISOString(),uuid=()=>crypto.randomUUID()}={}) {
  const fail=message=>{throw Object.assign(Error(message),{status:400,noCommit:true});};
  const empty=()=>({learners:{},operations:{}});
  const read=()=>JSON.parse(storage.getItem(key)||'null')||empty();
  const state=(d,learner,sid)=>{
    const l=d.learners[learner],s=l?.sessions[sid];if(!s)fail('Open this fictional learner’s lesson again.');
    const events=l.events,quiz=events.filter(e=>e.kind==='assessment.graded').at(-1);
    const {assessment,retention,followup_practice,...publicLesson}=lesson;
    return {learner,session:{id:sid,purpose:'LEARNING',mode:s.mode},lesson:{...publicLesson,assessment:assessment.map(questionView)},progress:l.progress,
      notes:l.notes,memories:[],memory_prompt:{prompt:replies.general_review,basis_type:'GENERAL',basis_evidence_ids:[],historical_evidence_ids:[],basis_notice:'Browser practice only; no private learning-memory service.'},
      events,cursor:events.length,timeline_schema_version:1,mastery:quiz?'BROWSER_PRACTICE_'+quiz.payload.result.score+'_OF_5':'NO_EVIDENCE',retention_eligible:false,
      adaptive:proposePractice(lesson,events),counts:{objective:events.filter(e=>['practice.graded','activity.saved','assessment.graded'].includes(e.kind)).length,questions:events.filter(e=>e.kind==='question.asked').length,notes:l.notes.length},
      completed_cues:[...new Set(events.filter(e=>e.kind==='cue.changed').map(e=>e.cue_index))]};
  };
  async function request(path,{method='GET',body:b}={}) {
    if(path==='/api/bootstrap'){storage.setItem(key,JSON.stringify(read()));return {learners:['student_alpha','student_beta'],lesson_id:lesson.id,version:lesson.version,curriculum:'DRAFT',storage:'BROWSER_LOCAL',identity:'none',video:null,voice_experiment:{enabled:false,reason:'An independent voice backend is not configured.'},ai_text:{enabled:false,vision_enabled:false},integrations:{ai:'not_connected',remote_voice:'not_connected',teacher_video:'not_configured',medulla:'not_connected',firebase:'not_connected'}};}
    const d=read(),u=new URL(path,'https://academy.invalid');
    if(method==='GET'){
      if(u.pathname==='/api/state')return {state:state(d,u.searchParams.get('learner'),u.searchParams.get('session_id'))};
      if(u.pathname==='/api/operation'){const op=d.operations[u.searchParams.get('id')];return {found:!!op&&op.learner===u.searchParams.get('learner'),result:op?.result};}
      fail('This service needs an independent authenticated backend.');
    }
    const action=u.pathname.slice(5);if(!['student_alpha','student_beta'].includes(b?.learner))fail('Fictional learners only.');
    if(!b.operation_id)fail('An operation ID is required.');
    const signature=canonical({action,b}),old=d.operations[b.operation_id];
    if(old){if(old.signature!==signature)fail('Operation ID already used for different content.');return {result:{...old.result,replayed:true},state:state(d,b.learner,old.result.session_id||b.session_id)};}
    const l=d.learners[b.learner]??={sessions:{},events:[],notes:[],progress:{cue_index:0,playhead_ms:0}};
    let result={},sid=b.session_id;
    const event=(kind,payload,parent_id=null)=>{const id=uuid();l.events.push({id,event_id:id,seq:l.events.length+1,sequence:l.events.length+1,kind,payload,parent_id,session_id:sid,cue_index:l.progress.cue_index,playhead_ms:0,source_type:'BROWSER_PRACTICE',review_state:'LOCAL_EDITABLE',created_at:now()});return id;};
    const bounded=(x,max)=>typeof x==='string'&&x.trim()&&x.length<=max?x.trim():fail('Enter text within the displayed limit.');
    if(action==='session'){
      if(b.purpose!=='LEARNING')fail('Independent retention requires the authenticated backend. Browser practice cannot establish independent retention.');
      sid=uuid();l.sessions[sid]={mode:'LESSON'};result.session_id=sid;event('session.started',{source:'browser_local'});
    }else{
      if(!l.sessions[sid])fail('Open the lesson first.');
      if(action==='cue'){
        if(!Number.isInteger(b.cue_index)||b.cue_index<0||b.cue_index>=lesson.instruction_flow.length)fail('Invalid lesson section.');
        l.progress={cue_index:b.cue_index,playhead_ms:0};l.sessions[sid].mode='LESSON';result.event_id=event('cue.changed',{});
      }else if(action==='resume'){l.sessions[sid].mode='LESSON';result.event_id=event('lesson.resumed',{});
      }else if(action==='question'){
        const message=bounded(b.message,600),qid=event('question.asked',{message});l.sessions[sid].mode='PAUSED';result.event_id=event('teacher.explained',fixedExplanation(message,replies),qid);
      }else if(['practice','activity'].includes(action)){
        const q=[...lesson.assessment,lesson.followup_practice].find(q=>q.id===b.question_id&&q.kind==='balance');if(!q)fail('Unknown fixed practice item.');
        const feedback=checkCoefficients(q,b.answer);result.feedback=feedback;result.event_id=event(action==='activity'?'activity.saved':'practice.graded',{answer:b.answer,result:feedback,observation:String(b.observation||'').slice(0,600)});
      }else if(action==='quiz'){
        const feedback=gradeQuiz(lesson,b.answers);feedback.mastery_state='BROWSER_PRACTICE_ONLY';result.feedback=feedback;result.event_id=event('assessment.graded',{answers:b.answers,result:feedback});
      }else if(action==='note'){
        const text=bounded(b.text,2000),source=b.source_event_id?l.events.find(e=>e.id===b.source_event_id&&e.kind==='teacher.explained'):null;
        if(b.source_event_id&&(!source||source.payload.text!==text))fail('Explanation unavailable for this fictional learner.');
        const id=uuid();l.notes.push({id,text,source_event_id:source?.id||null,kind:b.kind==='annotation'?'annotation':'personal',provenance:'BROWSER_LOCAL_UNVERIFIED',revision:1,cue_index:l.progress.cue_index,updated_at:now()});result.note_id=id;result.event_id=event('note.saved',{source:'browser_local'});
      }else if(['edit_note','delete_note'].includes(action)){
        const n=l.notes.find(n=>n.id===b.note_id);if(!n||n.revision!==b.revision)fail('Note changed or unavailable.');
        if(action==='delete_note')l.notes=l.notes.filter(x=>x!==n);else{n.text=bounded(b.text,2000);n.correction_reason=bounded(b.reason,500);n.historical_source_id=n.source_event_id;n.source_event_id=null;n.provenance='MANUAL_UNVERIFIED';n.revision++;n.updated_at=now();}
        result.event_id=event(action==='delete_note'?'note.deleted':'note.corrected',{source:'browser_local'});
      }else if(action==='speech'){result.event_id=event('speech.'+String(b.phase),{source:'device_narration'});
      }else fail('This action needs an independent authenticated backend.');
    }
    d.operations[b.operation_id]={signature,result,learner:b.learner};
    storage.setItem(key,JSON.stringify(d)); // A failed write is never reported as saved.
    return {result,state:state(d,b.learner,sid)};
  }
  return (path,options)=>globalThis.navigator?.locks?navigator.locks.request(key,()=>request(path,options)):request(path,options);
}
