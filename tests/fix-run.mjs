// Check the actual play geometry, independently of the flat barrier tests.
import assert from 'node:assert/strict';
import {registerHooks} from 'node:module';
import {readFile} from 'node:fs/promises';
import {createSimulation} from '../physics.mjs';
import {road,buildGround,width} from '../terrain.mjs';
import {player} from '../replay.mjs';
import {race} from '../race.mjs';
registerHooks({resolve(n,c,next){
  return next(n==='three'?new URL('../vendor/three/three.module.js',import.meta.url).href:n,c);
}});
const {buildPass}=await import('../landscape.mjs');
const sim=await createSimulation(buildPass(buildGround(),{}).ground);
const load=async name=>player(JSON.parse(await readFile(new URL('../replays/'+name+'.json',import.meta.url))));
try {
  for(const [name,end] of [
    ['pass',[144.8439483642578,.2871398627758026,-206.3114776611328]],
    ['full',[436.2835998535156,44.33742141723633,-1317.986083984375]]
  ]) {
    const inputs=await load(name);
    const ref=await createSimulation();
    sim.restart();
    try {
      while(!inputs.done) {
        const input=inputs.next(),a=sim.step(input),b=ref.step(input);
        assert.deepEqual(a,b,'Roadside contact during '+name+' at '+a.tick);
      }
      assert.deepEqual(Object.values(sim.state().position),end);
      console.log(name,sim.state().tick,'ticks identical to road alone, endpoint',end);
    } finally {ref.free();}
  }

  // W through the jump, then hold D for 1.8 s while keeping W down.
  let s=sim.restart();
  while(s.s<79 && s.tick<600)s=sim.step({drive:s.speed*3.6<76?1:0});
  assert.ok(s.s>=79 && s.speed>20);
  let slowest=Infinity,nearest=Infinity;
  for(let i=0;i<168;i++) {
    s=sim.step({drive:1,steer:i<108?1:0});
    slowest=Math.min(slowest,s.speed);
    nearest=Math.min(nearest,width(s.s)+.62-s.offset);
    assert.ok(Math.abs(s.roll)<.35 && s.resets===1 && s.position.y<road(s.s).y+3);
  }
  assert.ok(nearest>=1.2 && nearest<1.4 && slowest>76/3.6*.6);
  console.log('79 m right input, minimum speed',(slowest*3.6).toFixed(2),'km/h');

  const inputs=await load('recover'),r=race(true);
  sim.restart();
  while(!inputs.done) {
    const input=inputs.next();
    s=sim.step(input);
    r.update(s,input);
    if(s.tick===280)assert.ok(!r.stalled);
    if(s.tick===340 || s.tick===390)assert.ok(r.stalled && s.resets===1);
    if(s.tick===401)assert.ok(!r.stalled);
    if(s.tick===480)assert.ok(s.speed< -4 && s.resets===1);
  }
  assert.ok(r.penalty===120 && s.resets===2);
  console.log('Stall, reverse escape and manual recovery passed');
} finally {sim.free();}
