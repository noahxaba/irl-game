import * as THREE from 'three';
import type {Map as CityMap} from 'maplibre-gl';
import {paintGround,type GroundPlan,type Lines} from './groundPainter';

export function installSurfaces(map:CityMap):void {
  // Conserver les noms au-dessus du sol en vue carte.
  map.once('render',()=>{map.moveLayer('street-names');});
  map.setPaintProperty('street-names','text-opacity',['interpolate',['linear'],['zoom'],17,1,19,0]);
}

type Pt = [number,number];
const SIZE = 3072;
const SPAN = 768; // mètres Mercator, soit ~505 m à Paris
const PERIOD = 16;

// Rouge : grain. Vert : joints, chanfrein et variation par dalle.
// Les mipmaps sont générées après la combinaison des motifs, avant l'échantillonnage.
function materials() {
  const size=512;
  const data=new Uint8Array(size*size*4);
  let seed=812;
  const random=()=> (seed=(Math.imul(seed,1664525)+1013904223)>>>0)/4294967296;
  const stone=Array.from({length:128},()=>34*(random()-.5));
  // Noise at two physical scales. Wrap the lattice at the texture boundary.
  const cells=Array.from({length:256},()=>random());
  const sample=(x:number,y:number)=>cells[(x&15)+16*(y&15)];
  const smooth=(t:number)=>t*t*(3-2*t);
  function wear(u:number,v:number){
    const i=Math.floor(u),j=Math.floor(v),a=smooth(u-i),b=smooth(v-j);
    return (1-b)*((1-a)*sample(i,j)+a*sample(i+1,j))+
      b*((1-a)*sample(i,j+1)+a*sample(i+1,j+1));
  }
  for(let y=0;y<size;y++) for(let x=0;x<size;x++){
    const row=y>>5, u=(x+32*(row%2))%size;
    const seam=Math.min(u%64,y%32);
    const k=4*(y*size+x);
    data[k]=Math.round(128+118*(random()+random()-1));
    data[k+1]=Math.round(128+stone[row*8+(u>>6)]+(seam===0?-108:seam===1?-42:seam===2?55:0));
    data[k+2]=Math.round(255*(.72*wear(x/32,y/32)+.28*wear(x/8,y/8)));
    data[k+3]=255;
  }
  const tex=new THREE.DataTexture(data,size,size);
  tex.wrapS=tex.wrapT=THREE.RepeatWrapping;
  tex.generateMipmaps=true;
  tex.minFilter=THREE.LinearMipmapLinearFilter;
  tex.magFilter=THREE.LinearFilter;
  tex.anisotropy=4;
  tex.needsUpdate=true;
  return tex;
}

