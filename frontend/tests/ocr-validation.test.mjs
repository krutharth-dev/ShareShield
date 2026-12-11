import test from 'node:test';
import assert from 'node:assert/strict';
import {ocrValidation} from '../src/ocr-validation.ts';
test('weak OCR cannot present a format pass as a confirmed reading',()=>{
 const passed={status:'passed',method:'checksum',detail:'Format passed'};
 assert.equal(ocrValidation(passed,.4).status,'not_checked');
 assert.equal(ocrValidation(passed,.9),passed);
 assert.equal(ocrValidation(passed,undefined),passed);
 const failed={...passed,status:'failed'};
 assert.equal(ocrValidation(failed,.4),failed);
});

import {consolidateLocated} from '../src/finding-dedup.ts';
test('conflicting bank readings preserve both masks and withhold validation',()=>{
 const box={x:10,y:10,width:100,height:20};
 const candidates=['a','b'].map(id=>({id,page:0,category:'BANK_ACCOUNT_CANDIDATE',boxes:[box],detection_confidence:.9,ocr_confidence:.9,reason:'test'}));
 const merged=consolidateLocated(candidates,new Map([['a','123456789012'],['b','123456789013']]));
 assert.equal(merged.findings.length,2);
 assert.equal(merged.disagreements,1);
 assert.ok(merged.findings.every(f=>f.validation.status==='not_checked'));
});

import {detect} from '../src/detection.ts';
test('redaction markers never become bracketed identifiers during revalidation',()=>{
 for(const label of ['Admission number:', 'Admission reference is', 'MRN:', 'Account number:', 'ಪ್ರವೇಶ ಸಂಖ್ಯೆ:']){
  assert.deepEqual(detect(label+' [REDACTED]'),[],label);
 }
 assert.ok(detect('MRN: [ABC123]').some(f=>f.value==='ABC123'));
 assert.ok(detect('MRN: [REDACTED]ABC123').length,'a marker attached to exposed content must not suppress the field');
});
test('bracketed English and Kannada fields preserve exact value offsets',()=>{
 for(const [source,category,value] of [
  ['DOB: (20/09/2001)','DATE_OF_BIRTH','20/09/2001'],
  ['Account number: (123456789012)','BANK_ACCOUNT_CANDIDATE','123456789012'],
  ['ಖಾತೆ ಸಂಖ್ಯೆ: (೧೨೩೪೫೬೭೮೯೦೧೨)','BANK_ACCOUNT_CANDIDATE','೧೨೩೪೫೬೭೮೯೦೧೨'],
  ['MRN: [ABC123]','MEDICAL_RECORD_NUMBER','ABC123'],
  ['Password: "(demo_secret)"','CREDENTIAL_OR_SECRET','(demo_secret)'],
 ]){
  const hit=detect(source).find(f=>f.category===category&&f.value===value);
  assert.ok(hit,source);
  assert.equal(source.slice(hit.start,hit.end),value);
 }
});

test('OCR whitespace around credential separators retains the complete field',()=>{
 const source='Password: TEST - ONLY - NOT - VALID';
 const hit=detect(source).find(f=>f.category==='CREDENTIAL_OR_SECRET');
 assert.equal(hit.value,'TEST - ONLY - NOT - VALID');
 assert.equal(source.slice(hit.start,hit.end),hit.value);
 assert.equal(detect('Password: demo public note').find(f=>f.category==='CREDENTIAL_OR_SECRET').value,'demo');
});
