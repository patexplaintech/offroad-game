import {readFileSync} from 'node:fs';
import assert from 'node:assert/strict';
import {setupUI} from '../ui.mjs';
import {race} from '../race.mjs';
import {HZ} from '../physics.mjs';

class Element {
  style={};
  append() {}
  querySelector(){return new Element();}
  setAttribute(k,v){this[k]=v;}
}
const html=readFileSync(new URL('../index.html',import.meta.url),'utf8');
for(const dev of [false,true]) {
  const elements=Object.fromEntries([...html.matchAll(/id="([^"]+)"/g)].map(([,id])=>[id,new Element()]));
  const listeners=[];
  globalThis.window={addEventListener(type,fn){if(type==='keydown')listeners.push(fn);}};
  globalThis.document={getElementById:id=>elements[id],createElement:()=>new Element(),body:{classList:{toggle(){}}}};
  const r=race(true);
  const game={dev,race:r,settings(){},audio:{unlock(){}}};
  const hud=setupUI({},null,false,game);
  const state={s:110,tick:0,velocity:{x:0,z:0},wheels:[],speed:0,roll:0,onRoad:true,resets:1};
  function drive(pedal,n,step=0) {
    for(let i=0;i<n;i++){
      state.tick++;
      state.s+=step;
      state.position={x:0,z:-state.s};
      r.update(state,{drive:pedal});
    }
    hud.draw(state,{drive:pedal});
  }
  drive(1,3*HZ-1);
  assert.equal(elements.save.hidden,!dev);
  assert.equal(elements.toggle.hidden,!dev);
  assert.equal(elements.mode.textContent,dev?'● Rec':'');
  for(const fn of listeners)fn({code:'KeyP',target:{}});
  assert.equal(elements.panel.hidden,!dev);
  assert.notEqual(elements.cue.textContent,'Press R to recover');
  drive(1,1);
  assert.equal(elements.cue.textContent,'Press R to recover');
  drive(0,1);
  assert.notEqual(elements.cue.textContent,'Press R to recover');
  drive(-1,3*HZ);
  assert.equal(elements.cue.textContent,'Press R to recover');
  drive(-1,8*HZ-state.tick,-.05);
  assert.ok(!r.stalled && !r.penalty);
  assert.equal(+elements.keys.style.opacity,1);
  drive(1,18,.08);
  assert.equal(+elements.keys.style.opacity,.5);
  drive(1,18,.08);
  assert.equal(+elements.keys.style.opacity,0);
  r.phase='finish';r.finishTick=state.tick-90;
  hud.draw(state,{});
  assert.equal(elements.export.hidden,!dev);
  r.start();
  state.tick=0;
  hud.draw(state,{});
  assert.equal(+elements.keys.style.opacity,1);
}
console.log('Normal/dev controls, P, both pedals, hint fade, finish and restart passed');
