import test from 'node:test';import assert from 'node:assert/strict';
import {editableSource,finalizeTemplate} from '../src/template-authoring.ts';
import {sameTemplateContent,publicationDocument} from '../src/template-publication-selection.ts';
import {safeCatalogError} from '../src/catalog-errors.ts';
import p from '../electron/template-protocol.cjs';
test('editor legacy yellow overlays never duplicate existing prompt and measurement marks',()=>{
 const source=editableSource('spine-shop'),doc=structuredClone(source.doc),before=p.structure(doc);let overlays=0;
 const walk=n=>{if(n.type==='text'&&n.marks?.some(m=>m.type==='templateHighlight'||m.type==='templateSize')){n.marks.push({type:'highlight',attrs:{color:'#ffff00'}});overlays++;}n.content?.forEach(walk);};walk(doc);assert.ok(overlays>0);
 const result=finalizeTemplate(doc);p.validateTemplate({...source,doc:result});assert.deepEqual(p.structure(result),before);assert.equal(p.textOf(result),p.textOf(source.doc));assert.ok(sameTemplateContent(publicationDocument(source,result),publicationDocument(source,source.doc)));
});
test('manual fill survives finalization and actual duplicate marks remain rejected with a structural path',()=>{
 const source=editableSource('spine-shop');source.doc.content[1].content.push({type:'paragraph',content:[{type:'text',text:'SYNTHETIC MANUAL FILL',marks:[{type:'textStyle',attrs:{backgroundColor:'#ffff00'}}]}]});const valid=finalizeTemplate(source.doc);assert.deepEqual(valid.content[1].content.at(-1).content[0].marks,[{type:'textStyle',attrs:{backgroundColor:'#ffff00'}}]);
 const bad=structuredClone(source.doc);bad.content[1].content.at(-1).content[0].marks=[{type:'bold'},{type:'bold'}];assert.throws(()=>finalizeTemplate(bad),e=>{assert.equal(e.code,'TEMPLATE_DUPLICATE_MARK');assert.match(e.structure,/content\.1\.content\.\d+\.content\.0\.marks\.bold/);return true;});
});
test('diagnostics retain safe original failure codes and never leak arbitrary exception content',()=>{
 const info=safeCatalogError(Object.assign(Error('patient value ghp_SECRET'),{code:'TEMPLATE_DUPLICATE_MARK',structure:'content.1.content.0.marks.templateSize'}));assert.equal(info.code,'TEMPLATE_DUPLICATE_MARK');assert.equal(info.structure,'content.1.content.0.marks.templateSize');assert.ok(!JSON.stringify(info).includes('ghp_'));
 const rejected=safeCatalogError(Object.assign(Error('untrusted patient text'),{structure:'patient.NAME'}));assert.equal(rejected.code,'CATALOG_OPERATION_FAILED');assert.equal(rejected.structure,undefined);
 assert.equal(safeCatalogError(Error('Некорректный шаблон: проверьте разделы, поля и форматирование.')).code,'TEMPLATE_DOCUMENT_INVALID');
});
