import test from 'node:test';
import assert from 'node:assert/strict';
import {blankPdfTextRegion,pdfTextBoundingBox} from '../src/pdf-text-geometry.ts';
test('maps horizontal PDF text with flipped PDF.js viewport Y to image coordinates',()=>{
 const box=pdfTextBoundingBox([12,0,0,12,30,50],40,12,[2,0,0,-2,0,200],300,200);
 assert.ok(box);
 assert.equal(box.x,60);
 assert.equal(box.y,74.8);
 assert.equal(box.width,80);
 assert.ok(Math.abs(box.height-31.2)<.0001);
});
test('90 degree rotated text uses text-direction transform, not width along X',()=>{
 const box=pdfTextBoundingBox([0,12,-12,0,70,40],30,12,[2,0,0,-2,0,200],300,200);
 assert.ok(box);
 assert.ok(Math.abs(box.x-114.8)<.001);
 assert.ok(Math.abs(box.width-31.2)<.001);
 assert.equal(box.y,60);
 assert.equal(box.height,60);
});
test('fully outside and degenerate text rectangles fail closed',()=>{
 assert.equal(pdfTextBoundingBox([12,0,0,12,-200,40],30,12,[2,0,0,-2,0,200],100,200),null);
 assert.equal(pdfTextBoundingBox([0,0,0,12,30,40],30,12,[2,0,0,-2,0,200],100,200),null);
 assert.equal(pdfTextBoundingBox([12,0,0,12,30,40],NaN,12,[2,0,0,-2,0,200],100,200),null);
});

test('only fully opaque white PDF regions are excluded, including the mask margin',()=>{
 const width=60,height=30,data=new Uint8ClampedArray(width*height*4).fill(255);
 const pixels={data,width,height},box={x:10.5,y:8,width:20,height:10};
 assert.ok(blankPdfTextRegion(pixels,box));
 for(const [x,y,channel] of [[15,10,0],[9,8,1],[33,20,2],[30,16,3]]){
  const index=(y*width+x)*4+channel;
  data[index]=254;
  assert.equal(blankPdfTextRegion(pixels,box),false);
  data[index]=255;
 }
 assert.equal(blankPdfTextRegion(pixels,{...box,x:NaN}),false);
 assert.equal(blankPdfTextRegion(pixels,{...box,width:100}),false);
});
