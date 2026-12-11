/** Bounded rescue for small printed glyphs; no extra pass on readable full-size text. */
export function shouldUpscaleOcr(width:number,height:number,tokens:readonly {box:{height:number}}[]){
 if(width*height>3_000_000)return false; // Require useful enlargement within the six-megapixel budget.
 const heights=tokens.map(t=>t.box.height).filter(h=>Number.isFinite(h)&&h>0).sort((a,b)=>a-b);
 return heights.length?heights[Math.floor(heights.length/2)]<14:width*height<=500_000;
}
export function upscaleCanvas(source:HTMLCanvasElement){
 const result=document.createElement('canvas');const scale=Math.min(2,Math.sqrt(6_000_000/(source.width*source.height)));result.width=Math.floor(source.width*scale);result.height=Math.floor(source.height*scale);
 const ctx=result.getContext('2d');if(!ctx)throw Error('Canvas unavailable');
 ctx.fillStyle='#fff';ctx.fillRect(0,0,result.width,result.height);
 ctx.drawImage(source,0,0,result.width,result.height);return result;
}

export type OcrTile={x:number;y:number;width:number;height:number;scale:number};
/** Overlapping crops enlarge tiny glyphs beyond the full-page pixel budget. */
export function planOcrTiles(width:number,height:number):OcrTile[]{
 if(!Number.isFinite(width*height)||width<1||height<1)return [];
 const cols=width>700?2:1,rows=height>900?2:1;
 const tiles:OcrTile[]=[];
 for(let row=0;row<rows;row++)for(let col=0;col<cols;col++){
  const x=Math.max(0,Math.floor(col*width/cols-48)),y=Math.max(0,Math.floor(row*height/rows-48));
  const right=Math.min(width,Math.ceil((col+1)*width/cols+48)),bottom=Math.min(height,Math.ceil((row+1)*height/rows+48));
  tiles.push({x,y,width:right-x,height:bottom-y,scale:Math.min(3,Math.sqrt(5_500_000/((right-x)*(bottom-y))))});
 }
 return tiles;
}
export function mapTileBox(box:{x:number;y:number;width:number;height:number},tile:OcrTile,rasterWidth:number,rasterHeight:number){
 return {x:tile.x+box.x*tile.width/rasterWidth,y:tile.y+box.y*tile.height/rasterHeight,
  width:box.width*tile.width/rasterWidth,height:box.height*tile.height/rasterHeight};
}
