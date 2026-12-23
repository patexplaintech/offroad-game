import * as T from 'three';
import {road,START,END,HALF_WIDTH,locate,width,gorge,flood,smooth} from './terrain.mjs';
import {random,noise,landscapeMaterial} from './weather.mjs';

// Drainage is strongest below the cut bank and at the low, sheltered lip
// of the road. Use the same catchments for turf colour and plant roots.
export function catchment(s,d) {
  return noise(s*.084,d*.39)*.61+noise(s*.39,d*.72)*.39-.15*Math.max(0,Math.abs(d)-7.8);
}
function verge(s,d) { return Math.sign(d)*(Math.abs(d)-HALF_WIDTH+width(s)); }
// Broken lava beds weather into shelves. Offset the two sides of the cut
// independently, with darker, less vegetated channels down through them.
export function exposure(s,d) {
  const g=gorge(s);
  if(!g)return 0;
  return g*smooth((noise(s*.083+5,d*.32)+.38*noise(s*.39,d*.93)-.32)*1.9);
}
export function bankPoint(s,offset) {
  const d=Math.abs(offset)-width(s);
  const p=road(s,offset);
  const n=noise(s*.055,d*.1),m=noise(s*.33,d*.72);
  const g=gorge(s),w=flood(s),ridge=smooth((s-1460)/50);
  const wall=offset<0 ? (.18+n)*(1-ridge*.81) : -.06-.085*d;
  p.y+=d*((1-g)*wall+g*(.72+n))*(1-w)+w*d*(.074+.046*n)+w*Math.min(1,d)*.24*(m-.5)
      +Math.min(1,d)*((m-.5)*.52+(n-.5)*.88)*(1-w*.75);
  if(g && d>.33) {
    const side=Math.sign(offset);
    const bed=.61*d+.24*noise(s*.091,side*6)+.16*noise(s*.23,side*d*.5)+side*.08;
    const f=bed-Math.floor(bed);
    const lip=smooth((f-.34)/.28)-f;
    p.y+=g*smooth((d-.33)/.9)*(lip*1.18+.46*(noise(s*.73,side*d*1.45)-.5));
  }
  if(s>300 && d>5) {
    const relief=noise(s*.141,d*.19)-.5;
    p.y+=smooth((d-5)/7)*relief*(offset<0?6:3)*(1-.83*w);
    p.x+=smooth((d-5)/7)*relief*3;
    p.z+=smooth((d-5)/7)*relief*2;
  }
  return p;
}

