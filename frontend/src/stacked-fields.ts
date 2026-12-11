import type {Candidate} from './detection.ts';
/** ID cards often print the label above its value, with bilingual prefixes. */
export function detectStackedFields(text:string):Candidate[]{
 const result:Candidate[]=[],lines=text.split('\n');let offset=0;
 const nameLabel=/^[\p{Script=Devanagari}\p{Script=Kannada}\p{M}\s/]*(?:(?:father|mother|guardian|parent)(?:['’]s)?[ \t]+)?(?:full[ \t]+)?name[ \t]*[:=-]?[ \t]*$/iu;
 const dobLabel=/^[\p{Script=Devanagari}\p{Script=Kannada}\p{M}\s/]*(?:date[ \t]+of[ \t]+birth|d\.?o\.?b\.?)[ \t]*[:=-]?[ \t]*$/iu;
 for(let i=0;i<lines.length;i++){
  const line=lines[i],name=nameLabel.test(line),dob=dobLabel.test(line);
  if((name||dob)&&i+1<lines.length){
   let cursor=offset+line.length+1;
   for(let j=i+1;j<Math.min(lines.length,i+(name?3:2));j++){
    const next=lines[j],value=next.trim();
    const valid=dob?/^[0-9]{1,4}[/.\-][0-9]{1,2}[/.\-][0-9]{1,4}$/.test(value):/^[A-Z][A-Za-z.'’ -]{2,64}$/.test(value)&&!nameLabel.test(value)&&!dobLabel.test(value)&&!/(?:government|department|signature|valid|income tax|republic|nationality)/i.test(value);
    if(!valid||j>i+1&&value!==value.toUpperCase())break;
    const start=cursor+next.indexOf(value);
    result.push({category:dob?'DATE_OF_BIRTH':'PERSON_NAME_REVIEW',value,start,end:start+value.length,risk:'HIGH',detection_confidence:.65,reason:'Value beneath a printed identity label; verify the original card.'});
    cursor+=next.length+1;
   }
  }
  offset+=line.length+1;
 }
 return result;
}
