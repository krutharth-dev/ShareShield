import test from 'node:test';
import assert from 'node:assert/strict';
import QRCode from 'qrcode';
import {scanQrPixels,findQrCodes} from '../src/qr.ts';
function fixture(){
 const width=540,height=260,data=new Uint8ClampedArray(width*height*4).fill(255);
 for(const [offset,invert] of [[10,false],[280,true]]){
  const code=QRCode.create('https://example.test/private-fixture-'+offset,{errorCorrectionLevel:'M'});
  const size=code.modules.size,scale=5;
  for(let y=0;y<(size+8)*scale;y++)for(let x=0;x<(size+8)*scale;x++){
   const row=Math.floor(y/scale)-4,col=Math.floor(x/scale)-4;
   const dark=row>=0&&col>=0&&row<size&&col<size&&code.modules.get(row,col);
   const shade=Boolean(dark)!==invert?0:255;
   const i=((y+10)*width+x+offset)*4;data[i]=data[i+1]=data[i+2]=shade;
  }
 }
 return {data,width,height};
}
test('packaged decoder finds multiple normal and inverted codes without exposing payloads',()=>{
 const f=fixture(),original=f.data.slice(),codes=scanQrPixels(f.data,f.width,f.height);
 assert.equal(codes.length,2);
 assert.ok(codes.some(c=>c.x<100)&&codes.some(c=>c.x>250));
 assert.ok(codes.every(c=>!('data' in c)&&c.width>100&&c.height>100));
 assert.deepEqual(f.data,original);
 for(const c of codes)for(let y=c.y;y<c.y+c.height;y++)for(let x=c.x;x<c.x+c.width;x++){
  const i=(y*f.width+x)*4;f.data[i]=f.data[i+1]=f.data[i+2]=0;
 }
 assert.deepEqual(scanQrPixels(f.data,f.width,f.height),[]);
});
test('canvas scan works when the native BarcodeDetector is missing or broken',async()=>{
 const f=fixture(),old=globalThis.BarcodeDetector;
 try{for(const native of [undefined,class {constructor(){throw Error('unsupported')}}]){
  globalThis.BarcodeDetector=native;
  const codes=await findQrCodes({width:f.width,height:f.height,getContext:()=>({getImageData:()=>f})});
  assert.equal(codes.length,2);
 }}finally{globalThis.BarcodeDetector=old;}
 assert.equal(await findQrCodes({getContext:()=>null}),null);
});

test('rotated QR codes retain valid pixel locations',()=>{
 const f=fixture(),data=new Uint8ClampedArray(f.data.length);
 for(let y=0;y<f.height;y++)for(let x=0;x<f.width;x++){
  const a=(y*f.width+x)*4,b=(x*f.height+f.height-1-y)*4;
  data.set(f.data.subarray(a,a+4),b);
 }
 const codes=scanQrPixels(data,f.height,f.width);assert.equal(codes.length,2);
 assert.ok(codes.every(c=>c.x>=0&&c.y>=0&&c.x+c.width<=f.height&&c.y+c.height<=f.width));
});
