type Sample = {x:number; z:number; dx:number; dz:number};
type Hits = (x:number,z:number,radius:number)=>boolean;
type RandomAt = (x:number,z:number,salt:number)=>number;
export type Car = Sample & {paint:number; shape:number};
export const capacity = 72;

// Roads are sampled in metres, with positive z pointing south.
export function bays(out:Car[], length:number, half:number, at:(d:number)=>Sample,
                     random:RandomAt, blocked:Hits, crossing:Hits, oneWay:number) {
  if (half<5 || half>7 || length<28) return;
  for(let d=14; d<=length-14; d+=8) {
    const p=at(d);
    if(p.x*p.x+p.z*p.z>280**2) continue;
    const a=at(d-3), b=at(d+3);
    if(a.dx*b.dx+a.dz*b.dz<.985 || Math.abs(p.dx*p.dx+p.dz*p.dz-1)>.01) continue;
    for(const side of [1,-1]) {
      const x=p.x-p.dz*side*(half-1.22), z=p.z+p.dx*side*(half-1.22);
      if(random(x,z,171)>.43) continue;
      const dir=oneWay||side;
      const dx=dir*p.dx,dz=dir*p.dz;
      // Check the entire body. Test the pavement outside our own carriageway
      // against the network to reject unmarked intersecting streets.
      if([-1.55,0,1.55].some(t=>
        blocked(x+dx*t,z+dz*t,1.28) ||
        crossing(x+dx*t-p.dz*side*1.95,z+dz*t+p.dx*side*1.95,.35))) continue;
      out.push({x,z,dx,dz,paint:random(x,z,172),shape:Math.floor(random(x,z,173)*3)});
    }
  }
}

export function selectCars(candidates:Car[]) {
  const cars:Car[]=[];
  candidates.sort((a,b)=>(a.x*a.x+a.z*a.z)-(b.x*b.x+b.z*b.z) || a.x-b.x || a.z-b.z);
  for(const car of candidates){
    if(cars.some(c=>(car.x-c.x)**2+(car.z-c.z)**2<5.5**2)) continue;
    cars.push(car);
    if(cars.length===capacity) break;
  }
  return cars;
}

export function carPosts(cars:Car[]){
  return cars.flatMap(c=>[-1.32,-.44,.44,1.32].map(t=>({
    x:c.x+c.dx*t,z:c.z+c.dz*t,radius:1.13
  })));
}
