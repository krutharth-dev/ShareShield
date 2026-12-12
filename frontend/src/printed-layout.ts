import type {SourceBox as Box,SourceToken} from './source-localization.ts';

type Pass={text:string;tokens:SourceToken[]};
// Full-page OCR can interleave a neighbouring card or its heading into
// an address. Keep each card's independent regional OCR and all direct IDs.
export function boundCardBlock<T extends {category:string;start:number;end:number;value:string}>(hit:T,pass:Pass,cards:Box[]):T{
 if(hit.category!=='PERSONAL_DETAILS_BLOCK'||cards.length<2)return hit;
 const words=pass.tokens.filter(t=>t.start>=hit.start&&t.end<=hit.end);
 const cardOf=(b:Box)=>cards.find(r=>b.x+b.width/2>=r.x&&b.x+b.width/2<=r.x+r.width&&b.y+b.height/2>=r.y&&b.y+b.height/2<=r.y+r.height);
 const card=words.length&&cardOf(words[0].box);
 if(!card)return hit;
 const other=words.find(t=>cardOf(t.box)!==card);
 if(!other)return hit;
 const value=pass.text.slice(hit.start,other.start).trimEnd();
 return {...hit,value,end:hit.start+value.length};
}

const intersects=(a:Box,b:Box)=>a.x<b.x+b.width&&a.x+a.width>b.x&&a.y<b.y+b.height&&a.y+a.height>b.y;
const within=(a:Box,b:Box)=>a.x>=b.x-3&&a.y>=b.y-3&&a.x+a.width<=b.x+b.width+3&&a.y+a.height<=b.y+b.height+3;
const marks=/\b(?:statement of marks|certificate of secondary education)\b/i;
const subject=/^(?:subjects?|english|kannada|hindi|literature|history|geography|civics|mathematics|science|physics|chemistry|biology|commercial|applications|assessment|grade|total|percentage|marks)$/i;

// Only the generic ink fallback is filtered. A detected ID, name, handwriting
// outside the table, etc. keeps its own finding regardless of this heuristic.
export function marksLayout(passes:Pass[]){
 const none=(_box:Box)=>false;
 if(!passes.some(p=>marks.test(p.text)))return {table: none,signature:none};
 const words=passes.flatMap(p=>p.tokens).filter(t=>(t.confidence??0)>=.7);
 const labels=words.filter(t=>subject.test(t.text));
 const header=labels.find(t=>/^subjects?$/i.test(t.text))?.box;
 const score=header&&labels.find(t=>/^marks$/i.test(t.text)&&t.box.x>header.x+header.width&&
  Math.abs(t.box.y-header.y)<header.height)?.box;
 const footer=score&&labels.find(t=>/^(?:grade|assessment)$/i.test(t.text)&&t.box.y>score.y+score.height*4)?.box;
 const sign=words.filter(t=>/^executive$/i.test(t.text)).map(t=>t.box);
 const signature=(b:Box)=>sign.some(label=>b.y+b.height<=label.y+3&&b.y+b.height>=label.y-label.height&&
  b.height>label.height*2&&b.height<label.height*8&&b.x<=label.x+label.width&&b.x+b.width>label.x+label.width/2);
 if(!header||!score||!footer)return {table:none,signature};
 const h=header.height;
 const table=(b:Box)=>{
  if(b.y<header.y-h||b.y+b.height>footer.y+2*h||b.x>score.x+score.width||b.height>h*6)return false;
  if(words.some(t=>intersects(t.box,b)&&/@|[0-9೦-೯०-९]{4,}|(?:name|phone|email|address|birth|signature|student|roll|aadhaar)/i.test(t.text)))return false;
  if(labels.some(t=>intersects(b,t.box)))return true;
  // Small isolated rule fragments or second line of a multi-line header.
  return (b.width<h&&labels.some(t=>Math.abs(t.box.y-b.y)<2*h&&Math.abs(t.box.x-b.x)<5*h))||
    (b.y<header.y+2*h&&labels.some(t=>/^total$/i.test(t.text)&&Math.abs(t.box.x-b.x)<2*h));
 };
 return {table,signature};
}

type Field={id:string;category:string;boxes:Box[];maskEvidence?:'marks-field'|'repeated-name'|'labelled-id'|'card-detail'|'repeated-date';recognition_source?:string;validation?:{status:string};ocr_confidence?:number};
const dateKey=(value?:string)=>value?.trim().replace(/[./-]/g,'-');

// A duplicate date may be AI-only or weakly read. Require an independently
// labelled, validated copy before preselecting it as a protective mask.
export function markCardDetails(fields:Field[],cards:Box[],values:ReadonlyMap<string,string>){
 const dates=fields.filter(f=>f.category==='DATE_OF_BIRTH'&&f.validation?.status==='passed'&&
  f.recognition_source!=='trained_ai'&&f.boxes.length&&(f.ocr_confidence??1)>=.8);
 const ids=fields.filter(f=>/^(?:ENROLMENT_NUMBER|AADHAAR_CANDIDATE|PAN_CANDIDATE|VOTER_ID|DRIVING_LICENCE_NUMBER)$/.test(f.category)&&f.boxes.length);
 for(const f of fields){
  if(!f.boxes.length)continue;
  const date=dateKey(values.get(f.id));
  if(f.category==='DATE_OF_BIRTH'&&date&&dates.some(d=>d.id!==f.id&&dateKey(values.get(d.id))===date)&&f.validation?.status==='passed'&&f.boxes.length===1){
   f.maskEvidence='repeated-date';continue;
  }
  if(!/^(?:PERSONAL_DETAILS_BLOCK|ADDRESS_BLOCK_REVIEW|ADDRESSEE_REVIEW|PERSON_NAME_REVIEW)$/.test(f.category))continue;
  const card=cards.find(c=>f.boxes.every(b=>within(b,c))&&ids.some(id=>id.boxes.every(b=>within(b,c))));
  if(!card||f.boxes.length>60||f.boxes.some(b=>b.height>card.height*.14||b.width>card.width*.8))continue;
  const top=Math.min(...f.boxes.map(b=>b.y)),bottom=Math.max(...f.boxes.map(b=>b.y+b.height));
  if(top<card.y+card.height*.15||bottom-top>card.height*.35)continue;
  f.maskEvidence='card-detail';
 }
}
