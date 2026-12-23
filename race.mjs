import {HZ} from './physics.mjs';
import {LENGTH,checkpoints} from './terrain.mjs';

export function clock(ticks) {
  const cs=Math.floor(ticks*100/HZ);
  return Math.floor(cs/6000)+':'+String(Math.floor(cs/100)%60).padStart(2,'0')+'.'+String(cs%100).padStart(2,'0');
}
const key='black-pass.time-trial.v4';
export function race(replay=false,storage) {
  let best;
  try {
    storage??=globalThis.localStorage;
    const saved=JSON.parse(storage.getItem(key));
    if(Number.isSafeInteger(saved?.time) && saved.time>0 && Array.isArray(saved.path)
      && saved.path.every(p=>p.length===9 && p.every(Number.isFinite))) best=saved;
  } catch { /* Private browsing may disable storage. */ }
  let path=[],previous,priorResets=1;
  const recent=new Array(3*HZ);
  let pedal=0, held=0;
  function clearStall() {
    held=pedal=0;
    r.stalled=false;
  }
  const r={stalled:false,phase:replay?'drive':'title',time:0,penalty:0,splits:[],best,
    countdown:0,finishTick:0,record:false,toast:'',until:0};
  r.start=()=>{
    path=[];priorResets=1;clearStall();
    Object.assign(r,{phase:'count',time:0,penalty:0,splits:[],countdown:3*HZ,
      finishTick:0,record:false,toast:'',until:0});
  };
  r.pause=()=>{
    if(r.phase==='pause') r.phase=previous;
    else if(['count','drive'].includes(r.phase)) {
      previous=r.phase;r.phase='pause';clearStall();
    }
  };
  r.ready=()=>{
    if(r.phase==='count') {
      if(!--r.countdown)r.phase='drive';
      return false;
    }
    return r.phase==='drive' || r.phase==='finish';
  };
  r.update=(state,input={})=>{
    if(r.finishTick || !state.tick)return;
    // Measure actual displacement in either direction, including a sideways
    // escape. Suspension motion and small contact jitters are not progress.
    const drive=input.drive || 0, p=state.position;
    if(!drive || state.resets>priorResets) clearStall();
    else {
      if(drive!==pedal)held=0;
      pedal=drive;
      recent[held++ % recent.length]=p;
      const start=recent[held % recent.length];
      r.stalled=held>=recent.length && Math.hypot(p.x-start.x,p.z-start.z)<.75;
    }
    if(state.resets>priorResets) {
      if(!replay && path.length) for(let i=0;i<2*HZ/3;i++)path.push(path.at(-1));
      r.penalty+=2*HZ;
      r.toast='Recovered   +2 s';r.until=state.tick+115;
      priorResets=state.resets;
    }
    r.time=state.tick+r.penalty;
    if(!replay && state.tick%3===1) {
      const p=state.position,q=state.rotation;
      path.push([p.x,p.y,p.z,q.x,q.y,q.z,q.w,state.steer,state.wheels[0].spin].map(v=>Math.round(v*10000)/10000 || 0));
    }
    if(state.s>=checkpoints[r.splits.length]) {
      r.splits.push(r.time);
      r.toast='Checkpoint '+r.splits.length+'   '+clock(r.time);
      r.until=state.tick+135;
    }
    if(state.s>=LENGTH && r.splits.length===checkpoints.length) {
      r.phase='finish';r.finishTick=state.tick;
      if(!replay && (!r.best || r.time<r.best.time)) {
        r.best={time:r.time,path};r.record=true;
        try {storage.setItem(key,JSON.stringify(r.best));} catch { /* Keep this session's best. */ }
      }
    }
  };
  return r;
}
