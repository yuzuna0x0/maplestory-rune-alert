// Minimap frame and header detector. Coordinates are in the supplied image.
const MapFinder=(()=>{
  'use strict';

  // A standard header is ~96 px tall at 1x. Use the map width only as an
  // upper bound: wide maps and moved windows need not be at the screen edge.
  const maxScale=width=>Math.min(4,(width+12)/205);
  const headerMargin=width=>Math.ceil(100*maxScale(width))+6;

  // Measure the muted panel background and light strokes of buttons/text.
  // No assets, OCR, map names or screen coordinates are required.
  function header(image,left,top,width){
    const {data,width:stride}=image;
    const ceiling=Math.min(maxScale(width),top/87);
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
          if(g<114)dark++;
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
      if(!lines)continue;

      // The toolbar flanks the header. Test both ends at the same scale.
      const button=x=>{
        const a=sample(x-9,-84,18,16);
        return a.dark>.40&&a.ink>.025&&a.ink<.50;
      };
      const right=width/s-11;
      const buttons=Number(button(10))+Number(button(right))+
        Number(button(right-30))+Number(button(right-60));
      if(buttons<2)continue;
      const icon=sample(1,-12,46,9);
      const iconEdge=icon.ink>.09;
      const quality=buttons*.12+lines*.18+(iconEdge ? .12 : 0)+gap.dark*.04;
      if(!best||quality>best.quality)best={quality,scale:s};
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
          if(light(x,top+d)){hits++;end=d;}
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

  function find(image){
    const {data,width:w,height:h}=image;
    const light=new Uint8Array(w*h), rows=[];
    const maxW=Math.min(1250,Math.round(w*(w<760 ? .99 : .64)));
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
        if(span>=82 && span<=maxW && hits>span*.84){
          rows.push({start,last,y,span});
          if(rows.length>3000)return null;
        }
        start=-1;hits=0;
      }
    }
    let best=null;
    const headers=new Map();
    let coveredSide=null;
    function side(x,top,bottom){
      let hits=0,total=0;
      for(let y=top+5;y<=bottom-5;y+=2){
        total++;
        for(let j=Math.max(0,x-11);j<=Math.min(w-1,x+11);j++){
          if(light[y*w+j]){hits++;break;}
        }
      }
      return hits/total;
    }
    for(let i=0;i<rows.length;i++)for(let j=i+1;j<rows.length;j++){
      const a=rows[i],b=rows[j],dh=b.y-a.y;
      if(dh<12)continue;
      if(dh>Math.min(750,h*.94))break;
      if(Math.abs(a.start-b.start)>12 || Math.abs(a.last-b.last)>12 || dh>a.span*2)continue;
      const left=Math.min(a.start,b.start),right=Math.max(a.last,b.last);
      const s1=side(left,a.y,b.y),s2=side(right,a.y,b.y);
      const interrupted=s1<.57||s2<.57;
      if(interrupted&&(best||Math.min(s1,s2)<.35||Math.max(s1,s2)<.86))continue;
      let total=0,dark=0,other=0;
      for(let y=a.y+4;y<b.y-3;y+=3)for(let x=left+3;x<right-2;x+=3){
        const k=(y*w+x)*4;
        total++;
        if(data[k]+data[k+1]+data[k+2]<285)dark++;
        else if(Math.max(data[k],data[k+1],data[k+2])-Math.min(data[k],data[k+1],data[k+2])>58)other++;
      }
      if(dark<total*.36)continue;
      // Reuse the header test for the adjacent rows of a thick lower rail.
      if(!headers.has(i))headers.set(i,header(image,a.start,a.y,a.span));
      const panel=headers.get(i);
      if(!panel||dh<22*panel.scale)continue;
      const dot=playerDot(image,left,a.y,right,b.y,panel.scale);
      const confidence=panel.quality+(dot ? .16 : 0);
      if(confidence<.68)continue;
      const score=s1+s2+dark/total+confidence+Math.min(.24,other/total);
      const box={x:left,y:a.y+2,w:right-left+1,h:dh-3,scale:panel.scale,score};
      if(interrupted){
        // Both horizontal rails are complete. Only one side may have a gap.
        if(panel.quality>=.72&&(dot||(panel.scale<.75&&panel.quality>=.86))&&
           (!coveredSide||score>coveredSide.score))coveredSide={...box,partial:true};
      }else if(!best||score>best.score)best=box;
    }
    if(best||coveredSide)return best||coveredSide;
    // Keep the ordinary path unchanged and reuse its row mask.
    const lit=(x,y)=>light[y*w+x];
    for(let i=0;i<rows.length;i++){
      const a=rows[i];
      if(a.y<35||a.y+14>=h)continue;
      const panel=headers.has(i)?headers.get(i):header(image,a.start,a.y,a.span);
      const candidate=partialFrame(image,a.start,a.y,a.last,panel,lit);
      if(candidate&&(!best||candidate.score>best.score))best=candidate;
    }
    return best;
  }
  // Check the four rails around an already located map. A pointer can hide
  // a short part of a rail without splitting it into two separate candidates.
  function matches(image,{x,y,w,h},pad){
    const {data,width,height}=image;
    const light=(u,v)=>{
      if(u<0||v<0||u>=width||v>=height)return false;
      const k=4*(v*width+u),g=data[k+1];
      return g>=136&&Math.abs(g-data[k])<=40&&Math.abs(g-data[k+2])<=40&&data[k+3]>168;
    };
    function rail(horizontal,start,at,length){
      for(let d=-pad;d<=pad;d++){
        let hits=0,total=0;
        for(let i=start+3;i<start+length-3;i+=2){
          total++;
          if(horizontal?light(i,at+d):light(at+d,i))hits++;
        }
        if(total>0&&hits>=total*(horizontal ? .70 : .57))return true;
      }
      return false;
    }
    if(!rail(true,x,y-2,w))return false;
    if(!rail(true,x,y+h+1,w)||!rail(false,y,x,h)||!rail(false,y,x+w-1,h)){
      const panel=header(image,x,y-2,w);
      return !!partialFrame(image,x,y-2,x+w-1,panel,light,y+h+1);
    }
    let dark=0,total=0;
    for(let v=y+3;v<y+h-3;v+=4)for(let u=x+3;u<x+w-3;u+=4){
      const k=4*(v*width+u);
      if(data[k]+data[k+1]+data[k+2]<285)dark++;
      total++;
    }
    if(!total||dark<total*.30)return false;
    const panel=header(image,x,y-2,w);
    return !!panel&&panel.quality>=.49;
  }
  // This canvas is separate from the preview and never sent to the archive.
  // Sample only the two title lines, independently of the rune scan rate.
  function createTitleWatch(){
    const interval=2500,cols=112,rows=36;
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
    function changed(src,box,now){
      // A 250 ms video tick can arrive a few ms early. Keep the 2.5 s cadence.
      if(!box||!anchor||now+12<nextAt)return false;
      nextAt=(now-nextAt<50?nextAt:now)+interval;
      const current=title(src,box);
      if(!current||!different(anchor,current))return false;
      reset();
      return true;
    }
    return {reset,bind,changed,confirm,get confirming(){return !!pending;},get nextAt(){return nextAt;}};
  }

  return {find,matches,headerMargin,createTitleWatch};
})();
if(typeof module!=='undefined')module.exports=MapFinder;
