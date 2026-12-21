import type { Map as MlMap } from 'maplibre-gl';
import { daylight } from './season';

export class Atmosphere {
  private next = 0;
  private last = '';
  private readonly preview = new URLSearchParams(location.search).get('lumiere');

  update(map:MlMap, lat:number, lng:number) {
    const now = performance.now();
    if (now < this.next) return;
    this.next = now + 2000;
    if (!map.isStyleLoaded()) return;
    const sun = daylight(new Date(), lat, lng);
    const night = this.preview==='jour' ? 0 : this.preview==='nuit' ? 1 :
      this.preview==='soir' ? .38 : sun.night;
    const gold = this.preview==='soir' ? 1 :
      this.preview==='jour' || this.preview==='nuit' ? 0 : sun.gold;

    // Avoid invalidating the map style while moving within a single light level.
    const key = Math.round(night*128)+'/'+Math.round(gold*96);
    if (this.last === key) return;
    const colour = (day:number, evening:number, dark:number) => {
      const channel = (shift:number) => {
        const a = day >> shift & 255, b = evening >> shift & 255, c = dark >> shift & 255;
        return Math.round((a+(b-a)*gold)*(1-night)+c*night);
      };
      return 'rgb('+channel(16)+','+channel(8)+','+channel(0)+')';
    };
    map.setSky({
      'sky-color':colour(0x539ac8,0x765787,0x07132d),
      'horizon-color':colour(0xe4f0ef,0xffbb82,0x344770),
      'fog-color':colour(0xc5d7e2,0xe5ac98,0x233555),
      'sky-horizon-blend':.64,'horizon-fog-blend':.66,'fog-ground-blend':.4
    });
    this.last = key;
  }
}
