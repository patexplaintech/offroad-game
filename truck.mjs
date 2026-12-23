import * as THREE from 'three';
import { RADIUS } from './physics.mjs';

// Primitive blockout. Body and hubs share the local frame of the Rapier COM.
export function makeTruck() {
  const root = new THREE.Group();
  const paint = new THREE.MeshLambertMaterial({color: 0xff6816});
  const tyre = new THREE.MeshLambertMaterial({color: 0x202226});
  const frame = new THREE.MeshLambertMaterial({color: 0x353b40});
  const glass = new THREE.MeshLambertMaterial({color: 0x394955});
  const metal = new THREE.MeshLambertMaterial({color: 0x9fa6a8});
  const brake = new THREE.MeshBasicMaterial({color: 0x902818});
  const cube = new THREE.BoxGeometry();
  function box(parent, material, x,y,z, w,h,d) {
    const mesh = new THREE.Mesh(cube,material);
    mesh.position.set(x,y,z);
    mesh.scale.set(w,h,d);
    mesh.castShadow = mesh.receiveShadow = true;
    parent.add(mesh);
    return mesh;
  }

  box(root,frame,0,0.01,0, 1.42,0.32,4.54);
  box(root,paint,0,0.49,0, 1.94,0.69,4.48);
  box(root,glass,0,1.175,-0.47, 1.78,0.69,1.87);
  box(root,paint,0,1.56,-0.47, 1.85,0.14,1.97);
  box(root,frame,0,0.84,1.29, 1.74,0.025,1.62);
  for (const side of [-1,1]) {
    box(root,paint,side*0.86,1.17,0.405, 0.115,0.68,0.16);
    box(root,brake,side*0.77,0.52,2.245, 0.25,0.18,0.03);
    box(root,frame,0,0.11,side*2.25, 1.97,0.22,0.19);
  }
  const rubber = new THREE.CylinderGeometry(RADIUS,RADIUS,0.41,24).rotateZ(Math.PI/2);
  const hub = new THREE.CylinderGeometry(0.235,0.425/2,0.43,16).rotateZ(Math.PI/2);
  const corners = Array.from({length:4}, () => {
    const carrier = new THREE.Group(), wheel = new THREE.Group();
    carrier.add(wheel);
    root.add(carrier);
    const rim = new THREE.Mesh(hub,metal), tread = new THREE.Mesh(rubber,tyre);
    tread.castShadow = tread.receiveShadow = true;
    wheel.add(tread,rim);
    box(wheel,frame,0,0,0,0.44,0.36,0.073);
    const strut = box(root,metal,0,0,0,0.09,1,0.09);
    const arm = box(root,frame,0,0,0,0.58,0.1,0.15);
    return {carrier,wheel,strut,arm};
  });

  function update(state, braking) {
    root.position.copy(state.position);
    root.quaternion.copy(state.rotation);
    brake.color.setHex(braking ? 0xff4022 : 0x902818);
    state.wheels.forEach(({mount,length,front,spin},i) => {
      const {carrier,wheel,strut,arm} = corners[i];
      const {x,y,z} = mount;
      carrier.position.set(x,y-length,z);
      carrier.rotation.y = front ? -state.steer : 0;
      wheel.rotation.x = -spin;
      strut.position.set(x*0.72, y-length/2, z);
      strut.scale.y = length;
      arm.position.set(x*0.75,y-length,z);
    });
  }
  return {root,update};
}

// The loader is optional so a failed import or asset still leaves a drivable truck.
export async function loadTruck(box = false, progress) {
  if (box) return makeTruck();
  try {
    const {GLTFLoader} = await import('./vendor/three/addons/loaders/GLTFLoader.js');
    const gltf = await new GLTFLoader().loadAsync(new URL('./assets/truck.glb',import.meta.url).href,progress);
    return rigTruck(gltf.scene);
  } catch (error) {
    console.warn('Could not load assets/truck.glb. Using the box truck.',error);
    return makeTruck();
  }
}

