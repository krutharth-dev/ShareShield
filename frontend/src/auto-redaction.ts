import {classifyPriority,inferDocumentType,requiresManualReview,type SharingPurpose} from './priority.ts';
import {selectableFinding} from './selection-policy.ts';
import type {SourceBox} from './source-localization.ts';

export type AutomaticFinding={id:string;category:string;detection_confidence:number;ocr_confidence?:number;
 maskEvidence?:string;boxes:SourceBox[];classification_conflict?:unknown;recognition_source?:string;validation?:{status:string}};

function protectByDefault(f:AutomaticFinding,purpose:SharingPurpose,textOnly:boolean,required:boolean){
 // Preselect only evidenced printed locations for public sharing. These
 // masks never upgrade the validation or remove a manual-review requirement.
 if(purpose==='public'&&!textOnly){
  const confidence=f.ocr_confidence??1;
  if(f.maskEvidence==='repeated-date'||f.maskEvidence==='card-detail')return true;
  if(f.maskEvidence==='repeated-name'&&confidence>=.7)return true;
  if(f.maskEvidence==='marks-field'&&(confidence>=.6||f.category==='CERTIFICATE_NUMBER'))return true;
  if(f.maskEvidence==='labelled-id'&&confidence>=.75&&f.validation?.status==='failed')return true;
  if(f.category==='INDIAN_MOBILE'&&f.validation?.status==='passed'&&confidence>=.9&&f.recognition_source==='deterministic')return true;
  if(f.category==='ACADEMIC_ADMISSION_ID'&&f.recognition_source==='deterministic'&&
     f.detection_confidence>=.8&&f.boxes.length===1&&!f.classification_conflict)return true;
 }
 if(f.classification_conflict||f.recognition_source==='trained_ai'||f.validation?.status==='failed'||f.validation?.status==='not_checked')return false;
 // Face candidates have passed a second centred scan. A protective mask is
 // not a clearance decision; visual review is still required.
 if(!textOnly&&['FACE','QR_CODE','CARD_CODE_REVIEW','SIGNATURE_REVIEW'].includes(f.category))return true;
 if(f.ocr_confidence!==undefined&&f.ocr_confidence<.7)return false;
 if(purpose==='public'){
  // The public profile also preselects contact fields, without forcing
  // other sharing purposes to disclose or hide them.
  if(['EMAIL','INDIAN_MOBILE','DATE_OF_BIRTH','STUDENT_OR_EMPLOYEE_ID','IFSC'].includes(f.category)&&
     f.detection_confidence>=.75&&!requiresManualReview(f))return true;
  if(['OTHER_IDENTIFIER_REVIEW','POSTAL_CODE_REVIEW'].includes(f.category)&&f.validation?.status==='context_only'&&
     f.recognition_source==='deterministic'&&(f.ocr_confidence??1)>=.85)return true;
  if(f.category==='DATE_OF_BIRTH'&&f.validation?.status==='passed'&&(f.ocr_confidence??0)>=.85)return true;
  if(f.category==='CERTIFICATE_NUMBER'&&f.validation?.status==='context_only'&&(f.ocr_confidence??1)>=.85)return true;
  // Only bounded, labelled fields; never generic ink or multiline blocks.
  if(f.validation?.status==='context_only'&&f.boxes.length<=12&&
    ['PERSON_NAME_REVIEW','KANNADA_PERSONAL_DETAIL_REVIEW','ADDRESS_REVIEW','DRIVING_LICENCE_NUMBER'].includes(f.category)&&
    (f.detection_confidence>=.65||f.detection_confidence>=.5&&(f.ocr_confidence??0)>=.7))return true;
 }
 return required&&!requiresManualReview(f)&&f.detection_confidence>=.75;
}

export function autoSelectHighPriority<T extends AutomaticFinding>(findings:readonly T[],purpose:SharingPurpose,kind:string):string[]{
 const documentType=inferDocumentType(findings),textOnly=['txt','csv','docx'].includes(kind);
 return [...new Set(findings.filter(f=>
  selectableFinding(f)&&protectByDefault(f,purpose,textOnly,classifyPriority(f.category,purpose,documentType).mandatory)&&
  (textOnly||f.boxes.length>0&&f.boxes.every(b=>[b.x,b.y,b.width,b.height].every(Number.isFinite)&&b.x>=0&&b.y>=0&&b.width>0&&b.height>0))
 ).map(f=>f.id))];
}
