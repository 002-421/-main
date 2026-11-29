import {validateTemplate,type RichNode} from './model.ts';
import type {CatalogTemplate} from './template-update-types.ts';
import {publicationDocument,canonicalTemplateContent} from './template-publication-selection.ts';
const KEY='xrs.template-change-index.v1';let catalogVersion='builtin';
export const setChangeIndexCatalog=(version:string)=>{catalogVersion=version;};
type Entry={id:string;catalogVersion:string;source:string;local:string;checksum:string;baseChecksum:string;integrity:string;changed:boolean};
const digest=async(raw:string)=>[...new Uint8Array(await crypto.subtle.digest('SHA-256',new TextEncoder().encode(raw)))].map(n=>n.toString(16).padStart(2,'0')).join('');
function read(storage:Storage):Record<string,Entry>{try{const value=JSON.parse(storage.getItem(KEY)??'{}');return value&&typeof value==='object'&&!Array.isArray(value)?value:{};}catch{return {};}}
/** Derived hashes only. Original documents and the validated installed source
 * remain authoritative; selected documents are revalidated before publication. */
export async function personalChange(storage:Storage,source:CatalogTemplate,local:RichNode,fromSnapshot=false){
 const version=catalogVersion,localRaw=JSON.stringify(local),[sourceHash,localHash]=await Promise.all([digest(JSON.stringify(source)),digest(localRaw)]),index=read(storage),old=index[source.id];
 if(old?.id===source.id&&old.catalogVersion===version&&old.source===sourceHash&&old.local===localHash&&typeof old.changed==='boolean'&&/^[a-f0-9]{64}$/.test(old.checksum)&&/^[a-f0-9]{64}$/.test(old.baseChecksum)){const {integrity,...payload}=old;if(integrity===await digest(JSON.stringify(payload))&&old.changed===(old.checksum!==old.baseChecksum))return {...old,cached:true};}
 // Equal significant structure against the validated installed source is a
 // no-change proof, even when editor-only tracking attributes differ.
 const sourceContent=canonicalTemplateContent(source.doc),identical=canonicalTemplateContent(local)===sourceContent;if(identical)validateTemplate(local);const doc=identical?source.doc:publicationDocument(source,local),base=identical?source.doc:publicationDocument(source,source.doc),checksum=await digest(identical?sourceContent:canonicalTemplateContent(doc)),baseChecksum=identical?checksum:await digest(canonicalTemplateContent(base)),payload={id:source.id,catalogVersion:version,source:sourceHash,local:localHash,checksum,baseChecksum,changed:checksum!==baseChecksum},entry:Entry={...payload,integrity:await digest(JSON.stringify(payload))};
 // Do not let an asynchronous save overwrite the index of a newer revision.
 const current=fromSnapshot?undefined:JSON.parse(storage.getItem('mri-alliance.templates.v4')??'{}')[source.id];
 // The list already parsed one snapshot. A stale derived entry is harmless:
 // subsequent reads bind it to the exact document digest, and publication
 // independently checks current bytes. Avoid parsing the whole store per row.
 if(version===catalogVersion&&(fromSnapshot||current&&await digest(JSON.stringify(current))===localHash)){try{storage.setItem(KEY,JSON.stringify({...read(storage),[source.id]:entry}));}catch{/* Cache failure cannot lose or invalidate the saved template. */}}
 return {...entry,cached:false};
}
