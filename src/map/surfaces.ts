import type {Map as CityMap} from 'maplibre-gl';

// Petites textures répétables, calculées une seule fois, sans ressources distantes.
function texture(rgb:number[], grain:number, paving=false): ImageData {
  const size=128;
  const image=new ImageData(size,size);
  let seed=812;
  const rand=()=> (seed=(Math.imul(seed,1664525)+1013904223)>>>0)/4294967296;
  for(let y=0;y<size;y++) for(let x=0;x<size;x++){
    const row=y>>5, u=(x+32*(row%2))%128;
    const seam=paving && (u%64===0 || y%32===0);
    const rim=paving && (u%64===1 || y%32===1);
    const tone=grain*(rand()+rand()-1)+(paving? Math.sin(row*7+(u>>6)*4)*4 : 0);
    const k=4*(x+y*size);
    for(let i=0;i<3;i++) image.data[k+i]=rgb[i]+tone+(seam?-27:rim?12:0);
    image.data[k+3]=255;
  }
  return image;
}
export function installSurfaces(map:CityMap):void {
  map.addImage('irl-pierre',texture([207,195,174],10,true));
  map.addImage('irl-bitume',texture([74,82,91],20));
  map.addImage('irl-granit',texture([180,177,167],11,true));
  map.setPaintProperty('pedestrian-areas','fill-pattern','irl-pierre');
  map.setPaintProperty('roads','line-pattern','irl-bitume');
  map.setPaintProperty('sidewalks','line-pattern','irl-granit');
  map.setPaintProperty('street-names','text-opacity',['interpolate',['linear'],['zoom'],17,1,19,0]);
}