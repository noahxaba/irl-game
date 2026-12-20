import type { Map as MlMap } from 'maplibre-gl';
import { offsetMeters } from '../core/geo';
import type { Player } from '../input/location';
import type { TouchControls } from '../input/touchControls';

const clamp = (x:number, a:number, b:number) => Math.min(b, Math.max(a,x));
const modes = [
  {name:'Exploration', zoom:20.3, pitch:63},
  {name:'Immersion', zoom:21, pitch:73},
  {name:'Carte', zoom:17.3, pitch:12},
];
export class FollowCamera {
  bearing = 0;
  focusZoom: number | null = null;
  private mode = 0;
  private pitch = modes[0].pitch;
  private zoom = modes[0].zoom;
  private targetPitch = this.pitch;
  private targetZoom = this.zoom;
  private align: number | null = null;
  private manual=0;
  private alignRate=14;
  private wasSteering=false;
  private obstruction=0;
  private east = 0;
  private north = 0;
  constructor(private readonly map:MlMap, private readonly input:TouchControls, root:HTMLElement) {
    map.scrollZoom.disable();
    map.touchZoomRotate.disable();
    map.touchPitch.disable();
    map.getCanvas().addEventListener('wheel', e => {
      e.preventDefault();
      const pixels=e.deltaY*(e.deltaMode===1?16:e.deltaMode===2?innerHeight:1);
      input.zoom=clamp(input.zoom-.0015*pixels,-.65,.65);
    }, {passive:false});
    const switcher = document.createElement('button');
    switcher.className = 'view-switch';
    switcher.textContent = modes[0].name;
    switcher.title = 'Changer de vue';
    switcher.onclick = () => {
      this.mode = (this.mode + 1) % modes.length;
      const next = modes[this.mode];
      this.targetPitch = next.pitch;
      this.targetZoom = next.zoom;
      switcher.textContent = next.name;
    };
    const reset = document.createElement('button');
    reset.className = 'view-reset';
    reset.textContent = '◎';
    reset.setAttribute('aria-label','Recentrer derrière le personnage');
    reset.onclick = () => { input.recenter = true; };
    root.append(switcher, reset);
  }
  // Règle de Noah : la caméra se place d'elle-même derrière le personnage, dans le sens de la marche.
  // Elle ne pivote jamais pendant qu'un doigt dirige : sinon la direction du doigt changerait sous lui
  // et le personnage tournerait en rond. Elle se replace en douceur une fois le doigt levé.
  orient(dt:number, player:Player):void {
    const i = this.input;
    if(i.looking || i.yaw || i.tilt || i.zoom)this.manual=1.35;
    else if(i.steering)this.manual=Math.max(this.manual,.35);
    else this.manual=Math.max(0,this.manual-dt);
    if(i.recenter){this.align=player.heading;this.alignRate=14;this.manual=.55;}
    // Doigt levé après avoir dirigé : la caméra revient doucement derrière le personnage.
    if(this.wasSteering && !i.steering && !i.looking && this.mode!==2){this.align=player.heading;this.alignRate=2.6;}
    this.wasSteering=i.steering;
    if(i.steering && this.alignRate<14)this.align=null;
    if(!this.manual && this.align===null && this.mode!==2 && player.speed>1 && this.zoom>18.6){
      // En trajet, viser un peu plus loin sur l'itinéraire pour prendre les virages en avance.
      const goal=i.travelBearing ?? player.heading;
      const delta=((goal-this.bearing+540)%360)-180;
      const rate=1.1+Math.min(1,player.speed/6)*1.1;
      this.bearing+=clamp(delta*(1-Math.exp(-dt*rate)),-70*dt,70*dt);
    }
    if (i.yaw) this.align = null;
    this.bearing += i.yaw;
    if (this.align !== null) {
      const d = ((this.align - this.bearing + 540) % 360) - 180;
      this.bearing += clamp(d * (1 - Math.exp(-this.alignRate*dt)),-120*dt*this.alignRate/2.6,120*dt*this.alignRate/2.6);
      if (Math.abs(d) < .1) this.align = null;
    }
    this.bearing = ((this.bearing % 360) + 360) % 360;
    this.targetPitch = clamp(this.targetPitch + i.tilt, 0, 76);
    this.targetZoom = clamp(this.targetZoom + i.zoom, 16.5, 21.5);
    i.yaw = i.tilt = i.zoom = 0;
    i.recenter = false;
  }
  update(dt:number, player:Player):void {
    const k = 1 - Math.exp(-8*dt);
    // Anticipation limitée au sprint. Éviter le rebond de caméra à l'arrêt.
    const lead=this.mode===2 ? 0 : .115*Math.min(1,player.speed/5);
    const follow=1-Math.exp(-11*dt);
    this.east+=(player.velocity.east*lead-this.east)*follow;
    this.north+=(player.velocity.north*lead-this.north)*follow;
    this.pitch += (this.targetPitch - this.pitch) * k;
    this.zoom += (this.targetZoom - this.zoom) * k;
    const edit = this.focusZoom !== null;
    const c = edit ? player.position : offsetMeters(player.position,this.east,this.north);
    // Redresser progressivement la vue d'ensemble pour garder le joueur devant les toits.
    const t=clamp((this.zoom-16.5)/3.45,0,1);
    const pitchLimit=18+58*t*t*(3-2*t);
    const clear=edit || this.mode===2 ? Infinity : player.nav?.rearClearance?.(player.position,this.bearing)??Infinity;
    // Monter à proximité d'une façade et redescendre plus lentement en la quittant.
    const lift=clamp((16-clear)/14,0,1);
    this.obstruction+=(lift-this.obstruction)*(1-Math.exp(-dt*(lift>this.obstruction?9:3)));
    const safePitch=76-45*this.obstruction;
    this.map.jumpTo({center:[c.lng,c.lat],bearing:this.bearing,zoom:this.focusZoom ?? this.zoom,
      pitch:edit ? 72 : Math.min(this.pitch,pitchLimit,safePitch), padding:{top:edit ? 0 : Math.round(innerHeight*.19),
        bottom:edit ? Math.round(innerHeight*.5) : 0,left:0,right:0}});
  }
}