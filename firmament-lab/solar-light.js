/* Reference astronomical daylight and independent projected-angle lunar hypothesis. */
(function(root,factory){const api=factory();if(typeof module==='object'&&module.exports)module.exports=api;else root.FirmamentLight=api})(typeof globalThis!=='undefined'?globalThis:this,function(){
'use strict';const D=Math.PI/180,clamp=(v,a,b)=>Math.max(a,Math.min(b,v)),HORIZON=-.833;
const levels=[[-90,.86],[-18,.86],[-12,.65],[-6,.35],[-3,.16],[HORIZON,0],[90,0]].map(([h,a])=>[Math.sin(h*D),a]);
function unit(lat,lon){let p=lat*D,l=lon*D,c=Math.cos(p);return [c*Math.cos(l),c*Math.sin(l),Math.sin(p)]}
function solarDot(lat,lon,sun){let a=unit(lat,lon),b=unit(sun.lat,sun.lon);return a[0]*b[0]+a[1]*b[1]+a[2]*b[2]}
function altitude(lat,lon,sun){return Math.asin(clamp(solarDot(lat,lon,sun),-1,1))/D}
function phase(h){if(!Number.isFinite(h))return 'Unavailable';return h>=HORIZON?'Daylight':h>=-6?'Civil twilight':h>=-12?'Nautical twilight':h>=-18?'Astronomical twilight':'Night'}
function opacityFromDot(d){if(d>=levels[5][0])return 0;if(d<=levels[1][0])return .86;for(let i=2;i<=5;i++)if(d<=levels[i][0]){let [x,a]=levels[i-1],[y,b]=levels[i];return a+(b-a)*(d-x)/(y-x)}return 0}
function opacity(h){return opacityFromDot(Math.sin(clamp(h,-90,90)*D))}
function sampler(map,radius,doc,n=900){
 const cn=doc.createElement('canvas');cn.width=cn.height=n;const ctx=cn.getContext('2d'),im=ctx.createImageData(n,n),vx=new Float32Array(n*n),vy=new Float32Array(n*n),vz=new Float32Array(n*n),valid=new Uint8Array(n*n),half=n/2;
 for(let j=0;j<n;j++)for(let i=0;i<n;i++){let x=(i+.5-half)/half*radius,y=(half-j-.5)/half*radius,k=j*n+i;if(Math.hypot(x,y)>radius)continue;let q=map.fromWorld(x,y,radius);if(!q)continue;let v=unit(q.lat,q.lon);vx[k]=v[0];vy[k]=v[1];vz[k]=v[2];valid[k]=1;im.data[k*4]=3;im.data[k*4+1]=9;im.data[k*4+2]=28}
 function paint(sun){const [x,y,z]=unit(sun.lat,sun.lon);for(let k=0;k<valid.length;k++)im.data[k*4+3]=valid[k]?Math.round(255*opacityFromDot(vx[k]*x+vy[k]*y+vz[k]*z)):0;ctx.putImageData(im,0,0);return cn}
 return {canvas:cn,paint,n};
}
function separation(o,s,m){const a=s.map((x,i)=>x-o[i]),b=m.map((x,i)=>x-o[i]),na=Math.hypot(...a),nb=Math.hypot(...b);if(!na||!nb)return {angle:null,fraction:null};let c=clamp(a.reduce((sum,x,i)=>sum+x*b[i],0)/(na*nb),-1,1);return {angle:Math.acos(c)/D,fraction:(1-c)/2}}
function horizonSeparation(a,b){if(!a||!b)return null;const aa=unit(a.alt,a.az),bb=unit(b.alt,b.az);return Math.acos(clamp(aa.reduce((s,x,i)=>s+x*bb[i],0),-1,1))/D}
function trendName(f,delta){if(f==null)return 'Unavailable';if(f<.025)return 'Near new';if(f>.975)return 'Near full';return (delta>=0?'Waxing':'Waning')+(f<.5?' crescent':' gibbous')}
function trackWindow(sky,start,days,coarseHours=days>30?6:3){
 const ms=3600000,end=start+days*24*ms,step=coarseHours*ms,tracks={Sun:[],Moon:[]};let prev=null;
 for(let t=start;t<=end;t+=step){let e=sky.compute(t,false);if(prev){const sub=Math.max(1,Math.round((t-prev.time)/ms));for(let j=1;j<sub;j++){const f=j/sub;for(let name of ['Sun','Moon']){let a=prev.bodies[name],b=e.bodies[name],dl=sky.wrap(b.lon-a.lon);tracks[name].push({lat:a.lat+(b.lat-a.lat)*f,lon:sky.wrap(a.lon+dl*f),time:prev.time+j*ms})}}}
 for(let name of ['Sun','Moon']){const b=e.bodies[name];tracks[name].push({lat:b.lat,lon:b.lon,time:t})}prev={time:t,bodies:e.bodies}}
 return tracks
}
return {HORIZON,unit,solarDot,altitude,phase,opacity,opacityFromDot,sampler,separation,horizonSeparation,trendName,trackWindow};
});
