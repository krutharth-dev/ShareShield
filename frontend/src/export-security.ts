import {validateManualRegions} from './verification-policy.ts';
type Box={x:number;y:number;width:number;height:number};
type Region={page:number;box:Box};
type Page={width:number;height:number;pointWidth?:number;pointHeight?:number};

/** Snapshot the complete approval set before asynchronous work. No invalid box is skipped. */
export function approvedRegions(findings:readonly {id:string;page:number;boxes:Box[]}[],selected:readonly string[],manual:readonly Region[],pages:readonly Page[]):Region[]{
 const regions=[...findings.filter(f=>selected.includes(f.id)).flatMap(f=>{
  if(!Number.isInteger(f.page)||!pages[f.page])throw Error('Selected finding references an invalid page.');
  return f.boxes.map(box=>({page:f.page,box:{...box}}));
 }),...manual.map(m=>({page:m.page,box:{...m.box}}))];
 validateManualRegions(regions,pages);
 return regions;
}

export function outputDimensions(page:Page):[number,number]{
 const dimensions:[number,number]=[page.pointWidth??page.width/2,page.pointHeight??page.height/2];
 if(!dimensions.every(v=>Number.isFinite(v)&&v>0))throw Error('Invalid output page dimensions.');
 return dimensions;
}

/** Reopened output pixels, independently of the painting loop. Coordinates are source raster pixels. */
export function inspectMaskPixels(data:Uint8ClampedArray,width:number,height:number,source:Page,boxes:readonly Box[]):boolean{
 if(data.length!==width*height*4||width<1||height<1)return false;
 for(const b of boxes){
  const left=Math.floor(b.x*width/source.width),top=Math.floor(b.y*height/source.height);
  const right=Math.ceil((b.x+b.width)*width/source.width),bottom=Math.ceil((b.y+b.height)*height/source.height);
  if(left<0||top<0||right>width||bottom>height||right<=left||bottom<=top)return false;
  for(let y=top;y<bottom;y++)for(let x=left;x<right;x++){
   const i=(y*width+x)*4;
   if(data[i]>8||data[i+1]>8||data[i+2]>8||data[i+3]!==255)return false;
  }
 }
 return true;
}

export const DOCUMENT_PIXEL_BUDGET=48_000_000;
export function checkPixelBudget(total:number){
 if(!Number.isFinite(total)||total>DOCUMENT_PIXEL_BUDGET)throw Error('Document exceeds the 48-megapixel workspace budget. Split it into smaller documents.');
}

/** OCR sometimes assigns letters to a solid mask. Keep its reading unless
 * its ink is contained in verified opaque masks. Outside approved masks,
 * only exactly white pixels can be ignored as a surrounding margin.
 */
export function maskAwareOcrText(text:string,tokens:readonly {start:number;end:number;text:string;box:Box}[],pixels:ImageData,masks:readonly Box[]=[]):string{
 const parts:string[]=[];
 let cursor=0;
 for(const token of tokens){
  const {x,y,width,height}=token.box;
  if(![x,y,width,height].every(Number.isFinite)||width<=0||height<=0||x<0||y<0||
     x+width>pixels.width||y+height>pixels.height||token.start<cursor||
     token.end-token.start!==token.text.length||text.slice(token.start,token.end)!==token.text)continue;
  let black=true,maskedPixels=0;
  for(let row=Math.floor(y);row<Math.ceil(y+height)&&black;row++)for(let col=Math.floor(x);col<Math.ceil(x+width);col++){
   const i=(row*pixels.width+col)*4;
   const covered=masks.some(m=>col>=m.x&&row>=m.y&&col<m.x+m.width&&row<m.y+m.height);
   const opaqueBlack=pixels.data[i]===0&&pixels.data[i+1]===0&&pixels.data[i+2]===0&&pixels.data[i+3]===255;
   if(covered||!masks.length){if(!opaqueBlack){black=false;break;}maskedPixels++;}
   else if(pixels.data[i]!==255||pixels.data[i+1]!==255||pixels.data[i+2]!==255||pixels.data[i+3]!==255){black=false;break;}
  }
  if(!black||!maskedPixels)continue;
  parts.push(text.slice(cursor,token.start),'[REDACTED]');
  cursor=token.end;
 }
 return parts.length?(parts.join('')+text.slice(cursor)).replace(/\[REDACTED\](?:[ \t]+\[REDACTED\])+/g,'[REDACTED]'):text;
}
