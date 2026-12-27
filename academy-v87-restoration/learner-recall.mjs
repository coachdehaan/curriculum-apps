// Retry only a read of the same learner/session. A changed scope cancels the wait.
export async function readLearnerRecall({read,isCurrent,wait=ms=>new Promise(resolve=>setTimeout(resolve,ms)),delays=[1500,3000,6000]}){
  for(let attempt=0;;attempt++){
    if(!isCurrent())return null;
    const result=await read();
    if(!isCurrent())return null;
    if(!['pending','claimed'].includes(result?.status)||attempt>=delays.length)return result;
    await wait(delays[attempt]);
  }
}
