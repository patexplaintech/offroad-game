import {registerHooks} from 'node:module';
import {readFile} from 'node:fs/promises';
import assert from 'node:assert/strict';
import {buildGround,lanes} from '../terrain.mjs';
import {createSimulation} from '../physics.mjs';
import {player} from '../replay.mjs';
registerHooks({resolve(name,ctx,next) {
  if(name==='three') name=new URL('../vendor/three/three.module.js',import.meta.url).href;
  if(name.startsWith('three/addons/')) name=new URL('../vendor/'+name,import.meta.url).href;
  return next(name,ctx);
}});
const {buildPass}=await import('../landscape.mjs');
const {wheelSpray}=await import('../effects.mjs');
const ground=buildGround(),pass=buildPass(ground,{});
const n=lanes.length;
const ribbon=ground.indices.filter((_,i)=>{
  const lane=ground.indices[i-i%6]%n;
  return lane!==0 && lane!==n-2;
});
assert.deepEqual(pass.ground.indices.slice(0,ribbon.length),ribbon);
assert.deepEqual(pass.ground.vertices.slice(0,ground.vertices.length),ground.vertices);
const inputs=player(JSON.parse(await readFile(new URL('../replays/full.json',import.meta.url))));
const a=await createSimulation(ground),b=await createSimulation(pass.ground);
const dust=wheelSpray(),repeat=wheelSpray();
let ticks=0;
try {
  while(!inputs.done){
    const input=inputs.next(),ref=a.step(input),state=b.step(input);
    assert.deepEqual(state,ref,'Replay diverged at tick '+state.tick);
    for(const cloud of [dust,repeat]) cloud.tick(state);
    if([120,879,4960].includes(state.tick)){
      for(const cloud of [dust,repeat]) cloud.sync(720);
      const g=dust.points.geometry;
      if(state.tick===120) assert.equal(g.drawRange.count,0);
      else assert.ok(g.drawRange.count>0);
      assert.deepEqual(g.attributes.position.array,repeat.points.geometry.attributes.position.array);
      console.log('Tick',state.tick,state.surface,g.drawRange.count,'drops');
    }
    ticks++;
  }
  console.log('Matched all',ticks,'ticks including wheel and body transforms');
  for(const steer of [-1,1]){
    b.restart();
    let state;
    for(let i=0;i<220;i++){
      state=b.step({drive:1,steer:i>60?steer:0});
      if(!state.onRoad)break;
    }
    if(steer===1) {
      assert.ok(state.onRoad && state.offset>4 && state.speed<1,'Rail should stop a right departure');
    } else assert.equal(state.onRoad,false);
    state=b.step({reset:true});
    assert.ok(state.onRoad && state.wheels.every(w=>w.grounded));
  }
  console.log('Both shoulder recoveries passed');
} finally {a.free();b.free();}
