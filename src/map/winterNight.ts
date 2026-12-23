// Coordinates are relative to the background artwork, including its overscan.
export function winterNight(canvas:HTMLCanvasElement){
  const ctx=canvas.getContext('2d');
  if(!ctx)return;
  const reduced=matchMedia('(prefers-reduced-motion: reduce)');
  const flakes=Array.from({length:138},()=>{
    const depth=1/(1+Math.random()*4);
    return {x:Math.random(),y:Math.random(),depth,phase:Math.random()*6.28};
  });
  let w=0,h=0,last=0,frame=0,time=0;
  function paint(c:CanvasRenderingContext2D){
    c.clearRect(0,0,w,h);
    // Paris beacon, rotating through the haze behind the actors.
    const x=w*.815,y=h*.302;
    const sweep=Math.sin(time*.54);
    const length=w*(sweep>0?.29:.46)*Math.abs(sweep);
    c.save();
    c.translate(x,y);
    c.scale(sweep>0?1:-1,1);
    c.rotate(-.16-.09*Math.cos(time*.54));
    const beam=c.createLinearGradient(0,0,Math.max(1,length),0);
    beam.addColorStop(0,'rgba(255,235,172,.56)');
    beam.addColorStop(1,'rgba(175,223,255,0)');
    c.fillStyle=beam;
    c.beginPath(); c.moveTo(0,0); c.lineTo(length,-length*.07);c.lineTo(length,length*.07);c.fill();
    c.restore();
    for(const [u,v] of [[.815,.302],[.803,.388],[.843,.395],[.033,.32],[.062,.375],[.026,.46],[.078,.417],[.88,.43]]){
      const size=2+7*(.5+.5*Math.cos(time*2.7+u*100+v*60));
      const glow=c.createRadialGradient(w*u,h*v,0,w*u,h*v,size);
      glow.addColorStop(0,'#fffad4');glow.addColorStop(1,'#ffd36600');
      c.fillStyle=glow;c.fillRect(w*u-size,h*v-size,size*2,size*2);
    }
    for(const f of flakes){
      const z=f.depth;
      const a=f.phase+time*(.54+z);
      const px=((f.x+time*.052*z+Math.sin(a)*.045+1)%1)*(w+12)-6;
      const py=((f.y+time*(.027+.15*z))%1)*(h+12)-6;
      c.globalAlpha=.35+z*.44+.15*Math.sin(a);
      c.fillStyle=z>.78?'#d9f4ffa8':'#f3fcff';
      c.beginPath();c.arc(px,py,.34+2.7*z*z,0,Math.PI*2);c.fill();
    }
    c.globalAlpha=1;
  }
  function tick(now:number){
    if(!canvas.isConnected){observer.disconnect();return;}
    if(!reduced.matches && now-last>=1000/30-1){
      time+=Math.min(.08,(now-last)/1000);
      last=now;paint(ctx!);
    }
    if(!reduced.matches)frame=requestAnimationFrame(tick);
  }
  function restart(){
    cancelAnimationFrame(frame);
    const app=matchMedia('(display-mode: standalone), (display-mode: fullscreen)').matches;
    const inset=app && innerHeight>innerWidth ? Math.max(0,Math.min(64,screen.height-innerHeight)) : 0;
    canvas.parentElement?.style.setProperty('--cap',inset+'px');
    w=canvas.clientWidth;h=canvas.clientHeight;
    const scale=Math.min(1.5,devicePixelRatio||1);
    canvas.width=Math.ceil(w*scale);canvas.height=Math.ceil(h*scale);
    ctx!.setTransform(scale,0,0,scale,0,0);
    paint(ctx!);tick(performance.now());
  }
  const observer=new ResizeObserver(restart);
  observer.observe(canvas);
  reduced.addEventListener('change',restart);
  return ()=>{
    observer.disconnect();cancelAnimationFrame(frame);
    reduced.removeEventListener('change',restart);
  };
}
