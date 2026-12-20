// Affiche panoramique au format paysage et portrait, dessinée dans le repère du soleil.
export function skyline(){
  let seed=127;
  const rand=()=>((seed=Math.imul(seed,48271)>>>0)/4294967296);
  function blocks(y:number,fill:string,depth:number){
    let out='';
    for(let x=-620;x<1620;){
      const w=30+Math.round(rand()*65),h=Math.round(20+rand()*depth);
      const top=y-h;
      out+='<path fill="'+fill+'" d="M'+x+' '+y+'v-'+h+'l8-16h10v-10h6v10h'+(w-32)+'l8 16v'+h+'Z"/>';
      for(let j=x+6;j<x+w-5;j+=10)for(let k=top+4;k<y-5;k+=14)
        if(rand()<.25)out+='<rect x="'+j+'" y="'+k+'" width="4" height="7" fill="#ffcb80" opacity=".72"/>';
      x+=w-1;
    }
    return out;
  }
  let water='',clouds='',lights='';
  for(let i=0;i<200;i++){
    const x=rand()*1600-300,y=644+rand()*260;
    water+='<path stroke="'+(Math.abs(x-542)<74+rand()*105?'#ffd183':'#fb7583')+'" opacity="'+(.15+.65*rand())+'" stroke-width="'+(1+rand()*4)+'" d="M'+x+' '+y+'h'+(rand()*60+8)+'"/>';
  }
  for(let i=0;i<16;i++){
    const x=rand()*1600-320,y=rand()*330+120;
    clouds+='<path fill="#ffe1ae" opacity=".24" d="M'+x+' '+y+'l85 -9 36 2 28 -4 150 7Z"/>';
  }
  for(let x=-500;x<1500;x+=69)lights+='<use href="#quai" x="'+x+'" y="573"/>';
  return `<svg class="irl-art" aria-hidden="true" viewBox="260 0 480 1000" preserveAspectRatio="xMidYMid meet">
    <defs>
      <linearGradient id="dusk" x2="0" y2="1"><stop stop-color="#27244f"/><stop offset=".27" stop-color="#ae527c"/><stop offset=".47" stop-color="#ff8067"/><stop offset=".58" stop-color="#ffca78"/><stop offset=".66" stop-color="#d4526a"/><stop offset=".88" stop-color="#16233e"/><stop offset="1" stop-color="#091725"/></linearGradient>
      <radialGradient id="halo"><stop stop-color="#ffe794"/><stop offset="1" stop-color="#ff994c" stop-opacity="0"/></radialGradient>
      <g id="quai"><path stroke="#181932" stroke-width="2" d="M0 0v-22"/><circle cy="-23" r="3" fill="#ffe3a2"/></g>
      <pattern id="iron" width="12" height="12" patternUnits="userSpaceOnUse"><path d="M0 0l12 12M12 0L0 12" stroke="#291f3f" stroke-width="2"/></pattern>
      <g id="leg" stroke="#251e3b" stroke-width="4" fill="url(#iron)"><path d="M0 0Q-7 170-84 257h27Q-3 171 0 0Z"/></g>
      <g id="lamp"><path d="M-5 0l3-146h4L5 0M-8-155l8-12 8 12Z" fill="#101931"/><path d="M-6-154h12l-3 14h-6Z" fill="#ffdd91"/><circle cy="-147" r="37" fill="url(#halo)" opacity=".55"/></g>
    </defs>
    <rect x="-1000" width="3000" height="1000" fill="url(#dusk)"/>
    <circle cx="542" cy="480" r="270" fill="url(#halo)"/><circle cx="542" cy="480" r="107" fill="#ffebaa"/>
    ${clouds}
    <path d="M-800 504L-50 463 200 505 600 521 920 470 1900 506V610H-800Z" fill="#b55066"/>
    ${blocks(582,'#934161',68)}
    <g transform="translate(633 312)">
      <use href="#leg"/><use href="#leg" transform="scale(-1 1)"/>
      <path d="M0-29V3M-9 7H9M-21 124H21M-46 197H46M-59 234Q0 171 59 234" stroke="#261e3a" stroke-width="7" fill="none"/>
      <path d="M-6 10L0-27 6 10 14 120H-14Z" fill="#261e3a"/>
    </g>
    ${blocks(616,'#483055',61)}
    <path d="M-800 612H1900V1000H-800Z" fill="#36294b" opacity=".45"/>
    ${water}
    <path d="M-800 573H1800V648H776Q718 541 660 648H639Q555 528 471 648H450Q378 535 306 648H286Q222 544 158 648H-800Z" fill="#1e1c39"/>
    <path d="M-800 581H1800" stroke="#ae5864" stroke-width="4"/>${lights}
    <path d="M-800 410L145 468 327 608 425 658-800 928ZM1800 362L944 444 760 579 645 668 1800 941Z" fill="#161c35"/>
    <path d="M-800 474L425 658M645 668L1800 459" stroke="#ed916e" stroke-width="4"/>
    <use href="#lamp" x="309" y="630"/><use href="#lamp" x="715" y="633" transform="translate(215 190) scale(.7)"/>
    <g fill="none" stroke="#211b36" stroke-width="3"><path d="M350 384q12-4 18 5 5-11 20-12M395 359q10-2 14 4 5-8 15-8M375 412q8-1 11 4 4-7 12-6"/></g>
  </svg>`;
}
