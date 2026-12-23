import * as THREE from 'three';
import { RealisticCharacter } from '../characters/realistic';
import { DEFAULT_APPEARANCE } from '../characters/appearance';

// Ink the transparent portrait only. Shared materials and gameplay stay untouched.
function cartoon(source:HTMLCanvasElement){
  const w=source.width,h=source.height;
  const canvas=document.createElement('canvas');
  canvas.width=w;canvas.height=h;
  const ctx=canvas.getContext('2d');
  if(!ctx)return source;
  ctx.drawImage(source,0,0);
  const frame=ctx.getImageData(0,0,w,h), pixels=frame.data;
  const light=new Uint8Array(w*h);
  for(let i=0;i<light.length;i++){
    const j=i*4;
    light[i]=(pixels[j]*3+pixels[j+1]*6+pixels[j+2])/10;
  }
  // Soften photographic grain before extracting the internal pen lines.
  const blur=new Uint8Array(light.length);
  for(let i=w+1;i<light.length-w-1;i++){
    blur[i]=(4*light[i]+light[i-1]+light[i+1]+light[i-w]+light[i+w])/8;
  }
  const offsets=[-4,4,-4*w,4*w,-3*w-3,-3*w+3,3*w-3,3*w+3];
  for(let y=4;y<h-4;y++)for(let x=4;x<w-4;x++){
    const i=y*w+x,j=i*4;
    if(pixels[j+3]<100)continue;
    let border=false;
    for(const delta of offsets){
      if(pixels[j+4*delta+3]<95){border=true;break;}
    }
    const l=blur[i];
    const edge=Math.max(Math.abs(blur[i-2]-blur[i+2]),Math.abs(blur[i-w*2]-blur[i+w*2]));
    if(border || (edge>44 && l<117)){
      pixels[j]=9;pixels[j+1]=16;pixels[j+2]=35;
      continue;
    }
    const tone=l<30?23:l<54?47:l<85?79:l<119?119:l<155?161:l<197?198:237;
    const value=tone*.82+l*.18;
    const chroma=Math.min(1.55,1.17*value/Math.max(28,l));
    pixels[j]=value+(pixels[j]-light[i])*chroma+(l>90?8:-4);
    pixels[j+1]=value+(pixels[j+1]-light[i])*chroma;
    pixels[j+2]=value+(pixels[j+2]-light[i])*chroma+(l<85?15:-4);
  }
  ctx.putImageData(frame,0,0);
  return canvas;
}

export async function shoot(image:HTMLImageElement){
  const actor=await RealisticCharacter.create({...DEFAULT_APPEARANCE,person:'m04'},false);
  let renderer:THREE.WebGLRenderer|undefined;
  try {
    if(!image.isConnected)return;
    const scene=new THREE.Scene();
    const root=actor.object;
    root.rotation.y=.45;
    for(let i=0;i<20;i++)actor.update(1/30,3.5);
    const head=root.getObjectByName('Head');
    if(head?.parent){
      const parent=head.parent.getWorldQuaternion(new THREE.Quaternion());
      const turn=new THREE.Quaternion().setFromEuler(new THREE.Euler(
        -.07,-.32,-.04,'YXZ'));
      head.quaternion.premultiply(parent.clone().invert().multiply(turn).multiply(parent));
    }
    root.updateMatrixWorld(true);
    const left=root.getObjectByName('face_LEye'),right=root.getObjectByName('face_REye');
    const eyes=new THREE.Vector3(0,1.66,0);
    if(left && right)left.getWorldPosition(eyes).lerp(right.getWorldPosition(new THREE.Vector3()),.5);
    const group=new THREE.Group();
    group.add(root);
    group.scale.setScalar(1.14);
    group.position.set(0,.302,0)
      .addScaledVector(eyes,-group.scale.x);
    scene.add(group);
    const key=new THREE.DirectionalLight(0xffebd8,2.65);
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
    image.src=cartoon(renderer.domElement).toDataURL('image/png');
  } finally {
    actor.dispose();
    renderer?.dispose();
    renderer?.forceContextLoss();
  }
}
