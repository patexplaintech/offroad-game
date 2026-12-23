// Horizontal arc length, in metres. Positive offset is the driver's right.
export const LENGTH=2000, HALF_WIDTH=5.5, APRON=20, START=-30, END=2090, SPACING=.5;
export const BEND=132, RADIUS=25, ANGLE=1.2;
export const clamp=(x,lo,hi)=>Math.max(lo,Math.min(hi,x));
export const smooth=t=>(t=clamp(t,0,1),t*t*(3-2*t));
export const sections=['Moss valley','Basalt gorge','Flooded ford','Ridge climb'];
export const checkpoints=[500,1000,1500];
export const surfaces=[
  [0,'rock'],[182,'mud'],[209,'rock'],[252,'water'],[272,'rock'],
  [402,'mud'],[467,'rock'],[756,'water'],[779,'rock'],[872,'mud'],[926,'rock'],
  [1100,'mud'],[1190,'water'],[1300,'mud'],[1344,'rock'],
  [1550,'mud'],[1602,'rock'],[1730,'mud'],[1772,'rock']
].map(([start,name])=>({start,name,friction:{rock:1.03,mud:.63,water:.42}[name]}));
export const surfaceAt=s=>surfaces.findLast(a=>a.start<=s)??surfaces[0];
export const gorge=s=>smooth((s-490)/50)-smooth((s-922)/50);
export const flood=s=>smooth((s-1120)/63)-smooth((s-1300)/56);
export const width=s=>HALF_WIDTH-1.85*gorge(s)+4.5*smooth((s-1980)/35);
export const depth=s=>.42*(smooth((s-1190)/12)-smooth((s-1288)/12));

// Each curve joins its two tangents exactly. Signed radius gives turn direction.
export const bends=[
  [132,25,1.2],[319,-74,1.25],[441,65,1.4],[565,-26,2.94],
  [686,64,.84],[786,-76,.86],[955,27,2.92],[1070,-62,.91],
  [1315,85,.89],[1500,-62,1.63],[1650,72,1.47],[1760,-65,.95]
];
const pieces=[];
function project(a,t,d=0) {
  const angle=a.angle+(a.r?t/a.r:0),sn=Math.sin(angle),cs=Math.cos(angle);
  const x=a.x+(a.r?a.r*(a.cos-cs):t*sn);
  const z=a.z+(a.r?a.r*(a.sin-sn):-t*cs);
  return {x:x+d*cs,z:z+d*sn,angle};
}
let cursor={s:0,x:0,z:0,angle:0};
function add(end,r) {
  const a={...cursor,r,end,sin:Math.sin(cursor.angle),cos:Math.cos(cursor.angle)};
  pieces.push(a);
  cursor={...project(a,end-a.s),s:end};
}
for(const [s,r,angle] of bends) {
  add(s,0);
  add(s+Math.abs(r)*angle,r);
}
add(END,0);
pieces[0].s=START;
pieces[0].z=-START;
function elevation(s) {
  const hill=(start,len)=>smooth((s-start)/len);
  return 2.5*hill(6,36)-1.8*hill(35,20)+3.4*hill(51,23)-3.4*hill(68,32)
    +3.7*hill(96,36)-5.4*hill(162,49)+2.8*hill(214,41)-2.3*hill(259,40)
    +7*hill(306,97)-5*hill(404,90)+9*hill(490,178)-8*hill(680,125)
    +5*hill(812,85)-9*hill(900,225)-1*hill(1160,30)-depth(s)
    +6*hill(1300,66)+3.4*hill(1381,23)-3.4*hill(1398,32)
    +14*hill(1450,155)+17*hill(1600,155)+9*hill(1750,100)
    +6*hill(2070,14)+7*hill(-12,-13);
}
export function road(s,offset=0) {
  const a=pieces.find(k=>k.end>=s)??pieces.at(-1);
  const bank=.21*(smooth((s-207)/14)-smooth((s-233)/16));
  return {...project(a,s-a.s,offset),y:elevation(s)+bank*offset,bank};
}

// Bucket finite arcs, including both ends. Within the 20 m apron the closest
// foot must belong to a piece in this cell. Fall back to all pieces far away.
const cells=new Map();
const key=(x,z)=>Math.floor(x/32)*65536+Math.floor(z/32);
for(const a of pieces) for(let s=a.s;s<a.end+5;s+=5) {
  const p=project(a,s-a.s);
  for(let i=-1;i<=1;i++) for(let j=-1;j<=1;j++) {
    const id=key(p.x+i*32,p.z+j*32);
    if(!cells.has(id)) cells.set(id,[]);
    const bucket=cells.get(id);
    if(bucket.at(-1)!==a) bucket.push(a);
  }
}
export function locate({x,z}) {
  let best=Infinity,s=0,offset=0;
  for(const a of cells.get(key(x,z))??pieces) {
    const dx=x-a.x,dz=z-a.z;
    const along=dx*a.sin-dz*a.cos,side=dx*a.cos+dz*a.sin;
    let t=along;
    if(a.r) {
      t=a.r*Math.atan2(along/a.r,1-side/a.r);
      // On the far side of the angle cut the nearer endpoint may be the exit.
      if(t<0 && t+Math.PI*Math.abs(a.r)<(a.end-a.s)/2) t=a.end-a.s;
    }
    t=clamp(t,0,a.end-a.s);
    const p=project(a,t),dist=(x-p.x)**2+(z-p.z)**2;
    if(dist<best) {
      best=dist;s=a.s+t;
      offset=(x-p.x)*Math.cos(p.angle)+(z-p.z)*Math.sin(p.angle);
    }
  }
  return {s,offset};
}
export const lanes=[-APRON,-HALF_WIDTH,-5.35,-5.26,5.26,5.35,HALF_WIDTH,APRON];
export function buildGround() {
  const vertices=[],indices=[],n=lanes.length;
  for(let s=START;s<=END;s+=SPACING) for(let j=0;j<n;j++) {
    const d=lanes[j],{x,y,z}=road(s,Math.abs(d)===APRON?d:d*width(s)/HALF_WIDTH);
    const i=vertices.length/3;
    vertices.push(x,y,z);
    if(j+1<n && s<END) indices.push(i,i+1,i+n,i+1,i+n+1,i+n);
  }
  return {vertices:new Float32Array(vertices),indices:new Uint32Array(indices)};
}
