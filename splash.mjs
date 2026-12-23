import * as T from 'three';
import {noise} from './weather.mjs';
import {DT} from './physics.mjs';

// A row spans the fan thrown off one tyre at one tick. Adjacent rows stay
// connected as they travel outwards and fall, including after leaving water.
export function waterSheets(grains) {
  const rows=25,cols=10,count=4*rows*cols;
  const positions=new T.BufferAttribute(new Float32Array(count*3),3).setUsage(T.DynamicDrawUsage);
  const profile=new T.BufferAttribute(new Float32Array(count*4),4).setUsage(T.DynamicDrawUsage);
  const geo=new T.BufferGeometry();
  geo.setAttribute('position',positions);
  geo.setAttribute('profile',profile);
  const index=new T.BufferAttribute(new Uint16Array(4*(rows-1)*(cols-1)*6),1).setUsage(T.DynamicDrawUsage);
  geo.setIndex(index);
  const mat=new T.ShaderMaterial({
    uniforms:{grains},
    transparent:true,depthWrite:false,side:T.DoubleSide,forceSinglePass:true,
    vertexShader:`attribute vec4 profile;
      varying vec4 sheet;
      void main(){
        sheet=profile;
        gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.);
      }`,
    fragmentShader:`uniform sampler2D grains;
      varying vec4 sheet;
      void main(){
        float age=sheet.x, v=sheet.y, phase=sheet.z;
        // Noise moves with the emitted row. Stretch it along the flow near
        // the tread, then break the crest into patches as the sheet thins.
        vec2 uv=vec2(phase*.083,v*.55);
        vec4 swell=texture2D(grains,uv*.65);
        vec4 grain=texture2D(grains,uv*2.35+.028*swell.rg);
        float froth=grain.g*.42+grain.b*.29+swell.r*.29;
        float rim=v+.42*(swell.g-.5)+.35*(grain.g-.5);
        float edge=smoothstep(.01,.22,v)*(1.-smoothstep(.59,.99,rim))*(1.-smoothstep(.86,1.,v));
        float fade=1.-smoothstep(.055,.68,age+.4*(.5-swell.r));
        float foam=smoothstep(.26,.76,froth+v*.11);
        float opacity=(.05+.45*foam)*edge*fade*sheet.w;
        vec3 tint=mix(vec3(.14,.23,.29),vec3(1.12,1.14,1.07),foam);
        gl_FragColor=vec4(tint,opacity);
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
      }`
  });
  const mesh=new T.Mesh(geo,mat);
  mesh.frustumCulled=false;
  const history=Array.from({length:4},()=>Array.from({length:rows},()=>({
    p:new T.Vector3(),dir:new T.Vector3(),strength:0
  })));
  let tick=0;
  function begin(state,reset) {
    tick=state.tick;
    for(const fan of history) {
      if(reset) for(const row of fan) row.strength=0;
      fan[tick%rows].strength=0;
    }
  }
  function emit(i,p,dir,along,speed,slip) {
    const row=history[i][tick%rows];
    row.p.copy(p);
    row.dir.copy(dir);
    row.along=along;
    row.strength=speed;
    row.slip=slip;
  }
  function sync() {
    let n=0;
    for(const [wheel,fan] of history.entries()) {
      const sign=wheel%2 ? 1 : -1;
      for(let j=0;j<rows;j++) {
        const row=fan[(tick-j+rows)%rows],base=(wheel*rows+j)*cols;
        const t=j*DT,phase=(tick-j)*.37+wheel*9;
        const {strength,p,dir,slip,along}=row;
        if(!strength) continue;
        // Connect only consecutive wet contacts. Never span dry ground,
        // airborne wheels or a discontinuity after recovery.
        if(j && fan[(tick-j+1+rows)%rows].strength) {
          for(let k=1;k<cols;k++) {
            const i=base+k;
            index.setXYZ(n,i-cols-1,i-cols,i);
            index.setXYZ(n+3,i-cols-1,i,i-1);
            n+=6;
          }
        }
        const surge=.88+.25*noise(phase*1.12,wheel);
        const end=(j>0 && !fan[(tick-j+1+rows)%rows].strength) ||
          (j<rows-1 && !fan[(tick-j-1+rows)%rows].strength);
        for(let k=0;k<cols;k++) {
          const v=k/(cols-1);
          const out=sign*(.13+v*.14+t*strength*(.4+6.8*v*v+slip)*surge);
          const rise=t*strength*(.12+5.85*v+slip)*surge-5.6*t*t;
          const run=along*t*(.12+.22*v);
          positions.setXYZ(base+k,p.x+dir.x*run-dir.z*out,p.y+.064+rise,p.z+dir.z*run+dir.x*out);
          profile.setXYZW(base+k,j/(rows-1),v,phase,end?0:Math.min(1,strength*1.6));
        }
      }
    }
    mesh.visible=n>0;
    geo.setDrawRange(0,n);
    if(mesh.visible) positions.needsUpdate=profile.needsUpdate=index.needsUpdate=true;
  }
  return {mesh,begin,emit,sync};
}