const stoneShader=`
  vec2 axis=worldPt.xz;
  #ifdef BP_LITE
  vec2 faceUV=abs(wn.y)>.85?axis:vec2(dot(axis,vec2(.83,.74)),worldPt.y);
  vec4 face=texture2D(grains,faceUV*.082);
  vec4 grain=texture2D(grains,faceUV*.53);
  float stain=face.g;
  float value=.34+.76*face.r+.59*grain.g+.19*grain.b;
  vec3 rock=diffuseColor.rgb*value*value;
  float green=smoothstep(.54,.78,face.r*.72+grain.r*.28+.12*max(0.,wn.y));
  rock=mix(rock,vec3(.084,.145,.024)*(.38+grain.g),green*plants*max(0.,wn.y));
  diffuseColor.rgb=mix(diffuseColor.rgb,rock,detail);
  normal=mat3(viewMatrix)*normalize(wn+(grain.gba-.5)*.37*detail);
  #else
  // Use a planar projection on cap faces to avoid stretching the grain.
  vec2 uvX=abs(wn.y)>.85?axis:worldPt.zy,uvZ=abs(wn.y)>.85?axis:worldPt.xy;
  float facing=smoothstep(.21,.79,abs(wn.x));
  vec4 face=mix(texture2D(grains,uvZ*.082),texture2D(grains,uvX*.082),facing);
  vec4 grain=mix(texture2D(grains,uvZ*.53),texture2D(grains,uvX*.53),facing);
  float horizontal=smoothstep(.44,.85,abs(wn.y));
  face=mix(face,texture2D(grains,axis*.14),horizontal);
  vec4 drips=texture2D(grains,vec2((axis.x+axis.y)*.116,worldPt.y*.012));
  float stain=smoothstep(.2,.73,drips.r*.6+drips.g*.4);
  float strat=worldPt.y*.69+.22*face.r+axis.y*.054-axis.x*.063;
  float seam=(1.-smoothstep(.0,.032+fwidth(strat),abs(fract(strat)-.52)))*(1.-smoothstep(.06,.43,fwidth(strat)));
  float value=.26+.67*face.r+.48*grain.r+.23*grain.b+.28*stain;
  value*=1.-.33*seam;
  vec3 rock=diffuseColor.rgb*value*value;
  rock+=vec3(.023,.017,.008)*smoothstep(.48,.74,face.r)*grain.g;
  float green=smoothstep(.55,.78,face.r*.62+grain.r*.29+drips.g*.09+.12*max(0.,wn.y));
  vec3 moss=vec3(.084,.145,.024)*(.32+grain.g+face.r*.42);
  rock=mix(rock,moss,green*plants*max(0.,wn.y*.92+.02));
  diffuseColor.rgb=mix(diffuseColor.rgb,rock,detail);
  vec3 bump=vec3(grain.g,face.b,grain.a)-.5;
  normal=mat3(viewMatrix)*normalize(wn+bump*.42*detail);
  #endif
`;

// Extrude a slightly inset footprint. Vertical faces deflect the chassis
// sideways, unlike the steep, tilted top facets of the visible stones.
// A circle about the source centre bounds the entire convex hull, including
// edges between vertices on the outside of the hairpin.
function solid(solids,kind,p,outline,bottom,top) {
  const {s,offset}=locate(p);
  const reach=Math.abs(offset)-width(s)-.035;
  const vertices=[];
  for(const [x,z] of outline) {
    const scale=Math.min(.92,reach/Math.hypot(x,z));
    vertices.push(x*scale,bottom-p.y,z*scale,x*scale,top-p.y,z*scale);
  }
  solids.push({kind,x:p.x,y:p.y,z:p.z,vertices:new Float32Array(vertices)});
}

