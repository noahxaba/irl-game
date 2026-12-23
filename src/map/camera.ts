import { Atmosphere } from './atmosphere';
import type { Map as MlMap } from 'maplibre-gl';
import { offsetMeters } from '../core/geo';
import type { Player } from '../input/location';
import type { TouchControls } from '../input/touchControls';

const clamp = (x:number, a:number, b:number) => Math.min(b, Math.max(a,x));
const modes = [
  {name:'Exploration', zoom:21.02, pitch:69},
  {name:'Immersion', zoom:21.56, pitch:74},
  {name:'Carte', zoom:17.3, pitch:12},
];
export class FollowCamera {
  private readonly atmosphere = new Atmosphere();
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
  /** Vitesse de rotation de la caméra (°/s), pour un suivi en ressort amorti. */
  private turnSpeed=0;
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
  // Règle de Noah : quand on avance, la caméra se place derrière le personnage.
  // Comme dans les jeux à la 3e personne, elle le fait en retard et en douceur, et seulement selon la part
  // « de côté » de la course : courir vers l'avant ne la fait pas tourner, revenir vers soi non plus
  // (le demi-tour se fait sans que la vue bascule). Le stick étant relatif à la caméra, rien ne boucle.
  orient(dt:number, player:Player):void {
    const i = this.input;
    if(i.looking || i.yaw || i.tilt || i.zoom)this.manual=1.35;
    else this.manual=Math.max(0,this.manual-dt);
    if(i.recenter){this.align=player.heading;this.alignRate=14;this.manual=.55;}
    let want=0;
    if(!this.manual && this.align===null && this.mode!==2 && player.speed>1.2){
      const run=Math.min(1,player.speed/8);
      if(player.driving){
        const d=((player.heading-this.bearing+540)%360)-180;
        want=clamp(d*5,-145,145);
      }else if(i.travelBearing!==null){
        // Trajet après un toucher : se caler doucement sur l'itinéraire un peu plus loin.
        const d=((i.travelBearing-this.bearing+540)%360)-180;
        want=clamp(d*1.6,-90,90)*(.5+.5*run);
      }else{
        const d=((player.heading-this.bearing+540)%360)-180;
        // Vers la caméra (au-delà de 120°) : on ne tourne pas.
        const side=Math.abs(d)>120 ? 0 : Math.sin(d*Math.PI/180);
        want=side*75*(.35+.65*run);
      }
    }
    // Vitesse de rotation lissée : pas d'à-coup quand on commence ou arrête de tourner.
    this.turnSpeed+=(want-this.turnSpeed)*(1-Math.exp(-dt*4));
    this.turnSpeed=clamp(this.turnSpeed,-150,150);
    this.bearing+=this.turnSpeed*dt;
    if (i.yaw) this.align = null;
    this.bearing += i.yaw;
    if (this.align !== null) {
      const d = ((this.align - this.bearing + 540) % 360) - 180;
      this.bearing += clamp(d * (1 - Math.exp(-this.alignRate*dt)),-120*dt*this.alignRate/2.6,120*dt*this.alignRate/2.6);
      if (Math.abs(d) < .1) this.align = null;
    }
    this.bearing = ((this.bearing % 360) + 360) % 360;
    this.targetPitch = clamp(this.targetPitch + i.tilt, 0, 76);
    this.targetZoom = clamp(this.targetZoom + i.zoom, 16.5, 21.85);
    i.yaw = i.tilt = i.zoom = 0;
    i.recenter = false;
  }
  update(dt:number, player:Player):void {
    this.atmosphere.update(this.map, player.position.lat, player.position.lng);
    const k = 1 - Math.exp(-8*dt);
    // Anticipation limitée au sprint. Éviter le rebond de caméra à l'arrêt.
    const lead=this.mode===2 ? 0 : .14*Math.min(1,player.speed/7);
    const follow=1-Math.exp(-11*dt);
    this.east+=(player.velocity.east*lead-this.east)*follow;
    this.north+=(player.velocity.north*lead-this.north)*follow;
    this.pitch += (this.targetPitch - this.pitch) * k;
    this.zoom += (this.targetZoom - (player.driving&&this.mode!==2?.45+.35*Math.min(1,player.speed/28):0) - this.zoom) * k;
    const edit = this.focusZoom !== null;
    const c = edit ? player.position : offsetMeters(player.position,this.east,this.north);
    // Redresser progressivement la vue d'ensemble pour garder le joueur devant les toits.
    const t=clamp((this.zoom-16.5)/3.45,0,1);
    const pitchLimit=18+58*t*t*(3-2*t);
    const clear=edit || this.mode===2 ? Infinity : player.nav?.rearClearance?.(player.position,this.bearing)??Infinity;
    // Monter à proximité d'une façade et redescendre plus lentement en la quittant.
    // The camera is closer to the actor at high zoom. A building behind the
    // camera should not force a bird's-eye view. Scale with local Mercator units.
    const height=this.map.getCanvas().clientHeight || innerHeight;
    const metresPerPixel=78271.52*Math.cos(c.lat*Math.PI/180)/2**this.zoom;
    const reach=clamp(height*1.5*metresPerPixel,6,22);
    const lift=clamp((reach-clear)/(reach-1.6),0,1);
    this.obstruction+=(lift-this.obstruction)*(1-Math.exp(-dt*(lift>this.obstruction?9:3)));
    const safePitch=76-45*this.obstruction;
    const pitch=Math.min(this.pitch,pitchLimit,safePitch);
    // Raise the sight line progressively, keeping the feet above the bottom UI.
    const close=clamp((this.zoom-19.85)/1.7,0,1)*clamp((pitch-28)/34,0,1);
    const framing=.19+.235*close;
    // Keep a comparable body size on short displays and at higher latitudes.
    const parity=height/896*Math.cos(c.lat*Math.PI/180)/.658;
    const adjustment=clamp(Math.log2(Math.max(.1,parity)),-.62,.35)*close;
    const zoom=clamp(this.zoom+adjustment,16.5,21.85);
    // MapLibre's sky ignores padding. Aim ahead on the ground instead as
    // the horizon approaches, preserving the projected scale at the feet.
    const blend=edit ? 0 : clamp((pitch-45)/16,0,1);
    const shift=framing*.5*blend;
    const angle=Math.min(78,pitch+Math.atan(shift/1.5)*180/Math.PI);
    const rad=angle*Math.PI/180, yaw=this.bearing*Math.PI/180;
    // The map's default focal distance is 1.5 viewport heights.
    const distance=height*shift*metresPerPixel*2**(this.zoom-zoom)/Math.cos(rad);
    const aim=offsetMeters(c,distance*Math.sin(yaw),distance*Math.cos(yaw));
    const lensZoom=zoom-Math.log2(1+shift*Math.tan(rad)/1.5);
    this.map.jumpTo({center:[aim.lng,aim.lat],bearing:this.bearing,zoom:this.focusZoom ?? lensZoom,
      pitch:edit ? 72 : angle, padding:{top:edit ? 0 : Math.round(height*framing*(1-blend)),
        bottom:edit ? Math.round(innerHeight*.5) : 0,left:0,right:0}});
  }
}
