import assert from 'node:assert/strict';
import {fileURLToPath} from 'node:url';
import {chromium} from 'playwright';
const browser=await chromium.launch({executablePath:process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE,headless:true,args:['--no-sandbox']});
try{
 const page=await browser.newPage();page.setDefaultTimeout(180000);page.on('dialog',d=>d.accept());
 await page.route('https://**',route=>route.abort());
 await page.goto(process.env.TEST_URL??'http://127.0.0.1:4174/app');
 await page.locator('input[type=file]').setInputFiles(fileURLToPath(new URL('./fixtures/kannada-small.png',import.meta.url)));
 await page.getByLabel('Printed OCR language').selectOption('kan');
 await page.getByRole('button',{name:'Auto-redact documents',exact:true}).click();
 await page.getByRole('button',{name:'Select all',exact:true}).click();
 const names=page.getByRole('checkbox',{name:/Select KANNADA PERSONAL DETAIL REVIEW/});
 assert.ok(await names.count()>0,'small Kannada name should be recognized as a personal field');
 await page.getByRole('button',{name:'Redact & verify export',exact:true}).click();
 const link=page.locator('.report-heading a');await link.waitFor();
 const evidence=await page.evaluate(async urls=>{
  async function pixels(url){const im=await createImageBitmap(await(await fetch(url)).blob());const c=document.createElement('canvas');c.width=im.width;c.height=im.height;const x=c.getContext('2d');x.drawImage(im,0,0);return x.getImageData(0,0,c.width,c.height);}
  const source=await pixels(urls.source),output=await pixels(urls.output);
  return [[145,100,260,34],[80,180,260,34],[80,215,340,34]].map(([x,y,w,h])=>{
   let ink=0,covered=0;
   for(let row=y;row<y+h;row++)for(let col=x;col<x+w;col++){
    const i=(row*source.width+col)*4;
    if(source.data[i]<100&&source.data[i+1]<100&&source.data[i+2]<100){ink++;if(output.data[i]===0&&output.data[i+1]===0&&output.data[i+2]===0)covered++;}
   }
   return {ink,covered};
  });
 },{source:await page.locator('.preview-area img').getAttribute('src'),output:await link.getAttribute('href')});
 assert.ok(evidence.every(e=>e.ink>20&&e.covered===e.ink),JSON.stringify(evidence));
 console.log('PASS small Kannada name and wrapped address: every dark source pixel covered in saved output',evidence);
}finally{await browser.close();}
