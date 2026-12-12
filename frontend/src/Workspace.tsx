import {ReviewCanvas} from './ReviewCanvas';
import './editor.css';
import {useState,useRef,useEffect,useLayoutEffect} from 'react';
import {ShieldCheck,ArrowLeft,ArrowRight,UploadCloud,FileText,ScanLine,Download,Check,AlertTriangle,Trash2,Plus,LoaderCircle,ChevronLeft,ChevronRight,ChevronDown,PanelRight,Eye,HelpCircle,Settings2,X,LockKeyhole,ListOrdered} from 'lucide-react';
import {analyze,redact,forget,clearAll,syntheticFile,type Analysis,type Output,type Manual,type Finding} from './processor';
import {coverageCheck} from './clearance';
import {isVirtualId,selectableFinding,selectableFindingIds} from './selection-policy';
import {autoSelectHighPriority} from './auto-redaction';
import {ExportedPdfPreview} from './ExportedPdfPreview';
import {nextUnresolvedFinding} from './review-navigation';
import {rankGroups,mandatoryReviewQueue,requiresManualReview,isUncertainOcrRegion,PURPOSES,DEFAULT_CATEGORIES,type SharingPurpose,type Tier} from './priority';
const UI_TEXT={
 en:{upload:'Drop documents here',analyze:'Auto-redact documents',ocr:'Printed OCR language',ui:'Interface language',preview:'Document preview',mark:'Mark region',all:'Select all',clear:'Clear selection',redact:'Redact & verify export',remove:'Remove region',category:'Add findings from category',priority:'Review priority',mandatory:'Manual review required',unranked:'Unranked · review',queue:'Sorted by priority (1–16). Review every selected finding before export.',showPriorities:'Priorities',priorityTitle:'Sensitive information priorities',prioritySummary:'Numbers show candidates detected in this document, not proof that other information is absent.',showGroup:'View findings',showAll:'Show all findings',notFound:'0 candidates',selectedNotice:'Automatic masks include sensitive identifiers, detected faces and codes. Public sharing also selects located contact details and names. Uncheck to restore a field, then export again. Review uncertain areas.',manualGroup:'Unrecognized / manual review'},
 kn:{upload:'ದಾಖಲೆಗಳನ್ನು ಇಲ್ಲಿ ಸೇರಿಸಿ',analyze:'ದಾಖಲೆಗಳನ್ನು ಪರಿಶೀಲಿಸಿ',ocr:'ಮುದ್ರಿತ OCR ಭಾಷೆ',ui:'ತೋರಿಸುವ ಭಾಷೆ',preview:'ದಾಖಲೆಯ ಮುನ್ನೋಟ',mark:'ಪ್ರದೇಶ ಗುರುತಿಸಿ',all:'ಎಲ್ಲವನ್ನೂ ಆಯ್ಕೆಮಾಡಿ',clear:'ಆಯ್ಕೆ ತೆರವುಗೊಳಿಸಿ',redact:'ಮರೆಮಾಡಿ ಮತ್ತು ಪರಿಶೀಲಿಸಿ',remove:'ಪ್ರದೇಶ ತೆಗೆಯಿರಿ',category:'ವರ್ಗದಿಂದ ಆಯ್ಕೆ ಸೇರಿಸಿ',priority:'ಪರಿಶೀಲನೆ ಆದ್ಯತೆ',mandatory:'ಕಡ್ಡಾಯ ಪರಿಶೀಲನೆ',unranked:'ಶ್ರೇಣಿ ಇಲ್ಲ · ಪರಿಶೀಲಿಸಿ',queue:'ಆದ್ಯತೆ ಕ್ರಮ 1–16. ರಫ್ತು ಮಾಡುವ ಮೊದಲು ಎಲ್ಲಾ ಆಯ್ಕೆಗಳನ್ನು ಪರಿಶೀಲಿಸಿ.',showPriorities:'ಆದ್ಯತೆಗಳು',priorityTitle:'ಸೂಕ್ಷ್ಮ ಮಾಹಿತಿಯ ಆದ್ಯತೆಗಳು',prioritySummary:'ಸಂಖ್ಯೆಗಳು ಈ ದಾಖಲೆಯಲ್ಲಿನ ಪತ್ತೆಯಾದ ಅಭ್ಯರ್ಥಿಗಳನ್ನು ತೋರಿಸುತ್ತವೆ; ಇತರೆ ಮಾಹಿತಿ ಇಲ್ಲ ಎನ್ನುವುದಕ್ಕೆ ಸಾಕ್ಷಿಯಲ್ಲ.',showGroup:'ಪತ್ತೆಗಳನ್ನು ನೋಡಿ',showAll:'ಎಲ್ಲ ಪತ್ತೆಗಳನ್ನು ನೋಡಿ',notFound:'0 ಪತ್ತೆಗಳು',selectedNotice:'ಹೆಚ್ಚು ವಿಶ್ವಾಸದ ಹೆಚ್ಚಿನ ಆದ್ಯತೆಯ ವಿವರಗಳನ್ನು ಸ್ವಯಂ ಆಯ್ಕೆ ಮಾಡಲಾಗಿದೆ. ಬದಲಾವಣೆಗಳನ್ನು ಪರಿಶೀಲಿಸಿ ಮತ್ತು ಪುನಃ ರಫ್ತು ಮಾಡಿ.',manualGroup:'ಕೈಯಾರೆ ಪರಿಶೀಲಿಸಬೇಕಾದವು'}
} as const;
function friendlyName(label:string){
 return label.replace(/ (CANDIDATE|REVIEW)$/,'').split(' ').map(word=>
  /^(PAN|QR|ID|IFSC|USN|OCR|UPI|API|PIN|IBAN)$/.test(word)?word:word[0]+word.slice(1).toLowerCase()
 ).join(' ');
}
type Entry={id:string;file:File;analysis?:Analysis;output?:Output;selected:string[];manual:Manual[];status:string;error?:string};
export default function Workspace(){
 const [uiLang,setUiLang]=useState<'en'|'kn'>('en');const t=(key:keyof typeof UI_TEXT.en)=>UI_TEXT[uiLang][key];
 const [prioritiesOpen,setPrioritiesOpen]=useState(false),[priorityFilter,setPriorityFilter]=useState<string|null>(null),[showUncertainReview,setShowUncertainReview]=useState(false);
 const [purpose,setPurpose]=useState<SharingPurpose>('public'),[guideOpen,setGuideOpen]=useState(false),[guideTopic,setGuideTopic]=useState('priorities'),[demoOpen,setDemoOpen]=useState(()=>new URLSearchParams(window.location.search).get('demo')==='1');
 const [entries,setEntries]=useState<Entry[]>([]),[active,setActive]=useState(''),[busy,setBusy]=useState(false),[lang,setLang]=useState('eng+kan'),[page,setPage]=useState(0),[drag,setDrag]=useState(false),[manualMode,setManualMode]=useState(false),[notice,setNotice]=useState('');
 const input=useRef<HTMLInputElement>(null);const chosen=entries.find(e=>e.id===active)??entries[0];
 const [compare,setCompare]=useState(false),[comparePanel,setComparePanel]=useState(false);
 const [focusedId,setFocusedId]=useState<string>();
 const editor=useRef<HTMLDivElement>(null);
 const report=useRef<HTMLElement>(null);
 const operation=useRef<AbortController|null>(null);
 const reviewCursor=useRef<{fileId:string;findingId:string}|null>(null);
 const update=(id:string,patch:Partial<Entry>)=>setEntries(es=>es.map(e=>e.id===id?{...e,...patch}:e));
 useEffect(()=>()=>{operation.current?.abort();clearAll();},[]);
 useEffect(()=>{if(!prioritiesOpen)return;const esc=(event:KeyboardEvent)=>{if(event.key==='Escape')setPrioritiesOpen(false);};window.addEventListener('keydown',esc);return()=>window.removeEventListener('keydown',esc);},[prioritiesOpen]);
 useEffect(()=>{const timer=setInterval(()=>setEntries(es=>{const remaining=es.filter(e=>{if(e.analysis&&Date.now()>e.analysis.expires){forget(e.analysis.file_id);return false;}return true;});return remaining.length===es.length?es:remaining;}),1000);return ()=>clearInterval(timer);},[]);
 function resetView(){
  setPage(0);setPriorityFilter(null);setShowUncertainReview(false);setFocusedId(undefined);
  setManualMode(false);setCompare(false);setComparePanel(false);setNotice('');
 }
 useLayoutEffect(()=>{resetView();},[chosen?.id]);
 useLayoutEffect(()=>{
  if(chosen?.analysis)window.scrollTo({top:0,behavior:'instant'});
 },[chosen?.analysis?.file_id]);
 function openDocument(id:string){setActive(id);}
 function add(files:File[]){if(busy)return;if(entries.length+files.length>10){setNotice('Add up to 10 files per workspace.');return;}const list=files.map(file=>({id:crypto.randomUUID(),file,selected:[],manual:[],status:'Ready to analyze'}));setEntries(es=>[...es,...list]);if(list.length&&(!chosen||chosen.analysis))openDocument(list[0].id);setNotice('');}
 async function run(){const controller=new AbortController();operation.current=controller;setBusy(true);for(const entry of entries.filter(e=>!e.analysis)){
 update(entry.id,{error:undefined,status:'Preparing local analysis…'});
 try{const a=await analyze(entry.file,lang,s=>update(entry.id,{status:s}),controller.signal);
 const selected=autoSelectHighPriority(a.findings,purpose,a.kind);
 update(entry.id,{analysis:a,selected,status:selected.length?'Auto-redacting High-priority candidates':'Review findings — human inspection required'});
 if(selected.length){try{
  const output=await redact(a.file_id,selected,[],s=>update(entry.id,{status:s}),purpose,controller.signal);
  update(entry.id,{output,status:output.report.status==='SCOPED_CLEAR'?'Auto-redacted · scoped checks passed':output.report.status==='FLAG'?'Auto-redacted · residual exposure detected':'Auto-redacted · manual review still required'});
 }catch{update(entry.id,{status:'High-priority findings selected — export manually',error:'Automatic export failed. Review selected regions and retry export.'});}
 }
 }catch(e){update(entry.id,{error:e instanceof Error?e.message:typeof e==='string'?e:'Analysis failed without details. Try English-only OCR to diagnose; never treat the document as cleared.',status:'Needs attention'});}
 if(controller.signal.aborted)break;
 }operation.current=null;setBusy(false);}
 async function apply(){if(!chosen?.analysis)return;const controller=new AbortController();operation.current=controller;const entry=chosen;setBusy(true);update(entry.id,{error:undefined,output:undefined});try{const output=await redact(entry.analysis!.file_id,entry.selected,entry.manual,s=>update(entry.id,{status:s}),purpose,controller.signal);requestAnimationFrame(()=>report.current?.scrollIntoView({block:'start'}));update(entry.id,{output,status:output.report.status==='SCOPED_CLEAR'?'Scoped checks passed':output.report.status==='FLAG'?'Exposure detected — revise redactions':'Not cleared — review required'});}catch(e){update(entry.id,{error:e instanceof Error?e.message:'Redaction failed',status:'Needs attention'});}operation.current=null;setBusy(false);}
 function focusNextUnresolved(){
  if(!chosen?.analysis)return;
  const previousId=reviewCursor.current?.fileId===chosen.analysis.file_id?reviewCursor.current.findingId:undefined;
  const finding=nextUnresolvedFinding([...priorityOrdered,...ocrReviewRegions],[...(coverage?.missingHigh??[]),...(coverage?.unresolvedReview??[])],previousId);
  if(!finding){setNotice('No localized unresolved finding was available. Inspect the exported pages and manually mark missed regions.');return;}
  reviewCursor.current={fileId:chosen.analysis.file_id,findingId:finding.id};
  const target=findings.find(f=>f.id===finding.id);
  if(target)jump(target,isUncertainOcrRegion(target)?'ocr':target.category);
 }
 function selectGroup(){
  if(!chosen?.analysis||busy)return;
  const candidates=priorityFilter===null?findings:visibleFindings;
  const ids=selectableFindingIds(candidates);
  if(candidates.some(f=>selectableFinding(f)&&requiresManualReview(f))){
   const scope=priorityFilter===null?'across all pages, including collapsed OCR regions':'in this filtered list';
   if(!window.confirm('Select findings '+scope+'? Some regions are uncertain or broad. Inspect their size and position before export.'))return;
  }
  update(chosen.id,{selected:[...new Set([...chosen.selected,...ids])],output:undefined,status:'Selection changed — re-export to verify'});
 }
 function selectRemainingRequired(){
  if(!chosen?.analysis)return;
  const ids=selectableFindingIds((coverage?.missingHigh??[]).filter(f=>f.boxes.length>0));
  if(!ids.length)return;
  if(!window.confirm('Select '+ids.length+' currently unmasked, located High-priority findings? This is NOT automatic clearance: inspect their coordinates and manually cover any missed names, faces, QR codes and unreadable lines before sharing.'))return;
  update(chosen.id,{selected:[...new Set([...chosen.selected,...ids])],output:undefined});
  setNotice('Added required located candidates. Check the preview on EVERY page; uncertain or unlocalized regions remain for manual review.');
 }
 function toggle(id:string){
  if(!chosen||busy)return;
  const finding=findings.find(f=>f.id===id);
  if(!finding||!selectableFinding(finding))return;
  setEntries(es=>es.map(entry=>entry.id===chosen.id?{...entry,
   selected:entry.selected.includes(id)?entry.selected.filter(value=>value!==id):[...entry.selected,id],
   output:undefined,status:'Selection changed — re-export to verify'}:entry));
  setPage(finding.page);setFocusedId(id);setNotice('');
 }
 function selectCategory(category:string){
  if(!chosen?.analysis||busy)return;
  const ids=selectableFindingIds(findings.filter(f=>f.category===category));
  setEntries(es=>es.map(entry=>entry.id===chosen.id?{...entry,selected:[...new Set([...entry.selected,...ids])],output:undefined,status:'Selection changed — re-export to verify'}:entry));
  focusPriority(category);
 }

 function jump(f:Finding,filter:string|null=priorityFilter){
  setPriorityFilter(filter);setPage(f.page);setFocusedId(f.id);setNotice('');
  setManualMode(false);
  if(isUncertainOcrRegion(f))setShowUncertainReview(true);
  requestAnimationFrame(()=>{
   const canvas=editor.current?.querySelector('.canvas-frame')??editor.current;
   canvas?.scrollIntoView({block:'nearest'});
  });
 }
 function focusPriority(category:string){
  const first=category==='manual'?reviewQueue[0]:groups.find(g=>g.category===category)?.findings[0];
  setPrioritiesOpen(false);
  if(first)jump(first,category);
 }
 function changePage(n:number){
  if(!chosen?.analysis?.pages[n])return;
  setPage(n);setFocusedId(undefined);setNotice('');
 }
 function editManual(index:number,key:'x'|'y'|'width'|'height',value:number){if(!chosen?.analysis||!Number.isFinite(value))return;const m=chosen.manual[index],p=chosen.analysis.pages[m.page];const box={...m.box,[key]:value};if(box.x<0||box.y<0||box.width<=0||box.height<=0||box.x+box.width>p.width||box.y+box.height>p.height){setNotice('Region is outside the page. Enter valid coordinates; no change was applied.');return;}setNotice('');update(chosen.id,{manual:chosen.manual.map((v,i)=>i===index?{...v,box}:v),output:undefined});}
 function remove(id:string){const e=entries.find(x=>x.id===id);if(e?.analysis)forget(e.analysis.file_id);setEntries(es=>es.filter(e=>e.id!==id));if(chosen?.id===id)resetView();}
 const findings=chosen?.analysis?.findings??[];
 const ocrReviewRegions=findings.filter(isUncertainOcrRegion);
 const reviewQueue=mandatoryReviewQueue(findings);
 const groups=rankGroups(findings.filter(f=>!isUncertainOcrRegion(f)),purpose);
 const priorityOrdered=groups.flatMap(g=>g.findings);
 const visibleFindings=priorityFilter===null?[...priorityOrdered,...(showUncertainReview?ocrReviewRegions:[])]:
  priorityFilter==='manual'?reviewQueue:priorityFilter==='ocr'?ocrReviewRegions:priorityOrdered.filter(f=>f.category===priorityFilter);
 const unrankedManualCount=ocrReviewRegions.length;
 const selectedSet=new Set(chosen?.selected);
 const activeFinding=visibleFindings.find(f=>f.id===focusedId);
 const categories=[...groups.map(g=>g.category),...(ocrReviewRegions.length?['ocr']:[])];
 const currentCategory=priorityFilter??(activeFinding?(isUncertainOcrRegion(activeFinding)?'ocr':activeFinding.category):null);
 const categoryIndex=currentCategory?categories.indexOf(currentCategory):-1;
 const findingIndex=activeFinding?visibleFindings.indexOf(activeFinding):-1;
 const showPanel=!compare||comparePanel;
 useLayoutEffect(()=>{
  if(!showPanel||!activeFinding)return;
  const row=document.getElementById('finding-'+activeFinding.id);
  if(row&&row.parentElement){
   const list=row.parentElement;
   list.scrollTop=row.offsetTop-(list.clientHeight-row.offsetHeight)/2;
  }
 },[showPanel,activeFinding,priorityFilter]);
 function stepFinding(direction:number){
  const next=visibleFindings[findingIndex+direction];
  if(next)jump(next);
 }
 function stepPriority(direction:number){
  const key=categories[categoryIndex+direction];
  if(!key)return;
  const first=key==='ocr'?ocrReviewRegions[0]:groups.find(g=>g.category===key)?.findings[0];
  if(first)jump(first,key);
 }
 useEffect(()=>{
  if(!chosen?.analysis||!chosen.analysis.pages.length||prioritiesOpen||guideOpen||busy)return;
  function navigate(event:KeyboardEvent){
   if(event.defaultPrevented||event.metaKey||event.altKey||event.ctrlKey||
      (event.target instanceof HTMLElement&&event.target.closest('input,select,textarea,[contenteditable],dialog')))return;
   if(!editor.current||editor.current.getBoundingClientRect().bottom<80)return;
   if(event.key.toLowerCase()==='m'&&!event.repeat){
    event.preventDefault();setManualMode(v=>!v);return;
   }
   if(manualMode){
    if(event.key==='Escape')setManualMode(false);
    return;
   }
   const direction=event.key==='ArrowRight'?1:event.key==='ArrowLeft'?-1:0;
   if(!direction)return;
   event.preventDefault();
   if(event.shiftKey)stepFinding(direction);
   else changePage(page+direction);
  }
  window.addEventListener('keydown',navigate);
  return ()=>window.removeEventListener('keydown',navigate);
 });
 const coverage=chosen?.analysis?coverageCheck(findings,chosen.selected,chosen.manual,purpose,['txt','csv','docx'].includes(chosen.analysis.kind)):null;
 const textOnly=chosen?.analysis?.pages.length===0;
 const unlocatedSelected=findings.filter(f=>!textOnly&&!f.boxes.length&&chosen?.selected.includes(f.id)).length;
 const automaticHigh=findings.filter(f=>(textOnly||f.boxes.length>0)&&!requiresManualReview(f)&&groups.some(g=>g.category===f.category&&g.mandatory)).length;
 const highCovered=Math.max(0,automaticHigh-(coverage?.missingHigh.length??0));
 const needsHuman=coverage?.unresolvedReview.length??0;
 const canLocateUnresolved=coverage?.missingHigh.some(f=>f.boxes.length>0&&selectableFinding(f))||coverage?.unresolvedReview.some(f=>f.boxes.length>0&&selectableFinding(f));
 const demoStep=chosen?.output?3:chosen?.analysis?2:entries.length?1:0;
 const editing=Boolean(chosen?.analysis);
 const cancelButton=busy&&<button className="btn" onClick={()=>operation.current?.abort(new DOMException('Cancelled by user','AbortError'))}>Cancel processing</button>;
 const controls= <div className="workspace-controls" id="workspace-settings"><label>Sharing purpose <select aria-label="Sharing purpose" value={purpose} disabled={busy} onChange={e=>{setPurpose(e.target.value as SharingPurpose);setFocusedId(undefined);setPriorityFilter(null);setEntries(es=>es.map(v=>({...v,output:undefined,selected:v.analysis?autoSelectHighPriority(v.analysis.findings,e.target.value as SharingPurpose,v.analysis.kind):v.selected,status:'Sharing purpose changed — review and re-export'})));}}>{Object.entries(PURPOSES).map(([key,label])=><option key={key} value={key}>{label}</option>)}</select></label><label>{t('ui')} <select aria-label="Interface language" value={uiLang} disabled={busy} onChange={e=>setUiLang(e.target.value as 'en'|'kn')}><option value="en">English</option><option value="kn">ಕನ್ನಡ</option></select></label><label>{t('ocr')} <select aria-label={t('ocr')} disabled={busy} value={lang} onChange={e=>setLang(e.target.value)}><option value="eng">English</option><option value="hin">Hindi printed OCR — experimental</option><option value="kan">Kannada printed OCR — experimental</option><option value="eng+kan">English + Kannada — experimental</option><option value="eng+hin+kan">English + Hindi + Kannada — experimental</option></select></label><div>{editing&&chosen&&<button className="text-link" disabled={busy} onClick={()=>remove(chosen.id)}><X size={15}/>Remove current file</button>}<button className="text-link"  disabled={busy||!entries.length} onClick={()=>{clearAll();setEntries([]);setActive('');resetView();}}><Trash2 size={15}/> Clear workspace</button>{(!editing||entries.some(e=>!e.analysis))&&<button className="btn" disabled={busy||!entries.some(e=>!e.analysis)} onClick={run}>{busy?<LoaderCircle className="spin" size={17}/>:<ScanLine size={17}/>} {t('analyze')}</button>}{!editing&&cancelButton}</div></div>;
 const fileTitle=chosen&&<div className="editor-file"><FileText size={17}/>{entries.length>1?
  <select aria-label="Active document" disabled={busy} value={chosen.id} onChange={e=>openDocument(e.target.value)}>
   {entries.map(e=><option key={e.id} value={e.id}>{e.file.name}</option>)}
  </select>:<strong title={chosen.file.name}>{chosen.file.name}</strong>}
  <button aria-label="Add documents" title="Add documents" disabled={busy} onClick={()=>input.current?.click()}><Plus size={17}/></button>
 </div>;
 const displayGroups=chosen?.analysis?groups:rankGroups(DEFAULT_CATEGORIES.map(category=>({category,page:0})),purpose);
 const guides:Record<string,string>={upload:'Upload a PDF, PNG, JPEG, TXT, CSV or text-only DOCX, then choose Analyze. Files stay in this tab and expire after 15 minutes. PDFs have no fixed page-count cap; larger files take longer and may exceed available browser resources.',ocr:'Printed English and Kannada OCR use local Tesseract. Mixed language recognition is experimental. Poor scans and handwriting may be unreadable; uncertain regions require manual review. Empty OCR is never proof of safety.',priorities:'Current purpose: '+PURPOSES[purpose]+'. High findings must be covered before sharing clearance. Medium and Low are optional. Each tier starts at #1; repeated categories are grouped. Change Sharing purpose to see the rule-based reasons. Uncertain findings remain manual-review items.',medical:'Blood Group: A+ is medical information; Grade: A+ is academic. Labelled health fields are High for public sharing. For an authorized healthcare recipient, needed clinical information can remain optional. Patient and record identifiers remain High. Unlabelled medical prose may be missed.',manual:'Use ← / → to switch pages, or Shift + ← / → to move between findings. Choose Mark region or press M for manual selection. Drag over the sensitive pixels, then edit X/Y to move the rectangle or Width/Height to resize it. Delete removes an individual rectangle. The canvas shows a preview. Check the saved file after export.',export:'Redact & verify creates a new file and inspects its actual bytes. FLAG means detected required exposure remains. UNVERIFIED means checks or review are incomplete. SCOPED_CLEAR covers only the listed checks, not every possible disclosure. Reopen and inspect the downloaded file.'};
 return <div className={editing?"workspace editing":"workspace"}><header className="app-header"><a className="logo" href="/"><span><ShieldCheck/></span>ShareShield</a>{editing&&fileTitle}<div className="app-header-actions">{editing&&<span className="local-badge"><LockKeyhole size={14}/>On this device</span>}<button type="button" className="priority-global-button" onClick={()=>setPrioritiesOpen(true)} aria-haspopup="dialog" aria-label="Open Priorities"><ListOrdered size={17}/> {t('showPriorities')}</button> {editing&&<button type="button" aria-label="Workspace settings" title="Workspace settings" onClick={()=>document.getElementById('workspace-settings')?.scrollIntoView({block:'center'})}><Settings2 size={17}/></button>}<button type="button" aria-label="Help"  title="Help" onClick={()=>setGuideOpen(true)}><HelpCircle size={18}/></button>{!editing&&<a href="/" className="back"><ArrowLeft size={15}/> Back to website</a>}</div></header>
 <main className="app-main">{!editing&&<><div className="app-intro"><div><div className="eyebrow">DOCUMENT WORKSPACE</div><h1>Redact. Review. Share.</h1><p>Aadhaar, PAN, account numbers and other reliable high-priority matches are redacted automatically. Review the result before sharing.</p></div><div className="local-status"><span className="live-dot"/> LOCAL PROCESSING<small>Your document stays in this browser tab.<br/>Files expire from the workspace after 15 minutes.</small></div></div>
 {demoOpen&&<section className="judge-demo" aria-label="Guided demonstration"><div className="judge-demo-head"><div><span className="eyebrow">PRESENTATION MODE · FICTIONAL DATA</span><h2>Follow a real redaction from start to finish.</h2><p>High-priority findings are selected automatically. Review the exported bytes and remaining uncertainties.</p></div><button type="button" onClick={()=>setDemoOpen(false)} aria-label="Close demo tour"><X size={18}/></button></div>
 <div className="judge-steps">{[['01','Load fictional PDF','Use the built-in sample; choose English OCR.'],['02','Detect & decide','Analyze, open Priorities, then approve the fields to remove.'],['03','Export & verify','Inspect the output and the actual scoped verification status.']].map(([n,label,detail],i)=><div className={demoStep===i?'judge-step current':demoStep>i?'judge-step complete':'judge-step'} key={n}><span>{demoStep>i?<Check size={16}/>:n}</span><div><strong>{label}</strong><small>{detail}</small></div></div>)}</div>
 <div className="judge-demo-actions">{entries.length===0?<button type="button" className="btn" disabled={busy} onClick={async()=>{try{add([await syntheticFile()]);}catch{setNotice('Could not create the sample.');}}}>Load the demo PDF <ArrowRight size={17}/></button>:chosen?.analysis?<button type="button" className="btn secondary" onClick={()=>setPrioritiesOpen(true)}>Review the priority tiers <ListOrdered size={16}/></button>:<span>Next: choose Auto-redact documents.</span>}<small>Kannada scans are experimental. Select Kannada in OCR language and manually check both addresses.</small></div></section>}
 <div className="workspace-note"><LockKeyhole size={16}/><span>Browser-local processing · Evaluation release. Review unclear text and every exported page.</span><button className="text-link" disabled={busy} onClick={async()=>{try{add([await syntheticFile()]);}catch{setNotice('Could not create the sample.');}}}>Try a sample</button></div>
 <ol className="workflow-steps" aria-label="Redaction workflow">{['Upload','Auto-redact','Review & download'].map((label,i)=><li key={label} aria-current={Math.min(demoStep,2)===i?'step':undefined}><span>{i+1}</span>{label}</li>)}</ol>
 <section className={'upload-zone '+(drag?'dragging':'')} onDragOver={e=>{e.preventDefault();setDrag(true);}} onDragLeave={()=>setDrag(false)} onDrop={e=>{e.preventDefault();setDrag(false);add([...e.dataTransfer.files]);}}>
 <UploadCloud size={30}/><div><h2>{t('upload')}</h2><p>PDF, DOCX (text-only), PNG, JPEG, TXT & CSV · 8 MB per file · no fixed PDF page limit</p></div><button className="btn secondary" disabled={busy} onClick={()=>input.current?.click()}><Plus size={16}/> Browse files</button></section>
 </>}<input ref={input} aria-label="Choose documents" hidden multiple type="file" accept=".pdf,.docx,.png,.jpg,.jpeg,.txt,.csv" onChange={e=>{add([...e.target.files??[]]);e.target.value='';}}/>
 {notice&&<p role="alert" className="error">{notice}</p>}
 {!editing&&controls}
 {entries.length>0?<div className="document-layout">{!editing&&<aside className="document-list"><h2>Documents <span>{entries.length}</span></h2>{entries.map(e=><div key={e.id} className={'document-item '+(chosen?.id===e.id?'active':'')}><button disabled={busy} onClick={()=>{openDocument(e.id);}}><FileText size={20}/><span><strong>{e.file.name}</strong><small>{e.error?'Needs attention':e.status}</small></span></button><button className="remove" disabled={busy} aria-label={'Remove '+e.file.name} onClick={()=>remove(e.id)}><X size={14}/></button></div>)}</aside>}<div className="document-work">
 {!editing&&<div className="work-title"><div><div className="eyebrow">REVIEW YOUR DOCUMENT</div><h2>{chosen?.file.name}</h2></div>{chosen?.analysis&&<span className="tag">{chosen.analysis.language} OCR</span>}</div>}
 {chosen?.error&&<div role="alert" className="error"><AlertTriangle size={17}/>{chosen.error}</div>}
 {busy&&<div className="processing" role="status"><LoaderCircle className="spin" size={18}/>{chosen?.status}{editing?cancelButton:<span>Processing real document bytes</span>}</div>}
 {!chosen?.analysis?<div className="empty-work"><ScanLine size={42}/><h3>Ready to redact</h3><p>Choose Auto-redact documents to detect sensitive fields and create a redacted copy.</p></div>:<>
 <div className={'studio'+(showPanel?' with-panel':'')+(textOnly?' text-studio':'')} ref={editor}>
  <ReviewCanvas key={chosen.id} analysis={chosen.analysis} page={page} selected={selectedSet}
   manual={chosen.manual} focused={activeFinding} busy={busy} compare={compare} panel={showPanel}
   uncoveredAadhaar={findings.filter(f=>f.category.startsWith('AADHAAR_')&&!isVirtualId(f)&&f.boxes.length&&selectableFinding(f)&&
    (coverage?.missingHigh.some(m=>m.id===f.id)||coverage?.unresolvedReview.some(m=>m.id===f.id)))}
   marking={manualMode} markLabel={t('mark')} changePage={changePage}
   setCompare={value=>{setCompare(value);setComparePanel(false);}}
   togglePanel={()=>setComparePanel(v=>!v)} toggleMark={()=>setManualMode(v=>!v)}
   onDraw={box=>update(chosen.id,{manual:[...chosen.manual,{page,box}],output:undefined})}
   onToggle={toggle}/>
  {showPanel&&<aside className="inspector" aria-label="Findings">
   <div className="inspector-top">
    <div><h2>Findings</h2><span>{chosen.selected.length} of {findings.length} selected</span></div>
    <progress aria-label="Findings selected" max={findings.length||1} value={chosen.selected.length}/>
   </div>
   <div className="pick-actions"><button type="button" disabled={busy||!canLocateUnresolved} onClick={focusNextUnresolved}>Locate next unresolved</button><button type="button" disabled={busy||!(coverage?.missingHigh.some(f=>f.boxes.length>0&&selectableFinding(f)))} onClick={selectRemainingRequired}>Select required located ({coverage?.missingHigh.filter(f=>f.boxes.length>0&&selectableFinding(f)).length??0})</button><button disabled={busy} onClick={selectGroup}>{priorityFilter===null?t('all'):'Select shown'}</button><button disabled={busy} onClick={()=>update(chosen.id,{selected:[],output:undefined})}>{t('clear')}</button></div>
   {priorityFilter===null&&unrankedManualCount>0&&<button type="button" className="uncertain-review-toggle" aria-expanded={showUncertainReview} onClick={()=>setShowUncertainReview(v=>!v)}><AlertTriangle size={14}/>{showUncertainReview?'Hide uncertain OCR regions':'Review '+unrankedManualCount+' uncertain OCR regions'} <span>(not cleared)</span></button>}{priorityFilter!==null&&<div className="priority-filter"><span>{priorityFilter==='manual'?t('manualGroup'):priorityFilter==='ocr'?'Uncertain OCR':friendlyName(priorityFilter.replaceAll('_',' '))}</span><button type="button" onClick={()=>setPriorityFilter(null)}>{t('showAll')}</button></div>}
   <div className="finding-scroll">
    {visibleFindings.length?visibleFindings.map(f=>{
     const group=groups.find(g=>g.category===f.category);
     const label=f.category.replaceAll('_',' ');
     const review=requiresManualReview(f);
     return <article className="finding-card" aria-current={activeFinding===f?'true':undefined}
      data-region-count={f.boxes.length} id={'finding-'+f.id} key={f.id}>
      <input type="checkbox" disabled={busy||!selectableFinding(f)} aria-label={'Select '+label+' on page '+(f.page+1)}
       checked={selectableFinding(f)&&selectedSet.has(f.id)} onChange={()=>toggle(f.id)}/>
      <div className="finding-content">
       <button className="locate-row" aria-label={'Locate '+label+' on page '+(f.page+1)} onClick={()=>jump(f)}>
        <span>{friendlyName(label)}</span><small>{textOnly?'':'p. '+(f.page+1)}</small>
        <code>{f.preview}</code>
        <span className={review?'review-tag':'tier-tag'}>{review?'Review':group?.tier.toLowerCase()}</span>
       </button>
       <h3 className="sr-only">{label}</h3>
       {!textOnly&&!f.boxes.length&&<small>Position unknown · Check page {f.page+1} manually</small>}
       <details className="finding-info"><summary>Details <ChevronDown size={12}/></summary>
        <b>{group?group.tier+' #'+group.rank:'Manual review'} · {review?t('mandatory'):group?.mandatory?'Required':'Optional'}</b>
        <small>{f.recognition_source==='trained_ai'?'Trained AI · manual review required':`Detection confidence ${Math.round(f.detection_confidence*100)}%`}{f.ocr_confidence!==undefined?` · OCR ${Math.round(f.ocr_confidence*100)}%`:''}</small><small>{f.validation?`${f.validation.method}: ${f.validation.status}. ${f.validation.detail}`:isUncertainOcrRegion(f)?'Validation not available for uncertain OCR.':'Structural validation not performed.'}</small><small>Recognition: {f.recognition_source==='both'?'deterministic + trained AI':f.recognition_source==='trained_ai'?'trained AI':'deterministic'}</small><small>{f.confidence_meaning??'Recognition confidence is heuristic, not proof of identity or privacy clearance.'}</small>{f.source_context&&<small>{f.source_context}</small>}{f.classification_conflict&&<small role="note">Classification conflict: deterministic {f.category.replaceAll('_',' ')}; trained AI suggests {f.classification_conflict.suggested_category.replaceAll('_',' ')}. Original category retained; manual review required.</small>}<p>{groups.find(g=>g.category===f.category)?.reason} {f.reason} · Page {f.page+1}</p>
       </details>
      </div>
     </article>
    }):<div className="no-findings"><Check size={22}/><p>No fields in this view. Check the original for missed details.</p></div>}
   </div>
  </aside>}
  <div className="review-dock">
   <div className="stepper">
    <button aria-label="Previous priority" disabled={categoryIndex<=0} onClick={()=>stepPriority(-1)}><ChevronLeft/></button>
    <button className="step-name" title="Choose priority" onClick={()=>setPrioritiesOpen(true)}>
     <span>Priority {categoryIndex>=0?(categoryIndex+1)+' / '+categories.length:''}</span>
     <b>{currentCategory?currentCategory==='manual'?'Manual review':currentCategory==='ocr'?'Uncertain OCR':friendlyName(currentCategory.replaceAll('_',' ')):'All priorities'}</b>
    </button>
    <button aria-label="Next priority" title="Next priority" disabled={categoryIndex+1>=categories.length} onClick={()=>stepPriority(1)}><ChevronRight/></button>
   </div>
   <div className="stepper">
    <button aria-label="Previous finding" disabled={findingIndex<=0} onClick={()=>stepFinding(-1)}><ChevronLeft/></button>
    <div className="step-name" aria-live="polite">
     <span>{findingIndex>=0?'Finding '+(findingIndex+1)+' / '+visibleFindings.length:visibleFindings.length+' findings'}</span>
     <b>{activeFinding?(textOnly?activeFinding.preview:'Page '+(activeFinding.page+1)):visibleFindings.length?'Start review':'No fields'}</b>
    </div>
    <button className="next-field" aria-label="Next finding" title="Next finding" disabled={findingIndex+1>=visibleFindings.length} onClick={()=>stepFinding(1)}><ChevronRight/></button>
   </div>
   {compare&&!showPanel&&<button className="show-panel" onClick={()=>setComparePanel(true)}><PanelRight/>Findings · {chosen.selected.length}/{findings.length}</button>}
   <div className="export-actions">
    {chosen.output&&<button className="view-result" onClick={()=>report.current?.scrollIntoView({block:'start'})}><Eye size={16}/>View export · {chosen.output.report.status.replace('_',' ')}</button>}
    <button className="btn" disabled={busy} onClick={apply}><ShieldCheck size={17}/> {t('redact')} <ArrowRight size={16}/></button>
   </div>
  </div>
 </div>
 <section className="coverage-line" aria-label="Pre-export coverage preview" aria-live="polite">
  <span>{highCovered}/{automaticHigh} High findings covered</span><span>{needsHuman} unresolved reviews</span>
  {unlocatedSelected>0&&<strong>{unlocatedSelected} selected without a pixel location</strong>}
  {chosen.analysis.kind==='docx'&&<strong>Text-only export · images, styles and signatures are discarded.</strong>}
  {chosen.analysis.kind==='pdf'&&<span>PDF export discards searchable text, forms and attachments.</span>}
 </section>
 {controls}
 <div className="region-list">{chosen.manual.length>0&&<button className="text-link" disabled={busy} onClick={()=>update(chosen.id,{manual:chosen.manual.slice(0,-1),output:undefined})}>Undo last manual region ({chosen.manual.length})</button>}{chosen.manual.map((m,i)=><fieldset key={i} className="manual-editor"><legend>Manual region {i+1} · page {m.page+1}</legend>{(['x','y','width','height'] as const).map(key=><label key={key}>{key}<input aria-label={`Region ${i+1} ${key}`} type="number" disabled={busy} value={Math.round(m.box[key])} onChange={e=>editManual(i,key,Number(e.target.value))}/></label>)}<button type="button" disabled={busy} onClick={()=>{changePage(m.page);editor.current?.scrollIntoView({block:"start"});}}>Locate</button><button type="button" disabled={busy} aria-label={'Remove region '+(i+1)} onClick={()=>update(chosen.id,{manual:chosen.manual.filter((_,j)=>i!==j),output:undefined})}>Delete</button></fieldset>)}</div>
 <details className="limitations"><summary>Analysis notes & limitations ({chosen.analysis.warnings.length})</summary><ul>{chosen.analysis.warnings.map((w,i)=><li key={i}>{w}</li>)}</ul></details>
 {chosen.output&&<section className="report" ref={report} aria-live="polite"><div className="eyebrow">02 / EXPORTED-FILE EVIDENCE</div><div className="report-heading"><h2 className={chosen.output.report.status}>{chosen.output.report.status.replace('_',' ')}</h2><a className={chosen.output.report.status==='SCOPED_CLEAR'?'btn':'btn review-download'} href={chosen.output.url} download={chosen.output.filename} onClick={e=>{if(chosen.output?.report.status!=='SCOPED_CLEAR'&&!window.confirm('This file is NOT cleared for sharing. Download only for private review and further redaction?'))e.preventDefault();}}><Download size={17}/>{chosen.output.report.status==='SCOPED_CLEAR'?'Download scoped-checked file':'Download for review (NOT CLEARED)'}</a></div>{/\.pdf$/i.test(chosen.output.filename)&&<ExportedPdfPreview url={chosen.output.url}/>}{/\.png$/i.test(chosen.output.filename)&&<img alt="Actually exported redacted image, not highlight overlay" src={chosen.output.url} style={{maxWidth:'100%',maxHeight:460,objectFit:'contain'}}/>}<p>{chosen.output.report.status==='FLAG'?`${chosen.output.report.remaining_count} residual check hit(s), potentially overlapping. Sensitive information remains: review the uncovered original findings and exported pages before sharing.`:chosen.output.report.status==='UNVERIFIED'?'No confirmed matches were reported, but some checks are incomplete. This file is not cleared for sharing.':'Configured checks completed without detecting residual candidates within the declared scope.'}</p>{chosen.output.report.status!=='SCOPED_CLEAR'&&<div className="report-next-actions">
  {canLocateUnresolved&&<button type="button" disabled={busy} onClick={focusNextUnresolved}>Locate next unresolved source finding</button>}
  <small>{textOnly?'Review the exported text and the checks below.':'Inspect the exported pages for missed text, portraits and unreadable codes. Use Manual selection (M) on the original to cover anything missed, then export again.'}</small></div>}{chosen.output.report.residual_findings?.length>0&&<div className="residual-evidence" role="alert"><strong>{chosen.output.report.remaining_count?'Remaining candidates':'Uncertain readings for review'} — original values hidden</strong><p>Locate these categories in the exported file and cover the complete affected area before sharing.</p><ul>{chosen.output.report.residual_findings.slice(0,20).map((f,i)=><li key={i}><b>{f.selected_categories?.length?'Selected '+f.selected_categories.map(c=>c.replaceAll('_',' ').toLowerCase()).join(' / '):f.category.replaceAll('_',' ')}</b><span>{f.page?('Page '+f.page+' · '):''}{f.source}{f.review_only?' · uncertain reading, inspect manually':''}</span>{f.page>0&&f.page<=chosen.analysis!.pages.length&&<button type="button" onClick={()=>{changePage(f.page-1);setManualMode(true);editor.current?.scrollIntoView({block:'start'});}}>Mark on page {f.page}</button>}</li>)}</ul>{chosen.output.report.residual_findings.length>20&&<small>Additional matches are included in the downloaded verification JSON.</small>}</div>}{chosen.output.report.checks.map((c,i)=><div className="report-check" key={i}><span>{c.status==='passed'?<Check size={17}/>:<AlertTriangle size={17}/>}<b>{c.name}</b><small>{c.detail}</small></span><strong>{c.status}</strong></div>)}<p className="scope"><b>Scope:</b> {chosen.output.report.scope}</p><details><summary>Warnings, export hash & report</summary><ul>{chosen.output.report.warnings.map((w,i)=><li key={i}>{w}</li>)}</ul><code className="hash">SHA-256 {chosen.output.report.sha256}</code><button className="text-link" onClick={()=>{const url=URL.createObjectURL(new Blob([JSON.stringify(chosen.output!.report,null,2)],{type:'application/json'}));const a=document.createElement('a');a.href=url;a.download='shareshield-verification.json';a.click();setTimeout(()=>URL.revokeObjectURL(url),1000);}}>Download verification JSON</button></details></section>}
 </>}
 </div></div>:<section className="empty-batch"><span>01 <FileText/></span><span>02 <ScanLine/></span><span>03 <ShieldCheck/></span><h2>Your documents will appear here</h2><p>Add a file above, then choose Auto-redact documents.</p></section>}

 {prioritiesOpen&&<div className="priority-backdrop" onMouseDown={event=>{if(event.target===event.currentTarget)setPrioritiesOpen(false);}}><section role="dialog" aria-modal="true" aria-labelledby="priority-dialog-title" aria-describedby="priority-dialog-description" className="priority-dialog">
 <header className="priority-dialog-header"><div><span className="eyebrow">SHARESHIELD / REVIEW ORDER</span><h2 id="priority-dialog-title">{t('priorityTitle')}</h2><p id="priority-dialog-description">{t('prioritySummary')}</p><p className="priority-document-name">{chosen?.file.name}</p></div><button type="button" aria-label="Close priorities" autoFocus onClick={()=>setPrioritiesOpen(false)}><X size={20}/></button></header>
 <div className="priority-dialog-list">
 {(['HIGH','MEDIUM','LOW'] as Tier[]).map(tier=><section key={tier} className="priority-tier" aria-label={tier+' priority'}><h3>{tier} — {tier==='HIGH'?'MANDATORY':'OPTIONAL'} REDACTION</h3>{displayGroups.filter(g=>g.tier===tier).map(g=>{const matches=chosen?.analysis?findings.filter(f=>f.category===g.category):[];const pages=[...new Set(matches.map(f=>f.page+1))];return <div className="priority-dialog-row" key={g.category}><span className="priority-index">#{g.rank}</span><div className="priority-dialog-description"><strong>{g.category.replaceAll('_',' ')}</strong><small>{chosen?.analysis?matches.length+' occurrence(s) · page '+pages.join(', '):'Default example · rankings change by purpose'}</small><small>{g.reason}</small>{matches.length>0&&<small>{matches.filter(f=>chosen?.selected.includes(f.id)).length}/{matches.length} selected · confidence {Math.round(Math.min(...matches.map(f=>f.detection_confidence))*100)}%{matches.some(requiresManualReview)?' · Manual review required':''}</small>}</div><button type="button" disabled={busy||!matches.length} onClick={()=>selectCategory(g.category)}>Select category</button><button type="button" disabled={!matches.length} onClick={()=>focusPriority(g.category)}>{t('showGroup')}</button></div>})}{!displayGroups.some(g=>g.tier===tier)&&<p>No detected categories in this tier. This does not prove absence.</p>}</section>)}
 {reviewQueue.length>0&&<div className="priority-dialog-row priority-dialog-manual"><span className="priority-index"><AlertTriangle size={17}/></span><div className="priority-dialog-description"><strong>{t('manualGroup')}</strong><small>{reviewQueue.length} separate review candidate(s)</small></div><button type="button" onClick={()=>focusPriority('manual')}>{t('showGroup')}</button></div>}
 </div><footer className="priority-dialog-footer"><p>Priorities organize detected results; they do not verify identity or guarantee complete detection.</p><button type="button" onClick={()=>{setPriorityFilter(null);setPrioritiesOpen(false);}}>{t('showAll')}</button></footer>
 </section></div>}
 {guideOpen&&<div className="priority-backdrop"><section role="dialog" aria-modal="true" aria-label="Workspace help" className="priority-dialog"><header className="priority-dialog-header"><h2>Workspace help</h2><button autoFocus onClick={()=>setGuideOpen(false)} aria-label="Close help"><X/></button></header><p>Local rule-based guide · no generative AI or paid API</p><nav className="guide-topics">{Object.keys(guides).map(topic=><button key={topic} aria-pressed={guideTopic===topic} onClick={()=>setGuideTopic(topic)}>{topic}</button>)}</nav><p className="guide-answer">{guides[guideTopic]}</p><p>{findings.length} current findings · {groups.filter(g=>g.mandatory).reduce((n,g)=>n+g.findings.length,0)} High-priority occurrences · {chosen?.selected.length??0} selected.</p></section></div>}
 <footer className="app-footer"><span>ShareShield</span><span>Assisted privacy review. No guarantee of complete detection.</span></footer></main></div>
}

