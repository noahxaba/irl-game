import type {Hud} from '../ui/hud';
import {payout} from './economy';
import type {DistrictUI} from './district';
import {skyline} from './skyline';
import './lobby.css';

const euro=(n:number)=>n.toLocaleString('fr-FR')+' €';
function button(text:string,fn:()=>void,cls=''){
  const b=document.createElement('button');b.textContent=text;b.onclick=fn;b.className=cls;return b;
}
function div(cls:string,text=''){
  const e=document.createElement('div');e.className=cls;e.textContent=text;return e;
}
const glyphs={
  skin:'M8 3l-6 4 3 5 2-1v10h10V11l2 1 3-5-6-4a4 4 0 0 1-8 0Z',
  map:'M2 5l7-3 6 3 7-3v17l-7 3-6-3-7 3ZM9 2v17m6-14v17',
  cup:'M6 3h12v6a6 6 0 1 1-12 0ZM6 5H2q0 7 5 7m11-7h4q0 7-5 7M12 15v6m-5 0h10',
  bag:'M4 8h16l1 13H3ZM8 10V6a4 4 0 0 1 8 0v4',
  lock:'M5 10h14v11H5ZM8 10V7a4 4 0 0 1 8 0v3m-4 5v2',
  menu:'M3 5h18M3 12h18M3 19h18',
  gps:'M12 22S4 14 4 10a8 8 0 0 1 16 0q0 4-8 12ZM9 10a3 3 0 1 0 6 0 3 3 0 1 0-6 0',
  full:'M3 9V3h6m6 0h6v6m0 6v6h-6m-6 0H3v-6'
};
function icon(key:keyof typeof glyphs){
  const wrap=div('irl-glyph');
  wrap.innerHTML='<svg aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="'+glyphs[key]+'"/></svg>';
  return wrap;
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
    this.intro.innerHTML=skyline()+
      '<div class="irl-brand"><span>MONDE LIBRE</span><h1>IRL</h1></div>';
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
        void fullscreen(false).catch(()=>{});
        this.intro.remove();resolve(choice);
      };
      const start=button(saved?'Reprendre la partie':'Jouer à Paris',()=>play(1),'irl-primary');
      const gps=button('Partir de ma position',()=>play(0),'irl-secondary');
      gps.prepend(icon('gps'));
      this.choices.replaceChildren(start,gps,div('irl-tip','À gauche, déplace-toi. À droite, oriente la caméra.'));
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
      balances.append(div('','Espèces  '+euro(s.cash)),div('','Banque  '+euro(s.bank)));
      const grid=div('irl-grid');
      const tile=(key:keyof typeof glyphs,label:string,caption:string,fn:()=>void)=>{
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
        button('Me guider   ·   +'+euro(payout(s)),run(()=>d.guideJob()),'irl-primary'));
      card.append(job);
      d.challenges().forEach((c,i)=>{
        const line=div('irl-challenge'),left=div(''),completed=c.value>=c.goal,paid=!!(s.claimed&(1<<i));
        const bar=document.createElement('progress');bar.max=c.goal;bar.value=c.value;
        left.append(div('irl-label',c.title),div('irl-caption',c.task+' · '+Math.min(c.goal,c.value)+'/'+c.goal),bar);
        const collect=button(paid?'Reçu':(completed?'Recevoir ':'')+'+'+euro(c.prize),()=>{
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
