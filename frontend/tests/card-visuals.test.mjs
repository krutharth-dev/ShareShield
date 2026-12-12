import test from 'node:test';
import assert from 'node:assert/strict';
import {cardVisuals,denseSquares} from '../src/card-visuals.ts';
import {autoSelectHighPriority} from '../src/auto-redaction.ts';
import {tightInkRegions} from '../src/handwriting.ts';
import {consolidateLocated} from '../src/finding-dedup.ts';

function fixture(){
 const width=400,height=240,data=new Uint8ClampedArray(width*height*4).fill(255);
 const paint=(x,y,w,h,colour)=>{
  for(let i=x;i<x+w;i++)for(let j=y;j<y+h;j++){
   const k=4*(j*width+i);data.fill(colour(i,j),k,k+3);
  }
 };
 return {width,height,data,paint};
}
const pan={category:'PAN_CANDIDATE',boxes:[{x:130,y:80,width:92,height:12}]};
test('damaged square needs card context; no duplicate for a decoded code, blank space or rules',()=>{
 const p=fixture();
 p.paint(0,0,80,80,()=>0);
 p.paint(30,125,100,90,(_,j)=>j%2?255:0);
 assert.deepEqual(denseSquares(p),[]);
 p.paint(260,40,80,80,(x,y)=>(x+y)%2?165:115);
 assert.deepEqual(cardVisuals(p,[],[],[]),[]);
 const [candidate]=cardVisuals(p,[],[pan],[]);
 assert.equal(candidate.category,'CARD_CODE_REVIEW');
 assert.ok(candidate.box.x<=260&&candidate.box.x+candidate.box.width>=340);
 assert.deepEqual(cardVisuals(p,[],[pan],[candidate.box]),[]);
});
test('a signature label needs adjacent ink and a nearby PAN anchor',()=>{
 const p=fixture(),tokens=[{text:'Signature',confidence:.94,box:{x:170,y:190,width:55,height:10}}];
 assert.deepEqual(cardVisuals(p,tokens,[pan],[]),[]);
 p.paint(120,160,120,26,(x,y)=>Math.abs(Math.sin(x/6)*10+173-y)<3?50:255);
 assert.deepEqual(cardVisuals(p,tokens,[],[]),[]);
 const [signature]=cardVisuals(p,tokens,[pan],[]);
 assert.equal(signature.category,'SIGNATURE_REVIEW');
 assert.ok(signature.box.x<=120&&signature.box.x+signature.box.width>=240);
});
test('protect located photos and codes while leaving unlocated and broad unreadable lines for review',()=>{
 const list=['FACE','CARD_CODE_REVIEW','SIGNATURE_REVIEW','QR_CODE','UNREADABLE_TEXT_LINE_REVIEW','FACE']
  .map((category,i)=>({category,id:String(i),boxes:i===5?[]:pan.boxes,detection_confidence:i===0?.48:.85}));
 assert.deepEqual(autoSelectHighPriority(list,'public','pdf'),['0','1','2','3']);
});
test('a table line does not extend two side columns into a black slab',()=>{
 const p=fixture();
 p.paint(0,0,400,2,()=>0);p.paint(5,5,40,80,()=>0);p.paint(360,5,20,80,()=>0);
 const boxes=tightInkRegions({getContext:()=>({getImageData:()=>p})},{x:0,y:0,width:400,height:240});
 const covered=(x,y)=>boxes.some(b=>x>=b.x&&x<b.x+b.width&&y>=b.y&&y<b.y+b.height);
 assert.ok(covered(10,60)&&covered(370,60)&&covered(150,1));
 assert.ok(!covered(150,60));
});
test('enrolment deduplication retains the complete extent and a distinct printed copy',()=>{
 const list=[0,2,80].map((y,i)=>({id:String(i),category:'ENROLMENT_NUMBER',page:0,boxes:[{x:10,y,width:105,height:i===0?25:16}],ocr_confidence:.9,detection_confidence:.9}));
 const {findings}=consolidateLocated(list,new Map(list.map(f=>[f.id,'1234/56789/12345'])));
 assert.equal(findings.length,2);
 assert.equal(findings[0].boxes[0].height,25);
});

import {detect} from '../src/detection.ts';
test('voter number and parent fields require card evidence and retain exact source spans',()=>{
 const text="Election Commission of India\nABC1234567\nIncome Tax Department\nFather's Nam\nDEMO PERSON | /";
 const findings=detect(text);
 for(const [category,value] of [['VOTER_ID','ABC1234567'],['PERSON_NAME_REVIEW','DEMO PERSON']]){
  const f=findings.find(x=>x.category===category&&x.value===value);
  assert.ok(f);assert.equal(text.slice(f.start,f.end),value);
 }
 assert.ok(!detect('Inventory\nABC1234567').some(x=>x.category==='VOTER_ID'));
});

test('public automatic masks include labelled contact values, without treating generic reviews as confirmed',()=>{
 const fields=detect('Student Name: Sample Person\nEmail: demo@example.com\nDate of Birth: 01/01/2000')
  .map(f=>({...f,id:f.category,boxes:[]}));
 const ids=autoSelectHighPriority(fields,'public','txt');
 for(const category of ['PERSON_NAME_REVIEW','EMAIL','DATE_OF_BIRTH'])assert.ok(ids.includes(category));
 assert.ok(!autoSelectHighPriority(fields,'medical','txt').includes('EMAIL'));
 assert.deepEqual(autoSelectHighPriority(fields.map(f=>({...f,classification_conflict:{}})),'public','txt'),[]);
});

test('personal amounts and payment references require explicit labels, not generic prices or prose',()=>{
 const source='Annual Family Income: ₹1,20,000\nFee Payment Reference: TEST-1010\nOutstanding Fee: INR 400.00\nವಾರ್ಷಿಕ ಕುಟುಂಬದ ಆದಾಯ: ₹೩,೪೫,೦೦೦\nPrice: ₹999\nScholarship amount: 10 students\nPayment reference: pending';
 const found=detect(source).filter(f=>['PERSONAL_FINANCIAL_AMOUNT','PAYMENT_REFERENCE'].includes(f.category));
 assert.deepEqual(found.map(f=>source.slice(f.start,f.end)).sort(),['₹1,20,000','TEST-1010','INR 400.00','₹೩,೪೫,೦೦೦'].sort());
 assert.equal(autoSelectHighPriority(found.map((f,i)=>({...f,id:String(i),boxes:[]})),'public','txt').length,4);
});
