import assert from 'node:assert/strict';
import {registerHooks} from 'node:module';
import {readFile} from 'node:fs/promises';
import {createSimulation} from '../physics.mjs';
import {buildGround} from '../terrain.mjs';
import {player} from '../replay.mjs';

registerHooks({resolve(name,context,next) {
  return next(name === 'three' ? new URL('../vendor/three/three.module.js',import.meta.url).href : name,context);
}});
const THREE = await import('three');
const {chaseCamera} = await import('../camera.mjs');
const {makeTrack} = await import('../track.mjs');
const {makeTruck} = await import('../truck.mjs');
const track = makeTrack(buildGround()), truck = makeTruck();
const {camera,follow} = chaseCamera();
const sim = await createSimulation();
const replay = player(JSON.parse(await readFile(new URL('../replays/pass.json',import.meta.url),'utf8')));
const ray = new THREE.Raycaster(), v = new THREE.Vector3();
const bounds = new THREE.Box3();
camera.aspect = 16/9;
camera.updateProjectionMatrix();
track.updateMatrixWorld();
let clearance = Infinity;
try {
  follow(sim.state());
  while (!replay.done) {
    const state = sim.step(replay.next());
    follow(state);
    camera.updateMatrixWorld();
    truck.update(state,false);
    truck.root.updateMatrixWorld();
    truck.root.traverse(part => {
      if (!part.isMesh) return;
      const points = part.geometry.attributes.position;
      for (let i = 0; i < points.count; i++) {
        v.fromBufferAttribute(points,i).applyMatrix4(part.matrixWorld).project(camera);
        bounds.expandByPoint(v);
      }
    });
    ray.set(camera.position,v.set(0,-1,0));
    const [hit] = ray.intersectObject(track,false);
    assert.ok(hit,'Camera under or outside the road');
    clearance = Math.min(clearance,hit.distance);
    ray.set(camera.position,v.copy(state.position).sub(camera.position).normalize());
    const [obstruction] = ray.intersectObject(track,false);
    assert.ok(!obstruction || obstruction.distance > camera.position.distanceTo(state.position),'Obstructed chase view');
  }
} finally { sim.free(); }
console.log('Projected truck bounds (NDC)',bounds,'minimum sampled camera height',clearance);
assert.ok(bounds.min.y > -1 && bounds.max.y < 1 && bounds.min.x > -1 && bounds.max.x < 1);
assert.ok(clearance > 0.45);
