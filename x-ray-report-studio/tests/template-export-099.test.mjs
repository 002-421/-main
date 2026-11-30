import test from 'node:test';
import assert from 'node:assert/strict';
import {unzipSync,strFromU8} from 'fflate';
import {exportTemplateDocx,inspectTemplateDocx} from '../src/template-docx.ts';
import {exportDocx,importOwnDocx} from '../src/docx.ts';
const field=(text,id)=>({type:'text',text,marks:[{type:'templateField',attrs:{id,hint:text,original:text,filled:true}},{type:'bold'}]});
test('template exports reset shared physician and date in a copy, while reports retain filled identity',async()=>{
 const doc={type:'doc',content:[{type:'paragraph',attrs:{templateOriginal:'Врач: SYNTHETIC DOCTOR Дата: 01.02.2000'},content:[
  {type:'text',text:'Врач: '},field('SYNTHETIC DOCTOR','HEAD.BASE.2.FIELD.0043'),
  {type:'text',text:' Дата: '},field('01.02.2000','synthetic.reportdate')]}]};
 const original=structuredClone(doc),item={id:'synthetic',title:'Synthetic',areaId:'head',doc};
 for(let attempt=0;attempt<2;attempt++){
  const blob=await exportTemplateDocx(item,'0.4.99');
  const bytes=new Uint8Array(await blob.arrayBuffer()),zip=unzipSync(bytes),xml=strFromU8(zip['word/document.xml']);
  assert.ok(!xml.includes('SYNTHETIC DOCTOR'));
  assert.ok(xml.includes('Ф.И.О. врача'));assert.ok(xml.includes('дд.мм.гггг'));
  assert.match(xml,/<w:highlight w:val="yellow"/);
  const imported=await importOwnDocx(bytes);
  assert.ok(!JSON.stringify(imported).includes('SYNTHETIC DOCTOR'));
  assert.equal((await inspectTemplateDocx(bytes,[item])).status,'unchanged');
  assert.deepEqual(doc,original);
 }
 const report=unzipSync(new Uint8Array(await (await exportDocx(doc)).arrayBuffer()));
 assert.ok(strFromU8(report['word/document.xml']).includes('SYNTHETIC DOCTOR'));
 const direct=unzipSync(new Uint8Array(await (await exportDocx(doc,{kind:'template'})).arrayBuffer()));
 assert.ok(!strFromU8(direct['word/document.xml']).includes('SYNTHETIC DOCTOR'));
});
test('legacy physician text and split physician runs export one neutral placeholder',async()=>{
 const legacy={type:'doc',content:[
  {type:'paragraph',attrs:{templateOriginal:'Врач: SYNTHETIC LEGACY'},content:[{type:'text',text:'Врач: SYNTHETIC LEGACY'}]},
  {type:'paragraph',attrs:{templateOriginal:'SYNTHETIC LEGACY ATOM'},content:[{type:'reportField',attrs:{id:'HEAD.BASE.2.FIELD.0043',hint:'Ф.И.О. врача',value:'SYNTHETIC LEGACY ATOM'}}]}
 ]};
 const old=await exportDocx(legacy,{kind:'template'});
 assert.ok(!JSON.stringify(await importOwnDocx(old)).includes('SYNTHETIC LEGACY'));
 const first=field('SYNTHETIC DOCTOR','HEAD.BASE.2.FIELD.0043'),second=structuredClone(first);
 first.text='SYNTHETIC';second.text=' DOCTOR';second.marks.push({type:'italic'});
 const split={type:'doc',content:[{type:'paragraph',content:[
  {type:'text',text:'Врач: '},first,second
 ]}]};
 const decoded=await importOwnDocx(await exportDocx(split,{kind:'template'}));
 const text=JSON.stringify(decoded.doc);
 assert.equal((text.match(/"text":"Ф.И.О. врача"/g)??[]).length,1);
});
test('identity sanitization preserves rejection of duplicated untouched field IDs',async()=>{
 const {sanitizeTemplateForExport}=await import('../src/template-sanitizer.ts');
 const {default:p}=await import('../electron/template-protocol.cjs');
 const one=field('Ф.И.О. врача','HEAD.BASE.2.FIELD.0043');one.marks[0].attrs.filled=false;
 const doc={type:'doc',attrs:{editableHighlightsVersion:1},content:[{type:'paragraph',content:[one,structuredClone(one)]}]};
 assert.throws(()=>p.validateDocument(sanitizeTemplateForExport(doc,true)),{code:'FILLED_FIELD'});
});
