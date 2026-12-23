import * as T from 'three';
import {model as car} from './parkedCars';
import type {catalog} from './economy';

type Product=typeof catalog[number];

function weapon({shape,paint}:Product){
  const g=new T.Group();
  const ink=0x202732,metal=0x596575;
  function block(x:number,y:number,w:number,h:number,d:number,color:number,angle=0){
    const m=new T.Mesh(new T.BoxGeometry(w,h,d),new T.MeshStandardMaterial({color,roughness:.52,metalness:.28}));
    m.position.set(x,y,0);m.rotation.z=angle;g.add(m);
  }
  block(-.62,-.57,.44,1.08,.38,ink,-.22);
  block(-.62,-.6,.29,.68,.39,metal,-.22);
  block(-.74,-1.09,.49,.11,.41,paint,-.12);
  block(-.15,-.48,.61,.09,.16,ink);
  block(.14,-.3,.09,.39,.16,ink);
  block(-.2,-.25,.09,.25,.13,metal,-.25);
  block(0,0,1.96,.36,.4,ink);
  block(0,.27,2.1,.35,.46,shape?metal:paint);
  block(-.84,.5,.18,.12,.17,ink);
  block(.9,.5,.11,.12,.14,paint);
  for(let i=0;i<4;i++)block(-.88+.12*i,.27,.055,.23,.47,ink,-.18);
  if(shape){
    block(.49,-.58,.4,1,.34,metal,.14);
    block(.56,-1,.44,.17,.36,paint,.14);
    block(1.25,.15,.78,.42,.34,paint);
    for(let i=0;i<4;i++)block(1.09+i*.13,.18,.06,.22,.35,ink);
    block(1.7,.16,shape===2?1.95:.53,.19,.19,ink);
    block(-1.5,.1,1,.19,.22,metal);
    block(-2,-.06,.21,.65,.36,ink);
  }
  if(shape===2){
    block(-1.55,-.11,.94,.33,.32,paint,.14);
    block(-.17,.54,.56,.27,.25,ink);
    block(-.17,.76,1.18,.27,.31,metal);
    for(const x of [-.72,.38])block(x,.76,.19,.41,.42,ink);
    block(2.57,.16,.36,.31,.32,metal);
  }
  return g;
}

function vehicle(item:Product){
  const parts=car(item.shape);
  for(const part of parts){
    part.count=1;part.setMatrixAt(0,new T.Matrix4());
  }
  parts[0].setColorAt(0,new T.Color(item.paint));
  return new T.Group().add(...parts);
}

// Un contexte partagé, sans boucle de rendu. Redessiner seulement au glissement.
let renderer:T.WebGLRenderer|undefined;
export function preview(host:HTMLElement,item:Product){
  const product=item.shop===4?weapon(item):vehicle(item);
  const scene=new T.Scene(),pivot=new T.Group();
  const bounds=new T.Box3().setFromObject(product);
  product.position.copy(bounds.getCenter(new T.Vector3())).negate();
  pivot.add(product);scene.add(pivot);
  pivot.rotation.y=item.shop===4?-.24:.98;
  const half=bounds.getSize(new T.Vector3()).length()*.31;
  const camera=new T.OrthographicCamera(-half*2,half*2,half,-half,.1,40);
  camera.position.set(0,3,10);camera.lookAt(0,0,0);
  const key=new T.DirectionalLight(0xfff1de,2.2);
  key.position.set(4,6,3);
  const rim=new T.DirectionalLight(0xa6e6ff,3);
  rim.position.set(-4,3,-4);
  scene.add(key,rim,new T.HemisphereLight(0xe4f6ff,0xa89589,1.7));
  const dispose=()=>{
    product.traverse(m=>{
      if(m instanceof T.InstancedMesh)m.dispose();
      if(m instanceof T.Mesh){m.geometry.dispose();m.material.dispose();}
    });
  };
  try{
    const gl=renderer??=new T.WebGLRenderer({alpha:true,antialias:true,preserveDrawingBuffer:true});
    gl.setSize(768,384,false);
    const canvas=gl.domElement;
    const draw=()=>gl.render(scene,camera);
    let x=0;
    canvas.onpointerdown=e=>{canvas.setPointerCapture(e.pointerId);x=e.clientX;};
    canvas.onpointermove=e=>{
      if(!canvas.hasPointerCapture(e.pointerId))return;
      pivot.rotation.y+=(e.clientX-x)*.022;x=e.clientX;draw();
    };
    canvas.setAttribute('aria-label',item.name+' · Glisser pour tourner');
    host.replaceChildren(canvas);draw();
    return ()=>{canvas.onpointerdown=canvas.onpointermove=null;dispose();gl.renderLists.dispose();};
  }catch{
    dispose();host.textContent='Aperçu 3D indisponible';return ()=>{};
  }
}
