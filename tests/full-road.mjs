import assert from 'node:assert/strict';
import {writeFile} from 'node:fs/promises';
import {registerHooks} from 'node:module';
import {createSimulation,HZ} from '../physics.mjs';
import {road,buildGround,LENGTH,width} from '../terrain.mjs';
import {recorder} from '../replay.mjs';

registerHooks({resolve(name,ctx,next) {
  return next(name==='three'?new URL('../vendor/three/three.module.js',import.meta.url).href:name,ctx);
}});
const {buildPass}=await import('../landscape.mjs');
const ground=process.argv.includes('--bare')?buildGround():buildPass(buildGround(),{}).ground;

// Digital keys only. Follow a point ahead of the cab, using a small
// dead band, with the same braking notes on each of five lines.
function drive(state,lap) {
  const {s,position:p,forward:f,speed:v}=state;
  const target=road(s+3.5+.41*v,.18*lap*Math.sin(s/26+lap));
  const angle=Math.atan2(target.x-p.x,p.z-target.z)-Math.atan2(f.x,-f.z);
  const err=Math.atan2(Math.sin(angle),Math.cos(angle));
  let limit=16+.25*lap;
  if(s<43) limit=16;
  else if(s<96 || s>1350 && s<1440) limit=21;
  if(s>99 && s<164 || s>537 && s<644 || s>928 && s<1036) limit=11.7+.18*lap;
  if(s>1190 && s<1300) limit=16;
  return {drive:v<limit?1:v>limit+1?-1:0,steer:Math.abs(err)>.032?Math.sign(err):0};
}
let failures=0;
for(let lap=0;lap<5;lap++) {
  const sim=await createSimulation(ground),run=recorder();
  let state=sim.state(),peak=0,minClear=Infinity,stalls=[],jumps=[],air=0,finish;
  const history=new Float64Array(HZ*3);
  let stuck=false;
  const frames=[];
  const marks=[0,70,150,200,300,475,555,600,740,925,951,992,1050,1155,1205,1260,1304,1405,1580,1700,1850,1950,2000];
  const start=performance.now();
  while(state.tick<180*HZ) {
    const input=drive(state,lap);
    run.record(input);
    state=sim.step(input);
    const {s,tick,offset,wheels}=state;
    if(s>=marks[0]) frames.push([marks.shift(),Math.ceil(tick/2)]);
    if(wheels.every(w=>!w.grounded)) air++;
    else if(air) {if(air>3) jumps.push([Math.round(s),air]);air=0;}
    peak=Math.max(peak,Math.abs(offset));
    minClear=Math.min(minClear,width(s)-Math.abs(offset)-1.2);
    const slot=tick%history.length;
    if(tick>=history.length && !finish) {
      const slow=s-history[slot]<2;
      if(slow && !stuck) stalls.push(+s.toFixed(1));
      stuck=slow;
    }
    history[slot]=s;
    if(s>=LENGTH) finish??=tick;
    if(finish && tick>=finish+420 && tick%2===0) break;
  }
  console.log({lap,finish:finish/60,stopped:state.s,speed:state.speed,peak,minClear,jumps,stalls,resets:state.resets-1,ms:Math.round(performance.now()-start)});
  if(!finish || finish<120*HZ || finish>150*HZ || stalls.length || state.resets!==1 || minClear<0 || jumps.length!==2 || Math.abs(state.speed)>.1) failures++;
  if(!lap) {
    console.log(JSON.stringify(frames),run.data.ticks,run.data.changes.length);
    if(!failures && process.argv.includes('--record')) await writeFile(new URL('../replays/full.json',import.meta.url),JSON.stringify(run.data)+'\n');
  }
  sim.free();
}
assert.equal(failures,0);
