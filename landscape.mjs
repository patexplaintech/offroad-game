import {sceneryDetail} from './lite.mjs';
import {guides} from './markers.mjs';
import {geology,bankPoint,catchment,exposure} from './geology.mjs';
import {trail,wetFinish} from './trail.mjs';
import * as T from 'three';
import {START,END,SPACING,lanes,clamp,locate,width,road,depth} from './terrain.mjs';
import {noise,landscapeMaterial} from './weather.mjs';

function grid(rows,cols,point,material,flip=false) {
  const pos=[],colors=[],indices=[],uv=[];
  for(let i=0;i<=rows;i++) for(let j=0;j<=cols;j++) {
    const [x,y,z,r,g,b,wet=0,distance=0]=point(i,j);
    pos.push(x,y,z);
    uv.push(wet,distance);
    colors.push(r,g,b);
    const k=i*(cols+1)+j,l=k+cols+1;
    if(i<rows && j<cols) {
      if(flip) indices.push(k,l,k+1,k+1,l,l+1);
      else indices.push(k,k+1,l,k+1,l+1,l);
    }
  }
  const g=new T.BufferGeometry();
  g.setAttribute('position',new T.Float32BufferAttribute(pos,3));
  g.setAttribute('color',new T.Float32BufferAttribute(colors,3));
  g.setAttribute('uv',new T.Float32BufferAttribute(uv,2));
  g.setIndex(indices);
  g.computeVertexNormals();
  return new T.Mesh(g,material);
}

function mountains(group,u) {
  const mat=landscapeMaterial(u,'crags',`
    vec4 n=texture2D(grains,(worldPt.xz+worldPt.y*vec2(.43,.82))*.011);
    vec2 fold=vec2(worldPt.x+worldPt.z*.73,worldPt.y*.51);
    vec3 facet=normalize(cross(dFdx(worldPt),dFdy(worldPt)));
    normal=mat3(viewMatrix)*normalize(mix(wn,facet,.32));
    vec4 notch=texture2D(grains,fold*.026);
    float ribs=abs(.52-n.r)*2.+abs(.48-notch.r);
    diffuseColor.rgb*=1.+(ribs*1.19-.42+(notch.g-.5)*.39)*detail;
  `);
  mat.flatShading=false;
  // A pair of offset lava ridges projects into the mist below the shelf.
  // Fade both down to the valley floor before they meet the road or runoff.
  const spurs=grid(165,145,(i,j)=>{
    const x=11+i*2.22,z=-298+j*3.17;
    const {offset}=locate({x,z});
    const shelf=clamp((offset-25)/39,0,1);
    const n=noise(x*.024,z*.023),a=noise(x*.009,z*.012);
    const seam=1-Math.abs(2*noise(x*.052,z*.035)-1);
    const ridge=(xc,zc,scale)=>Math.exp(-(((x-xc)*.013)**2+((z-zc+.31*(x-xc))*scale)**2));
    const h=55*ridge(122,-65,.026)+69*ridge(258,-146,.022)+51*ridge(219,9,.018);
    const y=-46+shelf*(h*(.47+.46*n+.37*a)+seam*6+noise(x*.16,z*.14)*3);
    const v=.025+n*.065;
    return [x,y,z,v*.77,v,v*.79];
  },mat);
  group.add(spurs);
  // A continuous eroded relief surrounds the entire switchback route.
  // Lower the field under the road, then raise successive ridges beyond it.
  const skyline=grid(230,320,(i,j)=>{
    const x=-840+i*9,z=-2100+j*9;
    const {s}=locate({x,z}),p=road(s);
    const dist=Math.hypot(x-p.x,z-p.z);
    const n=noise(x*.008,z*.009),k=noise(x*.034,z*.026);
    const crest=1-Math.abs(2*n-1);
    const t=clamp((dist-78)/205,0,1);
    const h=32+crest*88+k*53+noise(x*.103,z*.09)*32+55*noise(x*.004,z*.003);
    const v=.046+n*.056+k*.057;
    return [x,-65+h*t,z,v*.81,v,v*.98];
  },mat);
  group.add(skyline);
  return [[spurs,165,145],[skyline,230,320]];
}

// Keep the original road triangles and use distance/offset as material coordinates.
function ribbon(group,ground,u) {
  const geo=new T.BufferGeometry(),uv=[],idx=[];
  const n=lanes.length;
  for(let i=0;i<ground.vertices.length/3;i++) uv.push(lanes[i%n],START+Math.floor(i/n)*SPACING);
  for(let i=0;i<ground.indices.length;i+=6) {
    const j=ground.indices[i]%n;
    if(j!==0 && j!==n-2) idx.push(...ground.indices.subarray(i,i+6));
  }
  geo.setAttribute('position',new T.BufferAttribute(ground.vertices,3));
  geo.setAttribute('uv',new T.Float32BufferAttribute(uv,2));
  geo.setIndex(idx);
  geo.computeVertexNormals();
  const mat=landscapeMaterial(u,'road',trail,wetFinish);
  const path=new T.Mesh(geo,mat);
  path.receiveShadow=true;
  group.add(path);
  return geo;
}

