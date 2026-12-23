import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {createSimulation, HZ, TRACK} from '../physics.mjs';
import {LENGTH, width} from '../terrain.mjs';
import {player} from '../replay.mjs';

const data = JSON.parse(await readFile(new URL('../replays/full.json', import.meta.url),'utf8'));

async function drive() {
  const sim = await createSimulation(), inputs = player(data);
  const surfaces = new Set();
  let top = 0, air = 0, roll = 0, deviation = 0, state;
  let airborne = false, jumps = 0;
  try {
    while (!inputs.done) {
      state = sim.step(inputs.next());
      const {velocity, wheels, offset} = state;
      top = Math.max(top, Math.hypot(velocity.x, velocity.z));
      roll = Math.max(roll,Math.abs(state.roll));
      const clear = wheels.every(w => !w.grounded);
      if (clear && !airborne) jumps++;
      if (clear) air++;
      airborne = clear;
      deviation = Math.max(deviation, Math.abs(offset));
      surfaces.add(state.surface);
      assert.equal(state.resets,1,'Unexpected recovery');
      assert.ok(Math.abs(offset)+TRACK/2 < width(state.s),'Left the road');
    }
    assert.ok(state.s >= LENGTH,'Did not finish');
    assert.deepEqual([...surfaces],['rock','mud','water']);
    assert.equal(jumps,2,'Expected two takeoffs');
    assert.ok(air > 10 && air < HZ*2,'Expected two short jumps');
    assert.ok(roll > 0.1 && roll < Math.PI/4,'Unexpected body roll');
    return {top, air, roll, deviation, state};
  } finally { sim.free(); }
}

const first = await drive(), second = await drive();
assert.deepEqual(first.state.position,second.state.position);
assert.deepEqual(first,second);
console.log(`Top speed (horizontal): ${(first.top*3.6).toFixed(2)} km/h
Airborne (all wheels clear): ${(first.air/HZ).toFixed(2)} s (${first.air} ticks)
Maximum absolute roll: ${(first.roll*180/Math.PI).toFixed(2)}°
Distance along road: ${first.state.s.toFixed(2)} m
Largest centreline deviation: ${first.deviation.toFixed(2)} m
Two replays end at the same position: yes (exact)
Final XYZ (m): ${Object.values(first.state.position).map(n => n.toFixed(5)).join(', ')}`);
