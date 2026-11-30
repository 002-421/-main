// Real Electron/IPC/store over a synthetic GitHub HTTPS service. No catalog keys.
import assert from 'node:assert/strict';import {mkdtemp,mkdir,readdir,readFile,writeFile,copyFile,rm} from 'node:fs/promises';import {existsSync} from 'node:fs';import path from 'node:path';import os from 'node:os';import {createHash} from 'node:crypto';import {execFileSync} from 'node:child_process';import {createServer} from 'node:https';import {_electron} from 'playwright-core';
import baseline from '../electron/template-baseline.cjs';import p from '../electron/template-protocol.cjs';import c from '../electron/template-simple-catalog.cjs';import {publicationDocument} from '../src/template-publication-selection.ts';
import {prepareInlineDocument} from '../src/inline-fields.ts';
const formattingContinuity=process.argv.includes('--formatting-continuity');
const appVersion=JSON.parse(await readFile('package.json','utf8')).version;
const temp=await mkdtemp(path.join(os.tmpdir(),'xrs-simple-publishing-')),out='test-output/template-publishing',apps=[],paths=[],releases=[],tags=new Map(),objects=new Map();await mkdir(out,{recursive:true});const areas=new Map(),metrics=[];let readCalls=0,authCalls=0;let nextId=0,offline=false,failArchive=false,publicationTimeouts=0,apiWrites=0,server,stage='startup';
const hash=raw=>createHash('sha256').update(raw).digest('hex'),absent=()=>Object.assign(Error('SOURCE_NOT_FOUND'),{httpStatus:404});
function api(method,endpoint,body){
 readCalls++;if(endpoint==='/user')return {login:'002-421',id:210672295,type:'User'};const route=endpoint.replace('/repos/'+c.REPOSITORY,'');if(route==='')return {full_name:c.REPOSITORY,permissions:{push:true}};
 if(method!=='GET')apiWrites++;
 if(method==='GET'&&route.startsWith('/releases?'))return releases.map(r=>({...r,assets:r.assets.map(({bytes,...a})=>a)}));
 if(method==='GET'&&route.startsWith('/releases/tags/')){const r=releases.find(r=>!r.draft&&r.tag_name===route.slice('/releases/tags/'.length));if(!r)throw absent();return {...r,assets:r.assets.map(({bytes,...a})=>a)};}
 if(method==='GET'&&/^\/releases\/\d+$/.test(route)){const r=releases.find(r=>r.id===Number(route.split('/').at(-1)));if(!r)throw absent();return {...r,assets:r.assets.map(({bytes,...a})=>a)};}
 if(method==='GET'&&route==='/git/ref/heads/main')return {object:{sha:'a'.repeat(40),type:'commit'}};
 if(method==='GET'&&route.startsWith('/git/ref/tags/')){const r=tags.get(route.slice('/git/ref/tags/'.length));if(!r)throw absent();return r;}
 if(method==='POST'&&route==='/git/tags'){const sha=(++nextId).toString(16).padStart(40,'0');objects.set(sha,{sha,...body});return {sha};}
 if(method==='GET'&&route.startsWith('/git/tags/'))return objects.get(route.slice('/git/tags/'.length));
 if(method==='POST'&&route==='/git/refs'){const name=body.ref.replace('refs/tags/','');assert.ok(!body.ref.includes('heads/'));if(tags.has(name))throw Object.assign(Error('VERSION_CONFLICT'),{httpStatus:422});const ref={object:{sha:body.sha,type:'tag'}};tags.set(name,ref);return ref;}
 if(method==='POST'&&route==='/releases'){const r={id:++nextId,...body,assets:[]};releases.push(r);return {...r};}
 if(method==='PATCH'&&route.startsWith('/releases/')){const r=releases.find(r=>r.id===Number(route.slice('/releases/'.length)));Object.assign(r,body);return {...r};}
 throw Error('UNEXPECTED_GITHUB_API');
}
const openssl=process.platform==='win32'&&existsSync('C:/Program Files/Git/usr/bin/openssl.exe')?'C:/Program Files/Git/usr/bin/openssl.exe':'openssl';execFileSync(openssl,['req','-x509','-newkey','rsa:2048','-nodes','-keyout',path.join(temp,'tls.key'),'-out',path.join(temp,'tls.crt'),'-days','2','-subj','/CN=localhost','-addext','subjectAltName=IP:127.0.0.1','-addext','basicConstraints=critical,CA:TRUE'],{stdio:'ignore'});
server=createServer({key:await readFile(path.join(temp,'tls.key')),cert:await readFile(path.join(temp,'tls.crt'))},async(req,res)=>{try{if(offline){res.writeHead(503);return res.end();}const url=new URL(req.url,'https://fixture.invalid'),chunks=[];for await(const chunk of req)chunks.push(chunk);const raw=Buffer.concat(chunks);
 if(url.pathname==='/auth'){authCalls++;return res.end(JSON.stringify({hosts:{'github.com':[{state:'success',active:true,login:'002-421',tokenSource:'keyring'}]}}));}
 if(url.pathname==='/api'){const input=JSON.parse(raw);return res.end(JSON.stringify(api(input.method,input.endpoint,input.body)??null));}
 if(url.pathname==='/upload'){const r=releases.find(r=>r.tag_name===url.searchParams.get('tag')),name=url.searchParams.get('name');assert.ok(r?.draft);assert.ok(!r.assets.some(a=>a.name===name));r.assets.push({name,size:raw.length,digest:'sha256:'+hash(raw),bytes:raw});return res.end('{}');}
 if(url.pathname==='/download'||url.pathname==='/latest'){let r,name;if(url.pathname==='/latest'){r=releases.filter(r=>!r.draft).at(-1);name='catalog-manifest.json';}else{const part=url.searchParams.get('url').slice(c.PREFIX.length),slash=part.indexOf('/');r=releases.find(r=>r.tag_name===part.slice(0,slash)&&!r.draft);name=part.slice(slash+1);}if(failArchive&&name==='catalog.xrszip'&&r?.tag_name===c.tag('1.0.9')){failArchive=false;res.writeHead(503);return res.end();}if(publicationTimeouts&&name==='catalog-manifest.json'&&r?.tag_name===c.tag('1.0.9')){publicationTimeouts--;return;}
 const asset=r?.assets.find(a=>a.name===name);if(!asset){res.writeHead(404);return res.end();}return res.end(asset.bytes);}
 res.writeHead(404);res.end();}catch(error){res.writeHead(error.httpStatus??500);res.end('{}');}});await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));const origin=`https://127.0.0.1:${server.address().port}`,executable=process.env.ELECTRON_PATH||path.resolve('node_modules/electron/dist',process.platform==='win32'?'electron.exe':'electron');
