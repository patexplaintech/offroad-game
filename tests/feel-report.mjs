// feel-report.mjs [physics path] [tuneJSON]: handling numbers, keyboard-style inputs only
import {pathToFileURL} from 'url';import path from 'path';
const P=path.resolve(process.argv[2]||new URL('../physics.mjs',import.meta.url).pathname);const {createSimulation}=await import(pathToFileURL(P));
const T=await import(pathToFileURL(path.join(path.dirname(P),'terrain.mjs')));
const tune=process.argv[3]?JSON.parse(process.argv[3]):undefined;
const flat={vertices:new Float32Array([-400,0,400,400,0,400,400,0,-600,-400,0,-600]),indices:new Uint32Array([0,1,2,0,2,3])};
const f=(x,n=2)=>x==null?'-':x.toFixed(n);
const yaw=s=>Math.atan2(s.forward.x,-s.forward.z);
async function step(kmh){const sim=await createSimulation(flat),v=kmh/3.6;let s=sim.step({tune}),i=0;
 while(s.speed<v&&i++<600)s=sim.step({drive:1});const y=[],a=[];let p=yaw(s),lost=0;
 for(let t=0;t<90;t++){s=sim.step({drive:s.speed<v?1:0,steer:1});let d=yaw(s)-p;p=yaw(s);d=Math.atan2(Math.sin(d),Math.cos(d))*60;y.push(d);if(s.resets>1){lost=1;break}}
 const sp=Math.hypot(s.velocity.x,s.velocity.z),st=y.slice(-15).reduce((a,b)=>a+b,0)/15,pk=Math.max(...y);
 const slip=Math.atan2(s.forward.x*s.velocity.z-s.forward.z*s.velocity.x,s.speed)*57.3;
 // reversal: left lock to right yaw
 let r=null;if(!lost)for(let t=0;t<120;t++){s=sim.step({drive:s.speed<v?1:0,steer:-1});let d=yaw(s)-p;p=yaw(s);d=Math.atan2(Math.sin(d),Math.cos(d))*60;if(d<-.5*st){r=t/60;break}}
 let stop=null;sim.free();
 return `${kmh} km/h: yaw to half ${f(y.findIndex(q=>q>st*.5)/60)}s, to 90% ${f(y.findIndex(q=>q>st*.9)/60)}s, steady ${f(st*57.3,0)}°/s peak ${f(pk*57.3,0)}, radius ${f(sp/st,1)} m, lat ${f(sp*st/9.81)} g, body slip ${f(slip,1)}°, swap sides ${f(r)}s${lost?' LOST':''}`}
async function brake(){const sim=await createSimulation(flat);let s=sim.step({tune}),i=0;while(s.speed<60/3.6&&i++<900)s=sim.step({drive:1});const acc=i/60,z=s.position.z;i=0;while(s.speed>.7&&i++<600)s=sim.step({drive:-1});const d=Math.abs(s.position.z-z);sim.free();return `0-60 ${f(acc)}s, 60-0 ${f(d,1)} m`}
async function park(){const sim=await createSimulation();let s=sim.step({tune}),i=0;while(s.s<64&&i++<900)s=sim.step({drive:s.speed<9?1:0});s=sim.step({reset:true});const a=s.s;for(i=0;i<180;i++)s=sim.step({});const r=`parked on slope, rolls ${f(s.s-a,1)} m in 3 s`;sim.free();return r}
async function lap(cap,delay,wander,phase=0,brief=0){const sim=await createSimulation();let s=sim.step({tune}),q=[],dev=0,off=0,sw=0,last=0,t=0,sum=0;
 for(;t<3600&&s.s<298;t++){q.push(s);const o=q.length>delay?q.shift():q[0];const look=5+Math.abs(o.speed)*.55,g=T.road(Math.min(o.s+look,340),wander*Math.sin(t/70+phase));
  const dx=g.x-o.position.x,dz=g.z-o.position.z;let e=Math.atan2(dx,-dz)-yaw(o);e=Math.atan2(Math.sin(e),Math.cos(e));const k=Math.abs(e)>.05?Math.sign(e):0;if(k!==last)sw++;last=k;
  const bend=o.s>105&&o.s<165?Math.min(cap,52):cap;s=sim.step({steer:k,drive:o.speed*3.6<bend?1:o.speed*3.6>bend+10?-1:0});dev=Math.max(dev,Math.abs(s.offset));sum+=s.offset**2;if(!s.onRoad)off++;if(s.resets>1)break}
 const upside=Math.abs(s.roll)>1.2;const res={fin:s.s>=298&&s.resets===1,flip:upside,off:off/60,dev};
 const r=`lap cap ${cap}, reaction ${f(delay/60)}s: ${s.resets>1?'CRASHED at '+f(s.s,0)+' m':s.s<298?'STUCK '+f(s.s,0):f(t/60,1)+'s'}, max off-centre ${f(dev)} m, rms ${f(Math.sqrt(sum/t))}, off road ${f(off/60)}s, key changes ${sw}`;sim.free();return brief?res:r}
const out=await Promise.all([brake(),step(30),step(50),step(70),park(),...[60,80].flatMap(c=>[12,18].map(d=>lap(c,d,1)))]);console.log(out.join('\n'));

for(const d of [12,18]){const R=[];for(const c of [50,60,70,80,90])for(let k=0;k<6;k++)R.push(await lap(c,d,1,k*1.05,1));
 console.log(`30 laps, reaction ${f(d/60)}s: finished ${R.filter(r=>r.fin).length}, flipped ${R.filter(r=>r.flip).length}, stayed on road ${R.filter(r=>r.fin&&!r.off).length}, mean max off-centre ${f(R.reduce((a,r)=>a+r.dev,0)/30)} m`)}
