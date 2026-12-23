import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {createSimulation, DT} from '../physics.mjs';
import {player} from '../replay.mjs';
import {createSession} from '../session.mjs';
import {locate, road, surfaceAt, LENGTH, width} from '../terrain.mjs';

const pass = JSON.parse(await readFile(new URL('../replays/pass.json',import.meta.url),'utf8'));
const noop = () => {};
const noLiveInput = () => assert.fail('Live input during replay');

for (let s = 0; s <= LENGTH; s += 0.5) {
  for (const lateral of [-20,-width(s),0,width(s),20]) {
    const p = locate(road(s,lateral));
    assert.ok(Math.abs(p.s-s) < 1e-6 && Math.abs(p.offset-lateral) < 1e-6);
  }
}
assert.ok(surfaceAt(0).friction > surfaceAt(190).friction);
assert.ok(surfaceAt(190).friction > surfaceAt(260).friction);

const capture = await createSession(undefined,pass);
const realtime = await createSession(undefined,pass);
let calls = 0;
for (let frame = 1; frame <= pass.ticks/2; frame++) {
  const result = capture.captureFrame(noLiveInput,() => calls++);
  assert.equal(result.tick,frame*2);
  assert.equal(result.seconds,frame/30);
  assert.equal(result.done,frame === pass.ticks/2);
}
assert.equal(calls,pass.ticks);
assert.equal(capture.captureFrame(noLiveInput,noop).tick,pass.ticks);
for (let i = 0; i < 300; i++) realtime.advance(i%2 ? 0.036 : 0.09,noLiveInput,noop);
assert.deepEqual(realtime.state,capture.state);
capture.free();
realtime.free();
const odd = await createSession(undefined,{...pass,ticks:3,changes:[pass.changes[0]]});
odd.captureFrame(noLiveInput,noop);
const terminal = odd.captureFrame(noLiveInput,noop);
assert.equal(terminal.seconds,2/30);
assert.equal(terminal.tick,3);
assert.equal(terminal.done,true);
assert.deepEqual(odd.captureFrame(noLiveInput,noop),terminal);
odd.free();

const live = await createSession();
const tune = {spring:38000, damping:4100, grip:0.95, engine:9700, steering:2.3};
let slip = 0;
for (let t = 0; t < 320; t++) {
  const input = {
    drive:t < 160 ? 1 : t >= 260 ? -1 : 0,
    steer:t < 160 ? 0 : t < 193 ? 1 : t < 213 ? -1 : 0,
    handbrake:t >= 160 && t < 193,
    reset:t === 250,
    tune:t === 15 ? tune : undefined
  };
  live.advance(DT,() => input,noop);
  const {wheels,forward,velocity,offset,speed} = live.state;
  const sideways = Math.abs(forward.x*velocity.z - forward.z*velocity.x);
  if (t === 40) assert.ok(wheels[0].length > wheels[2].length + 0.04,'No throttle squat');
  if (t === 190) assert.ok(wheels[0].length < wheels[1].length,'No cornering lean');
  if (t >= 190 && t < 215) slip = Math.max(slip,sideways);
  if (t === 240) assert.ok(slip > 0.5 && sideways < 0.25,'Slide did not break away and settle');
  if (t === 250) assert.ok(Math.abs(offset)<0.01 && Math.abs(speed)<0.1);
}
assert.ok(live.state.speed < -1,'Reverse did not engage');
assert.deepEqual(live.state.tuning,tune);
const saved = JSON.parse(JSON.stringify(live.recording.data));
const copy = await createSession(undefined,saved);
while (!copy.replay.done) copy.captureFrame(noLiveInput,noop);
assert.deepEqual(copy.state,live.state);
assert.throws(() => player({...saved,hz:30}));
assert.throws(() => player({...saved,changes:[{...saved.changes[0],tune:{grip:100}}]}));
live.free();
copy.free();

// Recover in the middle of the corner, on the side slope and on the old runout.
for (const t of [610,870,1046]) {
  const sim = await createSimulation(), inputs = player(pass);
  for (let i = 0; i < t; i++) sim.step(inputs.next());
  const before = sim.state();
  const s = sim.step({reset:true});
  const heading = Math.atan2(s.forward.x,-s.forward.z);
  assert.ok(Math.abs(s.s - before.s) < 0.01);
  assert.ok(Math.abs(s.offset) < 0.01);
  assert.ok(Math.abs(heading-road(s.s).angle) < 0.01);
  assert.ok(Math.abs(s.speed) < 0.1);
  sim.free();
}
console.log('Passed road, grip, capture clock, replay, tuning, squat, lean, slide recovery, reverse and reset checks.');
