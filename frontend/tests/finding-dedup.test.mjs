import test from 'node:test';
import assert from 'node:assert/strict';
import {consolidateLocated} from '../src/finding-dedup.ts';
const box=(x,y,width=110,height=18)=>({x,y,width,height});
const f=(id,category,page,x,y,confidence=.8)=>({id,category,page,boxes:[box(x,y)],detection_confidence:confidence,ocr_confidence:confidence,reason:'synthetic'});
test('three OCR passes at shifted coordinates collapse to one true source occurrence',()=>{
 const a=[f('a','AADHAAR_CANDIDATE',0,20,15,.7),f('b','AADHAAR_CANDIDATE',0,27,17,.8),f('c','AADHAAR_CANDIDATE',0,23,14,.75)];
 const data=new Map(a.map(x=>[x.id,'1234 5678 9012']));
 const result=consolidateLocated(a,data);
 assert.equal(result.findings.length,1);
 assert.equal(result.removedIds.length,2);
 assert.equal(result.disagreements,0);
});
test('the same identifier at different locations and pages remains separate',()=>{
 const a=[f('a','AADHAAR_CANDIDATE',0,20,15),f('b','AADHAAR_CANDIDATE',0,20,135),f('c','AADHAAR_CANDIDATE',1,20,15)];
 const result=consolidateLocated(a,new Map(a.map(x=>[x.id,'123456789012'])));
 assert.equal(result.findings.length,3);
});
test('bank account and Aadhaar findings are never merged even when spatially overlapping',()=>{
 const a=[f('a','AADHAAR_CANDIDATE',0,20,15),f('v','BANK_ACCOUNT_CANDIDATE',0,21,16)];
 assert.equal(consolidateLocated(a,new Map([['a','123456789012'],['v','123456789012']])).findings.length,2);
});
test('conflicting readings of same Aadhaar location trigger one manual-review record',()=>{
 const a=[f('a','AADHAAR_CANDIDATE',0,20,15),f('b','AADHAAR_CANDIDATE',0,21,16)];
 const r=consolidateLocated(a,new Map([['a','123456789012'],['b','1234567890123457']]));
 assert.equal(r.findings.length,1);assert.equal(r.findings[0].category,'AADHAAR_OCR_REVIEW');
 assert.equal(r.disagreements,1);
});
test('bank values and Kannada personal-review text are not absorbed by Aadhaar dedupe',()=>{
 const a=[f('a','AADHAAR_CANDIDATE',0,20,15),f('bank','BANK_ACCOUNT_CANDIDATE',0,21,16),f('kn','KANNADA_PERSONAL_DETAIL_REVIEW',0,19,12)];
 assert.equal(consolidateLocated(a,new Map(a.map(x=>[x.id,'123456789012']))).findings.length,3);
});
test('unrecognized ink lines and genuinely distinct blank-location detections remain',()=>{
 const a=[{...f('a','UNREADABLE_TEXT_LINE_REVIEW',0,20,15)},{...f('b','UNREADABLE_TEXT_LINE_REVIEW',0,20,15)}, {...f('c','AADHAAR_CANDIDATE',0,20,15),boxes:[]}];
 assert.equal(consolidateLocated(a,new Map()).findings.length,3);
});
test('duplicate fallback bands consolidate, separate bands do not',()=>{
 const a=[f('a','AADHAAR_NUMBER_REGION_REVIEW',0,20,15),f('b','AADHAAR_NUMBER_REGION_REVIEW',0,21,16),f('c','AADHAAR_NUMBER_REGION_REVIEW',0,20,145)];
 assert.equal(consolidateLocated(a,new Map()).findings.length,2);
});

test('exact duplicate Kannada address observations are collapsed without suppressing distinct addresses',()=>{
 const a=[f('a','KANNADA_ADDRESS_REVIEW',0,20,15),f('b','KANNADA_ADDRESS_REVIEW',0,21,15),f('c','KANNADA_ADDRESS_REVIEW',0,20,145)];
 const r=consolidateLocated(a,new Map([['a','ಮನೆ 1, ರಸ್ತೆ'],['b','ಮನೆ 1, ರಸ್ತೆ'],['c','ಮನೆ 2, ರಸ್ತೆ']]));
 assert.equal(r.findings.length,2);assert.deepEqual(r.removedIds,['b']);
});
test('virtual identifiers are not collapsed with nearby 12-digit Aadhaar findings',()=>{
 const a=[f('a','AADHAAR_CANDIDATE',0,20,15),f('v','AADHAAR_VIRTUAL_ID',0,21,16)];
 assert.equal(consolidateLocated(a,new Map([['a','123456789012'],['v','1234567890123456']])).findings.length,2);
});

