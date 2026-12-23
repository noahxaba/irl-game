import {sourceFeatures} from './tileStore';
import type {Map as CityMap} from 'maplibre-gl';
import {offsetMeters,distanceMeters,type LngLat} from '../core/geo';
import type {RoadNetwork} from './roads';
import {shops,type District,type Site} from './economy';

// Les emplacements sont calculés une seule fois après le placement du joueur.
// On teste différents axes de promenade puis on privilégie les voies proches.
function place(home:LngLat,roads:RoadNetwork,sites:Site[],ids:number[]){
  const phase=Math.random()*Math.PI*2;
  const candidates:{p:LngLat;angle:number;r:number;cost:number}[]=[];
  for(let i=0;i<32;i++){
    const angle=phase+i*Math.PI/16;
    const dx=Math.sin(angle),dy=Math.cos(angle);
    let prev=home;
    for(let r=1;r<=90;r++){
      const p=offsetMeters(home,dx*r,dy*r);
      if(distanceMeters(roads.constrain(prev,p),p)>.1)break;
      prev=p;
      if(r===8 || (r>=18 && r%6===0)){
        const road=roads.nearestStreet(p,24);
        candidates.push({p,r,angle,cost:road?Math.min(18,distanceMeters(p,road)):18});
      }
    }
  }
  for(const shop of ids){
    const r=[8,36,60,78,42,54][shop];
    const angle=shop>=4?(shop===4?1:-1)*Math.PI/2:phase+shop*2.4;
    let best=Infinity,point:LngLat|undefined;
    for(const c of candidates){
      if(shop===0 && c.r>9)continue;
      if(sites.some(s=>distanceMeters(c.p,s)<23))continue;
      const score=Math.abs(r-c.r)+c.cost+7*(1-Math.cos(c.angle-angle));
      if(score<best){point=c.p;best=score;}
    }
    // Dans une rue sinueuse, chercher aussi autour du virage.
    if(!point){
      for(let i=0;i<32;i++){
        const a=angle+i*Math.PI/16;
        const p=offsetMeters(home,Math.sin(a)*r,Math.cos(a)*r);
        const street=roads.nearestStreet(p);
        if(street && distanceMeters(home,street)<=r+2 && sites.every(s=>distanceMeters(street,s)>22)){
          point=street;break;
        }
      }
    }
    // Si les rues sont saturées, privilégier un point accessible même plus proche.
    if(!point&&shop>=4){
      let gap=0;
      for(const c of candidates){
        const d=Math.min(c.r,...sites.map(s=>distanceMeters(s,c.p)));
        if(d>gap){point=c.p;gap=d;}
      }
    }
    sites.push({...point??offsetMeters(home,r*Math.sin(angle),r*Math.cos(angle)),shop,label:shops[shop].name});
  }
}

// Migration locale à la première visite, sans déplacer les anciens points ni les colis.
export function addStores(area:District,spawn:LngLat,roads:RoadNetwork):District{
  const missing=[4,5].filter(id=>!area.sites.some(s=>s.shop===id));
  if(!missing.length)return area;
  const sites=area.sites.slice();
  place(spawn,roads,sites,missing);
  return {...area,sites};
}

export function plan(home:LngLat,map:CityMap,roads:RoadNetwork):District{
  const sites:Site[]=[];
  place(home,roads,sites,[0,1,2,3,4,5]);
  // Des commerces locaux complètent les quatre adresses fictives quand la carte les renseigne.
  const extras:Site[]=[];
  for(const f of sourceFeatures(map,'poi')){
    if(f.geometry.type!=='Point'||!f.properties?.name)continue;
    const type=String(f.properties.subclass||f.properties.class);
    const shop=['supermarket','convenience','greengrocer'].includes(type)?0:
      ['cafe','coffee_shop'].includes(type)?2:type==='bank'?3:-1;
    if(shop<0)continue;
    const [lng,lat]=f.geometry.coordinates;
    const label=String(f.properties.name).slice(0,32);
    if(distanceMeters(home,{lng,lat})>260)continue;
    const street=roads.nearestStreet({lng,lat},32);
    if(street && distanceMeters(street,{lng,lat})<24)extras.push({...street,shop,label});
  }
  extras.sort((a,b)=>distanceMeters(home,a)-distanceMeters(home,b));
  for(const e of extras){
    if(sites.length>=10)break;
    if(sites.every(s=>distanceMeters(e,s)>28&&s.label!==e.label))sites.push(e);
  }
  return {home:{...home},sites};
}
