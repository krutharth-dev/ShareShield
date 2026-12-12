import {detect,type Candidate} from './detection.ts';
import {normalizeDigits} from './identifier-validation.ts';
import {explainCandidate} from './finding-explanation.ts';
import {locateSourceSpan,type SourceToken} from './source-localization.ts';

const key=(value:string)=>normalizeDigits(value).replace(/[\s.-]/g,'');

// On a detachable card OCR can read the VID label below the number as
// two digits and a colon. The general detector rightly rejects numeric
// continuations. Recover only a separate, corroborated row in this scan.
export function repeatedCardNumbers(text:string,tokens:readonly SourceToken[],hits:readonly Candidate[]):Candidate[]{
 const known=new Set(hits.filter(hit=>hit.category==='AADHAAR_CANDIDATE'&&
  hit.validation?.status==='passed'&&!hit.classification_conflict&&hit.recognition_source!=='trained_ai'&&
  (locateSourceSpan(hit,tokens).confidence??0)>=.7).map(hit=>key(hit.value)));
 if(!known.size)return [];
 const recovered:Candidate[]=[];
 const row=/^([ \t]*)([0-9೦-೯०-९]{4}[ \t]+[0-9೦-೯०-९]{4}[ \t]+[0-9೦-೯०-९]{4})[ \t]*\r?\n[ \t]*([0-9೦-೯०-९]{1,3})[ \t]*[:：]/gmu;
 for(const m of text.matchAll(row)){
  const value=m[2],start=m.index!+m[1].length,end=start+value.length;
  if(!known.has(key(value))||hits.some(h=>h.start<end&&h.end>start))continue;
  // Keep the ordinary checks for preceding digits and other field labels.
  const preceding=text.slice(0,m.index).trimEnd().split('\n').at(-1)??'';
  if(/\b(?:VID|BID|virtual\s+id|account|bank|invoice|MRN|USN|student\s+id)\b|ಖಾತೆ|ವಿಐಡಿ|ಬಿಐಡಿ|खाता/iu.test(preceding))continue;
  const context=preceding+'\n'+value;
  const hit=detect(context).find(c=>c.category==='AADHAAR_CANDIDATE'&&c.end===context.length&&
   c.value===value&&c.validation?.status==='passed');
  if(!hit)continue;
  const {boxes,confidence}=locateSourceSpan({start,end,value},tokens);
  if(boxes.length!==3||(confidence??0)<.7)continue;
  const [first]=boxes;
  if(boxes.some((b,i)=>Math.abs(b.y-first.y)>.3*first.height||Math.abs(b.height-first.height)>.4*first.height||
   i>0&&(b.x<boxes[i-1].x+boxes[i-1].width||b.x-boxes[i-1].x-boxes[i-1].width>first.height*2)))continue;
  const label=tokens.find(t=>t.start===m.index!+m[0].lastIndexOf(m[3]));
  if(!label||label.box.y<Math.max(...boxes.map(b=>b.y+b.height)))continue;
  recovered.push(explainCandidate({...hit,start,end,recognition_source:'deterministic',
   reason:'A separate printed row matches a checksum-validated Aadhaar on this card.'},text));
 }
 return recovered;
}
