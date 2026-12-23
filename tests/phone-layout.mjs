import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {watchViewport} from '../viewport.mjs';
import {touchControls} from '../touch.mjs';

// A custom property containing an unsupported unit can silently invalidate
// an otherwise valid declaration at computed-value time.
const css=readFileSync(new URL('../ui.css',import.meta.url),'utf8').replace(/\/\*[^]*?\*\//g,'');
assert.doesNotMatch(css,/dvh\b|:has\s*\(/i);
assert.match(css,/#view\s*\{[^}]*height:100vh/);
assert.match(css,/\.touch #view\s*\{[^}]*height:100%/);
assert.match(css,/\.touch\s*\{[^}]*height:var\(--h\)/);

class Element extends EventTarget {
  classes=new Set();
  classList={contains:k=>this.classes.has(k),toggle:(k,on)=>on?this.classes.add(k):this.classes.delete(k)};
  style={setProperty:(k,v)=>this.style[k]=v};
  getBoundingClientRect(){return this.rect;}
  setPointerCapture(id){this.captured=id;}
}
const body=new Element(),win=new EventTarget();
body.classes.add('touch');
Object.assign(win,{innerWidth:844,innerHeight:420});
const update=watchViewport(win,body);
update();
assert.equal(body.style['--h'],'420px');
win.innerHeight=340;
win.dispatchEvent(new Event('resize'));
assert.equal(body.style['--h'],'340px');

const browser=new EventTarget();
const visualViewport=Object.assign(new EventTarget(),{width:844,height:340});
Object.assign(browser,{visualViewport,innerWidth:844,innerHeight:420});
let renders=0;
browser.addEventListener('gameviewport',()=>renders++);
watchViewport(browser,body)();
assert.equal(body.style['--h'],'340px');
assert.ok(body.classes.has('compact'));
visualViewport.height=390;
visualViewport.dispatchEvent(new Event('resize'));
assert.equal(body.style['--h'],'390px');
assert.ok(!body.classes.has('compact'));
// An orientation event can precede the final measurements with no followup.
browser.dispatchEvent(new Event('orientationchange'));
Object.assign(visualViewport,{width:390,height:664});
await new Promise(resolve=>setTimeout(resolve,420));
assert.equal(body.style['--w'],'390px');
assert.equal(body.style['--h'],'664px');
assert.ok(body.classes.has('portrait'));
assert.equal(renders,3);

const elements={};
for(const [id,left,top,width,height] of [
  ['view',0,0,844,340],['steer',16,242,282,84],
  ['throttle',732,222,96,104],['brake',632,234,84,92],['handbrake',632,154,196,56],
  ['pause',776,10,52,52],['screen',0,0,844,340]
]) {
  const el=elements[id]=new Element();
  el.rect={left,top,width,height,right:left+width,bottom:top+height};
}
let enabled=true;
const controls=touchControls(id=>elements[id],()=>enabled);
function pointer(type,pointerId,clientX,clientY,target='view') {
  const event=Object.assign(new Event(type,{cancelable:true}),{pointerId,clientX,clientY,button:0});
  elements[target].dispatchEvent(event);
  return event.defaultPrevented;
}
function check(drive,steer,handbrake=false) {
  assert.deepEqual(controls.sample(),{drive,steer,handbrake});
}
assert.ok(!pointer('pointerdown',10,800,35,'pause'));
assert.ok(!pointer('pointerdown',11,25,300,'screen'));
enabled=false;
assert.ok(!pointer('pointerdown',12,20,225));
enabled=true;
assert.ok(!pointer('pointerdown',13,25,110));
assert.ok(!pointer('pointerdown',14,580,315));
assert.ok(pointer('pointerdown',1,8,180));
assert.ok(!pointer('pointerdown',2,365,320)); // one steering owner
assert.ok(pointer('pointerdown',3,840,280));
assert.ok(pointer('pointerdown',4,720,142));
check(1,-1,true);
pointer('pointermove',1,403,200);
pointer('pointermove',3,724,270); // neutral gap
check(0,1,true);
pointer('pointermove',3,621,270); // outside Brake
check(-1,1,true);
pointer('pointermove',3,700,216); // gap under Handbrake
pointer('pointermove',1,425,320);
check(0,0,true);
pointer('pointermove',3,800,336);
pointer('pointercancel',4);
check(1,0);
pointer('pointermove',3,845,300);
check(0,0);
pointer('pointermove',3,680,228);
pointer('pointermove',1,415,335);
check(-1,1);
pointer('lostpointercapture',3);
pointer('pointerup',1);
check(0,0);
elements.view.setPointerCapture=()=>{throw new DOMException('Ended','NotFoundError');};
pointer('pointerdown',5,8,230);
pointer('pointerdown',6,836,255);
check(0,0);
console.log('Legacy CSS, delayed viewport changes, expanded steering and pedal hit areas passed.');
