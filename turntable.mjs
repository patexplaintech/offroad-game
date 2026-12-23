import * as THREE from 'three';
import { HZ, MOUNT, RADIUS, TRACK, WHEELBASE, REST, MASS, defaults } from './physics.mjs';

// Face down the pass for a side-lit view, keeping the original opening angle.
const viewYaw = -.15;
const startYaw = viewYaw - Math.atan2(.63,-.776);
const ride = REST - MASS*9.81/(4*defaults.spring);
const mounts = [-1,1].flatMap(end => [-1,1].map(side =>
  new THREE.Vector3(side*TRACK/2,MOUNT,end*WHEELBASE/2)));

// A 24-second loop. Solve the four strut lengths against the flat start as
// the sprung mass pitches, rolls and heaves. No additional Rapier world.
export function turntablePose(tick) {
  const phase = 2*Math.PI*(tick%(24*HZ))/(24*HZ);
  const rotation = new THREE.Quaternion().setFromEuler(new THREE.Euler(
    0.026*Math.sin(phase*4),startYaw+phase,0.041*Math.sin(phase*5),'YXZ'));
  const position = new THREE.Vector3(0,RADIUS+ride-MOUNT+0.038*Math.sin(phase*6),0);
  const up = new THREE.Vector3(0,1,0).applyQuaternion(rotation);
  const wheels = mounts.map(mount => ({
    mount, front:mount.z<0, spin:0,
    length:(position.y+mount.clone().applyQuaternion(rotation).y-RADIUS)/up.y
  }));
  const forward = new THREE.Vector3(0,0,-1).applyQuaternion(rotation);
  return {tick,position,rotation,wheels,forward,steer:0.245*Math.sin(phase*3)};
}

export function turntable(scene, camera, light) {
  document.querySelectorAll('header,footer,#notice').forEach(el => { el.hidden = true; });
  document.title = 'Black Pass · Truck';
  document.getElementById('view').setAttribute('aria-label','Black Pass truck turntable');
  light.shadow.mapSize.set(2048,2048);
  Object.assign(light.shadow.camera,{left:-3.5,right:3.5,bottom:-3.5,top:3.5});
  light.shadow.normalBias = .008;
  let state = turntablePose(0), accumulated = 0;
  function frameCamera(aspect) {
    camera.fov = 25;
    const distance = Math.max(9.95,14.6/aspect);
    const aimHeight = distance < 14.6 ? 1.035 : 1.17;
    camera.position.set(Math.sin(viewYaw),.146,Math.cos(viewYaw)).normalize().multiplyScalar(distance);
    camera.position.y += aimHeight;
    camera.lookAt(0,aimHeight,0);
    camera.far = 1100;
  }
  function advance(dt) {
    accumulated += Math.min(dt,.25)*HZ;
    const ticks = Math.floor(accumulated);
    accumulated -= ticks;
    if (ticks) state = turntablePose(state.tick+ticks);
  }
  function captureFrame() {
    state = turntablePose(state.tick+2);
    return {frame:state.tick/2,tick:state.tick,seconds:state.tick/HZ,done:false,position:{...state.position}};
  }
  return {get state() { return state; },input:{},advance,captureFrame,frameCamera};
}