async function launch(index,first=true){const root=paths[index]??path.join(temp,'app-'+index);paths[index]=root;if(first){await mkdir(path.join(root,'electron'),{recursive:true});await mkdir(path.join(root,'dist'),{recursive:true});for(const name of await readdir('electron'))if(name.endsWith('.cjs'))await copyFile(path.join('electron',name),path.join(root,'electron',name));await copyFile('dist/index.html',path.join(root,'dist/index.html'));await writeFile(path.join(root,'package.json'),JSON.stringify({name:'xrs-simple-isolated',version:appVersion,main:'electron/main.cjs'}));
 const transport=`exports.fetch=(url,options)=>fetch(${JSON.stringify(origin)}+(String(url).includes('/latest/download/')?'/latest':'/download?url='+encodeURIComponent(url)),options);`;await writeFile(path.join(root,'electron/fixture-transport.cjs'),transport);await writeFile(path.join(root,'electron/template-source.cjs'),`module.exports={schemaVersion:2,format:'https-sha256-v1',enabled:true,channel:'stable',manifestUrl:'https://github.com/002-421/XRS-Templates/releases/latest/download/catalog-manifest.json',allowedPrefixes:['https://github.com/002-421/XRS-Templates/releases/'],publisher:{enabled:${index===0}},testFetch:require('./fixture-transport.cjs').fetch};`);
 if(index===0){await writeFile(path.join(root,'electron/github-desktop-auth.cjs'),`exports.createDesktopAuth=()=>({status:async()=>{await fetch(${JSON.stringify(origin)}+'/auth');return {connected:true,configured:true};},transport:{authorize:async()=>({login:'002-421',id:210672295})}});`);await copyFile(path.join(root,'electron/template-publisher-runtime.cjs'),path.join(root,'electron/template-publisher-library.cjs'));const driver=`const runtime=require('./template-publisher-library.cjs'),fs=require('node:fs/promises'),path=require('node:path'),origin=${JSON.stringify(origin)};async function call(route,options){const r=await fetch(origin+route,options);if(!r.ok)throw Object.assign(Error('GITHUB_UNAVAILABLE'),{code:r.status===404?'SOURCE_NOT_FOUND':'GITHUB_UNAVAILABLE',httpStatus:r.status});return r.json();}class Publisher extends runtime.SimplePublisher{constructor(){super({gh:{authorize:async()=>{},api:(method,endpoint,body)=>call('/api',{method:'POST',body:JSON.stringify({method,endpoint,body})}),upload:async(tag,file)=>call('/upload?tag='+encodeURIComponent(tag)+'&name='+encodeURIComponent(path.basename(file)),{method:'POST',body:await fs.readFile(file)})},download:(url,size,options)=>require('./template-transport.cjs').fetchBytes(url,size,{...options,timeoutMs:5000,fetchImpl:require('./fixture-transport.cjs').fetch})});}}module.exports={handleEnvelope:runtime.handleEnvelope,SimplePublisher:Publisher};`;await writeFile(path.join(root,'electron/template-publisher-runtime.cjs'),driver);await writeFile(path.join(root,'electron/template-publisher-provenance.cjs'),'module.exports='+JSON.stringify({protocolVersion:2,commit:'a'.repeat(40),sha256:hash(Buffer.from(driver)),sourceTemplates:113})+';');}
 }
 const app=await _electron.launch({executablePath:executable,cwd:root,args:['.',`--user-data-dir=${path.join(temp,'profile-'+index)}`,'--no-sandbox','--ozone-platform=headless','--disable-gpu'],env:{...process.env,NODE_EXTRA_CA_CERTS:path.join(temp,'tls.crt')}});apps.push(app);const page=await app.firstWindow();page.setDefaultTimeout(30000);await page.locator('#editor .report-content').waitFor();return {app,page};}

