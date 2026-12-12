import test from 'node:test';
import assert from 'node:assert/strict';
import {detect} from '../src/detection.ts';
import {repeatedCardNumbers,repeatedVirtualRows} from '../src/repeated-aadhaar.ts';
import {locateSourceSpan} from '../src/source-localization.ts';

const number='2345 6789 0124';
function card(row=number,next='71:',previous='MALE',modify=()=>{}){
 const text='Your Aadhaar: '+number+'\nVID: 9107 2702 3707 5395\n'+previous+'\n'+row+' \n'+next+'\n';
 const tokens=[...text.matchAll(/\S+/gu)].map(m=>{
  const start=m.index,line=text.slice(0,start).split('\n');
  return {text:m[0],start,end:start+m[0].length,confidence:.95,
   box:{x:10+line.at(-1).length*8,y:line.length*20,width:m[0].length*8,height:12}};
 });
 modify(tokens);
 const initial=detect(text);
 return {text,tokens,initial,extra:repeatedCardNumbers(text,tokens,initial)};
}

test('a misread VID label below the detachable card does not hide a repeated Aadhaar',()=>{
 for(const row of [number,'೨೩೪೫ ೬೭೮೯ ೦೧೨೪']){
  const {text,tokens,initial,extra}=card(row);
  assert.equal(initial.filter(h=>h.category==='AADHAAR_CANDIDATE').length,1);
  assert.equal(extra.length,1);
  assert.equal(text.slice(extra[0].start,extra[0].end),row);
  assert.equal(extra[0].validation.status,'passed');
  assert.deepEqual(locateSourceSpan(extra[0],tokens).boxes.map(b=>b.y),[80,80,80]);
  assert.deepEqual(repeatedCardNumbers(text,tokens,[...initial,...extra]),[]);
 }
});

test('never carve an Aadhaar out of a VID, unrelated field, incomplete row or weak OCR',()=>{
 for(const args of [
  [number,'9999'],[number,'9999:'],[number,'VID: 9107 2702 3707 5395'],
  [number,'71:','VID:'],[number,'71:','Bank account:'],[number,'71:','9999'],
  [number+' 9999'],['2345 6789'],['2345 6789 0125'],
  [number,'71:','MALE',t=>{t.at(-2).confidence=.25;}],
  [number,'71:','MALE',t=>{t.at(-1).box.y=80;}],
  [number,'71:','MALE',t=>{t.at(-2).box.x+=110;}],
  [number,'71:','MALE',t=>{t.at(-2).box.y-=25;}],
 ]){
  assert.deepEqual(card(...args).extra,[],args.join(' / '));
 }
 const {text,tokens}=card();
 assert.deepEqual(repeatedCardNumbers(text,tokens,[]),[]);
});

test('a damaged ID label needs all four groups of a separate labelled VID in the same scan',()=>{
 const vid='3210 9999 8765 0000';
 const row=last=>{
  const text='VID: '+vid+'\nID : '+last+'\n';
  const tokens=[...text.matchAll(/\S+/g)].map(m=>({
   start:m.index,end:m.index+m[0].length,text:m[0],confidence:.93,
   box:{x:(m.index-text.lastIndexOf('\n',m.index))*6,y:m.index<24?5:30,width:m[0].length*6,height:10}
  }));
  return repeatedVirtualRows(text,tokens,detect(text));
 };
 assert.equal(row(vid).length,1);
 assert.equal(row('3210 9999 8765 1111').length,0);
 assert.equal(row('3210 9999 8765').length,0);
});
