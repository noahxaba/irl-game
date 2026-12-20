import { type LngLat, offsetMeters } from '../core/geo';
import type { TouchControls } from './touchControls';
import type { Navigator } from '../map/roads';

// Le modèle est agrandi à 1,85. À mi-course le pas correspond à sa marche.
export const MAX_SPEED = 8.6;
const MAX_TURN_RATE = 750;
const TURN_STIFFNESS = 21;
const angleDiff = (from: number, to: number) => ((to - from + 540) % 360) - 180;
const LAST_POS_KEY = 'irl.lastPosition.v1';

/**
 * Position et déplacement du joueur.
 * Tout le jeu se joue en déplacement libre (toucher la carte, ou doigt appuyé). Le GPS ne sert qu'à
 * se téléporter à sa vraie position au lancement.
 */
export class Player {
  position: LngLat;
  /** Cap du personnage en degrés (0 = nord). */
  heading = 0;
  /** Vitesse actuelle en m/s, vers l'est et le nord. */
  readonly velocity = { east: 0, north: 0 };
  private saveTimer = 0;
  nav: Navigator | null = null;

  constructor(start: LngLat, private readonly input: TouchControls, private readonly persist=true) {
    this.position = { ...start };
  }

  get speed(): number {
    return Math.hypot(this.velocity.east, this.velocity.north);
  }

  private steer(diff: number, dt: number): void {
    const step = Math.sign(diff) * Math.min(MAX_TURN_RATE * dt, Math.abs(diff) * (1 - Math.exp(-TURN_STIFFNESS * dt)));

    this.heading = (this.heading + step + 360) % 360;
  }

  /** Vraie position du téléphone, une seule fois. */
  static locateOnce(): Promise<LngLat | null> {
    return new Promise((resolve) => {
      if (!('geolocation' in navigator)) return resolve(null);
      navigator.geolocation.getCurrentPosition(
        (p) => resolve({ lng: p.coords.longitude, lat: p.coords.latitude }),
        () => resolve(null),
        { enableHighAccuracy: true, timeout: 10000 },
      );
    });
  }

  static lastPosition(): LngLat | null {
    try {
      const raw = localStorage.getItem(LAST_POS_KEY);
      return raw ? (JSON.parse(raw) as LngLat) : null;
    } catch {
      return null;
    }
  }

  stop(): void {
    this.turnRate = this.velocity.east = this.velocity.north = 0;
  }

  teleport(p: LngLat): void {
    this.position = { ...p };
    this.stop();
    if(this.persist)localStorage.setItem(LAST_POS_KEY, JSON.stringify(p));
  }

  /** Vitesse de rotation actuelle (°/s, positive = vers la droite). Sert à pencher le personnage dans les virages. */
  turnRate = 0;

  /**
   * Appelé à chaque image. Les commandes donnent un cap dans le monde et une allure :
   * petite allure = marche, à trois quarts = course, à fond = sprint.
   */
  update(dt: number, cameraBearingDeg: number): void {
    if (dt <= 0) return;
    const want = this.input.desire(this.position, this.heading, cameraBearingDeg, dt);
    const push = want ? Math.min(1, want.push) : 0;
    // Pas de 1/120 s au maximum. Même en cas de saccade, un déplacement
    // élémentaire reste inférieur à huit centimètres.
    const steps=Math.ceil(dt*120);
    const h=dt/steps;
    // Marche fine au centre, course à trois quarts, sprint en butée.
    const target=push<=.5 ? 5.2*push : push<=.8 ? 2.6+10*(push-.5) : 5.6+(MAX_SPEED-5.6)*(push-.8)*5;
    const yaw=(want?.heading ?? 0)*Math.PI/180;
    const east=Math.sin(yaw);
    const north=Math.cos(yaw);
    const v=this.velocity;
    const previous=this.heading;
    for(let i=0;i<steps;i++){
      const speed=this.speed;
      if(!push && speed<.035){this.stop();break;}
      const alignment=speed>.1 ? (east*v.east+north*v.north)/speed : 1;
      const reversing=push>0 && alignment<-.5 && speed>.35;
      // Freinage appuyé avant un demi-tour. Le pied extérieur amortit les virages.
      const tau=!push ? .055 : reversing ? .043 : alignment<.75 ? .074 : target<speed ? .09 : .145;
      const blend=1-Math.exp(-h/tau);
      const aim=reversing ? 0 : target;
      const vx=v.east+(east*aim-v.east)*blend;
      const vz=v.north+(north*aim-v.north)*blend;
      const from=this.position;
      const next=offsetMeters(from,vx*h,vz*h);
      this.position=this.nav ? this.nav.constrain(from,next) : next;
      // Annuler la composante bloquée. Aucune réserve de vitesse contre un mur.
      v.east=(this.position.lng-from.lng)*111320*Math.cos(from.lat*Math.PI/180)/h;
      v.north=(this.position.lat-from.lat)*111320/h;
      if(push){
        const heading=reversing || this.speed<.18 ? Math.atan2(east,north) : Math.atan2(v.east,v.north);
        this.steer(angleDiff(this.heading,(heading*180/Math.PI+360)%360),h);
      }
    }
    const rate=angleDiff(previous,this.heading)/dt;
    this.turnRate+=(rate-this.turnRate)*(1-Math.exp(-dt/.06));
    if(!this.persist)return;
    if (!this.speed && !this.saveTimer) return;
    this.saveTimer += dt;
    if (!this.speed || this.saveTimer > 2) {
      this.saveTimer = 0;
      localStorage.setItem(LAST_POS_KEY, JSON.stringify(this.position));
    }
  }
}
