import type {RichNode} from './model.ts';
import {finalizeTemplate,adoptLocalTemplateRevision} from './template-authoring.ts';
import type {CatalogTemplate} from './template-update-types.ts';

/** Compare the complete validated structure, retaining field identities and formatting. */
export function publicationDocument(source:CatalogTemplate,local:RichNode){
 return finalizeTemplate(local.content?.some(n=>n.type==='reportSection')?local:adoptLocalTemplateRevision(source,local));
}
export function sameTemplateContent(a:RichNode,b:RichNode){
 const clean=(node:RichNode):unknown=>{const copy=structuredClone(node);if(copy.attrs){for(const key of ['templateSource','templateOriginal','templateId'])delete copy.attrs[key];for(const key of Object.keys(copy.attrs))if(copy.attrs[key]===null)delete copy.attrs[key];if(!Object.keys(copy.attrs).length)delete copy.attrs;}if(copy.content)copy.content=copy.content.map(n=>clean(n) as RichNode);return copy;};
 const canonical=(value:unknown):string=>value===null||typeof value!=='object'?JSON.stringify(value):Array.isArray(value)?'['+value.map(canonical).join(',')+']':'{'+Object.keys(value).sort().map(k=>JSON.stringify(k)+':'+canonical((value as Record<string,unknown>)[k])).join(',')+'}';
 return canonical(clean(a))===canonical(clean(b));
}

/** Called only with the verified installed snapshot, never the remote preview. */
export function removeInstalledDuplicates(storage:Storage,installed:CatalogTemplate[]){
 const key='mri-alliance.templates.v4',selectionKey='mri-alliance.template-selections.v1';
 const raw=storage.getItem(key),selectionRaw=storage.getItem(selectionKey),locals=JSON.parse(raw??'{}'),selections=JSON.parse(selectionRaw??'{}'),removed:string[]=[];
 for(const source of installed){const local=locals[source.id];if(!local||source.retired)continue;try{if(sameTemplateContent(publicationDocument(source,local),publicationDocument(source,source.doc))){delete locals[source.id];delete selections[source.id];removed.push(source.id);}}catch{/* Ambiguous structure retains the personal version. */}}
 if(!removed.length)return removed;
 try{if(storage.getItem(key)!==raw||storage.getItem(selectionKey)!==selectionRaw)throw Error('Личная версия изменилась во время сверки');storage.setItem(key,JSON.stringify(locals));storage.setItem(selectionKey,JSON.stringify(selections));if(storage.getItem(key)!==JSON.stringify(locals)||storage.getItem(selectionKey)!==JSON.stringify(selections))throw Error('Сверка сохранения не выполнена');}
 catch(error){if(raw===null)storage.removeItem(key);else storage.setItem(key,raw);if(selectionRaw===null)storage.removeItem(selectionKey);else storage.setItem(selectionKey,selectionRaw);throw error;}return removed;
}
