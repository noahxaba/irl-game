import * as T from 'three';
import {MercatorCoordinate} from 'maplibre-gl';
import {shops,type District} from './economy';

// Les comptoirs sont placés en retrait du point d'entrée, face au quartier.
// Une texture par enseigne et un seul appel de dessin par kiosque.
function front(id:number){
  const shop=shops[id],tone=shop.color;
  const canvas=document.createElement('canvas');
  canvas.width=512;canvas.height=384;
  const ctx=canvas.getContext('2d')!;
  function rect(color:string,x:number,y:number,w:number,h:number){
    ctx.fillStyle=color;ctx.fillRect(x,y,w,h);
  }
  rect('#19232a',0,0,512,384);
  rect('#0b1014',0,0,512,90);
  rect(tone,0,7,512,5);
  ctx.strokeStyle=tone;ctx.lineWidth=2;ctx.lineJoin='round';
  ctx.save();ctx.translate(24,22);ctx.scale(2.2,2.2);ctx.stroke(new Path2D(shop.path));ctx.restore();
  ctx.fillStyle=tone;ctx.textAlign='center';ctx.font='900 43px sans-serif';
  ctx.fillText(shop.name.toUpperCase(),285,63,375);
  const glass=ctx.createLinearGradient(0,115,0,330);
  glass.addColorStop(0,'#7096aa');glass.addColorStop(.55,'#263944');glass.addColorStop(1,'#10171d');
  ctx.fillStyle=glass;ctx.fillRect(22,120,308,194);ctx.fillRect(354,120,136,246);
  for(const x of [30,110,190,270]){
    rect('#ffffff24',x,122,16,189);
    rect(tone,x,251,45,33);rect('#24313b',x+5,257,35,7);
    rect('#fff4ce',x,129,54,4);
  }
  rect('#0f1418',20,284,310,9);
  rect('#0c151d',24,170,304,58);
  ctx.font='bold 30px sans-serif';ctx.fillStyle='#fffae7';ctx.fillText(shop.kind.toUpperCase(),176,210,282);
  rect(tone,355,226,134,6);rect('#eee6c7',368,240,6,40);
  rect('#82878a',341,368,162,16);
  for(let i=0;i<16;i++)rect(i%2?tone:'#f2eadc',32*i,90,32,25);
  const tex=new T.CanvasTexture(canvas);tex.colorSpace=T.SRGBColorSpace;
  const geo=new T.BoxGeometry(4.2,3.15,1.9);
  const uv=geo.getAttribute('uv');
  for(let i=8;i<16;i++)uv.setXY(i,.01,.98);
  const mesh=new T.Mesh(geo,new T.MeshBasicMaterial({map:tex}));
  return mesh;
}
export class Storefronts extends T.Group{
  private models=new Map<number,T.Mesh>();
  place(area:District,ox:number,oy:number,unit:number){
    this.clear();
    const home=MercatorCoordinate.fromLngLat(area.home);
    for(const s of area.sites){
      if(this.models.get(s.shop)?.parent===this)continue;
      const mesh=this.models.get(s.shop)??front(s.shop);
      this.models.set(s.shop,mesh);
      const m=MercatorCoordinate.fromLngLat(s);
      const a=Math.atan2(home.x-m.x,home.y-m.y);
      mesh.rotation.y=a;
      mesh.position.set((m.x-ox)/unit-2.1*Math.sin(a),1.58,(m.y-oy)/unit-2.1*Math.cos(a));
      this.add(mesh);
    }
  }
}
