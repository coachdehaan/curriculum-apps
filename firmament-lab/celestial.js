/* Astronomy Engine ephemerides + real star catalog --> explicit experimental shell mapping. */
(function(root,factory){const api=factory(typeof module==='object'&&module.exports?require('./astronomy.browser.min.js'):root.Astronomy);if(typeof module==='object'&&module.exports)module.exports=api;else root.FirmamentSky=api})(typeof globalThis!=='undefined'?globalThis:this,function(A){
 'use strict';const D=Math.PI/180,TAU=2*Math.PI,clamp=(x,a,b)=>Math.max(a,Math.min(b,x)),wrap=x=>((x+180)%360+360)%360-180;
 if(!A)throw Error('Astronomy Engine not loaded');
 const planets=['Mercury','Venus','Mars','Jupiter','Saturn'];
 function bodyEq(body,date,rot=A.Rotation_EQJ_EQD(date)){const e=A.EquatorFromVector(A.RotateVector(rot,A.GeoVector(A.Body[body],date,true)));return {ra:e.ra,dec:e.dec,distKm:e.dist*A.KM_PER_AU}}
 function subpoint(e,gast){return {lat:e.dec,lon:wrap(15*(e.ra-gast))}}
 function phaseName(angle){angle=(angle%360+360)%360;if(angle<3||angle>357)return 'New moon';if(Math.abs(angle-90)<3)return 'First quarter';if(Math.abs(angle-180)<3)return 'Full moon';if(Math.abs(angle-270)<3)return 'Last quarter';return angle<90?'Waxing crescent':angle<180?'Waxing gibbous':angle<270?'Waning gibbous':'Waning crescent'}
 function compute(ms,includePlanets=false){const date=new Date(ms),gast=A.SiderealTime(date),rot=A.Rotation_EQJ_EQD(date),bodies={};for(const body of ['Sun','Moon',...(includePlanets?planets:[])]){const e=bodyEq(body,date,rot);bodies[body]={...e,...subpoint(e,gast),name:body}}
  const phase=A.MoonPhase(date),ill=A.Illumination(A.Body.Moon,date);bodies.Moon.phase=phase;bodies.Moon.illumination=ill.phase_fraction;bodies.Moon.phaseName=phaseName(phase);return {date,gast,bodies};
 }
 function horizon(body,ms,lat,lon,heightM=0){const date=new Date(ms),observer=new A.Observer(lat,lon,heightM),e=A.Equator(A.Body[body],date,observer,true,true),h=A.Horizon(date,observer,e.ra,e.dec);return {alt:h.altitude,az:h.azimuth}}
 // Continuous polar radial mapping, retaining the original off-centre marked pole.
 // Longitude sets bearing; declination sets fractional pole-to-rim radius. Not an optical law.
 function shellPoint(lat,lon,P,R,H,rotationDeg=0){let a=(lon+rotationDeg)*D,ux=Math.sin(a),uy=Math.cos(a),b=P[0]*ux+P[1]*uy,L=-b+Math.sqrt(Math.max(0,b*b+R*R-P[0]*P[0]-P[1]*P[1])),r=L*clamp((90-lat)/180,0,1),x=P[0]+r*ux,y=P[1]+r*uy,z=H*Math.sqrt(Math.max(0,1-(x*x+y*y)/(R*R)));return [x,y,z]}
 function vector(raDeg,decDeg){let a=raDeg*D,p=decDeg*D;return [Math.cos(p)*Math.cos(a),Math.cos(p)*Math.sin(a),Math.sin(p)]}
 function eqOfDate(v,rot){const m=rot.rot,x=v[0]*m[0][0]+v[1]*m[1][0]+v[2]*m[2][0],y=v[0]*m[0][1]+v[1]*m[1][1]+v[2]*m[2][1],z=v[0]*m[0][2]+v[1]*m[1][2]+v[2]*m[2][2];return [(Math.atan2(y,x)/D+360)%360,Math.atan2(z,Math.hypot(x,y))/D]}
 function prepareCatalog(data){return {stars:data.stars.map(([ra,dec,mag,bv,name])=>({v:vector(ra,dec),mag,bv,name:name||''})),lines:(data.lines||[]).map(line=>line.map(([ra,dec])=>vector(ra,dec)))} }
 function catalogOfDate(cat,ms){let rot=A.Rotation_EQJ_EQD(new Date(ms));return {stars:cat.stars.map(s=>({...s,eq:eqOfDate(s.v,rot)})),lines:cat.lines.map(line=>line.map(v=>eqOfDate(v,rot)))} }
 function dailyTrack(body,ms,steps=48){const start=Math.floor(ms/86400000)*86400000;return Array.from({length:steps+1},(_,i)=>{const t=new Date(start+i*86400000/steps),g=A.SiderealTime(t),e=bodyEq(body,t);return subpoint(e,g)})}
 return {compute,bodyEq,subpoint,phaseName,horizon,shellPoint,prepareCatalog,catalogOfDate,dailyTrack,wrap,planets,eqOfDate,vector};
});

