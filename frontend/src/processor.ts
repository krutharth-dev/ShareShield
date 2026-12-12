import {embeddedOcrRegions} from './pdf-image-regions';
import {ocrValidation} from './ocr-validation';
import {approvedRegions,outputDimensions,inspectMaskPixels,maskAwareOcrText,checkPixelBudget} from './export-security';
import {boundCardBlock,markCardDetails,marksLayout} from './printed-layout';
import {cardVisuals,codeReference,portraitDetails} from './card-visuals';
import {repeatedVirtualRows,repeatedCardNumbers} from './repeated-aadhaar';
import {indexLabelledNames,repeatedNameCandidates} from './repeated-names';
import {selectedValueRemains} from './residual-values';
import {abortable} from './cancellation';
import {shouldUpscaleOcr,upscaleCanvas,planOcrTiles,mapTileBox,type OcrTile} from './ocr-rescue';
import {locateSourceSpan,unscaleBox} from './source-localization';
import {createContextRecognizer} from './context-client';
import {classifyPriority,inferDocumentType,requiresManualReview,type SharingPurpose} from './priority';
import {isVirtualId} from './selection-policy';
import {coverageCheck} from './clearance';
import {getDocument,GlobalWorkerOptions,OPS,type PDFDocumentProxy} from 'pdfjs-dist';
import type {TextItem} from 'pdfjs-dist/types/src/display/api';
import pdfWorker from 'pdfjs-dist/build/pdf.worker.min.mjs?url';
import {PDFDocument,StandardFonts,rgb} from 'pdf-lib';
import {createWorker,PSM,type Worker} from 'tesseract.js';
import {detect,masked,verificationStatus,type Candidate,type Risk} from './detection';
import {consolidateLocated,supportsInlineMatch} from './finding-dedup';
import {findFaces,findQrCodes} from './faces';
import {readDocx,createTextOnlyDocx} from './docx';
import {tightInkRegions,findInkLineBoxes,findUnrecognizedInkLinesAcrossPasses} from './handwriting';
import {qrExportStatus} from './verification-policy';
import {enhanceCanvas} from './preprocessing';
import {redactSelectedSpans,type TextSpan} from './text-redaction';
import {blankPdfTextRegion,pdfTextBoundingBox} from './pdf-text-geometry';
GlobalWorkerOptions.workerSrc=pdfWorker;
export type Box={x:number;y:number;width:number;height:number};
export type Finding={maskEvidence?:Candidate['maskEvidence']|'card-detail'|'repeated-date';classification_conflict?:Candidate['classification_conflict'];recognition_source?:Candidate['recognition_source'];ai_model_version?:string;id:string;category:string;risk:Risk;detection_confidence:number;ocr_confidence?:number;preview:string;reason:string;validation?:Candidate['validation'];source_context?:string;confidence_meaning?:string;page:number;boxes:Box[]};
export type PageView={url:string;width:number;height:number;pointWidth?:number;pointHeight?:number};
export type Check={name:string;status:'passed'|'failed'|'incomplete';detail:string};
export type ResidualDetail={category:string;page:number;source:'PDF text'|'metadata'|'OCR'|'text export'|'DOCX export'|'face scan'|'QR scan'|'source coverage';review_only?:boolean;selected_categories?:string[]};
export type Report={mask_manifest?:{pages:{width:number;height:number}[];regions:Manual[]};status:'FLAG'|'UNVERIFIED'|'SCOPED_CLEAR';checks:Check[];warnings:string[];scope:string;remaining_count:number;residual_findings:ResidualDetail[];verified_at:string;sha256:string};
export type Analysis={file_id:string;filename:string;kind:string;findings:Finding[];pages:PageView[];warnings:string[];language:string;expires:number};
export type Output={url:string;filename:string;report:Report};
type Token={text:string;start:number;end:number;box:Box;confidence?:number};
type Stored={regionalOcrPages:Map<number,OcrTile[]>;analysis:Analysis;bytes:Uint8Array;values:Map<string,string>;textSpans:Map<string,TextSpan>;text?:string;outputs:string[];visionIncomplete:boolean;multilingualReviewRequired:boolean;ocrReviewRequired:boolean};
const records=new Map<string,Stored>();
const LIMIT=8*1024*1024,PIXELS=12_000_000,TTL=15*60_000;
const nextFrame=()=>new Promise<void>(r=>setTimeout(r,0));
function canvas(w:number,h:number){if(w*h>PIXELS||w<1||h<1)throw Error('Page exceeds the 12-megapixel processing limit.');const c=document.createElement('canvas');c.width=Math.ceil(w);c.height=Math.ceil(h);return c;}
async function blob(c:HTMLCanvasElement){return new Promise<Blob>((resolve,reject)=>c.toBlob(b=>b?resolve(b):reject(Error('Image export failed.')),'image/png'));}
async function render(pdf:PDFDocumentProxy,n:number){
 const page=await pdf.getPage(n);
 // Each page is rendered independently. Adapt the scale instead of rejecting
 // unusually large sheets at the default 2x zoom. Preserve pixel coordinates
 // by using the same viewport for text geometry and redaction.
 const base=page.getViewport({scale:1});
 if(!(base.width>0&&base.height>0&&Number.isFinite(base.width*base.height)))
  throw Error('Invalid PDF page dimensions.');
 const scale=Math.min(2,Math.sqrt((PIXELS*.95)/(base.width*base.height)),16000/base.width,16000/base.height);
 if(scale<=0||!Number.isFinite(scale))throw Error('This page cannot be safely rendered in the browser.');
 const viewport=page.getViewport({scale});
 const c=canvas(viewport.width,viewport.height);
 await page.render({canvas:c,canvasContext:c.getContext('2d')!,viewport}).promise;
 return {page,viewport,c,pointWidth:base.width,pointHeight:base.height};
}
async function openPdf(bytes:Uint8Array){return getDocument({data:bytes.slice(),stopAtErrors:true,useSystemFonts:true}).promise;}
async function ocrWorker(lang:string,progress:(s:string)=>void){return createWorker(lang.includes('+')?lang.split('+'):lang,1,{workerPath:'/ocr/worker.min.js',corePath:'/ocr',langPath:'/ocr',workerBlobURL:false,cacheMethod:'none',logger:m=>{if(m.status)progress(`OCR · ${m.status} ${Math.round((m.progress??0)*100)}%`);}});}
async function ocr(c:HTMLCanvasElement,worker:Worker){const r=await worker.recognize(c,{}, {blocks:true,text:true});const tokens:Token[]=[];let text='';for(const block of r.data.blocks??[])for(const para of block.paragraphs)for(const line of para.lines){for(const w of line.words){const start=text.length;text+=w.text+' ';tokens.push({text:w.text,start,end:start+w.text.length,box:{x:w.bbox.x0,y:w.bbox.y0,width:w.bbox.x1-w.bbox.x0,height:w.bbox.y1-w.bbox.y0},confidence:w.confidence/100});}text+='\n';}return {text:text||r.data.text,tokens,confidence:r.data.confidence/100};}
async function regionalOcr(source:HTMLCanvasElement,worker:Worker,signal?:AbortSignal,tiles=planOcrTiles(source.width,source.height)){
 const passes:(Awaited<ReturnType<typeof ocr>>&{cropRight:number})[]=[];
 for(const tile of tiles){
  signal?.throwIfAborted();
  const crop=canvas(Math.floor(tile.width*tile.scale),Math.floor(tile.height*tile.scale));
  try{
   crop.getContext('2d')!.drawImage(source,tile.x,tile.y,tile.width,tile.height,0,0,crop.width,crop.height);
   const pass=await abortable(ocr(crop,worker),signal);
   pass.tokens=pass.tokens.map(t=>({...t,box:mapTileBox(t.box,tile,crop.width,crop.height)}));
   passes.push({...pass,cropRight:tile.x+tile.width});
   // Sparse segmentation isolates labels and small values from adjacent card graphics.
   try{
    await worker.setParameters({tessedit_pageseg_mode:PSM.SPARSE_TEXT});
    const sparse=await abortable(ocr(crop,worker),signal);
    sparse.tokens=sparse.tokens.map(t=>({...t,box:mapTileBox(t.box,tile,crop.width,crop.height)}));
    passes.push({...sparse,cropRight:tile.x+tile.width});
   }finally{await worker.setParameters({tessedit_pageseg_mode:PSM.SINGLE_BLOCK});}
  }finally{crop.width=crop.height=0;}
 }
 return passes;
}
function makeFindings(candidates:Candidate[],tokens:Token[],page:number,values:Map<string,string>,textSpans?:Map<string,TextSpan>,nativeLines?:Map<string,Box>){
 return candidates.map(f=>{
   const id=crypto.randomUUID();values.set(id,f.value);textSpans?.set(id,{start:f.start,end:f.end});
   const located=locateSourceSpan(f,tokens),boxes=located.boxes;
   // A whole PDF sentence is not a mask. Use its bounds only as evidence
   // when reconciling a unique inline field with precise OCR word boxes.
   if(nativeLines&&!boxes.length&&supportsInlineMatch(f.category)){
    const value=f.value.trimEnd();
    const parts=tokens.filter(t=>t.end>f.start&&t.start<f.start+value.length);
    const first=parts[0],last=parts.at(-1);
    if(first&&last&&first.start<=f.start&&last.end>=f.start+value.length&&parts.every((t,i)=>!i||
     t.start===parts[i-1].end&&Math.abs(t.box.y-first.box.y)<1&&Math.abs(t.box.x-parts[i-1].box.x-parts[i-1].box.width)<1)){
     const line=parts.map(t=>t.text).join('');
     if(line.indexOf(value)===f.start-first.start&&line.lastIndexOf(value)===f.start-first.start)
      nativeLines.set(id,{...first.box,width:last.box.x+last.box.width-first.box.x});
    }
   }
   const validation=ocrValidation(f.validation,located.confidence);
   return {id,maskEvidence:f.maskEvidence,classification_conflict:f.classification_conflict,recognition_source:f.recognition_source,ai_model_version:f.ai_model_version,category:f.category,risk:f.risk,detection_confidence:f.detection_confidence,
     ocr_confidence:located.confidence,preview:masked(f.value),reason:f.reason,validation,source_context:f.source_context,confidence_meaning:f.confidence_meaning,page,boxes};
 });
}
export function forget(id:string){const s=records.get(id);if(s){s.analysis.pages.forEach(p=>URL.revokeObjectURL(p.url));s.outputs.forEach(u=>URL.revokeObjectURL(u));s.bytes.fill(0);s.values.clear();s.textSpans.clear();records.delete(id);}}
export function clearAll(){for(const id of records.keys())forget(id);}
export async function analyze(file:File,lang='eng',suppliedProgress:(s:string)=>void=()=>{},signal?:AbortSignal):Promise<Analysis>{
 const progress=(message:string)=>{if(!signal?.aborted)suppliedProgress(message);};
 signal?.throwIfAborted();
 if(!['eng','hin','kan','eng+kan','eng+hin+kan'].includes(lang))throw Error('Unsupported OCR language.');
 if(!file.size||file.size>LIMIT)throw Error('Choose a non-empty file up to 8 MB.');
 if(records.size>=10)throw Error('Clear the workspace before adding more than 10 documents.');
 const kind=file.name.split('.').pop()!.toLowerCase();if(!['pdf','png','jpg','jpeg','txt','csv','docx'].includes(kind))throw Error('This format is not supported yet. Use PDF, DOCX, PNG, JPEG, TXT or CSV.');
 const bytes=new Uint8Array(await file.arrayBuffer());const sig=new TextDecoder().decode(bytes.slice(0,8));
 if(kind==='pdf'&&!sig.startsWith('%PDF-'))throw Error('The file signature does not match PDF.');
 if(kind==='png'&&!(bytes[0]===137&&sig.slice(1,4)==='PNG'))throw Error('The file signature does not match PNG.');
 if(['jpg','jpeg'].includes(kind)&&!(bytes[0]===255&&bytes[1]===216&&bytes[2]===255))throw Error('The file signature does not match JPEG.');
 if(kind==='docx'&&!(bytes[0]===80&&bytes[1]===75&&bytes[2]===3&&bytes[3]===4))throw Error('DOCX must be a valid Word ZIP container.');
 const a:Analysis={file_id:crypto.randomUUID(),filename:file.name,kind,findings:[],pages:[],warnings:['Detection can miss sensitive content. Review every page. Names, addresses, QR codes and handwriting require manual review.'],language:lang,expires:Date.now()+TTL};
 const s:Stored={regionalOcrPages:new Map(),analysis:a,bytes,values:new Map(),textSpans:new Map(),outputs:[],visionIncomplete:false,multilingualReviewRequired:false,ocrReviewRequired:false};let worker:Worker|undefined,pdf:PDFDocumentProxy|undefined;
 const recognizer=createContextRecognizer();
 let modelNote=false;
 const recognize=async(text:string)=>{
  const r=await abortable(recognizer.recognize(text),signal);
  if(!r.available)a.warnings.push('Contextual model unavailable: deterministic detection remains active; review for missed contextual information.');
  else if(!modelNote){a.warnings.push('Experimental trained contextual recognition is active locally in a background worker. Synthetic-data model; review AI-only findings and all unrecognised content.');modelNote=true;}
  return r.candidates;
 };
 let stage='initialization';let totalPixels=0;
 try{
 if(kind==='txt'||kind==='csv'||kind==='docx'){
 const text=kind==='docx'?await readDocx(bytes):new TextDecoder('utf-8',{fatal:true}).decode(bytes);
 if(text.includes('\0'))throw Error('Binary content is not supported as text.');if(text.length>500_000)throw Error('Text is limited to 500,000 characters.');
 s.text=text;
 if(/[\u0C80-\u0CFF]/u.test(text)){s.multilingualReviewRequired=true;a.warnings.push('Kannada script detected: identity and legal-party recognition is heuristic. Full manual review is mandatory before sharing.');}
 a.findings=makeFindings(await recognize(text),[],0,s.values,s.textSpans);
 if(kind==='docx')a.warnings.push('DOCX MVP: only extractable Word text is reviewed. Export creates a fresh plain-text Word document without original images, comments, tracked changes, styling, hyperlinks, headers, footers or metadata. Complex formats must be reviewed manually.');
 else a.warnings.push('UTF-8 text only. CSV redaction preserves the text structure; spreadsheet formulas are not evaluated.');
 }else{
 stage='opening and inspecting PDF';
 let count=1;if(kind==='pdf'){pdf=await openPdf(bytes);count=pdf.numPages;if(count<1)throw Error('The PDF contains no pages.');const meta=await pdf.getMetadata();if(meta.info&&Object.values(meta.info).some(v=>typeof v==='string'&&detect(v).length))a.warnings.push('Metadata contains candidate sensitive content. Export will discard source metadata.');if(await pdf.getAttachments())a.warnings.push('Embedded attachments are excluded from the exported file.');}
 try{worker=await abortable(ocrWorker(lang,progress).then(w=>{if(signal?.aborted){void w.terminate();signal.throwIfAborted();}return w;}),signal);}
 catch{
  s.ocrReviewRequired=true;
  a.warnings.push('OCR initialization failed. Scanned text and embedded image fields are UNVERIFIED; review every page and add manual masks.');
 }
 const namePages:{text:string;tokens:Token[]}[][]=[];
 for(let n=1;n<=count;n++){
 signal?.throwIfAborted();
 stage=`page ${n} of ${count} — PDF rendering and text extraction`;
 progress(`Reading page ${n} of ${count}`);let imageRegions:OcrTile[]=[];let c:HTMLCanvasElement;let text='',tokens:Token[]=[];let pointWidth:number|undefined,pointHeight:number|undefined;
 if(pdf){
  const r=await render(pdf,n);c=r.c;pointWidth=r.pointWidth;pointHeight=r.pointHeight;
  const tc=await r.page.getTextContent();
  const pixels=tc.items.length?c.getContext('2d')!.getImageData(0,0,c.width,c.height):null;
  let blankItems=0,lastBaseline:number|undefined;
  for(const item of tc.items){
   if(!('str' in item))continue;
   const t=item as TextItem,tr=t.transform;
   const h=Math.max(Math.hypot(tr[2],tr[3]),Math.abs(t.height));
   // Some shaped Indic labels begin with a zero-advance fragment carrying
   // its own EOL on the NEXT baseline. Never append it to the previous value.
   if(t.width===0&&t.hasEOL&&t.str.trim()&&lastBaseline!==undefined&&
      Math.abs(tr[5]-lastBaseline)>h*.75&&!text.endsWith('\n'))text+='\n';
   lastBaseline=tr[5];
   const box=pdfTextBoundingBox(tr,t.width,h,r.viewport.transform,c.width,c.height);
   if(box&&pixels&&t.str.trim()&&blankPdfTextRegion(pixels,box)){
    // Never join digits across a hidden item. The raster export drops the
    // original text layer and the rendered page still receives full OCR.
    text+='\n';blankItems++;continue;
   }
   // PDF.js may split one hyphenated application ID into three items.
   // Join only physically touching pieces; preserve real spaces and line breaks.
   const prev=tokens.at(-1);
   if(box&&prev&&text.endsWith(' ')&&prev.end===text.length-1&&
      (t.str==='-'||prev.text==='-')&&Math.abs(box.x-prev.box.x-prev.box.width)<1&&Math.abs(box.y-prev.box.y)<1)
    text=text.slice(0,-1);
   const start=text.length;text+=t.str+(t.hasEOL?'\n':' ');
   if(box)tokens.push({text:t.str,start,end:start+t.str.length,box});
  }
  if(blankItems){
   s.ocrReviewRequired=true;
   a.warnings.push('Page '+n+': PDF text mapped to blank pixels. Check the visible page for misplaced text. The export discards the original text layer.');
  }
 if(text.trim().length<250)imageRegions=embeddedOcrRegions(await r.page.getOperatorList(),OPS,r.viewport.transform,c.width,c.height);
 }else{const image=await createImageBitmap(new Blob([bytes]));c=canvas(image.width,image.height);c.getContext('2d')!.drawImage(image,0,0);image.close();}
 totalPixels+=c.width*c.height;checkPixelBudget(totalPixels);
 // Always OCR rendered pixels as well: mixed PDFs may have text and sensitive images.
 stage=`page ${n} of ${count} — OCR`;
 let firstOcr:Awaited<ReturnType<typeof ocr>>|undefined;
 if(worker){
  try{firstOcr=await abortable(ocr(c,worker),signal);}
  catch{
   s.ocrReviewRequired=true;
   a.warnings.push('Page '+n+': OCR failed. This page is UNVERIFIED and requires manual inspection.');
   try{await worker.terminate();}catch{/* Broken worker. */}
   worker=undefined;
  }
 }
 signal?.throwIfAborted();
 const o=firstOcr??{text:'',tokens:[] as Token[],confidence:0};
 // Limit enhanced OCR to scan-heavy pages; full base OCR still runs for
 // text-bearing pages to detect additional embedded image content.
 const scanHeavy=text.trim().length<250;
 const ocrPasses=[o];
 const upscale=shouldUpscaleOcr(c.width,c.height,o.tokens);
 if(worker&&c.width*c.height<=6_000_000&&(scanHeavy||upscale)&&(upscale||o.confidence<.85||lang.includes('kan')||/aadha(?:ar|r)?|uidai|ಆಧಾರ/iu.test(o.text))){
   try{
     progress(upscale?'OCR second pass · enlarging small printed text':'OCR second pass · correcting uneven lighting');
     const enhanced=upscale?upscaleCanvas(c):enhanceCanvas(c,'contrast');
     try{
       const pass=await abortable(ocr(enhanced,worker),signal);
       if(upscale)pass.tokens=pass.tokens.map(t=>({...t,box:unscaleBox(t.box,c.width,c.height,enhanced.width,enhanced.height)}));
       ocrPasses.push(pass);
     }finally{enhanced.width=enhanced.height=0;}
     if(ocrPasses.every(p=>p.confidence<.65)){
       progress('OCR third pass · adaptive thresholding');
       const binary=enhanceCanvas(c,'adaptive');
       try{ocrPasses.push(await abortable(ocr(binary,worker),signal));}finally{binary.width=binary.height=0;}
     }
     a.warnings.push('Page '+n+': '+ocrPasses.length+' OCR passes processed without changing original source pixels.');
   }catch{
     s.ocrReviewRequired=true;
     a.warnings.push('Page '+n+': enhanced OCR failed; manual page review required.');
   }
 }
 if(worker&&((scanHeavy&&c.width*c.height>750_000)||(upscale&&o.confidence<.7))){
  const tiles=imageRegions.length?imageRegions:planOcrTiles(c.width,c.height);
  s.regionalOcrPages.set(n-1,tiles);
  try{progress('Reading enlarged overlapping regions · page '+n);ocrPasses.push(...await regionalOcr(c,worker,signal,tiles));}
  catch{s.ocrReviewRequired=true;a.warnings.push('Page '+n+': regional OCR incomplete; inspect small printed text manually.');}
 }
 if(/[\u0C80-\u0CFF]/u.test(text+' '+ocrPasses.map(p=>p.text).join(' '))){
   s.multilingualReviewRequired=true;
   a.warnings.push('Page '+n+': Kannada text or OCR detected. Name/address/party detection is experimental; review every line and region manually.');
 }
 const bestOcrConfidence=Math.max(...ocrPasses.map(pass=>pass.confidence));
  if(bestOcrConfidence<.6||(!text.trim()&&!ocrPasses.some(pass=>pass.text.trim()))){
   s.ocrReviewRequired=true;
   a.warnings.push('Page '+n+': OCR recognition may be incomplete. Export cannot be automatically cleared without review.');
 }
 const nativeLines=new Map<string,Box>();
 const native=makeFindings(await recognize(text),tokens,n-1,s.values,undefined,nativeLines);
 const acrossPasses:Finding[]=[];
 const cropEdges=new Map<string,number>();
 for(const pass of ocrPasses){
  const hits=await recognize(pass.text);
  const copies=repeatedCardNumbers(pass.text,pass.tokens,hits);
  const bounded=hits.map(hit=>boundCardBlock(hit,pass,imageRegions));
  const observations=makeFindings([...bounded,...copies],pass.tokens,n-1,s.values);
  for(const row of repeatedVirtualRows(pass.text,pass.tokens,hits)){
   const id=crypto.randomUUID();s.values.set(id,row.value);
   acrossPasses.push({id,category:'AADHAAR_VIRTUAL_ID',risk:'HIGH',detection_confidence:.85,
    preview:masked(row.value),reason:'Separate row matches a labelled 16-digit virtual ID on this card.',page:n-1,boxes:[row.box]});
  }
  if('cropRight' in pass&&typeof pass.cropRight==='number'&&pass.cropRight<c.width){
   for(const f of observations)cropEdges.set(f.id,pass.cropRight);
  }
  acrossPasses.push(...observations);
 }
 // Compare all OCR passes using actual overlapping boxes after aggregation; small pixel shifts must not multiply findings.
 // Retain incomplete OCR status when even the best pass is weak; per-line
  // coverage below separately checks for omitted words and handwritten ink.
  if(bestOcrConfidence<.6)s.ocrReviewRequired=true;
 // OCR cannot classify handwriting reliably. Propose each high-contrast ink
 // line as a separate region so emails, passwords, IDs and names are not
 // silently skipped when only one label was understood.
 // Even when OCR confidently reads one line, it can miss nearby handwriting.
 stage=`page ${n} of ${count} — detecting unreadable text`;
 let inkRows:Box[]=[];
 try{inkRows=findInkLineBoxes(c);}
 catch{
  s.ocrReviewRequired=true;
  a.warnings.push('Page '+n+': ink-line detection failed; all source pixels need visual review.');
  a.findings.push({id:crypto.randomUUID(),category:'UNREADABLE_PAGE_REVIEW',risk:'HIGH',
   detection_confidence:0,preview:'Ink coverage unavailable — inspect whole page',
   reason:'Ink-line detection failed; full manual visual inspection is required.',page:n-1,boxes:[]});
 }
 // Use per-word confidence across all passes and any extractable PDF text.
 // The first pass's low page average must not classify already-readable lines
 // as unreadable. Low-confidence words never count as adequate coverage.
 const reliableNative=tokens.filter(t=>t.text.trim()&&!/\uFFFD/.test(t.text)).map(t=>t.box);
 const layout=marksLayout(ocrPasses);
 const unreadable=findUnrecognizedInkLinesAcrossPasses(inkRows,ocrPasses.map(p=>p.tokens),reliableNative);
 const reviewRows=unreadable.filter(b=>!layout.table(b));
 if(reviewRows.length!==unreadable.length){
  s.ocrReviewRequired=true;
  a.warnings.push('Page '+n+': check the marks table visually. Printed subject rows are not automatically treated as unreadable personal text.');
 }
 if(reviewRows.length){
   for(const box of reviewRows){
    if(layout.signature(box)){
     a.findings.push({id:crypto.randomUUID(),category:'SIGNATURE_REVIEW',risk:'HIGH',detection_confidence:.75,
      preview:'Possible signature',reason:'Ink directly above a marks-card signatory label. Inspect the signature area.',page:n-1,boxes:[box]});
     continue;
    }
    a.findings.push({id:crypto.randomUUID(),category:'UNREADABLE_TEXT_LINE_REVIEW',risk:'HIGH',detection_confidence:.35,preview:'Review full text line',reason:'Visible ink not reliably covered by OCR. This is not handwriting recognition; inspect the whole line manually.',page:n-1,boxes:tightInkRegions(c,box)});
   }
   a.warnings.push('Page '+n+': '+reviewRows.length+' ink-line region(s) may contain missed handwriting or printed text. Inspect each complete line.');
   s.ocrReviewRequired=true;
 }
 if(bestOcrConfidence<.7)s.ocrReviewRequired=true;
 if(!firstOcr){
  // Do not offer a dangerously broad full-page black mask. A missing OCR pass
  // is an UNLOCATED manual-review blocker, not a completed detection.
  a.findings.push({id:crypto.randomUUID(),category:'UNREADABLE_PAGE_REVIEW',risk:'HIGH',
   detection_confidence:0,preview:'OCR unavailable — inspect whole page',
   reason:'OCR did not examine all pixels. Scanned IDs and embedded image text may be missed.',page:n-1,boxes:[]});
 }
 // For Aadhaar-labelled scans where OCR fails to return the 12 digits,
 // propose the labelled number band for human confirmation.
 if(![...native,...acrossPasses].some(f=>!isVirtualId(f)&&f.category.startsWith('AADHAAR'))){
   const observedText=[text,...ocrPasses.map(p=>p.text)].join('\n');
   const apparent16=/(?:\b(?:Aadhaar|Aadhar)\b|आधार|ಆಧಾರ್|ಆಧಾರ)[^\r\n]{0,36}(?:[0-9०-९೦-೯]{4}[ \t-]?){3}[0-9०-९೦-೯]{4}(?![0-9०-९೦-೯])/iu.test(observedText);
   const labels=[...tokens,...ocrPasses.flatMap(p=>p.tokens)].filter(t=>/aadha(?:ar|r)?|aadhar|uidai|आधार|ಆಧಾರ್|ಆಧಾರ/i.test(t.text));
   if(labels.length&&!apparent16){
     // The label alone cannot reliably locate a 12-digit number. Do not
     // make broad selectable OCR bands that could cover nearby VID/BID.
     a.findings.push({id:crypto.randomUUID(),category:'AADHAAR_NUMBER_REGION_REVIEW',
       risk:'HIGH',detection_confidence:.3,preview:'Aadhaar field not reliably read',
       reason:'Aadhaar label seen without a confirmed 12-digit value. Inspect the original scan and mark the exact number manually.',
       page:n-1,boxes:[]});
     s.ocrReviewRequired=true;
     a.warnings.push('Page '+n+': Aadhaar label requires human verification; no automatic region was selected.');
   }
 }
 // Detect faces on rendered pixels, including photos inside scanned documents.
 // A model-load or detector failure is reported rather than silently claiming safety.
 try{
   progress('Detecting faces locally · page '+n);
   const faces=await findFaces(c,s.regionalOcrPages.get(n-1));
   for(const f of faces){a.findings.push({id:crypto.randomUUID(),category:'FACE',risk:'HIGH',detection_confidence:f.confidence,preview:'Face region',reason:'Automatic on-device face detection; inspect for missed faces',page:n-1,boxes:[{x:f.x,y:f.y,width:f.width,height:f.height}]});}
   if(faces.length)a.warnings.push('Page '+n+': '+faces.length+' face candidate(s) detected; review the selected regions. Verify the full portrait is covered.');
 }catch{
   s.visionIncomplete=true;
   a.warnings.push('Page '+n+': face detector could not load. No automatic face clearance; mark every portrait manually. Model files require internet on first use.');
 }
 const qr=await findQrCodes(c);
 if(qr===null)a.warnings.push('Page '+n+': local QR scanning failed; cover every QR code manually.');
 else for(const q of qr)a.findings.push({id:crypto.randomUUID(),category:'QR_CODE',risk:'HIGH',detection_confidence:1,preview:'Encoded QR payload',reason:'QR content may disclose private data; redact entire code',page:n-1,boxes:[{x:q.x,y:q.y,width:q.width,height:q.height}]});
 const anchors=[...native,...acrossPasses].filter(f=>f.boxes.length&&/^(PAN_CANDIDATE|AADHAAR_CANDIDATE|ENROLMENT_NUMBER|VOTER_ID|DRIVING_LICENCE_NUMBER)$/.test(f.category));
 if(anchors.length){
  const pixels=c.getContext('2d')!.getImageData(0,0,c.width,c.height);
  const words=ocrPasses.flatMap(o=>o.tokens);
  const portraits=a.findings.filter(f=>f.page===n-1&&f.category==='FACE').flatMap(f=>f.boxes);
  for(const box of portraitDetails(pixels,words,anchors,portraits)){
   a.findings.push({id:crypto.randomUUID(),category:'CARD_DETAILS_REVIEW',maskEvidence:'card-detail',
    risk:'HIGH',detection_confidence:.65,preview:'Details beside portrait',
    reason:'Printed details next to a portrait above an Aadhaar row. Review names and dates.',page:n-1,boxes:[box]});
  }
  const visuals=cardVisuals(pixels,words,anchors,qr??[]);
  for(const code of [...(qr??[]),...visuals.filter(v=>v.category==='CARD_CODE_REVIEW').map(v=>v.box)]){
   const box=codeReference(pixels,code,anchors);
   if(box)a.findings.push({id:crypto.randomUUID(),category:'CARD_DETAILS_REVIEW',maskEvidence:'card-detail',
    risk:'HIGH',detection_confidence:.6,preview:'Possible printed reference',
    reason:'Small print below a PAN card code. Verify the entire reference is covered.',page:n-1,boxes:[box]});
  }
  for(const {category,box} of visuals){
   const signature=category==='SIGNATURE_REVIEW';
   a.findings.push({id:crypto.randomUUID(),category,risk:'HIGH',detection_confidence:.8,
    preview:signature?'Possible signature':'Possible printed code',
    reason:signature?'Ink above a signature label on an identity card. Check the entire signature.':'Dense square on an identity document. No payload decoded; inspect all edges.',
    page:n-1,boxes:[box]});
  }
 }
 stage=`page ${n} of ${count} — merging detections`;
 a.findings.push(...native,...acrossPasses);
 // De-duplicate the underlying source findings before they reach either the
 // priority list or the redaction/clearance engine.
 const pageStart=a.findings.findIndex(f=>f.page===n-1);
 if(pageStart>=0){
  const consolidated=consolidateLocated(a.findings.slice(pageStart),s.values,nativeLines,cropEdges);
  markCardDetails(consolidated.findings,imageRegions,s.values);
  a.findings.splice(pageStart,a.findings.length-pageStart,...consolidated.findings);
  for(const duplicateId of consolidated.removedIds){s.values.delete(duplicateId);s.textSpans.delete(duplicateId);}
  if(consolidated.disagreements){
    s.ocrReviewRequired=true;
    a.warnings.push('Page '+n+': '+consolidated.disagreements+' conflicting identifier OCR reading(s) require visual review.');
  }
 }
 namePages.push([{text,tokens},...ocrPasses]);
 if(bestOcrConfidence<.6&&ocrPasses.some(pass=>pass.text.trim()))a.warnings.push(`Page ${n}: low OCR confidence across available passes; manual review required.`);
 if(!text.trim()&&!ocrPasses.some(pass=>pass.text.trim()))a.warnings.push(`Page ${n}: no readable text detected; inspect the preview manually.`);
 stage=`page ${n} of ${count} — generating preview`;
 a.pages.push({url:URL.createObjectURL(await blob(c)),width:c.width,height:c.height,pointWidth,pointHeight});c.width=c.height=0;await nextFrame();
 }
 const names=indexLabelledNames(a.findings,s.values);
 for(const [page,passes] of namePages.entries())for(const pass of passes){
  const repeats=repeatedNameCandidates(names,pass.text,pass.tokens);
  if(!repeats.length)continue;
  const observed=makeFindings(repeats,pass.tokens,page,s.values);
  const known=a.findings.filter(f=>f.page===page&&f.category==='PERSON_NAME_REVIEW');
  const merged=consolidateLocated([...known,...observed],s.values);
  const removed=new Set(merged.removedIds);
  for(const repeat of observed){
   if(repeat.boxes.length&&!removed.has(repeat.id))a.findings.push(repeat);
   else s.values.delete(repeat.id);
  }
 }
 }
 signal?.throwIfAborted();
 // The review window starts when analysis is ready, matching the cleanup timer.
 // Enlarging scanned pages must not consume the user's review time.
 a.expires=Date.now()+TTL;
 records.set(a.file_id,s);setTimeout(()=>forget(a.file_id),TTL);return structuredClone(a);
 }catch(e){
  a.pages.forEach(p=>URL.revokeObjectURL(p.url));bytes.fill(0);s.values.clear();s.textSpans.clear();
  if(signal?.aborted)throw signal.reason;
  throw new Error('Analysis stopped during '+stage+'. The document may be unsupported or exceed processing limits. No redaction or clearance was completed.');
 }finally{
  recognizer.close();
  try{await worker?.terminate();}catch{/* Worker already stopped. */}
  try{await pdf?.loadingTask.destroy();}catch{/* PDF already closed. */}
 }
}
export type Manual={page:number;box:Box};
export async function redact(id:string,selected:string[],manual:Manual[],progress:(s:string)=>void=()=>{},purpose:SharingPurpose='public',signal?:AbortSignal):Promise<Output>{
 signal?.throwIfAborted();
 const s=records.get(id);if(!s||Date.now()>s.analysis.expires)throw Error('Document session expired. Add the file again.');
 if(new Set(selected).size!==selected.length||selected.some(x=>!s.analysis.findings.some(f=>f.id===x)))throw Error('Invalid finding selection.');
 if(manual.length>100)throw Error('Limit manual redactions to 100 regions.');
 selected=[...selected];manual=structuredClone(manual);
 const regions=s.text===undefined?approvedRegions(s.analysis.findings,selected,manual,s.analysis.pages):[];
 const exportRecognizer=createContextRecognizer();
 try{
 const selectedIds=new Set(selected);
 const values=new Map<string,Set<string>>(),certainValues=new Set<string>();
 for(const finding of s.analysis.findings){
  if(!selectedIds.has(finding.id))continue;
  const value=s.values.get(finding.id);
  if(!value)continue;
  if(!values.has(value))values.set(value,new Set());
  values.get(value)!.add(finding.category);
  if(!requiresManualReview(finding))certainValues.add(value);
 }
 let output:Uint8Array;let mime:string;let extension:string;const checks:Check[]=[];let remaining=0,incomplete=false;
 const warnings=['SCOPED_CLEAR is limited to the listed checks. It is not a guarantee of anonymity.'];
 if(selected.length===0&&manual.length===0){
   incomplete=true;
   warnings.push('No redactions were approved or applied. A document with zero detected findings cannot be automatically declared safe.');
   checks.push({name:'Redaction coverage',status:'incomplete',detail:'No candidate or manually marked region was redacted. Inspect all pages and approve relevant regions.'});
 }
 if(s.multilingualReviewRequired){
   incomplete=true;
   warnings.push('Kannada legal and identity text requires human review. Automatic OCR and pattern matching do not verify all personal details.');
   checks.push({name:'Kannada semantic and identity coverage',status:'incomplete',detail:'Experimental Kannada name, party and address detection; complete manual review is required.'});
 }
 if(s.ocrReviewRequired){
   incomplete=true;
   warnings.push('Low-confidence or empty OCR result on at least one page. Manual pixel review is required.');
   checks.push({name:'Source OCR completeness',status:'incomplete',detail:'At least one source page had low OCR confidence or no recognized text.'});
 }
 const coverage=coverageCheck(s.analysis.findings,selected,manual,purpose,s.text!==undefined);
 if(coverage.missingHigh.length){remaining+=coverage.missingHigh.length;checks.push({name:'Mandatory High-priority coverage',status:'failed',detail:coverage.missingHigh.length+' High-priority finding(s) remain uncovered.'});}
 else checks.push({name:'Mandatory High-priority coverage',status:'passed',detail:'All localized detected High-priority findings are covered within the declared scope.'});
 if(coverage.unresolvedReview.length){incomplete=true;checks.push({name:'Uncertain-source review',status:'incomplete',detail:coverage.unresolvedReview.length+' uncertain source finding(s) remain uncovered; clearance is withheld.'});}
 const residual_findings:ResidualDetail[]=coverage.missingHigh.map(f=>({category:f.category,page:f.page+1,source:'source coverage'}));
 const recordResidual=(category:string,page:number,source:ResidualDetail['source'],selected_categories?:string[])=>{remaining++;residual_findings.push({category,page,source,selected_categories});};
 const testResidual=async(text:string,page:number,source:ResidualDetail['source'],normalize=false)=>{
   const before=remaining;let selectedReview=false;
   const contextual=await abortable(exportRecognizer.recognize(text),signal);
   for(const f of contextual.candidates)if(!requiresManualReview(f)&&classifyPriority(f.category,purpose,inferDocumentType(s.analysis.findings)).mandatory)recordResidual(f.category,page,source);
   const review=contextual.candidates.filter(f=>requiresManualReview(f));
   if(!contextual.available||review.length){incomplete=true;}
   checks.push({name:'Fresh contextual review · '+source+' '+page,status:!contextual.available||review.length?'incomplete':'passed',detail:!contextual.available?'Contextual worker/model unavailable; semantic review remains incomplete.':review.length+' uncertain, AI-only or conflicting finding(s) require manual inspection. Same-model recheck is not independent semantic verification.'});
   for(const f of review)residual_findings.push({category:f.category,page,source,review_only:true});
   const virtualSpans=contextual.candidates.filter(isVirtualId);
   for(const [original,categories] of values){
    // Ignore 12-digit prefixes inside VIDs only for other categories. A selected
    // VID must still be compared against the full exported text.
    const excluded=[...categories].some(category=>isVirtualId({category}))?[]:virtualSpans;
    if(selectedValueRemains(text,original,excluded,normalize,[...categories].every(c=>/PERSON_NAME|PATIENT_NAME|ADDRESSEE/.test(c)))){
     if(certainValues.has(original))recordResidual('SELECTED_VALUE_REMAINS',page,source,[...categories]);
     else{
      // A review-only city/name can occur legitimately elsewhere (e.g. India
      // in a public heading). Repetition does not prove an approved mask failed.
      incomplete=true;selectedReview=true;
      residual_findings.push({category:'SELECTED_VALUE_REVIEW',page,source,selected_categories:[...categories],review_only:true});
     }
    }
   }
   return {hits:remaining-before,reviewRequired:!contextual.available||review.length>0||selectedReview};
 };
 if(s.visionIncomplete){incomplete=true;warnings.push('Automatic face detection was unavailable on at least one page. Verify portraits manually before sharing.');}
 const unlocalized=selected.filter(x=>s.analysis.findings.some(f=>f.id===x&&f.boxes.length===0));
 if(unlocalized.length&&s.text===undefined){incomplete=true;warnings.push(unlocalized.length+' selected candidates had no located pixel box. Mark them manually and re-export.');
 checks.push({name:'Selected candidate localization',status:'incomplete',detail:'Some OCR candidates could not be mapped to pixel regions; manual redaction is required.'});}
 if(s.text!==undefined){
 if(manual.length)throw Error('Manual pixel regions apply only to images or PDFs.');
 // Redact the exact selected occurrence, not every other copy with the same
 // value. A missing or shifted span must never be silently ignored.
 const selectedSpans=selected.map(findingId=>{
  const span=s.textSpans.get(findingId);
  if(!span||s.text!.slice(span.start,span.end)!==s.values.get(findingId))throw Error('Selected text finding no longer maps to its source; re-analyze before exporting.');
  return span;
 });
 let text=redactSelectedSpans(s.text,selectedSpans);
 if(s.analysis.kind==='docx'){
  output=createTextOnlyDocx(text);mime='application/vnd.openxmlformats-officedocument.wordprocessingml.document';extension='docx';
  incomplete=true;
  warnings.push('Word export is intentionally text-only, with original formatting, media and OOXML structures removed. Output is UNVERIFIED until you manually review its full contents.');
  const reopened=await readDocx(output);
  const docxMatches=await testResidual(reopened,0,'DOCX export');
  checks.push({name:'Reopen rebuilt DOCX and scan extracted text',status:docxMatches.hits?'failed':docxMatches.reviewRequired?'incomplete':'passed',detail:'The newly generated Word document was reopened and scanned for residual configured patterns and selected values.'});
  checks.push({name:'Original Word layout and non-text content',status:'incomplete',detail:'Text-only reconstruction discards original media and layout; full visual fidelity and semantic privacy cannot be independently verified.'});
 }else{
  output=new TextEncoder().encode(text);mime='text/plain;charset=utf-8';extension=s.analysis.kind;
  const reopened=new TextDecoder('utf-8',{fatal:true}).decode(output);
  const textMatches=await testResidual(reopened,0,'text export');
  checks.push({name:'Reopen exported UTF-8 bytes',status:textMatches.hits?'failed':textMatches.reviewRequired?'incomplete':'passed',detail:'Selected-value comparison and fresh candidate detection completed.'});
 }
 }else{
 const result=await PDFDocument.create();let png:Uint8Array|undefined;
 for(let p=0;p<s.analysis.pages.length;p++){
 signal?.throwIfAborted();
 progress(`Removing approved regions · page ${p+1}`);const page=s.analysis.pages[p];const bitmap=await createImageBitmap(await (await fetch(page.url)).blob());const c=canvas(page.width,page.height);const ctx=c.getContext('2d')!;ctx.drawImage(bitmap,0,0);bitmap.close();
 const boxes=regions.filter(r=>r.page===p).map(r=>r.box);
 for(const b of boxes){if(!Object.values(b).every(Number.isFinite)||b.width<=0||b.height<=0||b.x<0||b.y<0||b.x+b.width>c.width+1||b.y+b.height>c.height+1)throw Error('Invalid redaction coordinates.');ctx.fillStyle='#000';ctx.fillRect(Math.floor(b.x)-2,Math.floor(b.y)-2,Math.ceil(b.width)+4,Math.ceil(b.height)+4);}
 png=new Uint8Array(await (await blob(c)).arrayBuffer());const img=await result.embedPng(png);const [width,height]=outputDimensions(page);const outPage=result.addPage([width,height]);outPage.drawImage(img,{x:0,y:0,width,height});c.width=c.height=0;await nextFrame();
 }
 if(s.analysis.kind==='pdf'){output=await result.save({useObjectStreams:false});mime='application/pdf';extension='pdf';}else{output=png!;mime='image/png';extension='png';}
 checks.push({name:'Fresh file reconstruction',status:'passed',detail:'A new file was encoded from painted pixels without copying source PDF objects. Removal is assessed below on reopened output pixels.'});
 warnings.push('Image-based export: original searchable text, forms, annotations, links, attachments and signatures are not preserved.');
 let worker:Worker|undefined,pdf:PDFDocumentProxy|undefined;
 try{
 progress('Reopening exported bytes');if(extension==='pdf'){const beforePdf=remaining;let pdfReview=false;pdf=await openPdf(output);if(pdf.numPages!==s.analysis.pages.length){recordResidual('PAGE_COUNT_MISMATCH',0,'PDF text');}
 for(let n=1;n<=pdf.numPages;n++){const page=await pdf.getPage(n);const expected=outputDimensions(s.analysis.pages[n-1]);const viewport=page.getViewport({scale:1});
 if(Math.abs(viewport.width-expected[0])>.01||Math.abs(viewport.height-expected[1])>.01)recordResidual('PAGE_DIMENSION_MISMATCH',n,'PDF text');
 if((await page.getAnnotations()).length)recordResidual('UNEXPECTED_PDF_ANNOTATION',n,'PDF text');
 const tc=await page.getTextContent();if(tc.items.length)recordResidual('UNEXPECTED_TEXT_LAYER',n,'PDF text');const text=tc.items.map(i=>'str'in i?i.str:'').join(' ');const result=await testResidual(text,n,'PDF text');pdfReview||=result.reviewRequired;}
 const meta=await pdf.getMetadata();if(await pdf.getJSActions())recordResidual('UNEXPECTED_PDF_ACTION',0,'metadata');
 const mt=Object.values(meta.info??{}).filter((value):value is string=>typeof value==='string').join('\n')+'\n'+(meta.metadata?.getRaw()??'');const metaResult=await testResidual(mt,0,'metadata');const attachments=await pdf.getAttachments();
 pdfReview||=metaResult.reviewRequired||Boolean(attachments);if(pdfReview)incomplete=true;
 checks.push({name:'Saved PDF text, metadata and attachments',status:remaining>beforePdf?'failed':pdfReview?'incomplete':'passed',detail:'Reopened exported PDF with PDF.js; extracted text and inspected metadata/attachments.'});}
 worker=await abortable(ocrWorker(s.analysis.language,progress).then(w=>{if(signal?.aborted){void w.terminate();signal.throwIfAborted();}return w;}),signal);
 const count=pdf?.numPages??1;let ocrResiduals=0,ocrIncomplete=false;
 for(let n=1;n<=count;n++){
 let c:HTMLCanvasElement;if(pdf)c=(await render(pdf,n)).c;else{const image=await createImageBitmap(new Blob([output]));c=canvas(image.width,image.height);c.getContext('2d')!.drawImage(image,0,0);image.close();}
 signal?.throwIfAborted();
 const sourcePage=s.analysis.pages[n-1],boxes=regions.filter(r=>r.page===n-1).map(r=>r.box);
 const decoded=c.getContext('2d')!.getImageData(0,0,c.width,c.height);
 const pixelsOk=inspectMaskPixels(decoded.data,c.width,c.height,sourcePage,boxes);
 if(!pixelsOk)recordResidual('APPROVED_MASK_PIXELS_REMAIN',n,'OCR');
 checks.push({name:'Reopened mask pixels · page '+n,status:!pixelsOk?'failed':boxes.length?'passed':'incomplete',detail:boxes.length+' approved region(s) checked for opaque black pixels in decoded output. This verifies the supplied coordinates, not detection completeness.'});
 if(!worker)throw Error('Verification OCR worker unavailable');
 const paintedBoxes=boxes.map(b=>({x:(Math.floor(b.x)-2)*c.width/sourcePage.width,y:(Math.floor(b.y)-2)*c.height/sourcePage.height,width:(Math.ceil(b.width)+4)*c.width/sourcePage.width,height:(Math.ceil(b.height)+4)*c.height/sourcePage.height}));
 const o=await abortable(ocr(c,worker),signal);const verifiedText=pixelsOk&&boxes.length?maskAwareOcrText(o.text,o.tokens,decoded,paintedBoxes):o.text;
 const ocrResult=await testResidual(verifiedText,n,'OCR',true);
 ocrResiduals+=ocrResult.hits;ocrIncomplete||=ocrResult.reviewRequired||!o.text.trim()||o.confidence<.6;
 if(s.regionalOcrPages.has(n-1)){
  for(const pass of await regionalOcr(c,worker,signal,s.regionalOcrPages.get(n-1))){
   const text=pixelsOk&&boxes.length?maskAwareOcrText(pass.text,pass.tokens,decoded,paintedBoxes):pass.text;
   const result=await testResidual(text,n,'OCR',true);
   ocrResiduals+=result.hits;ocrIncomplete||=result.reviewRequired;
  }
 }
 // Independently scan the exported pixels for any remaining faces.
 // A failed face-model check must never produce a cleared result.
 try{
   const faces=await findFaces(c,s.regionalOcrPages.get(n-1));
   for(const _ of faces)recordResidual('FACE_REMAINS',n,'face scan');
   if(faces.length)warnings.push('Exported page '+n+': '+faces.length+' face region(s) may still be exposed.');
   checks.push({name:'Fresh face detection · exported page '+n,status:faces.length?'failed':'passed',detail:faces.length?'Detected an unredacted face; repeat the redaction.':'No face candidates identified by the configured face model.'});
 }catch{
   incomplete=true;
   checks.push({name:'Fresh face detection · exported page '+n,status:'incomplete',detail:'Face model was unavailable. Manual inspection of the output is mandatory.'});
 }
 const qr=await findQrCodes(c);
 const qrCheckStatus=qrExportStatus(qr===null?null:qr.length);
 if(qr!==null&&qrCheckStatus==='failed'){
   for(const _ of qr)recordResidual('QR_CODE_REMAINS',n,'QR scan');
   checks.push({name:'Fresh QR scan · exported page '+n,status:'failed',detail:'QR code remains visible/decodable in the export. Redact the full QR region.'});
 }else{
   // Zero decodable QR results cannot exclude damaged, small or unsupported QR
   // regions. An export may be inspected privately, but not certified clear.
   incomplete=true;
   checks.push({name:'Fresh QR scan · exported page '+n,status:'incomplete',detail:qr===null?'QR detector unavailable. Inspect the exported image and mask any codes manually.':'No QR decoded; unreadable or partially damaged QR regions cannot be ruled out. Review the exported pixels manually.'});
 }
 if(ocrIncomplete)incomplete=true;c.width=c.height=0;
 }
 checks.push({name:'Fresh OCR of exported pixels',status:ocrResiduals?'failed':ocrIncomplete?'incomplete':'passed',detail:`Tesseract ${s.analysis.language}; selected-value comparison and fresh detection on ${count} page(s). ${ocrResiduals} unresolved OCR match(es).`});
 }catch{incomplete=true;checks.push({name:'Reopen and OCR verification',status:'failed',detail:'A required verification dependency or processing step failed.'});}finally{try{await worker?.terminate();}catch{/* Already stopped. */}try{await pdf?.loadingTask.destroy();}catch{/* Already closed. */}}
 }
 signal?.throwIfAborted();
 const hash=await crypto.subtle.digest('SHA-256',output as BufferSource);const sha256=[...new Uint8Array(hash)].map(v=>v.toString(16).padStart(2,'0')).join('');
 if(records.get(id)!==s||Date.now()>s.analysis.expires)throw Error('Document session expired during export.');
 s.outputs.forEach(u=>URL.revokeObjectURL(u));s.outputs=[];
 const url=URL.createObjectURL(new Blob([output as BlobPart],{type:mime}));s.outputs.push(url);
 residual_findings.sort((a,b)=>Number(Boolean(a.review_only))-Number(Boolean(b.review_only)));
 return {url,filename:'shareshield-redacted.'+extension,report:{mask_manifest:s.text===undefined?{pages:s.analysis.pages.map(p=>{const [width,height]=outputDimensions(p);return {width,height};}),regions:regions.map(r=>{const p=s.analysis.pages[r.page],[w,h]=outputDimensions(p);return {page:r.page,box:{x:r.box.x*w/p.width,y:r.box.y*h/p.height,width:r.box.width*w/p.width,height:r.box.height*h/p.height}};})}:undefined,status:verificationStatus(remaining,incomplete),checks,warnings,remaining_count:remaining,residual_findings,scope:s.analysis.kind==='docx'?'Rebuilt text-only DOCX content and selected-value comparison. Original layout/media were discarded; manual final review mandatory.':s.text!==undefined?'UTF-8 text: mandatory High-priority categories for '+purpose+' sharing and all selected values. Optional Medium/Low content may remain.':'Exported text, rendered printed OCR, decodable QR codes, metadata and attachment presence. Handwriting, damaged/unsupported codes and complete semantic identity inference require manual review.',verified_at:new Date().toISOString(),sha256}};
 }finally{exportRecognizer.close();}
}
export async function syntheticFile(){const doc=await PDFDocument.create();const font=await doc.embedFont(StandardFonts.Helvetica);const page=doc.addPage([595,420]);const lines=['SHARESHIELD / SYNTHETIC REVIEW SAMPLE','This file contains fictional demonstration data.','Email: demo.person@example.test','PAN: ABCDE1234F','Password: DemoSecret_4829','Public note: Please share the project summary.'];lines.forEach((t,i)=>page.drawText(t,{x:48,y:365-i*43,size:i===0?17:15,font,color:rgb(.1,.15,.2)}));return new File([await doc.save() as BlobPart],'ShareShield-synthetic.pdf',{type:'application/pdf'});}
