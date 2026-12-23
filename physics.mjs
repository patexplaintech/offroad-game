import RAPIER from './vendor/rapier/rapier.mjs';
import { buildGround, road, locate, surfaceAt, clamp, LENGTH, width, depth, START, END, APRON } from './terrain.mjs';
import {rockFaces} from './roadside.mjs';

export const HZ = 60, DT = 1/HZ, MASS = 1800, RADIUS = 0.45;
export const REST = 0.55, MOUNT = 0.04, TRACK = 1.92, WHEELBASE = 3;
const LATERAL_GRIP = 1.7; // Ratio of lateral to longitudinal tyre capacity.
export const controls = {
  spring:   { label: 'Spring', min: 24000, max: 64000, step: 500, value: 36000, unit: 'N/m' },
  damping:  { label: 'Damping', min: 1500, max: 8500, step: 100, value: 4400, unit: 'N·s/m' },
  grip:     { label: 'Grip', min: 0.4, max: 1.5, step: 0.05, value: 1, unit: '×' },
  engine:   { label: 'Engine force', min: 4000, max: 15000, step: 100, value: 12000, unit: 'N' },
  steering: { label: 'Steering speed', min: 0.5, max: 4, step: 0.1, value: 4, unit: 'rad/s' }
};
export const defaults = Object.fromEntries(Object.entries(controls).map(([k,v]) => [k,v.value]));
const vec = (x,y,z) => ({x,y,z});
const add = (a,b) => vec(a.x+b.x, a.y+b.y, a.z+b.z);
const mul = (a,k) => vec(a.x*k, a.y*k, a.z*k);
const dot = (a,b) => a.x*b.x + a.y*b.y + a.z*b.z;
const cross = (a,b) => vec(a.y*b.z-a.z*b.y, a.z*b.x-a.x*b.z, a.x*b.y-a.y*b.x);
const unit = a => mul(a, 1/Math.max(1e-8, Math.sqrt(dot(a,a))));
function rotate(q,v) {
  const t = mul(cross(q,v),2);
  return add(v, add(mul(t,q.w),cross(q,t)));
}

