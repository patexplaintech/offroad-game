import * as THREE from 'three';
import { START, SPACING, LENGTH, lanes, road, surfaceAt } from './terrain.mjs';

export function makeTrack({vertices,indices}) {
  // Duplicate corners so each triangle has a single test-surface colour.
  const mesh = new THREE.BufferGeometry();
  const positions = [], colors = [];
  const tints = {rock:0x777d82, mud:0x5e6266, water:0x969da1};
  const color = new THREE.Color();
  for (let i = 0; i < indices.length; i += 6) {
    const slot = indices[i], strip = slot % lanes.length;
    const s = START + Math.floor(slot/lanes.length)*SPACING;
    const shoulder = strip === 0 || strip === lanes.length-2;
    const edge = strip === 2 || strip === 4;
    const line = s === LENGTH || s === 0;
    color.setHex(shoulder ? 0x545a5f : edge || line ? 0xe3e6e6 : tints[surfaceAt(s).name]);
    for (let j = 0; j < 6; j++) {
      const n = indices[i+j]*3;
      positions.push(vertices[n],vertices[n+1],vertices[n+2]);
      colors.push(color.r,color.g,color.b);
    }
  }
  mesh.setAttribute('position',new THREE.Float32BufferAttribute(positions,3));
  mesh.setAttribute('color',new THREE.Float32BufferAttribute(colors,3));
  mesh.computeVertexNormals();
  const ground = new THREE.Mesh(mesh,new THREE.MeshLambertMaterial({
    vertexColors:true, side:THREE.DoubleSide
  }));
  ground.receiveShadow = true;

  // 10 m intervals give a speed reference on an otherwise featureless surface.
  const posts = new THREE.InstancedMesh(new THREE.BoxGeometry(0.13,0.73,0.13),
    new THREE.MeshLambertMaterial({color:0xf4f5f5}),2*(LENGTH/10+1));
  let index = 0;
  for (let s = 0; s <= LENGTH; s += 10) for (const side of [-1,1]) {
    const p = road(s,side*5.85);
    posts.setMatrixAt(index++,new THREE.Matrix4().makeTranslation(p.x,p.y+0.35,p.z));
  }
  ground.add(posts);
  return ground;
}
