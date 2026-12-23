// Exercise the same seeded placements and transforms the browser uses.
import {readFile} from 'node:fs/promises';
import {player} from '../replay.mjs';
import {registerHooks} from 'node:module';
import assert from 'node:assert/strict';
import {buildGround,locate,width} from '../terrain.mjs';
import {createSimulation} from '../physics.mjs';
registerHooks({resolve(name,ctx,next) {
  if(name==='three') name=new URL('../vendor/three/three.module.js',import.meta.url).href;
  return next(name,ctx);
}});
const {buildPass}=await import('../landscape.mjs');
const {Matrix4,Vector3}=await import('three');
const pass=buildPass(buildGround(),{}),{ground}=pass;
const rocks=ground.solids.filter(o=>o.kind==='rock');
const columns=ground.solids.filter(o=>o.kind==='column');
assert.ok(rocks.length && columns.length);

// A disk enclosing the complete projected prism must miss the entire
// ribbon. R centres the truck there, with both hulls inside a 2.7 m ball.
let clearance=Infinity;
for(const obj of ground.solids) {
  const {s,offset}=locate(obj);
  for(let i=0;i<obj.vertices.length;i+=3) {
    const radius=Math.hypot(obj.vertices[i],obj.vertices[i+2]);
    clearance=Math.min(clearance,Math.abs(offset)-radius-width(s));
  }
}
assert.ok(clearance>0);
const point=new Vector3(),matrix=new Matrix4();
for(const mesh of pass.children) {
  if(!['basalt','scree'].includes(mesh.material?.customProgramCacheKey())) continue;
  const pos=mesh.geometry.attributes.position;
  matrix.identity();
  for(let j=0;j<(mesh.count??1);j++) {
    if(mesh.isInstancedMesh) mesh.getMatrixAt(j,matrix);
    for(let i=0;i<pos.count;i++) {
      point.fromBufferAttribute(pos,i).applyMatrix4(matrix);
      const {s,offset}=locate(point);
      assert.ok(Number.isFinite(point.y) && Math.abs(offset)>width(s),JSON.stringify({s,offset,width:width(s)}));
    }
  }
}
console.log(rocks.length,'rocks,',columns.length,'columns, minimum clearance',clearance,'m beyond road edge');

// Brief left input followed by straight throttle grazes the uphill boulder
// at 22 m. Compare against the identical bank with only the scree removed.
const replay=player(JSON.parse(await readFile(new URL('../replays/scrape.json',import.meta.url))));
const full=await createSimulation(ground);
const bare=await createSimulation({...ground,solids:columns});
try {
  let hit,peak=0,recovered=false;
  for(let i=0;!replay.done;i++) {
    const input=replay.next();
    const a=full.step(input),b=bare.step(input);
    if(i<155) assert.deepEqual(a,b);
    if(!hit && b.speed-a.speed>2) {
      hit=i;
      assert.ok(a.s>20 && a.s<24 && a.offset<-4);
    }
    if(input.reset) {
      assert.ok(a.resets===2 && Math.abs(a.offset)<.01);
      assert.ok(a.wheels.every(w=>w.grounded));
      recovered=true;
    }
    if(!hit || i>hit+20) continue;
    peak=Math.max(peak,a.velocity.y);
    assert.ok(a.wheels.some(w=>w.grounded) && a.resets===1);
    assert.ok(peak<2.5 && Math.abs(a.roll)<.4);
    if(i===hit+20) {
      assert.ok(a.speed>5 && a.speed<b.speed-1);
      assert.ok(a.forward.x-b.forward.x>.2);
      console.log('Glancing contact, speed loss',b.speed-a.speed,'m/s, peak vertical',peak,'m/s');
    }
  }
  assert.ok(hit && hit+20<205 && recovered,'Expected a glancing rock impact and recovery');
} finally { full.free();bare.free(); }