const snap=page=>page.locator('#editor .report-content').evaluate(el=>el.editor.getJSON());
async function manager(page){await page.locator('#settings').click();await page.locator('[data-settings-section="medical-templates"] summary').click();await page.locator('#medical-template-settings').click();await page.locator('#publication-count').waitFor();}
async function local(page,id,text){await page.locator('[data-tab="templates"]').click();await page.locator('#area-select').selectOption(areas.get(id)??'spine');await page.locator('[data-template="'+id+'"]').click();await page.locator('#edit-template').click();await page.locator('#editor .report-content').evaluate((el,text)=>{const e=el.editor;let pos;e.state.doc.descendants((n,p)=>{if(pos===undefined&&n.isTextblock&&n.textContent.length>60&&!n.attrs.editableHighlight){let field=false;n.descendants(child=>{if(child.marks.some(m=>m.type.name==='templateField'))field=true;});if(!field)pos=p+3;}});if(pos===undefined)throw Error('SYNTHETIC_TARGET');e.commands.insertContentAt(pos,text);},text);await page.locator('#save-template').click();}
async function verifyFormattingContinuity(owner,doctor,templates){
 const ids=['head-gm','spine-pop','spine-shop-art'];
 const expected=new Map();
 for(const id of ids){
  const page=owner.page,source=templates.find(row=>row.id===id),marker='SYNTHETIC '+id;
  await local(page,id,marker+' ');
  await page.locator('[data-template="'+id+'"]').click();
  await page.locator('#edit-template').click();
  await page.locator('#editor .report-content').evaluate((el,marker)=>{
   const editor=el.editor;
   let from;
   editor.state.doc.descendants((node,pos)=>{
    if(from===undefined&&node.isText&&node.text.includes(marker))from=pos+node.text.indexOf(marker);
   });
   if(from===undefined)throw Error('SYNTHETIC_TARGET');
   editor.commands.setTextSelection({from,to:from+marker.length});
  },marker);
  if(id==='head-gm')await page.locator('#create-editable-paragraph').click();
  await page.locator('#fill-text').click();
  await page.locator('#editor .report-content').evaluate(el=>{
   const editor=el.editor;let position;
   editor.state.doc.descendants((node,pos)=>{
    if(position!==undefined||!node.isTextblock||node.attrs.editableHighlight||node.textContent.length<40)return;
    let field=false;node.descendants(child=>{if(child.marks.some(mark=>mark.type.name==='templateField'))field=true;});
    if(!field)position=pos+1;
   });
   if(position===undefined)throw Error('SECOND_PARAGRAPH_TARGET');
   editor.commands.setTextSelection(position);
  });
  await page.locator('#create-editable-paragraph').click();
  await page.locator('#create-editable-size').click();
  await page.locator('#save-template').click();
  const saved=await page.evaluate(id=>JSON.parse(localStorage.getItem('mri-alliance.templates.v4'))[id],id);
  let doc;
  try{doc=publicationDocument(source,saved);}catch(error){
   const shape=nodes=>nodes.map(node=>node.type+(p.textOf(node).trim()?'':':empty'));
   console.error('Block shape',id,source.doc.content.map(section=>shape(section.content)),shape(saved.content));
   throw error;
  }
  const old=p.structure(source.doc),fields=p.structure(doc).fields;
  const added=fields.filter(field=>!old.fields.some(existing=>existing.id===field.id));
  if(id!=='head-gm')assert.equal(added.length,1,id);
  assert.ok(p.structure(doc).sizes.length>old.sizes.length,id+' independent size');
  assert.ok(p.structure(doc).paragraphs.length>old.paragraphs.length,id+' independent paragraph');
  if(added.length){assert.equal(added.length,1,id);assert.match(added[0].id,/^local\.editable\./);assert.equal(added[0].hint,marker);}
  p.validateTemplate({...source,doc},{allowedImages:baseline.allowedImages});
  expected.set(id,doc);
 }

 await local(doctor.page,'head-gm','SYNTHETIC conflicting local. ');
 const personalHead=await doctor.page.evaluate(()=>JSON.parse(localStorage.getItem('mri-alliance.templates.v4'))['head-gm']);
 const page=owner.page;
 await manager(page);
 for(const id of ids)await page.locator('#template-publication-list input[value="'+id+'"]').check();
 async function publish(){
  await page.locator('#template-admin-publish').click();
  await page.getByRole('button',{name:'Да, опубликовать',exact:true}).click();
 }
 publicationTimeouts=1;
 await publish();
 await page.getByRole('button',{name:'Подробности ошибки',exact:true}).click();
 await page.getByText(/Код: NETWORK_TIMEOUT/).waitFor();
 assert.equal(publicationTimeouts,0);
 assert.equal(releases.filter(r=>r.assets.some(a=>a.name==='catalog-manifest.json')).length,2);
 assert.equal(releases.at(-1).draft,false);
 const writesAfterTimeout=apiWrites;
 const journal=path.join(temp,'profile-0','template-publications-v2');
 const history=async()=>Promise.all((await readdir(journal))
  .filter(name=>/^[a-f0-9-]{36}\.json$/.test(name))
  .map(async name=>p.parse(await readFile(path.join(journal,name)),p.LIMITS.archive+64000)));
 const pending=(await history()).find(row=>row.status==='UNKNOWN_REQUIRES_RECONCILIATION');
 assert.ok(pending);
 assert.equal((await page.evaluate(()=>window.desktop.templateCatalogState())).version,'1.0.8');

 await publish();
 await page.waitForFunction(()=>document.querySelector('#template-admin-result')?.textContent.includes('Сверка личных версий выполнена'),null,{timeout:120000});
 assert.equal(apiWrites,writesAfterTimeout,'retry does not write a second release');
 assert.equal(releases.filter(r=>r.assets.some(a=>a.name==='catalog-manifest.json')).length,2);
 const published=(await history()).find(row=>row.status==='PUBLISHED');
 assert.equal(published.id,pending.id);
 assert.equal(published.receipt.changed,3);
 await manager(doctor.page);
 await doctor.page.locator('[data-catalog-history] > summary').click();
 await doctor.page.locator('#template-catalog-check').click();
 await doctor.page.getByRole('button',{name:'Установить',exact:true}).click();
 await doctor.page.waitForFunction(()=>document.querySelector('#template-catalog-status')?.textContent.includes('Установлено: 1.0.9'));
 await doctor.page.locator('[data-template-conflict="head-gm"][data-conflict-choice="local"]').click();
 assert.deepEqual(await doctor.page.evaluate(()=>JSON.parse(localStorage.getItem('mri-alliance.templates.v4'))['head-gm']),personalHead);

 for(const client of [owner,doctor]){
  const state=await client.page.evaluate(()=>window.desktop.templateCatalogState());
  assert.equal(state.version,'1.0.9');
  for(const [id,doc] of expected)assert.deepEqual(state.templates.find(row=>row.id===id).doc,doc,id);
  await client.page.locator('.dialog [data-close]').first().click();
  await client.page.locator('[data-tab="templates"]').click();
  await client.page.locator('#area-select').selectOption(areas.get('head-gm'));
  if(client===doctor){
   const select=client.page.locator('[data-revision-template="head-gm"]');
   await select.selectOption('current');
  }
  await client.page.locator('[data-template="head-gm"]').click();
  await client.page.locator('#editor .report-content').evaluate(el=>{
   const editor=el.editor;let range;
   editor.state.doc.descendants((node,pos)=>{
    if(node.isText&&node.text.includes('SYNTHETIC head-gm')&&node.marks.some(mark=>mark.type.name==='templateHighlight'))range={from:pos,to:pos+node.nodeSize};
   });
   if(!range)throw Error('PUBLISHED_LOCAL_FIELD_MISSING');
   editor.view.focus();editor.commands.setTextSelection(range);
  });
  await client.page.keyboard.insertText('SYNTHETIC completed');
  assert.equal(await client.page.locator('#editor [data-template-highlight]').filter({hasText:'SYNTHETIC completed'}).count(),0);

 }
 for(const [index,client] of [owner,doctor].entries()){
  await client.app.close();
  const restarted=await launch(index,false);
  assert.equal((await restarted.page.evaluate(()=>window.desktop.templateCatalogState())).version,'1.0.9');
  if(index===1){
   assert.deepEqual(await restarted.page.evaluate(()=>JSON.parse(localStorage.getItem('mri-alliance.templates.v4'))['head-gm']),personalHead);
   await restarted.page.evaluate(({local,incoming})=>{
    localStorage.setItem('xrs.template-conflicts.v1',JSON.stringify({'head-gm':{id:'head-gm',base:incoming,local,incoming,retired:false,reason:'overlap',catalogVersion:'1.0.9'}}));
   },{local:personalHead,incoming:expected.get('head-gm')});
   await manager(restarted.page);
   await restarted.page.locator('[data-catalog-history] > summary').click();
   await restarted.page.locator('[data-template-conflict="head-gm"][data-conflict-choice="incoming"]').click();
   assert.equal(await restarted.page.evaluate(()=>JSON.parse(localStorage.getItem('mri-alliance.templates.v4'))['head-gm']),undefined);

  }
 }
 const data=p.parse(p.unzip(releases.at(-1).assets.find(asset=>asset.name==='catalog.xrszip').bytes,{catalog:true})['catalog.json'],p.LIMITS.archive);
 for(const source of templates.filter(row=>!expected.has(row.id)))assert.deepEqual(data.templates.find(row=>row.id===source.id),source,source.id);
 console.log('PASS GM paragraph and mixed independent fields; publication, timeout recovery, both conflict choices and two cold restarts; 110 unchanged templates');
}

