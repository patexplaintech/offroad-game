// The canvas receives near misses. Buttons, menus and the rotation overlay
// sit above it and keep their own pointer events.
export function touchControls(get, enabled) {
  const steer=get('steer'), view=get('view');
  const pedals=['throttle','brake','handbrake'].map(get);
  const [gas,brake,handbrake]=pedals;
  const fingers=new Map();
  let wheel=0, driver;
  const contains=(r,x,y)=>x>=r.left && x<=r.right && y>=r.top && y<=r.bottom;

  function steeringZone(x,y) {
    const r=view.getBoundingClientRect();
    return contains(steer.getBoundingClientRect(),x,y) ||
      (r && contains(r,x,y) && x<r.left+r.width/2 && y>=r.top+r.height/2);
  }
  function pedalAt(x,y) {
    const screen=view.getBoundingClientRect();
    if(screen && !contains(screen,x,y))return;
    // Give the outer edges more forgiveness. Keep an unassigned channel
    // between neighbours so the same point can never engage both pedals.
    for(const button of pedals) {
      const r=button.getBoundingClientRect();
      const margin=Math.min(24,r.width*.18);
      const inner=Math.min(4,r.width*.04);
      const left=button===gas?inner:margin;
      const right=button===brake?inner:margin;
      const top=button===handbrake?margin:button===brake?Math.min(12,r.width/7):3;
      const bottom=button===handbrake?3:margin;
      if(x>=r.left-left && x<=r.right+right && y>=r.top-top && y<=r.bottom+bottom)return button;
    }
  }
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
      turn(steeringZone(x,y) && amount ? Math.sign(dx)*Math.round(amount*128)/128 : 0);
    } else if(fingers.has(id)) {
      fingers.set(id,pedalAt(x,y));
      highlight();
    }
  }
  function release(e) {
    if(driver===e.pointerId) {driver=undefined;turn(0);}
    if(fingers.delete(e.pointerId))highlight();
  }
  for(const target of [view,steer,...pedals]) {
    target.addEventListener('pointerdown',e=>{
      if(!enabled() || e.button!==0)return;
      const {clientX:x,clientY:y,pointerId:id}=e;
      const steering=steeringZone(x,y);
      if(steering ? driver!==undefined : !pedalAt(x,y))return;
      e.preventDefault();
      // A cancelled contact can disappear before capture is established.
      try {target.setPointerCapture(id);}
      catch(error) {if(error.name==='NotFoundError')return;throw error;}
      if(steering)driver=id;
      else fingers.set(id,undefined);
      move(e);
    });
    target.addEventListener('pointermove',move);
    for(const type of ['pointerup','pointercancel','lostpointercapture'])target.addEventListener(type,release);
  }
  return {
    clear() {driver=undefined;fingers.clear();turn(0);highlight();},
    sample() {
      return {drive:active.has(brake)?-1:+active.has(gas),steer:wheel,handbrake:active.has(handbrake)};
    }
  };
}
