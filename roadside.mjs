import {START,END,SPACING,road,locate,width,gorge} from './terrain.mjs';

// The truck spans several adjacent rocks. Sweep their innermost extents
// into one continuous face per bank, instead of leaving transverse faces in
// every gap. The envelope can recede 28 cm per metre along the road.
export function rockFaces({solids,rail,cuts}) {
  const vertices=[],indices=[];
  const count=(END-START)/SPACING+1, slope=.28;
  const banks=[new Float64Array(count).fill(Infinity),new Float64Array(count).fill(Infinity)];
  for(const obj of solids) {
    const {s,offset}=locate(obj),side=Math.sign(offset);
    const edge=banks[side>0?1:0],v=obj.vertices;
    let toe=Infinity;
    for(let i=0;i<v.length;i+=6) {
      const q=locate({x:obj.x+v[i],z:obj.z+v[i+2]});
      toe=Math.min(toe,q.offset*side-width(q.s));
    }
    const mid=Math.round((s-START)/SPACING);
    for(let i=Math.max(0,mid-1);i<=Math.min(count-1,mid+1);i++) {
      const gap=Math.max(0,Math.abs(START+i*SPACING-s)-.3);
      edge[i]=Math.min(edge[i],toe+slope*gap);
    }
  }
  for(const [k,edge] of banks.entries()) {
    const side=k===0?-1:1;
    // On steep cuts the bank itself is the obstacle. Catch the sidewall
    // before the uphill tyre can ride the slope and unload the other pair.
    for(let i=0;i<count;i++) {
      const s=START+i*SPACING;
      if(cuts?.[k][i]) edge[i]=Math.min(edge[i],.24);
      if(gorge(s)) edge[i]=Math.min(edge[i],.18+4*(1-gorge(s)));
    }
    const delta=SPACING*slope;
    for(let i=1;i<count;i++)edge[i]=Math.min(edge[i],edge[i-1]+delta);
    for(let i=count-2;i>=0;i--)edge[i]=Math.min(edge[i],edge[i+1]+delta);
    // The guard face takes precedence over rocks behind or between posts.
    // Blend the two at the rail ends so there is no abrupt return edge.
    for(const panel of rail?.panels??[]) {
      if(panel.side!==side)continue;
      const start=(panel.s-START)/SPACING,end=start+panel.length/SPACING;
      for(let i=start-4;i<=end+4;i++) {
        const distance=Math.max(0,start-i,i-end);
        edge[i]=Math.max(edge[i],.85-delta*distance);
      }
    }
    let last;
    for(let i=0;i<count;i++) {
      const s=START+i*SPACING,d=edge[i];
      if(d>4){last=undefined;continue;}
      const p=road(s,side*(width(s)+d));
      const j=vertices.length/3;
      vertices.push(p.x,p.y-2,p.z,p.x,p.y+5,p.z);
      if(last!==undefined)indices.push(last,last+1,j,last+1,j+1,j);
      last=j;
    }
  }
  return {vertices:new Float32Array(vertices),indices:new Uint32Array(indices)};
}
