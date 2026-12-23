// scrape-report.mjs: hit the roadside while holding the throttle, then steer away.
// Uses the same full collision geometry as the browser.
import {createSimulation} from '../physics.mjs';import {road,locate,width} from '../terrain.mjs';import {registerHooks} from 'node:module';import {buildGround} from '../terrain.mjs';
registerHooks({resolve(n,c,next){return next(n==='three'?new URL('../vendor/three/three.module.js',import.meta.url).href:n,c)}});
const {buildPass}=await import('../landscape.mjs');
const yaw=s=>Math.atan2(s.forward.x,-s.forward.z),wrap=e=>Math.atan2(Math.sin(e),Math.cos(e));const G=buildPass(buildGround(),{}).ground;
let stuck=0,slow=[],n=0,lost=0;const bad=[];
const sim=await createSimulation(G);
for(const from of [40,150,260,380,620,760,1040,1420,1560,1700,1800,1900])for(const side of [-1,1])for(const hold of [35,70]){
 sim.restart();let s=sim.state();
 // follow the road to the test point quickly
 let t=0;const drive=(tgt,off,k)=>{const g=road(Math.min(s.s+5+Math.abs(s.speed)*.55,1998),off),e=wrap(Math.atan2(g.x-s.position.x,-(g.z-s.position.z))-yaw(s));return {steer:k??(Math.abs(e)>.04?Math.sign(e):0),drive:s.speed*3.6<tgt?1:s.speed*3.6>tgt+8?-1:0}};
 while(s.s<from&&t++<9000)s=sim.step(drive(50,0));const r0=s.resets;
 for(let i=0;i<hold;i++)s=sim.step({steer:side,drive:1});           // player error into the side
 for(let i=0;i<60;i++)s=sim.step({steer:0,drive:1});const hit=s.speed*3.6;
 let u=0,free=null;for(;u<360;u++){s=sim.step({...drive(50,0),drive:1});if(s.speed*3.6>25&&Math.abs(s.offset)<width(s.s)-1){free=u/60;break}}
 n++;if(s.resets>r0)lost++;if(free===null&&s.resets===r0){stuck++;bad.push(`${from}m ${side<0?'left':'right'} hold ${hold/60}s: off ${s.offset.toFixed(1)} speed ${(s.speed*3.6).toFixed(0)}`)}else if(free!==null)slow.push(free)}
slow.sort((a,b)=>a-b);console.log(`${n} roadside hits: stuck over 6 s ${stuck}, auto-recovered ${lost}, freed in median ${slow[slow.length>>1]?.toFixed(1)} s, worst ${slow.at(-1)?.toFixed(1)} s\n${bad.join('\n')}`);
