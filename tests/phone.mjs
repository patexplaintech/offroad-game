import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {autoQuality,preferences,pixelRatio} from '../quality.mjs';
import {setupUI} from '../ui.mjs';
import {race} from '../race.mjs';
import {player,recorder} from '../replay.mjs';
import {createSession} from '../session.mjs';

class Target {
  events={};
  addEventListener(type,fn){(this.events[type]??=[]).push(fn);}
  emit(type,props={}) {
    for(const fn of this.events[type]??[])fn({preventDefault(){},target:this,...props});
  }
}
class Element extends Target {
  classes=new Set();
  classList={toggle:(name,on)=>on?this.classes.add(name):this.classes.delete(name),contains:key=>this.classes.has(key)};
  style={setProperty:(name,value)=>this.style[name]=value};
  setAttribute(key,value){this[key]=value;}
  append(){}
  querySelector(){return new Element();}
  getBoundingClientRect(){return this.rect;}
  setPointerCapture(id){this.captured=id;}
}
const html=readFileSync(new URL('../index.html',import.meta.url),'utf8');
const els=Object.fromEntries([...html.matchAll(/id="([^"]+)"/g)].map(([,id])=>[id,new Element()]));
globalThis.window=Object.assign(new Target(),{performance});
globalThis.document=Object.assign(new Target(),{
  body:new Element(),getElementById:k=>els[k],createElement:()=>new Element()
});
document.body.classes.add('touch');
for(const [id,left,top,w,h] of [
  ['steer',0,200,200,80],['throttle',550,200,80,80],['brake',450,200,80,80],['handbrake',450,140,180,50]
])els[id].rect={left,top,width:w,right:left+w,bottom:top+h};
const r=race(true);
let muted=false,silent=false;
const ui=setupUI({},null,false,{race:r,settings(){},audio:{unlock(){},mute:()=>muted=!muted},silence:value=>silent=value});
function finger(id,type,pointerId,x=0,y=0) {
  els[id].emit('pointer'+type,{pointerId,button:0,clientX:x,clientY:y});
}
const sample=(drive,steer,handbrake=false,reset=false)=>assert.deepEqual(ui.sample(),{drive,steer,handbrake,reset,tune:undefined});
finger('throttle','down',1,560,210);
finger('steer','down',2,60,220);
const turn=ui.sample();
assert.ok(turn.steer<-.4 && turn.steer>-.6 && turn.drive===1);
finger('steer','move',2,196,220);
sample(1,1);
finger('handbrake','down',3,510,170);
sample(1,1,true);
window.emit('keydown',{code:'KeyA'});
sample(0,-1);
els.recover.onclick();
window.emit('keyup',{code:'KeyA'});
sample(1,1,true);
finger('throttle','move',1,530,212);
sample(-1,1,true);
finger('steer','move',2,220,220);
finger('throttle','move',1,10,200);
sample(0,0,true);
els.handbrake.emit('lostpointercapture',{pointerId:3});
finger('steer','move',2,5,215);
sample(0,-1);
finger('steer','cancel',2);
els.recover.onclick();sample(0,0,false,true);sample(0,0);
window.emit('keydown',{code:'KeyR'});
window.emit('keyup',{code:'KeyR'});
sample(0,0,false,true);
finger('throttle','down',4,580,235);
finger('throttle','down',5,580,235);
finger('throttle','up',5);
sample(1,0);
document.hidden=true;
document.emit('visibilitychange');
assert.ok(r.phase==='pause' && silent);
window.emit('blur');
assert.equal(r.phase,'pause');
document.hidden=false;
els.go.onclick();sample(0,0);
assert.ok(r.phase==='drive' && !silent);
els.mute.onclick();assert.ok(muted && els.mute['aria-pressed']==='true');
window.innerWidth=375;window.innerHeight=667;window.emit('resize');
assert.equal(r.phase,'pause');
els.go.onclick();finger('brake','down',7,490,225);
window.emit('orientationchange');sample(0,0);

// A turn and a pedal change used to produce the same packed value.
const tape=recorder();
tape.record({drive:1});tape.record({steer:1/3});
assert.equal(tape.data.changes.length,2);
for(const steer of [NaN,Infinity,-1.1,'0',null])
  assert.throws(()=>player({...tape.data,changes:[{tick:0,drive:0,steer,handbrake:false}]}));
const live=await createSession();
for(let i=0;i<160;i++) {
  live.captureFrame(()=>({...turn,steer:i<50?0:i<76?turn.steer:i<91?.625:0,handbrake:i>120}),()=>{});
}
const copy=await createSession(undefined,JSON.parse(JSON.stringify(live.recording.data)));
while(!copy.replay.done)copy.captureFrame(null,()=>{});
assert.deepEqual(live.state,copy.state);
live.free();copy.free();

const params=new URLSearchParams();
assert.equal(preferences(params,false).prefs.quality,'High');
assert.equal(preferences(params,true).prefs.quality,'Auto');
for(const level of ['Lite','Balanced','High']) {
  params.set('quality',level.toLowerCase());
  assert.equal(preferences(params,true).forced,level);
}
const auto=autoQuality();
const frames=(ms,n)=>{for(let i=0;i<n;i++)auto.observe(ms);return auto.level;};
assert.equal(frames(33,390),'Lite');
assert.equal(frames(16.7,119),'Lite');
assert.equal(frames(16.7,1),'Balanced');
assert.equal(frames(16.7,150),'High');
assert.equal(frames(25,150),'Balanced');
assert.equal(frames(16.7,510),'Balanced');
assert.equal(frames(34,150),'Lite');
assert.ok(pixelRatio('Lite',3,844,390)<1);
assert.equal(pixelRatio('High',3,844,390),2);
console.log('Touch, sliding, cancellation, keyboard, pause, rotation, analogue replay and Auto passed.');
