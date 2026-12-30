/* Radial ring-distance cartography. Geographic land widths use WGS84 parallel arc lengths;
   extra circumference is allocated to ocean gaps. A hypothetical disc, not a global isometry. Positive longitude is counterclockwise viewed from +Z. */
(function(root,factory){const api=factory();if(typeof module==='object'&&module.exports)module.exports=api;else root.RadialEarth=api})(typeof globalThis!=='undefined'?globalThis:this,function(){
'use strict';
const D=Math.PI/180,TAU=2*Math.PI,A=6378.137,F=1/298.257223563,E2=F*(2-F),e4=E2*E2,e6=e4*E2;
const clamp=(v,a,b)=>Math.max(a,Math.min(b,v)),mod=(x,m)=>((x%m)+m)%m,wrap=x=>mod(x+180,360)-180;
const W=2160,H=1080,DL=180/H,DLO=360/W,ORIENTATION=90;
function meridianArc(lat){const p=clamp(lat,-90,90)*D;return A*((1-E2/4-3*e4/64-5*e6/256)*p-(3*E2/8+3*e4/32+45*e6/1024)*Math.sin(2*p)+(15*e4/256+45*e6/1024)*Math.sin(4*p)-35*e6/3072*Math.sin(6*p))}
const QUARTER=meridianArc(90),RADIUS=2*QUARTER;
function radial(lat){return QUARTER-meridianArc(lat)}
function meridianRadius(lat){const p=lat*D;return A*(1-E2)/Math.pow(1-E2*Math.sin(p)**2,1.5)}
function parallelRadius(lat){const p=lat*D;return A*Math.max(0,Math.cos(p))/Math.sqrt(1-E2*Math.sin(p)**2)}
function parallelArc(lat,deltaLon){return parallelRadius(lat)*Math.abs(deltaLon)*D}
function latitude(r){r=clamp(r,0,RADIUS);let p=90-180*r/RADIUS;for(let i=0;i<3;i++)p=clamp(p+(radial(p)-r)/(meridianRadius(p)*D),-90,90);return p}
function originInverse(u,v,center){const E=6371.0088,p0=center[0]*D,l0=center[1]*D,r=Math.hypot(u,v);if(r<1e-7)return [center[1],center[0]];const c=2*Math.asin(clamp(r/(2*E),0,1)),sc=Math.sin(c),cc=Math.cos(c);return [wrap((l0+Math.atan2(u*sc,r*Math.cos(p0)*cc-v*Math.sin(p0)*sc))/D),Math.asin(clamp(cc*Math.sin(p0)+v*sc*Math.cos(p0)/r,-1,1))/D]}
function landMask(data,w=W,h=H){
 const mask=new Uint8Array(w*h),dx=360/w,dy=180/h;
 let points=0,polygons=0;
 for(const g of data.groups){if(g.name==='Antarctica')continue;
  for(const poly of g.polys){polygons++;let rows=new Map(),ref=null;
   for(const ring of poly){const coords=[];let prev=null;
    for(const [u,v] of ring){let [lon,lat]=originInverse(u,v,g.center);if(prev!==null)lon=prev+wrap(lon-prev);else if(ref!==null)lon=ref+wrap(lon-ref);coords.push([lon,lat]);prev=lon;points++}
    if(coords.length<3)continue;if(ref===null)ref=coords.reduce((s,q)=>s+q[0],0)/coords.length;
    // Closed geographic polygon; unwrapped continuously across the antimeridian.
    for(let i=0;i<coords.length;i++){let [x0,y0]=coords[i],[x1,y1]=coords[(i+1)%coords.length];if(i===coords.length-1)x1=x0+wrap(x1-x0);if(Math.abs(y0-y1)<1e-10)continue;
     let first=clamp(Math.ceil((90-Math.max(y0,y1))/dy-.5),0,h-1),last=clamp(Math.ceil((90-Math.min(y0,y1))/dy-.5)-1,0,h-1);
     for(let j=first;j<=last;j++){let y=90-(j+.5)*dy;if((y0>y)===(y1>y))continue;let x=x0+(x1-x0)*(y-y0)/(y1-y0);if(!rows.has(j))rows.set(j,[]);rows.get(j).push(x)}
    }
   }
   for(const [j,xs] of rows){xs.sort((a,b)=>a-b);for(let k=0;k+1<xs.length;k+=2){let first=Math.ceil((xs[k]+180)/dx-.5),last=Math.floor((xs[k+1]+180)/dx-.5);if(last-first>=w)continue;for(let i=first;i<=last;i++)mask[j*w+mod(i,w)]=1}}
  }
 }
 return {mask,w,h,polygons,points};
}
function build(data,w=W,h=H){
 const land=landMask(data,w,h),mask=land.mask,dy=180/h,dx=360/w,table=new Float64Array(h*(w+1)),offset=new Float64Array(h),rows=[];
 let area=0;
 for(let j=0;j<h;j++){const lat=90-(j+.5)*dy,r=radial(lat),geo=TAU*parallelRadius(lat),plane=TAU*r,step=geo/w,base=j*(w+1);
  let count=0;for(let i=0;i<w;i++)count+=mask[j*w+i];
  // Full-ocean ring gets proportional longitude; land intervals retain their geographic parallel length.
  const landStep=count===w?plane/w:step,seaStep=count===w?0:(plane-count*landStep)/(w-count);
  if(seaStep<0)throw Error('Land intervals exceed ring circumference at '+lat);
  let sum=0,delta=0;
  for(let i=0;i<w;i++){table[base+i]=sum;delta+=TAU*i/w-sum;sum+=(mask[j*w+i]?landStep:seaStep)/r}
  table[base+w]=TAU;offset[j]=delta/w;
  rows.push({lat,r,geo,plane,landKm:count*step,landFraction:count/w,seaScale:count===w?null:seaStep/step});
  area+=count*step*(radial(90-(j+1)*dy)-radial(90-j*dy));
 }
 function rowAt(lat){const p=clamp((90-lat)/dy-.5,0,h-1),j=Math.min(h-1,Math.floor(p));return [j,Math.min(h-1,j+1),p-j]}
 function lerp(a,b,t){return a+(b-a)*t}
 function angleAt(lat,lon){const [j,k,t]=rowAt(lat),u=mod(lon+180,360)/dx,i=Math.min(w-1,Math.floor(u)),f=u-i,a=j*(w+1)+i,b=k*(w+1)+i;return -Math.PI+ORIENTATION*D+lerp(offset[j],offset[k],t)+lerp(lerp(table[a],table[a+1],f),lerp(table[b],table[b+1],f),t)}
 function lonAt(lat,angle){const [j,k,t]=rowAt(lat),a=j*(w+1),b=k*(w+1),target=mod(angle+Math.PI-ORIENTATION*D-lerp(offset[j],offset[k],t),TAU);let lo=0,hi=w;while(hi-lo>1){const m=(lo+hi)>>1;if(lerp(table[a+m],table[b+m],t)<=target)lo=m;else hi=m}const p=lerp(table[a+lo],table[b+lo],t),q=lerp(table[a+hi],table[b+hi],t),frac=(target-p)/Math.max(1e-12,q-p);return wrap(-180+(lo+clamp(frac,0,1))*dx)}
 function isLand(lat,lon){const j=clamp(Math.floor((90-lat)/dy),0,h-1),i=clamp(Math.floor(mod(lon+180,360)/dx),0,w-1);return !!mask[j*w+i]}
 function toWorld(lat,lon,modelR=RADIUS){let a=angleAt(lat,lon),r=radial(lat)*modelR/RADIUS;return [r*Math.sin(a),-r*Math.cos(a)]}
 function fromWorld(x,y,modelR=RADIUS){const rr=Math.hypot(x,y);if(rr>modelR+1e-6)return null;if(rr<1e-8)return {lat:90,lon:0,land:false};const lat=latitude(rr/modelR*RADIUS),lon=lonAt(lat,Math.atan2(x,-y));return {lat,lon,land:isLand(lat,lon)}}
 function ringInfo(lat,modelR=RADIUS){const r=radial(lat),geo=TAU*parallelRadius(lat),scale=modelR/RADIUS,rr=rows[clamp(Math.round((90-lat)/dy-.5),0,h-1)];return {lat,r,modelR:r*scale,geographicRing:geo,planarRing:TAU*r*scale,landKm:rr.landKm,landFraction:rr.landFraction,oceanStretch:rr.seaScale,scale}}
 return {table,offset,rows,mask,w,h,polygons:land.polygons,points:land.points,landAreaKm2:area,toWorld,fromWorld,angleAt,lonAt,isLand,ringInfo};
}
function make(data,src,n,doc){
 const map=build(data),cn=doc.createElement('canvas');cn.width=cn.height=n;const ctx=cn.getContext('2d'),img=ctx.createImageData(n,n),out=img.data,half=n/2,iceArea=data.iceRim?.areaKm2||12256391,inner=Math.sqrt(RADIUS**2-iceArea/Math.PI),sw=src.w,sh=src.h,sp=src.data;
 // Latitude (WGS84 inverse) is looked up on a fine radial table, not integrated at each image pixel.
 const res=16384,latTable=new Float64Array(res+1);for(let i=0;i<=res;i++)latTable[i]=latitude(i/res*RADIUS);
 for(let j=0;j<n;j++)for(let i=0;i<n;i++){const x=(i+.5-half)/half,y=(half-j-.5)/half,rr=Math.hypot(x,y);if(rr>1)continue;const pos=rr*res,idx=Math.min(res-1,Math.floor(pos)),lat=latTable[idx]+(latTable[idx+1]-latTable[idx])*(pos-idx),lon=map.lonAt(lat,Math.atan2(x,-y)),land=rr*RADIUS<inner&&map.isLand(lat,lon),k=(j*n+i)*4;
  const U=mod((lon+180)/360*sw-.5,sw),V=clamp((90-lat)/180*sh-.5,0,sh-1),u0=Math.floor(U),u1=(u0+1)%sw,v0=Math.floor(V),v1=Math.min(sh-1,v0+1),fx=U-u0,fy=V-v0;
  let a=(v0*sw+u0)*4,b=(v0*sw+u1)*4,c=(v1*sw+u0)*4,d=(v1*sw+u1)*4;
  const channel=q=>(sp[a+q]*(1-fx)+sp[b+q]*fx)*(1-fy)+(sp[c+q]*(1-fx)+sp[d+q]*fx)*fy;let red=channel(0),green=channel(1),blue=channel(2);
  if(land){out[k]=red;out[k+1]=green;out[k+2]=blue}
  else if(blue>red+7&&blue>=green){out[k]=13+red*.22;out[k+1]=42+green*.30;out[k+2]=63+blue*.37}
  else{out[k]=12;out[k+1]=43-12*rr;out[k+2]=71-15*rr}
  out[k+3]=255;
 }
 ctx.putImageData(img,0,0);
 return {...map,canvas:cn,data,point:(_region,lat,lon,modelR)=>map.toWorld(lat,lon,modelR),locate:map.fromWorld};
}
return {A,F,RADIUS,QUARTER,ORIENTATION,radial,latitude,parallelArc,parallelRadius,meridianRadius,originInverse,landMask,build,make};
});
