import {mudCoat} from './mud.mjs';
import * as THREE from 'three';
import { buildGround,road,clamp } from './terrain.mjs';
import { makeTrack } from './track.mjs';
import {finishPass,wheelSpray} from './effects.mjs';
import { loadTruck,wetFinishes,bestGhost } from './truck.mjs';
import { turntable } from './turntable.mjs';
import {weather} from './weather.mjs';
import {buildPass} from './landscape.mjs';
import {frameMeter} from './bench.mjs';
import {sound} from './audio.mjs';
import {race} from './race.mjs';
import { chaseCamera,showcase,victory } from './camera.mjs';
import { setupUI } from './ui.mjs';
import { createSession } from './session.mjs';

async function loadReplay(file) {
  const url = new URL(file,location.href);
  if (url.origin !== location.origin) throw Error('Use a local replay file');
  const response = await fetch(url,{mode:'same-origin',redirect:'error'});
  if (!response.ok) throw Error('Could not load replay (' + response.status + ')');
  return response.json();
}

async function start() {
  const params = new URLSearchParams(location.search);
  const capture = params.get('capture') === '1';
  const studio = params.get('view') === 'truck';
  const wild=studio || params.get('look')!=='grey';
  const renderer = new THREE.WebGLRenderer({
    outputBufferType:wild?THREE.HalfFloatType:THREE.UnsignedByteType,
    canvas:document.getElementById('view'), antialias:true, preserveDrawingBuffer:capture
  });
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = THREE.PCFShadowMap;
  const scene = new THREE.Scene();
  scene.background = new THREE.Color(0xd8dfe3);
  scene.fog = new THREE.Fog(0xd8dfe3,36,124);
  const {camera,follow} = chaseCamera();
  const meter=frameMeter(renderer,params.get('bench')==='1');
  const notice=document.getElementById('notice');
  const progress=async (message,amount)=>{
    notice.textContent=message+' · '+amount+'%';
    notice.style.setProperty('--loaded',amount+'%');
    await new Promise(resolve=>requestAnimationFrame(resolve));
  };
  const loading=loadTruck(params.get('truck')==='box');
  await progress('Preparing truck',15);
  const truck=await loading;
  let u,pass,spray,post,mud;
  if(wild) {
    await progress('Lighting the pass',35);
    scene.fog=null;
    renderer.toneMapping=THREE.ACESFilmicToneMapping;
    renderer.toneMappingExposure=1.03;
    u=weather(renderer,scene);
    wetFinishes(truck);
    if(!studio) {
      mud=mudCoat(truck);
      spray=wheelSpray(u.grains);
      scene.add(spray.points);
    }
    post=finishPass(renderer);
  } else if(truck.body) {
    const {RoomEnvironment}=await import('three/addons/environments/RoomEnvironment.js');
    const generator=new THREE.PMREMGenerator(renderer), room=new RoomEnvironment();
    scene.environment=generator.fromScene(room).texture;
    scene.environmentIntensity=.4;
    room.dispose();
    generator.dispose();
  }
  const light = new THREE.DirectionalLight(0xffffff,2.05);
  light.castShadow = true;
  light.shadow.mapSize.set(1024,1024);
  Object.assign(light.shadow.camera,{left:-9,right:9,bottom:-9,top:9,near:1,far:55});
  light.shadow.normalBias = 0.025;
  scene.add(truck.root,light,light.target,new THREE.HemisphereLight(0xf5f9ff,0xcdd0d2,1.84));
  if(wild) {
    light.color.set(0xffdfae);
    light.intensity=3.85;
    light.shadow.mapSize.set(2048,2048);
    Object.assign(light.shadow.camera,{left:-22,right:22,bottom:-22,top:22,near:1,far:125});
    light.shadow.bias=-.00017;
    light.shadow.normalBias=.018;
    const sky=scene.children.find(o=>o.isHemisphereLight);
    sky.color.set(0xd4e3ff);
    sky.groundColor.set(0x887464);
    sky.intensity=1.32;
  }
  let run,ui,r,ghost,quality='High',shake=.35,started=false;
  const audio=sound();
  const coords=params.get('free')?.split(',').map(Number);
  const fixed=!studio && coords?.length===6 && coords.every(Number.isFinite);
  function move(state) {
    r.update(state,run.input);
    if(!fixed) {
      follow(state);
      if(r.finishTick) victory(camera,state,(state.tick-r.finishTick)/60);
      else if(shake) {
        const force=Math.min(1,Math.abs(state.speed)/24)*shake;
        camera.position.y+=force*(.033*Math.sin(state.tick*1.8)+.015*Math.sin(state.tick*2.44));
        camera.rotateZ(force*.003*Math.sin(state.tick*.79));
      }
    }
    spray?.tick(state);
    mud?.tick(state);
  }
  const ground = buildGround();
  await progress('Building terrain',65);
  pass=wild?buildPass(ground,u):makeTrack(ground);
  scene.add(pass);
  if (studio) {
    document.body.classList.add('studio');
    run = turntable(scene,camera,light);
  } else {
    const data = params.has('replay') ? await loadReplay(params.get('replay')) : undefined;
    r=race(!!data || fixed);
    run=await createSession(pass.ground??ground,data,r.ready);
    if(!data && !fixed)ghost=bestGhost(truck,scene);
    await progress('Warming up',90);
    ui=setupUI(run.recording,run.replay,capture,{
      race:r,audio,dev:params.get('dev')==='1',
      settings(prefs) {
        shake=prefs.shake/100;
        audio.volume(prefs.volume/100);
        if(quality!==prefs.quality) {
          quality=prefs.quality;
          light.castShadow=quality!=='Low';
          if(wild) {
            pass.plants.visible=quality!=='Low';
            u.shade.value=+light.castShadow;
            post.enabled=quality==='High';
          }
          if(started) resize();
        }
      },
      restart() {
        r.start();
        run.restart();
        move(run.state);
        resize();
      }
    });
    if(fixed) {
      camera.position.fromArray(coords);
      camera.lookAt(...coords.slice(3));
      document.body.classList.add('filming');
    }
    if(run.replay) document.body.classList.add('replay');
    move(run.state);
    // Seek from zero through the same ticks without submitting intermediate frames.
    const from=clamp(Math.floor(Number(params.get('from'))||0),0,20000);
    for(let i=0;run.replay && i<from && !run.replay.done;i++) run.captureFrame(null,move);
  }
  light.shadow.camera.updateProjectionMatrix();
  // Snap in light space to keep stationary shadow edges stable as the
  // chase camera and truck move between simulation ticks.
  const axisX=new THREE.Vector3(0,1,0),axisY=new THREE.Vector3();
  if(wild) {
    axisX.cross(u.sunDir.value).normalize();
    axisY.crossVectors(u.sunDir.value,axisX);
  }
  const texel=2*light.shadow.camera.right/light.shadow.mapSize.x;
  function snap(axis) {
    const p=light.target.position,d=p.dot(axis);
    p.addScaledVector(axis,Math.round(d/texel)*texel-d);
  }
  function render() {
    const {state,input} = run;
    const title=r?.phase==='title';
    truck.update(state,!studio && (r.finishTick || input.handbrake || input.drive*state.speed < -0.65));
    if(title) {
      showcase(camera);
      truck.root.rotation.y=2.63;
    }
    ghost?.(r.phase==='drive'?r.best?.path:null,state,r.time);
    if(!studio)audio.update(state,input,r.phase==='pause' || run.replay?.done);
    light.target.position.copy(state.position);
    if(wild) {
      snap(axisX);
      snap(axisY);
      light.position.copy(u.sunDir.value).multiplyScalar(62).add(light.target.position);
      pass.updatePlants(camera);
      spray?.sync(renderer.domElement.height);
      const {position:p,s,offset}=state;
      const f=title?new THREE.Vector3(0,0,-1).applyQuaternion(truck.root.quaternion):state.forward;
      u.bodyPose.value.set(p.x,p.z,f.x,f.z);
      u.lift.value=studio ? 1 : clamp(1.88-p.y+road(s,offset).y,0,1);
    } else light.position.set(10,18,7).add(state.position);
    meter.begin(state,started && !capture && !studio && r.phase==='drive' && state.tick>0 && !run.replay?.done);
    renderer.render(scene,camera);
    meter.end();
    ui?.draw(state,input);
  }
  function resize() {
    const {clientWidth:w,clientHeight:h} = renderer.domElement;
    // Keep high-DPI gameplay within the pixel budget of a 1440p capture.
    const ratio=Math.min(devicePixelRatio,2,Math.max(1,Math.sqrt(3686400/(w*h))));
    renderer.setPixelRatio(quality==='High'?ratio:quality==='Balanced'?Math.min(1,ratio):.75);
    renderer.setSize(w,h,false);
    camera.aspect = w/h;
    if (studio) run.frameCamera(camera.aspect);
    else camera.fov = Math.max(55,Math.min(83,55/Math.sqrt(camera.aspect)));
    camera.updateProjectionMatrix();
    render();
  }
  if(wild && !studio) {
    const layers=[
      ['Materials',on=>{u.detail.value=+on; scene.environmentIntensity=on?.77:0;}],
      ['Shadows',on=>{light.castShadow=on; u.shade.value=+on;}],
      ['Haze',on=>{u.haze.value=+on;}],
      ['Plants',on=>{pass.plants.visible=on; u.plants.value=+on;}],
      ['Spray',on=>{spray.points.visible=on;}],
      ['Post effects',on=>{post.enabled=on;}]
    ];
    const disabled=params.get('off')??'';
    const enabled=layers.map(([,toggle],i)=>{
      const on=!disabled.includes(String(i+1));
      if(!on) toggle(false);
      return on;
    });
    let hide;
    window.addEventListener('keydown',e=>{
      if(e.repeat || e.altKey || e.ctrlKey || e.metaKey || !/^Digit[1-6]$/.test(e.code))return;
      const i=Number(e.code.slice(-1))-1;
      const [label,toggle]=layers[i];
      enabled[i]=!enabled[i];
      toggle(enabled[i]);
      if(capture) render();
      else {
        clearTimeout(hide);
        notice.textContent=label+(enabled[i]?' on':' off');
        notice.hidden=false;
        hide=setTimeout(()=>notice.hidden=true,1000);
      }
    });
  }
  window.addEventListener('resize',resize);
  resize();
  // Complete first-use shader work before releasing the race clock.
  await new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve)));
  notice.hidden=true;
  started=true;
  window.renderStats.width=renderer.domElement.width;
  window.renderStats.height=renderer.domElement.height;
  window.renderStats.loadMs=Math.round(performance.now());
  console.log('Black Pass ready',window.renderStats.loadMs,'ms');

  if (capture) {
    // Frame zero is ready. Only an explicit call advances this clock.
    window.stepFrame = () => {
      const frame = run.captureFrame(ui?.sample,move);
      render();
      return frame;
    };
  } else {
    // Optional benchmark sweep samples the whole course in a short service
    // window. Simulate every tick, submitting only every Nth pose to WebGL.
    const stride=run.replay && params.get('bench')==='1'?clamp(Math.floor(+params.get('stride')),0,30):0;
    if(stride)window.renderStats.stride=stride;
    let last;
    function animate(now) {
      if(stride) {
        for(let i=0;i<stride;i++)run.advance(1/60,ui.sample,move);
      } else run.advance((now-(last ?? now))/1000,ui?.sample,move);
      last = now;
      render();
      requestAnimationFrame(animate);
    }
    requestAnimationFrame(animate);
  }
}

start().catch(error => {
  const notice = document.getElementById('notice');
  notice.hidden = false;
  notice.textContent = 'Unable to start Black Pass. ' + error.message;
  console.error(error);
});
