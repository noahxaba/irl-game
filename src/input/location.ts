import { type LngLat, offsetMeters } from '../core/geo';
import type { TouchControls } from './touchControls';
import type { Navigator } from '../map/roads';

// Le modèle est agrandi à 1,85. Allures : marche jusqu'à 2,6 m/s, course jusqu'à 6,5, sprint jusqu'à 12.
// Les clips capturés suivent jusque-là sans que les pieds glissent (sprint accéléré au plus de 1,35×).
export const MAX_SPEED = 12;
const JOG_SPEED = 6.5;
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
    // Lancé à pleine vitesse, le corps pivote moins vite : les courbes s'élargissent.
    const rate = MAX_TURN_RATE / (1 + Math.max(0, this.speed - 3) * .15);
    const step = Math.sign(diff) * Math.min(rate * dt, Math.abs(diff) * (1 - Math.exp(-TURN_STIFFNESS * dt)));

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
    const target=push<=.5 ? 5.2*push : push<=.8 ? 2.6+(JOG_SPEED-2.6)*(push-.5)/.3 : JOG_SPEED+(MAX_SPEED-JOG_SPEED)*(push-.8)*5;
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
      // Départ vif, puis l'élan se construit : plus on va vite, plus il faut de temps pour gagner encore.
      // Arrêt en quelques pas, plus long lancé à pleine vitesse. Freinage appuyé avant un demi-tour.
      const tau=!push ? .06+speed*.009 : reversing ? .05 : alignment<.75 ? .08 : target<speed ? .1 : .07+speed*.014;
      const blend=1-Math.exp(-h/tau);
      // Virage serré lancé : on lève un peu le pied pour tourner, comme en vrai.
      const aim=reversing ? 0 : alignment<.5 && speed>JOG_SPEED ? Math.min(target,speed*.82) : target;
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