export function buildPass(ground,u) {
  const group=new T.Group();
  const bottom=new T.Mesh(new T.PlaneGeometry(2600,3300),landscapeMaterial(u,'valley',`
    vec4 swirls=texture2D(grains,worldPt.xz*vec2(.003,.006));
    diffuseColor.rgb=vec3(.048,.074,.082)+swirls.r*vec3(.065,.086,.11);
  `));
  bottom.material.vertexColors=false;
  bottom.rotation.x=-Math.PI/2;
  bottom.position.set(170,-44,-700);
  group.add(bottom);
  const route=ribbon(group,ground,u);
  const banks=[],cuts=[];
  const ridges=mountains(group,u);
  const mat=landscapeMaterial(u,'slopes',`
    vec2 cut=vec2(worldPt.x-.73*worldPt.z,worldPt.y);
    vec4 n=mix(texture2D(grains,worldPt.xz*.062),texture2D(grains,cut*.085),1.-abs(wn.y));
    vec4 small=texture2D(grains,worldPt.xz*.53);
    vec4 veins=texture2D(grains,(worldPt.xz*.1+cut*.07));
    vec4 grit=texture2D(chips,worldPt.xz*.11);
    diffuseColor.rgb*=1.+detail*(grit.b-.16)*.74;
    diffuseColor.rgb*=1.+detail*(veins.r-.5)*1.35;
    normal=mat3(viewMatrix)*normalize(wn+(veins.gba-.5)*.36*detail);
    float turf=smoothstep(.48,.86,routeUV.x*.72+n.r*.39+small.g*.23);
    float bankEdge=1.-smoothstep(.02,.73,routeUV.y);
    turf*=1.-bankEdge;
    turf*=.44+.56*smoothstep(.38,.83,abs(wn.y));
    diffuseColor.rgb=mix(diffuseColor.rgb,vec3(.099,.15,.024),turf*plants);
    diffuseColor.rgb=mix(diffuseColor.rgb,margin(worldPt),bankEdge*detail);
    diffuseColor.rgb*=1.+((n.r-.5)*1.18+(small.g-.5)*.54+(small.b-.5)*.64)*detail;
  `);
  for(const side of [-1,1]) {
    const steep=new Uint8Array((END-START)/SPACING+1);
    cuts.push(steep);
    const distances=[0,.333,.692,1.077,1.488,1.925,2.39,3,3.8,5,7,10,13,15];
    const bank=grid((END-START)/SPACING,distances.length-1,(i,j)=>{
      const s=START+i*SPACING,d=distances[j];
      // End the inside slope before its offset reaches the bend radius.
      // Drop the far edge into the valley below the recovery boundary.
      const offset=side*(width(s)+d),p=bankPoint(s,offset);
      if(d===1.925)steep[i]=+(p.y-road(s,side*width(s)).y>d*.88);
      if(j===distances.length-1) p.y=-55;
      const bare=exposure(s,offset);
      const v=(.028+.049*noise(s*.39,d*.72))*(1+bare*(noise(s*.16,d*2.2)-.52));
      const wet=clamp((catchment(s,offset)-.26)*2.7,0,1);
      return [p.x,p.y,p.z,v*(1-.12*bare),v,v*(1+.09*bare),wet*(1-.95*bare),d];
    },mat,side<0);
    bank.receiveShadow=true;
    group.add(bank);
    banks.push(bank.geometry);
  }
  group.ground=collisionSurface(route,banks);
  group.ground.cuts=cuts;
  group.add(guides(u,group.ground));
  // The river surface is level. Its bed, sampled by the tyres, dips 42 cm.
  const water=grid(220,12,(i,j)=>{
    const s=1190+i*.5,p=road(s,(j-6)*2.65);
    return [p.x,p.y+depth(s)+.012,p.z,.044,.082,.088];
  },landscapeMaterial(u,'river',`
    vec4 ripple=texture2D(grains,worldPt.xz*vec2(.19,.46));
    vec3 wave=normalize(vec3(.12*(ripple.g-.5),1.,.09*(ripple.a-.5)));
    normal=mat3(viewMatrix)*wave;
  `,`
    vec3 r=reflect(ray,wave);
    outgoingLight+=sky(normalize(vec3(r.x,abs(r.y),r.z)))*(.12+.56*pow(1.-abs(ray.y),4.));
  `));
  water.receiveShadow=true;
  group.add(water);
  group.plants=geology(group,u);
  group.setLite=sceneryDetail(group,[route,...banks],ridges);
  return group;
}


// Reuse the rendered faces outside the shoulder. Weld boundary indices to
// the original ribbon, keeping its coordinates and triangle order intact.
function collisionSurface(route,banks) {
  const vertices=Array.from(route.attributes.position.array);
  const indices=Array.from(route.index.array);
  for(const [k,bank] of banks.entries()) {
    const pos=bank.attributes.position;
    const mapping=new Uint32Array(pos.count);
    const columns=pos.count/((END-START)/SPACING+1);
    for(let i=0;i<pos.count;i++) {
      if(i%columns===0) {
        mapping[i]=i/columns*lanes.length+(k===0?1:lanes.length-2);
      } else {
        mapping[i]=vertices.length/3;
        vertices.push(pos.getX(i),pos.getY(i),pos.getZ(i));
      }
    }
    for(const i of bank.index.array) indices.push(mapping[i]);
  }
  return {vertices:new Float32Array(vertices),indices:new Uint32Array(indices)};
}
