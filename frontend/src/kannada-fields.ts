import type {Candidate} from './detection.ts';
const label=/^[ \t]*(?:(?:ಪೂರ್ಣ|ವಿದ್ಯಾರ್ಥಿ(?:ಯ)?|ರೋಗಿಯ|ತಂದೆಯ?|ತಾಯಿಯ?|ಪತಿಯ?)[ \t]*)?(ಹೆಸರು|ವಿಳಾಸ|ವಾಸಸ್ಥಳ)(?=[ \t:：=–-]|$)[ \t]*[:：=–-]?[ \t]*/u;
const newField=/^[ \t]*(?:(?:ಪೂರ್ಣ|ವಿದ್ಯಾರ್ಥಿ(?:ಯ)?|ರೋಗಿಯ|ತಂದೆಯ?|ತಾಯಿಯ?|ಪತಿಯ?)[ \t]*)?(?:ಹೆಸರು|ವಿಳಾಸ|ವಾಸಸ್ಥಳ|ದಿನಾಂಕ|ಜನ್ಮ|ಹುಟ್ಟಿದ|ಮೊಬೈಲ್|ದೂರವಾಣಿ|ವಯಸ್ಸು|ಲಿಂಗ|ಖಾತೆ|ಸಹಿ)(?=[ \t:：=–-]|$)|^[ \t]*[\p{L}][\p{L} _/-]{0,50}[:：=]/u;
/** Missing punctuation and wrapped fields are review candidates, never identity validation. */
export function detectKannadaFields(text:string):Candidate[]{
 const result:Candidate[]=[],lines=text.split('\n');let offset=0;
 const add=(start:number,end:number,address:boolean)=>{
  const value=text.slice(start,end).trimEnd();
  if(!value||/^(?:\[REDACTED\]\s*)+$/i.test(value)||!/[\u0c80-\u0cff]/u.test(value))return;
  result.push({category:address?'KANNADA_ADDRESS_REVIEW':'KANNADA_PERSONAL_DETAIL_REVIEW',value,start,end:start+value.length,risk:'HIGH',detection_confidence:.65,reason:'Kannada labelled or wrapped personal field; verify the complete source region.'});
 };
 for(let i=0;i<lines.length;i++){
  const line=lines[i],m=line.match(label);
  if(m){
   const address=m[1]!=='ಹೆಸರು';
   const rest=line.slice(m[0].length);
   if(rest.trim())add(offset+m[0].length,offset+line.length,address);
   let cursor=offset+line.length+1;
   const maximum=address?6:rest.trim()?0:1;
   for(let j=i+1;j<Math.min(lines.length,i+1+maximum);j++){
    const next=lines[j];
    if(!next.trim()||newField.test(next)||next.length>120)break;
    add(cursor+next.search(/\S/u),cursor+next.length,address);
    cursor+=next.length+1;
   }
  }
  offset+=line.length+1;
 }
 return result;
}
