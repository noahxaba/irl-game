import type { Map as MlMap } from 'maplibre-gl';
import { offsetMeters } from '../core/geo';
import type { Player } from '../input/location';
import type { Joystick } from '../input/joystick';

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
  private east = 0;
  private north = 0;
  constructor(private readonly map:MlMap, private readonly input:Joystick, root:HTMLElement) {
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
  // Le cap reste indépendant du mouvement, sauf demande explicite de recentrage.
  orient(dt:number, player:Player):void {
    const i = this.input;
    if (i.recenter) this.align = player.heading;
    if (i.yaw) this.align = null;
    this.bearing += i.yaw;
    if (this.align !== null) {
      const d = ((this.align - this.bearing + 540) % 360) - 180;
      this.bearing += d * (1 - Math.exp(-14*dt));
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
    const lead=.084*Math.min(1,player.speed/5);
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
    this.map.jumpTo({center:[c.lng,c.lat],bearing:this.bearing,zoom:this.focusZoom ?? this.zoom,
      pitch:edit ? 72 : Math.min(this.pitch,pitchLimit), padding:{top:edit ? 0 : Math.round(innerHeight*.19),
        bottom:edit ? Math.round(innerHeight*.5) : 0,left:0,right:0}});
  }
}