test('OCR disagreement invalidates stale successful structural validation',()=>{
 const boxes=[{x:10,y:10,width:100,height:20}];
 const first={id:'old',page:0,category:'AADHAAR_CANDIDATE',boxes,detection_confidence:.94,reason:'checksum pass',validation:{status:'passed',method:'Verhoeff',detail:'format only'}};
 const second={...first,id:'new'};
 const result=consolidateLocated([first,second],new Map([['old','234567890124'],['new','234567890125']]));
 assert.equal(result.findings[0].validation.status,'failed');
 assert.equal(result.findings[0].category,'AADHAAR_OCR_REVIEW');
});
test('two-word and three-word OCR segmentations of one number consolidate',()=>{
 const a=f('a','AADHAAR_CANDIDATE',0,10,10);a.boxes=[box(10,10,40),box(55,10,40),box(100,10,40)];
 const b={...a,id:'b',boxes:[box(10,10,85),box(100,10,40)]};
 assert.equal(consolidateLocated([a,b],new Map([['a','2345 6789 0124'],['b','23456789 0124']])).findings.length,1);
});

test('native font-metric boxes and contained OCR words yield ten distinct review findings',()=>{
 const candidates=[];
 for(let i=0;i<10;i++){
  const native={id:'n'+i,page:0,category:'AADHAAR_REVIEW',boxes:[box(320,100+i*96,260,47)],detection_confidence:.55,reason:'row review'};
  const ocr={...native,id:'o'+i,ocr_confidence:.96,boxes:[box(322,112+i*96,77,27),box(412,112+i*96,77,27),box(502,112+i*96,77,27)]};
  candidates.push(native,ocr,{...ocr,id:'retry'+i});
 }
 const result=consolidateLocated(candidates,new Map(candidates.map(f=>[f.id,'2345 6789 0124'])));
 assert.equal(result.findings.length,10);assert.equal(result.removedIds.length,20);
 assert.equal(new Set(result.findings.map(f=>f.boxes[0].y)).size,10);
 for(const f of result.findings){assert.equal(f.boxes.length,1);assert.equal(f.boxes[0].height,47);assert.equal(f.detection_confidence,.55);}
});
test('native/OCR matching cannot merge partial words, different readings or multiline regions',()=>{
 const native={id:'n',page:0,category:'AADHAAR_CANDIDATE',boxes:[box(320,100,260,47)],detection_confidence:.94,reason:'synthetic'};
 const ocr={...native,id:'o',ocr_confidence:.96,boxes:[box(322,112,77,27),box(412,112,77,27),box(502,112,77,27)]};
 for(const changed of [
  {...ocr,boxes:ocr.boxes.slice(0,1)},
  {...ocr,boxes:ocr.boxes.map((b,i)=>({...b,y:b.y+i*35}))},
  {...ocr,boxes:ocr.boxes.map(b=>({...b,y:b.y+96}))},
  {...ocr,page:1}
 ])assert.equal(consolidateLocated([structuredClone(native),changed],new Map([['n','234567890124'],['o','234567890124']])).findings.length,2);
 assert.equal(consolidateLocated([native,ocr],new Map([['n','234567890124'],['o','234567890125']])).findings.length,2);
});

test('six readings of four printed Aadhaar fields retain exactly four separate masks',()=>{
 const row=(id,y)=>({...f(id,'AADHAAR_CANDIDATE',0,50,y,.96),boxes:[box(50,y,38,14),box(94,y,38,14),box(138,y,38,14)]});
 const inline={...row('sentence',190),boxes:[],ocr_confidence:undefined};
 const broken={...row('bad',90),boxes:[box(26,107,107,1),box(140,80,35,39)],ocr_confidence:.39};
 const observations=[inline,broken,row('first',30),row('second',90),row('third',140),row('last',190)];
 const values=new Map(observations.map(r=>[r.id,r===broken?'23456789 0124':'2345 6789 0124']));
 for(const order of [observations,observations.toReversed()]){
  const result=consolidateLocated(structuredClone(order),values,new Map([['sentence',box(10,181,600,31)]]));
  assert.deepEqual(result.removedIds.sort(),['bad','sentence']);
  assert.deepEqual(result.findings.map(r=>r.boxes[0].y).sort((a,b)=>a-b),[30,90,140,190]);
  assert.ok(result.findings.every(r=>r.boxes.length===3&&r.ocr_confidence===.96));
 }
});

test('a matching value on another row or page cannot resolve a missing native mask',()=>{
 const native={...f('n','AADHAAR_REVIEW',0,0,0),boxes:[],ocr_confidence:undefined};
 const rows=[f('a','AADHAAR_REVIEW',0,25,12),f('b','AADHAAR_REVIEW',0,225,12)];
 const values=new Map(['n','a','b'].map(id=>[id,'0000 0000 0000']));
 for(const other of [rows,[{...rows[0],page:1}],[f('a','AADHAAR_REVIEW',0,25,60)],[{...rows[0],ocr_confidence:.25}]]){
  const result=consolidateLocated([native,...other],values,new Map([['n',box(0,5,400,30)]]));
  assert.deepEqual(result.removedIds,[]);
 }
});

