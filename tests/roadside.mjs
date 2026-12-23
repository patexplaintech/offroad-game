import assert from 'node:assert/strict';
import {createSimulation,HZ} from '../physics.mjs';

// Segmented test barrier across a level pad. Both windings, duplicated
// endpoints and a diagonal in each panel exercise the actual mesh solver.
async function impact(degrees) {
  const a=degrees*Math.PI/180, nx=Math.cos(a),nz=-Math.sin(a);
  const vertices=[],indices=[];
  for(let i=-80;i<80;i+=4) {
    const j=vertices.length/3;
    for(const t of [i,i+4])for(const y of [-2,4])vertices.push(nz*t,y,-55-nx*t);
    indices.push(j,j+1,j+2,j+1,j+3,j+2);
  }
  const sim=await createSimulation({
    vertices:new Float32Array([-200,0,200,200,0,200,200,0,-200,-200,0,-200]),
    indices:new Uint32Array([0,1,2,0,2,3]),
    rail:{vertices:new Float32Array(vertices),indices:new Uint32Array(indices)}
  });
  const distance=p=>Math.sign(degrees)*(nx*p.x+nz*(p.z+55));
  let s=sim.state(),hit,slowest=Infinity,highest=0,edge=-Infinity;
  try {
    for(let i=0;i<6*HZ;i++) {
      const before=s;
      s=sim.step({drive:1});
      assert.equal(s.resets,1);
      assert.equal(s.steer,0);
      if(!hit && s.speed<before.speed-.1)hit=before;
      highest=Math.max(highest,s.position.y);
      assert.ok(Math.abs(s.roll)<.3);
      // Conservative outer tyre points along both axles.
      for(const fore of [-1.5,1.5])for(const side of [-1.17,1.17]) {
        const {x,z}=s.forward;
        const outside=distance({x:s.position.x+fore*x-side*z,z:s.position.z+fore*z+side*x});
        edge=Math.max(edge,outside);
      }
      if(hit) {
        slowest=Math.min(slowest,s.speed);
        if(s.tick-hit.tick>=HZ)break;
      }
    }
    assert.ok(hit && hit.speed>17);
    assert.ok(highest<1 && edge<.025,'Truck climbed or crossed the rail at '+degrees+'°');
    if(Math.abs(degrees)<20) {
      const kept=slowest/hit.speed;
      console.log(degrees+'° at '+(hit.speed*3.6).toFixed(1)+' km/h, retained '+(100*kept).toFixed(1)+'% over 1 s');
      assert.ok(kept>=.6);
    } else {
      assert.ok(Math.abs(s.speed)<.25,'Direct impact should stop');
      const stopped=s.position.z;
      for(let i=0;i<HZ;i++)s=sim.step({drive:-1});
      assert.ok(s.position.z>stopped+1 && s.speed< -2 && s.resets===1);
      console.log('Direct stop and reverse passed');
    }
  } finally {sim.free();}
}
for(const a of [-19.9,-12,-6,6,12,19.9,90])await impact(a);
