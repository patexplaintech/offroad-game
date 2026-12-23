const levels=['Lite','Balanced','High'];

export function preferences(params,touch) {
  let saved;
  try {saved=JSON.parse(localStorage.getItem('black-pass.settings'));} catch {}
  const forced=['Auto',...levels].find(level=>level.toLowerCase()===params.get('quality'));
  const choice=saved?.quality==='Low'?'Lite':saved?.quality;
  const quality=forced ?? (levels.includes(choice) || choice==='Auto'?choice:touch?'Auto':'High');
  return {forced,prefs:{quality,volume:saved?.volume??60,shake:saved?.shake??35}};
}

// Observe complete frame intervals, including browser, CPU and GPU pressure.
// Require sustained headroom before a promotion. A failed trial sets a ceiling
// until Auto is selected again so a marginal device won't repeatedly oscillate.
export function autoQuality() {
  let level=0, ceiling=2, warmup=30;
  const times=[];
  return {
    get level(){return levels[level];},
    reset(){times.length=0;warmup=30;},
    observe(ms) {
      if(!Number.isFinite(ms) || ms<=0 || ms>500) {this.reset();return;}
      if(warmup>0) {warmup--;return;}
      times.push(ms);
      if(times.length<120)return;
      times.sort((a,b)=>a-b);
      const median=times[60],p90=times[108];
      times.length=0;
      if(level && (median>22 || p90>29)) {
        ceiling=--level;
      } else if(level<ceiling && median<=17.3 && p90<=18.5) {
        level++;
      } else return;
      this.reset();
      return levels[level];
    }
  };
}

export function pixelRatio(level,dpr,w,h,phone=false) {
  const ratio=Math.min(dpr,2,Math.max(1,Math.sqrt(3686400/(w*h))));
  if(level==='High')return ratio;
  if(level==='Balanced')return Math.min(1,ratio);
  // With multisampling, keep phone edges near CSS resolution without
  // multiplying the Lite fill cost on a dense display.
  return Math.min(phone ? .9 : .75,Math.sqrt(420000/(w*h)));
}
