import * as THREE from 'three';
import type {Map as CityMap} from 'maplibre-gl';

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
  private ctx:CanvasRenderingContext2D;
  private mask:THREE.CanvasTexture;
  private ways=new Map<number,Path2D>();
  private plazas=new Path2D();
  private shadows=new Path2D();
  private feet=new Path2D();
  private poles=new Path2D();
  private paths=new Map<number,Path2D>();
  private shades:number[][]=[];
  readonly mesh:THREE.Mesh<THREE.PlaneGeometry, THREE.ShaderMaterial>;
  constructor(){
    this.canvas.width=this.canvas.height=SIZE;
    this.ctx=this.canvas.getContext('2d',{alpha:true})!;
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
    this.paths.clear();
    this.ctx.resetTransform();
    this.ctx.fillStyle='#e1d1b6';
    this.ctx.fillRect(0,0,SIZE,SIZE);
    this.mesh.position.set(dx,0,dz);
    this.mesh.scale.set(width,1,width);
    this.ctx.setTransform(pixels,0,0,pixels,SIZE/2-dx*pixels,SIZE/2-dz*pixels);
    this.shades=[];
    this.ways.clear();
    this.plazas=new Path2D();
    this.shadows=new Path2D();
    this.feet=new Path2D();
    this.poles=new Path2D();
  }
  terrain(rings:Pt[][],color:string){
    const path=new Path2D();
    for(const ring of rings){
      if(ring.length<3)continue;
      path.moveTo(...ring[0]);
      for(let i=1;i<ring.length;i++)path.lineTo(...ring[i]);
      path.closePath();
    }
    this.ctx.fillStyle=color;
    this.ctx.fill(path,'evenodd');
  }
  path(points:Pt[],width:number){
    if(points.length<2)return;
    let path=this.paths.get(width);
    if(!path){path=new Path2D();this.paths.set(width,path);}
    path.moveTo(...points[0]);
    for(let i=1;i<points.length;i++)path.lineTo(...points[i]);
  }
  road(points:Pt[],half:number){
    let path=this.ways.get(half);
    if(!path){path=new Path2D();this.ways.set(half,path);}
    path.moveTo(...points[0]);
    for(let i=1;i<points.length;i++)path.lineTo(...points[i]);
  }
  plaza(rings:Pt[][]){
    for(const points of rings){
      if(points.length<3) continue;
      this.plazas.moveTo(...points[0]);
      for(let i=1;i<points.length;i++)this.plazas.lineTo(...points[i]);
      this.plazas.closePath();
    }
  }
  // Projection au sol selon la direction du soleil (-40,60,30).
  castWall(points:Pt[],height:number){
    const h=Math.min(height,50), dx=h*2/3, dz=-h*.5;
    const limit=this.mesh.scale.x*.51+50;
    for(let i=0;i<points.length;i++){
      let [x,z]=points[i], [u,v]=points[(i+1)%points.length];
      if(Math.min(Math.abs(x),Math.abs(u))>limit || Math.min(Math.abs(z),Math.abs(v))>limit)continue;
      // Toutes les faces ont la même orientation pour que leur union ne s'annule pas.
      if((u-x)*dz-(v-z)*dx<0){[x,u]=[u,x];[z,v]=[v,z];}
      this.feet.moveTo(x,z);this.feet.lineTo(u,v);
      this.shadows.moveTo(x,z); this.shadows.lineTo(u,v);
      this.shadows.lineTo(u+dx,v+dz); this.shadows.lineTo(x+dx,z+dz);
      this.shadows.closePath();
    }
  }
  // Six-metre posts project along the same (-40,60,30) sun as the buildings.
  lampShadow(x:number,z:number,scale:number,ax:number,az:number){
    if(Math.max(Math.abs(x),Math.abs(z))>this.mesh.scale.x*.5+9)return;
    const a=x+4*scale, b=z-3*scale;
    this.poles.moveTo(x,z);
    this.poles.lineTo(a,b);
    this.poles.lineTo(a+1.3*ax,b+1.3*az);
  }
  shade(x:number,z:number,r:number){
    const limit=this.mesh.scale.x*.51;
    if(Math.abs(x)<limit && Math.abs(z)<limit)this.shades.push([x,z,r]);
  }
  finish(coverage:Path2D|null){
    const c=this.ctx;
    c.lineJoin=c.lineCap='round';
    c.fillStyle=c.strokeStyle='#dbc6a9';
    c.fill(this.plazas);
    for(const [width,path] of this.paths){
      c.lineWidth=width;
      c.stroke(path);
    }
    // Une passe par matériau pour unir les carrefours avant de peindre le bitume.
    const roads=[...this.ways].sort(([a],[b])=>a-b);
    for(const [color,extra] of [['#d7c9b3',5],['#f5e2c2',1.05],['#756e65',.56],['#545f6a',0]] as const){
      for(const [half,path] of roads){
        c.strokeStyle=extra===0 && half>=5?'#465564':color;
        c.lineWidth=2*half+extra;
        c.stroke(path);
      }
    }
    c.save();
    c.strokeStyle='#1b273817';c.lineWidth=1.6;c.stroke(this.feet);
    c.strokeStyle='#16263849';c.lineWidth=.48;c.stroke(this.feet);
    c.strokeStyle='#18273c74';c.lineWidth=.21;c.stroke(this.poles);
    c.fillStyle='#142d505c';
    c.fill(this.shadows);
    for(const [x,z,r] of this.shades){
      const a=x+r*.86,b=z-r*.645;
      const gradient=c.createRadialGradient(a,b,0,a,b,r);
      gradient.addColorStop(0,'#11243e75');
      gradient.addColorStop(.58,'#14294550');
      gradient.addColorStop(1,'#19243900');
      c.fillStyle=gradient;
      c.fillRect(a-r,b-r,2*r,2*r);
      c.fillStyle='#16233865';
      c.beginPath();c.arc(x,z,.49,0,Math.PI*2);c.fill();
    }
    c.restore();
    // Laisser apparaître la carte de fond jusqu'à réception des voies du secteur voisin.
    if(coverage){
      c.save();
      c.globalCompositeOperation='destination-in';
      c.fillStyle='#fff';
      c.fill(coverage);
      c.restore();
    }
    this.mask.needsUpdate=true;
  }
}