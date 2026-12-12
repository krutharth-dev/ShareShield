import assert from 'node:assert/strict';
import {chromium} from 'playwright';
import {PDFDocument,StandardFonts,rgb} from 'pdf-lib';

const pdf=await PDFDocument.create();
const regular=await pdf.embedFont(StandardFonts.Helvetica);
const bold=await pdf.embedFont(StandardFonts.HelveticaBold);
const serif=await pdf.embedFont(StandardFonts.TimesRomanBold);
const ink=rgb(.11,.15,.24);
for(let n=0;n<3;n++){
 const sheet=pdf.addPage([480,620]);
 const line=(text,x,y,size,font=regular)=>sheet.drawText(text,{x,y,size,font,color:ink});
 const rule=y=>sheet.drawLine({start:{x:40,y},end:{x:440,y},thickness:.65,color:rgb(.72,.75,.8)});
 line('Riverview College',40,540,32,serif);
 line('OFFICE OF ACADEMIC RECORDS',40,512,11,bold);
 rule(490);
 line(['Student information','Bank details','Identity record'][n],40,440,21,serif);
 const fields=[
  [['Student ID','RV-2048'],['Programme','Computer Science'],['Aadhaar','2345 6789 0124'],['Email','ananya@example.test']],
  [['Bank account number','123456789012'],['Branch','Campus']],
  [['Aadhaar','2345 6789 0124'],['Programme','Computer Science']]
 ][n];
 fields.forEach(([label,value],i)=>{
  const y=385-i*54;
  line(label+':',40,y,13,bold);line(value,215,y,14);rule(y-18);
 });
 line('Academic year 2026',40,50,11);line(String(n+1)+' / 3',405,50,11);
}
const browser=await chromium.launch({executablePath:process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE,args:['--no-sandbox']});
const page=await browser.newPage({viewport:{width:1366,height:850},reducedMotion:'reduce'});
const button=name=>page.getByRole('button',{name,exact:true});
const selectedPage=()=>page.getByLabel('Preview page').inputValue();
const snapshot=async name=>{
 if(process.env.EDITOR_SCREENS)await page.screenshot({path:process.env.EDITOR_SCREENS+'/'+name+'.png'});
};
try{
 await page.route('https://**',r=>r.abort());
 await page.goto('http://127.0.0.1:4174/app');
 await page.getByLabel('Printed OCR language').selectOption('eng');
 await page.locator('input[type=file]').setInputFiles({name:'Student record.pdf',mimeType:'application/pdf',buffer:Buffer.from(await pdf.save())});
 await button('Auto-redact documents').click();
 await page.waitForFunction(()=>document.querySelector('.export-actions .btn:enabled'),null,{timeout:180000});
 await snapshot('single');
 assert.equal(await page.locator('.finding-card').filter({hasText:'AADHAAR'}).count(),2,
  'The two printed numbers must each have one row, even when OCR tiles clip the digits');
 await page.keyboard.press('ArrowRight');
 assert.equal(await selectedPage(),'1');
 await page.keyboard.press('ArrowLeft');
 assert.equal(await selectedPage(),'0');
 const selected=await page.locator('.finding-card input:checked').count();
 await button('Next page').click();
 assert.equal(await selectedPage(),'1');
 await button('Previous page').click();
 assert.equal(await selectedPage(),'0');
 await button('Go to page 3').click();
 assert.equal(await selectedPage(),'2');
 await button('Next priority').click();
 assert.equal(await selectedPage(),'0');
 await button('Next finding').click();
 assert.equal(await selectedPage(),'2');
 await page.keyboard.press('Shift+ArrowLeft');
 assert.equal(await selectedPage(),'0');
 await page.keyboard.press('Shift+ArrowRight');
 assert.equal(await selectedPage(),'2');
 await button('Compare').click();
 assert.equal(await page.locator('.sheet-pane').count(),2);
 assert.equal(await page.locator('.sheet-pane:first-child .finding-box').count(),0);
 assert.ok(await page.locator('.sheet-pane:last-child .finding-box').count());
 await snapshot('compare');
 await button('Zoom in').click();
 await button('Zoom in').click();
 const panes=page.locator('.sheet-scroll');
 await page.waitForFunction(()=>[...document.querySelectorAll('.sheet-scroll')].every(el=>el.scrollHeight>el.clientHeight+100));
 for(const [side,y] of [[0,50],[1,100]]){
  await panes.nth(side).evaluate((el,top)=>{el.scrollTop=top;},y);
  await page.waitForFunction(top=>[...document.querySelectorAll('.sheet-scroll')].every(el=>el.scrollTop===top),y);
 }
 await button('Fit to page').click();
 await button('Previous finding').click();
 assert.equal(await selectedPage(),'0');
 await button('Next priority').click();
 assert.equal(await selectedPage(),'1');
 await button('Previous priority').click();
 assert.equal(await selectedPage(),'0');
 await button('Single').click();
 await button('Show all findings').click();
 assert.equal(await page.locator('.finding-card input:checked').count(),selected);
 await page.setViewportSize({width:390,height:844});
 await page.waitForFunction(()=>document.querySelector('.preview-area').clientWidth<=innerWidth);
 await snapshot('mobile');
 assert.ok(await page.locator('.review-dock').evaluate(el=>el.getBoundingClientRect().bottom<=innerHeight+1));
 assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth));
 await button('Compare').click();
 await snapshot('mobile-compare');
 assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth));
 await page.setViewportSize({width:320,height:740});
 assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth));
 await button('Toggle findings').click();
 await page.locator('.finding-card input').first().click();
 assert.equal(await page.locator('.finding-card input:checked').count(),selected-1);
 assert.equal(await page.locator('.report').count(),0);
 await button('Redact match').click();
 assert.equal(await page.locator('.finding-card input:checked').count(),selected);
 assert.equal(await page.locator('.zone-toggle').count(),0,'A click on an existing mask must not reveal a field');
 await button('Manual selection (M)').click();
 assert.equal(await button('Mark region').getAttribute('aria-pressed'),'true');
 await page.keyboard.press('Escape');
 assert.equal(await button('Mark region').getAttribute('aria-pressed'),'false');
 await page.keyboard.press('m');
 assert.equal(await button('Mark region').getAttribute('aria-pressed'),'true');
 await button('Done').click();
}finally{await browser.close();}
