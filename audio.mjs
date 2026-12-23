import {clamp} from './terrain.mjs';

// Oscillator firing harmonics over filtered noise. Construct and resume the
// graph only in a user gesture. Audio never participates in the simulation.
export function sound() {
  let ctx,master,motor,wind,tyres,splash,voices,volume=.6,muted=false;
  const ramp=(param,to,t=.05)=>param.setTargetAtTime(to,ctx.currentTime,t);
  function gain(to) {
    const g=ctx.createGain();
    g.gain.value=0;
    g.connect(to);
    return g;
  }
  function unlock() {
    if(!window.AudioContext)return;
    if(ctx) {if(ctx.state==='suspended')ctx.resume();return;}
    ctx=new window.AudioContext();
    master=gain(ctx.destination);
    motor=gain(master);
    voices=[.5,1,2,3,4.01].map((n,i)=>{
      const tone=ctx.createOscillator(),level=gain(motor);
      tone.type=i===1?'triangle':'sine';
      level.gain.value=[.28,.58,.29,.14,.07][i];
      tone.connect(level);tone.start();
      return {tone,n};
    });
    const noise=ctx.createBuffer(1,ctx.sampleRate*3,ctx.sampleRate);
    const data=noise.getChannelData(0);
    let seed=917;
    for(let i=0;i<data.length;i++) {
      seed=(Math.imul(seed,1664525)+1013904223)>>>0;
      data[i]=seed/2147483648-1;
    }
    function band(freq,q) {
      const src=ctx.createBufferSource(),filter=ctx.createBiquadFilter(),level=gain(master);
      src.buffer=noise;src.loop=true;
      filter.type='bandpass';filter.frequency.value=freq;filter.Q.value=q;
      src.connect(filter).connect(level);src.start(0,freq/2000);
      return {filter,level};
    }
    wind=band(370,.55);tyres=band(690,1.1);splash=band(2650,.64);
    ctx.resume();
  }
  function update(state,input,paused) {
    if(!ctx)return;
    const v=Math.abs(state.speed),speed=clamp(v/30,0,1);
    const load=input.drive*state.speed>=0?Math.abs(input.drive||0):0;
    const gear=v<8?0:v<15?1:v<23?2:3;
    const rev=32+v*[12.3,7.1,4.9,3.8][gear]+load*11;
    const ground=state.wheels.filter(w=>w.grounded);
    const wet=ground.filter(w=>w.surface==='water').length/4;
    ramp(master.gain,muted || paused ? 0 : volume);
    ramp(motor.gain,.11+.16*load+.07*speed);
    for(const {tone,n} of voices)ramp(tone.frequency,n*rev,.092);
    ramp(wind.level.gain,.38*speed*speed);
    ramp(tyres.filter.frequency,state.surface==='mud'?245:state.surface==='water'?475:980);
    ramp(tyres.level.gain,ground.length*.045*speed*(input.handbrake?2:1));
    ramp(splash.level.gain,wet*Math.sqrt(speed)*.49);
  }
  return {unlock,update,volume(v){volume=v;},mute(){return muted=!muted;}};
}
