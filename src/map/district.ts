import {stamp,shopMarks} from './ink';
import {Radar} from './radar';
import type {Map as CityMap} from 'maplibre-gl';
import {bearingDeg,distanceMeters,type LngLat} from '../core/geo';
import type {RoadNetwork} from './roads';
import {preview} from './showroom';
import {plan,addStores} from './quarter';
import {shops,catalog,items,range,key,restore,fresh,transact,payout,type Action,type Save,type District,type Look} from './economy';
import './district.css';

const money=(n:number)=>'$'+n.toLocaleString('fr-FR');
function el<T extends keyof HTMLElementTagNameMap>(tag:T,cls='',text=''){
  const e=document.createElement(tag);e.className=cls;e.textContent=text;return e;
}
function button(label:string,click:()=>void,cls='dq-row'){
  const b=el('button',cls,label);b.onclick=click;return b;
}
type Page='Quartier'|'Sac';
export class DistrictUI{
  private data:Save=fresh();
  private raw:string|null=null;
  private warning='';
  private area:District={home:{lat:0,lng:0},sites:[]};
  private pos=this.area.home;
  private target=-1;
  private near=-1;
  private last=-Infinity;
  private walked=0;
  private previous:LngLat|null=null;
  get state():Readonly<Save>{return this.data;}
  open(page:Page){this.show(page);}
  /** Ouvre la boutique (onglet du panneau du quartier). */
  onShop:(()=>void)|null=null;
  /** Achat dans la boutique : enregistré tout de suite, ou une erreur en clair. */
  buy(id:string):string{
    const next=structuredClone(this.data);
    const text=transact(next,{type:'skin',id},this.area,-1,this.pos);
    this.commit(next);
    return text;
  }
  /** Reprend l'apparence d'avant les anciennes tenues de couleur (personnage dessin animé). */
  takeOriginal():Look|null{
    const look=this.data.original;
    if(look)this.commit({...this.data,original:null});
    return look;
  }
  guideJob(){
    const job=this.data.job;
    const i=job?this.area.sites.findIndex(t=>distanceMeters(t,job)<1):1;
    const site=this.area.sites[i];
    if(!site){this.show('Quartier');return;}
    if(distanceMeters(this.pos,site)<=range)this.show(i);
    else this.target=i;
  }
  challenges(){
    const s=this.data;
    return [
      {title:'Premier contrat',task:'Terminer une livraison',goal:1,value:s.jobs,prize:75},
      {title:'Tour du quartier',task:'Visiter les quatre commerces de départ',goal:4,value:[1,2,4,8].filter(n=>s.visited&n).length,prize:120},
      {title:'En balade',task:'Parcourir 500 m à pied',goal:500,value:s.meters,prize:100},
      {title:'Coursier confirmé',task:'Terminer cinq livraisons',goal:5,value:s.jobs,prize:250}
    ];
  }
  claim(i:number){
    const c=this.challenges()[i],s=this.data;
    if(!c||s.claimed&(1<<i)||c.value<c.goal)return;
    this.commit({...s,claimed:s.claimed|(1<<i),cash:s.cash+c.prize,
      log:[c.title+' · +'+money(c.prize),...s.log].slice(0,12)});
  }
  private progress(p:LngLat,paused:boolean){
    const step=this.previous?distanceMeters(this.previous,p):0;
    this.previous=paused?null:{...p};
    if(this.warning||paused)return;
    if(step>0&&step<1.6)this.walked+=step;
    const visited=this.area.sites.slice(0,4).reduce((mask,t,i)=>
      distanceMeters(t,p)<=range?mask|(1<<i):mask,this.data.visited);
    if(visited===this.data.visited && this.walked<10 && (this.walked<1||step>0))return;
    const whole=Math.floor(this.walked);
    try{
      this.commit({...this.data,meters:this.data.meters+whole,visited});
      this.walked-=whole;
    }catch{this.warning='Sauvegarde interrompue. Recharge la partie.';}
  }
  private panel=el('div','overlay dq-overlay');
  private layer=el('div','dq-layer');
  private wallet=button('',()=>this.show('Quartier'),'dq-wallet');
  private radar:Radar;
  private amount=el('span');
  private prompt=button('',()=>this.show(this.near),'dq-enter');
  private guide=button('',()=>this.show('Quartier'),'dq-guide');
  private arrow=el('span','','↑');
  private direction=el('span');
  private pins:HTMLButtonElement[]=[];
  constructor(private map:CityMap,private roads:RoadNetwork,private hud:HTMLElement){
    try{
      this.raw=localStorage.getItem(key);
      this.data=restore(this.raw);
    }catch{this.warning='Sauvegarde inaccessible. Achats suspendus.';}
    this.wallet.setAttribute('aria-label','Argent et quartier');
    this.wallet.append(stamp('cash'),this.amount);
    this.radar=new Radar(map,hud,i=>{
      const site=this.area.sites[i];
      if(!site||hud.querySelector('.overlay,.creator'))return;
      this.select(i);
    });
    this.guide.append(this.arrow,this.direction);
    this.layer.hidden=true;
    this.layer.append(this.wallet,this.prompt,this.guide);
    hud.append(this.layer);
    this.panel.onclick=e=>{if(e.target===this.panel)this.dismiss();};
    window.addEventListener('keydown',e=>{
      if(e.key==='Escape'&&this.panel.isConnected)this.dismiss();
    });
  }
  private commit(next:Save){
    if(this.warning)throw Error(this.warning);
    if(localStorage.getItem(key)!==this.raw)throw Error('Partie modifiée ailleurs. Recharge le jeu.');
    const raw=JSON.stringify(next);
    localStorage.setItem(key,raw);
    this.raw=raw;this.data=next;
  }
  onDistrict?:(area:District)=>void;
  navigate?:(site?:LngLat)=>void;
  private waitingSince=0;
  private select(i:number){
    const site=this.area.sites[i];
    if(site&&distanceMeters(this.pos,site)<=range){this.show(i);return;}
    this.target=i;
    this.navigate?.(site);
  }
  private start(){
    const old=this.data.areas.filter(a=>distanceMeters(a.home,this.pos)<230)
      .sort((a,b)=>distanceMeters(a.home,this.pos)-distanceMeters(b.home,this.pos))[0];
    const area=old?addStores(old,this.pos,this.roads):plan(this.pos,this.map,this.roads);
    if(area!==old){
      try{this.commit({...this.data,areas:[area,...this.data.areas.filter(a=>a!==old)]});}
      catch{this.warning='Impossible de sauvegarder. Achats suspendus.';}
    }
    this.area=area;
    this.waitingSince=0;
    this.onDistrict?.(area);
    this.pins.forEach(pin=>pin.remove());
    this.pins=area.sites.map((s,i)=>{
      const pin=button('',()=>this.select(i),'dq-pin');
      pin.setAttribute('aria-label',s.label);
      pin.style.setProperty('--tone',shops[s.shop].color);
      pin.append(stamp(shopMarks[s.shop]));
      if(shops[s.shop].name===s.label){
        pin.dataset.kind=String(s.shop);
        pin.append(el('span','store-sign',s.label));
        pin.setAttribute('aria-label',s.label+' · '+shops[s.shop].kind);
      }
      this.layer.prepend(pin);return pin;
    });
    this.target=this.data.job?area.sites.findIndex(t=>distanceMeters(t,this.data.job!)<1):-1;
  }
  tick(p:LngLat,paused:boolean,driving=false){
    const jump=distanceMeters(p,this.pos)>1200||(!this.data.job&&this.area.sites.length>0&&distanceMeters(p,this.area.home)>=250);
    this.pos=p;
    this.progress(p,paused||driving);
    if(jump){this.area={home:p,sites:[]};this.target=-1;this.pins.forEach(pin=>pin.remove());}
    if(paused){this.layer.hidden=true;return;}
    this.layer.hidden=false;
    if(this.panel.isConnected)return;
    const now=performance.now();
    if(now-this.last<60)return;
    this.last=now;
    if(!this.area.sites.length&&!this.hud.querySelector('.overlay,.creator')){
      this.waitingSince ||= now;
      if(this.roads.ready||now-this.waitingSince>2200||this.data.areas.some(a=>distanceMeters(a.home,p)<230))this.start();
    }
    const amount=money(this.data.cash);
    if(this.amount.textContent!==amount)this.amount.textContent=amount;
    if(this.area.sites.length)this.radar.update(p,this.area.sites,this.target);
    this.near=-1;
    const used:{x:number;y:number;sign:boolean}[]=[];
    const sites=this.area.sites;
    const indexes=sites.map((_,i)=>i).sort((a,b)=>a===this.target?-1:b===this.target?1:
      distanceMeters(p,sites[a])-distanceMeters(p,sites[b]));
    for(const i of indexes){
      const site=sites[i],pin=this.pins[i],d=distanceMeters(p,site);
      if(d<=range&&this.near<0)this.near=i;
      const {x,y}=this.map.project([site.lng,site.lat]);
      const h=y-36;
      pin.hidden=d<2||d>230||Math.min(x,innerWidth-x)<40||h<Math.max(150,innerHeight*.20)||h>innerHeight-100||
        (x>innerWidth-85&&h<innerHeight*.48)||used.some(q=>Math.hypot(x-q.x,h-q.y)<(q.sign||site.shop>=4?67:46));
      if(!pin.hidden){
        used.push({x,y:h,sign:site.shop>=4});
        pin.style.transform='translate('+Math.round(x-18)+'px,'+Math.round(h-18)+'px)';
        pin.classList.toggle('chosen',this.target===i);
      }
    }
    this.prompt.hidden=this.near<0;
    if(this.near>=0){
      const label='Entrer · '+sites[this.near].label;
      if(this.prompt.textContent!==label)this.prompt.textContent=label;
    }
    const dest=sites[this.target];
    this.guide.hidden=!dest||this.near===this.target;
    if(dest){
      this.direction.textContent=dest.label+' · '+Math.ceil(distanceMeters(p,dest))+' m';
      this.arrow.style.transform='rotate('+(bearingDeg(p,dest)-this.map.getBearing())+'deg)';
    }
  }
  drive?:(item:typeof catalog[number])=>void;
  private release?:()=>void;
  private dismiss(){
    this.release?.();this.release=undefined;
    this.panel.remove();
  }
  private show(page:Page|number,message='',selected=-1){
    this.release?.();this.release=undefined;
    const s=this.data;
    const card=el('section','dq-card');
    const site=typeof page==='number'?this.area.sites[page]:null;
    const title=site?site.label:String(page);
    const close=()=>{this.dismiss();this.last=-Infinity;};
    const head=el('div','dq-head');
    const exit=button('×',close,'dq-close');exit.setAttribute('aria-label','Fermer');
    head.append(el('h2','',title),exit);
    const tabs=el('div','dq-tabs');
    for(const name of ['Quartier','Sac'] as Page[])
      tabs.append(button(name,()=>this.show(name),page===name?'active':''));
    tabs.append(button('Boutique',()=>{close();this.onShop?.();},''));
    card.append(head,el('div','dq-balance','Espèces '+money(s.cash)+'   ·   Banque '+money(s.bank)),tabs);
    const note=(t:string)=>card.append(el('p','',t));
    if(message||this.warning)card.append(el('div','dq-notice',this.warning||message));
    const act=(a:Action)=>{
      try{
        const next=structuredClone(s);
        const text=transact(next,a,this.area,typeof page==='number'?page:-1,this.pos);
        this.commit(next);
        if(a.type==='take'){
          this.target=this.area.sites.findIndex(t=>distanceMeters(t,next.job!)<1);
          close();return;
        }
        if(a.type==='deliver'||a.type==='cancel')this.target=-1;
        this.show(page,text,a.type==='purchase'?a.id:-1);
      }catch(e){this.show(page,(e as Error).message);}
    };
    const row=(label:string,right:string,click:()=>void,disabled=false)=>{
      const b=button(label,click);b.append(el('b','',right));b.disabled=disabled;card.append(b);return b;
    };
    const display=(list:typeof catalog,buy:boolean)=>{
      let cursor=Math.max(0,list.findIndex(x=>x.id===selected));
      const stage=el('div','store-stage'),nav=el('div','store-nav');
      const info=el('strong'),slot=el('div');
      const paint=()=>{
        this.release?.();
        const item=list[cursor],owned=s.gear.includes(item.id);
        stage.style.setProperty('--tone',shops[item.shop].color);
        this.release=preview(stage,item);
        info.textContent=item.name+' · '+(cursor+1)+' / '+list.length;
        slot.replaceChildren(el('p','',item.kind+' · Glisse pour tourner'));
        if(buy){
          const b=button(owned?'Dans le sac':s.cash<item.price?'Espèces insuffisantes':'Acheter',()=>act({type:'purchase',id:item.id}));
          b.append(el('b','',money(item.price)));
          b.disabled=owned||s.cash<item.price||!!this.warning;
          slot.append(b);
        }
        if(owned&&item.shop===5&&this.drive){
          slot.append(button('Conduire · '+item.name,()=>{close();this.drive?.(item);},'dq-row drive-start'));
        }
      };
      const turn=(d:number)=>{cursor=(cursor+d+list.length)%list.length;paint();};
      const prev=button('‹',()=>turn(-1),'store-step'),next=button('›',()=>turn(1),'store-step');
      prev.setAttribute('aria-label','Modèle précédent');next.setAttribute('aria-label','Modèle suivant');
      if(list.length>1)nav.append(prev,info,next);else nav.append(info);
      card.append(stage,nav,slot);paint();
    };
    const guide=(i:number)=>{close();this.select(i);};
    if(page==='Quartier'){
      if(s.job){
        const index=this.area.sites.findIndex(t=>distanceMeters(t,s.job!)<1);
        row('Colis pour '+s.job.label,'+'+money(payout(s)),()=>guide(index),index<0);
        row('Annuler le contrat','×',()=>act({type:'cancel'}));
      }else note('Passe au Relais pour gagner $150 par livraison.');
      if(this.target>=0)row('Arrêter le guidage','×',()=>guide(-1));
      if(!this.area.sites.length)row('Recherche des rues du quartier…','Actualiser',close);
      this.area.sites.forEach((t,i)=>{
        const d=distanceMeters(this.pos,t);
        const b=row(t.label+' · '+shops[t.shop].kind,d<=range?'Entrer':Math.ceil(d)+' m  ›',()=>d<=range?this.show(i):guide(i));
        const icon=stamp(shopMarks[t.shop]);b.prepend(icon);
      });
      note('À pied, touche une adresse pour y aller. Accès à moins de 10 m.');
    }else if(page==='Sac'){
      note(s.jobs+' livraison(s) effectuée(s) · Prime actuelle +'+money(payout(s)-150));
      if(s.job)note('Colis à remettre à '+s.job.label);
      if(!s.gear.length&&!s.bag.some(Boolean))note('Ton sac est vide. Passe à l’épicerie ou au café.');
      s.bag.forEach((n,id)=>{if(n)row(items[id].name+' × '+n,id===2?'Équipé':s.boost?'Bonus actif':'Utiliser +'+money(items[id].bonus),
        ()=>act({type:'use',id}),id===2||!!s.boost);});
      if(s.gear.length){
        card.append(el('h3','','Mes armes et véhicules'));
        display(catalog.filter(x=>s.gear.includes(x.id)),false);
      }
      if(s.log.length)card.append(el('h3','','Dernières opérations'));
      s.log.slice(0,6).forEach(line=>note(line.replace(/(\d+) €/g,(_,n)=>'$'+n)));
    }else if(site&&typeof page==='number'){
      const here=distanceMeters(this.pos,site)<=range;
      note(shops[site.shop].kind+(page>=4&&site.shop<4?' · Adresse réelle, offres fictives':''));
      if(!here)row('Me guider',Math.ceil(distanceMeters(this.pos,site))+' m',()=>guide(page));
      if(s.job&&distanceMeters(s.job,site)<1)row('Remettre le colis','+'+money(payout(s)),()=>act({type:'deliver'}),!here);
      if(site.shop===1){
        note(s.job?'Colis en cours pour '+s.job.label:'Retire un colis et remets-le en main propre au commerce indiqué.');
        row('Prendre un colis','+'+money(payout(s)),()=>act({type:'take'}),!here||!!s.job);
      }else if(site.shop>=4){
        if(here){
          display(catalog.filter(x=>x.shop===site.shop),true);
          note(site.shop===4?'Collection 3D · Tir à venir.':'Retrouve tes véhicules dans Menu → Sac.');
        }
      }else if(site.shop===3){
        for(const n of [50,200])row('Déposer',money(n),()=>act({type:'bank',deposit:n}),!here||s.cash<n);
        for(const n of [50,200])row('Retirer',money(n),()=>act({type:'bank',deposit:-n}),!here||s.bank<n);
      }else{
        note('Utilise un encas dans le sac pour augmenter la prochaine prime. Le sac isotherme ajoute $25 à chaque livraison.');
        items.forEach((item,id)=>{
          if(item.shop===site.shop)row(item.name+'  ·  +'+money(item.bonus),id===2&&s.bag[id]?'Équipé':money(item.price),()=>act({type:'buy',id}),!here||s.cash<item.price||!!(id===2&&s.bag[id]));
        });
      }
    }
    this.panel.replaceChildren(card);
    if(!this.panel.isConnected)this.hud.append(this.panel);
    this.panel.setAttribute('role','dialog');this.panel.setAttribute('aria-label',title);
    exit.focus({preventScroll:true});
  }
}

