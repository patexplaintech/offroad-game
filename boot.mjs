import {watchViewport} from './viewport.mjs';
import {preferences} from './quality.mjs';

const get=id=>document.getElementById(id);
const params=new URLSearchParams(location.search);
const coarse=matchMedia('(pointer: coarse)');
const forced=params.get('touch')==='1';
const refresh=watchViewport(window,document.body);
let touched=false;
function layout() {
  document.body.classList.toggle('touch',forced || touched || coarse.matches);
  refresh();
}
function reveal(e) {
  if(!touched && (e.pointerType==='touch' || e.type==='touchstart')) {
    touched=true;
    layout();
  }
}
layout();
if(coarse.addEventListener)coarse.addEventListener('change',layout);
else coarse.addListener(layout);
window.addEventListener('pointerdown',reveal,true);
window.addEventListener('touchstart',reveal,{capture:true,passive:true});
for(const event of ['gesturestart','gesturechange','contextmenu','selectstart','dblclick']) {
  document.addEventListener(event,e=>{
    if(document.body.classList.contains('touch'))e.preventDefault();
  },{passive:false});
}

// Weight the large modules by their uncompressed file sizes. Dynamic imports
// reuse the browser module map, so there is only one request per dependency.
function progress(message,amount) {
  get('loaded').value=amount;
  get('loadText').textContent=message+' · '+Math.floor(amount)+'%';
}
function fail(message) {
  get('loaded').hidden=true;
  get('loadText').textContent=message;
  document.body.classList.add('failed');
}
async function boot() {
  const phone=document.body.classList.contains('touch');
  const choice=preferences(params,phone);
  const canvas=get('view');
  const context=canvas.getContext('webgl2',{
    // Lite draws directly into this buffer. MSAA must be requested at
    // creation, including when Auto starts on Lite or Settings selects it.
    alpha:true,antialias:phone || !['Lite','Auto'].includes(choice.prefs.quality),
    preserveDrawingBuffer:params.get('capture')==='1'
  });
  if(!context)return fail('Black Pass needs WebGL2. Enable hardware acceleration or try another browser or device.');
  let loaded=0;
  function complete(bytes) {
    loaded+=bytes;
    progress('Loading engine',60*loaded/6516292);
  }
  const [game]=await Promise.all([
    import('./main.mjs'),
    import('./vendor/three/three.core.js').then(()=>complete(1500994)),
    import('three').then(()=>complete(675006)),
    import('./vendor/rapier/rapier.mjs').then(()=>complete(4340292))
  ]);
  await game.start(params,context,choice,progress);
  get('loader').hidden=true;
}
boot().catch(error=>{
  fail(error.message);
  console.error(error);
});
