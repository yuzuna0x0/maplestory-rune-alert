// Distinguish an occlusion from a resize using the four observed rails.
const MinimapGeometry=(()=>{
  'use strict';

  // Use the same minimum support for a rail and for a short segment
  // that appears to re-emerge behind an overlapping window.
  const minRailLength=n=>n*.17;

  function cornerCut({t,b,l,r},w,h){
    const col=t||b,row=l||r;
    const tailX=l?col[0]:w-col[1],tailY=t?row[0]:h-row[1];
    // At least one gap must reach the shared corner. A substantial
    // remaining edge is evidence for two separate interruptions.
    if((tailX&&tailY)||tailX>=minRailLength(w)||tailY>=minRailLength(h))return null;
    return [l?[0,col[1]]:[col[0],w],t?[0,row[1]]:[row[0],h]];
  }

  const full=(gap,length)=>gap&&gap[0]===0&&gap[1]===length;
  const across=(a,b,n)=>a&&b&&!full(a,n)&&!full(b,n)&&
    Math.min(a[1],b[1])>Math.max(a[0],b[0]);
  const merge=(a,b)=>[Math.min(a[0],b[0]),Math.max(a[1],b[1])];
  const aligned=(a,b,pad)=>Math.max(Math.abs(a[0]-b[0]),Math.abs(a[1]-b[1]))<=pad;

  // Each side is null (intact) or [start,end) of the missing span.
  // Keep the measurements independent of the previous tracking state.
  function measure(image,area,pad){
    const {x,y,w,h}=area;
    const {width,height,data}=image;
    const pale=k=>{
      const g=data[k+1];
      return g>=136&&Math.abs(g-data[k])<=40&&Math.abs(g-data[k+2])<=40&&data[k+3]>168;
    };
    function line(horizontal,start,at,n){
      const gap=Math.min(Math.ceil(n*.15),Math.max(4,pad));
      let best=null;
      for(let d=-pad;d<=pad;d++){
        const pos=at+d;
        if(pos<0||pos>=(horizontal?height:width))continue;
        const base=(horizontal?pos*width+start:start*width+pos)*4;
        const step=horizontal?4:width*4;
        let hits=0,last=-1,from=n,to=0;
        for(let i=0,k=base;i<n;i++,k+=step){
          if(!pale(k))continue;
          // A bright panel can run along the right edge. Only treat thin
          // vertical marks as sides, tolerating isolated nearby icons.
          if(!horizontal&&((pos>=pad&&pale(k-4*pad)&&pale(k-12)&&pale(k-16))||
             (pos+pad<width&&pale(k+4*pad)&&pale(k+12)&&pale(k+16))))continue;
          if(i-last>gap&&(last>=0||i>pad+2)){
            from=Math.min(from,last+1);
            to=i;
          }
          hits++;last=i;
        }
        if(last<n-1-gap){from=Math.min(from,last+1);to=n;}
        if(!best||hits>best.hits)best={hits,from,to};
        if(hits>=n-4)break;
      }
      if(best.hits<minRailLength(n))return [0,n];
      if(best.to-best.from<Math.max(pad+2,n*.055))return null;
      return [best.from<=pad+2?0:best.from,best.to>=n-pad-2?n:best.to];
    }

    const t=line(true,x,y-2,w),b=line(true,x,y+h+1,w);
    const l=line(false,y,x,h),r=line(false,y,x+w-1,h);
    if(!t&&!b&&!l&&!r)return null;
    // A bright floor can fill the space between the two lower corners.
    // If both sides merge into it, verify the three outside edges at
    // fixed positions. A window extending beyond the frame fails this test.
    if(!t&&!b&&l&&r&&l[1]===h&&r[1]===h&&aligned(l,r,pad)&&Math.min(l[0],r[0])>h*.6){
      const start=Math.min(l[0],r[0]);
      function outline(base,step,normal,n,limit=pad){
        for(let d=-pad;d<=limit;d++){
          let hits=0;
          for(let i=0,k=base+d*normal;i<n;i++,k+=step){
            if(pale(k)&&!pale(k+normal)&&!pale(k+3*normal))hits++;
          }
          if(hits>=n*.80)return true;
        }
        return false;
      }
      const first=(y+start)*width+x;
      if(x>=pad+3&&x+w+pad+3<=width&&y+h+pad+3<=height&&
         outline(4*first,4*width,-4,h-start)&&outline(4*(first+w-1),4*width,4,h-start)&&
         outline(4*((y+h+1)*width+x),4,4*width,w,pad-2))return null;
    }
    return {image,area,pad,pale,line,t,b,l,r};
  }

  // A single interrupted border tells us where the obstruction starts
  // along that side, not how far it extends across the minimap.
  function fromSide({image,area},gap,upright,far){
    const {width,data}=image;
    const {x,y,w,h}=area;
    const depth=upright?w:h,span=upright?h:w;
    const stride=upright?4:4*width,step=upright?4*width:4;
    const dir=far?-stride:stride;
    const base=4*(y*width+x)+(far?(depth-1)*stride:0);
    // Look for a straight colour transition across the broken segment.
    // Ignore the remaining border itself and isolated icons inside the map.
    const start=Math.max(2,gap[0]),end=Math.min(span-2,gap[1]);
    if(end-start<6)return null;
    const skip=Math.max(1,Math.floor((end-start)/40));
    const contrast=k=>Math.max(Math.abs(data[k]-data[k+dir]),
      Math.abs(data[k+1]-data[k+dir+1]),Math.abs(data[k+2]-data[k+dir+2]));
    let cut=0,best=0;
    for(let d=3;d<=Math.floor(depth/2);d++){
      let hits=0,score=0;
      for(let i=start;i<end;i+=skip){
        const delta=contrast(base+step*i+dir*(d-1));
        if(delta>=10){hits++;score+=Math.min(delta,90);}
      }
      if(hits>=Math.ceil((end-start)/skip)*.7&&score>best){cut=d;best=score;}
    }
    if(!cut)return null;
    // A grey menu can look like a white border at its top and bottom.
    // Extend the cut only if the same boundary continues there.
    const continues=(a,b)=>{
      let hits=0;
      for(let i=a;i<b;i++)if(contrast(base+step*i+dir*(cut-1))>=10)hits++;
      return hits>0&&hits>=(b-a)*.7;
    };
    const along=[continues(2,start)?0:gap[0],continues(end,span-2)?span:gap[1]];
    const across=far?[depth-cut,depth]:[0,cut];
    return upright?[across,along]:[along,across];
  }

  // A cut is geometry only. Decide whether it is a replacement border
  // before padding it or using any of its pixels for rune detection.
  function inferCut(edges){
    const {t,b,l,r,pad,area:{w,h}}=edges;
    if(across(t,b,w)){
      return {col:merge(t,b),row:[0,h],paired:(!l||!r)&&aligned(t,b,pad)};
    }
    if(across(l,r,h)){
      return {col:[0,w],row:merge(l,r),paired:(!t||!b)&&aligned(l,r,pad)};
    }
    // A gauge can hide the last few rows without interrupting the uprights.
    if(!t&&b&&!l&&!r&&(b[0]===0||b[1]===w)){
      return {col:[0,w],row:[Math.max(0,h-2*pad),h]};
    }

    let cut;
    if([t,b,l,r].filter(Boolean).length===1){
      cut=fromSide(edges,l||r||t||b,!!(l||r),!!(r||b));
    }else if((!t||!b)&&(!l||!r)){
      cut=cornerCut(edges,w,h);
    }else return null;
    return cut?{col:cut[0],row:cut[1]}:{uncertain:true};
  }

  // Look outside the old rectangle for rails continuing in both axes.
  function extendsPast({image,area,pad,pale},horizontal){
    const {width,height}=image;
    const {x,y,w,h}=area;
    const end=horizontal?x+w:y+h;
    const limit=horizontal?width:height;
    if(end+pad>=limit)return false;
    const at=horizontal?y-2:x-1;
    const stride=horizontal?4:4*width;
    const normal=horizontal?4*width:4;
    for(let d=-pad;d<=pad;d++){
      const pos=at+d;
      if(pos<0||pos>=(horizontal?height:width))continue;
      const k=horizontal?4*(pos*width+end):4*(end*width+pos);
      let hits=0;
      for(let i=1;i<=pad;i++){
        const j=k+i*stride;
        if(pale(j)&&!pale(j+pad*normal))hits++;
      }
      if(hits>=pad*.75)return true;
    }
    return false;
  }

  function hasNewBounds(edges){
    const {t,b,l,r,area:{x,y,w,h},image:{width,height,data},pad,line,pale}=edges;
    if(!t&&!l&&full(b,w)&&full(r,h)&&extendsPast(edges,true)&&extendsPast(edges,false))
      return true;

    // A narrower, taller map leaves a new vertical border before the old end.
    if(t&&!full(t,w)&&full(b,w)){
      if(t[1]===w&&full(r,h)&&!line(false,y,x+t[0],h))return true;
      if(t[0]===0&&full(l,h)&&!line(false,y,x+t[1],h))return true;
    }

    // If only one complete side vanished, require both perpendicular rails
    // to continue beyond it. Keep the original pixel tolerances for each axis.
    if(!t&&!l&&!r&&full(b,w)&&y+h+pad<height){
      const continued=u=>[-2,-1,0,1,2].some(d=>u+d>=0&&u+d<width&&
        data[4*((y+h+pad)*width+u+d)+1]>=146);
      return continued(x-1)&&continued(x+w);
    }
    if(!t&&!b&&(!l||!r)&&(full(l,h)||full(r,h))){
      const u=full(r,h)?x+w+pad:x-pad;
      if(u<0||u>=width)return false;
      const continues=v=>[v-1,v,v+1].some(j=>{
        const k=4*(j*width+u);
        return pale(k)&&!pale(k-4*width*pad)&&!pale(k+4*width*pad);
      });
      return continues(y-2)&&continues(y+h+1);
    }
    return false;
  }

  function hasBorderAtCut({t,b,l,r,area:{x,y,w,h},line},{col,row}){
    if(b&&!t&&!l&&!r)return false;
    const vertical=full(row,h);
    if(!vertical&&!full(col,w))return false;
    for(const edge of vertical?col:row){
      if(!edge||edge===(vertical?w:h))continue;
      const gap=vertical?line(false,y,x+edge,h):line(true,x,y+edge,w);
      if(!gap)return true;
    }
    return false;
  }

  function paddedMask({col,row},{w,h},pad){
    const margin=Math.max(3,Math.ceil(pad*.7));
    const x0=Math.max(0,col[0]-margin),x1=Math.min(w,col[1]+margin);
    const y0=Math.max(0,row[0]-margin),y1=Math.min(h,row[1]+margin);
    if((x1-x0)*(y1-y0)>w*h*.87)return null;
    return {x0,y0,x1,y1};
  }

  // A broken edge always requires verification, even if its shape cannot
  // be represented as a mask. Paired cuts can corroborate an obscured title.
  function inspect(image,area,pad){
    const edges=measure(image,area,pad);
    if(!edges)return {broken:false,mask:null};
    if(hasNewBounds(edges))return {broken:true,resized:true};

    const cut=inferCut(edges);
    if(!cut||cut.uncertain)return {broken:true,mask:cut};
    if(full(cut.col,area.w)&&full(cut.row,area.h))return {broken:true,mask:null};
    if(hasBorderAtCut(edges,cut))return {broken:true,resized:true};
    return {broken:true,paired:!!cut.paired,mask:paddedMask(cut,area,pad)};
  }

  return {inspect};
})();
if(typeof module!=='undefined')module.exports=MinimapGeometry;
