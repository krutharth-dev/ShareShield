import type {Candidate} from './detection.ts';
/** Recognise explicitly labelled personal fields without consuming nearby headings. */
export function detectPersonalFields(text:string):Candidate[]{
 const found:Candidate[]=[];
 let offset=0,residential=false;
 for(const line of text.split('\n')){
  if(/^[ \t]*(?:\d+[.)][ \t]*)?(?:residential information|residential address|student accommodation information)[ \t]*$/i.test(line))residential=true;
  else if(/^[ \t]*\d+[.)][ \t]+/.test(line))residential=false;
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
