import * as THREE from 'three';
import {ProceduralCharacter,type CharacterRig} from '../characters/rig';
import {DEFAULT_APPEARANCE,SKIN_TONES,HAIR_STYLES,randomAppearance} from '../characters/appearance';
import {StylizedCharacter,preloadStylized} from '../characters/stylized';

type Point = {x:number; z:number; dx:number; dz:number};
type Route = { key:string; score:number; point:(d:number)=>Point; length:number };
export class Walkers {
  private routes: Route[] = [];
  private people: CharacterRig[] = ['#d47838','#48878a','#bf554c','#324358','#eaba5b'].map((color,i)=>{
    const rig = new ProceduralCharacter({...DEFAULT_APPEARANCE,skin:SKIN_TONES[(i*3+1)%7],
      hairStyle:HAIR_STYLES[i+1].id,topColor:color,jacketColor:color,jacket:i%2===0,
      pantsColor:i%2?'#383b4a':'#5f554a'},false);
    rig.object.scale.setScalar(1.58);
    return rig;
  });
  constructor(scene:THREE.Scene){
    for(const p of this.people){ p.object.visible=false; scene.add(p.object); }
    // Dès que les corps stylisés sont chargés, chaque passant prend une apparence tirée au hasard.
    if(new URLSearchParams(location.search).get('hero')!=='simple'){
      void preloadStylized().then(()=>{
        this.people=this.people.map((old)=>{
          const rig=new StylizedCharacter(randomAppearance(),false);
          rig.object.scale.setScalar(1.58);
          rig.object.visible=old.object.visible;
          rig.object.position.copy(old.object.position);
          rig.object.rotation.copy(old.object.rotation);
          scene.remove(old.object); old.dispose?.();
          scene.add(rig.object);
          return rig;
        });
      }).catch((err)=>console.warn('[IRL] Passants stylisés non chargés.',err));
    }
  }
  begin(){this.routes=[];}
  offer(at:(d:number)=>Point,total:number,half:number,key:string,blocked:(x:number,z:number)=>boolean){
    if(total<28)return;
    const mid=at(total/2);
    const start=Math.min(total-25,Math.max(7,total/2-mid.x*mid.dx-mid.z*mid.dz-14));
    const length=Math.min(36,total-start-6);
    const side=(half+1.35)*(Math.floor(total)%2?1:-1);
    const point=(d:number)=>{
      const p=at(start+d);
      return {...p,x:p.x-p.dz*side,z:p.z+p.dx*side};
    };
    const p=point(length/2);
    const score=Math.hypot(p.x,p.z);
    if(score>180 || this.routes.some(r=>r.key===key))return;
    for(let d=0;d<=length;d+=2){
      const q=point(d);
      if(blocked(q.x,q.z))return;
    }
    this.routes.push({key,point,length,score});
  }
  finish(){
    this.routes.sort((a,b)=>a.score-b.score);
    this.routes.length=Math.min(this.routes.length,this.people.length);
  }
  private last=0;
  update(now:number){
    const dt=Math.min(.08,(now-this.last)/1000);
    this.last=now;
    this.people.forEach((rig,i)=>{
      const route=this.routes[i];
      rig.object.visible=!!route;
      if(!route)return;
      const speed=1.65+.17*i;
      const t=(now*.001*speed+i*13)%(route.length*2);
      const dir=t<route.length?1:-1;
      const p=route.point(dir===1?t:2*route.length-t);
      rig.object.position.set(p.x,0,p.z);
      rig.object.rotation.y=Math.atan2(dir*p.dx,dir*p.dz);
      rig.update(dt,speed/1.58);
    });
  }
}