test('low confidence OCR joining separate columns is a review, not a validated Aadhaar',()=>{
 const noisy={...f('a','AADHAAR_CANDIDATE',0,0,0,.11),boxes:[box(20,30,124,13),box(204,10,24,32)]};
 const result=consolidateLocated([noisy],new Map([['a','23456789012 4']]));
 assert.equal(result.findings[0].category,'FORM_IDENTIFIER_REVIEW');
 assert.equal(result.findings[0].validation.status,'not_checked');
 assert.equal(result.findings[0].boxes.length,2);
});

test('bank, mobile and PAN fields in prose match only their own same-page OCR words',()=>{
 for(const [category,value] of [['BANK_ACCOUNT_CANDIDATE','234567890124'],['INDIAN_MOBILE','9000000001'],['PAN_CANDIDATE','ABCPD1234F']]){
  const native={...f('n',category,0,0,0),boxes:[],ocr_confidence:undefined};
  const first=f('a',category,0,45,21,.95),next=f('b',category,1,45,21,.95);
  const exact={...native,id:'exact',page:1,boxes:[box(44,12,112,31)]};
  const candidates=[native,first,next,exact];
  const result=consolidateLocated(candidates,new Map(candidates.map(c=>[c.id,value])),new Map([['n',box(10,12,500,31)]]));
  assert.deepEqual(result.findings.map(c=>c.page),[0,1]);
  assert.deepEqual(result.findings[0].boxes,first.boxes);
  assert.deepEqual(result.findings[1].boxes,exact.boxes);
 }
});
test('a clipped OCR tile inside one exact PDF field is not a second identifier',()=>{
 for(const [category,full,prefix] of [
  ['AADHAAR_CANDIDATE','2345 6789 0124','2345 67'],
  ['BANK_ACCOUNT_CANDIDATE','123456789012','123456'],
  ['STUDENT_OR_EMPLOYEE_ID','RV-2048','RV-204']
 ]){
  const native={...f('pdf',category,0,50,90,.94),ocr_confidence:undefined,boxes:[box(50,90,120,24)]};
  const ocr={...f('tile',category.startsWith('AADHAAR')?'AADHAAR_OCR_REVIEW':category,0,50,96,.4),
   boxes:[box(51,96,category.startsWith('STUDENT')?101:58,12)]};
  const data=new Map([['pdf',full],['tile',prefix]]);
  const merged=consolidateLocated([ocr,native],data);
  assert.deepEqual(merged.findings,[native]);
  assert.deepEqual(merged.removedIds,['tile']);
  for(const different of [{...ocr,page:1},{...ocr,boxes:[box(51,146,58,12)]},
    {...ocr,boxes:[box(90,96,22,12)]},{...ocr,classification_conflict:{suggested_category:'OTHER'}}]){
   assert.equal(consolidateLocated([native,different],data).findings.length,2);
  }
  data.set('tile',prefix.slice(0,-1)+'9');
  assert.equal(consolidateLocated([native,ocr],data).findings.length,2);
 }
});
test('a misread edge glyph is reconciled only at the actual OCR tile boundary',()=>{
 const field={...f('pdf','AADHAAR_CANDIDATE',0,50,90,.94),ocr_confidence:undefined,boxes:[box(50,90,120,24)]};
 const tile={...f('tile','AADHAAR_OCR_REVIEW',0,50,96,.4),boxes:[box(51,96,58,12)]};
 const data=new Map([['pdf','2345 6789 0124'],['tile','2345 671']]);
 const check=edge=>consolidateLocated([field,tile],data,new Map(),new Map([['tile',edge]])).findings.length;
 assert.equal(check(109),1);
 assert.equal(check(150),2);
 data.set('tile','2345 611');
 assert.equal(check(109),2);
});

test('a rupee glyph misread as a digit does not add another amount or hide another physical row',()=>{
 const category='PERSONAL_FINANCIAL_AMOUNT';
 const a={...f('a',category,0,20,15),ocr_confidence:undefined,boxes:[box(20,15,110,30)]};
 const b=f('b',category,0,20,22),c=f('c',category,0,20,85);
 const values=new Map([['a','₹12,340'],['b','712,340'],['c','712,340']]);
 assert.deepEqual(consolidateLocated([a,b,c],values).removedIds,['b']);
 values.set('b','712,341');
 assert.deepEqual(consolidateLocated([a,b,c],values).removedIds,[]);
});