// Atlas opaque du quartier. Couleur, limites et grain suivent la même projection.
export class GroundDetail {
  private canvas=document.createElement('canvas');
  private mask:THREE.Texture<HTMLCanvasElement|ImageBitmap>;
  /** Plan du prochain atlas, rempli pendant la reconstruction du quartier puis peint d'un coup. */
  private plan:GroundPlan=emptyPlan();
  private paths=new Map<number,Lines>();
  private ways=new Map<number,Lines>();
  /** Cadrage du prochain atlas : appliqué au maillage seulement quand sa texture est prête. */
  private next={dx:0,dz:0,width:1};
  private bitmap:ImageBitmap|null=null;
  private painter:Worker|null=null;
  private painted=new Map<number,(image:ImageBitmap|null)=>void>();
  private request=0;
  readonly mesh:THREE.Mesh<THREE.PlaneGeometry, THREE.ShaderMaterial>;
  constructor(){
    this.canvas.width=this.canvas.height=SIZE;
    // L'atlas se peint dans un fil séparé quand le navigateur le permet (OffscreenCanvas).
    if(typeof OffscreenCanvas!=='undefined'){
      try{
        this.painter=new Worker(new URL('./groundWorker.ts',import.meta.url),{type:'module'});
        this.painter.onmessage=(e:MessageEvent<{id:number;image?:ImageBitmap;error?:string}>)=>{
          const done=this.painted.get(e.data.id);
          this.painted.delete(e.data.id);
          if(e.data.error){
            console.warn('[IRL] Atlas du sol peint sur la page.',e.data.error);
            this.painter?.terminate();
            this.painter=null;
          }
          done?.(e.data.image ?? null);
        };
      }catch{
        this.painter=null;
      }
    }
    this.mask=new THREE.CanvasTexture(this.canvas);
    this.mask.flipY=false;
    this.mask.anisotropy=4;
    this.mask.minFilter=THREE.LinearMipmapLinearFilter;
    const mat=new THREE.ShaderMaterial({
      depthTest:false,depthWrite:false,side:THREE.DoubleSide,
      blending:THREE.CustomBlending,blendSrc:THREE.SrcAlphaFactor,blendDst:THREE.OneMinusSrcAlphaFactor,
      // Le canvas partagé reste opaque, même au fond d'un joint sombre.
      blendSrcAlpha:THREE.ZeroFactor,blendDstAlpha:THREE.OneFactor,
      uniforms:{maskMap:{value:this.mask},grainMap:{value:materials()},repeats:{value:SPAN/PERIOD}},
      vertexShader:`
        varying vec2 ground;
        void main(){
          ground=vec2(uv.x,1.0-uv.y);
          gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.0);
        }`,
      fragmentShader:`
        varying vec2 ground;
        uniform sampler2D maskMap,grainMap;
        uniform float repeats,uNight,uSnow;
        void main(){
          vec2 uvWorld=ground*repeats;
          vec4 atlas=texture2D(maskMap,ground);
          vec3 surface=atlas.rgb;
          // La pierre est chaude, le bitume bleu gris. L'eau reste sans joints.
          float pavement=smoothstep(.042,.10,surface.r-surface.b)
                       *smoothstep(.002,.035,surface.r-surface.g);
          float asphalt=smoothstep(.012,.045,surface.b-surface.r)
                       *(1.-smoothstep(.12,.22,surface.b-surface.r));
          vec3 mineral=texture2D(grainMap,uvWorld).rgb-.5;
          float joint=mineral.g;
          float fine=texture2D(grainMap,uvWorld*2.0).r-.5;
          float coarse=texture2D(grainMap,uvWorld*.5).r-.5;
          float grain=.19*fine+.095*coarse;
          // Filtrage continu par les mipmaps, sans seuil de zoom.
          float detail=grain*(.30+.58*asphalt)+joint*.26*pavement;
          detail+=mineral.b*(.087*asphalt+.031*pavement);
          detail+=mineral.r*.07*asphalt;
          vec2 edge=min(ground,1.0-ground);
          float fade=smoothstep(.0,.10,min(edge.x,edge.y));
          // Warm stone and green parks collect snow, water and roads stay open.
          float grass=smoothstep(.02,.095,surface.g-max(surface.r,surface.b));
          float cover=max(grass,pavement*(.72+.25*mineral.b));
          float shade=clamp(surface.g*1.21,.38,1.);
          vec3 bank=vec3(.89,.94,1.)*shade;
          surface=mix(surface,bank,uSnow*cover);
          surface*=1.-uSnow*.13*asphalt;
          vec3 tint=mix(vec3(1.),vec3(.34,.48,.67),uNight);
          gl_FragColor=vec4((surface+vec3(detail))*tint,fade*atlas.a);
        }`
    });
    this.mesh=new THREE.Mesh(new THREE.PlaneGeometry(1,1).rotateX(-Math.PI/2),mat);
    // Mélanger une seule fois au fond MapLibre avant les objets opaques, sans toucher à la profondeur.
    this.mesh.renderOrder=-1000;
    this.mesh.frustumCulled=false;
  }

