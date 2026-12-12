/**
 * Merge repeated observations of ONE physical identifier, not identical
 * values in different source locations. Uncertain ink and broad Kannada
 * context review are not suppressed by this numerical de-duplication.
 */
export type Located={classification_conflict?:{suggested_category:string;model_version:string};recognition_source?:string;id:string;page:number;category:string;boxes:{x:number;y:number;width:number;height:number}[];
 detection_confidence:number;ocr_confidence?:number;reason:string;validation?:{status:string;method:string;detail:string}};
const group=(s:string)=>{
 if(s==='AADHAAR_NUMBER_REGION_REVIEW')return 'fallback';
 if(s==='AADHAAR_VIRTUAL_ID'||s==='VIRTUAL_ID')return 'virtual-id';
 if(s.startsWith('AADHAAR'))return 'aadhaar';
 if(s==='INDIAN_MOBILE'||s==='MOBILE_NUMBER')return 'mobile';
 if(s.startsWith('BANK_ACCOUNT'))return 'bank-account';
 if(s.startsWith('PAN_'))return 'pan';
 if(s==='EMAIL')return 'email';
 if(s==='ENROLMENT_NUMBER'||s==='VOTER_ID')return s;
 return null;
};
export function supportsInlineMatch(category:string){
 const family=group(category);
 return family==='aadhaar'||family==='bank-account'||family==='pan'||family==='mobile'||family==='virtual-id'||
  ['KANNADA_PERSONAL_DETAIL_REVIEW','ADDRESS_REVIEW','POSTAL_CODE_REVIEW','IFSC','ACADEMIC_ADMISSION_ID'].includes(category);
}
const digits=(s:string)=>[...s].map(ch=>{
 const c=ch.codePointAt(0)!;return c>=0xce6&&c<=0xcef?String(c-0xce6):c>=0x966&&c<=0x96f?String(c-0x966):ch;
}).join('').replace(/[\s.\-:_/]+/g,'').toLowerCase();
// Require mutual coverage of the complete observation, not a shared word.
// A common token in two addresses/IDs must not erase a physical occurrence.
type Region=Located['boxes'][number];
function unionArea(boxes:Region[]){
 const xs=[...new Set(boxes.flatMap(b=>[b.x,b.x+b.width]))].sort((a,b)=>a-b);let area=0;
 for(let i=1;i<xs.length;i++){
  const intervals=boxes.filter(b=>b.x<xs[i]&&b.x+b.width>xs[i-1]).map(b=>[b.y,b.y+b.height]).sort((a,b)=>a[0]-b[0]);
  let start=0,end=0,height=0;
  for(const [a,b] of intervals){if(a>end){height+=end-start;start=a;end=b;}else end=Math.max(end,b);}
  area+=(xs[i]-xs[i-1])*(height+end-start);
 }
 return area;
}
function sameLocation(a:Region[],b:Region[],threshold:number){
 if(!a.length||!b.length)return false;
 const intersections:Region[]=[];
 for(const x of a)for(const y of b){
  const left=Math.max(x.x,y.x),top=Math.max(x.y,y.y);
  const width=Math.min(x.x+x.width,y.x+y.width)-left,height=Math.min(x.y+x.height,y.y+y.height)-top;
  if(width>0&&height>0)intersections.push({x:left,y:top,width,height});
 }
 const overlap=unionArea(intersections);
 return overlap/unionArea(a)>threshold&&overlap/unionArea(b)>threshold;
}
/** Native PDF font metrics include whitespace above/below the actual glyphs.
 * Match one exact native field to a contained OCR line without lowering the
 * overlap threshold for arbitrary OCR observations or multiline fields.
 */
