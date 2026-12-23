// Exercise actual key listeners and input sampling without a browser or WebGL.
import {setupUI} from '../ui.mjs';
import {createSession} from '../session.mjs';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';

class Element {
  style = {};
  children = [];
  append(child) { this.children.push(child); }
  querySelector(tag) { return this[tag] ??= new Element(); }
  setAttribute(name,value) { this[name]=value; }
}
const html = readFileSync(new URL('../index.html',import.meta.url),'utf8');
const elements = Object.fromEntries(Array.from(html.matchAll(/id="([^"]+)"/g),([,id])=>[id,new Element()]));
elements.panel.hidden = true;
globalThis.document = {getElementById:id=>elements[id], createElement:()=>new Element()};
const events = {};
globalThis.window = {performance, addEventListener:(type,fn)=>events[type]=fn};
const game = await createSession();
const ui = setupUI(game.recording,null,true);
const down = code=>events.keydown({code,preventDefault(){}});
const up = code=>events.keyup({code});
const frame = () => game.captureFrame(ui.sample,()=>{});
down('KeyP');
assert.equal(elements.panel.hidden,false);
assert.equal(elements.sliders.children.length,5);
const spring = elements.sliders.children[0].input;
spring.valueAsNumber = 47000;
spring.oninput();
down('ArrowUp');
down('KeyD');
for (let i=0; i<30; i++) frame();
assert.ok(game.state.steer>0 && game.state.speed>0 && game.state.tuning.spring===47000);
up('ArrowUp');
up('KeyD');
down('Space');
down('KeyR');
frame();
ui.draw(game.state,game.input);
assert.equal(elements.mode.textContent,'Handbrake');
assert.equal(game.state.resets,2);
assert.equal(game.input.reset,false);
assert.equal(elements.travel.children.length,4);
events.blur();
assert.equal(ui.sample().handbrake,false);
elements.defaults.onclick();
frame();
assert.equal(game.state.tuning.spring,36000);
game.free();
console.log('Simulated DOM events passed for arrows, WASD, P, slider, Space, R, blur and HUD.');

// Exercise the complete title/countdown/pause flow with separate listeners
// for driving keys and the menu, as in the browser.
const {race}=await import('../race.mjs');
const challenge=race(),live=await createSession(undefined,undefined,challenge.ready);
const clicks={},classes=new Set();
document.body={classList:{toggle(name,on){if(on)classes.add(name);else classes.delete(name);}}};
window.addEventListener=(type,fn)=>(clicks[type]??=[]).push(fn);
const fire=code=>clicks.keydown.forEach(fn=>fn({code,target:{},preventDefault(){}}));
let volume=0,unlocked=false;
const hud=setupUI(live.recording,null,false,{
  race:challenge,
  settings:p=>volume=p.volume,
  restart:()=>{live.restart();challenge.start();},
  audio:{unlock:()=>unlocked=true,mute:()=>true}
});
const draw=()=>hud.draw(live.state,live.input);
const step=()=>{live.captureFrame(hud.sample,challenge.update);draw();};
draw();
assert.ok(classes.has('menu') && !unlocked);
elements.options.hidden=true;
elements.settingsButton.onclick();
assert.ok(!elements.options.hidden);
elements.volume.valueAsNumber=43;
elements.volume.oninput();
assert.equal(volume,43);
fire('KeyM');
assert.ok(!elements.muted.hidden && unlocked);
fire('Enter');
step();
assert.equal(elements.countdown.textContent,3);
assert.ok(!classes.has('menu'));
fire('KeyW');
for(let i=0;i<100;i++)step();
assert.ok(live.state.speed>0);
const before=live.state;
fire('Escape');
step();
assert.ok(classes.has('menu'));
assert.deepEqual(live.state,before);
elements.go.onclick();
step();
assert.ok(live.state.tick>before.tick);
assert.equal(live.input.drive,0);
elements.pause.onclick();
elements.again.onclick();
step();
assert.equal(live.state.tick,0);
assert.equal(challenge.phase,'count');
assert.equal(live.recording.data.changes.length,0);
live.free();
console.log('Title, settings, mute, countdown, pause, resume and restart passed.');
