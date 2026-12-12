import type {SourceBox as Box,SourceToken} from './source-localization.ts';

type Pixels=Pick<ImageData,'data'|'width'|'height'>;
type Anchor={category:string;boxes:Box[]};
const inside=(b:Box,r:Box)=>b.x+b.width/2>=r.x&&b.x+b.width/2<r.x+r.width&&
 b.y+b.height/2>=r.y&&b.y+b.height/2<r.y+r.height;
const at=(p:Pixels,x:number,y:number)=>{
 const i=(y*p.width+x)*4;
 return p.data[i+3]<128?255:(p.data[i]+2*p.data[i+1]+p.data[i+2])/4;
};

// Damaged codes may no longer decode. Look for a compact, near-square island
// of strong texture in BOTH directions, not a dark square or lines of type.
export function denseSquares(p:Pixels):Box[]{
 const cell=10,cols=Math.floor(p.width/cell),rows=Math.floor(p.height/cell);
 const cells=new Uint8Array(cols*rows);
 for(let y=0;y<rows;y++)for(let x=0;x<cols;x++){
  let dx=0,dy=0;
  for(let j=y*cell+1;j<(y+1)*cell;j++)for(let i=x*cell+1;i<(x+1)*cell;i++){
   const l=at(p,i,j);
   if(Math.abs(l-at(p,i-1,j))>12)dx++;
   if(Math.abs(l-at(p,i,j-1))>12)dy++;
  }
  if(Math.min(dx,dy)>=27)cells[y*cols+x]=1;
 }
 const result:Box[]=[];
 for(let k=0;k<cells.length;k++){
  if(!cells[k])continue;
  const queue=[k];cells[k]=0;
  let left=cols,right=0,top=rows,bottom=0;
  for(let n=0;n<queue.length;n++){
   const id=queue[n],x=id%cols,y=Math.floor(id/cols);
   left=Math.min(left,x);right=Math.max(right,x);top=Math.min(top,y);bottom=Math.max(bottom,y);
   for(const next of [id-cols,id+cols,x>0?id-1:-1,x+1<cols?id+1:-1]){
    if(cells[next]){cells[next]=0;queue.push(next);}
   }
  }
  const w=right-left+1,h=bottom-top+1;
  if(Math.min(w,h)<5||Math.max(w,h)>1.24*Math.min(w,h)||queue.length<w*h*.73)continue;
  const x=Math.max(0,(left-1)*cell),y=Math.max(0,(top-1)*cell);
  result.push({x,y,width:Math.min(p.width,(right+2)*cell)-x,height:Math.min(p.height,(bottom+2)*cell)-y});
 }
 return result;
}

// A signature label alone is not ink evidence. Require a wide run of strokes
// immediately above the label, separated from any neighbouring text by gaps.
function inkAbove(p:Pixels,b:Box):Box|null{
 const h=b.height;
 if(h<5||h>p.height*.06||b.width<h*2)return null;
 const start=Math.max(0,Math.floor(b.x-8*h)),stop=Math.min(p.width,Math.ceil(b.x+b.width+5*h));
 const row=Math.max(0,Math.floor(b.y-3.6*h));
 let x0=-1,x1=0,y0=p.height,y1=0;
 for(let x=start;x<stop;x++){
  let count=0,first=p.height,last=0;
  for(let y=row;y<Math.floor(b.y);y++)if(at(p,x,y)<112){
   first=Math.min(y,first);last=y;count++;
  }
  if(count<2)continue;
  if(x-x1>h&&x0!==-1){
   if(x1>=b.x+b.width*.5)break;
   x0=-1;y0=p.height;y1=0;
  }
  if(x0<0)x0=x;
  x1=x;y0=Math.min(first,y0);y1=Math.max(last,y1);
 }
 if(x0<0||x0>b.x||x1<b.x+b.width*.5||x1-x0<4*h||y1-y0<h||b.y-y1>h)return null;
 const pad=Math.ceil(h*.75),x=Math.max(0,x0-pad),y=Math.max(0,y0-pad);
 return {x,y,width:Math.min(p.width,x1+pad+Math.ceil(h*.7)+1)-x,height:Math.min(p.height,y1+pad+1)-y};
}

export function cardVisuals(p:Pixels,tokens:SourceToken[],anchors:Anchor[],codes:Box[]){
 const regions:{category:'CARD_CODE_REVIEW'|'SIGNATURE_REVIEW';box:Box}[]=[];
 const ids=anchors.filter(f=>['PAN_CANDIDATE','AADHAAR_CANDIDATE','ENROLMENT_NUMBER','VOTER_ID','DRIVING_LICENCE_NUMBER'].includes(f.category)&&f.boxes.length);
 if(!ids.length)return regions;
 const near=(b:Box,a:Box)=>Math.abs(a.x-b.x)<3*b.width&&Math.abs(a.y-b.y)<3*b.height;
 for(const box of denseSquares(p)){
  if(codes.some(c=>inside(box,c)||inside(c,box)))continue;
  if(ids.some(f=>near(box,f.boxes[0])))regions.push({category:'CARD_CODE_REVIEW',box});
 }
 for(const [i,t] of tokens.entries()){
  let b=t.box;
  const licence=/^sign$/i.test(t.text)&&/^licen[cs]ing$/i.test(tokens[i+1]?.text??'');
  if(licence){
   const next=tokens[i+1].box;
   if(Math.abs(next.y-b.y)>b.height*.4||next.x<b.x||next.x>b.x+b.width+b.height)continue;
   b={...b,width:next.x+next.width-b.x};
  }else if(!/^signature[:.]?$/i.test(t.text)||(t.confidence??0)<.8)continue;
  if(!ids.some(f=>f.category===(licence?'DRIVING_LICENCE_NUMBER':'PAN_CANDIDATE')&&
   Math.abs(f.boxes[0].x-b.x)<b.height*24&&b.y>f.boxes[0].y&&b.y-f.boxes[0].y<b.height*25))continue;
  if(licence)b={...b,x:b.x+b.width*.5};
  const box=inkAbove(p,b);
  if(box&&!regions.some(r=>inside(box,r.box)))regions.push({category:'SIGNATURE_REVIEW',box});
 }
 return regions;
}
