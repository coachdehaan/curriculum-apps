/* Custom Earth V8: measurement-scaled regional GIS pieces fitted to the supplied diagram.
   This is a synthetic arrangement, not a geographically consistent map. */
(function(root,factory){const api=factory();if(typeof module==='object'&&module.exports)module.exports=api;else root.CustomEarth=api})(typeof globalThis!=='undefined'?globalThis:this,function(){
 'use strict';const D=Math.PI/180,ER=6371.0088,TAU=Math.PI*2,clamp=(v,a,b)=>Math.max(a,Math.min(b,v));
 function forward(lat,lon,center){let p=lat*D,p0=center[0]*D,l=(lon-center[1])*D,k=Math.sqrt(2/(1+Math.sin(p0)*Math.sin(p)+Math.cos(p0)*Math.cos(p)*Math.cos(l)));return [ER*k*Math.cos(p)*Math.sin(l),ER*k*(Math.cos(p0)*Math.sin(p)-Math.sin(p0)*Math.cos(p)*Math.cos(l))]}
 function inverse(x,y,center){let p0=center[0]*D,l0=center[1]*D,r=Math.hypot(x,y);if(r<1e-8)return {lat:center[0],lon:center[1]};let c=2*Math.asin(clamp(r/(2*ER),0,1)),sc=Math.sin(c),cc=Math.cos(c),lat=Math.asin(clamp(cc*Math.sin(p0)+y*sc*Math.cos(p0)/r,-1,1)),lon=l0+Math.atan2(x*sc,r*Math.cos(p0)*cc-y*Math.sin(p0)*sc);return {lat:lat/D,lon:((lon/D+180)%360+360)%360-180}}
 function toWorld(g,lat,lon){let [u,v]=forward(lat,lon,g.center),[x,y,a]=g.transform,c=Math.cos(a),s=Math.sin(a);return [x+c*u-s*v,y+s*u+c*v]}
 function fromWorld(g,x,y){let [tx,ty,a]=g.transform,c=Math.cos(a),s=Math.sin(a),dx=x-tx,dy=y-ty;return inverse(c*dx+s*dy,-s*dx+c*dy,g.center)}
 function rgb(src,lat,lon,dst,k){let {data,w,h}=src,u=(lon+180)/360*w-.5,v=clamp((90-lat)/180*h-.5,0,h-1),ux=Math.floor(u),x0=((ux%w)+w)%w,x1=(x0+1)%w,y0=Math.floor(v),y1=Math.min(h-1,y0+1),fx=u-ux,fy=v-y0,a=(y0*w+x0)*4,b=(y0*w+x1)*4,c=(y1*w+x0)*4,d=(y1*w+x1)*4;for(let ch=0;ch<3;ch++)dst[k+ch]=(data[a+ch]*(1-fx)+data[b+ch]*fx)*(1-fy)+(data[c+ch]*(1-fx)+data[d+ch]*fx)*fy;dst[k+3]=255}
 function make(data,src,n,doc){
  const R=data.radiusKm,scale=n/(2*R),center=n/2,cn=doc.createElement('canvas');cn.width=cn.height=n;const ctx=cn.getContext('2d'),out=ctx.createImageData(n,n),dst=out.data,ids=new Uint16Array(n*n),mask=doc.createElement('canvas');mask.width=mask.height=n;const m=mask.getContext('2d',{willReadFrequently:true});
  // Ocean is a neutral synthetic background: unlike land, it has no source coordinates.
  for(let y=0;y<n;y++)for(let x=0;x<n;x++){let r=Math.hypot((x+.5-center)/center,(y+.5-center)/center);if(r>1)continue;let k=(y*n+x)*4;dst[k]=13;dst[k+1]=55-17*r;dst[k+2]=83-22*r;dst[k+3]=255}
  data.groups.forEach((g,gi)=>{if(g.name==='Antarctica')return;let [tx,ty,a]=g.transform,c=Math.cos(a),s=Math.sin(a),minX=n,minY=n,maxX=0,maxY=0;m.clearRect(0,0,n,n);m.fillStyle='#fff';
   // Rasterize only each fitted piece's bounding box, including small independent offshore groups.
   for(let poly of g.polys){m.beginPath();for(let ring of poly){for(let i=0;i<ring.length;i++){let [u,v]=ring[i],x=center+(tx+c*u-s*v)*scale,y=center-(ty+s*u+c*v)*scale;minX=Math.min(minX,x);minY=Math.min(minY,y);maxX=Math.max(maxX,x);maxY=Math.max(maxY,y);if(i===0)m.moveTo(x,y);else m.lineTo(x,y)}m.closePath()}m.fill('evenodd')}
   let x0=clamp(Math.floor(minX)-1,0,n),x1=clamp(Math.ceil(maxX)+1,0,n),y0=clamp(Math.floor(minY)-1,0,n),y1=clamp(Math.ceil(maxY)+1,0,n),w=x1-x0,h=y1-y0;if(w<=0||h<=0)return;
   const md=m.getImageData(x0,y0,w,h).data;
   for(let j=y0;j<y1;j++)for(let i=x0;i<x1;i++){let ix=j*n+i,k=ix*4;if(md[((j-y0)*w+i-x0)*4+3]<96||!dst[k+3])continue;let x=(i+.5-center)/scale,y=(center-j-.5)/scale;if(data.iceRim&&Math.hypot(x,y)>=data.iceRim.innerRadiusKm)continue;let {lat,lon}=fromWorld(g,x,y);rgb(src,lat,lon,dst,k);ids[ix]=gi+1}
  });
  // Subtle coastline water accent (synthetic), without shifting measured land edges.
  for(let y=1;y<n-1;y++)for(let x=1;x<n-1;x++){let i=y*n+x,k=i*4;if(!ids[i]&&dst[k+3]&&(ids[i-1]||ids[i+1]||ids[i-n]||ids[i+n])){dst[k]=30;dst[k+1]=103;dst[k+2]=127}}
  ctx.putImageData(out,0,0);
  function locate(x,y){let i=Math.floor(center+x*scale),j=Math.floor(center-y*scale);if(i<0||j<0||i>=n||j>=n)return null;let id=ids[j*n+i];if(!id)return null;let g=data.groups[id-1];return {...fromWorld(g,x,y),region:g.name}}
  function point(region,lat,lon){const g=data.groups.find(x=>x.name===region&&x.name!=='Antarctica');return g?toWorld(g,lat,lon):null}
  return {canvas:cn,locate,point,data};
 }
 // Assumed downward cone from the solar shell image: radius at plane = altitude * tan(half-angle).
 // This is deliberately independent of standard globe illumination.
 function footprint(sun,halfAngle){return {x:sun[0],y:sun[1],radius:Math.max(1,sun[2]*Math.tan(halfAngle))}}
 function lightAt(x,y,f){let q=Math.hypot(x-f.x,y-f.y)/f.radius;let v=clamp((1.15-q)/.30,0,1);return v*v*(3-2*v)}
 // The annular geometry is a hypothesis, not an observed Antarctic topography.
 function iceGeometry(R,area){if(!(R>0&&area>0&&area<Math.PI*R*R))return null;const innerRadiusKm=Math.sqrt(R*R-area/Math.PI);return {outerRadiusKm:R,innerRadiusKm,areaKm2:area,widthKm:R-innerRadiusKm}}
 function iceHeight(a){return .31+.10*Math.sin(13*a)+.07*Math.sin(37*a+1)+.04*Math.cos(79*a)}
 return {forward,inverse,toWorld,fromWorld,make,footprint,lightAt,iceGeometry,iceHeight};
});
