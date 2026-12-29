/* Firmament Lab: north-polar azimuthal equidistant (AE) map tools.
   Geographic raster: NASA Blue Marble Next Generation, July 2004, shaded
   topography/bathymetry. ETOPO1 derived elevation sample: NOAA NCEI. */
(function(root,factory){
 const api=factory();if(typeof module==='object'&&module.exports)module.exports=api;else root.FirmamentGeo=api;
})(typeof globalThis!=='undefined'?globalThis:this,function(){
 "use strict";
 const D=Math.PI/180,TAU=2*Math.PI,EARTH_RADIUS_KM=6371.0088,MAP_RADIUS_KM=Math.PI*EARTH_RADIUS_KM,EQUATOR_RADIUS_KM=MAP_RADIUS_KM/2;
 const clamp=(v,a,b)=>Math.max(a,Math.min(b,v));
 const wrapLon=l=>((l+180)%360+360)%360-180;
 function toXY(lat,lon){
  let r=(90-clamp(lat,-90,90))*D*EARTH_RADIUS_KM, a=wrapLon(lon)*D;
  return [r*Math.sin(a),r*Math.cos(a)];
 }
 function fromXY(x,y){
  let r=Math.hypot(x,y),lat=90-r/(EARTH_RADIUS_KM*D);
  return {lat:clamp(lat,-90,90),lon:r<1e-8?0:wrapLon(Math.atan2(x,y)/D),radius:r};
 }
 function rawImage(img,doc){
  const c=doc.createElement('canvas');c.width=img.naturalWidth||img.width;c.height=img.naturalHeight||img.height;
  const ctx=c.getContext('2d',{willReadFrequently:true});
  ctx.drawImage(img,0,0,c.width,c.height);return {data:ctx.getImageData(0,0,c.width,c.height).data,w:c.width,h:c.height};
 }
 function reprojectRaster(src,n,doc){
  const c=doc.createElement('canvas');c.width=n;c.height=n;
  const ctx=c.getContext('2d'),out=ctx.createImageData(n,n),dst=out.data;
  const {data,w,h}=src,half=n*.5,cx=(n-1)*.5;
  for(let j=0;j<n;j++){
   let dy=(j-cx)/half;
   for(let i=0;i<n;i++){
    let dx=(i-cx)/half,q=Math.hypot(dx,dy);if(q>1)continue;
    // Inverse north polar AE mapping: 0 deg longitude at top; radial
    // distance is proportional to angular distance from geographic north.
    let lon=Math.atan2(dx,-dy),u=(lon+Math.PI)/TAU*w-.5,v=q*(h-1);
    let ux=Math.floor(u),x0=((ux%w)+w)%w,x1=(x0+1)%w,y0=Math.floor(v),y1=Math.min(h-1,y0+1),fx=u-ux,fy=v-y0;
    let a=(y0*w+x0)*4,b=(y0*w+x1)*4,d=(y1*w+x0)*4,e=(y1*w+x1)*4,k=(j*n+i)*4;
    for(let ch=0;ch<3;ch++)dst[k+ch]=(data[a+ch]*(1-fx)+data[b+ch]*fx)*(1-fy)+(data[d+ch]*(1-fx)+data[e+ch]*fx)*fy;
    dst[k+3]=255;
   }
  }
  ctx.putImageData(out,0,0);return c;
 }
 function sampleElevation(src,lat,lon){
  if(!src)return null;const {data,w,h}=src;
  // The vendored ETOPO1-derived PNG has its first row at 90� S (unlike Blue Marble).
  let x=(wrapLon(lon)+180)/360*w-.5,y=(90+clamp(lat,-90,90))/180*h-.5;
  let xi=((Math.round(x)%w)+w)%w,yi=clamp(Math.round(y),0,h-1);
  return Math.round(data[(yi*w+xi)*4]/255*6000);
 }
 return {EARTH_RADIUS_KM,MAP_RADIUS_KM,EQUATOR_RADIUS_KM,toXY,fromXY,rawImage,reprojectRaster,sampleElevation};
});

