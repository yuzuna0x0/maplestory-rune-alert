// Capture native pixels, isolate hidden areas and draw the preview.
const MinimapFrames=(()=>{
  'use strict';

  // Keep these original pixels only for the lifetime of the corresponding
  // frame. The scanner, colour picker and lab always see the masked pixels.
  const overlays=new WeakMap();
  function drawPreview(ctx,frame,display=frame){
    ctx.putImageData(display,0,0);
    const overlay=overlays.get(frame);
    if(!overlay)return;
    const {x,y,pixels}=overlay;
    ctx.putImageData(pixels,x,y);
    ctx.save();
    ctx.fillStyle='rgba(255, 55, 72, 0.34)';
    ctx.fillRect(x,y,pixels.width,pixels.height);
    ctx.restore();
  }

  function createSampler(){
    const canvas=document.createElement('canvas');
    const ctx=canvas.getContext('2d',{willReadFrequently:true});
    function clear(){
      canvas.width=canvas.height=1;
    }
    function pixels(src,x,y,w,h,W=w,H=h){
      if(canvas.width!==W)canvas.width=W;
      if(canvas.height!==H)canvas.height=H;
      ctx.drawImage(src,x,y,w,h,0,0,W,H);
      const image=ctx.getImageData(0,0,W,H);
      ctx.clearRect(0,0,W,H);
      return image;
    }
    function crop(src,{x,y,w,h},mask){
      return applyMask(pixels(src,x,y,w,h),mask);
    }
    function around(src,width,height,box,pad,margin){
      const {x,y,w,h}=box;
      const left=Math.max(0,x-pad-3),top=Math.max(0,y-margin);
      const right=Math.min(width,x+w+pad+3),bottom=Math.min(height,y+h+pad+3);
      const area={x:x-left,y:y-top,w,h};
      const image=pixels(src,left,top,right-left,bottom-top);
      return {image,area};
    }
    return {clear,pixels,crop,around};
  }

  // Extract only native-resolution map pixels from the verified frame.
  // Do not draw/read the source video twice or expose the toolbar to the lab.
  function extract(image,area,mask){
    const {x,y,w,h}=area;
    const out=new ImageData(w,h);
    for(let row=0;row<h;row++){
      const start=4*((y+row)*image.width+x);
      out.data.set(image.data.subarray(start,start+4*w),row*4*w);
    }
    return applyMask(out,mask);
  }
  function applyMask(out,mask){
    if(mask&&!mask.uncertain){
      const w=out.width;
      const {x0,y0,x1,y1}=mask;
      const pixels=new ImageData(x1-x0,y1-y0);
      for(let row=y0;row<y1;row++){
        const start=4*(row*w+x0),end=4*(row*w+x1);
        pixels.data.set(out.data.subarray(start,end),4*(row-y0)*pixels.width);
        out.data.fill(0,start,end);
      }
      overlays.set(out,{x:x0,y:y0,pixels});
    }
    return out;
  }

  // A visible video and a background tab can have different timer cadences.
  // Keep one latest frame, so a slow scan never queues old game frames.
  function readFrames(track,onFrame){
    if(typeof MediaStreamTrackProcessor==='undefined')return null;
    let reader;
    try{reader=new MediaStreamTrackProcessor({track,maxBufferSize:1}).readable.getReader();}
    catch{return null;}
    let stopped=false,latest=null;
    function stop(){
      if(stopped)return;
      stopped=true;
      reader.cancel().catch(()=>{});
      latest?.close();latest=null;
    }
    (async()=>{
      try{
        while(!stopped){
          const {value,done}=await reader.read();
          if(done)break;
          if(stopped){value.close();break;}
          latest?.close();latest=value;
          onFrame(performance.now());
        }
      }catch(e){if(!stopped)console.warn('프레임 읽기 중단',e);}
      finally{stop();}
    })();
    return {stop,get latest(){return latest;}};
  }

  return {createSampler,extract,readFrames,drawPreview};
})();
if(typeof module!=='undefined')module.exports=MinimapFrames;
