// Exercise the real boot path up to context creation, without a GPU. A
// missing context must leave the explanation visible even in portrait.
import assert from 'node:assert/strict';
import {pixelRatio,preferences,autoQuality} from '../quality.mjs';

globalThis.matchMedia=()=>({matches:false,addEventListener(){}});
globalThis.window={addEventListener(){}};
globalThis.location={};
const classes=new Set();
const elements={loaded:{},loadText:{},loader:{}};
globalThis.document={
  body:{classList:{
    add:key=>classes.add(key),contains:key=>classes.has(key),
    toggle:(key,on)=>on?classes.add(key):classes.delete(key)
  }},
  getElementById:id=>elements[id],addEventListener(){}
};
for(const [query,antialias] of [
  ['touch=1&quality=lite',true],['touch=1',true],['touch=1&quality=high',true],
  ['quality=lite',false],['quality=high',true]
]) {
  classes.clear();
  elements.loaded.hidden=false;
  elements.loadText.textContent='';
  location.search='?capture=1&'+query;
  let attributes;
  elements.view={getContext(type,options) {
    assert.equal(type,'webgl2');
    attributes=options;
    return null;
  }};
  await import('../boot.mjs?'+query);
  assert.equal(attributes.antialias,antialias);
  assert.equal(attributes.preserveDrawingBuffer,true);
  assert.ok(classes.has('failed') && elements.loaded.hidden && !elements.loader.hidden);
  assert.match(elements.loadText.textContent,/WebGL2/);
}

for(const [w,h] of [[667,375],[844,390],[1280,720]]) {
  for(const dpr of [1,2,3]) {
    const lite=pixelRatio('Lite',dpr,w,h,true);
    assert.ok(lite**2*w*h<=420001);
    if(w<=844)assert.ok(lite>.75 && lite<=1);
    assert.equal(pixelRatio('Balanced',dpr,w,h,true),1);
    assert.equal(pixelRatio('High',dpr,w,h,true),Math.min(2,dpr));
  }
}
assert.equal(preferences(new URLSearchParams('quality=auto'),false).forced,'Auto');
const auto=autoQuality();
for(let i=0;i<149;i++)assert.equal(auto.observe(16),undefined);
auto.observe(900); // A background interval starts a fresh window.
for(let i=0;i<149;i++)assert.equal(auto.observe(16),undefined);
assert.equal(auto.observe(16),'Balanced');
for(let i=0;i<150;i++)auto.observe(i%5===0?35:16);
assert.equal(auto.level,'Lite');
console.log('Phone and desktop context options, WebGL2 fallback, DPR caps and interrupted Auto sampling passed.');
