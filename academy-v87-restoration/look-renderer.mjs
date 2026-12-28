// Imported only by the two experimental pages. The query avoids the lab's import-map alias.
import {mountAvatarRenderer as original} from './vox-avatar.mjs?look-base=v87';
import * as THREE from './vendor/three/three.module.js';
import {makeView} from './look-motion.mjs?v=2';
import {controls} from './look-controls.mjs?v=2';
export function mountAvatarRenderer(opts){
  const ctrl=controls(opts.canvas);
  const draw=makeView(THREE);
  let phase='idle';
  const base=original({...opts,createWebGLRenderer(canvas){
    const renderer=new THREE.WebGLRenderer({canvas,alpha:true,antialias:true,powerPreference:'high-performance'});
    const render=renderer.render.bind(renderer);
    renderer.render=(scene,camera)=>{
      const pose=ctrl.tick(phase);
      if(!pose)return render(scene,camera);
      return draw(scene,camera,pose,()=>render(scene,camera));
    };
    return renderer;
  }});
  const state=base.setVoiceState,show=base.setVisible,destroy=base.destroy;
  base.setVoiceState=v=>{phase=v;state(v)};
  base.setVisible=v=>{ctrl.visible(v);show(v)};
  base.destroy=()=>{ctrl.destroy();destroy()};
  return base;
}
