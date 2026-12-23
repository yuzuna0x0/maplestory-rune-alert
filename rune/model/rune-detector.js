// Local image classifier. Input is a cropped minimap in RGBA order.
const RuneNet = (()=>{
  'use strict';
  const filters = 6, bias = filters * 18, dense = bias + filters;
  const count = dense + filters * 49 + 1;
  const clamp = n => Math.max(0, Math.min(1, n));

  // Candidate centers come from connected purple regions, independent of map coordinates.
  function candidates({width:w, height:h, data}) {
    const mask = new Uint8Array(w*h), stack = [], result = [];
    for(let p=0; p<mask.length; p++){
      const i=p*4, r=data[i], g=data[i+1], b=data[i+2];
      if(data[i+3]>120 && b>104 && b-g>44 && r-g>27 && b>=r-12) mask[p]=1;
    }
    function visit(p) { if(mask[p]) { mask[p]=0; stack.push(p); } }
    for(let p=0; p<mask.length; p++){
      if(!mask[p]) continue;
      visit(p);
      let left=w, top=h, right=0, bottom=0, n=0;
      while(stack.length) {
        const k=stack.pop(), x=k%w, y=(k/w)|0;
        left=Math.min(left,x); right=Math.max(right,x);
        top=Math.min(top,y); bottom=Math.max(bottom,y); n++;
        if(x) visit(k-1);
        if(x<w-1) visit(k+1);
        if(y) visit(k-w);
        if(y<h-1) visit(k+w);
      }
      const a=right-left+1, b=bottom-top+1, size=Math.max(a,b);
      if(n>=7 && size>=4 && size<=36 && Math.min(a,b)>=size*0.48)
        result.push({x:(left+right)/2,y:(top+bottom)/2,size,n});
    }
    return result;
  }

  // Resample a 16 x 16 patch with two channels, purple strength and brightness.
  function patch({width:w,height:h,data},cx,cy,scale=1) {
    const z=new Float32Array(512);
    for(let y=0;y<16;y++) for(let x=0;x<16;x++){
      const u=Math.max(0,Math.min(w-1,cx+(x-7.5)*scale));
      const v=Math.max(0,Math.min(h-1,cy+(y-7.5)*scale));
      const a=u|0,b=v|0,dx=u-a,dy=v-b,i=2*(y*16+x);
      for(let k=0;k<4;k++){
        const X=k&1,Y=k>>1;
        const weight=(X?dx:1-dx)*(Y?dy:1-dy);
        if(!weight)continue;
        const j=4*((b+Y)*w+a+X),r=data[j],g=data[j+1],blue=data[j+2];
        z[i]+=weight*clamp(Math.min((blue-g)/145,(r-g)/112,(blue-r+30)/58));
        z[i+1]+=weight*(r+2*g+blue)/1020;
      }
    }
    return z;
  }

  // 3x3 convolution -> ReLU -> 2x2 average pooling -> sigmoid.
  function forward(z,weights){
    const pooled=new Float32Array(filters*49);
    let logit=weights[count-1];
    for(let f=0;f<filters;f++){
      for(let y=0;y<14;y++)for(let x=0;x<14;x++){
        let t=weights[bias+f],k=f*18;
        for(let r=0;r<3;r++){
          let j=(y+r)*32+2*x;
          for(let i=0;i<6;i++)t+=weights[k++]*z[j++];
        }
        if(t<=0)continue;
        pooled[f*49+(y>>1)*7+(x>>1)]+=t*0.25;
      }
    }
    for(let i=0;i<pooled.length;i++)logit+=weights[dense+i]*pooled[i];
    return 1/(1+Math.exp(-logit));
  }

  function scan(im,model){
    const boxes=candidates(im);
    // A missed rune can have a different purple hue. Only use verified centers as seeds.
    if(model.seeds.length){
      const data=new Uint8ClampedArray(im.data.length),src=im.data;
      for(let i=0;i<src.length;i+=4){
        if(src[i+2]-src[i+1]<14||src[i]<src[i+1]||src[i+3]<125)continue;
        for(const [r,g,b] of model.seeds){
          if(Math.abs(src[i]-r)<28&&Math.abs(src[i+1]-g)<28&&Math.abs(src[i+2]-b)<28){
            data[i]=215;data[i+2]=255;data[i+3]=255;break;
          }
        }
      }
      for(const box of candidates({data,width:im.width,height:im.height})){
        if(!boxes.some(b=>Math.hypot(b.x-box.x,b.y-box.y)<3))boxes.push(box);
        if(boxes.length>160)break;
      }
    }
    return boxes.slice(0,160).map(b=>({...b,score:forward(
      patch(im,b.x,b.y,b.size/9),model.weights)})).sort((a,b)=>b.score-a.score);
  }

  async function prepare() {
    if (RuneModel.weights.length !== count || !RuneModel.weights.every(Number.isFinite) ||
        !Array.isArray(RuneModel.seeds)) throw Error("모델 형식 오류");
    const image = new Image();
    image.src = RuneSymbols;
    await image.decode();
    const canvas = document.createElement("canvas");
    canvas.width = image.width;
    canvas.height = image.height;
    const ctx = canvas.getContext("2d");
    ctx.drawImage(image, 0, 0);
    RuneShape.load(ctx.getImageData(0, 0, image.width, image.height));
  }

  // A rejected icon does not rule out a real rune elsewhere on the same map.
  function inspect(frame, threshold = 0.80) {
    const boxes = scan(frame, RuneModel);
    for (const box of boxes) {
      if (box.score < threshold) break;
      if (!RuneShape.compare(frame, box).reject) return { box, accepted: true };
    }
    return { box: boxes[0] || null, accepted: false };
  }
  return { candidates, prepare, inspect };
})();