function matchingNativeLine(a:Located,b:Located):Region[]|null{
 if((a.ocr_confidence===undefined)===(b.ocr_confidence===undefined))return null;
 const native=a.ocr_confidence===undefined?a:b,ocr=native===a?b:a;
 if(native.boxes.length!==1||!ocr.boxes.length)return null;
 const n=native.boxes[0],boxes=ocr.boxes;
 if(![n,...boxes].every(r=>Object.values(r).every(Number.isFinite)&&r.width>0&&r.height>0))return null;
 const left=Math.min(...boxes.map(r=>r.x)),right=Math.max(...boxes.map(r=>r.x+r.width));
 const top=Math.min(...boxes.map(r=>r.y)),bottom=Math.max(...boxes.map(r=>r.y+r.height));
 const pad=Math.max(2,n.height*.05);
 if(left<n.x-pad||right>n.x+n.width+pad||top<n.y-pad||bottom>n.y+n.height+pad)return null;
 if(right-left<n.width*.9||bottom-top<n.height*.4)return null;
 if(Math.abs((top+bottom)/2-(n.y+n.height/2))>n.height*.2)return null;
 // Every OCR word must belong to the same physical line.
 if(boxes.some(r=>Math.abs(r.y+r.height/2-(top+bottom)/2)>n.height*.2))return null;
 return native.boxes;
}
function bounds(boxes:Region[]){
 const x=Math.min(...boxes.map(b=>b.x)),y=Math.min(...boxes.map(b=>b.y));
 return {x,y,width:Math.max(...boxes.map(b=>b.x+b.width))-x,height:Math.max(...boxes.map(b=>b.y+b.height))-y};
}

// A weak OCR pass can join unrelated columns or mistake a horizontal rule
// for most of the digits. A checksum alone cannot establish a physical field.
function suspectGeometry(f:Located){
 if((f.ocr_confidence??1)>=.7||f.boxes.length<2)return false;
 const words=[...f.boxes].sort((a,b)=>a.x-b.x);
 const height=Math.min(...words.map(b=>b.height));
 return words.some((b,i)=>b.height>height*4||i>0&&b.x-(words[i-1].x+words[i-1].width)>height*3);
}

function insideLine(line:Region,words:Region[]){
 const field=bounds(words);
 return field.x>=line.x-2&&field.x+field.width<=line.x+line.width+2&&
  field.y>=line.y-2&&field.y+field.height<=line.y+line.height+2&&
  field.height>=line.height*.4&&Math.abs(field.y+field.height/2-line.y-line.height/2)<=line.height*.25;
}

function sameDamagedLine(weak:Region[],strong:Region[]){
 const a=bounds(weak),b=bounds(strong);
 const overlap=Math.min(a.x+a.width,b.x+b.width)-Math.max(a.x,b.x);
 return overlap>=.8*Math.max(a.width,b.width)&&Math.abs(a.y+a.height/2-b.y-b.height/2)<=b.height*.4&&
  strong.every(word=>word.y>=a.y-2&&word.y+word.height<=a.y+a.height+2);
}

// An enlarged OCR tile can end halfway through a PDF identifier. A prefix
// counts only once when both the characters and their physical extent match
// one precise native field. Never infer a missing suffix from text alone.
function croppedReading(ocr:Located,native:Located,values:ReadonlyMap<string,string>,edge?:number){
 if(ocr.page!==native.page||!ocr.boxes.length||ocr.ocr_confidence===undefined||
    ocr.classification_conflict||ocr.recognition_source==='trained_ai')return false;
 const aadhaar=ocr.category==='AADHAAR_OCR_REVIEW'&&native.category==='AADHAAR_CANDIDATE';
 const student=ocr.category==='STUDENT_OR_EMPLOYEE_ID';
 if(!aadhaar&&!(native.category===ocr.category&&(student||ocr.category==='BANK_ACCOUNT_CANDIDATE')))return false;
 const full=digits(values.get(native.id)??''),prefix=digits(values.get(ocr.id)??'');
 if(prefix.length<(student?4:6))return false;
 if(!student&&(!/^\d+$/.test(full)||prefix.length>=full.length))return false;
 if(aadhaar&&full.length!==12)return false;
 const line=native.boxes[0],part=bounds(ocr.boxes);
 if(!insideLine(line,ocr.boxes)||Math.abs(part.x-line.x)>Math.max(2,line.width*.035))return false;
 if(ocr.boxes.some(b=>Math.abs(b.y+b.height/2-part.y-part.height/2)>line.height*.2))return false;
 if(full.startsWith(prefix))return Math.abs(part.width/line.width-prefix.length/full.length)<.08;
 // A tile cutting through a glyph may turn that last sliver into a '1'.
 // Ignore only that glyph, never a disagreement within the visible prefix.
 return aadhaar&&edge!==undefined&&Math.abs(part.x+part.width-edge)<=2&&edge<line.x+line.width&&
  prefix.length>=7&&full.startsWith(prefix.slice(0,-1))&&Math.abs(part.width/line.width-(prefix.length-1)/full.length)<.08;
}

