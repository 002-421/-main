import type {RichNode} from './model.ts';
import {finalizeTemplate,adoptLocalTemplateRevision} from './template-authoring.ts';
import type {CatalogTemplate} from './template-update-types.ts';

/** Compare the complete validated structure, retaining field identities and formatting. */
export function publicationDocument(source:CatalogTemplate,local:RichNode){
 return finalizeTemplate(local.content?.some(n=>n.type==='reportSection')?local:adoptLocalTemplateRevision(source,local));
}
export function canonicalTemplateContent(a:RichNode){
 const clean=(node:RichNode):unknown=>{const copy={...node,...(node.attrs?{attrs:{...node.attrs}}:{})};if(copy.attrs){for(const key of ['templateSource','templateOriginal','templateId'])delete copy.attrs[key];for(const key of Object.keys(copy.attrs))if(copy.attrs[key]===null)delete copy.attrs[key];if(!Object.keys(copy.attrs).length)delete copy.attrs;}if(copy.content)copy.content=copy.content.map(n=>clean(n) as RichNode);return copy;};
 const canonical=(value:unknown):string=>value===null||typeof value!=='object'?JSON.stringify(value):Array.isArray(value)?'['+value.map(canonical).join(',')+']':'{'+Object.keys(value).sort().map(k=>JSON.stringify(k)+':'+canonical((value as Record<string,unknown>)[k])).join(',')+'}';
 return canonical(clean(a));
}

export function sameTemplateContent(a:RichNode,b:RichNode){return canonicalTemplateContent(a)===canonicalTemplateContent(b);}

const duplicateJournal='xrs.template-duplicate-journal.v1';
const duplicateKeys=['mri-alliance.templates.v4','mri-alliance.template-selections.v1','xrs.template-conflicts.v1','xrs.template-bases.v1'];
export function recoverInstalledDuplicateCleanup(storage:Storage){const raw=storage.getItem(duplicateJournal);if(!raw)return;const entry=JSON.parse(raw);if(entry.schemaVersion!==1||!Array.isArray(entry.before)||entry.before.length!==4||entry.before.some((pair:unknown,i:number)=>!Array.isArray(pair)||pair[0]!==duplicateKeys[i]||pair[1]!==null&&typeof pair[1]!=='string'))throw Error('LOCAL_TEMPLATE_JOURNAL_INVALID');for(const [key,value]of entry.before){if(value===null)storage.removeItem(key);else storage.setItem(key,value);if(storage.getItem(key)!==value)throw Error('LOCAL_TEMPLATE_WRITE_FAILED');}storage.removeItem(duplicateJournal);}

/** Called only with the verified installed snapshot, never the remote preview. */
export function removeInstalledDuplicates(storage:Storage,installed:CatalogTemplate[]){
 recoverInstalledDuplicateCleanup(storage);const keys=duplicateKeys;
 const raw=keys.map(key=>storage.getItem(key)),[locals,selections,conflicts,bases]=raw.map(value=>JSON.parse(value??'{}')),removed:string[]=[];let changed=false;
 for(const source of installed){if(source.retired)continue;const local=locals[source.id]??conflicts[source.id]?.local;if(!local)continue;
  try{if(sameTemplateContent(publicationDocument(source,local),publicationDocument(source,source.doc))){delete locals[source.id];delete selections[source.id];delete conflicts[source.id];delete bases[source.id];removed.push(source.id);changed=true;}
   else if(!locals[source.id]&&conflicts[source.id]){locals[source.id]=structuredClone(local);changed=true;}
  }catch{/* Preserve ambiguous originals and their conflict snapshots. */}
 }
 if(!changed)return removed;
 try{if(keys.some((key,i)=>storage.getItem(key)!==raw[i]))throw Error('LOCAL_TEMPLATE_CHANGED');const journal=JSON.stringify({schemaVersion:1,before:keys.map((key,i)=>[key,raw[i]])});storage.setItem(duplicateJournal,journal);if(storage.getItem(duplicateJournal)!==journal)throw Error('LOCAL_TEMPLATE_WRITE_FAILED');for(const [i,value]of [locals,selections,conflicts,bases].entries()){const text=JSON.stringify(value);storage.setItem(keys[i],text);if(storage.getItem(keys[i])!==text)throw Error('LOCAL_TEMPLATE_WRITE_FAILED');}storage.removeItem(duplicateJournal);}
 catch(error){try{recoverInstalledDuplicateCleanup(storage);}catch{/* Original bytes remain in the journal for the next safe retry. */}throw error;}return removed;
}
