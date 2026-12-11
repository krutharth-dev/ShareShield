import type {Validation} from './identifier-validation.ts';

/** A valid-looking OCR reading is still uncertain when its words were poorly read. */
export function ocrValidation(validation:Validation|undefined,confidence:number|undefined):Validation|undefined{
 if(validation?.status!=='passed'||confidence===undefined||confidence>=.7)return validation;
 return {status:'not_checked',method:validation.method,
  detail:'The recognized characters pass the format check, but OCR confidence is low. Compare the complete value with the original before accepting it.'};
}
