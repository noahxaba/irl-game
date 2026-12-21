import test from 'node:test';
import assert from 'node:assert/strict';
import {bays,carPosts,selectCars,capacity} from '../src/map/parking.ts';
const straight=x=>({x,z:0,dx:1,dz:0});
const empty=()=>false;
function build({half=5,len=100,sample=straight,blocked=empty,cross=empty,dir=0}={}){
  const out=[];
  bays(out,len,half,sample,()=>.21,blocked,cross,dir);
  return out;
}
test('Both kerbs, correct direction and zebra clearance',()=>{
 const cars=build();
 assert.equal(cars.length,20);
 for(const c of cars){
   assert.ok(c.x>=14&&c.x<=86);
   assert.ok(Math.abs(Math.abs(c.z)-3.78)<1e-8);
   assert.equal(Math.sign(c.z),c.dx);
 }
 for(const dir of [-1,1])assert.ok(build({dir}).every(c=>c.dx===dir));
});
test('Reject narrow lanes, sharp bends and obstacles',()=>{
 for(const half of [2.25,3.5,9])assert.equal(build({half}).length,0);
 assert.equal(build({len:27}).length,0);
 assert.equal(build({len:28,sample:x=>x>14?{x,z:0,dx:0,dz:1}:straight(x)}).length,0);
 assert.equal(build({blocked:()=>true}).length,0);
 assert.equal(build({cross:()=>true}).length,0);
});
test('Duplicate tiles, cap and collision shapes',()=>{
 const road=build(), all=Array.from({length:10},(_,i)=>road.map(c=>({...c,z:c.z+15*i}))).flat();
 const cars=selectCars([...all,...all]);
 assert.equal(cars.length,capacity);
 assert.deepEqual(cars,selectCars([...all].reverse()));
 for(let i=0;i<cars.length;i++)
   for(const c of cars.slice(i+1))assert.ok(Math.hypot(c.x-cars[i].x,c.z-cars[i].z)>=5.5);
 assert.equal(carPosts(cars).length,4*capacity);
});
test('Rebasing maintains world placement on a loaded street',()=>{
 const local=build({sample:d=>straight(d-45)});
 assert.deepEqual(local.map(c=>({...c,x:c.x+45})),build());
});
