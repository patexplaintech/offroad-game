// Run with Node 22.19+. Use the real loader, geometry, transforms and Rapier.
// Supply local bytes in place of HTTP. No WebGL context is required.
import assert from 'node:assert/strict';
import {registerHooks} from 'node:module';
import {readFile} from 'node:fs/promises';
import {MOUNT, REST, RADIUS, TRACK, WHEELBASE, createSimulation} from '../physics.mjs';
import {player} from '../replay.mjs';

const local = path => new URL('../'+path,import.meta.url);
registerHooks({resolve(name,context,next) {
  if (name==='three') name=local('vendor/three/three.module.js').href;
  if (name.startsWith('three/addons/')) name=local('vendor/'+name).href;
  return next(name,context);
}});
const THREE = await import('three');
const {loadTruck,bestGhost} = await import('../truck.mjs');
const {turntable,turntablePose} = await import('../turntable.mjs');
const {chaseCamera} = await import('../camera.mjs');
const glb = await readFile(local('assets/truck.glb'));
let requests = 0;
globalThis.ProgressEvent ??= class extends Event {};
globalThis.fetch = async request => {
  requests++;
  assert.equal(request.url,local('assets/truck.glb').href);
  return new Response(glb);
};
const box = await loadTruck(true);
assert.equal(requests,0);
const truck = await loadTruck();
assert.ok(truck.body);
assert.equal(requests,1);
const {root,body} = truck;
const {wheelRadius,track,wheelbase,restLength,minLength,mountHeight}=body.userData;
assert.deepEqual([wheelRadius,track,wheelbase,restLength,mountHeight],[RADIUS,TRACK,WHEELBASE,REST,MOUNT]);
const near = (a,b) => assert.ok(Math.abs(a-b)<1e-6,`${a} differs from ${b}`);
const part = name => {
  const obj=root.getObjectByName(name);
  assert.ok(obj,name);
  return obj;
};
let triangles = 0;
root.traverse(o => {
  if (o.isMesh) triangles+=(o.geometry.index ?? o.geometry.attributes.position).count/3;
});
assert.ok(triangles<=60000);
const keys = ['FL','FR','RL','RR'];
const corners = keys.map(key => {
  const wheel=part('Wheel_'+key), spring=part('Spring_'+key), damper=part('Damper_'+key);
  const beam=part('Axle_'+key[0]), height=spring.position.y-beam.position.y;
  let radius=0;
  wheel.traverse(o=>{
    if (!o.isMesh) return;
    const v=o.geometry.attributes.position;
    for (let i=0;i<v.count;i++) radius=Math.max(radius,Math.hypot(v.getY(i),v.getZ(i)));
  });
  near(radius,RADIUS);
  near(Math.abs(wheel.position.x),TRACK/2);
  near(Math.abs(wheel.position.z),WHEELBASE/2);
  near(spring.position.y,MOUNT);
  near(spring.position.z,wheel.position.z);
  near(damper.position.distanceTo(spring.position),0);
  return {wheel,spring,damper,beam,height};
});
function checkPose(state) {
  truck.update(state,false);
  root.updateMatrixWorld();
  state.wheels.forEach(({mount,length,front,spin},i)=>{
    const {wheel,spring,damper,beam,height}=corners[i];
    near(wheel.position.x,mount.x);
    near(wheel.position.z,mount.z);
    near(wheel.position.y,mount.y-length);
    near(wheel.rotation.y,front ? -state.steer : 0);
    near(wheel.rotation.x,-spin);
    const hub=new THREE.Vector3(mount.x,0,0).applyMatrix4(beam.matrix);
    near(hub.distanceTo(wheel.position),0);
    const seat=new THREE.Vector3(spring.position.x,0,0).applyMatrix4(beam.matrix);
    for (const strut of [spring,damper]) {
      near(new THREE.Vector3(0,-height,0).applyMatrix4(strut.matrix).distanceTo(seat),0);
    }
  });
}
const ghostScene=new THREE.Scene(),showGhost=bestGhost(truck,ghostScene);
const shadow=ghostScene.children[0];
const sample=[12,1,0,0,0,0,1,.2,3];
showGhost([sample,[14,...sample.slice(1)]],{position:new THREE.Vector3(),wheels:turntablePose(0).wheels},2);
near(shadow.position.x,12+2/3);
assert.ok(shadow.visible);
shadow.traverse(o=>{if(o.isMesh)assert.ok(o.material.transparent && !o.castShadow);});
assert.ok(!root.getObjectByName('Body').children.every(o=>o.material?.transparent));
const extreme=turntablePose(0);
extreme.wheels.forEach((w,i)=>w.length=[minLength,REST,REST,minLength][i]);
extreme.steer=.34;
checkPose(extreme);
assert.ok(part('SteeringWheel').quaternion.angleTo(new THREE.Quaternion())>1);

