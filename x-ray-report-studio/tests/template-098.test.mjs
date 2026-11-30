import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtemp,rm} from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import p from '../electron/template-protocol.cjs';
import c from '../electron/template-simple-catalog.cjs';
import {TemplateCatalogStore} from '../electron/template-catalog-store.cjs';
import {simpleFixture} from './helpers/simple-catalog-fixture.mjs';
test('historical revisions are checked toward their successor without weakening active contracts',async t=>{
 const f=await simpleFixture(),directory=await mkdtemp(path.join(os.tmpdir(),'xrs-098-'));
 t.after(()=>rm(directory,{recursive:true,force:true}));
 const store=new TemplateCatalogStore({directory,baseline:f.loaded.baseline.templates,channel:'stable',appVersion:'0.4.98',allowedImages:f.loaded.baseline.allowedImages,codec:{manifest:c.manifest,readPackage:c.packageReader({allowedImages:f.loaded.baseline.allowedImages})},fetchBytes:async url=>f.files.get(url)});
 const install=async raw=>{const plan=await store.check(raw);return store.install(plan.planId,true);};
 await install(f.catalog());
 const rows=structuredClone(f.templates),head=rows.find(t=>t.id==='head-gm');
 head.templateVersion='0.0.2';
 head.doc.content[1].content.unshift({type:'paragraph',content:[{type:'text',text:'SYNTHETIC',marks:[{type:'templateField',attrs:{id:'local.editable.synthetic',hint:'SYNTHETIC',original:'SYNTHETIC',filled:false}}]}]});
 await install(f.catalog(rows));
 head.title+=' synthetic';head.templateVersion='0.0.3';
 const raw=f.catalog(rows);await install(raw);
 assert.equal((await store.load()).templates.find(t=>t.id===head.id).templateVersion,'0.0.3');
 await store.rollback(true);assert.equal((await store.load()).templates.find(t=>t.id===head.id).templateVersion,'0.0.2');
 await install(raw);
 const bad=structuredClone(head);bad.doc.content[0].content[0].content=[];
 assert.throws(()=>p.continuity(head,bad,{sourceCatalogVersion:'1.0.8',targetCatalogVersion:'1.0.9'}),e=>e.code==='FIELD_CONTINUITY'&&e.reason==='REQUIRED_FIELD_MISSING'&&e.templateId==='head-gm'&&e.fieldId==='head-gm.number');
});

test('continuity diagnostics expose structural identifiers without field text',async()=>{
 const {fixture}=await import('./helpers/template-fixture.mjs');
 const {safeCatalogError}=await import('../src/catalog-errors.ts');
 const {default:diagnostics}=await import('../electron/template-diagnostics.cjs');
 const before=fixture().template(),after=structuredClone(before);
 after.doc.content[0].content[0].content[0].marks[0].attrs.hint='SYNTHETIC PRIVATE TEXT';
 let error;
 try{p.continuity(before,after,{sourceCatalogVersion:'1.0.8',targetCatalogVersion:'1.0.9'});}catch(value){error=value;}
 assert.equal(error.reason,'REQUIRED_FIELD_CHANGED');
 const safe=diagnostics.safeError(error);
 assert.equal(safe.templateId,before.id);
 assert.equal(safe.targetCatalogVersion,'1.0.9');
 assert.ok(!JSON.stringify(safe).includes('PRIVATE'));
 const ui=safeCatalogError(Error(JSON.stringify(safe)));
 assert.equal(ui.diagnostic.reason,'REQUIRED_FIELD_CHANGED');
 assert.equal(ui.diagnostic.fieldId,error.fieldId);
});
