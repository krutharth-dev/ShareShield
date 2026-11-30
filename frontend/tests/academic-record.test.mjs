import test from 'node:test';
import assert from 'node:assert/strict';
import {detect} from '../src/detection.ts';

test('marks-card labels survive missing colons and preserve source spans',()=>{
 const heading='STATEMENT OF MARKS\n';
 const content='No. ZX 12345678\nName DEMO STUDENT\nUnique ID 1234567\nSmt A N EXAMPLE\nShri B T EXAMPLE\nDate of birth as certified\n(in words) Ninth March Two Thousand Four\n(in figures) 09.03.2004\nDate of declaration of Result: 14.06.2021';
 const source=heading+content;
 const found=detect(source);
 for(const value of ['ZX 12345678','DEMO STUDENT','1234567','A N EXAMPLE','B T EXAMPLE','Ninth March Two Thousand Four','09.03.2004']){
  const candidate=found.find(f=>f.value===value);
  assert.ok(candidate,value);
  assert.equal(source.slice(candidate.start,candidate.end),value);
 }
 assert.ok(!found.some(f=>f.value==='14.06.2021'));
 assert.ok(!detect(content).some(f=>f.value==='DEMO STUDENT'));
});

test('identifies labelled academic references and a repeated bank number in prose',()=>{
 const source='His bank account number is 123456789012 and the branch is local.\nLibrary Membership ID: LIB-TEST-4821\nAdmission Reference: ADM-TEST-4812';
 const found=detect(source);
 for(const value of ['123456789012','LIB-TEST-4821','ADM-TEST-4812'])assert.ok(found.some(f=>f.value===value),value);
 assert.ok(!detect('The maintenance budget is 123456789012.').some(f=>f.category==='BANK_ACCOUNT_CANDIDATE'));
});

import {indexLabelledNames,repeatedNameCandidates} from '../src/repeated-names.ts';
test('proposes repeated full names in prose and preserves independent exact spans',()=>{
 const names=indexLabelledNames([{id:'n',category:'PERSON_NAME_REVIEW'}],new Map([['n','Casey O’Neil']]));
 const text='Casey O’Neil visited. A parent, Casey O’Neil, called. Casey O’Neilly left. Casey\nO’Neil.';
 const tokens=Array.from(text.matchAll(/\S+/g),m=>({text:m[0],start:m.index,end:m.index+m[0].length,box:{x:0,y:0,width:20,height:8}}));
 const hits=repeatedNameCandidates(names,text,tokens);
 assert.deepEqual(hits.map(f=>text.slice(f.start,f.end)),['Casey O’Neil','Casey O’Neil']);
 assert.ok(hits[1].start>hits[0].end);
});

test('recognizes institution references and address statements in prose',()=>{
 const source='Her scholarship application reference is SCH2024-1234. Her home address is 15 Example Lane.';
 const candidates=detect(source);
 assert.ok(candidates.some(f=>f.value.startsWith('SCH2024-1234')));
 assert.ok(candidates.some(f=>f.category==='ADDRESS_REVIEW'&&f.value==='15 Example Lane'));
});

test('finds the postal code on a wrapped address and a labelled portal username',()=>{
 const source='Her home address is 12 Example Road,\nExample State – 543210.\nCollege Portal Username: example.user';
 const found=detect(source);
 assert.ok(found.some(f=>f.category==='POSTAL_CODE_REVIEW'&&f.value==='543210'));
 assert.ok(found.some(f=>f.category==='OTHER_IDENTIFIER_REVIEW'&&f.value==='example.user'));
 assert.ok(!detect('Total population,\nExample State – 543210.').some(f=>f.category==='POSTAL_CODE_REVIEW'));
});

import {detectInkLines} from '../src/handwriting.ts';
test('unreadable ink columns preserve the blank gutter',()=>{
 const width=400,height=120,pixels=new Uint8ClampedArray(width*height*4).fill(255);
 for(let y=40;y<48;y++)for(const start of [30,300])for(let x=start;x<start+40;x++){
  const i=(y*width+x)*4;pixels[i]=pixels[i+1]=pixels[i+2]=0;
 }
 const boxes=detectInkLines(pixels,width,height);
 assert.equal(boxes.length,2);
 assert.ok(boxes.every(b=>b.x+b.width<150||b.x>250));
 assert.ok(boxes[0].x<=30&&boxes[0].x+boxes[0].width>=70);
});
