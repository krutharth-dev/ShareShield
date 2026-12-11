import type {Candidate} from './detection.ts';
/** Narrow layout fallback for recognisable identity cards whose labels OCR lost. */
export function detectCardFields(text:string):Candidate[]{
 const found:Candidate[]=[];
 const card=/income[ \t]+tax[ \t]+department|elector[ \t]+photo[ \t]+identity[ \t]+card|valid[ \t]+throughout[ \t]+india/iu.test(text);
 if(!card)return found;
 const push=(category:string,value:string,start:number)=>found.push({category,value,start,end:start+value.length,risk:'HIGH',detection_confidence:.5,reason:'Identity-card layout review candidate. OCR may have lost the adjacent label; compare with the source.'});
 // Keep source spans, including spaces inside a licence number. This is shape
 // recognition only; it does not validate the issuing authority or identity.
 for(const m of text.matchAll(/\b[A-Z]{2}[ -]?\d{2}[ -]?(?:19|20)\d{2}[ -]?\d{7}\b/g))push('DRIVING_LICENCE_NUMBER',m[0],m.index!);
 // Relationship labels frequently survive when leading bilingual text does not.
 for(const m of text.matchAll(/(?:\b(?:father|mother|guardian)(?:['’]s)?(?:[ \t]+name)?|\b[SDWC]\/O)[ \t]*[:=|]?[ \t]+([A-Z][A-Za-z.'’ \t-]{2,64})/gi)){
  const value=m[1].trimEnd();
  if(!/^(?:name|signature)$/i.test(value))push('PERSON_NAME_REVIEW',value,m.index!+m[0].lastIndexOf(m[1]));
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
