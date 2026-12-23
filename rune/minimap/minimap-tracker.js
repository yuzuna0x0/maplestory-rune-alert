// Minimap tracking, title changes and verification deadlines for both applications.
const MapFinder=(()=>{
  'use strict';

  // Classic scripts allow both launchers to open directly from disk.
  const node=typeof module!=='undefined'&&module.exports;
  const {find,matches,headerMargin}=node?require('./minimap-finder.js'):MinimapSearch;
  const {inspect}=node?require('./minimap-visibility.js'):MinimapGeometry;
  const {createSampler,extract,readFrames,drawPreview}=node?require('./minimap-capture.js'):MinimapFrames;

  const timing=Object.freeze({rune:250,cover:1000,position:3000});
  const earlyMs=12;
  const cornerWidth=540,cornerHeight=380;

  // Back off only the expensive full search. The default corner is
  // checked every second regardless of how long the map has been absent.
  function fullSearchInterval(absentMs){
    if(absentMs>=30000)return 10000;
    if(absentMs>=15000)return 5000;
    if(absentMs>=5000)return 3000;
    return timing.cover;
  }

  // Use the scheduled deadline when a tick is close, to avoid clock drift.
  function advance(now,deadline,period,tracking){
    return (tracking&&Math.abs(now-deadline)<50?deadline:now)+period;
  }

  // This canvas is separate from the preview and never sent to the archive.
  // Sample only the two title lines, independently of the rune scan rate.
  function createTitleWatch(){
    const interval=timing.position,cols=112,rows=36;
    const canvas=document.createElement('canvas');
    canvas.width=cols;canvas.height=rows;
    const ctx=canvas.getContext('2d',{willReadFrequently:true});
    let anchor=null,nextAt=Infinity,pending=null;
    // Full frames and static image inspection need no temporal confirmation.
    function confirm(box,frameTime){
      const previous=pending;
      pending=null;
      if(!box?.partial)return box;
      if(previous&&frameTime!==previous.frameTime&&
         ['x','y','w','h'].every(k=>Math.abs(box[k]-previous.box[k])<=4))return box;
      pending={box,frameTime};
      return null;
    }
    function reset(){
      pending=anchor=null;nextAt=Infinity;
      ctx.clearRect(0,0,cols,rows);
    }
    function title(src,box){
      const s=box.scale;
      if(!s)return null;
      // Exclude the thumbnail, the toolbar and the moving markers in the map.
      const x=box.x+56*s,top=Math.max(0,box.y-62*s);
      const w=box.w-60*s,h=box.y-4*s-top;
      if(w<10||h<8)return null;
      ctx.imageSmoothingEnabled=true;
      ctx.drawImage(src,x,top,w,h,0,0,cols,rows);
      const pixels=ctx.getImageData(0,0,cols,rows).data;
      const strokes=new Uint8Array(cols*rows);
      for(let i=0,k=0;i<strokes.length;i++,k+=4){
        const r=pixels[k],g=pixels[k+1],b=pixels[k+2];
        // Retain light neutral lettering; ignore small shifts in panel tint.
        if(Math.max(r,g,b)-Math.min(r,g,b)<75)
          strokes[i]=Math.max(0,Math.min(100,g-100));
      }
      return strokes;
    }
    function different(a,b){
      // Compare each line independently so a new map in the same region counts.
      const half=cols*rows/2;
      for(let start=0;start<a.length;start+=half){
        let ink=0,lost=0,added=0,left=cols,right=0;
        for(let i=start;i<start+half;i++){
          ink+=a[i];
          const diff=b[i]-a[i];
          if(Math.abs(diff)<=28)continue;
          if(diff>0)added+=diff;
          else lost-=diff;
          left=Math.min(left,i%cols);
          right=Math.max(right,i%cols);
        }
        if(ink<850)continue;
        // A cursor over the blank part adds strokes without replacing the name.
        if(lost>ink*.58 || (lost>ink*.12&&added>ink*.08&&lost+added>ink*.32))return true;
        // An adjacent map can differ by just one digit at the end of a long name.
        if(right-left<=14&&Math.min(lost,added)>300&&lost+added>900&&
           Math.max(lost,added)<4*Math.min(lost,added))return true;
      }
      return false;
    }
    function bind(src,box,now){
      pending=null;
      anchor=title(src,box);
      nextAt=anchor?now+interval:Infinity;
    }
    function changed(src,box,now,force=false,mask=null){
      // A 250 ms video tick can arrive a few ms early. Keep the 3 s cadence.
      if(!box||!anchor||(!force&&now+earlyMs<nextAt))return false;
      nextAt=(!force&&now-nextAt<50?nextAt:now)+interval;
      const current=title(src,box);
      if(!current)return false;
      if(mask&&mask.y0===0){
        // Compare only the unoccluded columns of the original title.
        const start=56*box.scale,span=box.w-60*box.scale;
        for(let i=0;i<current.length;i++){
          const x=start+span*(i%cols)/cols;
          if(x>=mask.x0&&x<mask.x1)current[i]=anchor[i];
        }
      }
      if(!different(anchor,current))return false;
      reset();
      return true;
    }
    return {reset,bind,changed,confirm,get confirming(){return !!pending;},get nextAt(){return nextAt;}};
  }

  // The lab can select a frame between cover checks. Verify that exact
  // image independently of the live tracker's last observation.
  function canRecord(image,area,pad){
    const fresh=find(image,null,true);
    if(!fresh||fresh.partial||!['x','y','w','h'].every(key=>Math.abs(fresh[key]-area[key])<=5))
      return false;
    const {resized,mask}=inspect(image,area,pad);
    return !resized&&!mask;
  }

  // An observation describes this frame only. It cannot move the tracked
  // rectangle, change a deadline, or count as evidence that a rune vanished.
  function observe(image,area,pad,verify){
    const {broken,resized,mask,paired}=inspect(image,area,pad);
    if(resized)return {resized:true};
    const verified=verify||broken;
    const hint={};
    const valid=!verified||matches(image,area,pad,hint);
    const covered=hint.covered||(mask&&paired);
    const visible=valid||(covered&&mask&&!mask.uncertain);
    return {image,area,mask,visible,covered,verified};
  }

  function nativeBox(box,k,width,height){
    const x=Math.round(box.x/k),y=Math.round(box.y/k);
    return {x,y,w:Math.min(width-x,Math.round(box.w/k)),
      h:Math.min(height-y,Math.round(box.h/k)),scale:box.scale/k};
  }

  // Only publish verified geometry. When a crop is hidden, keep the last
  // known rectangle as a search hint but do not hand it to the detector.
  function createTracker(background=null){
    const watch=createTitleWatch();
    const sampler=createSampler();
    const rememberMs=timing.position;
    let width=0,height=0,k=1,pad=6;
    let state='missing',known=null,lastMask=null,missingSince=null;
    let retryAt=0,positionAt=0,searchAt=0;

    function forget(absentSince=null){
      background?.discard();
      known=lastMask=null;
      missingSince=absentSince;
      searchAt=positionAt=0;
      watch.reset();
    }

    function reset(){
      background?.reset();
      forget();
      state='missing';
      retryAt=width=height=0;
      sampler.clear();
    }

    function setSize(w,h){
      reset();
      width=w;
      height=h;
      k=Math.min(1,2200/w,1500/h);
      pad=Math.ceil(6/k);
    }

    function tracking(){
      return !!known&&(state==='ready'||state==='partial');
    }

    function nextCheck(){
      return tracking()?Math.min(retryAt,positionAt,watch.nextAt):retryAt;
    }

    function nearby(src,verify){
      const {image,area}=sampler.around(src,width,height,known,pad,headerMargin(known.w));
      return observe(image,area,pad,verify);
    }

    function keep(observation,now,sample){
      background?.discard();
      const {image,area,mask,verified}=observation;
      const active=tracking();
      if(!active||now+earlyMs>=positionAt)
        positionAt=advance(now,positionAt,timing.position,active);
      state=mask?'partial':'ready';
      lastMask=mask;
      missingSince=null;
      watch.confirm(null);
      if(sample){
        sample.frame=extract(image,area,mask);
        sample.verified=verified;
      }
      return known;
    }

    // The map is visible but may be a different map with the same dimensions.
    function sameTitle(src,mask,now){
      const recovered=!mask&&state!=='ready';
      return !watch.changed(src,known,now,recovered,mask);
    }

    function queueSearch(src,now,replacement){
      return background?.submit(src,Math.max(1,Math.round(width*k)),Math.max(1,Math.round(height*k)),
        {now,replacement,stamp:src.timestamp??src.currentTime});
    }

    // A reply is only a location hint. Validate the latest native crop
    // before publishing any coordinates or passing pixels to the detector.
    function acceptSearch(src,result,now,sample){
      const {box,covered,replacement,stamp}=result;
      if(!box){
        if(!replacement)miss(covered,result.now);
        return null;
      }
      const next=nativeBox(box,k,width,height);
      if(replacement&&(box.partial||sameBounds(next)))return null;
      const {image,area}=sampler.around(src,width,height,next,pad,headerMargin(next.w));
      const current=observe(image,area,pad,true);
      const hidden=hidesSide(current.mask,next);
      if(!current.visible||current.resized||current.mask?.uncertain||hidden||
          (replacement&&current.mask)){
        if(!replacement)miss(hidden||current.covered,result.now);
        return null;
      }
      if(!watch.confirm(box,stamp)){
        confirmLater(result.now);
        return null;
      }
      startTracking(src,next,now,sample);
      return keep(current,now,sample);
    }

    function fullScreen(src){
      return sampler.pixels(src,0,0,width,height,
        Math.max(1,Math.round(width*k)),Math.max(1,Math.round(height*k)));
    }

    // The old top and left rails can survive a map change. Look for a
    // complete replacement inside the pixels we already have. While paused,
    // also check the rest of the screen at the normal position interval.
    function recoverCovered(src,observation,now,sample){
      if(state!=='covered'||missingSince!==null)searchAt=now+timing.position;
      state='covered';
      lastMask=missingSince=null;
      watch.confirm(null);

      const scanAll=now+earlyMs>=searchAt;
      if(scanAll)searchAt=now+timing.position;
      retryAt=Math.min(now+timing.cover,searchAt);
      if(scanAll&&queueSearch(src,now,true))return null;
      return tryReplacement(src,observation,now,sample,scanAll);
    }

    function sameBounds(next){
      return known&&['x','y','w','h'].every(key=>Math.abs(next[key]-known[key])<=pad);
    }

    // A failed search must preserve the last reliable coordinates.
    function tryReplacement(src,{image,area},now,sample,scanAll=false){
      if(scanAll)image=fullScreen(src);
      const box=find(image,null,!scanAll);
      if(!box||box.partial)return null;
      const next=scanAll?nativeBox(box,k,width,height):{
        x:known.x-area.x+box.x,y:known.y-area.y+box.y,
        w:box.w,h:box.h,scale:box.scale
      };
      if(sameBounds(next))return null;
      if(inspect(image,box,scanAll?6:pad).broken)return null;

      startTracking(src,next,now,sample);
      if(sample)sample.frame=scanAll&&k!==1?sampler.crop(src,next):extract(image,box);
      return known;
    }

    function checkKnown(src,now,sample,force,verify){
      const observation=nearby(src,verify);
      if(observation.visible){
        // A newly interrupted edge may also be the bottom of a smaller
        // map. Reuse this crop once, without scanning the whole screen.
        if(observation.mask&&!lastMask){
          const replacement=tryReplacement(src,observation,now,sample);
          if(replacement)return replacement;
        }
        if(sameTitle(src,observation.mask,now))return keep(observation,now,sample);
        forget();
      }else{
        if(observation.covered)return recoverCovered(src,observation,now,sample);
        retryAt=now+timing.cover;
        missingSince??=now;
        if(state!=='missing')searchAt=0;
        state='missing';
        lastMask=null;
        if(!force&&now+earlyMs<searchAt&&!observation.resized)return null;
      }
      return search(src,now,sample,force);
    }

    // Keep a local retry cheap. A rectangle reaching the crop boundary
    // needs a full scan to establish its actual size.
    function tryCorner(src,hint){
      const w=Math.min(width,Math.round(cornerWidth/k));
      const h=Math.min(height,Math.round(cornerHeight/k));
      const image=sampler.pixels(src,0,0,w,h,Math.round(w*k),Math.round(h*k));
      let box=find(image,hint);
      if(box&&(box.x+box.w>=image.width-5||box.y+box.h>=image.height-5))box=null;
      return {image,box};
    }

    function search(src,now,sample,force){
      const hint={};
      const small=width*k<=cornerWidth&&height*k<=cornerHeight;
      const inCorner=!known||((known.x+known.w)*k<cornerWidth-5&&
        (known.y+known.h)*k<cornerHeight-5);
      let image,box;
      if(!small&&inCorner){
        ({image,box}=tryCorner(src,hint));
        if(!box&&!force&&now+earlyMs<searchAt){
          if(hint.covered){
            state='covered';
            if(!known)missingSince=null;
            searchAt=retryAt;
          }
          return null;
        }
      }
      if(!box){
        if(queueSearch(src,now,false)){
          if(state==='ready'||state==='partial')state='missing';
          return null;
        }
        image=fullScreen(src);
        box=find(image,hint);
      }
      const candidate=watch.confirm(box,src.timestamp??src.currentTime);
      if(candidate)return bind(src,candidate,image,now,sample);
      if(watch.confirming)confirmLater(now);
      else miss(hint.covered,now);
      return null;
    }

    function confirmLater(now){
      if(state!=='covered')state='confirming';
      searchAt=retryAt=now+timing.rune;
    }

    function miss(covered,now){
      watch.confirm(null);
      if(covered){
        state='covered';
        if(!known)missingSince=null;
        searchAt=retryAt;
      }else{
        state='missing';
        missingSince??=now;
        // On small captures the corner check already covers the entire image.
        const small=width*k<=cornerWidth&&height*k<=cornerHeight;
        searchAt=small?retryAt:now+fullSearchInterval(now-missingSince);
      }
    }

    function startTracking(src,rectangle,now,sample){
      background?.discard();
      known=rectangle;
      watch.bind(src,known,now);
      state='ready';
      missingSince=lastMask=null;
      retryAt=now+timing.cover;
      positionAt=now+timing.position;
      if(sample)sample.verified=true;
    }

    // A fully hidden side cannot establish the width of a new rectangle.
    function hidesSide(mask,box){
      return mask&&mask.y0===0&&mask.y1===box.h&&(mask.x0===0||mask.x1===box.w);
    }

    function bind(src,box,image,now,sample){
      startTracking(src,nativeBox(box,k,width,height),now,sample);
      if(box.partial){
        const first=nearby(src,true);
        const mask=first.mask;
        if(hidesSide(mask,known)){
          known=null;
          watch.reset();
          state='covered';
          return null;
        }
        if(mask)return keep(first,now,sample);
      }
      // For downscaled searches the caller crops the original source.
      if(sample&&k===1)sample.frame=extract(image,known);
      return known;
    }

    function update(src,w,h,now,sample,force=false){
      if(sample){sample.frame=null;sample.verified=false;}
      if(w!==width||h!==height)setSize(w,h);
      if(known&&missingSince!==null&&now-missingSince>=rememberMs){
        // Expire the coordinates without restarting the absence clock.
        forget(missingSince);
        retryAt=0;
      }
      const result=background?.take();
      if(result){
        if(!result.retry)return acceptSearch(src,result,now,sample);
        // A worker error permanently selects the original synchronous path.
        searchAt=retryAt=0;
      }
      const active=tracking();
      if(!force&&now+earlyMs<nextCheck()){
        if(!active)return null;
        // Reuse only the rectangle and mask, never stale rune pixels.
        if(sample)sample.frame=sampler.crop(src,known,lastMask);
        return known;
      }
      if(!active||now+earlyMs>=retryAt)
        retryAt=advance(now,retryAt,timing.cover,active);
      if(!known)return search(src,now,sample,force);
      // An imminent alert must verify the current image even between ticks.
      const verify=force||!active||now+earlyMs>=positionAt;
      return checkKnown(src,now,sample,force,verify);
    }

    // A single search never schedules another check or retains a mask.
    function findOnce(src,w,h){
      // undefined means a full search is still running. Only consume the
      // response for this capture size and keep no recurring search timer.
      if(background?.pending&&w===width&&h===height)return undefined;
      if(!background?.ready)reset();
      try{
        const box=update(src,w,h,performance.now(),null,true);
        if(background?.pending)return undefined;
        return state==='ready'?box:null;
      }finally{
        if(!background?.pending)reset();
      }
    }

    return {
      reset,update,findOnce,
      get state(){return state;},
      get remembered(){return known;},
      get uncertain(){return !!lastMask?.uncertain;},
      get nextAt(){
        if(background?.ready)return 0;
        if(!known||missingSince===null)return nextCheck();
        return Math.min(retryAt,missingSince+rememberMs);
      }
    };
  }

  // Store proportions so relaunching at the same size recovers exact pixels.
  function relative({x,y,w,h},width,height){
    return {x:x/width,y:y/height,w:w/width,h:h/height};
  }
  function validRegion(r){
    return !!r&&['x','y','w','h'].every(k=>Number.isFinite(r[k]))&&
      r.x>=0&&r.y>=0&&r.w>0&&r.h>0&&r.x+r.w<=1.0001&&r.y+r.h<=1.0001;
  }
  function fixedBox(r,width,height){
    if(!validRegion(r)||!width||!height)return null;
    const x=Math.min(width-1,Math.round(r.x*width)),y=Math.min(height-1,Math.round(r.y*height));
    return {x,y,w:Math.min(width-x,Math.max(1,Math.round(r.w*width))),
      h:Math.min(height-y,Math.max(1,Math.round(r.h*height)))};
  }

  return {find,matches,headerMargin,createTitleWatch,createTracker,readFrames,drawPreview,timing,canRecord,
    relative,validRegion,fixedBox};
})();
if(typeof module!=='undefined')module.exports=MapFinder;
