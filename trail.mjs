// Relief is entirely optical. The vertices under the contact patches are the
// same half-metre samples and diagonals used by the Rapier triangle mesh.
export const trail = `
  float s=routeUV.y;
  float border=texture2D(grains,routeUV*.066).r*2.4-1.2;
  float x=routeUV.x;
  vec4 basin=texture2D(grains,worldPt.xz*.028);
  vec4 earth=texture2D(grains,routeUV*vec2(.103,.069));
  vec4 gravel=texture2D(grains,routeUV*.37);
  vec4 grit=texture2D(grains,routeUV*1.61);
  vec4 cuts=texture2D(grains,routeUV*vec2(.49,.028));
  float edge=abs(x)+.93*(basin.r-.5)+.58*(earth.g-.5)+.21*(gravel.b-.5);
  float verge=smoothstep(3.45,5.42,edge);
  vec4 chipsMap=texture2D(chips,routeUV*.164);
  float scattered=smoothstep(.31,.71,earth.r*.54+gravel.r*.33+.24*verge);
  float chipsMask=scattered*(1.-smoothstep(13.,39.,dist));
  float mud=smoothstep(180.,183.4,s+border)*(1.-smoothstep(207.,211.3,s+border));
  float ford=smoothstep(251.1,252.5,s+border)*(1.-smoothstep(271.4,272.9,s+border));
  mud+=smoothstep(401.,404.,s+border)*(1.-smoothstep(465.,469.,s+border));
  mud+=smoothstep(871.,874.,s+border)*(1.-smoothstep(924.,928.,s+border));
  mud+=smoothstep(1098.,1102.,s+border)*(1.-smoothstep(1342.,1346.,s+border));
  mud+=smoothstep(1548.,1552.,s+border)*(1.-smoothstep(1600.,1604.,s+border));
  mud+=smoothstep(1728.,1732.,s+border)*(1.-smoothstep(1770.,1774.,s+border));
  ford+=smoothstep(755.,757.,s+border)*(1.-smoothstep(778.,780.,s+border));
  float sweep=.19*sin(s*.31)+.3*sin(s*.123)+.1*(cuts.r-.5);
  float track=abs(abs(x-sweep)-.96);
  track=min(track,abs(abs(x+.36*sin(s*.27)+.31)-2.37)+.065);
  float eroded=track+.065*(earth.g-.5)+.046*(gravel.b-.5);
  float course=1.-smoothstep(2010.,2044.,s);
  float rut=(1.-smoothstep(.12,.38,eroded))*course;
  float lip=(1.-smoothstep(.025,.145,abs(eroded-.276)))*course;
  float ripples=sin(43.*s+abs(x-sweep)*17.)*(1.-smoothstep(.045,.19,fwidth(s)));
  float grain=gravel.b*.33+grit.g*.22+gravel.a*.28+grit.b*.17;
  float pebble=smoothstep(.58,.78,gravel.g*.64+gravel.b*.36)*(1.-rut*.73);
  float level=.37*basin.r+.34*earth.r+.18*earth.g+.11*gravel.r;
  float wet=level+.14*rut+.09*mud-.17*verge;
  #ifdef BP_PHONE
  // A narrow muddy tyre groove should darken with moisture without
  // becoming a mirror along its entire length. Pool in broad hollows.
  wet-=.14*rut*mud;
  #endif
  float water=smoothstep(.691,.719,wet+.38*ford);
  float sheen=smoothstep(.42,.71,wet);
  float clay=clamp(.32+.78*mud+.66*(basin.r-.5)+rut*.31+.28*(earth.r-.5),0.,1.);
  vec3 albedo=mix(vec3(.106,.093,.079),vec3(.153,.069,.032),clay);
  albedo*=.36+earth.r*.41+grain*.78+cuts.r*.09;
  albedo*=1.+(grain-.5)*1.82+(earth.b-.5)*.34+(gravel.r-.5)*.42;
  albedo*=1.+(cuts.g-.5)*.52*rut+lip*.35-rut*(.31+.075*ripples);
  albedo=mix(albedo,vec3(.092,.087,.078)*(.18+gravel.b*2.),pebble*.78);
  albedo=mix(albedo,vec3(.047,.049,.044)*(.38+grain+earth.r*.5),verge);
  float scatter=chipsMask*(1.-.84*rut)*(1.-.66*mud);
  albedo=mix(albedo,vec3(.173,.166,.158)*(.33+chipsMap.b),scatter*chipsMap.b);
  albedo*=mix(1.,chipsMap.a,scatter);
  float wetEdge=smoothstep(4.36,5.55,mix(edge,abs(x),smoothstep(4.4,5.5,abs(x))));
  albedo=mix(albedo,margin(worldPt),wetEdge);
  albedo*=1.-sheen*.38;
  albedo=mix(albedo,vec3(.043,.035,.024),water*.85);
  diffuseColor.rgb=mix(vec3(.13,.108,.083),albedo,detail);
  vec2 rough=vec2(gravel.a+grit.g+earth.b,gravel.b+grit.a+gravel.g)-1.5;
  rough*=.31+.24*pebble;
  rough+=(chipsMap.rg-.5)*scatter*1.74;
  rough+=vec2(cuts.g-.5,.075*ripples)*rut;
  vec3 bumpy=normalize(wn+vec3(rough.x,0.,rough.y)*detail*(1.-.97*water));
  normal=mat3(viewMatrix)*bumpy;
`;
export const wetFinish = `
  vec3 reflected=reflect(ray,normalize(mix(bumpy,vec3(0.,1.,0.),water*.94)));
  reflected.xz+=water*(earth.gb+gravel.rg-1.)*.054;
  reflected=normalize(reflected);
  float shallow=1.-clamp(dot(-ray,bumpy),0.,1.);
  float fresnel=.046+.89*pow(shallow,4.);
  float glint=pow(max(dot(reflected,sunDir),0.),48.+water*270.);
  float spec=(.048+.27*sheen+.81*water);
  #ifdef BP_PHONE
  // Diffuse sky on rough puddles, without the sharp reflected solar disc.
  vec3 reflection=mix(vec3(.68,.71,.73),vec3(.16,.32,.48),abs(reflected.y));
  spec*=1.-.82*mud;
  #else
  vec3 reflection=sky(normalize(vec3(reflected.x,abs(reflected.y),reflected.z)));
  #endif
  float visibility=.29+.71*smoothstep(.02,.19,reflected.y);
  // Open sky fills the cut even in direct shadow. Retain albedo, ruts and
  // contact occlusion, with a little more diffuse sky reflected by wet grit.
  vec3 skylight=vec3(.155,.208,.274)*max(0.,bumpy.y);
  outgoingLight+=detail*skylight*(albedo+.036*sheen+.073*water)*(1.-wetEdge);
  outgoingLight+=detail*spec*(reflection*fresnel*visibility+glint*vec3(.86,.61,.39));
  vec2 d=worldPt.xz-bodyPose.xy;
  vec2 local=abs(vec2(dot(d,vec2(-bodyPose.w,bodyPose.z)),dot(d,bodyPose.zw)));
  float occlusion=1.-smoothstep(.42,1.27,length(local/vec2(1.26,2.62)));
  float tyrePatch=1.-smoothstep(.08,.47,length((local-vec2(.96,1.5))*vec2(1.25,.9)));
  outgoingLight*=1.-shade*lift*max(.78*occlusion,.92*tyrePatch);
`;

