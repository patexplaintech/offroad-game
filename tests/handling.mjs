import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {createSimulation, HZ} from '../physics.mjs';
import {player} from '../replay.mjs';
import {road} from '../terrain.mjs';

const pass = JSON.parse(await readFile(new URL('../replays/pass.json',import.meta.url),'utf8'));
const flat = {
  vertices: new Float32Array([-200,0,100, 200,0,100, 200,0,-200, -200,0,-200]),
  indices: new Uint32Array([0,1,2, 0,2,3])
};
const heading = s => Math.atan2(s.forward.x,-s.forward.z);
const sideways = s => Math.abs(s.forward.x*s.velocity.z - s.forward.z*s.velocity.x);

// Measure displacement in 3D, including creep across the bank.
for (const mark of [64,225]) {
  const sim = await createSimulation(), replay = player(pass);
  let s = sim.state();
  while (s.s < mark) s = sim.step(replay.next());
  const start = sim.step({reset:true}).position;
  let drift = 0;
  for (let i=0; i<3*HZ; i++) {
    s = sim.step();
    const p = s.position;
    drift = Math.max(drift,Math.hypot(p.x-start.x,p.y-start.y,p.z-start.z));
  }
  assert.ok(drift < 0.1,'Hill hold slipped');
  const first = sim.step({drive:1}).speed;
  assert.ok(first >= 0 && first < 0.04,'Abrupt launch or rollback');
  for (let i=1; i<30; i++) s = sim.step({drive:1});
  assert.ok(s.speed > 1,'Brake stayed engaged');
  console.log(`At ${mark} m, peak parked motion ${drift.toFixed(4)} m, first launch tick ${first.toFixed(3)} m/s`);
  sim.free();
}

// A sustained key press should settle, and releasing it should shed yaw
// while carrying speed. Stop before the outer test-area recovery boundary.
for (const kmh of [50,70]) {
  const sim = await createSimulation(flat);
  let s = sim.state();
  while (s.speed*3.6 < kmh && s.tick < 300) s = sim.step({drive:1});
  assert.ok(s.speed*3.6 >= kmh);
  for (let i=0; i<75; i++) {
    s = sim.step({steer:1,drive:s.speed*3.6 < kmh ? 1 : 0});
    assert.ok(sideways(s) < 2 && Math.abs(s.roll) < 0.25,'Lost control at lock');
  }
  const start = s;
  for (let i=0; i<24; i++) s = sim.step();
  assert.equal(s.resets,1);
  assert.equal(s.steer,0);
  assert.ok(Math.abs(heading(s)-heading(start)) < 0.1,'Excess yaw after release');
  assert.ok(sideways(s) < 0.25 && s.speed > start.speed*0.95,'Unstable coast');
  sim.free();
}

// The same truck can catch a short slide and still trip over on a bad landing.
const slide = await createSimulation();
let peak = 0, state;
for (let t=0; t<=240; t++) {
  state = slide.step({drive:t<160 ? 1 : 0, steer:t<160 ? 0 : t<193 ? 1 : t<213 ? -1 : 0,
    handbrake:t>=160 && t<193});
  peak = Math.max(peak,sideways(state));
}
assert.ok(peak > 1 && sideways(state) < 0.25 && state.speed > 5 && state.resets === 1);
slide.free();

const jump = await createSimulation();
let air = 0, landed = false, roll = 0;
for (let t=0; t<450; t++) {
  const skid = t>=300 && t<390;
  const s = jump.step({drive:skid ? 0 : 1,steer:skid ? 1 : 0,handbrake:skid});
  assert.equal(s.resets,1);
  if (s.s > 70 && s.wheels.every(w=>!w.grounded)) air++;
  else if (air > 20) landed = true;
  if (landed) roll = Math.max(roll,Math.abs(s.roll));
}
assert.ok(roll > Math.PI/2,'Sideways landing could not tip the truck');
console.log(`Slide peaked at ${peak.toFixed(2)} m/s, caught at ${sideways(state).toFixed(2)} m/s. Bad landing reached ${(roll*180/Math.PI).toFixed(1)}° roll.`);
jump.free();

// Mirror the report's delayed keyboard driver. Its finish pose can miss a
// truck that went onto its side, bounced upright and crossed the line.
let maxRoll = 0;
for (const delay of [12,18]) {
  let clean = 0;
  for (const cap of [50,60,70,80,90]) for (let k=0; k<6; k++) {
    const sim = await createSimulation(), history = [];
    let s = sim.step(), onRoad = true;
    for (let t=0; t<3600 && s.s<298; t++) {
      history.push(s);
      const old = history.length > delay ? history.shift() : history[0];
      const look = 5 + Math.abs(old.speed)*0.55;
      const target = road(old.s+look, Math.sin(t/70+k*1.05));
      const angle = Math.atan2(target.x-old.position.x,old.position.z-target.z)-heading(old);
      const error = Math.atan2(Math.sin(angle),Math.cos(angle));
      const limit = old.s>105 && old.s<165 ? Math.min(cap,52) : cap;
      const speed = old.speed*3.6;
      s = sim.step({
        steer: Math.abs(error)>0.05 ? Math.sign(error) : 0,
        drive: speed<limit ? 1 : speed>limit+10 ? -1 : 0
      });
      maxRoll = Math.max(maxRoll,Math.abs(s.roll));
      onRoad &&= s.onRoad;
      assert.ok(s.resets===1 && Math.abs(s.roll)<=1.2,
        `Rollover or recovery at ${s.s.toFixed(1)} m, cap ${cap}, delay ${delay}, phase ${k}`);
    }
    assert.ok(s.s>=298);
    if (onRoad) clean++;
    sim.free();
  }
  assert.ok(clean >= (delay===12 ? 28 : 20), `Only ${clean}/30 on road at ${delay/HZ} s`);
}
console.log(`Peak absolute roll across all ticks of 60 laps: ${(maxRoll*180/Math.PI).toFixed(1)}°`);
