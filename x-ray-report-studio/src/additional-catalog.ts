import type {RichNode} from './model.ts';

export type DescriptionField={id:string;kind:'size'|'text';role:string;start:number;end:number;value:string};
export type AdditionalDescription={id:string;area:string;category:string;title:string;text:string;fields:DescriptionField[]};
export type AdditionalCatalog={
 schemaVersion:1;type:'xrs-additional-descriptions';catalogId:'xrs-additional-descriptions';catalogVersion:string;
 levels:string[];
 metadata:{source:string;sourceSha256:string;workbookSha256:string;reviewStatus:string;entryCount:number;fieldCount:number};
 entries:AdditionalDescription[];
};
export const additionalCatalogKeys={active:'xrs.additional-catalog.v1',backup:'xrs.additional-catalog-backup.v1',groups:'xrs.additional-groups.v1'};
type Store=Pick<Storage,'getItem'|'setItem'>;
const version=/^(0|[1-9]\d{0,5})\.(0|[1-9]\d{0,5})\.(0|[1-9]\d{0,5})$/;
const identifier=/^[A-Za-z0-9][A-Za-z0-9_.:-]{0,119}$/;
function check(value:unknown,code='ADDITIONAL_SCHEMA'):asserts value{if(!value)throw Error(code);}
function object(value:unknown,keys:string[]):asserts value is Record<string,any>{
 check(value&&typeof value==='object'&&!Array.isArray(value));
 check(Object.keys(value).length===keys.length&&Object.keys(value).every(key=>keys.includes(key)));
}
function string(value:unknown,max:number):asserts value is string{
 check(typeof value==='string'&&value.length>0&&value.length<=max&&!/[\x00-\x08\x0b\x0c\x0e-\x1f]/.test(value));
}
function canonical(value:any):string{
 if(Array.isArray(value))return '['+value.map(canonical).join(',')+']';
 if(value&&typeof value==='object')return '{'+Object.keys(value).sort().map(key=>JSON.stringify(key)+':'+canonical(value[key])).join(',')+'}';
 return JSON.stringify(value);
}
export function validateAdditionalCatalog(input:unknown):AdditionalCatalog{
 check(new TextEncoder().encode(JSON.stringify(input)).length<=2*1024*1024,'ADDITIONAL_SIZE');
 object(input,['schemaVersion','type','catalogId','catalogVersion','levels','metadata','entries']);
 check(input.schemaVersion===1&&input.type==='xrs-additional-descriptions'&&input.catalogId==='xrs-additional-descriptions');
 check(version.test(input.catalogVersion),'ADDITIONAL_VERSION');
 check(Array.isArray(input.levels)&&input.levels.length===3);
 input.levels.forEach((value:unknown)=>string(value,200));
 object(input.metadata,['source','sourceSha256','workbookSha256','reviewStatus','entryCount','fieldCount']);
 string(input.metadata.source,500);string(input.metadata.reviewStatus,100);
 check(/^[a-f0-9]{64}$/.test(input.metadata.sourceSha256)&&/^[a-f0-9]{64}$/.test(input.metadata.workbookSha256));
 check(Array.isArray(input.entries)&&input.entries.length>0&&input.entries.length<=5000);
 const entries=new Set<string>(),fields=new Set<string>();
 for(const entry of input.entries){
  object(entry,['id','area','category','title','text','fields']);
  check(typeof entry.id==='string'&&identifier.test(entry.id)&&!entries.has(entry.id),'ADDITIONAL_DUPLICATE_ID');entries.add(entry.id);
  for(const key of ['area','category','title'])string(entry[key],300);
  string(entry.text,100000);check(!/[\[\]]/.test(entry.text),'ADDITIONAL_BRACKETS');
  check(Array.isArray(entry.fields)&&entry.fields.length<=1000);
  let end=0;
  for(const field of entry.fields){
   object(field,['id','kind','role','start','end','value']);
   check(typeof field.id==='string'&&identifier.test(field.id)&&!fields.has(field.id),'ADDITIONAL_DUPLICATE_ID');fields.add(field.id);
   string(field.role,100);string(field.value,2000);
   check(['size','text'].includes(field.kind));
   check(Number.isSafeInteger(field.start)&&Number.isSafeInteger(field.end)&&field.start>=end&&field.end>field.start&&field.end<=entry.text.length,'ADDITIONAL_FIELD_RANGE');
   check(entry.text.slice(field.start,field.end)===field.value,'ADDITIONAL_FIELD_TEXT');
   check(field.kind!=='size'||field.value==='0,0','ADDITIONAL_SIZE_PLACEHOLDER');
   check(!field.value.includes('\n'),'ADDITIONAL_FIELD_RANGE');
   end=field.end;
  }
 }
 check(input.metadata.entryCount===entries.size&&input.metadata.fieldCount===fields.size,'ADDITIONAL_COUNT');
 return structuredClone(input) as AdditionalCatalog;
}
function parse(raw:string){return validateAdditionalCatalog(JSON.parse(raw));}
export function loadAdditionalCatalog(storage:Store,fallback:AdditionalCatalog):{catalog:AdditionalCatalog;warning?:string}{
 try{
  const raw=storage.getItem(additionalCatalogKeys.active);
  return {catalog:raw?parse(raw):validateAdditionalCatalog(fallback)};
 }catch{
  try{
   const backup=storage.getItem(additionalCatalogKeys.backup);
   if(backup)return {catalog:parse(backup),warning:'ADDITIONAL_RECOVERED_BACKUP'};
  }catch{/* Preserve the original storage bytes for explicit recovery. */}
  return {catalog:validateAdditionalCatalog(fallback),warning:'ADDITIONAL_RECOVERY_REQUIRED'};
 }
}
function write(storage:Store,key:string,raw:string){
 storage.setItem(key,raw);
 check(storage.getItem(key)===raw,'ADDITIONAL_WRITE_FAILED');
}
export function installAdditionalCatalog(storage:Store,input:unknown,fallback:AdditionalCatalog,userIds:ReadonlySet<string>=new Set(),rollback=false){
 const originalActive=storage.getItem(additionalCatalogKeys.active);
 const next=validateAdditionalCatalog(input),current=loadAdditionalCatalog(storage,fallback).catalog;
 check(next.entries.every(entry=>!userIds.has(entry.id)),'ADDITIONAL_USER_ID_COLLISION');
 const equal=canonical(current)===canonical(next);
 if(equal)return {catalog:current,changed:false};
 const a=next.catalogVersion.split('.').map(Number),b=current.catalogVersion.split('.').map(Number);
 const order=a[0]-b[0]||a[1]-b[1]||a[2]-b[2];
 if(!rollback)check(order>0,order===0?'ADDITIONAL_VERSION_CONFLICT':'ADDITIONAL_DOWNGRADE');
 const previous=canonical(current),raw=canonical(next);
 // The verified prior package is stored before the single atomic active-key write.
 write(storage,additionalCatalogKeys.backup,previous);
 check(storage.getItem(additionalCatalogKeys.active)===originalActive,'ADDITIONAL_CONCURRENT_UPDATE');
 try{
  write(storage,additionalCatalogKeys.active,raw);
  const loaded=parse(storage.getItem(additionalCatalogKeys.active)!);
  check(canonical(loaded)===raw,'ADDITIONAL_WRITE_FAILED');
  return {catalog:loaded,changed:true};
 }catch(error){
  try{write(storage,additionalCatalogKeys.active,previous);}catch{throw Error('ADDITIONAL_RECOVERY_REQUIRED');}
  throw error;
 }
}
export function rollbackAdditionalCatalog(storage:Store,fallback:AdditionalCatalog,userIds:ReadonlySet<string>=new Set()){
 const raw=storage.getItem(additionalCatalogKeys.backup);
 check(raw,'ADDITIONAL_NO_BACKUP');
 return installAdditionalCatalog(storage,parse(raw),fallback,userIds,true);
}
/** Each insertion gets independent runtime IDs. Package field IDs stay stable in the resource. */
export function additionalDescriptionDocument(entry:AdditionalDescription):RichNode{
 let offset=0;
 const paragraphs=entry.text.split('\n').map(line=>{
  const content:RichNode[]=[];let cursor=offset;
  for(const field of entry.fields.filter(field=>field.start>=offset&&field.end<=offset+line.length)){
   if(field.start>cursor)content.push({type:'text',text:entry.text.slice(cursor,field.start)});
   const id=(field.kind==='size'?'measurement.additional.':'local.editable.additional.')+crypto.randomUUID();
   const attrs=field.kind==='size'?{id,original:field.value,filled:false}:{id,hint:field.value,original:field.value,filled:false};
   content.push({type:'text',text:field.value,marks:[{type:field.kind==='size'?'templateSize':'templateField',attrs}]});
   cursor=field.end;
  }
  if(cursor<offset+line.length)content.push({type:'text',text:entry.text.slice(cursor,offset+line.length)});
  offset+=line.length+1;
  return {type:'paragraph',content};
 });
 return {type:'doc',attrs:{editableHighlightsVersion:1},content:paragraphs};
}
