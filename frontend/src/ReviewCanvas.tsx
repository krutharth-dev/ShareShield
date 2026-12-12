import {useLayoutEffect, useRef, useState} from 'react';
import {ChevronLeft, ChevronRight, Columns2, File, FileText, Maximize, Minus, Plus, Scan, PanelRight} from 'lucide-react';
import type {Analysis, Box, Finding, Manual} from './processor';

type Props = {
 analysis: Analysis;
 page: number;
 selected: Set<string>;
 manual: Manual[];
 focused?: Finding;
 uncoveredAadhaar: Finding[];
 busy: boolean;
 compare: boolean;
 panel: boolean;
 marking: boolean;
 markLabel: string;
 changePage: (page: number) => void;
 setCompare: (value: boolean) => void;
 togglePanel: () => void;
 toggleMark: () => void;
 onDraw: (box: Box) => void;
 onToggle: (id: string) => void;
};

type Point = {x:number; y:number};
function rectangle(a:Point,b:Point):Box {
 return {x:Math.min(a.x,b.x),y:Math.min(a.y,b.y),width:Math.abs(a.x-b.x),height:Math.abs(a.y-b.y)};
}

export function ReviewCanvas({analysis,page,selected,manual,focused,uncoveredAadhaar,busy,compare,panel,marking,markLabel,
 changePage,setCompare,togglePanel,toggleMark,onDraw,onToggle}:Props){
 const [zoom,setZoom]=useState(1);
 const [draft,setDraft]=useState<{start:Point;end:Point;pointer:number}|null>(null);
 const views=useRef<(HTMLDivElement|null)[]>([]);
 // Scroll events from zoom/focus and mirrored movement can arrive after a
 // user has already scrolled the opposite pane. Do not echo those events.
 const synced=useRef(new WeakMap<HTMLDivElement,Point>());
 function scrollView(view:HTMLDivElement,x:number,y:number){
  view.scrollLeft=x;
  view.scrollTop=y;
  synced.current.set(view,{x:view.scrollLeft,y:view.scrollTop});
 }
 const [size,setSize]=useState({width:0,height:0});
 const {pages,findings}=analysis;
 const source=pages[page];
 const here=findings.filter(f=>f.page===page);
 const regions=manual.filter(m=>m.page===page);
 const exposed=uncoveredAadhaar.filter(f=>f.page===page);
 const active=focused?.page===page?focused:undefined;
 const sheetWidth=source?Math.max(1,Math.min(size.width-40,(size.height-40)*source.width/source.height))*zoom:0;
 const scale=sheetWidth/(source?.width||1);
 const position=(b:Box)=>({left:b.x/source.width*100+'%',top:b.y/source.height*100+'%',
  width:b.width/source.width*100+'%',height:b.height/source.height*100+'%'});

 useLayoutEffect(()=>{
  const view=views.current[0];
  if(!view)return;
  const measure=()=>setSize({width:view.clientWidth,height:view.clientHeight});
  measure();
  const observer=new ResizeObserver(measure);
  observer.observe(view);
  return ()=>observer.disconnect();
 },[compare,source]);
 useLayoutEffect(()=>{
  setDraft(null);
 },[page,compare,marking,busy,zoom]);
 useLayoutEffect(()=>{
  const target=active?.boxes[0];
  for(const view of views.current){
   if(!view)continue;
   scrollView(view,target?20+(target.x+target.width/2)*scale-view.clientWidth/2:0,
    target?20+(target.y+target.height/2)*scale-view.clientHeight/2:0);
  }
 },[active?.id,page,scale,compare]);
 useLayoutEffect(()=>{
  const thumb=document.querySelector<HTMLElement>('.page-strip [aria-current="page"]');
  if(thumb&&thumb.parentElement){
   const rail=thumb.parentElement;
   if(thumb.offsetTop<rail.scrollTop||thumb.offsetTop+thumb.offsetHeight>rail.scrollTop+rail.clientHeight)
    rail.scrollTop=thumb.offsetTop-rail.clientHeight/2+thumb.offsetHeight/2;
  }
 },[page,compare]);
 if(!source)return <div className="safe-text"><FileText size={38}/><h2>{analysis.filename}</h2>
  <p>Review the masked values in Findings. The original text stays hidden.</p></div>;

 function point(e:React.PointerEvent<HTMLDivElement>):Point{
  const r=e.currentTarget.getBoundingClientRect();
  return {x:Math.max(0,Math.min(1,(e.clientX-r.left)/r.width))*source.width,
   y:Math.max(0,Math.min(1,(e.clientY-r.top)/r.height))*source.height};
 }
 function drawEnd(e:React.PointerEvent<HTMLDivElement>){
  if(!draft||draft.pointer!==e.pointerId)return;
  const box=rectangle(draft.start,point(e));
  if(!busy&&marking&&box.width>3&&box.height>3)onDraw(box);
  setDraft(null);
 }
 function sheet(original:boolean,index:number){
  const editable=!compare||original;
  return <div className="sheet-pane" key={original?'original':'masked'}>
   {compare&&<strong className="sheet-label">{original?'Original':'Redacted preview'}</strong>}
   <div className="sheet-scroll" ref={el=>{views.current[index]=el;}}
    onScroll={e=>{
     const other=views.current[1-index];
     if(!compare||!other)return;
     const view=e.currentTarget,last=synced.current.get(view);
     synced.current.delete(view);
     if(last&&last.x===view.scrollLeft&&last.y===view.scrollTop)return;
     scrollView(other,view.scrollLeft,view.scrollTop);
    }}>
    <div className="sheet-center">
     <div className={'preview-area'+(editable&&marking?' drawing':'')} key={page}
      style={{width:sheetWidth,aspectRatio:source.width+'/'+source.height}}
      onPointerDown={e=>{
       if(!editable||busy||!marking||e.button!==0||!e.isPrimary)return;
       e.currentTarget.setPointerCapture(e.pointerId);
       const start=point(e);
       setDraft({start,end:start,pointer:e.pointerId});
      }}
      onPointerMove={e=>{if(draft?.pointer===e.pointerId)setDraft({...draft,end:point(e)});}}
      onPointerUp={drawEnd} onPointerCancel={()=>setDraft(null)} onLostPointerCapture={()=>setDraft(null)}>
      <img draggable={false} src={source.url} alt={original?'Original page '+(page+1):'Mask preview for page '+(page+1)+', not an exported file'}/>
      {here.flatMap(f=>f.boxes.map((b,i)=>{
       const checked=selected.has(f.id),current=active?.id===f.id;
       if(!checked&&!current&&!exposed.includes(f))return null;
       return <span aria-hidden="true" key={f.id+i} style={position(b)}
        className={'sheet-zone '+(checked?(original?'highlight':'finding-box'):'pending')+(current?' current':'')}/>;
      }))}
      {regions.map((m,i)=><span className={'sheet-zone '+(original?'highlight':'manual-box')} key={i} style={position(m.box)}/>)}
      {draft&&<span className="sheet-zone draft" style={position(rectangle(draft.start,draft.end))}/>}
      {!marking&&editable&&here.filter(f=>!selected.has(f.id)&&(exposed.includes(f)||active===f)).flatMap(f=>
       f.boxes.map((b,i)=><button type="button" key={f.id+':'+i} disabled={busy}
        className="zone-toggle" style={position(b)} title="Redact this field"
        aria-label={'Redact '+f.category.replaceAll('_',' ')+' on page '+(page+1)+', part '+(i+1)}
        onClick={()=>onToggle(f.id)}/>))}
     </div>
    </div>
   </div>
  </div>;
 }
 return <div className="canvas-frame">
  {!compare&&<nav className="page-strip" aria-label="Page thumbnails">
   <strong>Pages</strong><div>{pages.map((p,i)=><button key={i} type="button" aria-label={'Go to page '+(i+1)}
    aria-current={i===page?'page':undefined} onClick={()=>changePage(i)}>
    <span className="thumb-sheet" style={{aspectRatio:p.width+'/'+p.height}}>
     <img loading="lazy" src={p.url} alt="" draggable={false}/>
     {[...findings.filter(f=>f.page===i&&selected.has(f.id)).flatMap(f=>f.boxes),...manual.filter(m=>m.page===i).map(m=>m.box)].map((b,n)=>
      <i key={n} style={{left:b.x/p.width*100+'%',top:b.y/p.height*100+'%',width:b.width/p.width*100+'%',height:b.height/p.height*100+'%'}}/>)}
    </span><b>{i+1}</b>
   </button>)}</div>
  </nav>}
  <div className="canvas-main">
   <div className="canvas-tools">
    <div className="button-set page-buttons">
     <button aria-label="Previous page" disabled={!page} onClick={()=>changePage(page-1)}><ChevronLeft/></button>
     <select aria-label="Preview page" value={page} onChange={e=>changePage(Number(e.target.value))}>
      {pages.map((_,i)=><option key={i} value={i}>{i+1} / {pages.length}</option>)}
     </select>
     <button aria-label="Next page" disabled={page===pages.length-1} onClick={()=>changePage(page+1)}><ChevronRight/></button>
    </div>
    <div className="button-set view-switch">
     <button aria-pressed={!compare} onClick={()=>setCompare(false)}><File/>Single</button>
     <button aria-pressed={compare} onClick={()=>setCompare(true)}><Columns2/>Compare</button>
    </div>
    <div className="button-set zoom-buttons">
     <button aria-label="Zoom out" disabled={zoom<=.5} onClick={()=>setZoom(zoom-.25)}><Minus/></button>
     <button aria-label="Fit to page" title="Fit to page" onClick={()=>setZoom(1)}>{zoom===1?<Maximize/>:Math.round(zoom*100)+'%'}</button>
     <button aria-label="Zoom in" disabled={zoom>=4} onClick={()=>setZoom(zoom+.25)}><Plus/></button>
    </div>
    <button className="mark-tool" aria-pressed={marking} disabled={busy} aria-label={markLabel} title={markLabel+' · Manual selection (M)'} aria-keyshortcuts="M" onClick={toggleMark}><Scan/><span>{markLabel}</span></button>
    {compare&&<button aria-label="Toggle findings" title="Toggle findings" aria-pressed={panel} onClick={togglePanel}><PanelRight/></button>}
   </div>
   <div className={'sheet-grid'+(compare?' dual':'')}>{compare&&sheet(true,0)}{sheet(false,compare?1:0)}</div>
   <div className={'sheet-caption'+(marking?' marking':exposed.length?' exposed':'')} role="status">
    {marking?<><strong>Manual selection</strong> {compare?'Drag on the original.':'Drag over the area to redact.'}
     <button onClick={toggleMark}>Done</button></>:
     active&&!active.boxes.length?'No exact location. Use Mark region to cover the field manually.':
     exposed.length?<><strong>{exposed.length} unmasked Aadhaar {exposed.length===1?'match':'matches'} on this page.</strong>
      <button disabled={busy} onClick={()=>onToggle(exposed[0].id)}>Redact {exposed.length===1?'match':'next'}</button></>:
     <>Preview only · <button disabled={busy} onClick={toggleMark}>Manual selection (M)</button></>}
   </div>
  </div>
 </div>;
}
