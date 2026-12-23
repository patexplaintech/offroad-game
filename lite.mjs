import * as T from 'three';
import {START,END,SPACING,locate} from './terrain.mjs';

// In Lite render straight into the canvas. Apply the same filmic curve in
// each surface shader, avoiding the multisampled HDR and FXAA targets.
export function directOutput(scene,phone=false) {
  const saved=new Map();
  const defines='#define BP_LITE\n'+(phone?'#define BP_PHONE\n':'');
  return lite=>{
    if(!lite) {
      for(const [mat,original] of saved) {
        Object.assign(mat,original);
        mat.needsUpdate=true;
      }
      saved.clear();
      return;
    }
    scene.traverse(({material:mat})=>{
      if(!mat || saved.has(mat))return;
      const {onBeforeCompile,customProgramCacheKey}=mat;
      const key=mat.customProgramCacheKey();
      saved.set(mat,{onBeforeCompile,customProgramCacheKey});
      mat.customProgramCacheKey=()=>key+'-direct';
      mat.onBeforeCompile=function(shader,renderer) {
        onBeforeCompile.call(this,shader,renderer);
        shader.fragmentShader=defines+'#include <tonemapping_pars_fragment>\n'+shader.fragmentShader.replace(
          '#include <tonemapping_fragment>','gl_FragColor.rgb = ACESFilmicToneMapping(gl_FragColor.rgb);');
      };
      mat.needsUpdate=true;
    });
  };
}

// Restrict the submitted triangles without touching the collision mesh.
// Road and bank indices are ordered in half-metre rows.
function roadWindow(meshes,markers,restore) {
  const rows=(END-START)/SPACING;
  const stations=markers.userData.stations;
  const source=markers.instanceMatrix,colors=markers.instanceColor;
  const originalCount=markers.count;
  markers.dispose();
  markers.instanceMatrix=source.clone();
  markers.instanceColor=colors.clone();
  markers.frustumCulled=false;
  restore.push(()=>{
    markers.dispose();
    markers.instanceMatrix=source;
    markers.instanceColor=colors;
    markers.count=originalCount;
    markers.frustumCulled=true;
  });
  // The near field keeps the exact half-metre triangles. Connect the
  // distant rows sparsely so the pass remains continuous across the valley.
  // Banks and road select identical rows, including around the hairpins.
  const strips=meshes.map(geo=>{
    const full=geo.index;
    const stride=geo.attributes.position.count/(rows+1);
    const row=full.count/rows;
    const index=new T.BufferAttribute(new full.array.constructor(row*1024),1);
    index.setUsage(T.DynamicDrawUsage);
    geo.dispose();
    geo.setIndex(index);
    restore.push(()=>{geo.dispose();geo.setIndex(full);});
    return {geo,full,stride,row,index};
  });
  let previous;
  return camera=>{
    const {s}=locate(camera.position);
    const section=Math.round(s/24)*24;
    if(section===previous)return;
    previous=section;
    for(const {geo,full,stride,row,index} of strips) {
      let n=0;
      for(let i=0;i<rows;) {
        const d=Math.abs(START+i*SPACING-section);
        const step=Math.min(rows-i,d<44?1:d<172?4:32);
        for(let j=0;j<row;j++) {
          const base=full.array[j];
          index.array[n++]=base+stride*(base<stride?i:i+step-1);
        }
        i+=step;
      }
      index.clearUpdateRanges();
      index.addUpdateRange(0,n);
      index.needsUpdate=true;
      geo.setDrawRange(0,n);
    }
    // Keep rails and their road surface in the same window. Always show
    // the summit arch in time for the long approach.
    let count=0;
    for(let i=0;i<stations.length;i++)if(Math.abs(stations[i]-section)<161) {
      markers.instanceMatrix.copyAt(count,source,i);
      markers.instanceColor.copyAt(count++,colors,i);
    }
    markers.count=count;
    markers.instanceMatrix.needsUpdate=markers.instanceColor.needsUpdate=true;
  };
}

