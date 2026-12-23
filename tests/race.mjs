import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {registerHooks} from 'node:module';
import {race,clock} from '../race.mjs';
import {createSession} from '../session.mjs';
import {player} from '../replay.mjs';
import {road,width,locate,START,END,LENGTH} from '../terrain.mjs';
import {sound} from '../audio.mjs';
registerHooks({resolve(name,ctx,next){
  return next(name==='three'?new URL('../vendor/three/three.module.js',import.meta.url).href:name,ctx);
}});
const {mudCoat}=await import('../mud.mjs');
const {bestGhost,makeTruck}=await import('../truck.mjs');
const {Scene}=await import('three');
const data=JSON.parse(await readFile(new URL('../replays/full.json',import.meta.url)));
const storage={getItem(){return this.saved;},setItem(k,string){this.saved=string;}};
const r=race(false,storage);
const run=await createSession(undefined,undefined,r.ready);
const coat=mudCoat({});
const coverage=()=>coat.map.image.data.reduce((s,a)=>s+a,0);
const follow=s=>{r.update(s);coat.tick(s);};
let inputs=player(data);
const frame=()=>run.captureFrame(()=>inputs.next(),follow);
assert.equal(frame().tick,0);
r.start();
for(let i=0;i<40;i++)frame();
r.pause();
for(let i=0;i<20;i++)frame();
assert.equal(r.countdown,100);
r.pause();
for(let i=0;i<50;i++)frame();
assert.equal(run.state.tick,0);
let dirty=0,washed=0,ford=Infinity;
while(!inputs.done) {
  frame();
  if(run.state.s>1185 && run.state.s<1190)dirty=coverage();
  if(run.state.s>1240 && run.state.s<1280) {
    ford=Math.min(ford,run.state.speed);
    washed=coverage();
  }
}
assert.ok(dirty>5000 && washed<dirty*.12 && ford<10);
assert.equal(r.phase,'finish');
assert.equal(r.splits.length,3);
assert.equal(clock(r.time),'2:15.58');
assert.ok(r.record && r.best.time===r.time && Math.abs(run.state.speed)<.01);
const loaded=race(false,storage);
assert.deepEqual(loaded.best,r.best);
const scene=new Scene(),ghost=bestGhost(makeTruck(),scene);
ghost(loaded.best.path,run.state,8000);
assert.equal(scene.children[0].visible,true);
ghost(null,run.state,0);
assert.equal(scene.children[0].visible,false);
assert.equal(run.recording.data.ticks,data.ticks);
const terminal=run.state;
r.start();run.restart();follow(run.state);inputs=player(data);
assert.equal(coverage(),0);
assert.equal(run.recording.data.ticks,0);
while(!inputs.done)frame();
assert.deepEqual(run.state,terminal);
assert.equal(r.record,false);
// Even a full throttle approach must stop well short of the closing bank.
run.restart();
r.start();
inputs=player(data);
while(run.state.s<1840)frame();
let crossing;
for(let i=0;i<450;i++) {
  const {position:p,forward:f,s}=run.state,target=road(s+13);
  const a=Math.atan2(target.x-p.x,p.z-target.z)-Math.atan2(f.x,-f.z);
  run.captureFrame(()=>({drive:1,steer:Math.abs(a)>.03?Math.sign(a):0}),r.update);
  if(run.state.s>=LENGTH)crossing??=run.state.speed;
}
assert.ok(crossing>28 && run.state.s<LENGTH+60 && Math.abs(run.state.speed)<.01 && run.state.resets===1);
run.free();
r.start();r.update({...terminal,tick:60,resets:2,s:400});
assert.equal(r.time,180);
assert.equal(r.penalty,120);
assert.equal(r.splits.length,0);

// Check both borders and centre stations, including the two closures.
for(let s=START;s<=END;s+=.5) {
  for(const d of [-width(s),0,width(s)]) {
    const foot=locate(road(s,d));
    assert.ok(Math.abs(foot.s-s)<.00001 && Math.abs(foot.offset-d)<.00001);
  }
  if(s>=LENGTH && s<=LENGTH+65)assert.equal(road(s).y,road(LENGTH).y);
}
assert.ok(road(2082).y>road(2000).y+4 && road(-25).y>road(0).y+5);
assert.ok(width(2020)>=9 && width(630)<4);
// A full-width overlap would require non-neighbouring centres within
// the sum of their half widths (plus the maximum sample spacing).
const points=Array.from({length:END-START+1},(_,i)=>road(i+START));
for(let i=0;i<points.length;i++)for(let j=i+25;j<points.length;j++) {
  const dx=points[j].x-points[i].x,dz=points[j].z-points[i].z;
  assert.ok(dx*dx+dz*dz>21*21);
}

// Exercise the synthesizer on stub audio nodes. No audio graph on load.
let contexts=0,tones=[],gains=[];
const param=()=>({value:0,setTargetAtTime(value){this.value=value;}});
const node=()=>({start(){},connect(dest){return dest;},frequency:param(),Q:param(),gain:param()});
globalThis.window={AudioContext:class {
  constructor(){contexts++;this.sampleRate=8000;this.destination=node();this.currentTime=0;}
  createGain(){const n=node();gains.push(n);return n;}
  createOscillator(){const n=node();tones.push(n);return n;}
  createBufferSource(){return node();}
  createBiquadFilter(){return node();}
  createBuffer(){return {getChannelData:()=>new Float32Array(24000)};}
  resume(){}
}};
const audio=sound();
audio.update(terminal,{},false);
assert.equal(contexts,0);
audio.unlock();audio.unlock();
assert.equal(contexts,1);
audio.update(terminal,{},false);
const idle=tones[0].frequency.value;
audio.update({...terminal,speed:15},{drive:1},false);
assert.ok(tones[0].frequency.value>idle && gains[0].gain.value>0);
audio.mute();audio.update(terminal,{},false);
assert.equal(gains[0].gain.value,0);
console.log('Race state, restart, ghost, storage, recovery, ford, mud, road separation, runout and audio nodes passed.');
