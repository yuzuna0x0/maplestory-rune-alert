// Independent frame finder. Match long neutral rails enclosing darker map pixels.
// Coordinates are always relative to the supplied image (not CSS pixels).
const MapFinder=(()=>{
  'use strict';
  function find({data,width:w,height:h}){
    const light=new Uint8Array(w*h), rows=[];
    const maxW=Math.min(1250,Math.round(w*(w<760?.99:.64)));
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
        if(span>=66 && span<=maxW && hits>span*.84){
          rows.push({start,last,y,span});
          if(rows.length>3000)return null;
        }
        start=-1;hits=0;
      }
    }
    let best=null;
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
      if(dh<30)continue;
      if(dh>Math.min(750,h*.94))break;
      if(Math.abs(a.start-b.start)>12 || Math.abs(a.last-b.last)>12 || dh>a.span*2)continue;
      const left=Math.min(a.start,b.start),right=Math.max(a.last,b.last);
      const s1=side(left,a.y,b.y),s2=side(right,a.y,b.y);
      if(s1<.57||s2<.57)continue;
      let total=0,dark=0,other=0;
      for(let y=a.y+4;y<b.y-3;y+=3)for(let x=left+3;x<right-2;x+=3){
        const k=(y*w+x)*4;
        total++;
        if(data[k]+data[k+1]+data[k+2]<285)dark++;
        else if(Math.max(data[k],data[k+1],data[k+2])-Math.min(data[k],data[k+1],data[k+2])>58)other++;
      }
      if(dark<total*.36)continue;
      // Search for one small warm player marker. Its absence is allowed near the top left.
      let dot=false;
      for(let y=a.y+3;y<b.y-2&&!dot;y++)for(let x=left+3;x<right-2;x++){
        const k=(y*w+x)*4;
        if(data[k]>180 && data[k+1]>143 && data[k+2]<125 && data[k+4]>163 && data[k+w*4+1]>124){dot=true;break;}
      }
      const near=left<w*.26 && a.y<h*.45;
      if(!dot&&!near)continue;
      const score=s1+s2+dark/total+(near?.55:0)+(dot?1.4:0)+Math.min(.24,other/total);
      if(!best||score>best.score)best={x:left,y:a.y+2,w:right-left+1,h:dh-3,score};
    }
    return best;
  }
  // Check the four rails around an already located map. A pointer can hide
  // a short part of a rail without splitting it into two separate candidates.
  function matches({data,width,height},{x,y,w,h},pad){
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
        if(total>0&&hits>=total*(horizontal?.70:.57))return true;
      }
      return false;
    }
    if(!rail(true,x,y-2,w)||!rail(true,x,y+h+1,w)||
       !rail(false,y,x,h)||!rail(false,y,x+w-1,h))return false;
    let dark=0,total=0;
    for(let v=y+3;v<y+h-3;v+=4)for(let u=x+3;u<x+w-3;u+=4){
      const k=4*(v*width+u);
      if(data[k]+data[k+1]+data[k+2]<285)dark++;
      total++;
    }
    return total>0&&dark>=total*.30;
  }
  return {find,matches};
})();
if(typeof module!=='undefined')module.exports=MapFinder;
