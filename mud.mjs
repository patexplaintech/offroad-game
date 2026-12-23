import * as T from 'three';
import {random} from './weather.mjs';
import {clamp,depth} from './terrain.mjs';

// Unwrap the body perimeter into two sides and two end panels. Each wet
// contact deposits a fan in the corresponding quarter of this persistent map.
export function mudCoat(truck) {
  const w=768,h=112, data=new Uint8Array(w*h);
  const map=new T.DataTexture(data,w,h,T.RedFormat);
  map.wrapS=T.RepeatWrapping;
  map.magFilter=map.minFilter=T.LinearFilter;
  map.needsUpdate=true;
  truck.body?.traverse(o=>{
    if(!o.isMesh || o.material.transparent || ['Brake','Marker','Driving lights'].includes(o.material.name)) return;
    const mat=o.material=o.material.clone();
    mat.customProgramCacheKey=()=> 'mud';
    mat.onBeforeCompile=shader=>{
      shader.uniforms.splatter={value:map};
      shader.vertexShader='varying vec3 panel;\n'+shader.vertexShader.replace('#include <begin_vertex>',
        '#include <begin_vertex>\n panel=position;');
      shader.fragmentShader='varying vec3 panel; uniform sampler2D splatter;\n'+shader.fragmentShader.replace('#include <color_fragment>',`
        #include <color_fragment>
        vec2 side=panel.xz/vec2(1.1,2.36);
        side/=max(.001,max(abs(side.x),abs(side.y)));
        float strip=abs(side.x)>.999 ? (side.x>0.? 2.36+2.36*side.y:9.28-2.36*side.y)
          : (side.y>0.?5.82-1.1*side.x:12.74+1.1*side.x);
        float dirt=texture2D(splatter,vec2(strip/13.84,(panel.y+.42)/2.22)).r;
        diffuseColor.rgb=mix(diffuseColor.rgb,vec3(.091,.042,.019)*(.6+.7*dirt),smoothstep(.035,.74,dirt)*.94);
      `).replace('#include <roughnessmap_fragment>','#include <roughnessmap_fragment>\n roughnessFactor=mix(roughnessFactor,.89,dirt);');
    };
  });
  let rng=random(348);
  function spot(x,y,r,k) {
    const cx=x*w/13.84,cy=(y+.42)*h/2.22;
    for(let i=Math.floor(cx-r);i<=cx+r;i++) for(let j=Math.max(0,Math.floor(cy-r));j<=cy+r && j<h;j++) {
      const a=1-((i-cx)**2+(j-cy)**2)/(r*r);
      if(a<=0)continue;
      const index=(i+w)%w+j*w;
      data[index]=Math.min(255,data[index]+k*Math.sqrt(a));
    }
  }
  function tick(state) {
    if(!state.tick) {data.fill(0);rng=random(348);map.needsUpdate=true;return;}
    const speed=clamp(Math.abs(state.speed)/16,0,1.5);
    if(speed<.04)return;
    state.wheels.forEach((wheel,i)=>{
      if(!wheel.grounded || wheel.surface==='rock') return;
      const sign=i%2?1:-1;
      const base=(sign>0?2.36:9.28)+wheel.mount.z*sign;
      if(wheel.surface==='water') {
        // Wash the submerged sill first, with less cleaning above the splash.
        const wash=depth(state.s)>.1?1.8:.36;
        if(state.tick%5===i) {
          const centre=Math.floor(base*w/13.84);
          for(let y=0;y<h;y++) for(let dx=-109;dx<=109;dx++) {
            const index=y*w+(centre+dx+w)%w;
            data[index]=Math.max(0,data[index]-Math.floor(wash*speed*14*(1-y/h)));
          }
        }
      } else {
        for(let j=0;j<7*speed;j++) {
          const reach=rng()**1.75*2.8;
          const x=base+sign*(reach-.52+state.steer*sign);
          const y=-.19+rng()**1.5*(.67+.67*speed)-.09*reach;
          spot(x,y,.7+3.3*rng()**3,44+108*rng());
        }
      }
      map.needsUpdate=true;
    });
  }
  return {tick,map};
}
