import { Atmosphere } from './atmosphere';
import type { Map as MlMap } from 'maplibre-gl';

import type { Player } from '../input/location';
import type { TouchControls } from '../input/touchControls';

const clamp = (x:number, a:number, b:number) => Math.min(b, Math.max(a,x));
const modes = [
  {name:'Exploration', zoom:20.88, pitch:58},
  {name:'Immersion', zoom:21.38, pitch:67},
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
    this.targetPitch = clamp(this.targetPitch + i.tilt, 0, 69);
    this.targetZoom = clamp(this.targetZoom + clamp(i.zoom,-.15,.15), 16.5, 21.55);
    i.yaw = i.tilt = i.zoom = 0;
    i.recenter = false;
  }
  update(dt:number, player:Player):void {
    this.atmosphere.update(this.map, player.position.lat, player.position.lng);
    const k = 1 - Math.exp(-8*dt);
    this.pitch += (this.targetPitch - this.pitch) * k;
    this.zoom += (this.targetZoom - this.zoom) * k;
    const edit = this.focusZoom !== null;
    const c=player.position;
    const height=this.map.getCanvas().clientHeight || innerHeight;
    // Le décalage d'écran déplace le point de fuite sans déplacer la cible au sol.
    // Ni la vitesse ni la distance aux murs ne changent la focale.
    const t=clamp((this.zoom-17.3)/3,0,1);
    const pitch=Math.min(this.pitch,18+51*t*t*(3-2*t));
    const zoom=this.focusZoom??this.zoom;
    const top=edit?0:Math.round(height*(.1+.19*t));
    const bottom=edit?Math.round(height*.5):0;
    const current=this.map.getCenter(),pad=this.map.getPadding();
    if(Math.abs(current.lng-c.lng)<1e-9&&Math.abs(current.lat-c.lat)<1e-9&&
       Math.abs(this.map.getZoom()-zoom)<.0001&&Math.abs(this.map.getPitch()-(edit?72:pitch))<.001&&
       Math.abs((this.map.getBearing()+360)%360-this.bearing)<.001&&pad.top===top&&pad.bottom===bottom)return;
    this.map.jumpTo({center:[c.lng,c.lat],bearing:this.bearing,zoom,pitch:edit?72:pitch,
      padding:{top,bottom,left:0,right:0}});
  }
}
