import {featureNear,sourceFeatures,tileStore} from './tileStore';
import type {Map as CityMap} from 'maplibre-gl';
import {distanceMeters,type LngLat} from '../core/geo';
import type {Site} from './economy';
import {shopMarks,stamp} from './ink';

const span=800, density=1.5;
const widths:Record<string,number>={primary:13,trunk:16,motorway:17,secondary:11,tertiary:9,minor:7,service:4,path:2,track:2};
const clamp=(v:number,a:number,b:number)=>Math.min(b,Math.max(a,v));

export class Radar{
  private panel=document.createElement('div');
  private canvas=document.createElement('canvas');
  private base=document.createElement('canvas');
  private pins:HTMLButtonElement[]=[];
  private arrow=document.createElement('div');
  private origin:LngLat|null=null;
  private overview:LngLat|null=null;
  private dirty=true;
  private built=-Infinity;
  private last='';
  private ratio=1;
  constructor(private map:CityMap,root:HTMLElement,private select:(n:number)=>void){
    this.panel.className='irl-radar';
    this.panel.setAttribute('aria-label','Carte du quartier');
    this.panel.setAttribute('role','region');
    this.arrow.className='radar-arrow';
    this.panel.append(this.canvas,this.arrow);
    root.append(this.panel);
    this.base.width=this.base.height=span*density;
    this.map.on('sourcedata',e=>{if(!tileStore()?.active && e.sourceId==='osm' && e.isSourceLoaded)this.dirty=true;});
    tileStore()?.onTile(()=>{this.dirty=true;});
    // Charger la vue du dessus pendant l'affiche, avant la première image de suivi.
    // Les tuiles derrière le joueur n'appartiennent plus à la vue 3D après le zoom.
    this.map.jumpTo({zoom:16.5,pitch:0});
    this.map.once('load',()=>{
      const center=this.map.getCenter();
      if(sourceFeatures(this.map,'transportation').length){
        this.overview={lng:center.lng,lat:center.lat};
        this.bake(this.overview);
      }
    });
    this.panel.hidden=true;
  }
  private bake(p:LngLat){
    const c=this.base.getContext('2d')!;
    this.origin={...p};
    this.ratio=Math.cos(p.lat*Math.PI/180)*111320;
    const project=([lng,lat]:number[])=>[(lng-p.lng)*this.ratio,(p.lat-lat)*111320] as const;
    c.setTransform(density,0,0,density,span,span);
    c.fillStyle='#d5d4ce';c.fillRect(-400,-400,800,800);
    const features=(sourceLayer:string)=>sourceFeatures(this.map,sourceLayer).filter(f=>featureNear(f,p,680));
    const path=(pts:number[][],dest:Path2D)=>{
      if(!pts.length)return;
      dest.moveTo(...project(pts[0]));
      for(let i=1;i<pts.length;i++)dest.lineTo(...project(pts[i]));
    };
    for(const [layer,color] of [['park','#b5ce68'],['water','#86bddb'],['building','#bdbebb']]){
      c.fillStyle=color;
      for(const f of features(layer)){
        const g=f.geometry;
        const polys=g.type==='Polygon'?[g.coordinates]:g.type==='MultiPolygon'?g.coordinates:[];
        for(const poly of polys){
          const ring=poly[0];if(!ring?.length)continue;
          if(layer==='building'&&project(ring[0]).some(n=>Math.abs(n)>475))continue;
          const area=new Path2D();
          for(const pts of poly){path(pts,area);area.closePath();}
          c.fill(area,'evenodd');
        }
      }
    }
    const lines=new Map<number,Path2D>();
    for(const f of features('transportation')){
      const w=widths[f.properties?.class];if(!w||f.properties?.brunnel==='tunnel')continue;
      const g=f.geometry;
      if(!lines.has(w))lines.set(w,new Path2D());
      for(const pts of g.type==='LineString'?[g.coordinates]:g.type==='MultiLineString'?g.coordinates:[])path(pts,lines.get(w)!);
    }
    c.lineCap=c.lineJoin='round';
    for(const border of [true,false])for(const [w,line] of [...lines].sort(([a],[b])=>a-b)){
      c.lineWidth=w+(border?1.6:0);
      c.strokeStyle=border?'#b8b7b0':w>=11?'#fff5b9':'#fff';
      c.stroke(line);
    }
    c.textAlign='center';c.font='bold 10px sans-serif';c.lineWidth=2.4;c.strokeStyle='#fffc';c.fillStyle='#434446';
    const used:{x:number;y:number}[]=[];
    for(const f of features('transportation_name')){
      const name=String(f.properties?.name||'').toUpperCase();
      if(!name||name.length>32)continue;
      const g=f.geometry;
      for(const pts of g.type==='LineString'?[g.coordinates]:g.type==='MultiLineString'?g.coordinates:[]){
        if(pts.length<2)continue;
        const a=project(pts[0]),b=project(pts[pts.length-1]);
        const x=(a[0]+b[0])/2,y=(a[1]+b[1])/2;
        if(Math.hypot(x,y)>420||Math.hypot(b[0]-a[0],b[1]-a[1])<55||used.some(q=>Math.hypot(x-q.x,y-q.y)<96))continue;
        used.push({x,y});c.save();c.translate(x,y);
        const angle=Math.atan2(b[1]-a[1],b[0]-a[0]);
        c.rotate(Math.abs(angle)>Math.PI/2?angle+Math.PI:angle);
        c.strokeText(name,0,3,118);c.fillText(name,0,3,118);c.restore();
      }
    }
    this.last='';this.built=performance.now();this.dirty=false;
  }
  update(p:LngLat,sites:Site[],target:number){
    if(this.panel.hidden)this.panel.hidden=false;
    const w=this.panel.clientWidth,h=this.panel.clientHeight;
    if(!w||!h)return;
    const elapsed=performance.now()-this.built;
    if(this.overview&&distanceMeters(this.overview,p)>105)this.overview=null;
    if(!this.overview&&(!this.origin||distanceMeters(this.origin,p)>100||(this.dirty&&elapsed>3500)))this.bake(p);
    const z=Math.min(w/295,h/168),dx=(p.lng-this.origin!.lng)*this.ratio,dy=(this.origin!.lat-p.lat)*111320;
    const dpr=Math.min(devicePixelRatio,2);
    const signature=[w,h,Math.round(dx*4),Math.round(dy*4),target,sites[0]?.lat,sites.length,dpr].join('/');
    this.arrow.style.transform='translate(-50%,-50%) rotate('+this.map.getBearing()+'deg)';
    if(signature===this.last)return;
    this.last=signature;
    if(this.canvas.width!==Math.round(w*dpr)||this.canvas.height!==Math.round(h*dpr)){
      this.canvas.width=Math.round(w*dpr);this.canvas.height=Math.round(h*dpr);
    }
    const ctx=this.canvas.getContext('2d')!;
    ctx.setTransform(dpr,0,0,dpr,0,0);
    ctx.fillStyle='#d5d4ce';ctx.fillRect(0,0,w,h);
    ctx.drawImage(this.base,w/2-(span/2+dx)*z,h/2-(span/2+dy)*z,span*z,span*z);
    const point=(s:Site)=>({x:w/2+(s.lng-p.lng)*this.ratio*z,y:h/2+(p.lat-s.lat)*111320*z});
    if(sites[target]){
      const {x,y}=point(sites[target]);
      ctx.beginPath();ctx.moveTo(w/2,h/2);ctx.lineTo(x,y);ctx.strokeStyle='#b54269';ctx.lineWidth=3;ctx.setLineDash([6,4]);ctx.stroke();
    }
    while(this.pins.length>sites.length)this.pins.pop()?.remove();
    const used=[{x:w/2,y:h/2},{x:9,y:9}];
    const indexes=sites.map((_,i)=>i).sort((a,b)=>a===target?-1:b===target?1:Number(sites[b].shop>=4)-Number(sites[a].shop>=4)||a-b);
    for(const i of indexes){
      const site=sites[i],v=point(site);
      if(!this.pins[i]){
        const pin=document.createElement('button');this.pins[i]=pin;
        pin.onclick=()=>this.select(i);this.panel.append(pin);
      }
      const pin=this.pins[i];
      pin.hidden=i!==target&&!(site.shop>=4&&distanceMeters(p,site)<120)&&(v.x<0||v.x>w||v.y<0||v.y>h);
      if(pin.hidden)continue;
      const label=site.label+' · '+Math.round(distanceMeters(p,site))+' m';
      pin.setAttribute('aria-label',label);pin.title=label;
      if(pin.dataset.kind!==String(site.shop)){pin.dataset.kind=String(site.shop);pin.replaceChildren(stamp(shopMarks[site.shop]));}
      pin.classList.toggle('selected',i===target);
      let x=0,y=0;
      for(let j=0;j<100;j++){
        const r=j?8+Math.ceil(j/12)*8:0;
        x=clamp(v.x+r*Math.cos(j*2.4),13,w-13);y=clamp(v.y+r*Math.sin(j*2.4),13,h-13);
        if(used.every(q=>Math.hypot(x-q.x,y-q.y)>23))break;
      }
      if(Math.hypot(v.x-x,v.y-y)>9){
        ctx.beginPath();ctx.moveTo(v.x,v.y);ctx.lineTo(x,y);ctx.setLineDash([]);ctx.lineWidth=1;ctx.strokeStyle='#121413';ctx.stroke();
      }
      used.push({x,y});pin.style.transform='translate('+Math.round(x-11)+'px,'+Math.round(y-11)+'px)';
    }
  }
}
