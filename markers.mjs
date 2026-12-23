import * as T from 'three';
import {road, width, LENGTH, checkpoints, bends, gorge, flood} from './terrain.mjs';
import {landscapeMaterial} from './weather.mjs';

// Local axes are across the track, vertical and back towards the start.
export function guides(u,ground) {
  const parts=[],o=new T.Object3D();
  const ink=0x202720,ivory=0xfff5da,amber=0xffb637,steel=0x596162;
  function bar(s,d,y,w,h,l,tint,tilt=0,pitch=0,yaw=0) {
    const p=road(s,d);
    o.position.set(p.x,p.y+y,p.z);
    o.rotation.set(pitch,-p.angle+yaw,tilt,'YXZ');
    o.scale.set(w,h,l);
    o.updateMatrix();
    parts.push([o.matrix.clone(),new T.Color(tint),s]);
  }
  for(let s=0;s<LENGTH;s+=15) for(const sign of flood(s)>.4?[-1,1]:[1]) {
    const d=sign*(width(s)+.18);
    bar(s,d,.3,.095,1.36,.11,ink);
    bar(s,d,.88,.104,.18,.117,ivory);
    bar(s,d,.68,.104,.1,.117,amber);
  }
  for(const [start,r,turn] of bends) {
    if(Math.abs(r)>30) continue;
    const side=-Math.sign(r);
    for(let s=start;s<start+Math.abs(r)*turn;s+=8) {
      const d=side*(width(s)+.24);
      bar(s,d,.76,.10,2.32,.11,steel);
      bar(s,d,1.6,.86,.9,.08,ink);
      for(const k of [-1,1]) bar(s-.05,d,1.6+k*.16,.52,.15,.025,amber,k*side*.79);
    }
  }
  // Galvanised twin rails are anchored in the rock, with a continuous
  // collision face down to ground level so the chassis cannot slip under.
  const vertices=[],indices=[],panels=[];
  for(let s=-10;s<2000;s+=4) {
    if(gorge(s)>.35 || flood(s)>.25) continue;
    for(const sign of s>=1490?[-1,1]:[1]) {
      const d=k=>sign*(width(k)+.62);
      const a=road(s,d(s)),b=road(s+4,d(s+4));
      const len=Math.hypot(a.x-b.x,a.z-b.z),grade=Math.atan2(b.y-a.y,len);
      bar(s,d(s),.16,.15,1.85,.18,steel);
      for(const y of [.47,.83]) bar(s+2,d(s+2),y,.115,.185,len/Math.cos(grade)+.12,0x838a82,0,grade);
      if(s%12===2) bar(s,d(s),.99,.17,.12,.19,amber);
      panels.push({side:sign,s,length:4});
      // Extend past suspension travel and the jump trajectory. The contact
      // surface has no horizontal cap which could lift a wheel or bumper.
      const i=vertices.length/3;
      for(const p of [a,b])vertices.push(p.x,p.y-2,p.z,p.x,p.y+4,p.z);
      indices.push(i,i+1,i+2,i+1,i+3,i+2);
    }
  }
  ground.rail={panels,vertices:new Float32Array(vertices),indices:new Uint32Array(indices)};
  for(const s of checkpoints) for(const sign of [-1,1]) {
    const d=sign*(width(s)+.12);
    bar(s,d,1.9,.13,4.4,.13,steel);
    bar(s,d,2.85,.68,2.68,.12,ink);
    for(let i=0;i<3;i++) bar(s-.08,d,2+i*.63,.69,.28,.05,amber,-.3*sign);
  }

  for(const sign of [-1,1]) {
    const d=sign*7.7;
    for(const z of [-.52,.52]) bar(2000+z,d,3.1,.37,6.9,.37,ink);
    for(let j=0;j<6;j++) bar(2000,d,.56+j*.99,.23,.14,1.52,steel,0,j%2?.74:-.74);
    bar(2000,d,.77,.86,1.58,1.75,0x363b38);
    bar(1999.4,d,3.55,.45,4.1,.27,amber);
  }
  bar(2000,0,6.47,16.2,2.1,1.55,ink);
  for(const k of [-1,1]) bar(2000,0,6.47+k,16.28,.13,1.62,amber);
  // High-contrast block lettering and timing chequers, readable both at
  // distance and up close, without font loading or canvas dependencies.
  const glyph={F:[31,16,16,30,16,16,16],I:[7,2,2,2,2,2,7],N:[17,25,25,21,19,19,17],
    S:[15,16,16,14,1,1,30],H:[17,17,17,31,17,17,17]};
  let x=-3.52;
  for(const letter of 'FINISH') {
    const w=letter==='I'?3:5;
    glyph[letter].forEach((row,j)=>{
      for(let i=0;i<w;i++) if(row&(1<<(w-1-i))) bar(1999.2,x+i*.23,6.47+(3-j)*.23,.232,.232,.06,ivory);
    });
    x+=(w+1)*.23;
  }
  for(const sign of [-1,1]) for(let i=0;i<8;i++) for(let j=0;j<4;j++)
    if((i+j)%2===0)bar(1999.2,sign*(4.17+i*.465),5.77+j*.465,.466,.466,.06,ivory);
  for(let i=-14;i<14;i++) for(let j=0;j<3;j++)
    bar(1999.5+j*.5,i*.5+.25,.014,.501,.025,.501,(i+j)%2?ink:ivory);

  const cube=new T.BoxGeometry(),m=landscapeMaterial(u,'stakes');
  cube.setAttribute('color',new T.BufferAttribute(new Float32Array(cube.attributes.position.count*3).fill(1),3));
  const mesh=new T.InstancedMesh(cube,m,parts.length);
  parts.forEach(([matrix,color],i)=>{mesh.setMatrixAt(i,matrix);mesh.setColorAt(i,color);});
  mesh.userData.stations=Float32Array.from(parts,part=>part[2]);
  mesh.castShadow=mesh.receiveShadow=true;
  return mesh;
}
