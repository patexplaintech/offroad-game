import {chips} from './trail.mjs';
import * as T from 'three';
import {clamp} from './terrain.mjs';

export function random(seed) {
  return () => {
    seed = Math.imul(1664525,seed) + 1013904223 >>> 0;
    return seed / 4294967296;
  };
}

// Periodic value noise. All octaves wrap at the same tile boundary.
const field = Float32Array.from({length:65536},random(917));
export function noise(x,y,mask=255) {
  const i=Math.floor(x), j=Math.floor(y);
  let u=x-i, v=y-j;
  u*=u*(3-2*u); v*=v*(3-2*v);
  const a=i&mask,b=(i+1)&mask,c=(j&mask)<<8,d=((j+1)&mask)<<8;
  return (field[c+a]*(1-u)+field[c+b]*u)*(1-v)+(field[d+a]*(1-u)+field[d+b]*u)*v;
}

function detailMap() {
  const rand=random(930),size=512, data=new Uint8Array(size*size*4);
  for(let y=0, k=0;y<size;y++) for(let x=0;x<size;x++) {
    let n=0, weight=.5;
    for(let p=8;p<=256;p*=2) {
      n+=weight*noise(x*p/size,y*p/size,p-1);
      weight*=.54;
    }
    data[k++]=clamp(128+(n-.53)*310,0,255);
    data[k++]=255*noise(x/8+48,y/8,63);
    data[k++]=255*noise(x/2,y/2,255);
    data[k++]=255*rand();
  }
  const t=new T.DataTexture(data,size,size);
  t.wrapS=t.wrapT=T.RepeatWrapping;
  t.generateMipmaps=true;
  t.minFilter=T.LinearMipmapLinearFilter;
  t.magFilter=T.LinearFilter;
  t.needsUpdate=true;
  return t;
}

const skyGLSL = `
uniform vec3 sunDir;
uniform sampler2D grains;
vec3 sky(vec3 d) {
  float h=max(d.y,0.);
  float a=max(0.,dot(d,sunDir));
  float hot=pow(a,19.);
  vec3 c=mix(vec3(.98,.90,.73),vec3(.085,.243,.46),1.-exp(-5.6*h));
  c+=vec3(1.,.55,.19)*hot*.55;
  vec2 uv=d.xz/(h+.085)*.084;
  vec4 n=texture2D(grains,uv);
  float clouds=smoothstep(.36,.65,n.r*.79+texture2D(grains,uv*3.12).r*.21);
  c=mix(c,mix(vec3(.385,.437,.478),vec3(1.24,.947,.638),hot+.23-n.g*.32),clouds*.88);
  // Forward scattering around the same direction used by the key and probe.
  // The cloud field breaks up the aureole without masking the luminous core.
  float angle2=max(0.,2.-2.*a);
  float halo=.48*exp(-43.*angle2)+2.1*exp(-370.*angle2)+5.4*exp(-2500.*angle2);
  c+=vec3(1.,.60,.22)*halo*(1.-.34*clouds);
  c+=vec3(1.,.87,.63)*24.*(1.-smoothstep(.000048,.00019,angle2));
  return mix(vec3(.049,.061,.068),c,smoothstep(-.16,.01,d.y));
}`;
export function weather(renderer,scene) {
  const sunDir=new T.Vector3(.56,.202,-.81).normalize();
  const uniforms={chips:{value:chips(T,random(455))},sunDir:{value:sunDir},grains:{value:detailMap()},haze:{value:1},
    detail:{value:1},plants:{value:1},shade:{value:1},bodyPose:{value:new T.Vector4()},lift:{value:0}};
  const dome=new T.Mesh(new T.SphereGeometry(850,32,16),new T.ShaderMaterial({
    uniforms,side:T.BackSide,depthWrite:false,
    vertexShader:`varying vec3 ray;
    void main(){ray=position; gl_Position=projectionMatrix*vec4(mat3(viewMatrix)*position,1.); gl_Position.z=gl_Position.w;}`,
    fragmentShader:`varying vec3 ray;
    ${skyGLSL}
    void main(){gl_FragColor=vec4(sky(normalize(ray)),1.);
    #include <tonemapping_fragment>
    #include <colorspace_fragment>
    }`
  }));
  dome.frustumCulled=false;
  dome.renderOrder=10;
  const probe=new T.Scene();
  probe.add(dome);
  const generator=new T.PMREMGenerator(renderer);
  scene.environment=generator.fromScene(probe,0,.1,1000,{size:128}).texture;
  generator.dispose();
  scene.environmentIntensity=.77;
  scene.add(dome);
  return uniforms;
}

// Use the same world coordinates for rain streaks, road shading and valley fog.
export function landscapeMaterial(uniforms,kind,code='',finish='',vertex='') {
  const m=new T.MeshLambertMaterial({vertexColors:kind!=='road',side:T.DoubleSide});
  m.customProgramCacheKey=()=>kind;
  m.onBeforeCompile=shader=>{
    Object.assign(shader.uniforms,uniforms);
    const varying='varying vec3 worldPt; varying vec2 routeUV;\n';
    shader.vertexShader=varying+shader.vertexShader.replace('#include <project_vertex>',`
      ${vertex}
      vec4 wp=vec4(transformed,1.);
      #ifdef USE_INSTANCING
        wp=instanceMatrix*wp;
      #endif
      worldPt=(modelMatrix*wp).xyz;
      routeUV=uv;
      #include <project_vertex>`);
    shader.fragmentShader=varying+skyGLSL+`
      uniform float haze,detail,shade,plants,lift;
      uniform sampler2D chips;
      uniform vec4 bodyPose;
      vec3 margin(vec3 p) {
        vec4 n=texture2D(grains,p.xz*.117);
        vec4 g=texture2D(grains,p.xz*.44);
        float moss=smoothstep(.39,.75,n.r*.73+g.r*.24+g.b*.12);
        return mix(vec3(.051,.049,.043),vec3(.089,.129,.024),plants*moss)*(.46+n.g*.34+g.b*.62);
      }
    `+shader.fragmentShader.replace('#include <normal_fragment_maps>',`
      vec3 eye=worldPt-cameraPosition;
      float dist=length(eye);
      vec3 ray=eye/max(dist,.001);
      vec3 wn=inverseTransformDirection(normal,viewMatrix);
      ${code}
    `).replace('#include <opaque_fragment>',`
      ${finish}
      float air=1.-exp(-.00285*max(0.,dist-12.));
      float valley=exp(-.053*max(worldPt.y+12.,0.));
      #ifdef BP_LITE
      float veil=valley*(1.-exp(-.007*max(0.,dist-28.)));
      #else
      float wisp=texture2D(grains,worldPt.xz*.0023+worldPt.y*vec2(.005,.029)).r;
      float vapor=smoothstep(.13,.74,wisp)*exp(-abs(worldPt.y+9.)*.095);
      valley+=vapor*.6;
      float veil=valley*(1.-exp(-.006*max(0.,dist-28.)));
      veil*=.88+.24*wisp;
      #endif
      float lightward=pow(max(0.,dot(ray,sunDir)),6.);
      vec3 mist=mix(vec3(.276,.416,.55),vec3(1.06,.693,.338),lightward);
      outgoingLight=mix(outgoingLight,mist,haze*clamp(air*.72+veil*.61,0.,.96));
      #include <opaque_fragment>`);
  };
  return m;
}
