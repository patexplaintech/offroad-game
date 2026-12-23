import { createSimulation, HZ } from './physics.mjs';
import { player, recorder } from './replay.mjs';

export async function createSession(ground, data, ready) {
  const replay = data === undefined ? null : player(data);
  const sim = await createSimulation(ground);
  const recording = replay ? null : recorder();
  let state = sim.state(), input = {}, accumulated = 0, frame = 0;

  function tick(sample, follow) {
    if (replay?.done || (ready && !ready())) return;
    input = replay ? replay.next() : sample();
    recording?.record(input);
    state = sim.step(input);
    follow(state);
  }
  function advance(seconds,sample,follow) {
    accumulated += Math.min(seconds,0.25)*HZ;
    while (accumulated >= 1) {
      tick(sample,follow);
      accumulated--;
    }
  }
  function captureFrame(sample,follow) {
    // Hold the terminal pose for the remaining half-frame of an odd-length run.
    if (!replay?.done) frame++;
    tick(sample,follow);
    tick(sample,follow);
    return {frame, tick:state.tick, seconds:frame/30, done:!!replay?.done, position:{...state.position}};
  }
  function restart() {
    if(replay)return;
    state=sim.restart();
    input={};accumulated=frame=0;
    Object.assign(recording,recorder());
  }
  return {
    replay, recording, restart, advance, captureFrame, free:sim.free,
    get state() { return state; }, get input() { return input; }
  };
}
