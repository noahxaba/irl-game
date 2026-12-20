import type {Map as CityMap} from 'maplibre-gl';

export type Seat = {x:number; z:number; angle:number};
type Sector = {x:number; y:number; unit:number; seats:Seat[]};
const sectors = new WeakMap<CityMap,Sector>();
export function setStreetSpace(map:CityMap,sector:Sector){sectors.set(map,sector);}

// Les deux couches peuvent avoir des origines locales distinctes.
export function seatContact(map:CityMap,origin:{x:number;y:number;unit:number},px:number,pz:number,x:number,z:number){
  const area=sectors.get(map);
  if(!area)return false;
  const dx=(origin.x-area.x)/area.unit, dz=(origin.y-area.y)/area.unit;
  const s=origin.unit/area.unit;
  for(const seat of area.seats){
    const rx=dx-seat.x, rz=dz-seat.z;
    if(Math.abs(x*s+rx)>3.4 || Math.abs(z*s+rz)>3.4)continue;
    const c=Math.cos(seat.angle), t=Math.sin(seat.angle);
    const inside=(a:number,b:number)=>{
      const u=a*s+rx,v=b*s+rz;
      return Math.abs(c*u-t*v)<2.57 && Math.abs(t*u+c*v)<.84;
    };
    if(inside(x,z) && !inside(px,pz))return true;
  }
  return false;
}

type Point=[number,number];
// Grille locale des voies, pour conserver des carrefours libres.
export class StreetSpace{
  private cells=new Map<string,Array<(x:number,z:number,margin:number)=>boolean>>();
  add(points:Point[],half:number){
    for(let i=1;i<points.length;i++){
      const [x,z]=points[i-1],[u,v]=points[i];
      const dx=u-x,dz=v-z, l2=dx*dx+dz*dz;
      if(!l2)continue;
      const test=(a:number,b:number,margin:number)=>{
        const t=Math.max(0,Math.min(1,((a-x)*dx+(b-z)*dz)/l2));
        return (a-x-t*dx)**2+(b-z-t*dz)**2 < (half+margin)**2;
      };
      const d=half+4;
      for(let a=Math.floor((Math.min(x,u)-d)/24);a<=Math.floor((Math.max(x,u)+d)/24);a++)
        for(let b=Math.floor((Math.min(z,v)-d)/24);b<=Math.floor((Math.max(z,v)+d)/24);b++){
          const key=a+','+b;
          const list=this.cells.get(key);
          if(list)list.push(test);else this.cells.set(key,[test]);
        }
    }
  }
  hits(x:number,z:number,margin:number){
    return this.cells.get(Math.floor(x/24)+','+Math.floor(z/24))?.some(test=>test(x,z,margin))??false;
  }
}