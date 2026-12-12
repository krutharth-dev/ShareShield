/**
 * Browser-local face detection for the ShareShield review workspace.
 * MediaPipe runtime and model are fetched on first use; image pixels are NEVER uploaded.
 * If dependencies cannot load, the caller must require manual review.
 */
export type FaceRegion={x:number;y:number;width:number;height:number;confidence:number};
type Detection={boundingBox?:{originX:number;originY:number;width:number;height:number};categories?:{score?:number}[]};
type FaceEngine={detect:(image:HTMLCanvasElement)=>{detections:Detection[]}};
const VERSION='0.10.34';
const BASE='https://cdn.jsdelivr.net/npm/@mediapipe/tasks-vision@'+VERSION;
const MODEL='https://storage.googleapis.com/mediapipe-models/face_detector/blaze_face_short_range/float16/1/blaze_face_short_range.tflite';
let engine:Promise<FaceEngine>|undefined;
async function bounded<T>(work:Promise<T>,milliseconds:number):Promise<T>{
 let timeout:ReturnType<typeof setTimeout>|undefined;
 try{
  return await Promise.race([work,new Promise<T>((_,reject)=>{timeout=setTimeout(()=>reject(Error('On-device detector timed out; manual review required.')),milliseconds);})]);
 }finally{if(timeout!==undefined)clearTimeout(timeout);}
}

async function initialize():Promise<FaceEngine>{
 if(!engine)engine=(async()=>{
   // Loading a model is a network request; the document itself is processed only in the browser.
   const mod=await import(/* @vite-ignore */ (BASE+'/vision_bundle.mjs')) as {
     FaceDetector:{createFromOptions:(vision:unknown,opts:unknown)=>Promise<FaceEngine>};
     FilesetResolver:{forVisionTasks:(root:string)=>Promise<unknown>};
   };
   const files=await mod.FilesetResolver.forVisionTasks(BASE+'/wasm');
   return mod.FaceDetector.createFromOptions(files,{baseOptions:{modelAssetPath:MODEL,delegate:'CPU'},runningMode:'IMAGE',minDetectionConfidence:0.45});
 })().catch(error=>{engine=undefined;throw error;});
 return engine;
}
function expand(box:FaceRegion,w:number,h:number):FaceRegion{
 // Pad substantially to cover facial features, hair and the border of ID photographs.
 const x=Math.max(0,Math.floor(box.x-box.width*.28)),y=Math.max(0,Math.floor(box.y-box.height*.32));
 const right=Math.min(w,Math.ceil(box.x+box.width*1.28)),bottom=Math.min(h,Math.ceil(box.y+box.height*1.28));
 return {x,y,width:right-x,height:bottom-y,confidence:box.confidence};
}
function overlap(a:FaceRegion,b:FaceRegion){
 const x=Math.max(0,Math.min(a.x+a.width,b.x+b.width)-Math.max(a.x,b.x));
 const y=Math.max(0,Math.min(a.y+a.height,b.y+b.height)-Math.max(a.y,b.y));
 return x*y/Math.min(a.width*a.height,b.width*b.height);
}
type Card=Pick<FaceRegion,'x'|'y'|'width'|'height'>;
export async function findFaces(image:HTMLCanvasElement,cards:Card[]=[]):Promise<FaceRegion[]>{
 return scanFaces(image,await bounded(initialize(),12_000),cards);
}
/** Separate the pixel scan from model loading so geometry can be regression-tested. */
export function scanFaces(image:HTMLCanvasElement,face:FaceEngine,cards:Card[]=[]):FaceRegion[]{
 const found:FaceRegion[]=[];
 function scan(source:HTMLCanvasElement,x:number,y:number,scaleX:number,scaleY:number){
   for(const d of face.detect(source).detections??[]){
     const b=d.boundingBox;if(!b||b.width<=0||b.height<=0)continue;
     const raw={x:x+b.originX*scaleX,y:y+b.originY*scaleY,width:b.width*scaleX,height:b.height*scaleY,confidence:d.categories?.[0]?.score??.6};
     const padded=expand(raw,image.width,image.height);
     if(padded.width>4&&padded.height>4)found.push(padded);
   }
 }
 scan(image,0,0,1,1);
 // A passport photo occupies a small part of a tall ID scan. Dense overlapping
 // tiles keep portraits on tile boundaries visible to the small model input.
 if(image.height/image.width>1.25||image.width>1700){
   const cols=image.width>900?5:3,rows=image.height>1500?8:4;
   for(let row=0;row<rows-.5;row+=.5)for(let col=0;col<cols-.5;col+=.5){
     const tileWidth=image.width/cols,tileHeight=image.height/rows;
     const x=Math.max(0,col*tileWidth-tileWidth*.15),y=Math.max(0,row*tileHeight-tileHeight*.15);
     const w=Math.min(image.width-x,tileWidth*1.3),h=Math.min(image.height-y,tileHeight*1.3);
     const c=document.createElement('canvas');
     const scale=Math.min(1,650/w,650/h);
     c.width=Math.max(1,Math.round(w*scale));c.height=Math.max(1,Math.round(h*scale));
     c.getContext('2d')!.drawImage(image,x,y,w,h,0,0,c.width,c.height);
     scan(c,x,y,w/c.width,h/c.height);c.width=c.height=0;
   }
 }
 // Small secondary portraits can be invisible at the full-page tile scale.
 // Rescan landscape ID-sized images, retaining the same centred confirmation.
 for(const card of cards.filter(r=>r.width>=1.3*r.height&&r.width<=2.2*r.height&&r.height>=100).slice(0,8)){
   const side=Math.floor(card.height*.43);
   const crop=document.createElement('canvas');
   crop.width=crop.height=Math.min(side,320);
   for(let i=0;i<=5;i++)for(let j=0;j<=3;j++){
    const x=card.x+Math.round(i*(card.width-side)/5),y=card.y+Math.round(j*(card.height-side)/3);
    crop.getContext('2d')!.drawImage(image,x,y,side,side,0,0,crop.width,crop.height);
    scan(crop,x,y,side/crop.width,side/crop.height);
   }
   crop.width=crop.height=0;
 }
 const verified:FaceRegion[]=[];
 for(const candidate of found){
  const size=Math.max(candidate.width,candidate.height)*2;
  const left=Math.max(0,candidate.x+candidate.width/2-size/2);
  const top=Math.max(0,candidate.y+candidate.height/2-size/2);
  const w=Math.min(size,image.width-left),h=Math.min(size,image.height-top);
  const crop=document.createElement('canvas');const scale=Math.min(1,650/w,650/h);
  crop.width=Math.max(1,Math.round(w*scale));crop.height=Math.max(1,Math.round(h*scale));
  crop.getContext('2d')!.drawImage(image,left,top,w,h,0,0,crop.width,crop.height);
  const confirmed=face.detect(crop).detections.some(d=>{
   const b=d.boundingBox;if(!b)return false;
   const region=expand({x:left+b.originX*w/crop.width,y:top+b.originY*h/crop.height,width:b.width*w/crop.width,height:b.height*h/crop.height,confidence:d.categories?.[0]?.score??0},image.width,image.height);
   // Black masks and printed labels can produce weak face-shaped responses.
   // Require strong centered confirmation while retaining weak tile proposals.
   return region.confidence>=.8&&overlap(region,candidate)>.6;
  });
  crop.width=crop.height=0;
  // An unconfirmed large proposal must not hide a real portrait inside it.
  if(confirmed&&!verified.some(old=>overlap(old,candidate)>.55))verified.push(candidate);
 }
 return verified;
}

export {findQrCodes} from './qr.ts';
