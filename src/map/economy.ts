import type {Outfit} from '../characters/appearance';
import {distanceMeters,type LngLat} from '../core/geo';

export const shops=[
  {name:'Le Panier',kind:'Épicerie',color:'#87edbd',path:'M3 9h18l-3 11H6L3 9ZM7 9l4-6m6 6-4-6M9 13v3m6-3v3'},
  {name:'Le Relais',kind:'Livraisons',color:'#ffca70',path:'M3 7l9-5 9 5v10l-9 5-9-5V7Zm0 0 9 5 9-5m-9 5v10M8 5l9 5'},
  {name:'Moka',kind:'Café',color:'#ffa68e',path:'M4 8h13v6a6 6 0 0 1-6 6h-1a6 6 0 0 1-6-6V8Zm13 1h2a3 3 0 0 1 0 6h-2M7 3v2m5-2v2'},
  {name:'Rive',kind:'Banque',color:'#9acbff',path:'M2 9l10-6 10 6H2Zm4 3v6m6-6v6m6-6v6M3 21h18'},
  {name:'Impact',kind:'Armurerie',color:'#ff9160',path:'M2 5h20v6H11l-3 9H3l3-9H2Z'},
  {name:'Apex',kind:'Concession',color:'#65e2ed',path:'M2 18v-7l4-7h12l4 7v7H2ZM3 11h18M6 14h2m8 0h2'}
];
// Identifiants persistants, indépendants du sac de consommables et des tenues.
export const catalog=[
  {id:10,shop:4,name:'Pixel',kind:'Pistolet',price:110,paint:0xff7841,shape:0},
  {id:11,shop:4,name:'Pulse',kind:'Pistolet-mitrailleur',price:320,paint:0x52d4cf,shape:1},
  {id:12,shop:4,name:'Orion',kind:'Carabine',price:650,paint:0xffca44,shape:2},
  {id:20,shop:5,name:'Mistral',kind:'Citadine',price:370,paint:0x34ccce,shape:0},
  {id:21,shop:5,name:'Sillage',kind:'Berline',price:850,paint:0xff5338,shape:1},
  {id:22,shop:5,name:'Altitude',kind:'SUV',price:1400,paint:0xd9b16c,shape:2}
];
export const items=[
  {name:'Eau fraîche',price:3,shop:0,bonus:6},
  {name:'Sandwich',price:9,shop:0,bonus:18},
  {name:'Sac isotherme',price:240,shop:0,bonus:25},
  {name:'Expresso',price:5,shop:2,bonus:12},
  {name:'Formule du jour',price:15,shop:2,bonus:32}
];
export type Site=LngLat & {shop:number;label:string};
export type District={home:LngLat;sites:Site[]};
export type Save={gear:number[];meters:number;visited:number;claimed:number;owned:number[];original:Look|null;cash:number;bank:number;bag:number[];jobs:number;log:string[];
  areas:District[];job:Site|null;boost:number};
