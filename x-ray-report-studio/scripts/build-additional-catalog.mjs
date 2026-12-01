import {readFile,writeFile} from 'node:fs/promises';
import {createHash} from 'node:crypto';
import {execFileSync} from 'node:child_process';
import {validateAdditionalCatalog} from '../src/additional-catalog.ts';
const args=process.argv.slice(2),option=name=>args[args.indexOf(name)+1];
if(args.includes('--validate')){
 const catalog=validateAdditionalCatalog(JSON.parse(await readFile(option('--validate'),'utf8')));
 console.log('VALID '+catalog.catalogVersion+' entries='+catalog.metadata.entryCount+' fields='+catalog.metadata.fieldCount);
}else{
 const source=option('--source'),workbook=option('--xlsx'),version=option('--version'),output=option('--output');
 if(!args.includes('--source')||!args.includes('--xlsx')||!args.includes('--version')||!args.includes('--output'))throw Error('Use --source source.json --xlsx source.xlsx --version 1.0.0 --output catalog.json');
 execFileSync(process.platform==='win32'?'python':'python3',['scripts/verify_additional_source.py',workbook,source],{stdio:'inherit'});
 const raw=await readFile(source),data=JSON.parse(raw),xlsx=await readFile(workbook);
 const sha=bytes=>createHash('sha256').update(bytes).digest('hex');
 const entries=data.entries.map(entry=>{
  if(entry.segments.map(segment=>segment.text).join('')!==entry.text)throw Error('SOURCE_SEGMENT_MISMATCH '+entry.id);
  const points=Array.from(entry.text);
  return {id:entry.id,area:entry.level1,category:entry.level2,title:entry.level3,text:entry.text,
   fields:entry.editable_fields.map(field=>({
    id:field.id,kind:field.type==='размер'?'size':'text',role:field.type,
    start:points.slice(0,field.start).join('').length,end:points.slice(0,field.end).join('').length,value:field.text
   }))};
 });
 const catalog=validateAdditionalCatalog({
  schemaVersion:1,type:'xrs-additional-descriptions',catalogId:'xrs-additional-descriptions',catalogVersion:version,
  levels:data.levels,metadata:{source:data.source,sourceSha256:sha(raw),workbookSha256:sha(xlsx),
   reviewStatus:data.status,entryCount:entries.length,fieldCount:entries.reduce((sum,entry)=>sum+entry.fields.length,0)},entries
 });
 await writeFile(output,JSON.stringify(catalog,null,2)+'\n');
 console.log('BUILT '+version+' entries='+catalog.metadata.entryCount+' fields='+catalog.metadata.fieldCount);
}
