import assert from 'node:assert/strict';
import {registerHooks} from 'node:module';
import {buildGround,road} from '../terrain.mjs';
registerHooks({resolve(n,c,next) {
  return next(n==='three'?new URL('../vendor/three/three.module.js',import.meta.url).href:n,c);
}});
const {buildPass}=await import('../landscape.mjs');
const {directOutput}=await import('../lite.mjs');
const {Vector3}=await import('three');
const pass=buildPass(buildGround(),{}),direct=directOutput(pass);
const ground=structuredClone(pass.ground);
const camera={position:new Vector3()};
function totals() {
  let triangles=0,bytes=0;
  const arrays=new Set();
  pass.traverseVisible(o=>{
    if(!o.geometry)return;
    const geo=o.geometry;
    triangles+=Math.min(geo.drawRange.count,geo.index?.count??geo.attributes.position.count)/3*(o.count??1);
    for(const attr of [...Object.values(geo.attributes),geo.index,o.instanceMatrix,o.instanceColor]) {
      if(!attr || arrays.has(attr.array))continue;
      arrays.add(attr.array);
      bytes+=attr.array.byteLength;
    }
  });
  return {triangles,bytes};
}
const stats=[];
for(const lite of [false,true,false,true,false]) {
  pass.setLite(lite);
  direct(lite);
  for(const s of [0,624,1000,1200,1720,1852,2014]) {
    camera.position.copy(road(s));
    pass.updatePlants(camera);
    const stakes=pass.children.find(o=>o.userData.stations);
    assert.ok(stakes.count>0 && stakes.instanceMatrix.array.every(Number.isFinite));
    if(lite)assert.ok(stakes.count<stakes.userData.stations.length/2);
    if(s===624)stats.push(totals());
  }
}
assert.deepEqual(pass.ground,ground);
assert.deepEqual(stats[0],stats[2]);
assert.deepEqual(stats[1],stats[3]);
assert.deepEqual(stats[0],stats[4]);
assert.ok(stats[1].triangles<stats[0].triangles/3);
assert.ok(stats[1].bytes<stats[0].bytes*.75);
console.log('Visible scenery at 624m before frustum culling',stats.slice(0,2));
