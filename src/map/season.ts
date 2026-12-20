import * as THREE from 'three';

const smooth=(a:number,b:number,x:number)=>{
  const t=Math.max(0,Math.min(1,(x-a)/(b-a)));
  return t*t*(3-2*t);
};

// NOAA solar position approximation. All clock arithmetic in UTC, longitude east positive.
// https://gml.noaa.gov/grad/solcalc/solareqns.PDF
export function daylight(date:Date,lat:number,lng:number){
  const year=date.getUTCFullYear(), start=Date.UTC(year,0,1);
  const phase=2*Math.PI*(date.getTime()-start-43200000)/(Date.UTC(year+1,0,1)-start);
  const {sin,cos,PI}=Math;
  const eq=229.18*(.000075+.001868*cos(phase)-.032077*sin(phase)-.014615*cos(2*phase)-.040849*sin(2*phase));
  const decl=.006918-.399912*cos(phase)+.070257*sin(phase)-.006758*cos(2*phase)
    +.000907*sin(2*phase)-.002697*cos(3*phase)+.00148*sin(3*phase);
  const minutes=date.getUTCHours()*60+date.getUTCMinutes()+date.getUTCSeconds()/60;
  const hour=(minutes+eq+4*lng-720)*PI/720, phi=lat*PI/180;
  const height=sin(phi)*sin(decl)+cos(phi)*cos(decl)*cos(hour);
  const night=1-smooth(-.15,.06,height);
  const gold=smooth(-.14,.015,height)*(1-smooth(.015,.28,height));
  const winter=date.getMonth()===11 || (date.getMonth()===0 && date.getDate()<=5);
  return {night,gold,winter};
}

// One point cloud drawn in city coordinates. Only the uniforms change as the player moves.
function snowfall(){
  const geometry=new THREE.BufferGeometry();
  const data=new Float32Array(3600*3);
  let seed=217;
  for(let i=0;i<data.length;i++){
    seed=(Math.imul(seed,1664525)+1013904223)>>>0;
    data[i]=seed/4294967296;
  }
  geometry.setAttribute('position',new THREE.BufferAttribute(data,3));
  const material=new THREE.ShaderMaterial({
    transparent:true,depthWrite:false,
    uniforms:{clock:{value:0},center:{value:new THREE.Vector2()},density:{value:0},ratio:{value:1}},
    vertexShader:`
      uniform float clock,density,ratio;
      uniform vec2 center;
      varying float strength;
      void main(){
        float phase=position.x*37.+position.z*18.;
        float size=fract(position.z*143.);
        float y=mod(position.y*26.-clock*(.73+.78*size),26.);
        vec2 drift=vec2(.34*clock+.45*sin(clock*.81+phase),.38*cos(clock*.65+phase));
        vec2 d=mod(position.xz*44.+drift-center+22.,44.)-22.;
        gl_Position=projectionMatrix*modelViewMatrix*vec4(center.x+d.x,y,center.y+d.y,1.);
        float nearFlake=1.-smoothstep(3.,21.,length(d));
        gl_PointSize=ratio*(1.15+size*2.7)*(1.+.8*smoothstep(7.,19.,y)*nearFlake);
        strength=density*nearFlake*smoothstep(.0,.8,y)*(1.-smoothstep(19.,26.,y))*(.48+.5*size);
      }`,
    fragmentShader:`
      varying float strength;
      void main(){
        vec2 d=2.*gl_PointCoord-1.;
        gl_FragColor=vec4(.91,.97,1.,strength*(1.-smoothstep(.06,1.,dot(d,d))));
      }`
  });
  const flakes=new THREE.Points(geometry,material);
  flakes.frustumCulled=false;
  flakes.renderOrder=12;
  return flakes;
}

export class Season {
  readonly sky=new THREE.HemisphereLight();
  readonly sun=new THREE.DirectionalLight();
  private readonly flakes=snowfall();
  private readonly reduced=matchMedia('(prefers-reduced-motion: reduce)');
  private last=-Infinity;
  // Optional lighting preview only. Never alter the save, HUD clock or mission timers.
  private readonly preview=new URLSearchParams(location.search).get('lumiere');
  private readonly blue=new THREE.Color(0x7294e2);
  private readonly amber=new THREE.Color(0xff9254);
  readonly night={value:0};
  readonly snow={value:0};
  readonly pool=new THREE.ShaderMaterial({
    transparent:true,depthWrite:false,blending:THREE.AdditiveBlending,
    uniforms:{night:this.night},
    vertexShader:`
      varying vec2 coord;
      void main(){
        coord=uv-.5;
        gl_Position=projectionMatrix*modelViewMatrix*instanceMatrix*vec4(position,1.);
      }`,
    fragmentShader:`
      varying vec2 coord;
      uniform float night;
      void main(){
        float intensity=1.-smoothstep(.0,.25,dot(coord,coord));
        gl_FragColor=vec4(1.,.61,.26,.38*night*intensity*intensity);
      }`
  });
  constructor(scene:THREE.Scene){
    this.sun.position.set(-40,60,30);
    scene.add(this.sky,this.sun,this.flakes);
  }
  refresh(now:number,lat:number,lng:number,canvas:HTMLCanvasElement){
    if(now-this.last>=1000){
      this.last=now;
      this.flakes.material.uniforms.ratio.value=Math.min(2,canvas.width/Math.max(1,canvas.clientWidth));
      const sky=daylight(new Date(),lat,lng);
      const winter=sky.winter;
      const night=this.preview==='jour'?0:this.preview==='nuit'?1:this.preview==='soir' ? .38:sky.night;
      const gold=this.preview==='soir'?1:this.preview==='jour'||this.preview==='nuit'?0:sky.gold;
      this.night.value=night;
      this.snow.value=winter?1:0;
      this.sky.color.setHex(0xd3e7ff).lerp(this.blue,night);
      this.sky.groundColor.setHex(winter?0xc1cfdd:0x9caec0).lerp(this.blue,night*.6);
      this.sky.intensity=1.85-1.32*night;
      this.sun.color.setHex(winter?0xffefda:0xffe1b5).lerp(this.amber,gold).lerp(this.blue,night);
      this.sun.intensity=2.8-2.37*night-.48*gold;
      this.pool.visible=night>.01;
    }
  }
  update(now:number,x:number,z:number,zoom:number){
    const flakes=this.flakes;
    flakes.visible=this.snow.value>0 && zoom>17 && !this.reduced.matches;
    if(!flakes.visible)return;
    const u=flakes.material.uniforms,t=now*.001;
    u.clock.value=t;
    u.center.value.set(x,z);

    u.density.value=smooth(17,19.5,zoom)*(.70+.19*Math.sin(t*.078)+.1*Math.cos(t*.17));
  }
}
