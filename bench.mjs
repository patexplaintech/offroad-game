// GPU queries are asynchronous. Never stall a normal drive for a benchmark.
export function frameMeter(renderer,enabled) {
  const gl=renderer.getContext();
  const ext=enabled && gl.getExtension('EXT_disjoint_timer_query_webgl2');
  const pixel=new Uint8Array(4), queue=[],samples=[],route=[];
  let start,query,last;
  renderer.info.autoReset=false;
  const stats=window.renderStats={calls:0,triangles:0,hitches:[],maxFrameMs:0};
  if(enabled) stats.timer=ext?'GPU elapsed':'synchronized CPU + GPU';
  function sample(ms,driving) {
    if(driving) {
      route.push(ms);
      if(route.length%30===0) {
        const sorted=route.slice().sort((a,b)=>a-b);
        stats.routeMedianMs=+sorted[Math.floor(sorted.length/2)].toFixed(2);
        stats.routeP95Ms=+sorted[Math.floor(sorted.length*.95)].toFixed(2);
        stats.routeSamples=route.length;
      }
    }
    samples.push(ms);
    if(samples.length===60) {
      samples.sort((a,b)=>a-b);
      stats.medianMs=+samples[30].toFixed(2);
      stats.p95Ms=+samples[56].toFixed(2);
      console.log('[bench]',stats.timer,'ms/frame',stats.medianMs,'median',stats.p95Ms,'p95',stats.calls,'calls',stats.triangles,'triangles');
      samples.length=0;
    }
  }
  return {
    begin(state,driving){
      const now=performance.now();
      if(driving) {stats.metres=Math.floor(state.s);stats.tick=state.tick;}
      if(driving && last!==undefined) {
        const ms=+(now-last).toFixed(2);
        stats.maxFrameMs=Math.max(stats.maxFrameMs,ms);
        if(ms>50) stats.hitches.push({ms,s:Math.round(state.s)});
      }
      last=driving?now:undefined;
      renderer.info.reset();
      if(!enabled) return;
      if(ext) {
        const lost=gl.getParameter(ext.GPU_DISJOINT_EXT);
        while(queue.length && (lost || gl.getQueryParameter(queue[0],gl.QUERY_RESULT_AVAILABLE))) {
          const old=queue.shift();
          if(!lost) sample(gl.getQueryParameter(old,gl.QUERY_RESULT)/1e6,driving);
          gl.deleteQuery(old);
        }
        if(queue.length<12) {
          query=gl.createQuery();
          gl.beginQuery(ext.TIME_ELAPSED_EXT,query);
        }
      } else start=performance.now();
    },
    end(){
      const {calls,triangles}=renderer.info.render;
      Object.assign(stats,{calls,triangles});
      stats.peakCalls=Math.max(stats.peakCalls??0,calls);
      stats.peakTriangles=Math.max(stats.peakTriangles??0,triangles);
      if(!enabled) return;
      if(query) {
        gl.endQuery(ext.TIME_ELAPSED_EXT);
        queue.push(query);
        query=null;
      } else if(!ext) {
        gl.readPixels(0,0,1,1,gl.RGBA,gl.UNSIGNED_BYTE,pixel);
        sample(performance.now()-start,last!==undefined);
      }
    }
  };
}