const replay=player(JSON.parse(await readFile(local('replays/full.json'),'utf8')));
const sim=await createSimulation();
const {camera,follow}=chaseCamera();
camera.aspect=16/9;
camera.updateProjectionMatrix();
follow(sim.state());
// Project the local bounding boxes of all parts (more conservative than vertices).
const bounds=new THREE.Box3(), view=new THREE.Matrix4(), transform=new THREE.Matrix4();
function checkFraming(camera) {
  camera.updateMatrixWorld();
  view.multiplyMatrices(camera.projectionMatrix,camera.matrixWorldInverse);
  root.traverse(o=>{
    if (!o.isMesh) return;
    if (!o.geometry.boundingBox) o.geometry.computeBoundingBox();
    transform.multiplyMatrices(view,o.matrixWorld);
    bounds.union(o.geometry.boundingBox.clone().applyMatrix4(transform));
  });
}
function report(name) {
  console.log(name,'NDC x/y',bounds.min.toArray().slice(0,2),bounds.max.toArray().slice(0,2));
  assert.ok(bounds.min.x>-1 && bounds.min.y>-1 && bounds.max.x<1 && bounds.max.y<1);
  bounds.makeEmpty();
}
try {
  while (!replay.done) {
    const state=sim.step(replay.next());
    checkPose(state);
    box.update(state,false);
    assert.deepEqual(root.position,box.root.position);
    assert.deepEqual(root.quaternion.toArray(),box.root.quaternion.toArray());
    follow(state);
    checkFraming(camera);
  }
  report('Replay');
} finally { sim.free(); }

globalThis.document={querySelectorAll:()=>[],getElementById:()=>({setAttribute(){}})};
const scene=new THREE.Scene();
scene.background=new THREE.Color();
const studio=turntable(scene,camera,new THREE.DirectionalLight());
for (const aspect of [16/9,9/16,1]) {
  camera.aspect=aspect;
  studio.frameCamera(aspect);
  camera.updateProjectionMatrix();
  const start=studio.state.tick;
  for (let i=1;i<=720;i++) {
    const info=studio.captureFrame();
    assert.equal(info.tick,start+2*i);
    assert.equal(info.seconds,info.frame/30);
    checkPose(studio.state);
    for (const [j,w] of studio.state.wheels.entries()) {
      assert.ok(w.length>=minLength && w.length<=REST);
      near(corners[j].wheel.getWorldPosition(new THREE.Vector3()).y,RADIUS);
    }
    checkFraming(camera);
  }
  report('Turntable '+aspect.toFixed(3));
  assert.deepEqual(studio.state.rotation,turntablePose(0).rotation);
}
globalThis.fetch=async()=>new Response(null,{status:404});
const warn=console.warn;
let warning;
try {
  console.warn=msg=>{warning=msg;};
  const backup=await loadTruck();
  assert.match(warning,/box truck/);
  assert.equal(backup.root.children.length,box.root.children.length);
  backup.update(extreme,false);
} finally { console.warn=warn; }
console.log(triangles,'triangles. Rig, replay, turntable, box override and missing GLB passed.');
