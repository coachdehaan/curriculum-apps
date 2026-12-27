let sdkPromise;

export function loadLiveKit({win=globalThis.window,doc=globalThis.document,scriptUrl=new URL('./vendor/livekit-client.umd.js',import.meta.url).href}={}){
  if(win?.LivekitClient?.Room)return Promise.resolve(win.LivekitClient);
  if(sdkPromise)return sdkPromise;
  if(!win||!doc)return Promise.reject(new Error('LiveKit is available only in a browser.'));
  sdkPromise=new Promise((resolve,reject)=>{
    const script=doc.createElement('script');script.src=scriptUrl;script.async=true;
    script.onload=()=>win.LivekitClient?.Room?resolve(win.LivekitClient):reject(new Error('LiveKit browser SDK did not initialize.'));
    script.onerror=()=>{sdkPromise=null;reject(new Error('LiveKit browser SDK could not be loaded.'))};
    (doc.head||doc.body).append(script);
  });
  return sdkPromise;
}
