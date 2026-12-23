import * as THREE from 'three';
import {capacity,type Car} from './parking';

const paints=[0x243e55,0xc0c7ca,0x732f39,0xe9e5da,0x344946,0x333640,0x436d91,0xb47c46];
type Ring=[number,number,number,number]; // height, half-width, rear, front

// One indexed-by-instance body and trim batch per silhouette. All parts are
// constructed once in local metres. The nose points down local +Z.
export function model(kind:number){
  const high=kind===2, compact=kind===0;
  const length=compact?1.91:2.2, roof=high?1.7:compact?1.48:1.41;
  const rear=compact?-1.48:high?-1.76:-1.35;
  const body:number[]=[], trim:number[]=[], colours:number[]=[];
  function part(g:THREE.BufferGeometry,x:number,y:number,z:number,colour?:number,turn=0){
    if(turn)g.rotateZ(turn);
    g.translate(x,y,z);
    const geo=g.index?g.toNonIndexed():g;
    const points=geo.getAttribute('position'), c=new THREE.Color(colour??0xffffff);
    for(let i=0;i<points.count;i++){
      const target=colour===undefined?body:trim;
      target.push(points.getX(i),points.getY(i),points.getZ(i));
      if(colour!==undefined) colours.push(c.r,c.g,c.b);
    }
    if(geo!==g)geo.dispose();
    g.dispose();
  }
  function shell(rings:Ring[],colour?:number){
    const vertices:number[]=[];
    for(const [h,w,r,f] of rings){
      const k=.11;
      for(const [x,z] of [[-w+k,r],[w-k,r],[w,r+k],[w,f-k],[w-k,f],[-w+k,f],[-w,f-k],[-w,r+k]])
        vertices.push(x,h,z);
    }
    const indices:number[]=[];
    for(let s=0;s<rings.length-1;s++)for(let j=0;j<8;j++){
      const a=s*8+j,b=s*8+(j+1)%8;
      indices.push(a,a+8,b,b,a+8,b+8);
    }
    const cap=(rings.length-1)*8;
    for(let i=1;i<7;i++)indices.push(cap,cap+i+1,cap+i);
    const g=new THREE.BufferGeometry();
    g.setAttribute('position',new THREE.Float32BufferAttribute(vertices,3));
    g.setIndex(indices);part(g,0,0,0,colour);
  }
  const box=(x:number,y:number,z:number,w:number,h:number,l:number,c?:number)=>
    part(new THREE.BoxGeometry(w,h,l),x,y,z,c);
  const dark=0x1c222b,silver=0xb3bbc3;
  box(0,.27,0,1.66,.19,length*2-.18,dark);
  shell([[.29,.83,-length+.04,length-.04],[.52,.9,-length,length],[.8,.88,-length+.03,length-.12],[.92,.83,-length+.13,length-.63]]);
  shell([[.91,.824,rear-.16,1.12],[roof-.07,.693,rear+.19,.45]],0x304554);
  shell([[roof-.075,.704,rear+.17,.465],[roof,.635,rear+.27,.37]]);
  box(0,.52,length,.9,.18,.04,dark);
  box(0,.53,length+.025,.44,.105,.02,0xf2eee3);
  box(0,.6,-length-.006,.44,.11,.025,0xe6e4da);
  for(const side of [-1,1]){
    box(side*.615,.68,length-.034,.395,.115,.095,0xe5eff2);
    box(side*.61,.71,-length,.41,.13,.057,0xa81d25);
    box(side*.846,.90,-.3,.028,.034,2.52,silver);
    box(side*.925,1.01,.76,.22,.115,.18);
    box(side*.756,(roof+.84)/2,-.26,.174,roof-.97,.09,dark);
    for(const end of [-1,1]){
      const z=end*(length-.69);
      part(new THREE.CylinderGeometry(.325,.325,.21,16),side*.849,.33,z,0x181a20,Math.PI/2);
      part(new THREE.CylinderGeometry(.203,.203,.025,12),side*.956,.33,z,silver,Math.PI/2);
      part(new THREE.CylinderGeometry(.101,.101,.027,10),side*.964,.33,z,dark,Math.PI/2);
      box(side*.881,.79,end*.64,.025,.036,.19,silver);
    }
  }
  return [body,trim].map((points,i)=>{
    const g=new THREE.BufferGeometry();
    g.setAttribute('position',new THREE.Float32BufferAttribute(points,3));
    if(i)g.setAttribute('color',new THREE.Float32BufferAttribute(colours,3));
    g.computeVertexNormals();
    const mesh=new THREE.InstancedMesh(g,new THREE.MeshLambertMaterial({vertexColors:i===1}),capacity);
    mesh.count=0;
    return mesh;
  });
}

export class ParkedCars {
  readonly group=new THREE.Group();
  private batches=[model(0),model(1),model(2)];
  constructor(){
    for(const batch of this.batches)this.group.add(...batch);
  }
  set(cars:Car[]){
    const matrix=new THREE.Matrix4(), colour=new THREE.Color();
    for(const batch of this.batches)for(const m of batch)m.count=0;
    for(const car of cars){
      matrix.makeRotationY(Math.atan2(car.dx,car.dz)).setPosition(car.x,.025,car.z);
      const batch=this.batches[car.shape];
      batch[0].setColorAt(batch[0].count,colour.setHex(paints[Math.floor(car.paint*paints.length)]));
      for(const m of batch)m.setMatrixAt(m.count++,matrix);
    }
    for(const batch of this.batches)for(const m of batch){
      m.visible=m.count>0;
      if(!m.visible)continue;
      m.instanceMatrix.needsUpdate=true;
      if(m.instanceColor)m.instanceColor.needsUpdate=true;
      m.computeBoundingSphere();
    }
  }
}
