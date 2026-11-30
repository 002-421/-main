// Read-only public catalog copies. Every write goes into a temporary local store.
import assert from 'node:assert/strict';
import {mkdtemp,rm} from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import {execFileSync} from 'node:child_process';
import p from '../electron/template-protocol.cjs';
import c from '../electron/template-simple-catalog.cjs';
import baseline from '../electron/template-baseline.cjs';
import {TemplateCatalogStore} from '../electron/template-catalog-store.cjs';
const directory=await mkdtemp(path.join(os.tmpdir(),'xrs-098-public-copy-'));
const files=new Map();
const download=async url=>{
 if(!files.has(url))files.set(url,execFileSync('curl',['-fsSL','--retry','2',url],{maxBuffer:16*1024*1024}));
 return files.get(url);
};
try{
 const options={directory,baseline:baseline.templates,channel:'stable',appVersion:'0.4.98',allowedImages:baseline.allowedImages,codec:{manifest:c.manifest,readPackage:c.packageReader({allowedImages:baseline.allowedImages})},fetchBytes:download};
 let store=new TemplateCatalogStore(options);
 for(const version of ['1.0.8','1.0.9']){
  const raw=await download(c.PREFIX+c.tag(version)+'/catalog-manifest.json');
  const plan=await store.check(raw);
  if(version==='1.0.9'){
   const before=await store.state();
   store.fault=async phase=>{if(phase==='before-activation')throw Error('SYNTHETIC_INTERRUPTION');};
   await assert.rejects(()=>store.install(plan.planId,true),/SYNTHETIC_INTERRUPTION/);
   assert.deepEqual(await store.state(),before);
   store.fault=async()=>{};
  }
  await store.install(plan.planId,true);
  assert.equal((await store.load()).state.catalogVersion,version);
 }
 store=new TemplateCatalogStore(options);
 assert.equal((await store.load()).state.catalogVersion,'1.0.9');
 await store.rollback(true);
 assert.equal((await store.generation((await store.state()).active)).version,'1.0.8');
 const raw=await download(c.PREFIX+c.tag('1.0.9')+'/catalog-manifest.json');
 const plan=await store.check(raw);
 await store.install(plan.planId,true);
 assert.equal((await store.check(raw)).upToDate,true);
 console.log('PASS actual public 1.0.8 → 1.0.9 copies, restart, rollback and reinstall; production read-only');
}finally{await rm(directory,{recursive:true,force:true});}