try{
 const input=process.env.XRS094_SOURCE?await readFile(process.env.XRS094_SOURCE):execFileSync('curl',['-fsSL','https://github.com/002-421/XRS-Templates/releases/download/xrs-templates-v1.0.8/catalog.xrszip'],{maxBuffer:16*1024*1024});
 assert.equal(hash(input),'89d0b5493db3ad3a75eabe7cb32ef3b633f838984809099fb49d74902ab5973c','immutable approved 1.0.8 source');
 const templates=p.parse(p.unzip(input,{catalog:true})['catalog.json'],p.LIMITS.archive).templates;
 assert.equal(templates.length,113);for(const t of templates)areas.set(t.id,t.areaId);
 const version='1.0.8',archive=input,publishedAt=new Date().toISOString(),archiveInfo={url:c.archiveUrl(version),size:archive.length,sha256:hash(archive)};
 const packages=templates.map(t=>({templateId:t.id,templateVersion:t.templateVersion,action:'add',...archiveInfo,templateSha256:hash(p.bytes(t)),templateSize:p.bytes(t).length,archiveVersion:version,summary:'Approved source fixture'}));
 const manifest={schemaVersion:3,type:'xrs-https-template-catalog',catalogId:'xrs-medical-templates',catalogVersion:version,sequence:1,channel:'stable',minimumXrsVersion:'0.4.86',publishedAt,publisher:{login:'002-421',id:c.OWNER_ID,repository:c.REPOSITORY},publicationId:'11111111-1111-4111-8111-111111111111',previousVersion:'0.0.0',previousManifestSha256:null,contentSha256:c.contentHash(templates),archive:archiveInfo,packages,revisions:packages.map(e=>({...e,status:'Active',publishedAt,approvedBy:'github:002-421'}))};c.manifest(p.bytes(manifest),{appVersion});
 const approvedManifest=JSON.parse(execFileSync('curl',['-fsSL','https://github.com/002-421/XRS-Templates/releases/download/xrs-templates-v1.0.8/catalog-manifest.json'],{maxBuffer:4*1024*1024}));
 Object.assign(manifest,approvedManifest);
 const historicalAssets=new Map();
 for(const entry of approvedManifest.revisions){
  if(entry.archiveVersion===version||historicalAssets.has(entry.url))continue;
  historicalAssets.set(entry.url,execFileSync('curl',['-fsSL',entry.url],{maxBuffer:16*1024*1024}));
 }
 for(const [url,bytes] of historicalAssets){
  const tag=url.slice(c.PREFIX.length).split('/')[0];
  releases.push({id:++nextId,tag_name:tag,draft:false,prerelease:false,assets:[{name:'catalog.xrszip',bytes,size:bytes.length}]});
 }
 releases.push({id:++nextId,tag_name:c.tag(version),draft:false,prerelease:false,assets:[{name:'catalog.xrszip',bytes:archive,size:archive.length},{name:'catalog-manifest.json',bytes:p.bytes(manifest),size:p.bytes(manifest).length}]});
 console.log('Isolated catalog fixture ready');const owner=await launch(0),doctor=await launch(1);
 for(const client of [owner,doctor]){await manager(client.page);await client.page.locator('[data-catalog-history] > summary').click();await client.page.locator('#template-catalog-check').click();await client.page.getByRole('button',{name:'Установить',exact:true}).click();await client.page.waitForFunction(()=>document.querySelector('#template-catalog-status')?.textContent.includes('Установлено: 1.0.8'));await client.page.locator('.dialog [data-close]').first().click();}
 if(formattingContinuity){
  await verifyFormattingContinuity(owner,doctor,templates);

 }
}catch(error){console.error('ORIGINAL_E2E_FAILURE',error.stack);for(const app of apps){const page=app.windows().find(page=>!page.isClosed());if(!page)continue;console.error('SYNTHETIC DIAGNOSTIC',await page.evaluate(()=>({result:document.querySelector('#template-admin-result')?.textContent,details:[...document.querySelectorAll('.dialog pre')].map(n=>n.textContent)})));}throw error;}finally{for(const app of apps)await app.close().catch(()=>{});await new Promise(resolve=>server.close(resolve));await rm(temp,{recursive:true,force:true,maxRetries:10,retryDelay:200});}
