const API_ORIGIN='https://mr-vox-academy.candychina16.chatgpt.site';
const STORAGE='academy-owner-session-v1';
const development=new URLSearchParams(globalThis.location?.search||'').get('development')==='1';
const devHeaders=()=>development?{'X-Vox-Development':'1'}:{};
let token=null,expiresAt=0,pending=false,expiryTimer=null;
const channel=typeof BroadcastChannel==='function'?new BroadcastChannel('academy-owner-session'):null;
const form=()=>document.getElementById('owner-login-form');
const input=()=>document.getElementById('owner-pin');
const logoutButton=()=>document.getElementById('owner-logout');
const status=()=>document.getElementById('owner-session-status');
function stored(){try{return JSON.parse(sessionStorage.getItem(STORAGE)||'null')}catch{return null}}
function save(value){try{if(value)sessionStorage.setItem(STORAGE,JSON.stringify(value));else sessionStorage.removeItem(STORAGE)}catch{}}
function render(message){
  const connected=!!token&&Date.now()<expiresAt*1000;
  if(input())input().disabled=pending||connected;
  const submit=form()?.querySelector('[type="submit"]');if(submit){submit.hidden=connected;submit.disabled=pending}
  if(logoutButton()){logoutButton().hidden=!connected;logoutButton().disabled=pending}
  if(status())status().textContent=message||(connected?'Owner signed in; session expires in about '+Math.max(0,Math.ceil((expiresAt*1000-Date.now())/60000))+' minutes':'Enter the four-digit owner code to open the Academy.');
}
function clearSession(message,notify=true){
  token=null;expiresAt=0;clearTimeout(expiryTimer);save(null);
  document.body.dataset.authState='locked';render(message);
  if(notify)window.dispatchEvent(new Event('academy-owner-disconnected'));
}
function activate(value,expiry){
  token=value;expiresAt=expiry;save({token:value,expires_at:expiry});clearTimeout(expiryTimer);
  expiryTimer=setTimeout(()=>clearSession('Your owner session expired. Enter the code again.'),Math.min(2147483647,Math.max(0,expiry*1000-Date.now())));
}
async function verified(value){
  const response=await fetch(new URL('/api/auth/session',API_ORIGIN),{headers:{...devHeaders(),Authorization:'Bearer '+value},mode:'cors',credentials:'omit',cache:'no-store'});
  const result=await response.json();return{ok:response.ok&&result.authenticated===true&&result.role==='owner',status:response.status};
}
async function restore(){
  const prior=stored();if(!prior||typeof prior.token!=='string'||!Number.isSafeInteger(prior.expires_at)||Date.now()>=prior.expires_at*1000){save(null);render();return false}
  pending=true;render('Checking your saved owner session…');
  try{
    const check=await verified(prior.token);
    if(!check.ok){if(check.status===401||check.status===403||check.status===200)save(null);render('Your owner session could not be verified. Enter the code again.');return false}
    activate(prior.token,prior.expires_at);render('Owner signed in.');window.dispatchEvent(new Event('academy-owner-connected'));return true;
  }catch{render('Your saved session could not be checked. Retry when connected.');return false}
  finally{pending=false;render(status()?.textContent)}
}
async function request(path,init={}){
  if(!token||Date.now()>=expiresAt*1000){clearSession('Your owner session expired. Enter the code again.');throw Object.assign(Error('Owner session expired.'),{status:401})}
  const headers=new Headers(init.headers||{});if(development)headers.set('X-Vox-Development','1');headers.set('Authorization','Bearer '+token);
  const response=await fetch(new URL(path,API_ORIGIN),{...init,headers,mode:'cors',credentials:'omit',cache:'no-store'});
  if(response.status===401)clearSession('Your owner session expired. Enter the code again.');
  return response;
}
async function login(code){
  if(pending)return;pending=true;render('Checking owner code…');
  try{
    const response=await fetch(new URL('/api/auth/login',API_ORIGIN),{method:'POST',headers:{...devHeaders(),'Content-Type':'application/json'},body:JSON.stringify({code}),mode:'cors',credentials:'omit',cache:'no-store'});
    const data=await response.json();if(!response.ok)throw Error(data.error||'Owner sign-in failed.');
    if(typeof data.token!=='string'||!Number.isSafeInteger(data.expires_at)||data.role!=='owner')throw Error('The Academy did not return a valid owner session.');
    const check=await verified(data.token);if(!check.ok)throw Error('Owner session could not be verified.');
    activate(data.token,data.expires_at);render('Owner signed in.');window.dispatchEvent(new Event('academy-owner-connected'));
  }catch(error){clearSession(error.message||'Owner sign-in failed.',false);throw error}
  finally{pending=false;render(status()?.textContent)}
}
async function logout(){
  if(pending)return;pending=true;render('Signing out…');let confirmed=false;
  try{const response=await request('/api/auth/logout',{method:'POST'});confirmed=response.ok}catch{}
  pending=false;channel?.postMessage('signed-out');clearSession(confirmed?'Signed out.':'Signed out on this device; server revocation could not be confirmed.');
}
async function revalidate(){
  if(!token||pending)return;
  try{const check=await verified(token);if(!check.ok&&(check.status===401||check.status===403||check.status===200))clearSession('Your owner session is no longer valid.')}catch{}
}
if(channel)channel.onmessage=event=>{if(event.data==='signed-out'&&token)clearSession('Signed out in another tab.')};
window.addEventListener('pageshow',()=>void revalidate());
document.addEventListener('visibilitychange',()=>{if(!document.hidden)void revalidate()});
export const ownerSession={get connected(){return !!token&&Date.now()<expiresAt*1000},login,logout,request,restore};
window.academyOwnerSession=ownerSession;
form()?.addEventListener('submit',async event=>{event.preventDefault();const field=input(),code=field?.value||'';if(!/^\d{4}$/.test(code)){render('Enter all four digits.');field?.focus();return}field.value='';try{await login(code)}catch{}});
logoutButton()?.addEventListener('click',logout);
render();