export const key='irl.economy.v1';
export const range=10;
export function fresh():Save{
  return {gear:[],meters:0,visited:0,claimed:0,owned:[],original:null,cash:500,bank:0,bag:items.map(()=>0),jobs:0,log:[],areas:[],job:null,boost:0};
}
export function restore(raw:string|null):Save{
  if(!raw)return fresh();
  const s:Save=JSON.parse(raw);
  for(const field of ['meters','visited','claimed'] as const){
    if(!Number.isSafeInteger(s[field])||s[field]<0)s[field]=0;
  }
  const point=(p:LngLat)=>p && Number.isFinite(p.lat)&&Number.isFinite(p.lng);
  const site=(p:Site)=>point(p)&&Number.isInteger(p.shop)&&!!shops[p.shop]&&typeof p.label==='string';
  if(!Array.isArray(s.owned)||!s.owned.every(i=>Number.isInteger(i)&&skins[i])||!Array.isArray(s.bag)||s.bag.length!==items.length||
    ![s.cash,s.bank,...s.bag,s.jobs,s.boost].every(v=>Number.isSafeInteger(v)&&v>=0)||
    !Array.isArray(s.log)||!s.log.every(x=>typeof x==='string')||
    !Array.isArray(s.areas)||!s.areas.every(a=>point(a.home)&&a.sites.length>=4&&a.sites.every(site))||
    (s.job!==null&&!site(s.job)))throw Error('Sauvegarde illisible');
  s.gear=Array.isArray(s.gear)?[...new Set(s.gear.filter(id=>catalog.some(x=>x.id===id)))]:[];
  return s;
}
/** Expérience gagnée en jouant (marche, lieux visités, livraisons, défis) et niveau qui en découle. */
export function experience(s:Save){
  let defis=0;for(let c=s.claimed;c;c&=c-1)defis++;
  const xp=Math.floor(s.meters/10)+s.visited*20+s.jobs*100+defis*150;
  // Niveau n atteint à 250·n·(n−1)/2 points : chaque niveau demande 250 points de plus que le précédent.
  let level=1;while(xp>=250*level*(level+1)/2)level++;
  const from=250*level*(level-1)/2,to=250*level*(level+1)/2;
  return {xp,level,progress:(xp-from)/(to-from)};
}
export function payout(s:Save){return 150+s.boost+(s.bag[2]?25:0);}
export type Action={type:'purchase';id:number}|{type:'skin';id:number}|{type:'buy'|'use';id:number}|{type:'bank';deposit:number}|{type:'take'|'deliver'|'cancel'};
// Une seule écriture par opération, y compris le retrait du colis et son paiement.
export function transact(s:Save,a:Action,area:District,index:number,p:LngLat):string{
  const site=area.sites[index];
  if(a.type!=='skin'&&a.type!=='use'&&a.type!=='cancel'&&(!site||distanceMeters(p,site)>range))throw Error('Approche-toi à 10 m.');
  let message='';
  switch(a.type){
    case 'purchase':{
      const item=catalog.find(x=>x.id===a.id);
      if(!item||item.shop!==site.shop||s.gear.includes(item.id))throw Error('Modèle indisponible');
      if(s.cash<item.price)throw Error('Espèces insuffisantes');
      s.cash-=item.price;s.gear.push(item.id);
      message=item.name+' · −$'+item.price+' · Ajouté au sac';break;
    }
    case 'skin':{
      const look=skins[a.id];
      if(!look||s.owned.includes(a.id))throw Error('Tenue indisponible');
      if(s.cash<look.price)throw Error('Espèces insuffisantes');
      s.cash-=look.price;s.owned.push(a.id);
      message=look.name+' · −$'+look.price;break;
    }
    case 'buy':{
      const item=items[a.id];
      if(!item||site.shop!==item.shop)throw Error('Article indisponible');
      if(a.id===2&&s.bag[2])throw Error('Sac déjà équipé');
      if(s.cash<item.price)throw Error('Espèces insuffisantes');
      s.cash-=item.price;s.bag[a.id]++;
      message=item.name+' · −$'+item.price;break;
    }
    case 'use':{
      if(!s.bag[a.id]||a.id===2||s.boost)throw Error('Bonus indisponible');
      s.bag[a.id]--;s.boost=items[a.id].bonus;
      message='Prochaine livraison · +$'+s.boost;break;
    }
    case 'bank':{
      const n=a.deposit;
      if(site.shop!==3||!Number.isSafeInteger(n)||!n||n>s.cash||-n>s.bank)throw Error('Solde insuffisant');
      s.cash-=n;s.bank+=n;
      message=(n>0?'Dépôt':'Retrait')+' · $'+Math.abs(n);break;
    }
    case 'take':{
      if(site.shop!==1||s.job)throw Error('Contrat indisponible');
      const targets=area.sites.filter(t=>t.shop!==1&&distanceMeters(site,t)>range*2);
      if(!targets.length)throw Error('Aucun destinataire');
      s.job=targets[s.jobs%targets.length];
      message='Colis pour '+s.job.label;break;
    }
    case 'cancel':
      if(!s.job)throw Error('Aucun colis');
      s.job=null;message='Contrat annulé';break;
    case 'deliver':{
      if(!s.job||distanceMeters(s.job,site)>1||distanceMeters(p,s.job)>range)throw Error('Livraison impossible');
      const pay=payout(s);
      s.cash+=pay;s.jobs++;s.job=null;s.boost=0;
      message='Livraison · +$'+pay;break;
    }
  }
  s.log=[message,...s.log].slice(0,12);
  return message;
}
export type Look={outfit:Outfit;topColor:string;pantsColor:string;shoesColor:string;jacketColor:string;jacket:boolean};
function style(name:string,price:number,outfit:Look['outfit'],top:string,bottom:string,shoes:string){
  return {name,price,look:{outfit,topColor:top,pantsColor:bottom,shoesColor:shoes,jacketColor:top,jacket:outfit==='chemise'}};
}
export const skins=[
  style('Lagune',90,'debardeur','#17bda5','#1f354f','#fff7db'),
  style('Riviera',145,'chemise','#ffe4b9','#3677aa','#bc6738'),
  style('Bitume',180,'debardeur','#333943','#131721','#e8fa62'),
  style('Grenat',260,'chemise','#a12749','#231c35','#ffdcbc'),
  style('Ultraviolet',420,'debardeur','#9557ff','#242a58','#5cffe2'),
  style('Minuit',720,'chemise','#101931','#14141b','#ffc857')
];
