// Shared chemistry practice functions; browser results are editable and never authoritative grades.
export const ELEMENTS=new Set(('H He Li Be B C N O F Ne Na Mg Al Si P S Cl Ar K Ca Sc Ti V Cr Mn Fe Co Ni Cu Zn Ga Ge As Se Br Kr Rb Sr Y Zr Nb Mo Tc Ru Rh Pd Ag Cd In Sn Sb Te I Xe Cs Ba La Ce Pr Nd Pm Sm Eu Gd Tb Dy Ho Er Tm Yb Lu Hf Ta W Re Os Ir Pt Au Hg Tl Pb Bi Po At Rn Fr Ra Ac Th Pa U Np Pu Am Cm Bk Cf Es Fm Md No Lr Rf Db Sg Bh Hs Mt Ds Rg Cn Nh Fl Mc Lv Ts Og').split(' '));
const object=x=>x!==null&&typeof x==='object'&&!Array.isArray(x);
export function parseFormula(formula){
  if(typeof formula!=='string'||formula.length<1||formula.length>64)throw Error('Formula must be 1–64 ASCII characters');
  const counts={};let pos=0;
  while(pos<formula.length){const m=/^([A-Z][a-z]?)([0-9]*)/.exec(formula.slice(pos));if(!m||!ELEMENTS.has(m[1]))throw Error('Unsupported element/formula syntax');
    if(m[2]&&(m[2].startsWith('0')||m[2].length>4))throw Error('Subscripts must be positive and at most four digits');
    counts[m[1]]=(counts[m[1]]||0)+Number(m[2]||1);pos+=m[0].length;}
  return Object.fromEntries(Object.entries(counts).sort());
}
const gcd=(a,b)=>b?gcd(b,a%b):a;
export function checkCoefficients(q,a){
  if(!object(a)||Object.keys(a).some(k=>!['coefficients','reactants','products'].includes(k)))return{correct:false,code:'invalid_answer'};
  if(JSON.stringify(a.reactants??q.reactants)!==JSON.stringify(q.reactants)||JSON.stringify(a.products??q.products)!==JSON.stringify(q.products))return{correct:false,code:'changed_species',canonical_reactants:q.reactants,canonical_products:q.products};
  const v=a.coefficients,formulas=[...q.reactants,...q.products];
  if(!Array.isArray(v)||v.length!==formulas.length||v.some(c=>typeof c!=='number'||!Number.isInteger(c)||c<1||c>10000))return{correct:false,code:'invalid_coefficients'};
  const left={},right={};formulas.forEach((f,i)=>{const dest=i<q.reactants.length?left:right;for(const[e,n]of Object.entries(parseFormula(f)))dest[e]=(dest[e]||0)+n*v[i]});
  const atoms=Object.fromEntries([...new Set([...Object.keys(left),...Object.keys(right)])].sort().map(e=>[e,{reactants:left[e]||0,products:right[e]||0}]));
  const code=Object.values(atoms).some(c=>c.reactants!==c.products)?'unbalanced':v.reduce(gcd)!==1?'nonminimal_multiple':'correct';
  return{correct:code==='correct',code,atom_counts:atoms};
}
export function gradeQuiz(lesson,answers){
  if(!object(answers)||Object.keys(answers).some(id=>!lesson.assessment.some(q=>q.id===id)))throw Error('Answers must use the fixed question IDs');
  const results={};for(const q of lesson.assessment){const a=answers[q.id]??{};if(q.kind==='balance')results[q.id]=checkCoefficients(q,a);else{
    const correct=object(a)&&Object.keys(a).sort().join(',')==='choice,reason'&&typeof a.choice==='string'&&a.choice.trim().toLowerCase()==='b'&&a.reason==='subscripts_define_substance';
    results[q.id]={correct,code:correct?'correct':'incorrect_identity_reason'};}}
  const score=Object.values(results).filter(r=>r.correct).length;
  return{score,out_of:5,results,mastery_state:score>=4&&results.Q5.correct?'PROVISIONAL_REQUIRES_RETENTION':'PRACTICE_NEEDED',grading:'deterministic_fixed_items_v1'};
}
export function validateCandidate(q){
  if(!q||q.kind!=='balance'||!Array.isArray(q.reactants)||!Array.isArray(q.products)||!Array.isArray(q.expected))throw Error('A fixed balance candidate is required');
  if(q.reactants.length<1||q.products.length<1||q.reactants.length+q.products.length>8)throw Error('Candidate size unsupported');
  const r=checkCoefficients(q,{coefficients:q.expected});if(!r.correct)throw Error('Candidate key fails conservation/minimality');return q;
}
export const questionView=q=>Object.fromEntries(Object.entries(q).filter(([k])=>['id','kind','reactants','products','prompt','choices','reason_prompt','reasons'].includes(k)));
export function topicSupported(topic,records){
  if(topic==='general_review')return records.length>0;
  return records.some(r=>{const b=r.body,pairs=r.kind==='QUIZ'?Object.entries(b.result.results).map(([id,f])=>[f,b.answers[id]||{}]):[[b.result,b.answer]];
    return pairs.some(([f,a])=>{const o=f.atom_counts?.O;return topic==='oxygen_count'?!!o&&o.reactants!==o.products:topic==='coefficient_vs_subscript'&&(f.code==='changed_species'||f.code==='incorrect_identity_reason'&&(['a','c'].includes(String(a.choice||'').trim().toLowerCase())||a.reason==='subscripts_are_optional'))})});
}
export function fixedExplanation(message,replies){
  const words=new Set(message.toLowerCase().match(/[a-z0-9]+/g)||[]),has=xs=>xs.some(x=>words.has(x));
  if(has(['bible','biblical','faith','god','scripture','creation']))return has(['oxygen','o2','coefficient','coefficients','subscript','subscripts','atoms','balance','balancing'])?{kind:'separate_domains',topic:null,source_kind:'optional_interpretation_draft',text:'Please separate the empirical chemistry question from optional interpretation. Atom counts provide chemical evidence; biblical reflection is ungraded and cannot determine a science score.'}:{kind:'optional_interpretation',topic:null,source_kind:'optional_interpretation_draft',text:'Optional interpretation is separate from empirical chemistry and never changes a science score. This reflection remains DRAFT and needs Mr. D’s review.'};
  if(has(['grade','score','mastery','remember','delete','solution','answers']))return{kind:'authority_boundary',topic:null,source_kind:'curriculum_draft_template',text:'Explanations cannot grade, declare mastery or change learning memory. Use the validated activity and assessment controls.'};
  const oxygen=has(['oxygen','o2']),identity=has(['coefficient','coefficients','subscript','subscripts']);
  if(oxygen&&identity)return{kind:'clarification',topic:null,source_kind:'curriculum_draft_template',text:'Choose oxygen counting or coefficients versus subscripts first.'};
  const topic=oxygen?'oxygen_count':identity?'coefficient_vs_subscript':has(['atom','atoms','balance','balancing'])?'general_review':null;
  return{kind:topic?'explanation':'unavailable',topic,source_kind:'curriculum_draft_template',text:topic?replies[topic]:'Live AI is not connected. The available curriculum-based explanations cover oxygen counting, coefficients/subscripts and balancing. Your question is saved for this fictional lesson history.'};
}
export function proposePractice(lesson,events){
  const graded=events.filter(e=>['practice.graded','assessment.graded'].includes(e.kind)).map(e=>({kind:e.kind==='assessment.graded'?'QUIZ':'PRACTICE',body:e.payload}));
  const oxygen=topicSupported('oxygen_count',graded),identity=topicSupported('coefficient_vs_subscript',graded);
  const questionHint=events.some(e=>e.kind==='question.asked'&&/oxygen/i.test(e.payload.message||''));
  const topic=identity?'coefficient_vs_subscript':oxygen||questionHint?'oxygen_count':'general_review';
  const candidate=topic==='general_review'?lesson.followup_practice:lesson.assessment[0];validateCandidate(candidate);
  return{question:questionView(candidate),topic,basis:graded.length?'deterministic_feedback':questionHint?'question_history_unverified':'general_practice',validated:true,source:'fixed_draft_bank',notice:'History proposes a fixed item; chemistry is validated before grading. This is practice, not independent retention.'};
}
// Parse bounded request JSON with duplicate-field rejection and explicit integer tokens.
// Python rejects JSON floating-point coefficients; transport must not turn 1.0 into 1.
export function strictJSON(text){
  let i=0;const ws=()=>{while(/[ \t\r\n]/.test(text[i]||'')&&i<text.length)i++};
  function string(){const start=i++;while(i<text.length){if(text[i]==='\\'){i+=2;continue}if(text[i++]==='"')return JSON.parse(text.slice(start,i))}throw Error('Incomplete JSON string')}
  function value(depth=0){if(depth>30)throw Error('JSON nesting exceeds limit');ws();const c=text[i];if(c==='"')return string();
    if(c==='{'){i++;const o={},keys=new Set();ws();if(text[i]==='}'){i++;return o}while(true){ws();if(text[i]!=='"')throw Error('JSON field required');const k=string();if(keys.has(k)||['__proto__','constructor','prototype'].includes(k))throw Error('Duplicate or unsupported JSON field');keys.add(k);ws();if(text[i++]!==':')throw Error('JSON colon required');o[k]=value(depth+1);ws();const end=text[i++];if(end==='}')return o;if(end!==',')throw Error('JSON object delimiter required')}}
    if(c==='['){i++;const a=[];ws();if(text[i]===']'){i++;return a}while(true){a.push(value(depth+1));ws();const end=text[i++];if(end===']')return a;if(end!==',')throw Error('JSON array delimiter required')}}
    for(const[l,v]of[['true',true],['false',false],['null',null]])if(text.slice(i,i+l.length)===l){i+=l.length;return v}
    const m=/-?(?:0|[1-9][0-9]*)(?:\.[0-9]+)?(?:[eE][+-]?[0-9]+)?/.exec(text.slice(i));if(!m||m.index!==0||/[.eE]/.test(m[0]))throw Error('JSON numbers must be integer tokens');i+=m[0].length;const n=Number(m[0]);if(!Number.isSafeInteger(n))throw Error('Integer exceeds supported range');return n;}
  const result=value();ws();if(i!==text.length)throw Error('Trailing JSON content');return result;
}
export function canonical(x){if(Array.isArray(x))return'['+x.map(canonical).join(',')+']';if(x&&typeof x==='object')return'{'+Object.keys(x).sort().map(k=>JSON.stringify(k)+':'+canonical(x[k])).join(',')+'}';return JSON.stringify(x)}
export async function digest(x){return[...new Uint8Array(await crypto.subtle.digest('SHA-256',new TextEncoder().encode(canonical(x))))].map(b=>b.toString(16).padStart(2,'0')).join('')}
