import type {Candidate} from './detection.ts';
/** Narrow layout fallback for recognisable identity cards whose labels OCR lost. */
export function detectCardFields(text:string):Candidate[]{
 const found:Candidate[]=[];
 const card=/income[ \t]+tax[ \t]+department|elector[ \t]+photo[ \t]+identity[ \t]+card|valid[ \t]+throughout[ \t]+india/iu.test(text);
 // An election heading often survives even when the EPIC label does not.
 if(/\belection\b[^\n]{0,45}\bindia\b|ಮತದಾರರ[ \t]+ಫೋಟೊ/iu.test(text)){
  for(const m of text.matchAll(/^[ \t]*([A-Z]{3}[0-9]{7})\b/gm)){
   const start=m.index!+m[0].indexOf(m[1]);
   found.push({category:'VOTER_ID',value:m[1],start,end:start+m[1].length,risk:'HIGH',detection_confidence:.82,
    reason:'Election card heading with an EPIC-shaped identifier. Check the original; issuer not verified.'});
  }
 }
 if(!card)return found;
 const push=(category:string,value:string,start:number)=>found.push({category,value,start,end:start+value.length,risk:'HIGH',detection_confidence:.5,reason:'Identity-card layout review candidate. OCR may have lost the adjacent label; compare with the source.'});
 // Keep source spans, including spaces inside a licence number. This is shape
 // recognition only; it does not validate the issuing authority or identity.
 for(const m of text.matchAll(/\b[A-Z]{2}[ -]?\d{2}[ -]?(?:19|20)\d{2}[ -]?\d{7}\b/g))push('DRIVING_LICENCE_NUMBER',m[0],m.index!);
 // Bilingual labels can lose their final letter. A vertical rule or a
 // second language after the name must not invalidate the preceding words.
 for(const m of text.matchAll(/\b(?:father|mother)['’]s[ \t]+nam(?:e)?[ \t]*\r?\n[ \t]*([A-Z]{2,}(?:[ \t]+[A-Z]{2,}){1,5})[ \t]*(?=\||\r?\n|$)/gi)){
  const value=m[1];
  if(value===value.toUpperCase())push('PERSON_NAME_REVIEW',value,m.index!+m[0].lastIndexOf(value));
 }
 // Relationship labels frequently survive when leading bilingual text does not.
 for(const m of text.matchAll(/(?:\b(?:father|mother|guardian)(?:['’]s)?(?:[ \t]+name)?|\b[SDWC]\/[O0])[ \t]*[:=|©]?[ \t]+([A-Z][A-Za-z.'’ \t-]{2,64})/gi)){
  const value=m[1].trimEnd();
  if(!/^(?:name?|signature)$/i.test(value))push('PERSON_NAME_REVIEW',value,m.index!+m[0].lastIndexOf(m[1]));
 }
 let offset=0,previousName=false;
 for(const line of text.split('\n')){
  const value=line.trim().replace(/[ \t|]+$/g,'');
  const excluded=/\b(?:government|govt|india|income|tax|department|commission|elector|photo|identity|card|name|father|mother|birth|signature|sign|licencing|authority|valid|throughout|address|form|rule|cov|rto)\b/i.test(value);
  const words=value.split(/[ \t]+/);
  const name:boolean=!excluded&&value.length>=4&&value.length<=70&&words.length<=6&&words.every(w=>/^[A-Z][A-Za-z.'’-]*$/.test(w))&&(words.length>=2||previousName&&value===value.toUpperCase());
  if(name)push('PERSON_NAME_REVIEW',value,offset+line.indexOf(value));
  // A separated numeric date is review-worthy on an identity card even when
  // the tiny DOB label is unreadable. Do not assert that it is a birth date.
  if(/^\d{1,4}[/.\-]\d{1,2}[/.\-]\d{1,4}$/.test(value))push('IDENTITY_DATE_REVIEW',value,offset+line.indexOf(value));
  if(value)previousName=name;
  offset+=line.length+1;
 }
 return found;
}
