import * as THREE from 'three';
import { RealisticCharacter } from '../characters/realistic';
import { DEFAULT_APPEARANCE } from '../characters/appearance';

// Accessories belong to the photo shoot only. Never change the shared GLB materials.
function cap(red:boolean) {
  const group=new THREE.Group();
  const velvet=new THREE.MeshStandardMaterial({color:red?0xd6152d:0x087655,roughness:.88});
  const wool=new THREE.MeshStandardMaterial({color:0xfff6df,roughness:1});
  const side=red?1:-1;
  const ring=new THREE.Mesh(new THREE.TorusGeometry(.108,.029,12,48),wool);
  ring.rotation.x=Math.PI/2;
  group.add(ring);
  // Rounded lining over the taller curls on Ilyes.
  if(red){
    const lining=new THREE.Mesh(new THREE.SphereGeometry(1,40,24,0,Math.PI*2,0,Math.PI/2),velvet);
    lining.scale.set(.133,.151,.148);
    lining.position.set(-.003,0,.012);
    group.add(lining);
    ring.scale.set(1.11,1.18,1);
    ring.position.z=.012;
  }
  const crown=new THREE.CylinderGeometry(.047,.112,.128,36,8);
  const pos=crown.getAttribute('position');
  for(let i=0;i<pos.count;i++){
    const t=pos.getY(i)/.128+.5;
    pos.setX(i,pos.getX(i)+side*.054*t*t);
  }
  crown.computeVertexNormals();
  const top=new THREE.Mesh(crown,velvet);
  top.position.y=.065;
  group.add(top);
  const fold=new THREE.Mesh(new THREE.SphereGeometry(.052,24,16),velvet);
  fold.scale.set(1.48,.84,1);
  fold.position.set(.079*side,.112,0);
  group.add(fold);
  const ball=new THREE.Mesh(new THREE.SphereGeometry(.037,24,16),wool);
  ball.position.set(.14*side,.08,.01);
  group.add(ball);
  group.scale.z=1.09;
  group.rotation.z=-side*.13;
  return group;
}

// A single transparent still, discarded with the intro. No second animation loop.
export async function shoot(image:HTMLImageElement){
  const cast=await Promise.allSettled(['m04','f01'].map(person=>
    RealisticCharacter.create({...DEFAULT_APPEARANCE,person},false)));
  const scene=new THREE.Scene();
  let renderer:THREE.WebGLRenderer|undefined;
  const hats:THREE.Group[]=[];
  try {
    if(!image.isConnected || cast.every(r=>r.status==='rejected'))return;
    cast.forEach((result,index)=>{
      if(result.status!=='fulfilled')return;
      const actor=result.value, front=index===0;
      const root=actor.object;
      root.rotation.y=front ? .23:-.38;
      for(let i=0;i<12;i++)actor.update(1/30,0);
      root.updateMatrixWorld(true);
      const left=root.getObjectByName('face_LEye'),right=root.getObjectByName('face_REye');
      const eyes=new THREE.Vector3(0,1.66,0);
      if(left && right){
        left.getWorldPosition(eyes).lerp(right.getWorldPosition(new THREE.Vector3()),.5);
        const hat=cap(front);
        hat.position.copy(eyes).add(new THREE.Vector3(0,front ? .076 : .064,front ? -.066 : -.078).applyQuaternion(root.quaternion));
        hat.rotation.y=root.rotation.y;
        if(front)hat.rotation.z=-.075;
        hats.push(hat);
      }
      const group=new THREE.Group();
      group.add(root);
      if(left && right) group.add(hats[hats.length-1]);
      group.scale.setScalar(front?1:.82);
      group.position.set(front ? .08:-.265,front ? .277:.135,front?0:-.47)
        .addScaledVector(eyes,-group.scale.x);
      scene.add(group);
    });
    const key=new THREE.DirectionalLight(0xffdfbb,2.7);
    key.position.set(-2,3,4);
    const rim=new THREE.DirectionalLight(0x9fe5ff,5.1);
    rim.position.set(2,2,-2);
    const kicker=new THREE.DirectionalLight(0xf06038,1.7);
    kicker.position.set(-3,.5,-2);
    scene.add(key,rim,kicker,new THREE.HemisphereLight(0xc4e4ff,0x696b90,1.35));
    const camera=new THREE.OrthographicCamera(-.56,.56,.63,-.63,.01,8);
    camera.position.z=3;
    renderer=new THREE.WebGLRenderer({alpha:true,antialias:true});
    renderer.setSize(832,936,false);
    renderer.render(scene,camera);
    image.src=renderer.domElement.toDataURL('image/png');
  } finally {
    for(const entry of cast) if(entry.status==='fulfilled')entry.value.dispose();
    for(const hat of hats)hat.traverse(m=>{
      if(m instanceof THREE.Mesh){m.geometry.dispose();m.material.dispose();}
    });
    renderer?.dispose();
    renderer?.forceContextLoss();
  }
}
