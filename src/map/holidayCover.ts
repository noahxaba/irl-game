import * as THREE from 'three';
import { RealisticCharacter } from '../characters/realistic';
import { DEFAULT_APPEARANCE } from '../characters/appearance';

// A single transparent still, discarded with the intro. No second animation loop.
export async function shoot(image:HTMLImageElement){
  const cast=await Promise.allSettled(['m04','f01'].map(person=>
    RealisticCharacter.create({...DEFAULT_APPEARANCE,person},false)));
  const scene=new THREE.Scene();
  let renderer:THREE.WebGLRenderer|undefined;
  try {
    if(!image.isConnected || cast.every(r=>r.status==='rejected'))return;
    cast.forEach((result,index)=>{
      if(result.status!=='fulfilled')return;
      const actor=result.value, front=index===0;
      const root=actor.object;
      root.rotation.y=front ? .53 : -1.02;
      // Take two different frames from the game's motion capture clips.
      for(let i=0;i<(front?20:14);i++)actor.update(1/30,front?3.5:1.55);
      const head=root.getObjectByName('Head');
      if(head?.parent){
        const parent=head.parent.getWorldQuaternion(new THREE.Quaternion());
        const turn=new THREE.Quaternion().setFromEuler(new THREE.Euler(
          front ? -.07 : -.15, front ? -.32 : .61, front ? -.04 : .06,'YXZ'));
        head.quaternion.premultiply(parent.clone().invert().multiply(turn).multiply(parent));
      }
      root.updateMatrixWorld(true);
      const left=root.getObjectByName('face_LEye'),right=root.getObjectByName('face_REye');
      const eyes=new THREE.Vector3(0,1.66,0);
      if(left && right)left.getWorldPosition(eyes).lerp(right.getWorldPosition(new THREE.Vector3()),.5);
      const group=new THREE.Group();
      group.add(root);
      group.scale.setScalar(front?1:.82);
      group.position.set(front ? .058:-.242,front ? .293:.165,front?0:-.47)
        .addScaledVector(eyes,-group.scale.x);
      scene.add(group);
    });
    const key=new THREE.DirectionalLight(0xffebd8,1.9);
    key.position.set(3,2,4);
    const rim=new THREE.DirectionalLight(0x85cbff,8.2);
    rim.position.set(1.6,2,-1.7);
    const kicker=new THREE.DirectionalLight(0xffab68,2.5);
    kicker.position.set(-3,.5,-2);
    scene.add(key,rim,kicker,new THREE.HemisphereLight(0x92beff,0x375979,1.65));
    const camera=new THREE.OrthographicCamera(-.56,.56,.63,-.63,.01,8);
    camera.position.z=3;
    renderer=new THREE.WebGLRenderer({alpha:true,antialias:true});
    renderer.setSize(832,936,false);
    renderer.render(scene,camera);
    image.src=renderer.domElement.toDataURL('image/png');
  } finally {
    for(const entry of cast) if(entry.status==='fulfilled')entry.value.dispose();
    renderer?.dispose();
    renderer?.forceContextLoss();
  }
}
