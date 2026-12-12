import test from 'node:test';
import assert from 'node:assert/strict';
import {boundCardBlock,marksLayout,markCardDetails} from '../src/printed-layout.ts';
import {autoSelectHighPriority} from '../src/auto-redaction.ts';
import {detect} from '../src/detection.ts';
import {requiresManualReview} from '../src/priority.ts';
import {portraitDetails,cardVisuals,codeReference} from '../src/card-visuals.ts';

const box=(x,y,width=50,height=12)=>({x,y,width,height});
const word=(text,...args)=>({text,box:box(...args),confidence:.95});
const choose=items=>autoSelectHighPriority(items,'public','pdf');

test('only printed academic rows are excluded from the generic ink fallback',()=>{
 const text='Statement of Marks';
 const tokens=[word('SUBJECTS',50,100),word('MARKS',320,102),word('Physics',20,190),word('Grade',320,320)];
 const row=box(10,186,250,22);
 assert.equal(marksLayout([{text,tokens}]).table(row),true);
 assert.equal(marksLayout([{text:'Medical form',tokens}]).table(row),false);
 assert.equal(marksLayout([{text,tokens:tokens.slice(0,3)}]).table(row),false);
 assert.equal(marksLayout([{text,tokens}]).table(box(10,245,300,25)),false);
 for(const extra of ['Name','12345678','Address','a@b.io','೧೨೩೪೫']){
  assert.equal(marksLayout([{text,tokens:[...tokens,word(extra,110,190)]}]).table(row),false);
 }
});

test('marks-card references and written birth dates stay scoped to the statement',()=>{
 const fields='Unique ID 1234567\nDate of birth (in words) Third May Two Thousand\n1234567/890';
 assert.ok(!detect(fields).some(f=>f.maskEvidence==='marks-field'));
 const candidates=detect('Statement of marks\n'+fields).filter(f=>f.maskEvidence==='marks-field')
  .map(f=>({...f,id:f.category,boxes:[box(10,20)],ocr_confidence:.91}));
 assert.equal(candidates.length,3);
 assert.equal(choose(candidates).length,3);
 assert.ok(candidates.every(requiresManualReview));
});

test('protection of failed labelled ID readings does not validate them or approve unlabelled numbers',()=>{
 const ids=detect('Aadhaar Number is 0000 0000 0000 and PAN number is ABCDE1234F.\nABCDE1234F')
  .map((f,i)=>({...f,id:String(i),boxes:[box(10,20+i*20)],ocr_confidence:.9}));
 const picked=ids.filter(f=>choose(ids).includes(f.id));
 assert.deepEqual(picked.map(f=>f.category),['AADHAAR_REVIEW','PAN_CANDIDATE']);
 assert.ok(picked.every(f=>f.validation.status==='failed'&&requiresManualReview(f)));
 assert.deepEqual(choose(ids.map(f=>({...f,boxes:[]}))),[]);
 assert.deepEqual(autoSelectHighPriority(ids,'academic','pdf'),[]);
});

test('address blocks require an identifier in the same card and cannot span other cards',()=>{
 const cards=[box(0,0,300,200),box(330,0,300,200)];
 const block={category:'PERSONAL_DETAILS_BLOCK',detection_confidence:.65,ocr_confidence:.3};
 const fields=[{id:'id',category:'PAN_CANDIDATE',boxes:[box(50,35)]},
  {...block,id:'ok',boxes:[box(30,115),box(100,130)]},
  {...block,id:'other',boxes:[box(360,130)]},
  {...block,id:'cross',boxes:[box(30,110),box(360,110)]}];
 markCardDetails(fields,cards,new Map());
 assert.deepEqual(choose(fields),['ok']);
});

test('an AI-only date requires a separate trusted reading of the same date',()=>{
 const fields=['a','b','c'].map((id,i)=>({id,category:'DATE_OF_BIRTH',boxes:[box(10,100*i)],validation:{status:'passed'},
  recognition_source:i?'trained_ai':'deterministic',ocr_confidence:.94,detection_confidence:i?.49:.9}));
 markCardDetails(fields,[],new Map([['a','11/11/2000'],['b','11-11-2000'],['c','01/01/1999']]));
 assert.deepEqual(choose(fields),['a','b']);
 assert.ok(requiresManualReview(fields[1]));
});

