// Independent icon-shape check. No model updates or storage writes in this module.
const RuneShape=(()=>{
  'use strict';
  const cell=24,side=17,len=side*side;
  // Neighbouring markers and platform edges often enter small live crops.
  // Weight the centre in both the saved references and incoming frames.
  const spatial=Float32Array.from({length:len},(_,i)=>{
    const dx=i%side-8,dy=Math.floor(i/side)-8;
    return Math.exp(-(dx*dx+dy*dy)/48);
  });
  let refs=[];
  function tile(sheet,id){
    const data=new Uint8ClampedArray(cell*cell*4);
    for(let y=0;y<cell;y++){
      const start=(sheet.width*y+id*cell)*4;
      data.set(sheet.data.subarray(start,start+cell*4),y*cell*4);
    }
    return {width:cell,height:cell,data};
  }
  // Each glyph has its own anchor inside the cell. Use the colored core where possible.
  function anchor(im){
    const purple=RuneNet.candidates(im).sort((a,b)=>b.n-a.n)[0];
    if(purple)return purple;
    for(const color of [true,false]){
      let l=cell,t=cell,r=-1,b=-1,n=0;
      for(let i=0;i<cell*cell;i++){
        const [R,G,B,A]=im.data.subarray(4*i,4*i+4);
        if(A<115||color&&Math.max(R,G,B)-Math.min(R,G,B)<54)continue;
        const x=i%cell,y=Math.floor(i/cell);
        l=Math.min(l,x);t=Math.min(t,y);r=Math.max(r,x);b=Math.max(b,y);n++;
      }
      if(n>=3||(!color&&n))return {x:(l+r)/2,y:(t+b)/2,size:Math.max(3,r-l+1,b-t+1)};
    }
    throw Error('빈 아이콘');
  }
  // Sample color intensity and the pale outline separately from the icon hue.
  // Bilinear resampling keeps fractional centers aligned across display scales.
  function features(im,cx,cy,size){
    const {data,width:w,height:h}=im,z=new Float32Array(2*len);
    let a=0,b=0,uSum=0,vSum=0;
    for(let y=0,p=0;y<side;y++)for(let x=0;x<side;x++,p++){
      const u=cx+(x-8)*size/8,v=cy+(y-8)*size/8;
      const ix=Math.floor(u),iy=Math.floor(v),dx=u-ix,dy=v-iy;
      let core=0,rim=0;
      for(let j=0;j<4;j++){
        const ox=j&1,oy=j>>1,xx=ix+ox,yy=iy+oy;
        if(xx<0||yy<0||xx>=w||yy>=h)continue;
        const k=(yy*w+xx)*4;
        const weight=(ox?dx:1-dx)*(oy?dy:1-dy)*data[k+3]/255;
        const lo=Math.min(data[k],data[k+1],data[k+2]),hi=Math.max(data[k],data[k+1],data[k+2]);
        const chroma=Math.max(0,Math.min(1,(hi-lo-28)/80));
        if(x>=5&&x<=11&&y>=5&&y<=11){
          uSum+=weight*chroma*(data[k]-data[k+1]);
          vSum+=weight*chroma*(data[k+2]-data[k+1]);
        }
        core+=weight*chroma*Math.min(1,hi/180);
        rim+=weight*(1-chroma)*Math.max(0,(lo-60)/195);
      }
      core*=spatial[p];rim*=spatial[p];
      z[p]=core;z[p+len]=rim;
      a+=core*core;b+=rim*rim;
    }
    const ca=Math.sqrt(.64/Math.max(a,1)),cb=Math.sqrt(.36/Math.max(b,1));
    for(let i=0;i<len;i++){z[i]*=ca;z[i+len]*=cb;}
    const mag=Math.hypot(uSum,vSum)||1;
    return {z,u:uSum/mag,v:vSum/mag};
  }
  function load(im){
    const count=im.width/cell;
    if(im.height!==cell||!Number.isInteger(count)||count<2||count!==RuneSymbolNames.length)throw Error('아이콘 크기 오류');
    const list=[];
    for(let id=0;id<count;id++){
      const img=tile(im,id),{x,y,size}=anchor(img);
      list.push({id,x,y,size,features:features(img,x,y,size)});
    }
    refs=list;
  }
  function compare(im,box){
    if(!refs.length)return null;
    let rune=0,other=-1,id=1;
    const factors=[1,.86,1.16,1.3];
    for(const scale of factors){
      const {z,u,v}=features(im,box.x,box.y,box.size*scale);
      for(const ref of refs){
        let sim=0;
        for(let k=0;k<z.length;k++)sim+=z[k]*ref.features.z[k];
        // Similar outlines occur in different colors. Discount incompatible hues.
        const cosine=u*ref.features.u+v*ref.features.v;
        sim=Math.min(1,sim)*(.67+.33*Math.pow(Math.max(0,cosine),3));
        if(ref.id===0)rune=Math.max(rune,sim);
        else if(sim>other){other=sim;id=ref.id;}
      }
    }
    // Use only a strong competing match as a veto. Ambiguous matches stay with the CNN.
    const reject=other>=.875 && other-rune>=.075;
    return {rune,other,id,reject};
  }
  return {load,compare};
})();
