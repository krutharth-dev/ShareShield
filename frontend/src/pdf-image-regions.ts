import type {OcrTile} from './ocr-rescue.ts';
type Matrix=[number,number,number,number,number,number];
const multiply=(a:Matrix,b:Matrix):Matrix=>[a[0]*b[0]+a[2]*b[1],a[1]*b[0]+a[3]*b[1],a[0]*b[2]+a[2]*b[3],a[1]*b[2]+a[3]*b[3],a[0]*b[4]+a[2]*b[5]+a[4],a[1]*b[4]+a[3]*b[5]+a[5]];
/** Locate individual embedded images in rendered pixels; never guess a card from its text. */
export function embeddedOcrRegions(operations:{fnArray:number[];argsArray:unknown[][]},ops:{save:number;restore:number;transform:number;paintImageXObject:number;paintInlineImageXObject:number},viewport:number[],width:number,height:number):OcrTile[]{
 let matrix:Matrix=[1,0,0,1,0,0];const stack:Matrix[]=[],regions:OcrTile[]=[];
 for(let i=0;i<operations.fnArray.length;i++){
  const op=operations.fnArray[i],args=operations.argsArray[i];
  if(op===ops.save)stack.push([...matrix]);
  else if(op===ops.restore)matrix=stack.pop()??[1,0,0,1,0,0];
  else if(op===ops.transform&&args.length===6&&args.every(v=>typeof v==='number'&&Number.isFinite(v)))matrix=multiply(matrix,args as Matrix);
  else if(op===ops.paintImageXObject||op===ops.paintInlineImageXObject){
   const m=multiply(viewport as Matrix,matrix);
   const points=[[0,0],[1,0],[0,1],[1,1]].map(([x,y])=>[m[0]*x+m[2]*y+m[4],m[1]*x+m[3]*y+m[5]]);
   const x=Math.max(0,Math.floor(Math.min(...points.map(p=>p[0])))),y=Math.max(0,Math.floor(Math.min(...points.map(p=>p[1]))));
   const right=Math.min(width,Math.ceil(Math.max(...points.map(p=>p[0])))),bottom=Math.min(height,Math.ceil(Math.max(...points.map(p=>p[1]))));
   const w=right-x,h=bottom-y;
   if(w<80||h<80||w*h>width*height*.9)continue;
   regions.push({x,y,width:w,height:h,scale:Math.min(3,Math.sqrt(5_500_000/(w*h)))});
  }
 }
 return regions.length<=16?regions:[];
}
