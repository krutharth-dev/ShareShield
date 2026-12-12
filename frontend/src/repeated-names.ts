import type {Candidate} from './detection.ts';
import type {SourceToken} from './source-localization.ts';

type NameIndex=Map<string,Set<string>>;
const nameCategories=new Set(['PERSON_NAME_REVIEW','PATIENT_NAME_REVIEW','EMERGENCY_CONTACT_REVIEW']);

export function indexLabelledNames(findings:readonly {id:string;category:string}[],values:ReadonlyMap<string,string>):NameIndex{
 const index:NameIndex=new Map();
 for(const finding of findings){
  if(!nameCategories.has(finding.category))continue;
  const name=values.get(finding.id)?.trim().replace(/[ \t]+/g,' ').toLowerCase();
  if(!name||!/^\p{L}[\p{L}\p{M}'’-]*(?: \p{L}[\p{L}\p{M}'’-]*){1,5}$/u.test(name))continue;
  const first=name.split(' ')[0];
  if(!index.has(first))index.set(first,new Set());
  index.get(first)!.add(name);
 }
 return index;
}

/** Offer each exact, same-line OCR occurrence for review. Never infer a name from a partial match. */
export function repeatedNameCandidates(index:NameIndex,text:string,tokens:readonly SourceToken[]):Candidate[]{
 const found:Candidate[]=[];
 for(let i=0;i<tokens.length;i++){
  const first=tokens[i],names=index.get(first.text.toLowerCase());
  if(!names)continue;
  for(let j=i+1;j<Math.min(i+6,tokens.length);j++){
   const token=tokens[j];
   if(!/^[ \t]+$/.test(text.slice(tokens[j-1].end,token.start)))break;
   const end=token.end-token.text.match(/[.,;:!?)]*$/)![0].length;
   const value=text.slice(first.start,end);
   if(!names.has(value.toLowerCase().replace(/[ \t]+/g,' ')))continue;
   found.push({maskEvidence:'repeated-name',category:'PERSON_NAME_REVIEW',start:first.start,end,value,risk:'HIGH',detection_confidence:.55,
    reason:'Matches a complete name from a labelled field in this document. Review this occurrence separately.'});
  }
 }
 return found;
}
