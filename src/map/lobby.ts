import {winterNight} from './winterNight';
import {stamp as icon,type Mark} from './ink';
import type {Hud} from '../ui/hud';
import {payout} from './economy';
import type {DistrictUI} from './district';
import {noelOpen} from '../shop/calendar';
import {shoot} from './holidayCover';
import './lobby.css';
import './street.css';
import './holidayCover.css';

const cash=(n:number)=>'$'+n.toLocaleString('fr-FR');
function button(text:string,fn:()=>void,cls=''){
  const b=document.createElement('button');b.textContent=text;b.onclick=fn;b.className=cls;return b;
}
function div(cls:string,text=''){
  const e=document.createElement('div');e.className=cls;e.textContent=text;return e;
}
type ScreenDoc=Document & {webkitFullscreenElement?:Element;webkitExitFullscreen?:()=>void};
const doc=document as ScreenDoc;
const full=()=>!!(doc.fullscreenElement||doc.webkitFullscreenElement);
async function fullscreen(exit:boolean){
  if(full()){
    if(exit)await (doc.exitFullscreen??doc.webkitExitFullscreen)?.call(doc);
    return;
  }
  const root=doc.documentElement as HTMLElement & {webkitRequestFullscreen?:()=>void};
  const go=root.requestFullscreen??root.webkitRequestFullscreen;
  if(!go)throw Error();
  await go.call(root);
}

