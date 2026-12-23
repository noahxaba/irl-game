import {stamp,shopMarks} from './ink';
import {Radar} from './radar';
import type {Map as CityMap} from 'maplibre-gl';
import {bearingDeg,distanceMeters,type LngLat} from '../core/geo';
import type {RoadNetwork} from './roads';
import {preview} from './showroom';
import {plan,addStores} from './quarter';
import {shops,catalog,items,skins,range,key,restore,fresh,transact,payout,type Action,type Save,type District,type Look} from './economy';
import './district.css';

const money=(n:number)=>'$'+n.toLocaleString('fr-FR');
function el<T extends keyof HTMLElementTagNameMap>(tag:T,cls='',text=''){
  const e=document.createElement(tag);e.className=cls;e.textContent=text;return e;
}
function button(label:string,click:()=>void,cls='dq-row'){
  const b=el('button',cls,label);b.onclick=click;return b;
}
type Page='Quartier'|'Skins'|'Casier'|'Sac';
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
  constructor(private map:CityMap,private roads:RoadNetwork,private hud:HTMLElement,
      private read:()=>Look,private wear:(look:Look)=>void){
    try{
      this.raw=localStorage.getItem(key);
      this.data=restore(this.raw);
    }catch{this.warning='Sauvegarde inaccessible. Achats suspendus.';}
    this.wallet.setAttribute('aria-label','Argent et quartier');
    this.wallet.append(stamp('cash'),this.amount);
    this.radar=new Radar(map,hud,i=>{
      const site=this.area.sites[i];
      if(!site||hud.querySelector('.overlay,.creator'))return;
      if(distanceMeters(this.pos,site)<=range)this.show(i);
      else this.target=i;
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
  private start(){
    const old=this.data.areas.filter(a=>distanceMeters(a.home,this.pos)<1200)
      .sort((a,b)=>distanceMeters(a.home,this.pos)-distanceMeters(b.home,this.pos))[0];
    const area=old?addStores(old,this.pos,this.roads):plan(this.pos,this.map,this.roads);
    if(area!==old){
      try{this.commit({...this.data,areas:[area,...this.data.areas.filter(a=>a!==old)]});}
      catch{this.warning='Impossible de sauvegarder. Achats suspendus.';}
    }
    this.area=area;
    this.pins.forEach(pin=>pin.remove());
    this.pins=area.sites.map((s,i)=>{
      const pin=button('',()=>{if(distanceMeters(this.pos,s)<=range)this.show(i);else this.target=i;},'dq-pin');
      pin.setAttribute('aria-label',s.label);
      pin.style.setProperty('--tone',shops[s.shop].color);
      pin.append(stamp(shopMarks[s.shop]));
      if(s.shop>=4){
        pin.dataset.kind=String(s.shop);
        pin.append(el('span','store-sign',s.label));
        pin.setAttribute('aria-label',s.label+' · '+shops[s.shop].kind);
      }
      this.layer.prepend(pin);return pin;
    });
    this.target=this.data.job?area.sites.findIndex(t=>distanceMeters(t,this.data.job!)<1):-1;
  }
  tick(p:LngLat,paused:boolean,driving=false){
    const jump=distanceMeters(p,this.pos)>1200||(!this.data.job&&this.area.sites.length>0&&distanceMeters(p,this.area.home)>=1200);
    this.pos=p;
    this.progress(p,paused||driving);
    if(jump){this.area={home:p,sites:[]};this.target=-1;this.pins.forEach(pin=>pin.remove());}
    if(paused){this.layer.hidden=true;return;}
    this.layer.hidden=false;
    if(this.panel.isConnected)return;
    const now=performance.now();
    if(now-this.last<40)return;
    this.last=now;
    if(!this.area.sites.length&&this.roads.ready&&!this.hud.querySelector('.overlay,.creator'))this.start();
    const amount=money(this.data.cash);
    if(this.amount.textContent!==amount)this.amount.textContent=amount;
    this.radar.update(p,this.area.sites,this.target);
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
      pin.hidden=d<4||d>300||Math.min(x,innerWidth-x)<(site.shop>=4?37:23)||h<Math.max(220,innerHeight*.29)+(site.shop>=4?22:0)||h>innerHeight-100||
        (x>innerWidth-85&&h<innerHeight*.48)||used.some(q=>Math.hypot(x-q.x,h-q.y)<(q.sign||site.shop>=4?67:46));
      if(!pin.hidden){
        used.push({x,y:h,sign:site.shop>=4});
        pin.style.transform='translate('+Math.round(x-18)+'px,'+Math.round(h-18)+'px)';
        pin.classList.toggle('chosen',this.target===i);
      }
    }
    this.prompt.hidden=this.near<0;
    if(this.near>=0)this.prompt.textContent='Entrer · '+sites[this.near].label;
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
    for(const name of ['Quartier','Skins','Casier','Sac'] as Page[])
      tabs.append(button(name,()=>this.show(name),page===name?'active':''));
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
        this.show(a.type==='skin'?'Casier':page,text,a.type==='purchase'?a.id:-1);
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
    const guide=(i:number)=>{this.target=i;close();};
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
      note('Choisis une adresse pour afficher sa direction. Accès à moins de 10 m.');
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
    }else if(page==='Skins'||page==='Casier'){
      const equip=(look:Look,original=false)=>{
        try{
          if(!s.original){
            const {outfit,topColor,pantsColor,shoesColor,jacketColor,jacket}=this.read();
            this.commit({...s,original:{outfit,topColor,pantsColor,shoesColor,jacketColor,jacket}});
          }
          this.wear(look);this.show('Casier',original?'Tenue initiale restaurée':'Tenue équipée');
        }catch(e){this.show(page,(e as Error).message);}
      };
      if(page==='Casier'&&s.original)row('Tenue initiale','Restaurer',()=>equip(s.original!,true));
      if(page==='Casier'&&!s.owned.length)note('Achète une tenue dans Skins pour la retrouver ici.');
      const grid=el('div','dq-grid');card.append(grid);
      skins.forEach(({name,price,look},id)=>{
        const owned=s.owned.includes(id);
        if(page==='Casier'&&!owned)return;
        const current=this.read();
        const active=owned&&current.topColor===look.topColor&&current.pantsColor===look.pantsColor&&current.outfit===look.outfit;
        const b=button('',()=>owned?equip(look):act({type:'skin',id}),'dq-look');
        b.disabled=active||(!owned&&price>s.cash);
        b.style.setProperty('--tone',look.topColor);
        const art=el('div');
        const shirt=look.outfit==='chemise';
        art.innerHTML='<svg viewBox="0 0 100 104"><path fill="'+look.pantsColor+'" d="M29 47h42l-3 49H54l-4-34-4 34H32Z"/><path fill="'+look.shoesColor+'" d="M31 94h15v7H24q0-5 7-7m38 0H54v7h22q0-5-7-7"/><path fill="'+look.topColor+'" d="'+(shirt?'M39 4 20 11 8 33l13 6 8-11-3 26h48l-3-26 8 11 13-6-12-22-19-7Q50 17 39 4':'M39 4h-7q3 19-6 21v29h48V25Q65 23 68 4h-7q-11 20-22 0')+'"/><path fill="#fff" opacity=".3" d="'+(shirt?'M37 4l13 7 13-7-5 12-7-4v41h-2V12l-7 4Z':'M33 8l3 38h-5Z')+'"/></svg>';
        b.append(art,el('strong','',name),el('small','',active?'Équipée':owned?'Équiper':'Acheter · '+money(price)));
        grid.append(b);
      });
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

