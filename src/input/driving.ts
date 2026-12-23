import {distanceMeters,offsetMeters} from '../core/geo';
import type {Player} from './location';
import type {RoadNetwork} from '../map/roads';
import type {catalog} from '../map/economy';
import './driving.css';

const rad=Math.PI/180;
const bindings:Record<string,string>={ArrowUp:'gas',KeyW:'gas',KeyZ:'gas',ArrowDown:'brake',KeyS:'brake',ArrowLeft:'left',KeyA:'left',KeyQ:'left',ArrowRight:'right',KeyD:'right'};

export class Driving {
  private panel=document.createElement('div');
  private meter=document.createElement('output');
  private pressed=new Map<string,string>();
  private speed=0;
  private wheel=0;
  private shape=0;
  constructor(private p:Player,private roads:RoadNetwork,root:HTMLElement,private change:(item?:typeof catalog[number])=>void){
    this.panel.className='drive-panel';
    this.panel.hidden=true;
    for(const [key,label,title] of [['left','◀','Gauche'],['right','▶','Droite'],['brake','Frein','Freiner puis reculer'],['gas','Gaz','Accélérer'],['exit','Sortir','Ranger le véhicule']]){
      const b=document.createElement('button');
      b.className='drive-'+key;b.textContent=label;b.setAttribute('aria-label',title);
      if(key==='exit')b.onclick=()=>this.exit();
      else{
        b.onpointerdown=e=>{
          e.preventDefault();b.setPointerCapture(e.pointerId);
          this.pressed.set(String(e.pointerId),key);
        };
        b.onlostpointercapture=b.onpointerup=b.onpointercancel=e=>{this.pressed.delete(String(e.pointerId));};
        b.oncontextmenu=e=>e.preventDefault();
      }
      this.panel.append(b);
    }
    this.panel.append(this.meter);root.append(this.panel);
    window.addEventListener('keydown',e=>{
      if(!p.driving||e.repeat||root.querySelector('.overlay,.creator')||e.metaKey||e.ctrlKey||e.altKey)return;
      if(bindings[e.code])this.pressed.set(e.code,bindings[e.code]);
      if(e.code==='KeyF')this.exit();
    });
    window.addEventListener('keyup',e=>this.pressed.delete(e.code));
    window.addEventListener('blur',()=>this.stop());
    document.addEventListener('visibilitychange',()=>this.stop());
  }
  enter(item:typeof catalog[number]){
    this.stop();this.shape=item.shape;this.p.driving=true;
    this.panel.hidden=false;this.change(item);
  }
  exit(){
    if(!this.p.driving)return;
    this.stop();this.p.driving=false;this.panel.hidden=true;this.change();
  }
  stop(){
    this.pressed.clear();this.speed=this.wheel=0;
    if(this.p.driving){this.p.stop();this.p.savePosition(0);}
  }
  update(dt:number){
    const p=this.p,keys=new Set(this.pressed.values());
    const steer=Number(keys.has('right'))-Number(keys.has('left'));
    const pedal=Number(keys.has('gas'))-Number(keys.has('brake'));
    const limit=[25,33,28][this.shape];
    const steps=Math.max(1,Math.ceil(dt*60)),h=dt/steps;
    for(let i=0;i<steps;i++){
      this.wheel+=(steer-this.wheel)*(1-Math.exp(-h*10));
      const target=pedal<0?-7:pedal*limit;
      const rate=!pedal?3.8:pedal*this.speed<0?21:pedal<0?6:[10,13,9][this.shape];
      this.speed+=Math.sign(target-this.speed)*Math.min(Math.abs(target-this.speed),rate*h);
      if(!this.speed)break;
      const yaw=this.wheel*this.speed*14/(1+Math.pow(this.speed/12,2));
      const heading=(p.heading+yaw*h+360)%360;
      const x=Math.sin(heading*rad),y=Math.cos(heading*rad);
      const next=offsetMeters(p.position,x*this.speed*h,y*this.speed*h);
      // Trois disques suivent la caisse en translation et en rotation.
      let hit=false;
      for(const d of [-1,0,1]){
        const l=d*(this.shape?1.31:1.04);
        const a=offsetMeters(p.position,l*Math.sin(p.heading*rad),l*Math.cos(p.heading*rad));
        const b=offsetMeters(next,l*x,l*y);
        if(distanceMeters(this.roads.constrain(a,b,.93),b)>.002){hit=true;break;}
      }
      if(hit){this.speed=0;break;}
      p.heading=heading;p.position=next;
    }
    p.velocity.east=this.speed*Math.sin(p.heading*rad);
    p.velocity.north=this.speed*Math.cos(p.heading*rad);
    p.savePosition(dt);
    const label=(this.speed<0?'R · ':'')+Math.round(Math.abs(this.speed)*3.6)+' km/h';
    if(this.meter.textContent!==label)this.meter.textContent=label;
  }
}
