/** Deux pointeurs indépendants. Chaque pouce garde sa fonction hors de sa moitié. */
export class Joystick {
  readonly value = { x: 0, y: 0 };
  private keys = new Set<string>();
  private touch = { x: 0, y: 0 };
  private moveId: number | null = null;
  private viewId: number | null = null;
  private ring = document.createElement('div');
  private knob = document.createElement('div');
  yaw = 0;
  tilt = 0;
  zoom = 0;
  recenter = false;
  travelOffset=0;
  private pinchId:number|null=null;
  private running=false;
  private run=document.createElement('button');
  get looking(){return this.viewId!==null || this.pinchId!==null;}
  private setRunning(on:boolean){
    this.running=on;
    this.run.textContent=on?'Stop':'Auto';
    this.run.setAttribute('aria-pressed',String(on));
    this.run.style.background=on?'#955129':'';
    this.update();
  }
  constructor(surface: HTMLElement, hud: HTMLElement) {
    this.ring.className = 'touch-ring';
    this.knob.className = 'touch-knob';
    hud.append(this.ring, this.knob);
    this.run.className='view-reset';
    this.run.style.top='calc(156px + env(safe-area-inset-top))';
    this.run.style.fontSize='12px';
    this.run.setAttribute('aria-label','Course automatique');
    this.run.onclick=()=>{this.setRunning(!this.running);this.run.blur();};
    hud.append(this.run);
    this.setRunning(false);
    let px=0,py=0;
    let ox = 0, oy = 0, vx = 0, vy = 0;
    const place = (el: HTMLElement, x: number, y: number) => {
      el.style.transform = 'translate('+x+'px,'+y+'px) translate(-50%,-50%)';
    };
    surface.addEventListener('pointerdown', e => {
      if (e.target instanceof Element && e.target.closest('a,button,.profile,.maplibregl-ctrl')) return;
      const look = e.button === 2 || e.clientX >= innerWidth * .5;
      // En haut de l'écran, accepter aussi le premier doigt à gauche.
      if(e.pointerType==='touch' && look && this.moveId!==null && this.viewId===null &&
          oy<innerHeight*.55 && e.clientY<innerHeight*.55 && !this.touch.x && !this.touch.y){
        this.viewId=this.moveId;
        vx=ox;vy=oy;
        this.release();
      }
      // Pincer côté caméra. Une commande de marche déjà active reste indépendante.
      if(e.pointerType==='touch' && this.viewId!==null && this.pinchId===null &&
          (look || (e.clientY<innerHeight*.55 && vy<innerHeight*.55))){
        this.pinchId=e.pointerId;
        px=e.clientX;py=e.clientY;
        surface.setPointerCapture(e.pointerId);
        return;
      }
      if (look) {
        if (this.viewId !== null) return;
        this.viewId = e.pointerId;
        vx = e.clientX; vy = e.clientY;
      } else {
        if (this.moveId !== null) return;
        this.setRunning(false);
        this.moveId = e.pointerId;
        ox = e.clientX; oy = e.clientY;
        for (const el of [this.ring, this.knob]) {
          place(el, ox, oy);
          el.classList.add('show');
        }
      }
      surface.setPointerCapture(e.pointerId);
    });
    surface.addEventListener('contextmenu', e => e.preventDefault());
    surface.addEventListener('pointermove', e => {
      if(this.pinchId!==null && (e.pointerId===this.pinchId || e.pointerId===this.viewId)){
        const before=Math.max(24,Math.hypot(px-vx,py-vy));
        if(e.pointerId===this.pinchId){px=e.clientX;py=e.clientY;}
        else {vx=e.clientX;vy=e.clientY;}
        this.zoom+=Math.log2(Math.max(24,Math.hypot(px-vx,py-vy))/before);
        return;
      }
      if (e.pointerId === this.viewId) {
        this.yaw += (e.clientX - vx) * .32;
        this.tilt += (e.clientY - vy) * .17;
        vx = e.clientX; vy = e.clientY;
      }
      if (e.pointerId !== this.moveId) return;
      const dx = e.clientX - ox, dy = e.clientY - oy;
      const r = Math.max(.001, Math.hypot(dx, dy));
      const power = Math.max(0, Math.min(1, (r - 5) / 47));
      this.touch = {x: dx / r * power, y: -dy / r * power};
      place(this.knob, ox + this.touch.x * 47, oy - this.touch.y * 47);
      this.update();
    });
    const end = (e: PointerEvent) => {
      if(this.viewId===e.pointerId){
        this.viewId=this.pinchId;
        this.pinchId=null;
        vx=px;vy=py;
      }else if(this.pinchId===e.pointerId)this.pinchId=null;
      if (this.moveId === e.pointerId) this.release();
    };
    for (const name of ['pointerup','pointercancel','lostpointercapture'] as const)
      surface.addEventListener(name, end);
    window.addEventListener('keydown', e => {
      if (e.ctrlKey || e.metaKey || e.altKey || (e.target instanceof HTMLElement &&
        (e.target.matches('input,textarea,select') || e.target.isContentEditable))) return;
      if(this.running && /^(arrow(up|down|left|right)|[wazqsd]|escape)$/i.test(e.key))this.setRunning(false);
      this.keys.add(e.key.toLowerCase());
      if (e.key.toLowerCase() === 'r') this.recenter = true;
      this.update();
    });
    window.addEventListener('keyup', e => {
      this.keys.delete(e.key.toLowerCase());
      this.update();
    });
    window.addEventListener('blur', () => this.reset());
    document.addEventListener('visibilitychange', () => this.reset());
  }
  reset(): void {
    this.keys.clear();
    this.viewId=this.pinchId=null;
    this.travelOffset=0;
    if(this.running)this.setRunning(false);
    this.yaw = this.tilt = this.zoom = 0;
    this.recenter = false;
    this.release();
  }
  private release(): void {
    this.moveId = null;
    this.touch = {x:0, y:0};
    for (const el of [this.ring, this.knob]) {
      el.classList.remove('show');
      el.style.transform = '';
    }
    this.update();
  }
  private update(): void {
    const k = this.keys;
    let {x,y} = this.touch;
    if(this.running)y=.8;
    if (k.has('z') || k.has('w') || k.has('arrowup')) y++;
    if (k.has('s') || k.has('arrowdown')) y--;
    if (k.has('q') || k.has('a') || k.has('arrowleft')) x--;
    if (k.has('d') || k.has('arrowright')) x++;
    const scale = (k.has('shift') ? .46 : 1) / Math.max(1, Math.hypot(x,y));
    this.value.x = x * scale;
    this.value.y = y * scale;
    if(!x && !y)this.travelOffset=0;
  }
}