  begin(worldX:number,worldZ:number,scale:number){
    const snap=(v:number)=>Math.round(v/32)*32;
    const dx=(snap(worldX)-worldX)/scale,dz=(snap(worldZ)-worldZ)/scale;
    const width=SPAN/scale, pixels=SIZE/width;
    this.next={dx,dz,width};
    this.plan=emptyPlan();
    this.plan.transform=[pixels,0,0,pixels,SIZE/2-dx*pixels,SIZE/2-dz*pixels];
    this.paths.clear();
    this.ways.clear();
  }
  terrain(rings:Pt[][],color:string){
    const flat:Lines=[];
    for(const ring of rings)if(ring.length>=3)pushLine(flat,ring);
    if(flat.length)this.plan.terrains.push({color,rings:flat});
  }
  path(points:Pt[],width:number){
    if(points.length<2)return;
    let lines=this.paths.get(width);
    if(!lines){lines=[];this.paths.set(width,lines);this.plan.paths.push({width,lines});}
    pushLine(lines,points);
  }
  road(points:Pt[],half:number){
    let lines=this.ways.get(half);
    if(!lines){lines=[];this.ways.set(half,lines);this.plan.ways.push({half,lines});}
    pushLine(lines,points);
  }
  plaza(rings:Pt[][]){
    for(const points of rings)if(points.length>=3)pushLine(this.plan.plazas,points);
  }
  // Projection au sol selon la direction du soleil (-40,60,30).
  castWall(points:Pt[],height:number){
    const h=Math.min(height,50), dx=h*2/3, dz=-h*.5;
    const limit=this.next.width*.51+50;
    const {feet,shadows}=this.plan;
    for(let i=0;i<points.length;i++){
      let [x,z]=points[i], [u,v]=points[(i+1)%points.length];
      if(Math.min(Math.abs(x),Math.abs(u))>limit || Math.min(Math.abs(z),Math.abs(v))>limit)continue;
      // Toutes les faces ont la même orientation pour que leur union ne s'annule pas.
      if((u-x)*dz-(v-z)*dx<0){[x,u]=[u,x];[z,v]=[v,z];}
      feet.push(x,z,u,v);
      shadows.push(x,z,u,v,u+dx,v+dz,x+dx,z+dz);
    }
  }
  // Six-metre posts project along the same (-40,60,30) sun as the buildings.
  lampShadow(x:number,z:number,scale:number,ax:number,az:number){
    if(Math.max(Math.abs(x),Math.abs(z))>this.next.width*.5+9)return;
    const a=x+4*scale, b=z-3*scale;
    this.plan.poles.push(x,z,a,b,a+1.3*ax,b+1.3*az);
  }
  shade(x:number,z:number,r:number){
    const limit=this.next.width*.51;
    if(Math.abs(x)<limit && Math.abs(z)<limit)this.plan.shades.push(x,z,r);
  }
  /** Zones où les données sont chargées (rectangles en mètres locaux), ou null pour tout garder. */
  finish(coverage:number[]|null){
    this.plan.coverage=coverage;
  }
  /**
   * Peint l'atlas et en rend une copie figée. Dans le fil de dessin, le jeu ne s'arrête pas pendant
   * que les rues se peignent ; sinon on peint ici puis le navigateur prépare la copie.
   */
  async snapshot():Promise<ImageBitmap|HTMLCanvasElement>{
    if(this.painter){
      const id=++this.request;
      const image=await new Promise<ImageBitmap|null>(done=>{
        this.painted.set(id,done);
        this.painter!.postMessage({id,plan:this.plan});
      });
      if(image)return image;
    }
    paintGround(this.canvas.getContext('2d',{alpha:true})!,this.plan);
    if(typeof createImageBitmap!=='function')return this.canvas;
    try{
      return await createImageBitmap(this.canvas,{premultiplyAlpha:'none',colorSpaceConversion:'none',imageOrientation:'none'});
    }catch{
      return this.canvas;
    }
  }
  /** Montre le nouvel atlas et son cadrage, d'un seul coup. */
  apply(image:ImageBitmap|HTMLCanvasElement){
    const {dx,dz,width}=this.next;
    this.mesh.position.set(dx,0,dz);
    this.mesh.scale.set(width,1,width);
    this.mask.image=image;
    this.mask.needsUpdate=true;
    // L'ancienne copie est déjà sur le GPU.
    this.bitmap?.close();
    this.bitmap=image instanceof HTMLCanvasElement ? null : image;
  }
}
function emptyPlan():GroundPlan{
  return {size:SIZE,transform:[1,0,0,1,0,0],terrains:[],paths:[],ways:[],plazas:[],feet:[],shadows:[],poles:[],shades:[],coverage:null};
}
function pushLine(out:Lines,points:Pt[]){
  out.push(points.length);
  for(const [x,z] of points)out.push(x,z);
}