// Preserve each original column footprint, lean and silhouette. The two
// triangles per side in the original mesh are (a,b,c), (a,c,d).
function cliffs(mesh) {
  const source=mesh.geometry.attributes,positions=[],colors=[];
  for(const [first,n,rings] of mesh.userData.columns) {
    const last=first+(rings-1)*n*6;
    for(let j=0;j<n;j++) {
      const i=first+j*6,k=last+j*6;
      for(const index of [i,k+1,k+2,i,k+2,i+5]) {
        const p=index*3;
        positions.push(...source.position.array.subarray(p,p+3));
        colors.push(...source.color.array.subarray(p,p+3));
      }
    }
    const cap=(last+6*n)*3,end=cap+9*(n-2);
    positions.push(...source.position.array.subarray(cap,end));
    colors.push(...source.color.array.subarray(cap,end));
  }
  const geo=new T.BufferGeometry();
  geo.setAttribute('position',new T.Float32BufferAttribute(positions,3));
  geo.setAttribute('color',new T.Float32BufferAttribute(colors,3));
  geo.computeVertexNormals();
  return geo;
}

function ridgeGrid(mesh,rows,cols) {
  const geo=new T.BufferGeometry(),indices=[];
  const step=4;
  for(const [key,attr] of Object.entries(mesh.geometry.attributes)) {
    const values=[];
    for(let i=0;i<=rows;i+=step)for(let j=0;j<=cols;j+=step) {
      const k=(i*(cols+1)+j)*attr.itemSize;
      values.push(...attr.array.subarray(k,k+attr.itemSize));
    }
    geo.setAttribute(key,new T.Float32BufferAttribute(values,attr.itemSize));
  }
  const n=Math.floor(cols/step)+1;
  for(let i=0;i<Math.floor(rows/step);i++)for(let j=0;j<n-1;j++) {
    const k=i*n+j;
    indices.push(k,k+1,k+n,k+1,k+n+1,k+n);
  }
  geo.setIndex(indices);
  return geo;
}

function thin(mesh,kind) {
  const matrix=new T.Matrix4(),tint=new T.Color(),keep=[];
  for(let i=0;i<mesh.count;i++) {
    mesh.getMatrixAt(i,matrix);
    if(kind==='scree' ? matrix.getMaxScaleOnAxis()>.52 || i%9===0 : i%5===0)keep.push(i);
  }
  const sparse=new T.InstancedMesh(mesh.geometry,mesh.material,keep.length);
  keep.forEach((source,i)=>{
    mesh.getMatrixAt(source,matrix);
    mesh.getColorAt(source,tint);
    sparse.setMatrixAt(i,matrix);
    sparse.setColorAt(i,tint);
  });
  return sparse;
}

export function sceneryDetail(group,ribbons,ridges) {
  const update=group.updatePlants;
  const restore=[];
  return (lite,phone=false)=>{
    if(!!group.lite===lite)return;
    group.lite=lite;
    if(!lite) {
      for(const undo of restore)undo();
      restore.length=0;
      for(const g of ribbons)g.setDrawRange(0,Infinity);
      group.updatePlants=update;
      return;
    }
    function swap(mesh,geo) {
      const full=mesh.geometry;
      full.dispose();
      mesh.geometry=geo;
      restore.push(()=>{geo.dispose();mesh.geometry=full;});
    }
    for(const ridge of ridges)swap(ridge[0],ridgeGrid(...ridge));
    group.traverse(mesh=>{
      const kind=mesh.material?.customProgramCacheKey();
      // Let nearer geometry reject hidden fragments before shading the
      // distant mountain grids and the valley floor on a phone.
      if(phone && (kind==='crags' || kind==='valley')) {
        const order=mesh.renderOrder;
        mesh.renderOrder=kind==='crags'?1:2;
        restore.push(()=>{mesh.renderOrder=order;});
      }
      if(kind==='basalt')swap(mesh,cliffs(mesh));
      if(kind==='grass')mesh.dispose();
      if(kind==='moss' || kind==='scree') {
        const full={instanceMatrix:mesh.instanceMatrix,instanceColor:mesh.instanceColor,count:mesh.count};
        const reduced=thin(mesh,kind);
        mesh.dispose();
        mesh.instanceMatrix=reduced.instanceMatrix;
        mesh.instanceColor=reduced.instanceColor;
        mesh.count=reduced.count;
        restore.push(()=>{mesh.dispose();Object.assign(mesh,full);});
      }
    });
    const markers=group.children.find(mesh=>mesh.userData.stations);
    const windowRoad=roadWindow(ribbons,markers,restore);
    group.updatePlants=camera=>{windowRoad(camera);update(camera);};
  };
}
