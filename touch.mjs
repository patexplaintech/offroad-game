// Each pointer owns either the steering strip or the pedal bank until release.
// Capture keeps events coming outside a button. Hit testing releases pressure
// immediately in the gap and lets one thumb slide between gas and brake.
export function touchControls(get, enabled) {
  const steer=get('steer');
  const pedals=['throttle','brake','handbrake'].map(get);
  const [gas,brake,handbrake]=pedals;
  const fingers=new Map();
  let wheel=0, driver;
  const contains=(rect,x,y)=>x>=rect.left && x<=rect.right && y>=rect.top && y<=rect.bottom;
  function turn(value) {
    wheel=value;
    steer.style.setProperty('--turn',value);
    steer.classList.toggle('pressed',value!==0);
  }
  const active=new Set();
  function highlight() {
    active.clear();
    for(const button of fingers.values())if(button)active.add(button);
    for(const button of pedals)button.classList.toggle('pressed',active.has(button));
  }
  function move(e) {
    const {pointerId:id,clientX:x,clientY:y}=e;
    if(id===driver) {
      const box=steer.getBoundingClientRect();
      const dx=(x-box.left)/box.width*2-1;
      const amount=Math.min(1,Math.max(0,(Math.abs(dx)-.09)/.61));
      turn(contains(box,x,y) && amount ? Math.sign(dx)*Math.round(amount*128)/128 : 0);
    } else if(fingers.has(id)) {
      fingers.set(id,pedals.find(b=>contains(b.getBoundingClientRect(),x,y)));
      highlight();
    }
  }
  function release(e) {
    if(driver===e.pointerId) {driver=undefined;turn(0);}
    if(fingers.delete(e.pointerId))highlight();
  }
  for(const button of [steer,...pedals]) {
    button.addEventListener('pointerdown',e=>{
      if(!enabled() || e.button!==0 || (button===steer && driver!==undefined))return;
      e.preventDefault();
      // A cancelled contact can disappear before capture is established.
      // Never latch a control unless subsequent events can reach it.
      try {button.setPointerCapture(e.pointerId);}
      catch(error) {if(error.name==='NotFoundError')return;throw error;}
      if(button===steer)driver=e.pointerId;
      else fingers.set(e.pointerId,button);
      move(e);
    });
    button.addEventListener('pointermove',move);
    for(const type of ['pointerup','pointercancel','lostpointercapture'])button.addEventListener(type,release);
  }
  return {
    clear() {driver=undefined;fingers.clear();turn(0);highlight();},
    sample() {
      return {drive:active.has(brake)?-1:+active.has(gas),steer:wheel,handbrake:active.has(handbrake)};
    }
  };
}
