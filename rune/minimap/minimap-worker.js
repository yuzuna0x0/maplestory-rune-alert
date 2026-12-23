// Build a self-contained worker so both file:// launchers work offline.
// Only a cloned video frame crosses into it. No camera or network access.
function runMapSearch(createSearch){
  'use strict';
  const {find}=createSearch();
  const canvas=new OffscreenCanvas(1,1);
  const ctx=canvas.getContext('2d',{willReadFrequently:true});
  self.onmessage=({data:{frame,w,h}})=>{
    try{
      if(canvas.width!==w)canvas.width=w;
      if(canvas.height!==h)canvas.height=h;
      ctx.drawImage(frame,0,0,w,h);
      const image=ctx.getImageData(0,0,w,h);
      ctx.clearRect(0,0,w,h);
      const hint={};
      const box=find(image,hint);
      self.postMessage({box,covered:hint.covered});
    }finally{
      frame.close();
    }
  };
}

// One job at a time. reset() invalidates even a reply already queued by
// the browser. On unsupported browsers use the synchronous search path.
function createMapWorker(wake){
  'use strict';
  let worker=null,job=null,result=null,timeout=null;
  let disabled=typeof Worker==='undefined'||typeof OffscreenCanvas==='undefined'||
    typeof VideoFrame==='undefined';

  function reset(){
    clearTimeout(timeout);
    worker?.terminate();
    worker=job=result=null;
  }

  function failed(){
    reset();
    disabled=true;
    result={retry:true};
    wake();
  }

  function launch(){
    // Serialize the same detector used by corner scans, with no imports.
    const source='('+runMapSearch.toString()+')('+createMinimapSearch.toString()+');';
    const url=URL.createObjectURL(new Blob([source],{type:'text/javascript'}));
    let instance;
    try{instance=new Worker(url,{name:'minimap-search'});}
    finally{URL.revokeObjectURL(url);}
    instance.onmessage=({data})=>{
      if(worker!==instance||!job)return;
      clearTimeout(timeout);
      result={...job,...data};
      job=null;
      wake();
    };
    instance.onerror=instance.onmessageerror=event=>{
      if(worker!==instance)return;
      event.preventDefault();
      failed();
    };
    return instance;
  }

  function submit(src,w,h,context){
    if(disabled)return false;
    if(job||result)return true;
    let frame;
    try{
      worker??=launch();
      frame=src instanceof VideoFrame?src.clone():new VideoFrame(src,{timestamp:0});
      job=context;
      worker.postMessage({frame,w,h},[frame]);
      timeout=setTimeout(failed,3000);
      return true;
    }catch{
      frame?.close();
      reset();
      disabled=true;
      return false;
    }
  }
  return {
    submit,reset,
    discard(){if(job)reset();else result=null;},
    take(){const value=result;result=null;return value;},
    get pending(){return !!job;},
    get ready(){return !!result;}
  };
}
