/** Virtual IDs are separate from 12-digit Aadhaar numbers. */
export const isVirtualId=(finding:{category:string}):boolean=>
 ['VIRTUAL_ID','AADHAAR_VIRTUAL_ID'].includes(finding.category.trim().toUpperCase());
export const selectableFinding=(finding:{category:string}):boolean=>finding.category.trim().length>0;
export const selectableFindingIds=<T extends {id:string;category:string}>(items:readonly T[]):string[]=>
 [...new Set(items.filter(selectableFinding).map(f=>f.id))];
