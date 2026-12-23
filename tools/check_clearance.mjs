// Intersect the actual tyre and body triangles at full bump. Filter by
// bounds first, then test all six edge/face pairs (including both windings).
import {registerHooks} from 'node:module';
import {readFile} from 'node:fs/promises';
import assert from 'node:assert/strict';
registerHooks({resolve(name,context,next){
  if(name==='three') name=new URL('../vendor/three/three.module.js',import.meta.url).href;
  return next(name,context);
}});
const {GLTFLoader}=await import('../vendor/three/addons/loaders/GLTFLoader.js');
const {Vector3,Ray,Box3}=await import('three');
const bytes=await readFile(new URL('../assets/truck.glb',import.meta.url));
const {scene}=await new GLTFLoader().parseAsync(bytes.buffer.slice(bytes.byteOffset,bytes.byteOffset+bytes.length),'');
const body=scene.getObjectByName('Body');
const {minLength,mountHeight}=body.userData;
const drop=Number(process.argv[2]??0);
scene.updateMatrixWorld();
const triangles=[];
body.traverse(m=>{
  if(!m.isMesh)return;
  const g=m.geometry;
  for(let i=0;i<g.index.count;i+=3) {
    triangles.push([0,1,2].map(j=>new Vector3().fromBufferAttribute(g.attributes.position,g.index.getX(i+j)).applyMatrix4(m.matrixWorld)));
  }
});
const ray=new Ray(),hit=new Vector3(),aabb=new Box3();
function crosses(a,b) {
  for(let i=0;i<3;i++){
    ray.origin.copy(a[i]);
    ray.direction.subVectors(a[(i+1)%3],a[i]);
    const length=ray.direction.lengthSq();
    ray.direction.normalize();
    if(ray.intersectTriangle(...b,false,hit) && hit.distanceToSquared(ray.origin)<length) return true;
  }
  return false;
}
function clears(wheel,drop) {
  const hub=wheel.position.clone();
  hub.y=mountHeight-minLength+drop;
  const region=new Box3().setFromCenterAndSize(hub,new Vector3(.82,.91,1.04));
  const fixed=triangles.map(tri=>({tri,box:new Box3().setFromPoints(tri)})).filter(f=>region.intersectsBox(f.box));
  const tyre=[];
  wheel.traverse(m=>{
    if(!m.isMesh || !['Rubber','Tread'].includes(m.material.name))return;
    const g=m.geometry;
    for(let i=0;i<g.index.count;i+=3) tyre.push([0,1,2].map(j=>new Vector3().fromBufferAttribute(g.attributes.position,g.index.getX(i+j))));
  });
  assert.ok(tyre.length && fixed.length);
  const up=new Vector3(0,1,0),axle=new Vector3(1,0,0);
  const temp=Array.from({length:3},()=>new Vector3());
  for(const steer of (hub.z<0?[.34,-.34,0,.255,-.255,.17,-.17,.085,-.085]:[0])) {
    for(let i=0;i<10;i++) {
      for(const tri of tyre){
        for(let j=0;j<3;j++) temp[j].copy(tri[j]).applyAxisAngle(axle,i*Math.PI/120).applyAxisAngle(up,steer).add(hub);
        aabb.setFromPoints(temp);
        for(const f of fixed) if(f.box.intersectsBox(aabb) && (crosses(temp,f.tri)||crosses(f.tri,temp))) {
          console.log('Intersects at steer',steer,'spin',i*1.5,'degrees',hit.toArray());
          return false;
        }
      }
    }
  }
  return true;
}
for(const key of ['FL','FR','RL','RR']){
  const ok=clears(scene.getObjectByName('Wheel_'+key),drop);
  console.log(key,'body drop',drop,'m, full compression clears:',ok);
  if(drop===0) assert.ok(ok);
}