// All pivots in the GLB are in the local frame of the physics body.
export function rigTruck(root) {
  function part(name) {
    const object = root.getObjectByName(name);
    if (!object) throw Error('Missing truck part ' + name);
    return object;
  }
  const body = part('Body');
  const steering = part('SteeringWheel');
  const axis = new THREE.Vector3().fromArray(steering.userData.steeringAxis).normalize();
  let brake;
  root.traverse(mesh => {
    if (!mesh.isMesh) return;
    mesh.castShadow = mesh.receiveShadow = !mesh.material.transparent;
    if (mesh.material.transparent) mesh.material.depthWrite = false;
    if (mesh.material.name === 'Brake') brake = mesh.material;
  });

  // The links are authored from their fixed pivot towards the axle at ride height.
  function linkToBeam(link,beam) {
    const dz = beam.position.z - link.position.z;
    const direction = new THREE.Vector3(0,beam.position.y-link.position.y,dz);
    const length = direction.length();
    direction.normalize();
    const target = new THREE.Vector3();
    return y => {
      target.set(0,y-link.position.y,dz);
      link.scale.setScalar(target.length()/length);
      link.quaternion.setFromUnitVectors(direction,target.normalize());
    };
  }

  const axles = ['F','R'].map(end => {
    const beam = part('Axle_'+end);
    const shaft = linkToBeam(part('Shaft_'+end),beam);
    const corners = ['L','R'].map(side => {
      const key = end+side;
      const wheel = part('Wheel_'+key);
      const spring = part('Spring_'+key), damper = part('Damper_'+key);
      const height = spring.position.y - beam.position.y;
      const link = part('Link_'+key);
      return {wheel,spring,damper,height,link,moveLink:linkToBeam(link,beam)};
    });
    return {beam,shaft,corners};
  });
  function update(state, braking) {
    root.position.copy(state.position);
    root.quaternion.copy(state.rotation);
    steering.quaternion.setFromAxisAngle(axis,-state.steer*4);
    if (brake) brake.emissiveIntensity = braking ? 3 : 0.72;
    axles.forEach(({beam,corners,shaft},i) => {
      const left = state.wheels[2*i], right = state.wheels[2*i+1];
      const ly = left.mount.y-left.length, ry = right.mount.y-right.length;
      const slope = (ry-ly)/(right.mount.x-left.mount.x);
      beam.position.y = (ly+ry)/2;
      beam.rotation.z = Math.atan(slope);
      beam.scale.x = Math.hypot(1,slope);
      shaft(beam.position.y);
      for (const [j,corner] of corners.entries()) {
        const {wheel,spring,damper,height,link,moveLink} = corner;
        const {mount,length,front,spin} = j ? right : left;
        wheel.position.set(mount.x,mount.y-length,mount.z);
        wheel.rotation.set(-spin,front ? -state.steer : 0,0,'YXZ');
        // Interpolate along the tilted beam at each inboard spring seat.
        const seatY = beam.position.y+slope*spring.position.x;
        spring.scale.y = damper.scale.y = (mount.y-seatY)/height;
        moveLink(beam.position.y+slope*link.position.x);
      }
    });
  }
  return {root,update,body};
}

// Retain the GLB geometry, pivots and named finishes. Clear coat catches the
// bright sky at grazing angles, while the underlying orange stays diffuse.
export function wetFinishes(truck) {
  const paints=new Map();
  truck.root.traverse(o=>{
    if(!o.isMesh)return;
    const m=o.material;
    switch(m.name) {
      case 'Expedition orange':
        if(!paints.has(m)) {
          const paint=new THREE.MeshPhysicalMaterial();
          THREE.MeshStandardMaterial.prototype.copy.call(paint,m);
          paint.defines={STANDARD:'',PHYSICAL:''};
          paint.color.setRGB(1,.104,.002);
          paint.metalness=.31;
          paint.roughness=.24;
          paint.clearcoat=.62;
          paint.clearcoatRoughness=.19;
          paint.envMapIntensity=1.24;
          paints.set(m,paint);
        }
        o.material=paints.get(m);
        break;
      case 'Smoked glass':
        m.opacity=.46;
        m.roughness=.066;
        m.metalness=.34;
        m.envMapIntensity=1.62;
        break;
      case 'Rubber':
      case 'Tread':
        m.roughness=m.name==='Tread'?.51:.63;
        m.metalness=0;
        m.envMapIntensity=.55;
        break;
      case 'Exposed alloy':
      case 'Brushed steel':
      case 'Gunmetal':
        m.metalness=.83;
        m.roughness=m.name==='Gunmetal'?.32:.23;
        m.envMapIntensity=1.32;
        break;
    }
  });
}