export function consolidateLocated<T extends Located>(candidates:readonly T[],values:ReadonlyMap<string,string>,nativeLines:ReadonlyMap<string,Region>=new Map(),cropEdges:ReadonlyMap<string,number>=new Map()){
 const kept:T[]=[],removed:string[]=[];let disagreements=0;
 const nativeFields=candidates.filter(f=>f.ocr_confidence===undefined&&f.boxes.length===1&&
  f.detection_confidence>=.75&&!f.classification_conflict&&f.recognition_source!=='trained_ai'&&
  /^(AADHAAR_CANDIDATE|BANK_ACCOUNT_CANDIDATE|STUDENT_OR_EMPLOYEE_ID)$/.test(f.category));
 for(const candidate of [...candidates].sort((a,b)=>Number(a.recognition_source==='trained_ai')-Number(b.recognition_source==='trained_ai'))){
  if(candidate.ocr_confidence!==undefined&&nativeFields.filter(field=>croppedReading(candidate,field,values,cropEdges.get(candidate.id))).length===1){
   removed.push(candidate.id);continue;
  }
  const family=group(candidate.category);
  // Dedupe repeated *identical* textual observations at the same pixels only.
  // Preserve different Kannada address blocks and all uncertain/unreadable regions.
  if(!family&&candidate.boxes.length&&!/^(UNREADABLE|HANDWRITING|FACE|QR_CODE)/.test(candidate.category)){
   const value=values.get(candidate.id)?.trim().normalize('NFKC');
   // On some PDFs the OCR engine reads the rupee glyph as a leading
   // digit. Prefer an enclosing native amount only when every subsequent
   // character (including decimal/group separators) and the location agree.
   if(candidate.category==='PERSONAL_FINANCIAL_AMOUNT'&&candidate.ocr_confidence!==undefined&&
      !candidate.classification_conflict&&value&&/^\d\d/.test(value)){
    const native=kept.filter(f=>f.page===candidate.page&&f.category===candidate.category&&
     f.ocr_confidence===undefined&&values.get(f.id)?.trim()==='₹'+value.slice(1)&&
     matchingNativeLine(f,candidate)!==null);
    if(native.length===1){removed.push(candidate.id);continue;}
   }
   const duplicate=value?kept.find(existing=>existing.page===candidate.page&&existing.category===candidate.category&&
    values.get(existing.id)?.trim().normalize('NFKC')===value&&
    (sameLocation(existing.boxes,candidate.boxes,.85)||
     ['ACADEMIC_ADMISSION_ID','PAYMENT_REFERENCE','PERSONAL_FINANCIAL_AMOUNT'].includes(candidate.category)&&
     existing.ocr_confidence===undefined&&matchingNativeLine(existing,candidate)!==null)):undefined;
   if(duplicate){duplicate.classification_conflict??=candidate.classification_conflict;removed.push(candidate.id);continue;}
  }
  if(!family||!candidate.boxes.length){kept.push(candidate);continue;}
  const identicalValue=(existing:T)=>{
   const value=digits(values.get(existing.id)??'');return value!==''&&value===digits(values.get(candidate.id)??'');
  };
  // Card number lines can have different ascender heights across OCR scales.
  // Retain the union when both the digits and the horizontal limits agree.
  if((family==='ENROLMENT_NUMBER'||family==='VOTER_ID')&&candidate.boxes.length===1){
   const match=kept.find(f=>f.page===candidate.page&&f.category===candidate.category&&f.boxes.length===1&&
    identicalValue(f)&&sameLocation(f.boxes,candidate.boxes,.55)&&
    Math.abs(f.boxes[0].x-candidate.boxes[0].x)<=candidate.boxes[0].width*.08);
   if(match){
    match.boxes=[bounds([...match.boxes,...candidate.boxes])];
    match.classification_conflict??=candidate.classification_conflict;
    removed.push(candidate.id);continue;
   }
  }
  const index=kept.findIndex(existing=>existing.page===candidate.page&&group(existing.category)===family&&
   (sameLocation(existing.boxes,candidate.boxes,.65)||supportsInlineMatch(candidate.category)&&identicalValue(existing)&&matchingNativeLine(existing,candidate)!==null));
  if(index<0){kept.push(candidate);continue;}
  const old=kept[index];old.classification_conflict??=candidate.classification_conflict;
  const oldValue=digits(values.get(old.id)??''),incoming=digits(values.get(candidate.id)??'');
  const same=family==='fallback'||(oldValue!==''&&oldValue===incoming);
  const nativeLine=supportsInlineMatch(candidate.category)&&same?matchingNativeLine(old,candidate):null;
  if(nativeLine){
   // Retain the complete, exact native field region; never shrink its mask to
   // OCR glyph estimates or turn a lower-confidence review into auto-approval.
   old.boxes=nativeLine;
   old.detection_confidence=Math.min(old.detection_confidence,candidate.detection_confidence);
   // Keep native provenance (undefined OCR score) for later OCR-pass merging.
   old.ocr_confidence=undefined;
   removed.push(candidate.id);continue;
  }
  if(!same&&family!=='aadhaar'){
   for(const reading of [old,candidate]){
    reading.detection_confidence=Math.min(reading.detection_confidence,.4);
    reading.validation={status:'not_checked',method:'OCR observation consistency',
     detail:'Overlapping readings disagree. Compare the complete field with the original; a format check on either reading cannot resolve the disagreement.'};
   }
   disagreements++;
   kept.push(candidate);continue;
  }
  if(!same&&family==='aadhaar'){
   old.category='AADHAAR_OCR_REVIEW';
   old.detection_confidence=Math.min(old.detection_confidence,.4);
   old.validation={status:'failed',method:'OCR observation consistency',detail:'Overlapping observations disagree; checksum results for individual readings do not confirm the source.'};
   old.reason='Overlapping Aadhaar-like OCR readings disagree. Manually verify the original pixels; no reading is confirmed.';
   disagreements++;
  }else if(family!=='fallback'&&candidate.category===old.category&&
   (candidate.ocr_confidence??candidate.detection_confidence)>(old.ocr_confidence??old.detection_confidence)){
   // Preserve original finding ID and its selected value; only improve location
   // from a stronger observation of the SAME normalized identifier.
   old.boxes=candidate.boxes;
   old.ocr_confidence=candidate.ocr_confidence;
   old.detection_confidence=Math.max(old.detection_confidence,candidate.detection_confidence);
  }
  removed.push(candidate.id);
 }
 // Reconcile only after normal OCR passes have converged. Never match by
 // value alone: require one reliable location and a one-to-one association.
 const anchors=kept.filter(f=>supportsInlineMatch(f.category)&&f.boxes.length&&(f.ocr_confidence??0)>=.7);
 const matches=new Map<T,T[]>();
 for(const f of kept){
  if(!supportsInlineMatch(f.category))continue;
  const line=nativeLines.get(f.id),damaged=group(f.category)==='aadhaar'&&suspectGeometry(f);
  if(!line&&!damaged)continue;
  const value=digits(values.get(f.id)??'');
  if(!value||group(f.category)==='aadhaar'&&!/^\d{12}$/.test(value))continue;
  const hits=anchors.filter(a=>a.page===f.page&&a.category===f.category&&
   digits(values.get(a.id)??'')===value&&(line?insideLine(line,a.boxes):sameDamagedLine(f.boxes,a.boxes)));
  if(hits.length===1){
   const anchor=hits[0];
   matches.set(anchor,[...(matches.get(anchor)??[]),f]);
  }else if(damaged){
   f.category='FORM_IDENTIFIER_REVIEW';
   f.reason='Unreliable spacing or size between OCR words. Check the original fields separately.';
   f.validation={status:'not_checked',method:'OCR word layout',detail:'The words may belong to different fields.'};
   f.detection_confidence=Math.min(f.detection_confidence,.4);
  }
 }
 const duplicates=new Set<T>();
 for(const [anchor,observations] of matches){
  const inline=observations.filter(f=>nativeLines.has(f.id));
  for(const f of observations){
   if(nativeLines.has(f.id)&&inline.length!==1)continue;
   anchor.classification_conflict??=f.classification_conflict;
   anchor.detection_confidence=Math.min(anchor.detection_confidence,f.detection_confidence);
   duplicates.add(f);removed.push(f.id);
  }
 }
 return {findings:kept.filter(f=>!duplicates.has(f)),removedIds:removed,disagreements};
}