// Small embedded chips. Pack a bevel normal, coverage and shadow into one
// repeating tile so even the nearest pebble stays on the collision plane.
export function chips(T,rng) {
  const n=512,data=new Uint8Array(n*n*4);
  for(let i=0;i<data.length;i+=4) {
    data[i]=data[i+1]=128;
    data[i+3]=255;
  }
  for(let i=0;i<3200;i++) {
    const x=rng()*n,y=rng()*n,r=.87+rng()**4*5.7;
    const a=rng()*6.283,c=Math.cos(a),s=Math.sin(a),k=.43+rng()*.54;
    const value=55+rng()*163;
    for(let j=Math.floor(-r*1.4);j<=r*1.4;j++) for(let l=Math.floor(-r*1.4);l<=r*1.4;l++) {
      const index=((Math.floor(y+j)&511)*n+(Math.floor(x+l)&511))*4;
      const dx=(l*c+j*s)/r,dy=(j*c-l*s)/(r*k);
      const t=Math.max(Math.abs(dx),Math.abs(dy),.74*Math.abs(dx+dy),.65*Math.abs(dx-dy));
      if(t>1.26)continue;
      if(t>1) {data[index+3]=159;continue;}
      const steep=t>.59?101:44;
      data[index]=128+steep*(dx*c-dy*s);
      data[index+1]=128+steep*(dx*s+dy*c);
      data[index+2]=value;
      data[index+3]=255;
    }
  }
  const texture=new T.DataTexture(data,n,n);
  texture.wrapS=texture.wrapT=T.RepeatWrapping;
  texture.minFilter=T.LinearMipmapLinearFilter;
  texture.magFilter=T.LinearFilter;
  texture.generateMipmaps=true;
  texture.anisotropy=4;
  texture.needsUpdate=true;
  return texture;
}
