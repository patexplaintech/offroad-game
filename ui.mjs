import {visibleSize} from './viewport.mjs';
import {touchControls} from './touch.mjs';
import { controls, defaults, REST, HZ } from './physics.mjs';
import {clock} from './race.mjs';
import { BEND, LENGTH, clamp, sections } from './terrain.mjs';

const get = id => document.getElementById(id);
const driving = new Set(['KeyW','KeyS','KeyA','KeyD','ArrowUp','ArrowDown','ArrowLeft','ArrowRight','Space','KeyR']);

export function setupUI(recording, replay, capture, game) {
  const held = new Set(), ranges = {}, meters = [];
  let recover = false, changes, touch, touchReset=false;
  const isTouch=()=>document.body?.classList.contains?.('touch');
  function release() {
    held.clear();
    recover=touchReset=false;
    touch?.clear();
  }
  const panel = get('panel');
  const r=game?.race;
  // The standalone tuning harness has no race. The game opts in via its URL.
  const dev=game ? game.dev===true : true;
  get('toggle').hidden=!dev;
  panel.hidden=true;
  if(game) {
    const options=get('options');
    const {prefs,forced}=game.choice??{prefs:{quality:'High',volume:60,shake:35}};
    get('quality').disabled=!!forced;
    function change() {
      game.settings(prefs);
      try {
        const saved={...prefs};
        if(forced)saved.quality=JSON.parse(localStorage.getItem('black-pass.settings'))?.quality;
        localStorage.setItem('black-pass.settings',JSON.stringify(saved));
      } catch {}
    }
    for(const key of Object.keys(prefs)) {
      const el=get(key);
      if(!el)continue;
      el.value=prefs[key];
      el.oninput=()=>{prefs[key]=key==='quality'?el.value:el.valueAsNumber;change();};
    }
    game.settings(prefs);
    function showOptions(open) {
      options.hidden=!open;
      document.body.classList.toggle('settings-open',open);
      get('settingsButton').setAttribute('aria-expanded',String(open));
    }
    get('settingsButton').onclick=()=>showOptions(options.hidden);
    function pause() {
      showOptions(false);
      r.pause();release();
      game.silence?.(r.phase==='pause');
    }
    function start() {
      if(r.phase==='pause') {pause();return;}
      if(replay) {location.reload();return;}
      showOptions(false);
      changes=undefined;release();
      for(const key in defaults)showValue(key,defaults[key]);
      game.restart();
    }
    get('go').onclick=start;
    get('pause').onclick=pause;
    get('recover').onclick=()=>{
      if(!replay && !held.size && r.phase==='drive')touchReset=true;
    };
    function mute() {
      const muted=game.audio.mute();
      get('muted').hidden=!muted;
      get('mute').setAttribute('aria-pressed',String(muted));
      get('mute').setAttribute('aria-label',muted?'Unmute':'Mute');
    }
    get('mute').onclick=mute;
    if(get('steer').addEventListener) {
      touch=touchControls(get,()=>isTouch() && !replay && ['drive','count'].includes(r.phase));
    }
    get('again').onclick=()=>{r.phase='title';start();};
    get('export').onclick=()=>get('save').click();
    window.addEventListener('click',game.audio.unlock);
    window.addEventListener('keydown',e=>{
      if(e.ctrlKey || e.metaKey || e.altKey || e.repeat)return;
      game.audio.unlock();
      if(e.code==='KeyM')mute();
      if(e.code==='Escape')pause();
      if(e.code==='Enter' && !['BUTTON','SELECT','INPUT'].includes(e.target.tagName)
        && ['title','pause','finish'].includes(r.phase))start();
    });
    function interrupt() {
      release();
      if(!capture && (!replay || isTouch()) && ['drive','count'].includes(r.phase))pause();
    }
    window.addEventListener('blur',interrupt);
    window.addEventListener('pagehide',interrupt);
    document.addEventListener?.('visibilitychange',()=>{if(document.hidden)interrupt();});
    function onResize() {
      if(!isTouch())return;
      const {width,height}=visibleSize(window);
      if(height>=width)interrupt();
      else release();
    }
    window.addEventListener('resize',onResize);
    window.addEventListener('gameviewport',onResize);
    window.addEventListener('orientationchange',release);
  }
  function toggle() {
    if(!dev)return;
    panel.hidden = !panel.hidden;
    get('toggle').setAttribute('aria-expanded',String(!panel.hidden));
  }
  get('toggle').onclick = toggle;
  window.addEventListener('keydown', event => {
    if (event.ctrlKey || event.metaKey || event.altKey) return;
    if (event.code === 'KeyP' && !event.repeat) toggle();
    if (!driving.has(event.code) || replay || r && !['drive','count'].includes(r.phase)) return;
    event.preventDefault();
    touchReset=false;
    held.add(event.code);
    if (event.code === 'KeyR' && !event.repeat) recover = true;
  });
  window.addEventListener('keyup', event => held.delete(event.code));
  if(!game)window.addEventListener('blur',release);
  function sample() {
    const axis = (a,b) => Number(held.has(a) || held.has(b));
    const input = {
      drive: axis('KeyW','ArrowUp') - axis('KeyS','ArrowDown'),
      steer: axis('KeyD','ArrowRight') - axis('KeyA','ArrowLeft'),
      handbrake: held.has('Space'), reset:recover, tune:changes
    };
    if(!held.size && touch && !replay) {
      Object.assign(input,touch.sample());
      input.reset=recover || touchReset;
    }
    touchReset=false;
    recover = false;
    changes = undefined;
    return input;
  }

  function showValue(key,value) {
    const {input,output} = ranges[key];
    input.value = value;
    output.value = value + ' ' + controls[key].unit;
  }
  for (const [key,control] of Object.entries(controls)) {
    const label = document.createElement('label');
    label.innerHTML = '<span class="row">' + control.label + '<output></output></span><input type="range">';
    const input = label.querySelector('input');
    const {min,max,step,value} = control;
    Object.assign(input,{min,max,step,disabled:!!replay});
    input.setAttribute('aria-label',control.label);
    ranges[key] = {input,output:label.querySelector('output')};
    showValue(key,value);
    input.oninput = () => {
      changes ??= {};
      changes[key] = input.valueAsNumber;
      showValue(key,changes[key]);
    };
    get('sliders').append(label);
  }
  get('defaults').hidden = !!replay;
  get('defaults').onclick = () => {
    changes = {...defaults};
    for (const key in changes) showValue(key,changes[key]);
  };
  for (const corner of ['FL','FR','RL','RR']) {
    const item = document.createElement('div');
    item.innerHTML = corner + '<progress max="1" aria-label="' + corner + ' compression"></progress>';
    get('travel').append(item);
    meters.push(item.querySelector('progress'));
  }
  get('save').hidden = !dev || !!replay;
  get('save').onclick = () => {
    const a = document.createElement('a');
    a.href = URL.createObjectURL(new Blob([JSON.stringify(recording.data,null,2)],{type:'application/json'}));
    a.download = 'black-pass.json';
    a.click();
    setTimeout(() => URL.revokeObjectURL(a.href),1000);
  };

  function draw(state,input) {
    const {s,velocity,speed,wheels,roll,surface,onRoad,tuning} = state;
    get('distance').textContent = Math.floor(clamp(s,0,LENGTH));
    get('progress').style.transform = 'scaleX(' + clamp(s/LENGTH,0,1) + ')';
    get('speed').textContent = Math.round(3.6*Math.hypot(velocity.x,velocity.z));
    get('gear').textContent = speed < -0.25 ? 'R' : speed > 0.25 ? 'D' : 'N';
    const count = wheels.filter(w => w.grounded).length;
    get('surface').hidden=panel.hidden;
    get('surface').textContent = count ? surface : 'Airborne';
    if(r) {
      get('stage').textContent=sections[Math.min(3,r.splits.length)];
      get('timer').textContent=clock(r.time)+(r.penalty?'  +'+r.penalty/60+'s':'');
      const result=r.phase==='finish' && state.tick-r.finishTick>=90;
      const paused=r.phase==='pause',title=r.phase==='title',menu=title || paused || result;
      document.body.classList.toggle('menu',menu);
      document.body.classList.toggle('paused',paused);
      document.body.classList.toggle('result',result);
      get('screen').hidden=!menu;
      get('countdown').hidden=r.phase!=='count' && !(r.phase==='drive' && !replay && state.tick<40);
      get('countdown').textContent=r.countdown?Math.ceil(r.countdown/60):'GO';
      if(menu) {
        const name=result?clock(r.time):paused?'Paused':'Black<br> Pass';
        if(get('headline').innerHTML!==name)get('headline').innerHTML=name;
        get('eyebrow').textContent=result?(r.record?'New best time':'Finish  /  Black Pass'):paused?'Black Pass  /  Time trial':'Time trial   /   2.00 km';
        get('summary').textContent=r.best?'Personal best   '+clock(r.best.time)+(title?'   ·   Ghost on':''):result?'2.00 km   ·   Ridge summit':'Moss valley to the summit';
        get('splits').textContent=result?r.splits.map((t,i)=>'CP'+(i+1)+'  '+clock(t)).join(isTouch()?'\n':'  ·  '):'';
        get('go').textContent=paused?'Resume':replay?'Replay again':result?'Run again':'Start run';
        get('again').hidden=!paused;
        get('export').hidden=!dev || !result || !!replay;
        get('tips').hidden=result;
        get('settingsButton').hidden=result;
      }
    }
    get('mode').textContent = input.handbrake ? 'Handbrake' : replay ? 'Replay' : capture ? 'Capture' : dev ? '● Rec' : '';
    get('keys').style.opacity=clamp(1-(state.tick-8*HZ)/(.6*HZ),0,1);
    let cue = '';
    if(r && state.tick<r.until)cue=r.toast;
    else if (replay?.done) cue = 'Replay complete';
    else if (!onRoad || Math.abs(roll) > 1.2) cue = replay ? 'Off course' : 'Off course · R to recover';
    else if (s >= LENGTH) cue = replay ? 'Finish' : 'Finish · R to restart';
    else if (s >= 79 && s < BEND) cue = '↱  Tight right · ' + Math.ceil(BEND-s) + ' m';
    else if (s >= 40 && s < 71) cue = 'Jump · ' + Math.ceil(71-s) + ' m';
    else {
      const note=[[565,'↶  Hairpin left'],[955,'↷  Hairpin right'],[1190,'Deep water'],[1401,'Jump'],[1500,'↰  Left climb'],[2000,'Finish']].find(([m])=>m>s && m-s<85);
      if(note)cue=note[1]+' · '+Math.ceil(note[0]-s)+' m';
    }
    if(r?.phase==='finish' || s>LENGTH-20)cue='';
    if(r?.phase==='drive' && r.stalled && !replay?.done)cue='Press R to recover';
    if(isTouch())cue=cue.replace('Press R to recover','Tap Recover').replace('R to recover','Tap Recover');
    get('cue').textContent = cue;
    get('cue').hidden = !cue;
    if (!panel.hidden) {
      get('roll').textContent = 'Roll ' + (roll*180/Math.PI).toFixed(1) + '°';
      get('contacts').textContent = count + '/4 grounded';
      wheels.forEach((wheel,i) => meters[i].value = (REST-wheel.length)/(REST-0.11));
      if (replay) for (const key in tuning) showValue(key,tuning[key]);
    }
  }
  get('notice').hidden = true;
  return {sample,draw};
}
