import test from 'node:test';
import assert from 'node:assert/strict';
import {scanFaces} from '../src/faces.ts';
const detection=(x,y,width,height,score=.9)=>({boundingBox:{originX:x,originY:y,width,height},categories:[{score}]});
function canvas(width=0,height=0){return {width,height,getContext(){return {drawImage(){}};}};}
test('centered confirmation rejects false face proposals',()=>{
 const original=globalThis.document;
 globalThis.document={createElement:()=>canvas()};
 try{
  let calls=0;
  assert.deepEqual(scanFaces(canvas(500,500),{detect:()=>({detections:calls++===0?[detection(100,100,80,80)]:[]})}),[]);
  assert.equal(calls,2);
 }finally{globalThis.document=original;}
});
test('a weak response around a mask or label cannot confirm a face',()=>{
 const original=globalThis.document;
 globalThis.document={createElement:()=>canvas()};
 try{
  let calls=0;
  const faces=scanFaces(canvas(500,500),{detect:()=>({detections:[calls++===0?detection(100,100,50,50):detection(55,55,50,50,.7)]})});
  assert.deepEqual(faces,[]);
 }finally{globalThis.document=original;}
});
test('an unconfirmed large box cannot suppress a smaller genuine portrait',()=>{
 const original=globalThis.document;
 globalThis.document={createElement:()=>canvas()};
 try{
  let calls=0;
  const faces=scanFaces(canvas(1000,1600),{detect:()=>{
   const call=calls++;
   return {detections:call===0?[detection(100,100,300,300)]:call===1?[detection(100,100,50,50)]:call===137?[detection(55,55,50,50)]:[]};
  }});
  assert.equal(calls,138);
  assert.equal(faces.length,1);
  assert.equal(faces[0].width,78);
  assert.equal(faces[0].height,80);
 }finally{globalThis.document=original;}
});

test('a small secondary face on an embedded card is rescanned and confirmed at the page offset',()=>{
 const original=globalThis.document;
 globalThis.document={createElement:()=>canvas()};
 try{
  let proposed=false;
  const faces=scanFaces(canvas(800,700),{detect:crop=>{
   if(crop.width===86&&!proposed){proposed=true;return {detections:[detection(30,30,20,20)]};}
   if(proposed&&crop.width<86)return {detections:[detection(crop.width/2-10,crop.height/2-10,20,20)]};
   return {detections:[]};
  }},[{x:400,y:280,width:360,height:200}]);
  assert.equal(faces.length,1);
  assert.equal(faces[0].x,424);assert.equal(faces[0].y,303);
 }finally{globalThis.document=original;}
});
