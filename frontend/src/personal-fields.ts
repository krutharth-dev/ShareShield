import type {Candidate} from './detection.ts';
/** Recognise explicitly labelled personal fields without consuming nearby headings. */
export function detectPersonalFields(text:string):Candidate[]{
 const found:Candidate[]=[];
 let offset=0,residential=false;
 for(const line of text.split('\n')){
  if(/^[ \t]*(?:\d+[.)][ \t]*)?(?:residential information|residential address|student accommodation information)[ \t]*$/i.test(line))residential=true;
  else if(/^[ \t]*\d+[.)][ \t]+/.test(line))residential=false;
  // Require the whole value on a labelled line. A generic price or a
  // number embedded in the description of a scholarship is not personal.
  const amount=line.match(/^[ \t]*(?:(?:annual[ \t]+|monthly[ \t]+)?(?:family|household|personal)[ \t]+income|scholarship[ \t]+amount|outstanding[ \t]+fees?|ವಾರ್ಷಿಕ[ \t]+ಕುಟುಂಬ(?:ದ)?[ \t]+ಆದಾಯ)[ \t]*[:=][ \t]*((?:(?:₹|rs\.?|inr)[ \t]*)?[0-9೦-೯०-९]+(?:,[0-9೦-೯०-९]{2,3})*(?:\.[0-9೦-೯०-९]{1,2})?)[ \t]*$/iu);
  const reference=line.match(/^[ \t]*(?:(?:fee[ \t]+)?payment|transaction)[ \t]+(?:reference|ref\.?|id)(?:[ \t]+(?:no\.?|number|id))?[ \t]*[:=][ \t]*([A-Z0-9][A-Z0-9_/-]{4,63})[ \t]*$/i);
  const field=amount??reference;
  if(field&&(amount||/\d/.test(field[1]))){
   const value=field[1],start=offset+line.lastIndexOf(value);
   found.push({category:amount?'PERSONAL_FINANCIAL_AMOUNT':'PAYMENT_REFERENCE',value,start,end:start+value.length,
    risk:'HIGH',detection_confidence:.9,reason:'Explicit personal financial field. Confirm the value before sharing.'});
  }
  const name=line.match(/^[ \t]*(?:emergency[ \t]+contact[ \t]+person|warden(?:['’]s)?[ \t]+name)[ \t]*[:=][ \t]*/i);
  const address=line.match(/^[ \t]*(?:(?:house|home|room)[ \t]+(?:number|no\.?)|hostel[ \t]+name|locality|street(?:[ \t]+address)?)[ \t]*[:=][ \t]*/i)??(residential?line.match(/^[ \t]*(?:city|district|state|country|pin[ \t]+code)[ \t]*[:=][ \t]*/i):null);
  const label=name??address;
  if(label){
   const value=line.slice(label[0].length).trimEnd();
   if(value&&!/^(?:\[REDACTED\][ \t]*)+$/i.test(value)){
    const start=offset+label[0].length;
    found.push({category:name?'PERSON_NAME_REVIEW':'ADDRESS_REVIEW',value,start,end:start+value.length,risk:'HIGH',detection_confidence:.65,reason:name?'Explicitly labelled contact person; verify the source.':'Labelled residential or accommodation detail; review the complete address.'});
   }
  }
  offset+=line.length+1;
 }
 return found;
}
