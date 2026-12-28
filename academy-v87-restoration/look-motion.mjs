// Coordinates point right and up as seen by a viewer facing the display.
const bound = value => Math.min(1, Math.max(-1, value));
const dead = v => Math.sign(v) * Math.max(0, Math.abs(v) - .038);
export const neutral = () => ({x:0, y:0, z:0});
export function facePoint(box, w, h) {
  if (!box || !(w > 0 && h > 0)) return null;
  const {originX, originY, width, height} = box;
  const x = 1 - (originX + width/2)/w;
  const y = .5 - (originY + height/2)/h;
  const size = width/w;
  if (![x,y,size,height].every(Number.isFinite) || x<0 || x>1 || Math.abs(y)>.5 ||
      size<.075 || size>.94 || height<=0) return null;
  return {x,y,size};
}
export class Tracker {
  constructor(){ this.reset() }
  reset(){ this.center=null; this.samples=[]; this.last=-Infinity; this.pose=neutral() }
  sample(p, now){
    if (!p) { this.samples=[]; return false }
    this.last=now;
    if (!this.center){
      this.samples.push(p);
      if (this.samples.length<8) return false;
      const median=k=>this.samples.map(q=>q[k]).sort((a,b)=>a-b)[4];
      this.center={x:median('x'), y:median('y'), size:median('size')};
      this.samples=[];
    }
    const c=this.center;
    this.pose={x:bound(dead((p.x-c.x)/(.78*c.size))),
      y:bound(dead((p.y-c.y)/(.59*c.size))),
      z:bound(dead(Math.log(p.size/c.size)*2.6))};
    return true;
  }
  target(now){return now-this.last<350 ? this.pose : neutral()}
}
export function smooth(state,target,dt,tau){
  const weight=1-Math.exp(-Math.min(.1, Math.max(0,dt))/tau);
  for(const k of ['x','y','z']){
    state[k]+=(target[k]-state[k])*weight;
    if(Math.abs(state[k])<.0001 && !target[k]) state[k]=0;
  }
  return state;
}
// Temporarily offset the bones in world coordinates. Never write tracking
// offsets into an animation clip, the microphone, or the persistent pose.
export function makeView(T){
  let sceneRef, head, eyes;
  const q=new T.Quaternion(), parent=new T.Quaternion(), e=new T.Euler();
  const position=new T.Vector3(), projection=new T.Matrix4(), inverse=new T.Matrix4();
  const saved=[new T.Quaternion(),new T.Quaternion(),new T.Quaternion()];
  function turn(bone,i,yaw,pitch){
    if(!bone) return;
    saved[i].copy(bone.quaternion);
    bone.parent.getWorldQuaternion(parent);
    q.setFromEuler(e.set(-pitch,yaw,0,'YXZ')).multiply(parent);
    q.premultiply(parent.invert());
    bone.quaternion.premultiply(q);
  }
  return function draw(scene,camera,pose,render){
    if(scene!==sceneRef || !head || !head.parent || !scene.getObjectById(head.id)){
      sceneRef=scene; head=null; eyes=[];
      scene.traverse(o=>{
        if(!o.isBone)return;
        const name=o.name.replace(/:/g,'');
        if(name==='mixamorigHead')head=o;
        if(/^mixamorig(Left|Right)Eye$/.test(name)&&eyes.length<2)eyes.push(o);
      });
    }
    const {view,neck,gaze}=pose;
    position.copy(camera.position);
    projection.copy(camera.projectionMatrix);
    inverse.copy(camera.projectionMatrixInverse);
    const dx=.071*view.x,dy=.044*view.y,dz=.061*view.z;
    try{
      // Asymmetric frustum keeps the virtual window fixed at face depth.
      camera.translateX(dx);camera.translateY(dy);camera.translateZ(dz);
      const m=camera.projectionMatrix.elements;
      m[8]-=m[0]*dx/(.77-dz);
      m[9]-=m[5]*dy/(.77-dz);
      camera.projectionMatrixInverse.copy(camera.projectionMatrix).invert();
      turn(head,0,.210*neck.x,.13*neck.y);
      // Eyes lead, then relax as the head catches up. Limit rapid reversals
      // to keep the irises in view even at maximum strength.
      const yaw=.28*bound((.245*gaze.x-.076*neck.x)/.28);
      const pitch=.175*bound((.155*gaze.y-.061*neck.y)/.175);
      eyes.forEach((eye,i)=>turn(eye,i+1,yaw,pitch));
      return render();
    }finally{
      if(head)head.quaternion.copy(saved[0]);
      eyes.forEach((eye,i)=>eye.quaternion.copy(saved[i+1]));
      camera.position.copy(position);
      camera.projectionMatrix.copy(projection);
      camera.projectionMatrixInverse.copy(inverse);
      camera.updateMatrixWorld();
    }
  };
}