test('an empty strip beside a portrait stays clear, and unrelated text needs a card anchor',()=>{
 const p={width:400,height:400,data:new Uint8ClampedArray(400*400*4).fill(255)};
 const face=box(30,100,90,90),row={category:'AADHAAR_CANDIDATE',boxes:[box(120,235),box(175,235),box(230,235)]};
 const tokens=[word('A',135,110),word('B',135,140)];
 assert.deepEqual(portraitDetails(p,tokens,[row],[face]),[]);
 for(const y of [110,140])for(let i=0;i<7;i++)p.data.fill(0,((y+i)*400+135)*4,((y+i)*400+240)*4);
 for(let k=3;k<p.data.length;k+=4)p.data[k]=255;
 assert.deepEqual(portraitDetails(p,tokens,[],[face]),[]);
 const [detail]=portraitDetails(p,tokens,[row],[face]);
 assert.ok(detail.x<=135&&detail.x+detail.width>=240&&detail.y+detail.height<row.boxes[0].y);
});

test('a holder signature needs ink above the label, not just a licence number',()=>{
 const p={width:400,height:400,data:new Uint8ClampedArray(400*400*4).fill(255)};
 const words=[word('Sign.',80,240,30),word('Of',115,240,12),word('Holder',135,240,45)];
 const anchor={category:'DRIVING_LICENCE_NUMBER',boxes:[box(150,42)]};
 assert.deepEqual(cardVisuals(p,words,[anchor],[]),[]);
 for(let x=80;x<127;x++){
  const y=Math.round(217+Math.sin(x/5)*4),i=(y*400+x)*4;p.data.fill(90,i,i+3);
 }
 assert.equal(cardVisuals(p,words,[anchor],[])[0]?.category,'SIGNATURE_REVIEW');
});

test('a heading between embedded cards ends the first address without changing separate ID matches',()=>{
 const cards=[box(0,0,300,200),box(330,50,300,200)];
 const text='Street VoterId: Example';
 const tokens=[word('Street',20,20),word('VoterId:',350,20),word('Example',360,65)]
  .map(t=>({...t,start:text.indexOf(t.text),end:text.indexOf(t.text)+t.text.length}));
 const hit={category:'PERSONAL_DETAILS_BLOCK',start:0,end:text.length,value:text};
 const pass={text,tokens};
 assert.deepEqual(boundCardBlock(hit,pass,cards),{...hit,value:'Street',end:6});
 const id={...hit,category:'VOTER_ID'};
 assert.equal(boundCardBlock(id,pass,cards),id);
});

test('licence relationship fields exclude detached punctuation from another column',()=>{
 for(const label of ['S/o ©','D/0 :','W/O |']){
  const text='VALID THROUGHOUT INDIA\n'+label+' JL EXAMPLE : \nAddress : Test Lane';
  const names=detect(text).filter(f=>f.category==='PERSON_NAME_REVIEW');
  assert.deepEqual(names.map(f=>text.slice(f.start,f.end)),['JL EXAMPLE']);
 }
});

test('a printed reference requires a PAN alongside the code and distinct strokes underneath',()=>{
 const p={width:400,height:400,data:new Uint8ClampedArray(400*400*4).fill(255)};
 const code=box(180,50,150,150),pan={category:'PAN_CANDIDATE',boxes:[box(65,110,100)]};
 assert.equal(codeReference(p,code,[pan]),null);
 for(let y=205;y<215;y++)for(let x=270;x<332;x+=5){
  const j=4*(y*400+x);p.data.fill(190,j,j+3);
 }
 assert.equal(codeReference(p,code,[]),null);
 const reference=codeReference(p,code,[pan]);
 assert.ok(reference.x<=270&&reference.x+reference.width>=330);
 assert.ok(reference.y<=205&&reference.y+reference.height>=215);
});
