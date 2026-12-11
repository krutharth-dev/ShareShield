import jsQR from 'jsqr';
export type QrRegion={x:number;y:number;width:number;height:number;confidence:number};
/** Decode locally; payloads are deliberately discarded. Work on a private copy. */
export function scanQrPixels(data:Uint8ClampedArray,width:number,height:number):QrRegion[]{
 if(width<1||height<1||data.length!==width*height*4)throw Error('Invalid QR image');
 const pixels=new Uint8ClampedArray(data),regions:QrRegion[]=[];
 for(let count=0;count<64;count++){
  const code=jsQR(pixels,width,height,{inversionAttempts:'attemptBoth'});
  if(!code)return regions;
  const points=[code.location.topLeftCorner,code.location.topRightCorner,code.location.bottomLeftCorner,code.location.bottomRightCorner];
  const left=Math.min(...points.map(p=>p.x)),top=Math.min(...points.map(p=>p.y));
  const right=Math.max(...points.map(p=>p.x)),bottom=Math.max(...points.map(p=>p.y));
  const pad=Math.max(4,Math.ceil(Math.max(right-left,bottom-top)*.06));
  const x=Math.max(0,Math.floor(left)-pad),y=Math.max(0,Math.floor(top)-pad);
  const endX=Math.min(width,Math.ceil(right)+pad),endY=Math.min(height,Math.ceil(bottom)+pad);
  if(endX<=x||endY<=y)throw Error('Invalid QR location');
  regions.push({x,y,width:endX-x,height:endY-y,confidence:1});
  // Remove this code only from the decoder's working image to find other codes.
  for(let row=y;row<endY;row++)pixels.fill(255,(row*width+x)*4,(row*width+endX)*4);
 }
 throw Error('QR scan limit reached; manual review required');
}
/** Packaged fallback works without BarcodeDetector, network access or uploads. */
export async function findQrCodes(image:HTMLCanvasElement):Promise<QrRegion[]|null>{
 try{
  const context=image.getContext('2d',{willReadFrequently:true});
  if(!context)return null;
  const pixels=context.getImageData(0,0,image.width,image.height);
  return scanQrPixels(pixels.data,image.width,image.height);
 }catch{return null;}
}