// Each jointed stack has its own irregular cross section, bedding planes,
// recession between blocks, and a lean shared with its neighbouring stacks.
function outcrops(group,u,rng,solids) {
  const mat=landscapeMaterial(u,'basalt',stoneShader,`
    float rim=pow(1.-max(0.,dot(-ray,wn)),4.);
    outgoingLight+=detail*vec3(.033,.048,.061)*rim*stain;
  `);
  mat.flatShading=true;
  let positions=[],colors=[],columns=[];
  function face(a,b,c,f) {
    for(const p of [a,b,c]) {
      positions.push(p[0],p[1],p[2]);
      const v=p[3]*f;
      colors.push(v*.91,v*.964,v);
    }
  }
  function column(s,off,r,h,y0,lean) {
    off=verge(s,off);
    const p=road(s,off), n=5+Math.floor(rng()*3),phase=rng();
    const hue=.035+rng()*.038;
    const tilt=(rng()-.5)*r*.89, slope=(rng()-.5)*r*.68;
    const shape=Array.from({length:n},(_,i)=>{
      const a=phase+6.283*(i+.22*rng())/n;
      return [Math.cos(a)*(.8+.31*rng()),Math.sin(a)*(.86+.28*rng()),.71+.34*rng()];
    });
    const drift=(rng()-.5)*.197,steps=Math.max(1,Math.ceil(h/(r*(2.5+3.8*rng()))));
    if(Math.abs(off)-r<12) {
      // Sample the lean at bumper height, not at the buried base or summit.
      const rise=Math.min(h,bankPoint(s,off).y+.85-y0);
      solid(solids,'column',p,shape.map(([x,z])=>[r*x+rise*lean,r*z+rise*drift]),y0,y0+h);
    }
    let last;
    function ring(t,scale,ao) {
      const next=shape.map(([x,z])=>[
        p.x+r*scale*x+t*h*lean,
        y0+h*t+tilt*x+slope*z,
        p.z+r*scale*z+t*h*drift,
        hue*ao*(.43+.57*t)
      ]);
      if(last) for(let i=0;i<n;i++){
        const j=(i+1)%n,v=shape[i][2];
        face(last[i],next[i],next[j],v);
        face(last[i],next[j],last[j],v);
      }
      last=next;
    }
    // Remember the two end rings. Lite can span them with one face per
    // side instead of drawing every bevel along the height of the column.
    columns.push([positions.length/3,n,steps*3-1]);
    ring(0,1.1,.32);
    for(let b=1;b<=steps;b++) {
      const t=b/steps,bevel=Math.min(.1/steps,r*.095/h),k=1-.1*t+rng()*.11;
      ring(t-bevel,k,1);
      ring(t,k-.088,b===steps ? 1.17 : .39);
      if(b<steps) ring(t+bevel,k-.018,.91);
    }
    for(let i=2;i<n;i++) face(last[0],last[i],last[i-1],1);
  }
  // Short, broken courses of tabular basalt emerge from the lower cut.
  // Keep them in the existing shadow-casting cliff batches. Sink the backs
  // into the slope, with the broken front edges clear of the road ribbon.
  const beds=random(70319);
  function ledges(start) {
    for(const side of [-1,1]) for(let k=0;k<9;k++) {
      let s=start+beds()*38;
      const d=.9+3.6*beds(),tilt=(beds()-.5)*.24;
      const count=2+Math.floor(beds()*5);
      for(let b=0;b<count;b++) {
        const half=.38+beds()*1.3;
        s+=half;
        const edge=width(s),depth=d+.42*(beds()-.5)+tilt*b;
        const g=gorge(s);
        if(depth>.7 && g>.08) {
          const off=side*(edge+depth),p=bankPoint(s,off);
          const span=Math.min(depth-.24,.38+.54*beds())*g;
          const top=p.y+g*(.19*beds()-.09),base=p.y-2.5*span-.74;
          const hue=.037+.047*beds();
          const rim=[],foot=[];
          // Trace a fractured hexagon in road coordinates, increasing
          // angle around world Y. A slight dip ties each cap to its bed.
          for(let j=0;j<6;j++) {
            const a=(j+.21*beds())*Math.PI/3;
            const x=span*Math.cos(a),z=half*Math.sin(a)*1.21;
            const q=road(s-z,off+x);
            const y=top+tilt*z+.15*x*side+.12*(beds()-.5);
            rim.push([q.x,y,q.z,hue]);
            foot.push([q.x+.1*x*Math.cos(p.angle),base,q.z+.1*x*Math.sin(p.angle),hue*.28]);
          }
          for(let j=0;j<6;j++) {
            const next=(j+1)%6,v=.64+.36*beds();
            face(foot[j],rim[j],rim[next],v);
            face(foot[j],rim[next],foot[next],v);
            if(j>0 && j<5)face(rim[0],rim[next],rim[j],1.18);
          }
        }
        s+=half*.79;
      }
    }
  }
  function flush() {
    const g=new T.BufferGeometry();
    g.setAttribute('position',new T.Float32BufferAttribute(positions,3));
    g.setAttribute('color',new T.Float32BufferAttribute(colors,3));
    g.computeVertexNormals();
    const mesh=new T.Mesh(g,mat);
    mesh.castShadow=mesh.receiveShadow=true;
    mesh.userData.columns=columns;
    group.add(mesh);
    positions=[];colors=[];columns=[];
  }
  for(let start=START;start<END;start+=38) {
    if(start===350) rng=random(359);
    for(let layer=0;layer<3;layer++) {
      let s=start;
      while(s<start+38) {
        const r=(.47+.68*rng())*(1+layer*.67);
        const mass=noise(s*.034,layer*.33+8);
        const crowd=noise(s*.139,5+layer);
        const d=7.6+layer*4.1+(1-mass)*4.2+rng()*1.6;
        const h=(2+mass*mass*22+crowd*4)*(layer*.49+.52)*(.68+.42*rng());
        const base=road(s,-d).y-1.7;
        const ridge=smooth((s-1460)/60);
        if((mass>.2 || layer===2) && flood(s)<.7 && (!ridge || mass>.48)) {
          column(s,-d,r*1.19,(h+2)*(1-.73*ridge),base,-.14*noise(s*.07,2));
        }
        if(gorge(s)>.08) column(s,d,r*1.12,(h+6)*gorge(s)+2,base,.04);
        s+=r*1.24;
      }
    }
    // Isolated low tors on the exposed side, leaving broad valley windows.
    for(let j=0;j<22;j++) {
      const s=start+rng()*38,amount=noise(s*.064,11);
      if(amount<.46 || flood(s)>.3 || s>1930) continue;
      const d=7.7+rng()*3.7;
      column(s,d,.58+rng()*1.21,1.8+(amount-.46)*rng()*10,bankPoint(s,verge(s,d)).y-1.7,.06);
    }
    if(start>440 && start<980)ledges(start);
    flush();
  }
}

