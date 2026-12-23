import * as T from 'three';
import {FXAAShader} from 'three/addons/shaders/FXAAShader.js';
import {ShaderPass} from 'three/addons/postprocessing/ShaderPass.js';
import {DT,RADIUS} from './physics.mjs';
import {clamp,depth} from './terrain.mjs';
import {waterSheets} from './splash.mjs';
import {random} from './weather.mjs';

export function finishPass(renderer) {
  // Three resolves multisampling before this pass and applies ACES after it.
  const fx=new ShaderPass({...FXAAShader,fragmentShader:FXAAShader.fragmentShader.replace(
    'gl_FragColor = ApplyFXAA( tDiffuse, resolution.xy, vUv );',`
    vec3 c=ApplyFXAA(tDiffuse,resolution.xy,vUv).rgb;
    float brightness=dot(c,vec3(.21,.72,.07));
    vec2 q=vUv-.5;
    c*=1.065-.46*dot(q,q);
    c=mix(vec3(brightness),c,1.045);
    c+=vec3(.002,.004,.006)*(1.-smoothstep(.04,.4,brightness));
    gl_FragColor=vec4(c,1.);`)});
  fx.setSize=(w,h)=>fx.uniforms.resolution.value.set(1/w,1/h);
  renderer.setEffects([fx]);
  return fx;
}

// Emit at the physics rate, even when the renderer skips a frame. A wheel's
// contact-point travel includes chassis yaw. Compare it with rolling distance
// and the steered heading to measure longitudinal and lateral scrub.
export function wheelSpray(grains) {
  let rng=random(825);
  const count=2048;
  const particles=Array.from({length:count},()=>({age:0,life:0,p:new T.Vector3(),v:new T.Vector3()}));
  const positions=new T.BufferAttribute(new Float32Array(3*count),3).setUsage(T.DynamicDrawUsage);
  const info=new T.BufferAttribute(new Float32Array(4*count),4).setUsage(T.DynamicDrawUsage);
  const geo=new T.BufferGeometry();
  geo.setAttribute('position',positions);
  geo.setAttribute('features',info);
  const mat=new T.ShaderMaterial({
    transparent:true,depthWrite:false,uniforms:{pixels:{value:720}},
    vertexShader:`attribute vec4 features;
      uniform float pixels;
      varying vec4 drop;
      void main(){
        drop=features;
        vec4 pos=modelViewMatrix*vec4(position,1.);
        gl_Position=projectionMatrix*pos;
        gl_PointSize=clamp(pixels*features.x*projectionMatrix[1][1]*.5/max(.1,-pos.z),1.,112.);
      }`,
    fragmentShader:`varying vec4 drop;
      void main(){
        vec2 p=gl_PointCoord*2.-1.;
        float r=length(p);
        float fine=step(.14,drop.x);
        float alpha=mix(1.-smoothstep(.5,1.,r),.068*pow(max(0.,1.-r*r),2.),fine);
        vec3 mud=vec3(.063,.029,.014)*drop.w;
        vec3 water=mix(vec3(.44,.57,.63),vec3(1.64,1.46,1.14),drop.w*.49);
        gl_FragColor=vec4(mix(mud,water,drop.z),alpha*drop.y*(1.-.3*drop.z));
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
      }`
  });
  const points=new T.Points(geo,mat);
  points.frustumCulled=false;
  const sheets=waterSheets(grains);
  points.add(sheets.mesh);
  points.renderOrder=1;
  const prior=Array.from({length:4},()=>({p:new T.Vector3(),spin:0}));
  const hub=new T.Vector3(),travel=new T.Vector3(),dir=new T.Vector3();
  let cursor=0,lastReset=-1;
  function tick(state) {
    if(!state.tick){rng=random(825);cursor=0;}
    const reset=!state.tick || lastReset!==state.resets;
    lastReset=state.resets;
    sheets.begin(state,reset);
    for(const drop of particles) {
      if(reset) drop.life=0;
      if(drop.age>=drop.life) continue;
      drop.p.addScaledVector(drop.v,DT);
      drop.v.multiplyScalar(drop.size>.14?.94:.985);
      drop.v.y-=DT*(drop.size>.14?3:10);
      drop.age+=DT;
    }
    state.wheels.forEach((w,i)=>{
      const prev=prior[i],sign=Math.sign(w.mount.x);
      hub.copy(w.mount);
      hub.y-=w.length+RADIUS;
      hub.applyQuaternion(state.rotation).add(state.position);
      travel.subVectors(hub,prev.p).multiplyScalar(1/DT);
      const roll=(w.spin-prev.spin)*RADIUS/DT;
      prev.p.copy(hub);
      prev.spin=w.spin;
      if(reset || !w.grounded || w.surface==='rock')return;
      const steer=w.front?state.steer:0;
      dir.set(Math.sin(steer),0,-Math.cos(steer)).applyQuaternion(state.rotation);
      const along=travel.dot(dir),cross=travel.x*dir.z-travel.z*dir.x;
      const slip=clamp(Math.hypot(cross,roll-along)/6,0,1);
      const speed=clamp((Math.abs(along)+Math.abs(cross)-.7)/19,0,1.3);
      if(!speed)return;
      const water=w.surface==='water';
      if(water) {
        const submersion=depth(state.s);
        hub.y+=submersion;
        sheets.emit(i,hub,dir,along,speed*(1+submersion*1.7),slip);
      }
      const n=Math.floor(rng()+speed*(water?3.6+slip*2:8+slip*9));
      for(let j=0;j<n;j++) {
        const drop=particles[cursor++%count],fine=rng()<(water?.8:.2);
        const out=sign*speed*(.46+rng()**1.4*(water?6.4:4.6)+slip*2);
        drop.age=0;
        drop.life=.26+rng()*.49;
        drop.water=Number(water);
        drop.p.copy(hub).addScaledVector(travel,-rng()*DT);
        drop.p.x-=dir.z*sign*.16;
        drop.p.z+=dir.x*sign*.16;
        drop.p.y+=.085;
        drop.v.copy(dir).multiplyScalar(along*(.08+rng()*.32));
        drop.v.x-=dir.z*out;
        drop.v.z+=dir.x*out;
        drop.v.y=speed*(.85+rng()*(water?5.26:4.3)+slip*1.7);
        drop.size=fine?.19+rng()*(water?.45:.44):.013+rng()**2*(water?.024:.113);
        drop.light=.27+1.38*rng();
      }
    });
  }
  function sync(height) {
    sheets.sync();
    mat.uniforms.pixels.value=height;
    let n=0;
    for(const d of particles) if(d.age<d.life) {
      const t=d.age/d.life;
      positions.setXYZ(n,d.p.x,d.p.y,d.p.z);
      info.setXYZW(n,d.size*(d.size>.14?1+t:1-t*.41),(1-t*t)*(d.water && d.size>.14 ? 1-t*.67 : 1),d.water,d.light);
      n++;
    }
    geo.setDrawRange(0,n);
    positions.needsUpdate=info.needsUpdate=true;
  }
  return {points,tick,sync};
}
