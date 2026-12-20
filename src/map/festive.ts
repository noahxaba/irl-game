import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';

type Part = {geo:THREE.BufferGeometry;mat:THREE.Material};
type Batch = THREE.BufferGeometry[];

// Merge once per material. Every tree shares the same meshes and light strands.
function tint(batch:Batch,g:THREE.BufferGeometry,hex:number){
  const c=new THREE.Color(hex), n=g.getAttribute('position').count;
  const colors=new Float32Array(3*n);
  for(let i=0;i<n;i++)c.toArray(colors,3*i);
  g.setAttribute('color',new THREE.BufferAttribute(colors,3));
  batch.push(g.index?g.toNonIndexed():g);
}

function lightBatch(parts:Batch):Part{
  return {geo:mergeGeometries(parts)!,mat:new THREE.MeshBasicMaterial({
    vertexColors:true,side:THREE.DoubleSide,toneMapped:false
  })};
}

function star(batch:Batch,x:number,y:number,z:number,r:number){
  const shape=new THREE.Shape();
  for(let i=0;i<10;i++){
    const a=i*Math.PI/5, radius=i%2?r*.46:r;
    const u=Math.sin(a)*radius,v=Math.cos(a)*radius;
    if(i===0)shape.moveTo(u,v);else shape.lineTo(u,v);
  }
  shape.closePath();
  const g=new THREE.ExtrudeGeometry(shape,{depth:.085,bevelEnabled:false}).translate(0,0,-.0425);
  for(const a of [0,Math.PI/2])tint(batch,g.clone().rotateY(a).translate(x,y,z),0xffdd66);
}

export function celebrationTree(pool:THREE.ShaderMaterial):Part[]{
  const body:Batch=[],lights:Batch=[];
  tint(body,new THREE.CylinderGeometry(.18,.28,1.8,8).translate(0,.9,0),0x6e4226);
  // Overlapping skirts with scalloped, snow-covered edges.
  for(let tier=0;tier<5;tier++){
    const r=1.98-tier*.305,y=1.03+tier*1.08,h=2.56-tier*.128;
    const skirt=(rad:number,height:number,base:number,color:number)=>{
      const g=new THREE.ConeGeometry(rad,height,16,1,true);
      const p=g.getAttribute('position');
      for(let j=0;j<p.count;j++){
        if(p.getY(j)>0)continue;
        const a=Math.round(8*Math.atan2(p.getX(j),p.getZ(j))/Math.PI);
        if(a%2===0)p.setXYZ(j,p.getX(j)*.91,p.getY(j)+.17,p.getZ(j)*.91);
      }
      g.computeVertexNormals();
      tint(body,g.rotateY(.37*tier).translate(0,base+height*.5,0),color);
    };
    skirt(r,h,y,tier%2?0x12604c:0x104b40);
    skirt(r*.86,h*.86+.035,y+h*.16,0xd4eafa);
    const count=32-4*tier;
    for(let i=0;i<count;i++){
      const a=i*2*Math.PI/count+.37*tier;
      const drop=.085*Math.cos(a*4);
      const radius=r*(1-(.24+drop)/h)+.045;
      const bulb=new THREE.OctahedronGeometry(i%4===0?.139:.091)
        .translate(radius*Math.cos(a),y+.24+drop,radius*Math.sin(a));
      tint(lights,bulb,[0xf3313d,0xffd972,0xfff6cf,0xffb52c][i%4]);
    }
  }
  star(lights,0,7.77,0,.59);
  for(let i=0;i<7;i++){
    const angle=i*2*Math.PI/7, x=1.01*Math.cos(angle),z=1.01*Math.sin(angle);
    const w=i%2?.54:.68,h=.43+.14*(i%3);
    const box=(width:number,height:number,depth:number,y:number,color:number)=>
      tint(body,new THREE.BoxGeometry(width,height,depth).rotateY(-angle).translate(x,y,z),color);
    const paper=[0xd92939,0x148976,0xde9938,0x2d679a][i%4];
    box(w,h,w,h/2,paper);
    box(w+.05,.10,w+.05,h,paper);
    box(.11,h+.075,w+.06,(h+.075)/2,0xffdd87);
    box(w+.06,h+.08,.11,(h+.08)/2,0xffdd87);
    for(const side of [-1,1]){
      const bow=new THREE.TorusGeometry(.095,.029,4,8).scale(1,.65,1)
        .translate(side*.091,0,0).rotateY(-angle).translate(x,h+.14,z);
      tint(lights,bow,0xffce59);
    }
  }
  return [
    {geo:mergeGeometries(body)!,mat:new THREE.MeshLambertMaterial({
      vertexColors:true,side:THREE.DoubleSide,emissive:0x211810
    })},
    lightBatch(lights),
    {geo:new THREE.PlaneGeometry(7,7).rotateX(-Math.PI/2).translate(0,.05,0),mat:pool}
  ];
}

// Local X spans one unit, stretched between lamp posts. The cable stays above 4.65 m.
export function streetLights():Part[]{
  const wire:Batch=[],lights:Batch=[];
  const point=(t:number)=>new THREE.Vector3(18*(t-.5),5.63-3.8*t*(1-t),0);
  const curve=new THREE.QuadraticBezierCurve3(point(0),new THREE.Vector3(0,3.73,0),point(1));
  const cable=new THREE.TubeGeometry(curve,20,.017,4,false).scale(1/18,1,1);
  tint(wire,cable,0x263344);
  for(let i=1;i<32;i++){
    const t=i/32,v=point(t);
    const bulb=new THREE.OctahedronGeometry(i%4===0?.145:.105)
      .scale(1/18,1,1).translate(v.x/18,v.y-.082,0);
    tint(lights,bulb,i%4===0?0xff4031:i%2?0xffdd8f:0xfff6cf);
  }
  // Flat double-sided pendant, facing up and down the street.
  const shape=new THREE.Shape();
  for(let i=0;i<10;i++){
    const a=i*Math.PI/5,r=i%2?.19:.42;
    if(!i)shape.moveTo(0,r);else shape.lineTo(Math.sin(a)*r/18,Math.cos(a)*r);
  }
  shape.closePath();
  tint(lights,new THREE.ShapeGeometry(shape).translate(0,4.29,0),0xffda73);
  return [lightBatch(wire),lightBatch(lights)];
}
