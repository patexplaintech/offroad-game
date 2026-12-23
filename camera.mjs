import * as THREE from 'three';
import {road, locate, clamp, START, END, APRON} from './terrain.mjs';

// The analytic profile follows the same half-metre grid as the road. Allow a
// margin for interpolation and for the camera near plane, even at the crest.
function floor(x,z) {
  const {s,offset} = locate({x,z});
  return road(clamp(s,START,END),clamp(offset,-APRON,APRON)).y;
}

export function chaseCamera() {
  const camera = new THREE.PerspectiveCamera(55,1,0.1,1100);
  const direction = new THREE.Vector3(), target = new THREE.Vector3();
  const pivot = new THREE.Vector3(), aim = new THREE.Vector3();
  let lastReset = -1;
  function follow(state) {
    const {position:p, forward:f, resets, s} = state;
    const snap = lastReset !== resets || !state.tick;
    lastReset = resets;
    const heading = new THREE.Vector3(f.x,0,f.z).normalize();
    if (heading.lengthSq() < 0.1) heading.copy(direction);
    direction.lerp(heading,snap ? 1 : 0.125).normalize();
    pivot.lerp(p,snap ? 1 : 0.32);
    const ahead = road(s+16), here = road(s);
    const bend = new THREE.Vector3(ahead.x-here.x,0,ahead.z-here.z).normalize();
    const alignment = clamp(direction.dot(bend),0,1);
    const sight = heading.clone().lerp(bend,0.65*alignment);
    const grade = (ahead.y-here.y)/16;
    const distance = 9.0 + Math.min(1,Math.abs(state.speed)*0.04);
    camera.position.copy(pivot).addScaledVector(direction,-distance);
    camera.position.y += 3.65 - grade*2*alignment;
    const eye = camera.position;
    // Lift the boom over convex terrain, not just the camera endpoint.
    const anchorY = Math.max(p.y+0.75, floor(p.x,p.z)+0.75);
    for (let n = 1; n <= 16; n++) {
      const t = n/16;
      const h = floor(p.x+(eye.x-p.x)*t,p.z+(eye.z-p.z)*t);
      eye.y = Math.max(eye.y,anchorY+(h+0.52-anchorY)/t);
    }
    aim.copy(p).addScaledVector(sight,6.7);
    aim.y += 0.7 + grade*3.2*alignment;
    target.lerp(aim,snap ? 1 : 0.23);
    camera.lookAt(target);
  }
  return {camera,follow};
}

export function showcase(camera) {
  const narrow=camera.aspect<1.2;
  camera.fov=narrow?49:39;
  camera.position.set(2.75,narrow?3.2:2.25,narrow?10.8:7.7);
  camera.lookAt(narrow?0:-2.42,narrow?1.85:1.19,0);
  camera.updateProjectionMatrix();
}

export function victory(camera,state,elapsed) {
  const p=state.position;
  const a=-road(state.s).angle+elapsed*.32;
  const t=clamp(elapsed/1.6,0,1),blend=t*t*(3-2*t);
  const pos=new THREE.Vector3(p.x+Math.sin(a)*7.4,p.y+1.48,p.z+Math.cos(a)*7.4);
  const start=camera.quaternion.clone();
  camera.position.lerp(pos,blend);
  camera.lookAt(p.x,p.y+.32,p.z);
  camera.quaternion.slerp(start,1-blend);
}
