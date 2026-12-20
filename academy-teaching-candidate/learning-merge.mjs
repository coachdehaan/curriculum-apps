// Three-way block merge. Conflicting edits to the same block require review.
const equal=(a,b)=>JSON.stringify(a)===JSON.stringify(b);
export function mergeLearningBlocks(base,local,next){
  const old=new Map(base.map(b=>[b.id,b])),mine=new Map(local.map(b=>[b.id,b])),fresh=new Map(next.map(b=>[b.id,b]));
  const result=next.map(b=>structuredClone(b));
  for(const b of base){
    const l=mine.get(b.id),n=fresh.get(b.id);
    if(equal(l,b))continue;
    if(!equal(n,b)&&!equal(l,n))return null;
    const i=result.findIndex(x=>x.id===b.id);
    if(!l){if(i>=0)result.splice(i,1)}
    else if(i>=0)result[i]=structuredClone(l);
    else return null;
  }
  for(let i=0;i<local.length;i++){
    const b=local[i];if(old.has(b.id))continue;
    if(fresh.has(b.id)){if(!equal(b,fresh.get(b.id)))return null;continue}
    const prior=local.slice(0,i).reverse().find(x=>result.some(y=>y.id===x.id));
    result.splice(prior?result.findIndex(y=>y.id===prior.id)+1:0,0,structuredClone(b));
  }
  return result;
}
export function mergeLearningDraft(base,local,remote){
  const blocks=mergeLearningBlocks(base.blocks,local.blocks,remote.blocks);
  const ink=equal(local.ink,base.ink)?remote.ink:equal(remote.ink,base.ink)||equal(local.ink,remote.ink)?local.ink:null;
  return blocks&&ink?{blocks,ink}:null;
}
