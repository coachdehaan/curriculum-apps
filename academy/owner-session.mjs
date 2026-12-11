const API_ORIGIN='https://mr-vox-academy.candychina16.chatgpt.site';
let token=null,expiresAt=0,pending=false;
const form=()=>document.getElementById('owner-login-form');
const input=()=>document.getElementById('owner-pin');
const logoutButton=()=>document.getElementById('owner-logout');
const status=()=>document.getElementById('owner-session-status');
function render(message){
  const connected=!!token&&Date.now()<expiresAt*1000;
  if(input())input().disabled=pending||connected;
  const submit=form()?.querySelector('[type="submit"]');if(submit){submit.hidden=connected;submit.disabled=pending}
  if(logoutButton()){logoutButton().hidden=!connected;logoutButton().disabled=pending}
  if(status())status().textContent=message||(connected?'Owner signed in; session expires in about '+Math.max(0,Math.ceil((expiresAt*1000-Date.now())/60000))+' minutes':'Enter the four-digit owner code to open the Academy.');
}
async function request(path,init={}){
  if(!token||Date.now()>=expiresAt*1000){token=null;expiresAt=0;render('Your owner session expired. Enter the code again.');throw Object.assign(Error('Owner session expired.'),{status:401})}
  const headers=new Headers(init.headers||{});headers.set('Authorization','Bearer '+token);
  return fetch(new URL(path,API_ORIGIN),{...init,headers,mode:'cors',credentials:'omit',cache:'no-store'});
}
async function login(code){
  if(pending)return;pending=true;render('Checking owner code…');
  try{
    const response=await fetch(new URL('/api/auth/login',API_ORIGIN),{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({code}),mode:'cors',credentials:'omit',cache:'no-store'});
    const data=await response.json();if(!response.ok)throw Error(data.error||'Owner sign-in failed.');
    if(typeof data.token!=='string'||!Number.isSafeInteger(data.expires_at)||data.role!=='owner')throw Error('The Academy did not return a valid owner session.');
    token=data.token;expiresAt=data.expires_at;
    const check=await request('/api/auth/session',{method:'GET'}),session=await check.json();
    if(!check.ok||session.authenticated!==true||session.role!=='owner')throw Error('Owner session could not be verified.');
    render('Owner signed in.');window.dispatchEvent(new Event('academy-owner-connected'));
  }catch(error){token=null;expiresAt=0;render(error.message||'Owner sign-in failed.');throw error}
  finally{pending=false;render(status()?.textContent)}
}
async function logout(){
  if(pending)return;pending=true;render('Signing out…');let confirmed=false;
  try{const response=await request('/api/auth/logout',{method:'POST'});confirmed=response.ok}
  catch{}
  token=null;expiresAt=0;pending=false;
  window.dispatchEvent(new Event('academy-owner-disconnected'));
  render(confirmed?'Signed out.':'Signed out on this device; server revocation could not be confirmed.');
}
export const ownerSession={get connected(){return !!token&&Date.now()<expiresAt*1000},login,logout,request};
window.academyOwnerSession=ownerSession;
document.getElementById('owner-login-form')?.addEventListener('submit',async event=>{event.preventDefault();const field=input(),code=field?.value||'';if(!/^\d{4}$/.test(code)){render('Enter all four digits.');field?.focus();return}field.value='';try{await login(code)}catch{}});
logoutButton()?.addEventListener('click',logout);
render();
