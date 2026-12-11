import assert from 'node:assert/strict';
import {chromium} from 'playwright';
import QRCode from 'qrcode';
import jsQR from 'jsqr';
const browser=await chromium.launch({executablePath:process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE,headless:true,args:['--no-sandbox']});
try{
 const page=await browser.newPage();page.setDefaultTimeout(120000);page.on('dialog',d=>d.accept());
 await page.addInitScript(()=>Object.defineProperty(globalThis,'BarcodeDetector',{value:undefined,configurable:true}));
 // No CDN or remote model can supply the QR result.
 await page.route('https://**',route=>route.abort());
 await page.goto(process.env.TEST_URL??'http://127.0.0.1:4174/app');
 const bytes=await QRCode.toBuffer('https://example.test/private-fixture',{width:320,margin:4});
 await page.locator('input[type=file]').setInputFiles({name:'qr-fallback.png',mimeType:'image/png',buffer:bytes});
 await page.getByLabel('Printed OCR language').selectOption('eng');
 await page.getByRole('button',{name:'Auto-redact documents',exact:true}).click();
 await page.getByRole('checkbox',{name:'Select QR CODE on page 1',exact:true}).waitFor();
 await page.getByRole('button',{name:'Select all',exact:true}).click();
 await page.getByRole('button',{name:'Redact & verify export',exact:true}).click();
 const link=page.locator('.report-heading a');await link.waitFor();
 const pixels=await page.evaluate(async href=>{
  const image=await createImageBitmap(await (await fetch(href)).blob());
  const canvas=document.createElement('canvas');canvas.width=image.width;canvas.height=image.height;
  const ctx=canvas.getContext('2d');ctx.drawImage(image,0,0);
  return {width:canvas.width,height:canvas.height,data:Array.from(ctx.getImageData(0,0,canvas.width,canvas.height).data)};
 },await link.getAttribute('href'));
 assert.equal(jsQR(new Uint8ClampedArray(pixels.data),pixels.width,pixels.height),null);
 let black=0;for(let y=40;y<280;y++)for(let x=40;x<280;x++){
  const i=(y*pixels.width+x)*4;if(pixels.data[i]===0&&pixels.data[i+1]===0&&pixels.data[i+2]===0)black++;
 }
 assert.equal(black,240*240,'QR interior must be painted in reopened output');
 console.log('PASS packaged QR detection, selection and saved pixels without native API or network');
}finally{await browser.close();}