export class Lobby{
  private sheet=div('overlay irl-sheet');
  private intro=div('overlay irl-intro');
  private stopWeather?:()=>void;
  private choices=div('irl-choices');
  constructor(private hud:Hud,private district:DistrictUI,private build:string,
      private edit:()=>void,private gps:()=>void,private shop:()=>void){
    const {root,menuBtn,actionBtn}=hud;
    this.intro.innerHTML=`
      <div class="winter-city"></div>
      <h1 class="winter-logo" aria-label="IRL · Monde libre">
        <svg viewBox="0 0 250 162" aria-hidden="true">
          <defs>
            <linearGradient id="irl-steel" x2=".15" y2="1">
              <stop stop-color="#fff"/><stop offset=".25" stop-color="#c5dbed"/>
              <stop offset=".48" stop-color="#f8ffff"/><stop offset=".51" stop-color="#9ab4ce"/>
              <stop offset=".8" stop-color="#eaf6ff"/><stop offset="1" stop-color="#93acc8"/>
            </linearGradient>
            <path id="irl-type" fill-rule="evenodd" d="M12 9H49V122H12Z
              M60 9H129L149 28V67L133 81L156 122H114L94 84V122H60Z
              M94 33V60H111L116 55V38L111 33Z
              M161 9H197V94H240L232 122H161Z"/>
          </defs>
          <use href="#irl-type" y="5" stroke="#04101f" stroke-width="8" fill="#15293d"/>
          <use href="#irl-type" y="3" fill="#425e77" stroke="#8ba8bb"/>
          <use href="#irl-type" fill="url(#irl-steel)" stroke="#effaff" stroke-width="1.5"/>
          <path stroke="#ffcf83" stroke-width="2" d="M12 146H38M208 146H233"/>
          <text x="125" y="152" text-anchor="middle" fill="#ffdda0" font-family="Outfit,sans-serif" font-weight="700" font-size="16" letter-spacing="3.6">MONDE LIBRE</text>
        </svg>
      </h1>
      <canvas class="winter-weather" aria-hidden="true"></canvas>
      <img class="winter-cast" alt="" />
      <div class="winter-wish"><span>Joyeuses</span><span>Fêtes</span></div>`;
    const cast=this.intro.querySelector<HTMLImageElement>('.winter-cast')!;
    this.choices.append(div('irl-loading','Chargement de la ville…'));
    this.intro.append(this.choices);
    const date=div('irl-date'),day=div('irl-day'),time=div('irl-time');
    date.append(day,time);
    let stamp='';
    const update=()=>{
      const now=new Date(),minute=now.toLocaleTimeString('fr-FR',{hour:'2-digit',minute:'2-digit'});
      if(minute===stamp)return;
      stamp=minute;
      day.textContent=now.toLocaleDateString('fr-FR',{weekday:'long',day:'numeric',month:'long'});
      time.textContent=minute;
    };
    update();window.setInterval(update,1000);
    root.append(date,this.intro);
    this.stopWeather=winterNight(this.intro.querySelector<HTMLCanvasElement>('.winter-weather')!);
    void shoot(cast).catch(err=>console.warn("[IRL] Portrait de fête indisponible",err));
    const turn=div('overlay irl-turn');
    turn.append(icon('full'),div('irl-heading-title','Mode portrait'),div('','Tourne ton téléphone ou réduis la largeur de la fenêtre.'));
    const orientation=matchMedia('(orientation: landscape)');
    const orient=()=>{if(orientation.matches)root.append(turn);else turn.remove();};
    orientation.addEventListener('change',orient);orient();
    menuBtn.replaceChildren(icon('menu'),'Menu');
    menuBtn.className='irl-menu';
    menuBtn.onclick=()=>this.menu();
    actionBtn.replaceChildren(icon('cup'));
    actionBtn.className='irl-missions';
    actionBtn.setAttribute('aria-label','Défis et missions');
    actionBtn.onclick=()=>this.menu(true);
    this.sheet.setAttribute('role','dialog');
    this.sheet.setAttribute('aria-label','Menu du monde libre');
    this.sheet.onclick=e=>{if(e.target===this.sheet)this.close();};
    window.addEventListener('keydown',e=>{
      if(e.key==='Escape'&&this.sheet.isConnected)this.close();
      else if(e.key.toLowerCase()==='m'&&!e.repeat&&!e.ctrlKey&&!e.metaKey&&!root.querySelector('.overlay,.creator'))this.menu();
    });
  }
  launch(saved:boolean):Promise<number>{
    return new Promise(resolve=>{
      const play=(choice:number)=>{
        if(!this.intro.isConnected)return;
        void fullscreen(false).then(()=>{
          const screenMode=screen.orientation as ScreenOrientation & {lock?:(value:string)=>Promise<void>};
          return screenMode?.lock?.('portrait');
        }).catch(()=>{});
        this.stopWeather?.();
        this.intro.remove();resolve(choice);
      };
      const start=button(saved?'Reprendre la partie':'Jouer à Paris',()=>play(1),'irl-primary');
      const gps=button('Partir de ma position',()=>play(0),'irl-secondary');
      gps.prepend(icon('gps'));
      const ios=/iPhone|iPad|iPod/.test(navigator.userAgent);
      const installed=(navigator as Navigator & {standalone?:boolean}).standalone || matchMedia('(display-mode: standalone)').matches;
      this.choices.replaceChildren(start,gps,div('irl-tip',ios&&!installed?'Pour jouer sans la barre Safari, touche Partager puis Sur l’écran d’accueil.':'Touche la carte pour y aller, ou pose le doigt et glisse dans la direction voulue.'));
      start.focus({preventScroll:true});
    });
  }
  private close(){this.sheet.remove();this.hud.menuBtn.focus({preventScroll:true});}
  private menu(challenges=false){
    const d=this.district,s=d.state;
    const card=div('irl-panel');
    const header=div('irl-heading');
    const title=div('');
    title.append(div('irl-kicker','IRL   /   MONDE LIBRE'),div('irl-heading-title',challenges?'Défis et missions':'Menu'));
    const exit=button('×',()=>this.close(),'irl-exit');exit.setAttribute('aria-label','Reprendre le jeu');
    header.append(title,exit);
    const run=(fn:()=>void)=>()=>{this.close();fn();};
    card.append(header);
    if(!challenges){
      const balances=div('irl-funds');
      balances.append(div('','Espèces  '+cash(s.cash)),div('','Banque  '+cash(s.bank)));
      const grid=div('irl-grid');
      const tile=(key:Mark,label:string,caption:string,fn:()=>void)=>{
        const el=button('',fn,'irl-tile '+key);
        el.append(icon(key),div('irl-label',label),div('irl-caption',caption));grid.append(el);
      };
      tile('skin','Boutique',noelOpen()?'Noël en ville · styles de fête':'Tenues et casier',run(this.shop));
      tile('cup','Défis et missions',s.job?'Colis en cours':'Monde libre',()=>this.menu(true));
      tile('map','Quartier','Commerces et banque',run(()=>d.open('Quartier')));
      tile('bag','Sac','Objets et historique',run(()=>d.open('Sac')));
      const story=button('Passer au mode histoire',()=>{},'irl-story');
      story.prepend(icon('lock'));story.disabled=true;
      const tools=div('irl-tools');
      const expand=button(full()?'Quitter le plein écran':'Plein écran',async()=>{
        try{await fullscreen(true);this.menu();}
        catch{expand.textContent='Plein écran indisponible';}
      });
      expand.prepend(icon('full'));
      tools.append(button('Personnage',run(this.edit)),button('Position GPS',run(this.gps)),expand);
      card.append(balances,grid,story,tools,div('irl-version','IRL   /   '+this.build));
    }else{
      const job=div('irl-job');
      job.append(div('irl-kicker','MISSION   /   LIVRAISON'),div('irl-label',s.job?'Livrer à '+s.job.label:'Retirer un colis au Relais'),
        button('Me guider   ·   +'+cash(payout(s)),run(()=>d.guideJob()),'irl-primary'));
      card.append(job);
      d.challenges().forEach((c,i)=>{
        const line=div('irl-challenge'),left=div(''),completed=c.value>=c.goal,paid=!!(s.claimed&(1<<i));
        const bar=document.createElement('progress');bar.max=c.goal;bar.value=c.value;
        left.append(div('irl-label',c.title),div('irl-caption',c.task+' · '+Math.min(c.goal,c.value)+'/'+c.goal),bar);
        const collect=button(paid?'Reçu':(completed?'Recevoir ':'')+'+'+cash(c.prize),()=>{
          try{d.claim(i);this.menu(true);}catch{collect.textContent='Recharge le jeu';}
        });
        collect.disabled=paid||!completed;
        line.append(left,collect);card.append(line);
      });
      card.append(button('Retour au menu',()=>this.menu(),'irl-secondary'));
    }
    this.sheet.replaceChildren(card);
    if(!this.sheet.isConnected)this.hud.root.append(this.sheet);
    exit.focus({preventScroll:true});
  }
}