// The ghost samples recorded transforms only. It has no physics body.
export function bestGhost(source,scene) {
  const root=source.root.clone();

  const film=new THREE.MeshBasicMaterial({color:0xc2ecff,transparent:true,opacity:.19,depthWrite:false});
  root.traverse(o=>{
    if(!o.isMesh)return;
    o.material=film;
    o.castShadow=o.receiveShadow=false;
  });
  const ghost=source.body?rigTruck(root):null;
  root.traverse(o=>{o.castShadow=o.receiveShadow=false;});
  scene.add(root);
  const p=new THREE.Vector3(),q=new THREE.Quaternion(),next=new THREE.Quaternion();
  return (path,state,time)=>{
    const t=Math.max(0,(time-1)/3),i=Math.floor(t),k=t-i;
    const a=path?.[i],b=path?.[i+1];
    root.visible=false;
    if(!a || !b)return;
    p.fromArray(a).lerp(root.position.fromArray(b),k);
    const distance=p.distanceTo(state.position);
    if(distance<1.5 || distance>110)return;
    root.visible=true;
    film.opacity=.19*Math.min(1,(distance-1.5)/3);
    q.fromArray(a,3).normalize().slerp(next.fromArray(b,3).normalize(),k);
    if(ghost) ghost.update({position:p,rotation:q,steer:a[7]+k*(b[7]-a[7]),
      wheels:state.wheels.map(w=>({...w,length:.427,spin:a[8]+k*(b[8]-a[8])}))},false);
    else {root.position.copy(p);root.quaternion.copy(q);}
  };
}

// These small parts sit behind the body and hubs at chase-camera distances.
// Keep their animation and all wheel pivots live across level changes.
export function smallParts(root,visible) {
  root.traverse(o=>{
    if(/^(Spring_|Damper_|Shaft_|Link_|SteeringWheel$)/.test(o.name))o.visible=visible;
  });
}

// The wheel primitives share each hub's local frame. Batch the eight finishes
// into a single vertex-coloured draw per moving wheel on the phone.
export function wheelDetail(root) {
  const hubs=[];
  let material;
  function batch(wheel) {
    const positions=[],normals=[],colors=[],indices=[];
    for(const {geometry,material} of wheel.children) {
      const {position,normal}=geometry.attributes;
      const start=positions.length/3;
      positions.push(...position.array);
      normals.push(...normal.array);
      for(let i=0;i<position.count;i++)material.color.toArray(colors,colors.length);
      for(const index of geometry.index.array)indices.push(start+index);
    }
    const geo=new THREE.BufferGeometry();
    geo.setAttribute('position',new THREE.Float32BufferAttribute(positions,3));
    geo.setAttribute('normal',new THREE.Float32BufferAttribute(normals,3));
    geo.setAttribute('color',new THREE.Float32BufferAttribute(colors,3));
    geo.setIndex(indices);
    material??=new THREE.MeshLambertMaterial({vertexColors:true});
    const merged=new THREE.Mesh(geo,material);
    wheel.add(merged);
    hubs.push([wheel,merged]);
  }
  return lite=>{
    if(!hubs.length && lite) {
      for(const key of ['FL','FR','RL','RR']) {
        const wheel=root.getObjectByName('Wheel_'+key);
        if(wheel)batch(wheel);
      }
    }
    for(const [wheel,merged] of hubs) {
      for(const child of wheel.children)child.visible=(child===merged)===lite;
    }
  };
}
