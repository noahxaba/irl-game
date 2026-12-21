import {stamp as icon,type Mark} from './ink';
import type {Hud} from '../ui/hud';
import {payout} from './economy';
import type {DistrictUI} from './district';
import {skyline} from './skyline';
import {noelSeason,noelArt,garland} from './noel';
import {logo} from '../ui/logo';
import './lobby.css';
import './street.css';
import './noel.css';
import '@fontsource/pirata-one/400.css';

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
  private choices=div('irl-choices');
  constructor(private hud:Hud,private district:DistrictUI,private build:string,
      private edit:()=>void,private gps:()=>void){
    const {root,menuBtn,actionBtn}=hud;
    // Pendant les fêtes, l'affiche habituelle laisse place à l'écran titre de Noël.
    const noel=noelSeason();
    this.intro.classList.toggle('noel',noel);
    this.intro.innerHTML=(noel?noelArt()+garland():skyline())+
      '<div class="irl-brand"><span>MONDE LIBRE</span><h1>'+logo(noel)+'</h1></div>';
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
      tile('skin','Boutique','Skins et casier',run(()=>d.open('Skins')));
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