let ready;
export async function createSimulation(ground = buildGround()) {
  await (ready ??= RAPIER.init());
  const world = new RAPIER.World(vec(0,-9.81,0));
  world.timestep = DT;
  // Group 1 is terrain and the two original hull shapes. Only the
  // rounded, zero-mass guard (4) meets the two roadside meshes (2).
  const terrain=0x0001ffff, groundOnly=0xffff0001;
  world.createCollider(RAPIER.ColliderDesc.trimesh(ground.vertices, ground.indices,
    RAPIER.TriMeshFlags.FIX_INTERNAL_EDGES).setCollisionGroups(terrain).setFriction(.65));
  function barrier({vertices,indices},friction) {
    if(!indices.length)return;
    // Weld adjacent panels and suppress internal edges on either winding.
    world.createCollider(RAPIER.ColliderDesc.trimesh(vertices,indices,
      RAPIER.TriMeshFlags.FIX_INTERNAL_EDGES_TWO_SIDED)
      .setCollisionGroups(0x00020004).setFriction(friction)
      .setFrictionCombineRule(RAPIER.CoefficientCombineRule.Min));
  }
  if(ground.rail)barrier(ground.rail,.30);
  if(ground.solids?.length)barrier(rockFaces(ground),.14);
  world.step(); // Populate the query pipeline before the first wheel cast.
  const body = world.createRigidBody(RAPIER.RigidBodyDesc.dynamic().setCanSleep(false)
    .setAngularDamping(0.45).setCcdEnabled(true));
  // Offset the shell above a low, heavy drivetrain. Keep the COM at the body origin.
  world.createCollider(RAPIER.ColliderDesc.cuboid(0.96,0.51,2.28).setTranslation(0,0.36,0)
    .setCollisionGroups(terrain)
    .setMassProperties(MASS, vec(0,-0.36,0), vec(3200,2200,1250), {x:0,y:0,z:0,w:1}), body);
  world.createCollider(RAPIER.ColliderDesc.cuboid(0.87,0.38,0.93)
    .setTranslation(0,1.25,-0.47).setCollisionGroups(terrain).setDensity(0), body);

  if(ground.rail || ground.solids?.length) {
    // Include tyre shoulders and round off the bumper corners. Centre
    // lateral impacts at drivetrain height to avoid a large roll impulse.
    world.createCollider(RAPIER.ColliderDesc.roundCuboid(.43,.01,1.44,.82)
      .setCollisionGroups(0x00040002).setDensity(0),body);
  }
  const tuning = {...defaults};
  const wheels = [-1,1].flatMap(end => [-1,1].map(side => ({
    mount: vec(side*TRACK/2, MOUNT, end*WHEELBASE/2), front: end < 0,
    length: REST, spin: 0, grounded: false, surface: 'rock'
  })));
  // Query at the new pose once. Draw these wheel heights now and use the
  // same contacts when computing the forces for the next fixed step.
  const contacts = new Map();
  function sampleContacts() {
    const pos = body.translation(), q = body.rotation();
    const down = rotate(q,vec(0,-1,0));
    contacts.clear();
    for (const wheel of wheels) {
      const ray = new RAPIER.Ray(add(pos,rotate(q,wheel.mount)),down);
      const hit = world.castRayAndGetNormal(ray,REST+RADIUS,true,undefined,groundOnly,undefined,body);
      wheel.grounded = !!hit && dot(hit.normal,down) < -0.25;
      wheel.length = wheel.grounded ? clamp(hit.timeOfImpact-RADIUS,0.11,REST) : REST;
      if (!wheel.grounded) continue;
      const point = ray.pointAt(hit.timeOfImpact);
      const section = surfaceAt(locate(point).s);
      wheel.surface = section.name;
      contacts.set(wheel,{point,normal:hit.normal,section});
    }
  }
  let inverted=0, launch = 0, steer = 0, tick = 0, resets = 0;
  function reset(s) {
    s = clamp(s,0,LENGTH);
    const p = road(s);
    const pitch = Math.atan(road(s+0.5).y-road(s-0.5).y);
    const a = -p.angle/2, b = pitch/2, c = Math.atan(p.bank)/2;
    const [sa,sb,sc] = [a,b,c].map(Math.sin), [ca,cb,cc] = [a,b,c].map(Math.cos);
    body.setRotation({x:ca*sb*cc+sa*cb*sc, y:sa*cb*cc-ca*sb*sc,
      z:ca*cb*sc-sa*sb*cc, w:ca*cb*cc+sa*sb*sc},true);
    const ride = REST + RADIUS - MOUNT - MASS*9.81/(4*tuning.spring);
    body.setTranslation(vec(p.x,p.y+ride/Math.cos(pitch)/Math.cos(2*c),p.z),true);
    body.setLinvel(vec(0,0,0),true);
    body.setAngvel(vec(0,0,0),true);
    body.resetForces(true);
    body.resetTorques(true);
    inverted=0;
    launch = 0;
    steer = 0;
    for (const w of wheels) w.spin = 0;
    sampleContacts();
    resets++;
  }
  reset(0);

  function step(input = {}) {
    if (input.tune) Object.assign(tuning, input.tune);
    const here = locate(body.translation());
    const up=rotate(body.rotation(),vec(0,1,0));
    inverted=up.y<.2 ? inverted+1 : 0;
    if (input.reset || inverted>75 || body.translation().y < road(here.s).y-3
        || Math.abs(here.offset)>APRON-2
        || here.s < START+3 || here.s > END-3) reset(input.reset && here.s>=LENGTH ? 0 : Math.min(here.s,LENGTH));
    const q = body.rotation(), velocity = body.linvel();
    const forward = rotate(q,vec(0,0,-1));
    const speed = dot(velocity,forward);
    // Once across the beam the marshal takes over, even on a held throttle.
    const arrived=locate(body.translation()).s>=LENGTH;
    if(arrived) input={drive:Math.abs(speed)>.7?-Math.sign(speed):0,handbrake:true};
    const sideways = dot(velocity,rotate(q,vec(1,0,0)));
    // Keep low-speed lock, then taper as 1/v² to bound lateral acceleration.
    // Unwind faster than we wind on, including the first half of a reversal.
    const maxAngle = 0.34/Math.sqrt(1 + (speed/11.8)**4);
    const goal = maxAngle*(input.steer || 0);
    const travel = tuning.steering * DT * (goal*steer < 0 || !goal ? 2 : 1);
    steer += clamp(goal-steer,-travel,travel);

    // Crossfade static traction into drive over 120 ms only after a stop.
    const pedal = input.drive || 0;
    const braking = pedal*speed < -0.65;
    const atRest = Math.hypot(speed,sideways) < 0.15;
    if (!pedal) launch = atRest && contacts.size >= 3 ? 0 : 1;
    else launch = Math.min(1, launch + DT/0.12);
    const drive = launch * pedal * tuning.engine * (pedal < 0 ? 0.68 : 1)
      * clamp(1 - (speed/(pedal < 0 ? 12 : 32))**2,0,1);
    body.resetForces(true);
    body.resetTorques(true);
    body.addForce(mul(velocity, -0.98*Math.sqrt(dot(velocity,velocity))),true);

    const water=depth(here.s);
    if(water && contacts.size) {
      const v=vec(velocity.x,0,velocity.z);
      body.addForce(mul(v,-water*270*Math.hypot(v.x,v.z)),true);
    }
    // Only dissipate yaw. Increase damping above the bicycle-model rate
    // for the current rack angle, so centring the wheels also sheds yaw.
    if (!input.handbrake && contacts.size >= 2) {
      const up = rotate(q,vec(0,1,0));
      const yawRate = dot(body.angvel(),up);
      const yawLimit = Math.abs(speed)*Math.tan(Math.abs(steer))/WHEELBASE;
      const excess = yawRate-clamp(yawRate,-yawLimit,yawLimit);
      body.addTorque(mul(up,-clamp(2500*yawRate + 30000*excess,-6000,6000)),true);
    }

    // At nominal ride height (0.84 m), shorten the 0.34 m roll lever
    // in proportion to extra grip. A severe skid restores full leverage.
    const rise = 0.34*(1 - 1/Math.max(1,tuning.grip));
    const rollCentre = (0.50 + rise) * clamp((10-Math.abs(sideways))/4,0,1);
    const pitchCentre = braking ? 0.30 : 0.18;
    for (const wheel of wheels) {
      const locked = !wheel.front && input.handbrake;
      if (!wheel.grounded) {
        if (!locked) wheel.spin += speed*DT/RADIUS;
        continue;
      }
      const {point,normal,section} = contacts.get(wheel);
      const v = body.velocityAtPoint(point);
      // The normal velocity includes the pitch and roll velocities at this corner.
      const load = clamp(tuning.spring*(REST-wheel.length)
        - tuning.damping*dot(v,normal),0,32000);
      const angle = wheel.front ? steer : 0;
      const heading = rotate(q,vec(Math.sin(angle),0,-Math.cos(angle)));
      const right = unit(cross(heading,normal)), longitudinal = cross(normal,right);
      const along = dot(v,longitudinal), across = dot(v,right);
      if (!locked) wheel.spin += along*DT/RADIUS;
      const limit = load * section.friction * tuning.grip;
      const lateralLimit = LATERAL_GRIP*limit;
      const drag = clamp(along*320,-95,95);
      let fx = drive/4 - drag;
      if (braking || locked) fx = -clamp(along*5400,-limit,limit)*(locked ? 0.78 : 0.9);
      else if (!pedal) fx -= clamp(along*1700,-180,180);
      // Limit low-speed stiffness for the fixed step. Grip changes peak
      // force while leaving the small-slip slope of the curve unchanged.
      const slip = across/Math.max(12,Math.abs(along));
      const stiffness = wheel.front ? 24 : 26;
      let fy = -lateralLimit * Math.tanh(slip*stiffness/tuning.grip) * (locked ? 0.55 : 1);
      if (launch < 1 && normal.y > 0.7) {
        // The tangential part of a vertical support force balances gravity
        // on either grade. Damp residual motion within the same grip budget.
        const support = load/normal.y;
        const holdX = support*longitudinal.y - 6000*along;
        const holdY = support*right.y - 6000*across;
        fx = drive/4 + launch*(fx-drive/4) + (1-launch)*holdX;
        fy = launch*fy + (1-launch)*holdY;
      }
      const scale = Math.min(1,limit/Math.max(1,Math.hypot(fx,fy/LATERAL_GRIP)));
      const tyre = add(mul(longitudinal,fx*scale),mul(right,fy*scale));
      body.addForceAtPoint(add(mul(normal,load),tyre),point,true);
      // Shift the tyre force up to the pitch centre, then move only its
      // chassis-lateral component the remaining distance to the roll centre.
      body.addTorque(mul(cross(normal,tyre),pitchCentre),true);
      const lateral = unit(cross(forward,normal));
      body.addTorque(mul(cross(normal,lateral),(rollCentre-pitchCentre)*dot(tyre,lateral)),true);
    }
    world.step();
    sampleContacts();
    tick++;
    return state();
  }

  function state() {
    const position = body.translation(), rotation = body.rotation(), velocity = body.linvel();
    const forward = rotate(rotation,vec(0,0,-1)), right = rotate(rotation,vec(1,0,0));
    const {s,offset} = locate(position);
    return {
      tick, resets, position, rotation, velocity, forward, s, offset, steer,
      speed: dot(forward,velocity), roll: Math.atan2(right.y,rotate(rotation,vec(0,1,0)).y),
      surface: surfaceAt(s).name, onRoad: Math.abs(offset) <= width(s),
      wheels: wheels.map(w => ({...w})), tuning: {...tuning}
    };
  }
  function restart() {
    tick=resets=0;
    Object.assign(tuning,defaults);
    reset(0);
    return state();
  }
  return {step, state, restart, free: () => world.free()};
}
