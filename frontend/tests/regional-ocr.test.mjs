import test from 'node:test';
import assert from 'node:assert/strict';
import {planOcrTiles,mapTileBox} from '../src/ocr-rescue.ts';
import {detect} from '../src/detection.ts';
test('regional OCR covers the whole A4 raster with overlap and bounded enlargement',()=>{
 const tiles=planOcrTiles(1191,1684);assert.equal(tiles.length,4);
 for(const t of tiles){assert.ok(t.width*t.height*t.scale*t.scale<=5500001);assert.ok(t.scale>2);}
 assert.ok(tiles[0].x+tiles[0].width>tiles[1].x);
 assert.ok(tiles[0].y+tiles[0].height>tiles[2].y);
 const t=tiles[3];
 assert.deepEqual(mapTileBox({x:0,y:0,width:t.width*3,height:t.height*3},t,t.width*3,t.height*3),{x:t.x,y:t.y,width:t.width,height:t.height});
});
test('Kannada names without colons and wrapped addresses retain original spans',()=>{
 const s='ಹೆಸರು ಮಂಜುನಾಥ ಗೌಡ\nವಿಳಾಸ\nಮನೆ ಸಂಖ್ಯೆ ೧೨\nಹಾಸನ ಕರ್ನಾಟಕ ೫೭೩೨೦೧\nದಿನಾಂಕ: 12/01/2026';
 const hits=detect(s);
 for(const value of ['ಮಂಜುನಾಥ ಗೌಡ','ಮನೆ ಸಂಖ್ಯೆ ೧೨','ಹಾಸನ ಕರ್ನಾಟಕ ೫೭೩೨೦೧']){
  assert.ok(hits.some(f=>f.value===value&&s.slice(f.start,f.end)===value),value);
 }
 assert.ok(!hits.some(f=>f.value.includes('ದಿನಾಂಕ')));
 assert.equal(detect('ಹೆಸರು: [REDACTED]\nವಿಳಾಸ: [REDACTED]').length,0);
});

test('stacked bilingual ID labels preserve both name lines and DOB',()=>{
 const source="पिता का नाम / Father's Name\nSAMPLE FATHER\nSURNAME\nDate of Birth\n01/02/2001\nPUBLIC INFORMATION";
 const hits=detect(source);
 for(const value of ['SAMPLE FATHER','SURNAME','01/02/2001'])assert.ok(hits.some(f=>f.value===value&&source.slice(f.start,f.end)===value),value);
 assert.ok(!hits.some(f=>f.value==='PUBLIC INFORMATION'));
 assert.equal(detect('Name\n[REDACTED]\nDate of Birth\n[REDACTED]').length,0);
});

import {embeddedOcrRegions} from '../src/pdf-image-regions.ts';
test('embedded image OCR maps rotation and saved transforms into page pixels',()=>{
 const ops={save:1,restore:2,transform:3,paintImageXObject:4,paintInlineImageXObject:5};
 const regions=embeddedOcrRegions({fnArray:[1,3,4,2,3,5],argsArray:[[],[0,200,-100,0,150,40],['image'],[],[120,0,0,90,260,300],[]]},ops,[1,0,0,1,0,0],500,500);
 assert.deepEqual(regions.map(({scale,...b})=>b),[{x:50,y:40,width:100,height:200},{x:260,y:300,width:120,height:90}]);
 assert.deepEqual(embeddedOcrRegions({fnArray:[3,4],argsArray:[[500,0,0,500,0,0],[]]},ops,[1,0,0,1,0,0],500,500),[]);
});


test('identity-card layout recovers names and spaced licence IDs after lost labels',()=>{
 const source="INCOME TAX DEPARTMENT\nSAMPLE PERSON\nARUN KUMAR |\nSURNAME\nDate of Birth\n01/02/2001\nSignature";
 const hits=detect(source);
 for(const value of ['SAMPLE PERSON','ARUN KUMAR','SURNAME','01/02/2001'])assert.ok(hits.some(f=>f.value===value&&source.slice(f.start,f.end)===value),value);
 assert.ok(!hits.some(f=>/INCOME TAX|Signature/.test(f.value)));
 const licence='VALID THROUGHOUT INDIA\nDL No.\nKA01 20250001234';
 assert.ok(detect(licence).some(f=>f.category==='DRIVING_LICENCE_NUMBER'&&f.value==='KA01 20250001234'));
 assert.equal(detect('SAMPLE PERSON\nSAMPLE FATHER\n01/02/2001').length,0);
 assert.equal(detect('INCOME TAX DEPARTMENT\n[REDACTED]\n[REDACTED]').length,0);
});


test('residential components and labelled contact people survive split field layouts',()=>{
 const source='6. Residential Information\nHouse Number: 42B\nLocality: Sample Layout\nCity: Example City\n7. Parent Details\nEmergency Contact Person: Sample Person\nWarden Name: Ms. Example\nState: Published';
 const hits=detect(source);
 for(const value of ['42B','Sample Layout','Example City','Sample Person','Ms. Example'])assert.ok(hits.some(f=>f.value===value&&source.slice(f.start,f.end)===value),value);
 assert.ok(!hits.some(f=>f.value==='Published'));
 assert.equal(detect('Emergency Contact Person: [REDACTED]\nRoom Number: [REDACTED]').length,0);
});

test('card relationship labels can follow bilingual prefixes or a left border',()=>{
 const source="Elector Photo Identity Card\n| Father's Name: Sample Kumar\nS/o : R H KUMAR";
 for(const value of ['Sample Kumar','R H KUMAR'])assert.ok(detect(source).some(f=>f.value===value));
});