function tuft(rng) {
  const g=new T.BufferGeometry(),pos=[],colors=[];
  for(let i=0;i<9;i++) {
    const a=rng()*6.283,x=Math.cos(a),z=Math.sin(a);
    const w=.026+rng()*.028,h=.16+rng()*.24,r=.17*rng(),bend=.035+rng()*.17;
    pos.push(x*r-w*z,0,z*r+w*x,x*r+w*z,0,z*r-w*x,x*(r+bend)+.08,h,z*(r+bend));
    colors.push(.24,.32,.07,.43,.47,.09,1.1,1,.49);
  }
  g.setAttribute('position',new T.Float32BufferAttribute(pos,3));
  g.setAttribute('color',new T.Float32BufferAttribute(colors,3));
  g.computeVertexNormals();
  return g;
}

export function geology(group,u) {
  const rng=random(49273);
  const solids=group.ground.solids=[];
  outcrops(group,u,rng,solids);
  // The banks across both ends have a ragged crest and a buried toe.
  // Their solid core is part of the same rising triangle grid as the road.
  const endRng=random(968);
  const crag=new T.DodecahedronGeometry(1,0);
  const tint=new T.BufferAttribute(new Float32Array(crag.attributes.position.count*3).fill(1),3);
  crag.setAttribute('color',tint);
  const caps=new T.InstancedMesh(crag,landscapeMaterial(u,'endRock',stoneShader),100);
  const cap=new T.Object3D();
  for(let i=0;i<100;i++) {
    const d=(i%25-12)*1.32,layer=Math.floor(i/25)%2;
    const p=road(i<50?-15-layer*5-endRng()*3:2073+layer*5+endRng()*3,d);
    cap.position.set(p.x,p.y-.6,p.z);
    cap.rotation.set(endRng()*.5,endRng()*6,endRng()*.43);
    cap.scale.set(1.6+endRng(),2+endRng()*4+Math.abs(d)*.18,2.6);
    cap.updateMatrix();
    caps.setMatrixAt(i,cap.matrix);
    caps.setColorAt(i,new T.Color().setScalar(.034+.045*endRng()));
  }
  caps.castShadow=caps.receiveShadow=true;
  group.add(caps);
  const rocks=landscapeMaterial(u,'scree',stoneShader);
  const leafShader=`
    diffuseColor.rgb*=.32+1.22*texture2D(grains,worldPt.xz*.53).g;
    normal=mat3(viewMatrix)*normalize(wn+vec3(0.,1.28,0.));
  `;
  const foliage=landscapeMaterial(u,'moss',leafShader);
  // Subpixel tips sparkle as they cross samples. Ease each tuft into its
  // underlying moss before culling the entire 38 m batch.
  const bladeMaterial=landscapeMaterial(u,'grass',leafShader+`
    diffuseColor.rgb*=1.-.38*smoothstep(14.,44.,dist);
  `,'',`
    vec3 root=(modelMatrix*instanceMatrix[3]).xyz;
    transformed*=1.-smoothstep(22.,58.,distance(root,cameraPosition));
  `);
  const boulder=new T.DodecahedronGeometry(1);
  const moss=new T.IcosahedronGeometry(1,0);
  for(const g of [boulder,moss]) {
    const pos=g.attributes.position,colors=[];
    for(let i=0;i<pos.count;i++) {
      const x=pos.getX(i),y=pos.getY(i),z=pos.getZ(i);
      const k=.84+.32*noise(x*9,y*8+z*4);
      pos.setXYZ(i,x*k+.21*y,y*k,z*k);
      const v=.47+.46*y;
      colors.push(v,v,v);
    }
    g.setAttribute('color',new T.Float32BufferAttribute(colors,3));
    g.computeVertexNormals();
  }
  // DodecahedronGeometry repeats the same corners across triangle faces.
  const corners=new Map(),pos=boulder.attributes.position;
  for(let i=0;i<pos.count;i++) {
    const v=new T.Vector3().fromBufferAttribute(pos,i);
    corners.set(v.toArray().join(),v);
  }
  const debris=random(5891);
  const grass=tuft(rng), plantGroup=new T.Group();
  group.add(plantGroup);
  const o=new T.Object3D(),color=new T.Color();
  function instances(parent,geo,mat,list,cast) {
    if(!list.length) return;
    const mesh=new T.InstancedMesh(geo,mat,list.length);
    for(const [i,[p,x,y,z,angle,tint]] of list.entries()) {
      o.position.copy(p);
      // Tip broken slabs into the bank instead of balancing on one edge.
      o.rotation.set(cast?.38*Math.sin(angle*4):0,angle,cast?.31*Math.cos(angle*3):0);
      o.scale.set(x,y,z);
      o.updateMatrix();
      if(cast) {
        const basis=new T.Matrix3().setFromMatrix4(o.matrix);
        const offsets=Array.from(corners.values(),v=>v.clone().applyMatrix3(basis));
        const radius=Math.max(...offsets.map(v=>Math.hypot(v.x,v.z)));
        const {s,offset}=locate(p);
        const room=Math.abs(offset)-width(s)-.012;
        const fit=Math.min(1,room/radius);
        if(fit<1) {
          o.matrix.premultiply(new T.Matrix4().makeScale(fit,1,fit)).setPosition(p.x,p.y,p.z);
        }
        // Small rubble can be driven through. Use the actual
        // horizontal span after rotation, rather than one unscaled axis.
        if(radius*fit>=.72) {
          const top=Math.max(...offsets.map(v=>v.y));
          solid(solids,'rock',p,offsets.map(v=>[v.x*fit,v.z*fit]),p.y-y,p.y+top);
        }
      }
      mesh.setMatrixAt(i,o.matrix);
      mesh.setColorAt(i,color.setHex(tint));
    }
    mesh.receiveShadow=true;
    mesh.castShadow=cast;
    parent.add(mesh);
  }
  for(let start=START;start<END;start+=38) {
    const stones=[],turf=[],blades=[];
    for(let j=0;j<420;j++) {
      const s=start+rng()*38,side=rng()>.5?1:-1;
      // Leave an open shoulder for turning around beside the starting grid.
      const d=5.56+rng()**2*5.1+(side<0?3.2*smooth((20-s)/3)*smooth((s-2)/4):0);
      const p=bankPoint(s,verge(s,side*d));
      const r=Math.min((d-5.5)*.71,.072+rng()**4*1.64);
      p.y-=(.22+.42*gorge(s))*r+.037;
      stones.push([p,r,r*(.42+rng()*.77),r*(.55+rng()),rng()*6.28,
        rng()<.42?0x555454:0x393e41]);
    }
    for(let j=0;j<540;j++) {
      const s=start+rng()*38,side=rng()>.5?1:-1;
      const d=side*(5.62+rng()**1.65*3.85);
      const wet=catchment(s,d);
      if(wet<.36) continue;
      const p=bankPoint(s,verge(s,d)),r=.09+rng()*.32;
      p.y-=.048+gorge(s)*r*.19;
      const cover=exposure(s,verge(s,d));
      const keep=!cover || debris()>.83*cover;
      // Always draw the original rotation so thinning this patch cannot
      // change rock positions or collisions farther along the pass.
      const rotation=rng()*3;
      if(keep)turf.push([p,r*.86,r*.4,r*1.34,rotation,wet>.6?0x75942f:0x495f27]);
      for(let k=0;k<4;k++) {
        const dd=d+(rng()-.5)*.35,ss=s+(rng()-.5)*.72;
        if(Math.abs(dd)<5.5) continue;
        const q=bankPoint(ss,verge(ss,dd));
        q.y-=.052;
        const blade=[q,1,(.37+rng()*.87)*(1-.34*gorge(s)),1,rng()*6.28,rng()>.5?0xacc54e:0x739734];
        if(keep && (!gorge(s) || debris()>.56*gorge(s)))blades.push(blade);
      }
    }
    // Small angular fragments gather in fans below exposed beds. Trade
    // grass instances for rubble in the same culling and material batches.
    if(start>440 && start<980)for(let k=0;k<40;k++) {
      const at=start+38*debris(),side=debris()>.5?1:-1;
      const toe=.28+debris()**2*2.8;
      if(exposure(at,side*(width(at)+toe))<.23)continue;
      const n=4+Math.floor(11*debris());
      for(let j=0;j<n;j++) {
        const s=at+(debris()-.5)*3.3,d=toe+.92*(debris()-.5);
        if(d<.14)continue;
        const p=bankPoint(s,side*(width(s)+d));
        const r=Math.min(d*.65,.07+.31*debris()**2);
        p.y-=r*.48+.024;
        stones.push([p,r,r*(.48+.52*debris()),r*(.66+.68*debris()),debris()*6.28,
          debris()<.6?0x45474a:0x64615c]);
      }
    }
    instances(group,boulder,rocks,stones,true);
    instances(plantGroup,moss,foliage,turf,false);
    instances(plantGroup,grass,bladeMaterial,blades,false);
  }
  // Omit distant individual blades below pixel scale. Leave the moss
  // layer and the continuous catchment colours under them.
  const batches=[];
  for(const mesh of [...group.children,...plantGroup.children]) {
    const kind=mesh.material?.customProgramCacheKey();
    const range={basalt:245,scree:93,moss:85,grass:60}[kind];
    if(!range) continue;
    if(mesh.isInstancedMesh) mesh.computeBoundingSphere();
    else mesh.geometry.computeBoundingSphere();
    const liteRange={basalt:136,scree:41,moss:32,grass:0}[kind];
    batches.push([mesh,mesh.boundingSphere??mesh.geometry.boundingSphere,range,liteRange]);
  }
  group.updatePlants=camera=>{
    for(const [mesh,sphere,range,liteRange] of batches) {
      const limit=group.lite ? liteRange : range;
      mesh.visible=limit>0 && sphere.distanceToPoint(camera.position)<limit;
    }
  };
  return plantGroup;
}
