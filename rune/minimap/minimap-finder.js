// Locate the map and validate a known rectangle in image coordinates.
function createMinimapSearch(){
  'use strict';

  // A standard header is ~96 px tall at 1x. Use the map width only as an
  // upper bound: wide maps and moved windows need not be at the screen edge.
  const maxScale=width=>Math.min(4,(width+12)/205);
  const headerMargin=width=>Math.ceil(100*maxScale(width))+6;

  // Measure the muted panel background and light strokes of buttons/text.
  // No assets, OCR, map names or screen coordinates are required.
  function header(image,left,top,width,mode='normal'){
    const fragment=mode==='fragment',recover=mode==='recovery';
    const {data,width:stride}=image;
    const ceiling=Math.min(fragment?width/112:maxScale(width),top/87);
    // A translucent title can be brighter than the normal panel. In the
    // second pass keep the text threshold fixed and require both lines,
    // the thumbnail and a complete frame.
    const backgroundLimit=recover?136:114;
    let best=null;
    function band(x1,y1,x2,y2,step){
      const right=Math.min(stride,Math.ceil(x2)),bottom=Math.ceil(y2);
      let dark=0,ink=0,n=0;
      for(let y=Math.max(0,Math.floor(y1));y<bottom;y+=step){
        for(let x=Math.max(0,Math.floor(x1));x<right;x+=step){
          const k=(y*stride+x)*4,r=data[k],g=data[k+1],b=data[k+2];
          n++;
          if(data[k+3]<168)continue;
          if(Math.max(r,g,b)-Math.min(r,g,b)>66)continue;
          if(g<backgroundLimit)dark++;
          else if(g>=136)ink++;
        }
      }
      return {dark:dark/(n||1),ink:ink/(n||1)};
    }
    for(let s=.40;s<=ceiling;s*=1.05){
      const step=Math.max(1,Math.floor(s));
      const sample=(x,y,w,h)=>band(left+x*s,top+y*s,left+(x+w)*s,top+(y+h)*s,step);
      const length=Math.min(146,width/s-66);
      const gap=sample(57,-35,length,6);
      if(gap.dark<.72||gap.ink>.09)continue;
      const upper=sample(57,-54,length,18),lower=sample(57,-28,length,18);
      const text=b=>b.dark>.45&&b.ink>=.022&&b.ink<.50;
      const lines=Number(text(upper))+Number(text(lower));
      if(!lines||(recover&&lines!==2))continue;

      // The toolbar flanks the header. Test both ends at the same scale.
      const button=x=>{
        const a=sample(x-9,-84,18,16);
        return a.dark>.40&&a.ink>.025&&a.ink<.50;
      };
      if(fragment){
        // Only the left toolbar, thumbnail and two text lines are visible.
        if(lines===2&&button(10)&&sample(1,-12,46,9).ink>.09)return {scale:s};
        continue;
      }
      const right=width/s-11;
      const buttons=Number(button(10))+Number(button(right))+
        Number(button(right-30))+Number(button(right-60));
      if(!recover&&buttons<2)continue;
      const icon=sample(1,-12,46,9);
      const iconEdge=icon.ink>.09;
      if(recover&&!iconEdge)continue;
      // A scrolling notice can obscure the buttons. In that case the
      // player marker must independently confirm the candidate.
      const quality=buttons*.12+lines*.18+(iconEdge ? .12 : 0)+gap.dark*.04;
      if(!best||quality>best.quality)best={quality,scale:s,buttons};
    }
    return best;
  }

  // A player dot has a small, approximately round yellow core and a dark
  // outline. A single warm pixel on a sign or a gold frame is insufficient.
  function playerDot(image,left,top,right,bottom,scale){
    const {data,width}=image;
    const yellow=k=>data[k]>=170&&data[k+1]>=148&&data[k+2]<120&&
      data[k+1]-data[k+2]>82&&Math.abs(data[k]-data[k+1])<50;
    const min=Math.max(2,Math.round(4*scale)),max=Math.ceil(11*scale);
    for(let y=top+2;y<bottom-1;y++){
      for(let x=left+1;x<right;x++){
        if(!yellow((y*width+x)*4))continue;
        const start=x;
        while(x<right&&yellow((y*width+x)*4))x++;
        const w=x-start;
        if(w<min||w>max)continue;
        const cx=start+(w>>1);
        let a=y,b=y;
        while(a>top&&yellow(((a-1)*width+cx)*4))a--;
        while(b<bottom&&yellow(((b+1)*width+cx)*4))b++;
        const h=b-a+1;
        if(h<min||h>max||Math.min(w,h)<Math.max(w,h)*.7)continue;
        const cy=(a+b)>>1;
        if(Math.abs(cy-y)>1)continue;
        let rim=0,corners=0;
        for(const dx of [-1,1])for(const dy of [-1,1]){
          const corner=((dy<0?a:b)*width+(dx<0?start:x-1))*4;
          if(yellow(corner))corners++;
        }
        if(corners>2)continue;
        for(const [dx,dy] of [[1,0],[-1,0],[0,1],[0,-1]]){
          for(let d=Math.floor((dx?w:h)/2);d<=Math.ceil(7*scale);d++){
            const u=cx+dx*d,v=cy+dy*d;
            if(u<left||u>right||v<top||v>bottom)break;
            const k=(v*width+u)*4;
            if(data[k]+data[k+1]+data[k+2]<295){rim++;break;}
          }
        }
        if(rim>=3)return true;
      }
    }
    return false;
  }

  const recoveryShade=330; // Mean RGB below 110 on the translucent map.

  // A covered rail can leave just one L-shaped corner. Use the actual ends
  // of the uprights, never the map width, to locate the bottom edge.
  function partialFrame(image,left,top,right,panel,light,expected=null){
    const {width,height,data}=image,span=right-left+1;
    const known=expected!==null;
    if(!panel||panel.quality<(known ? .60:.72))return null;
    const s=panel.scale,pad=Math.max(3,Math.ceil(6*s));
    const corner=Math.max(8,Math.round(18*s));
    const minH=Math.max(14,Math.round(22*s));
    const maxH=Math.min(750,span*2,height-top-1,known?expected-top+pad:Infinity);
    if(maxH<minH)return null;

    // Require a long vertical stroke at a fixed x. Scattered white pixels
    // at different x positions must not combine into a plausible side.
    function upright(edge){
      let best=null;
      for(let x=Math.max(0,edge-pad);x<=Math.min(width-1,edge+pad);x++){
        let hits=0,end=0;
        for(let d=3;d<=maxH;d++){
          if(light(x,top+d)&&(known||(!light(x-pad,top+d)&&!light(x+pad,top+d)))){hits++;end=d;}
          if(d-end>Math.max(6,pad*2)&&!known)break;
        }
        if(hits&&(!best||hits>best.hits))best={hits,end};
      }
      return best;
    }
    const a=upright(left),b=upright(right);
    if(!a||!b)return null;
    const end=known?expected-top:Math.max(a.end,b.end);
    if(end<minH-pad)return null;
    function hasCorner(edge,dir,y){
      let hits=0;
      for(let i=2;i<=corner;i++)if(light(edge+dir*i,y))hits++;
      return hits>=.78*(corner-1);
    }
    let bottom=0,strongest=0;
    for(let d=Math.max(minH,end-pad);d<=Math.min(maxH,end+pad);d++){
      const y=top+d;
      const l=hasCorner(left,1,y),r=hasCorner(right,-1,y);
      if(!(l&&Math.abs(a.end-d)<=pad||r&&Math.abs(b.end-d)<=pad))continue;
      let hits=0;
      for(let x=left;x<=right;x++)if(light(x,y))hits++;
      if(hits>strongest){strongest=hits;bottom=d;}
    }
    // With a known rectangle, the same title and two almost complete
    // uprights can also bridge a fully covered bottom. Never infer this on first sight.
    if(!bottom&&known&&a.end<end+pad&&b.end<end+pad&&
       Math.abs(a.end-end)<=pad*2&&Math.abs(b.end-end)<=pad*2&&
       Math.min(a.hits,b.hits)>=end*.86)bottom=end;
    if(!bottom)return null;
    const fullBottom=strongest>=span*.8;
    const short=Math.min(a.hits,b.hits),long=Math.max(a.hits,b.hits);
    if(long<(bottom-4)*.83||short<(bottom-4)*(fullBottom ? .35:known ? .55:.68))return null;
    if(!fullBottom&&Math.abs(a.end-b.end)>Math.max(2*pad,bottom*.23))return null;

    let dark=0,total=0;
    for(let y=top+4;y<top+bottom-3;y+=3)for(let x=left+3;x<right-2;x+=3){
      const k=4*(y*width+x);
      total++;
      if(data[k]+data[k+1]+data[k+2]<285)dark++;
    }
    if(!total||dark/total<.36)return null;
    const dot=playerDot(image,left,top,right,top+bottom,s);
    // The yellow dot may disappear when the shared image is downscaled.
    if(!known&&!dot&&(s>=.75||panel.quality<.86))return null;
    const score=panel.quality+dark/total+(dot ? .16:0)+(short+long+strongest)/(bottom*2+span);
    return {x:left,y:top+2,w:span,h:bottom-3,scale:s,score,partial:true};
  }

  // A clipped rectangle is only evidence for a warning. It must never
  // become a detection area, even if the same fragment persists.
  function clippedMap(image,rows,light){
    const {width}=image;
    for(let i=0;i<rows.length;i++){
      const a=rows[i];
      if(a.y<35)continue;
      for(let j=i+1;j<rows.length;j++){
        const b=rows[j],h=b.y-a.y;
        if(h<14)continue;
        if(h>Math.min(750,a.span*3))break;
        if(Math.abs(a.start-b.start)>5||Math.abs(a.last-b.last)>5)continue;
        function vertical(edge){
          for(let x=Math.max(0,edge-6);x<=Math.min(width-1,edge+6);x++){
            let count=0;
            for(let y=a.y+3;y<b.y-2;y++)count+=light[y*width+x];
            if(count>=(h-5)*.78)return true;
          }
          return false;
        }
        if(!vertical(a.start)||vertical(a.last))continue;
        const panel=header(image,a.start,a.y,a.span,'fragment');
        if(!panel)continue;
        if(playerDot(image,a.start,a.y,a.last,b.y,panel.scale))return true;
        // The player may also be behind the window. Require a straight
        // cutoff and a dark map interior before showing a warning alone.
        if(Math.abs(a.last-b.last)>2)continue;
        let dark=0,n=0;
        for(let y=a.y+4;y<b.y-3;y+=4)for(let x=a.start+4;x<a.last-2;x+=4){
          const i=(y*width+x)*4;
          if(image.data[i]+image.data[i+1]+image.data[i+2]<285)dark++;
          n++;
        }
        if(n&&dark>=n*.5)return true;
      }
    }
    return false;
  }

  // Build one pixel mask per search and reuse it for each detection pass.
  function collectRails(image,local,includeFragments){
    const {data,width:w,height:h}=image;
    const light=new Uint8Array(w*h), runs=[],rows=[],bottoms=[],fragments=[];
    const maxW=Math.min(1250,Math.round(w*(local||w<760 ? .99 : .64)));
    for(let y=0;y<h;y++){
      let start=-1,last=-1,hits=0;
      for(let x=0;x<=w;x++){
        if(x<w){
          const p=y*w+x,i=p*4,r=data[i],g=data[i+1],b=data[i+2];
          if(g>=146 && Math.abs(g-r)<=37 && Math.abs(b-g)<=37 && data[i+3]>168){
            light[p]=1;
            if(start<0)start=x;
            last=x;hits++;continue;
          }
        }
        if(start<0 || (x<w && x-last<=3))continue;
        const span=last-start+1;
        if(span>=48 && span<=maxW && hits>span*.84){
          runs.push({start,last,y,span});
        }
        start=-1;hits=0;
      }
    }
    // Menu panels can produce thousands of long runs. A rail is thin,
    // with a darker neighbourhood on BOTH sides. Filter the runs before
    // pairing them or examining any rectangle interiors.
    for(const row of runs){
      const {y,start,span}=row;
      const d=Math.min(10,Math.max(4,Math.ceil(span/52)));
      let thin=0,below=0;
      for(let j=0;j<16;j++){
        const x=start+Math.floor((j+.5)*span/16);
        if(!light[(y+d)*w+x]){
          if(!light[(y+1)*w+x])below++;
          if(!light[(y-d)*w+x])thin++;
        }
      }
      if(thin<6){
        // Snow or a bright platform can merge with the bottom rail. Only
        // keep the outer edge, never use it as a title or a clipped panel.
        if(y+d<h&&span>=82&&below>=14&&bottoms.length<300)bottoms.push({...row,bottomOnly:true});
        continue;
      }
      if(includeFragments&&fragments.length<600)fragments.push(row);
      if(span>=82)rows.push(row);
      if(rows.length>3000)return null;
    }
    return {rows,light,fragments,bottoms};
  }

  function bestFramedMap(image,rows,light,headers,recover=false){
    const {data,width:w,height:h}=image;
    let best=null;
    let coveredSide=null;
    function side(x,top,bottom,pad){
      let hits=0,total=0;
      for(let y=top+5;y<=bottom-5;y+=2){
        total++;
        for(let j=Math.max(0,x-11);j<=Math.min(w-1,x+11);j++){
          if(light[y*w+j]&&(j<pad||!light[y*w+j-pad])&&
             (j+pad>=w||!light[y*w+j+pad])){hits++;break;}
        }
      }
      return hits/total;
    }
    for(let i=0;i<rows.length;i++)for(let j=i+1;j<rows.length;j++){
      const a=rows[i],b=rows[j],dh=b.y-a.y;
      if(a.bottomOnly)break;
      if(dh<12)continue;
      if(dh>Math.min(750,h*.94))break;
      if(Math.abs(a.start-b.start)>12 || Math.abs(a.last-b.last)>12 || dh>a.span*2)continue;
      // Check each possible title once, before scanning large areas.
      if(!headers.has(i))headers.set(i,header(image,a.start,a.y,a.span,recover?'recovery':'normal'));
      const panel=headers.get(i);
      if(!panel||dh<22*panel.scale)continue;
      const left=Math.min(a.start,b.start),right=Math.max(a.last,b.last);
      const pad=Math.max(4,Math.ceil(6*panel.scale));
      const s1=side(left,a.y,b.y,pad),s2=side(right,a.y,b.y,pad);
      // Require the same corners on both rails. An overlapping menu can
      // otherwise supply a convincing but unrelated side or bottom edge.
      if(recover){
        const tolerance=Math.ceil(4*panel.scale);
        if(Math.abs(a.start-b.start)>tolerance||Math.abs(a.last-b.last)>tolerance||
           Math.min(s1,s2)<.86)continue;
      }
      const interrupted=s1<.57||s2<.57;
      if(interrupted&&(best||Math.min(s1,s2)<.35||Math.max(s1,s2)<.86))continue;
      const shade=recover?recoveryShade:285;
      let total=0,dark=0,other=0;
      for(let y=a.y+4;y<b.y-3;y+=3)for(let x=left+3;x<right-2;x+=3){
        const k=(y*w+x)*4;
        total++;
        if(data[k]+data[k+1]+data[k+2]<shade)dark++;
        else if(Math.max(data[k],data[k+1],data[k+2])-Math.min(data[k],data[k+1],data[k+2])>58)other++;
      }
      if(dark<total*.36)continue;
      const dot=playerDot(image,left,a.y,right,b.y,panel.scale);
      const confidence=panel.quality+(dot ? .16 : 0);
      if(recover ? panel.buttons<2&&!dot : confidence<.68)continue;
      const score=s1+s2+dark/total+confidence+Math.min(.24,other/total);
      const box={x:left,y:a.y+2,w:right-left+1,h:dh-3,scale:panel.scale,score};
      if(interrupted){
        // Both horizontal rails are complete. Only one side may have a gap.
        if(panel.quality>=.72&&(dot||(panel.scale<.75&&panel.quality>=.86))&&
           (!coveredSide||score>coveredSide.score))coveredSide={...box,partial:true};
      }else if(!best||score>best.score)best=box;
    }
    return best||coveredSide;
  }

  function bestPartialMap(image,rows,light,headers){
    const {width:w,height:h}=image;
    let best=null;
    const lit=(x,y)=>x>=0&&x<w&&light[y*w+x];
    for(let i=0;i<rows.length;i++){
      const a=rows[i];
      if(a.y<35||a.y+14>=h)continue;
      const panel=headers.has(i)?headers.get(i):header(image,a.start,a.y,a.span);
      const candidate=partialFrame(image,a.start,a.y,a.last,panel,lit);
      if(candidate&&(!best||candidate.score>best.score))best=candidate;
    }
    return best;
  }

  // Keep priority stable: a complete frame wins over a broken side, then
  // try a single surviving bottom corner. A clipped panel is only a hint.
  function find(image,hint,local=false){
    if(hint)hint.covered=false;
    const rails=collectRails(image,local,!!hint);
    if(!rails)return null;
    const {rows,light,fragments,bottoms}=rails;
    const headers=new Map();
    let best=bestFramedMap(image,rows,light,headers)||
      bestPartialMap(image,rows,light,headers);
    if(!best&&rows.length){
      const candidates=bottoms.length?rows.concat(bottoms).sort((a,b)=>a.y-b.y):rows;
      best=bestFramedMap(image,candidates,light,new Map(),true);
    }
    if(!best&&hint)hint.covered=clippedMap(image,fragments,light);
    return best;
  }

  // Check the four rails around an already located map. A pointer can hide
  // a short part of a rail without splitting it into two separate candidates.
  function matches(image,{x,y,w,h},pad,hint){
    if(hint)hint.covered=false;
    const {data,width,height}=image;
    const light=(u,v)=>{
      if(u<0||v<0||u>=width||v>=height)return false;
      const k=4*(v*width+u),g=data[k+1];
      return g>=136&&Math.abs(g-data[k])<=40&&Math.abs(g-data[k+2])<=40&&data[k+3]>168;
    };
    function rail(horizontal,start,at,length,ratio=horizontal ? .70 : .57){
      for(let d=-pad;d<=pad;d++){
        let hits=0,total=0;
        for(let i=start+3;i<start+length-3;i+=2){
          total++;
          if(horizontal?light(i,at+d):light(at+d,i))hits++;
        }
        if(total>0&&hits>=total*ratio)return true;
      }
      return false;
    }
    const top=rail(true,x,y-2,w),bottom=rail(true,x,y+h+1,w);
    const left=rail(false,y,x,h),right=rail(false,y,x+w-1,h);
    if(!top||!bottom||!left||!right){
      if(!top&&!hint)return false;
      const panel=header(image,x,y-2,w);
      if(!panel)return false;
      if(top&&partialFrame(image,x,y-2,x+w-1,panel,light,y+h+1))return true;
      if(hint&&panel.quality>=.60){
        const sides=Number(left)+Number(right);
        hint.covered=(sides>=1&&rail(true,x,y-2,w,.32)&&rail(true,x,y+h+1,w,.32))||
          (top&&(sides>0||rail(false,y,x,h,.25)&&rail(false,y,x+w-1,h,.25)));
      }
      return false;
    }
    let dark=0,shaded=0,total=0;
    for(let v=y+3;v<y+h-3;v+=4)for(let u=x+3;u<x+w-3;u+=4){
      const k=4*(v*width+u);
      const sum=data[k]+data[k+1]+data[k+2];
      if(sum<285)dark++;
      if(sum<recoveryShade)shaded++;
      total++;
    }
    if(!total||shaded<total*.30)return false;
    if(dark>=total*.30&&header(image,x,y-2,w)?.quality>=.49)return true;
    const recovered=header(image,x,y-2,w,'recovery');
    return !!recovered&&(recovered.buttons>=2||playerDot(image,x,y-2,x+w-1,y+h+1,recovered.scale));
  }

  return {find,matches,headerMargin};
}
const MinimapSearch=createMinimapSearch();
if(typeof module!=='undefined')module.exports=MinimapSearch;
