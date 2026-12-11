const API_ORIGIN='https://mr-vox-academy.candychina16.chatgpt.site';
let token=null,expiresAt=0,pending=false;
const button=()=>document.getElementById('owner-connect');
const status=()=>document.getElementById('owner-session-status');
function render(){
  const connected=!!token&&Date.now()<expiresAt*1000;
  if(button()){button().textContent=connected?'Refresh owner connection':'Connect owner account';button().disabled=pending}
  if(status())status().textContent=connected?'Owner connected; session expires in about '+Math.max(0,Math.ceil((expiresAt*1000-Date.now())/60000))+' min':'Owner sign-in required for private Academy data and live voice.';
}
async function connect(){
  if(pending)return;
  const state=crypto.randomUUID();
  const popup=window.open(API_ORIGIN+'/api/owner/session?state='+encodeURIComponent(state),'vox-academy-owner-'+state,'popup=yes,width=520,height=680');
  if(!popup){if(status())status().textContent='Allow pop-ups for this Academy page, then reconnect.';return}
  pending=true;render();
  try{
    await new Promise((resolve,reject)=>{
      const timer=setTimeout(()=>finish(Error('Owner sign-in timed out. Reconnect to try again.')),90000);
      function finish(error){clearTimeout(timer);window.removeEventListener('message',receive);try{popup.close()}catch{};error?reject(error):resolve()}
      function receive(event){
        const data=event.data;
        if(event.origin!==API_ORIGIN||event.source!==popup||data?.type!=='vox-owner-session'||data.state!==state)return;
        if(typeof data.token!=='string'||!Number.isFinite(data.expires_at)){finish(Error('Owner sign-in could not be verified.'));return}
        token=data.token;expiresAt=data.expires_at;finish();
      }
      window.addEventListener('message',receive);
    });
    render();window.dispatchEvent(new Event('academy-owner-connected'));
  }catch(error){if(status())status().textContent=error.message}
  finally{pending=false;render()}
}
async function request(path,init={}){
  if(!token||Date.now()>=expiresAt*1000){token=null;expiresAt=0;render();throw Object.assign(Error('Owner connection expired. Reconnect to continue.'),{status:401})}
  const headers=new Headers(init.headers||{});headers.set('Authorization','Bearer '+token);
  return fetch(new URL(path,API_ORIGIN),{...init,headers,mode:'cors',credentials:'omit',cache:'no-store'});
}
export const ownerSession={get connected(){return !!token&&Date.now()<expiresAt*1000},connect,request};
window.academyOwnerSession=ownerSession;
document.addEventListener('DOMContentLoaded',render,{once:true});
document.getElementById('owner-connect')?.addEventListener('click',connect);
render();

