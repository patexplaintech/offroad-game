import { HZ, controls } from './physics.mjs';

// Each change replaces the held keys. Reset and tuning changes last one tick.
export function recorder() {
  const data = {version: 1, hz: HZ, ticks: 0, changes: []};
  let lastDrive=0, lastSteer=0, lastBrake=false;
  return {
    data,
    record({drive = 0, steer = 0, handbrake = false, reset, tune}) {
      // Fractional steering can collide with a pedal change in a packed key.
      if (drive!==lastDrive || steer!==lastSteer || handbrake!==lastBrake || reset || tune) {
        const change = {tick: data.ticks, drive, steer, handbrake};
        if (reset) change.reset = true;
        if (tune) change.tune = {...tune};
        data.changes.push(change);
        lastDrive=drive; lastSteer=steer; lastBrake=handbrake;
      }
      data.ticks++;
    }
  };
}

function validate(data) {
  const axis = n => [-1,0,1].includes(n);
  if (data?.version !== 1 || data.hz !== HZ || !Number.isSafeInteger(data.ticks)
      || data.ticks < 0 || !Array.isArray(data.changes)) throw Error('Invalid replay header');
  let last = -1;
  for (const {tick,drive,steer,handbrake,reset,tune} of data.changes) {
    if (!Number.isInteger(tick) || tick <= last || tick >= data.ticks || !axis(drive)
        || !Number.isFinite(steer) || Math.abs(steer)>1 || typeof handbrake !== 'boolean'
        || (reset !== undefined && typeof reset !== 'boolean')) throw Error('Invalid replay input');
    last = tick;
    if (tune !== undefined) {
      if (!tune || typeof tune !== 'object' || Array.isArray(tune)) throw Error('Invalid tuning');
      for (const [key,value] of Object.entries(tune)) {
        if (!Object.hasOwn(controls,key) || !Number.isFinite(value)
            || value < controls[key].min || value > controls[key].max) throw Error('Invalid tuning');
      }
    }
  }
}

export function player(data) {
  validate(data);
  let tick = 0, index = 0, held = {};
  return {
    get done() { return tick === data.ticks; },
    next() {
      if (tick === data.ticks) throw Error('Replay ended');
      const change = data.changes[index];
      if (change?.tick !== tick++) return held;
      index++;
      const {drive,steer,handbrake} = change;
      held = {drive,steer,handbrake};
      return change;
    }
  };
}
