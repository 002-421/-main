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
 if(url.pathname==='/download'||url.pathname==='/latest'){let r,name;if(url.pathname==='/latest'){r=releases.filter(r=>!r.draft).at(-1);name='catalog-manifest.json';}else{const part=url.searchParams.get('url').slice(c.PREFIX.length),slash=part.indexOf('/');r=releases.find(r=>r.tag_name===part.slice(0,slash)&&!r.draft);name=part.slice(slash+1);}if(failArchive&&name==='catalog.xrszip'&&r?.tag_name===c.tag('1.0.7')){failArchive=false;res.writeHead(503);return res.end();}if(publicationTimeouts&&name==='catalog-manifest.json'&&r?.tag_name===c.tag('1.0.7')){publicationTimeouts--;return;}
 const asset=r?.assets.find(a=>a.name===name);if(!asset){res.writeHead(404);return res.end();}return res.end(asset.bytes);}
 res.writeHead(404);res.end();}catch(error){res.writeHead(error.httpStatus??500);res.end('{}');}});await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));const origin=`https://127.0.0.1:${server.address().port}`,executable=process.env.ELECTRON_PATH||path.resolve('node_modules/electron/dist',process.platform==='win32'?'electron.exe':'electron');
async function launch(index,first=true){const root=paths[index]??path.join(temp,'app-'+index);paths[index]=root;if(first){await mkdir(path.join(root,'electron'),{recursive:true});await mkdir(path.join(root,'dist'),{recursive:true});for(const name of await readdir('electron'))if(name.endsWith('.cjs'))await copyFile(path.join('electron',name),path.join(root,'electron',name));await copyFile('dist/index.html',path.join(root,'dist/index.html'));await writeFile(path.join(root,'package.json'),JSON.stringify({name:'xrs-simple-isolated',version:appVersion,main:'electron/main.cjs'}));
 const transport=`exports.fetch=(url,options)=>fetch(${JSON.stringify(origin)}+(String(url).includes('/latest/download/')?'/latest':'/download?url='+encodeURIComponent(url)),options);`;await writeFile(path.join(root,'electron/fixture-transport.cjs'),transport);await writeFile(path.join(root,'electron/template-source.cjs'),`module.exports={schemaVersion:2,format:'https-sha256-v1',enabled:true,channel:'stable',manifestUrl:'https://github.com/002-421/XRS-Templates/releases/latest/download/catalog-manifest.json',allowedPrefixes:['https://github.com/002-421/XRS-Templates/releases/'],publisher:{enabled:${index===0}},testFetch:require('./fixture-transport.cjs').fetch};`);
 if(index===0){await writeFile(path.join(root,'electron/github-desktop-auth.cjs'),`exports.createDesktopAuth=()=>({status:async()=>{await fetch(${JSON.stringify(origin)}+'/auth');return {connected:true,configured:true};},transport:{authorize:async()=>({login:'002-421',id:210672295})}});`);await copyFile(path.join(root,'electron/template-publisher-runtime.cjs'),path.join(root,'electron/template-publisher-library.cjs'));const driver=`const runtime=require('./template-publisher-library.cjs'),fs=require('node:fs/promises'),path=require('node:path'),origin=${JSON.stringify(origin)};async function call(route,options){const r=await fetch(origin+route,options);if(!r.ok)throw Object.assign(Error('GITHUB_UNAVAILABLE'),{code:r.status===404?'SOURCE_NOT_FOUND':'GITHUB_UNAVAILABLE',httpStatus:r.status});return r.json();}class Publisher extends runtime.SimplePublisher{constructor(){super({gh:{authorize:async()=>{},api:(method,endpoint,body)=>call('/api',{method:'POST',body:JSON.stringify({method,endpoint,body})}),upload:async(tag,file)=>call('/upload?tag='+encodeURIComponent(tag)+'&name='+encodeURIComponent(path.basename(file)),{method:'POST',body:await fs.readFile(file)})},download:(url,size,options)=>require('./template-transport.cjs').fetchBytes(url,size,{...options,timeoutMs:5000,fetchImpl:require('./fixture-transport.cjs').fetch})});}}module.exports={handleEnvelope:runtime.handleEnvelope,SimplePublisher:Publisher};`;await writeFile(path.join(root,'electron/template-publisher-runtime.cjs'),driver);await writeFile(path.join(root,'electron/template-publisher-provenance.cjs'),'module.exports='+JSON.stringify({protocolVersion:2,commit:'a'.repeat(40),sha256:hash(Buffer.from(driver)),sourceTemplates:113})+';');}
 }
 const app=await _electron.launch({executablePath:executable,cwd:root,args:['.',`--user-data-dir=${path.join(temp,'profile-'+index)}`,'--no-sandbox','--ozone-platform=headless','--disable-gpu'],env:{...process.env,NODE_EXTRA_CA_CERTS:path.join(temp,'tls.crt')}});apps.push(app);const page=await app.firstWindow();page.setDefaultTimeout(30000);await page.locator('#editor .report-content').waitFor();return {app,page};}

const snap=page=>page.locator('#editor .report-content').evaluate(el=>el.editor.getJSON());
async function manager(page){await page.locator('#settings').click();await page.locator('[data-settings-section="medical-templates"] summary').click();await page.locator('#medical-template-settings').click();await page.locator('#publication-count').waitFor();}
async function local(page,id,text){await page.locator('[data-tab="templates"]').click();await page.locator('#area-select').selectOption(areas.get(id)??'spine');await page.locator('[data-template="'+id+'"]').click();await page.locator('#edit-template').click();await page.locator('#editor .report-content').evaluate((el,text)=>{const e=el.editor;let pos;e.state.doc.descendants((n,p)=>{if(pos===undefined&&n.isText&&n.text.length>60&&!n.marks.some(m=>m.type.name==='templateField'))pos=p+3;});if(pos===undefined)throw Error('SYNTHETIC_TARGET');e.commands.insertContentAt(pos,text);},text);await page.locator('#save-template').click();}
async function verifyFormattingContinuity(owner,doctor,templates){
 const ids=['spine-kkop','spine-pop','spine-shop-art'];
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
  await page.locator('#fill-text').click();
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
  assert.equal(added.length,1,id);
  assert.match(added[0].id,/^local\.editable\./);
  assert.equal(added[0].hint,marker);
  p.validateTemplate({...source,doc},{allowedImages:baseline.allowedImages});
  expected.set(id,doc);
 }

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
 assert.equal(releases.length,2);
 assert.equal(releases[1].draft,false);
 const writesAfterTimeout=apiWrites;
 const journal=path.join(temp,'profile-0','template-publications-v2');
 const history=async()=>Promise.all((await readdir(journal))
  .filter(name=>/^[a-f0-9-]{36}\.json$/.test(name))
  .map(async name=>p.parse(await readFile(path.join(journal,name)),p.LIMITS.archive+64000)));
 const pending=(await history()).find(row=>row.status==='UNKNOWN_REQUIRES_RECONCILIATION');
 assert.ok(pending);
 assert.equal((await page.evaluate(()=>window.desktop.templateCatalogState())).version,'1.0.6');

 await publish();
 await page.waitForFunction(()=>document.querySelector('#template-admin-result')?.textContent.includes('Сверка личных версий выполнена'),null,{timeout:120000});
 assert.equal(apiWrites,writesAfterTimeout,'retry does not write a second release');
 assert.equal(releases.length,2);
 const published=(await history()).find(row=>row.status==='PUBLISHED');
 assert.equal(published.id,pending.id);
 assert.equal(published.receipt.changed,3);
 await manager(doctor.page);
 await doctor.page.locator('[data-catalog-history] > summary').click();
 await doctor.page.locator('#template-catalog-check').click();
 await doctor.page.getByRole('button',{name:'Установить',exact:true}).click();
 await doctor.page.waitForFunction(()=>document.querySelector('#template-catalog-status')?.textContent.includes('Установлено: 1.0.7'));
 for(const client of [owner,doctor]){
  const state=await client.page.evaluate(()=>window.desktop.templateCatalogState());
  assert.equal(state.version,'1.0.7');
  for(const [id,doc] of expected)assert.deepEqual(state.templates.find(row=>row.id===id).doc,doc,id);
  await client.page.locator('.dialog [data-close]').first().click();
  await client.page.locator('[data-tab="templates"]').click();
  await client.page.locator('#area-select').selectOption('spine');
  await client.page.locator('[data-template="spine-kkop"]').click();
  await client.page.locator('#editor .report-content').evaluate(el=>{
   const editor=el.editor;let range;
   editor.state.doc.descendants((node,pos)=>{
    if(node.isText&&node.marks.some(mark=>mark.type.name==='templateField'&&mark.attrs.id.startsWith('local.editable.')))range={from:pos,to:pos+node.nodeSize};
   });
   if(!range)throw Error('PUBLISHED_LOCAL_FIELD_MISSING');
   editor.view.focus();editor.commands.setTextSelection(range);
  });
  await client.page.keyboard.insertText('SYNTHETIC completed');
  assert.equal(await client.page.locator('#editor [data-field-id^="local.editable."]').first().getAttribute('data-filled'),'true');

 }
 const data=p.parse(p.unzip(releases[1].assets.find(asset=>asset.name==='catalog.xrszip').bytes,{catalog:true})['catalog.json'],p.LIMITS.archive);
 for(const source of templates.filter(row=>!expected.has(row.id)))assert.deepEqual(data.templates.find(row=>row.id===source.id),source,source.id);
 console.log('PASS editable fields via toolbar fill in ККОП, ПОП and ШОП+АРТ; NETWORK_TIMEOUT recovered with the original publication; two installed profiles and 110 unchanged templates');
}

try{
 const input=process.env.XRS094_SOURCE?await readFile(process.env.XRS094_SOURCE):execFileSync('curl',['-fsSL','https://github.com/002-421/XRS-Templates/releases/download/xrs-templates-v1.0.6/catalog.xrszip'],{maxBuffer:16*1024*1024});
 assert.equal(hash(input),'7c0b99589c1c46d07f07bd9f3c1e898365ae24223aa0fc6813a64ab0f41e2622','immutable approved 1.0.6 source');
 const templates=p.parse(p.unzip(input,{catalog:true})['catalog.json'],p.LIMITS.archive).templates;
 assert.equal(templates.length,113);for(const t of templates)areas.set(t.id,t.areaId);
 const version='1.0.6',archive=c.makeArchive(templates,version,{allowedImages:baseline.allowedImages}),publishedAt=new Date().toISOString(),archiveInfo={url:c.archiveUrl(version),size:archive.length,sha256:hash(archive)};
 const packages=templates.map(t=>({templateId:t.id,templateVersion:t.templateVersion,action:'add',...archiveInfo,templateSha256:hash(p.bytes(t)),templateSize:p.bytes(t).length,archiveVersion:version,summary:'Approved source fixture'}));
 const manifest={schemaVersion:3,type:'xrs-https-template-catalog',catalogId:'xrs-medical-templates',catalogVersion:version,sequence:1,channel:'stable',minimumXrsVersion:'0.4.86',publishedAt,publisher:{login:'002-421',id:c.OWNER_ID,repository:c.REPOSITORY},publicationId:'11111111-1111-4111-8111-111111111111',previousVersion:'0.0.0',previousManifestSha256:null,contentSha256:c.contentHash(templates),archive:archiveInfo,packages,revisions:packages.map(e=>({...e,status:'Active',publishedAt,approvedBy:'github:002-421'}))};c.manifest(p.bytes(manifest),{appVersion});
 releases.push({id:++nextId,tag_name:c.tag(version),draft:false,prerelease:false,assets:[{name:'catalog.xrszip',bytes:archive,size:archive.length},{name:'catalog-manifest.json',bytes:p.bytes(manifest),size:p.bytes(manifest).length}]});
 console.log('Isolated catalog fixture ready');const owner=await launch(0),doctor=await launch(1);
 for(const client of [owner,doctor]){await manager(client.page);await client.page.locator('[data-catalog-history] > summary').click();await client.page.locator('#template-catalog-check').click();await client.page.getByRole('button',{name:'Установить',exact:true}).click();await client.page.waitForFunction(()=>document.querySelector('#template-catalog-status')?.textContent.includes('Установлено: 1.0.6'));await client.page.locator('.dialog [data-close]').first().click();}
 if(formattingContinuity){
  await verifyFormattingContinuity(owner,doctor,templates);
 }else{
 console.log('PASS isolated baseline installed in two profiles');await local(owner.page,'spine-shop','SYNTHETIC cervical edit. ');
 // Reopen the saved personal revision through the ordinary editor, then use
 // its real formatting and independent-size controls.
 await owner.page.locator('[data-template="spine-shop"]').click();await owner.page.locator('#edit-template').click();
 await owner.page.locator('#editor .report-content').evaluate(el=>{const e=el.editor;let target;e.state.doc.descendants((n,pos)=>{if(!target&&n.isText&&n.text.includes('SYNTHETIC cervical edit.'))target={from:pos+n.text.indexOf('SYNTHETIC'),to:pos+n.text.indexOf('SYNTHETIC')+9};});if(!target)throw Error('PERSONAL_TEXT_NOT_REOPENED');e.commands.setTextSelection(target);});
 const wasItalic=await owner.page.locator('#editor .report-content').evaluate(el=>el.editor.isActive('italic'));await owner.page.locator('[data-command="italic"]').click();
 await owner.page.locator('#editor .report-content').evaluate(el=>{const e=el.editor;let pos;e.state.doc.descendants((n,p)=>{if(pos===undefined&&n.isText&&n.text.includes('cervical edit.'))pos=p+n.text.length;});e.commands.setTextSelection(pos);});
 await owner.page.locator('#create-editable-size').click();await owner.page.locator('#save-template').click();
 const saved=await owner.page.evaluate(()=>JSON.parse(localStorage.getItem('mri-alliance.templates.v4'))['spine-shop']);const source=templates.find(t=>t.id==='spine-shop'),prepared=publicationDocument(source,saved);
 assert.ok(p.textOf(prepared).includes('SYNTHETIC cervical edit.'));p.validateTemplate({...source,doc:prepared},{allowedImages:baseline.allowedImages});
 const measurements=p.structure(prepared).sizes;assert.equal(measurements.length,p.structure(source.doc).sizes.length+1);const sizeId=measurements.find(e=>!p.structure(source.doc).sizes.some(s=>s.id===e.id)).id;
 let italic=false;const walk=n=>{if(n.type==='text'&&n.text.includes('SYNTHETIC')&&n.marks?.some(m=>m.type==='italic'))italic=true;n.content?.forEach(walk);};walk(prepared);assert.equal(italic,!wasItalic,'ordinary toolbar formatting change survives publication conversion');
 console.log('PASS ordinary SHOP editor save, reopen, formatting and new independent size');await local(owner.page,'spine-pop','SYNTHETIC unselected lumbar edit. ');const personalPop=await owner.page.evaluate(()=>JSON.parse(localStorage.getItem('mri-alliance.templates.v4'))['spine-pop']);
 const extra=templates.filter(t=>t.modality==='MRI'&&!['spine-shop','spine-pop'].includes(t.id)).slice(0,8);for(const t of extra)await local(owner.page,t.id,'SYNTHETIC performance edit. ');
 const ten=await owner.page.evaluate(()=>JSON.parse(localStorage.getItem('mri-alliance.templates.v4')));assert.equal(Object.keys(ten).length,10);
 const thirty={...ten};for(const t of templates.filter(t=>t.modality==='MRI'&&!thirty[t.id]).slice(0,20)){const doc=structuredClone(t.doc);doc.content[1].content.unshift({type:'paragraph',content:[{type:'text',text:'SYNTHETIC extra index fixture.'}]});thirty[t.id]=doc;}
 const all={...thirty};for(const t of templates)if(!all[t.id])all[t.id]=t.doc;for(const count of [1,10,30,113]){const subset=Object.fromEntries(Object.entries(all).slice(0,count));await owner.page.evaluate(rows=>{localStorage.setItem('mri-alliance.templates.v4',JSON.stringify(rows));localStorage.removeItem('xrs.template-change-index.v1');},subset);const before=readCalls,beforeAuth=authCalls;await manager(owner.page);await owner.page.waitForFunction(n=>document.querySelector('#template-publication-list')?.dataset.checked===String(n),count);const cold=await owner.page.locator('#template-publication-list').evaluate(el=>Number(el.dataset.elapsedMs));assert.equal(await owner.page.locator('#template-publication-list input').count(),Math.min(count,30));await owner.page.locator('.dialog [data-close]').first().click();await manager(owner.page);await owner.page.waitForFunction(n=>document.querySelector('#template-publication-list')?.dataset.checked===String(n),count);const cached=await owner.page.locator('#template-publication-list').evaluate(el=>({ms:Number(el.dataset.elapsedMs),hits:Number(el.dataset.cacheHits)}));assert.equal(cached.hits,count);assert.equal(authCalls,beforeAuth);assert.equal(readCalls,before,'offline list and checkbox changes never authorize or inspect GitHub');await owner.page.locator('#publication-select-all').click();await owner.page.locator('#publication-select-none').click();assert.equal(readCalls,before);const box=await owner.page.locator('.template-publication-row').first().evaluate(el=>{const r=el.getBoundingClientRect(),c=el.querySelector('input').getBoundingClientRect(),t=el.querySelector('span').getBoundingClientRect();return {checkboxLeft:c.left< t.left,centered:Math.abs(c.y+c.height/2-(r.y+r.height/2))<2};});assert.ok(box.checkboxLeft&&box.centered);metrics.push({count,coldMs:cold,cachedMs:cached.ms,hits:cached.hits});await owner.page.locator('.dialog [data-close]').first().click();}
 console.log('PERFORMANCE',JSON.stringify(metrics));await owner.page.evaluate(rows=>localStorage.setItem('mri-alliance.templates.v4',JSON.stringify(rows)),ten);

 const reportBefore=await snap(owner.page);await manager(owner.page);await owner.page.locator('#template-publication-list input[value="spine-shop"]').waitFor();assert.equal(await owner.page.locator('#template-publication-list input').count(),10);assert.equal(await owner.page.getByRole('button',{name:'Подробности ошибки',exact:true}).isVisible(),false);
 await owner.page.locator('#publication-select-all').click();await owner.page.locator('#template-admin-publish').click();await owner.page.getByRole('button',{name:'Да, опубликовать',exact:true}).waitFor();const validation10=Number(await owner.page.locator('#template-admin-result').getAttribute('data-validation-ms'));metrics.push({selected:10,validationMs:validation10,...JSON.parse(await owner.page.locator('#template-admin-result').getAttribute('data-validation-breakdown'))});console.log('VALIDATION10',JSON.stringify(metrics.at(-1)));assert.ok(authCalls>0,'owner authorization is checked immediately before preparation');assert.equal(await owner.page.locator('.publication-confirmation').count(),1);assert.ok(await owner.page.locator('.dialog [data-close]').first().isDisabled());assert.equal(await owner.page.locator('.publication-confirmation button').count(),2);assert.equal(await owner.page.locator('#template-upload-panel button').count(),0);await owner.page.locator('.publication-confirmation [data-cancel]').click();await owner.page.locator('#publication-select-none').click();assert.equal(releases.length,1,'cancel never publishes');
 await owner.page.locator('#template-publication-list input[value="spine-shop"]').check();await owner.page.locator('#template-admin-publish').click();await owner.page.getByRole('button',{name:'Да, опубликовать',exact:true}).waitFor();await owner.page.evaluate(()=>{const key='mri-alliance.templates.v4',rows=JSON.parse(localStorage.getItem(key));rows['spine-shop'].content[1].content.push({type:'paragraph',content:[{type:'text',text:'SYNTHETIC concurrent edit'}]});localStorage.setItem(key,JSON.stringify(rows));});await owner.page.getByRole('button',{name:'Да, опубликовать',exact:true}).click();await owner.page.getByRole('button',{name:'Подробности ошибки',exact:true}).click();await owner.page.getByText(/Код: LOCAL_TEMPLATE_CHANGED/).waitFor();assert.equal(releases.length,1);assert.ok((await owner.page.evaluate(()=>localStorage.getItem('mri-alliance.templates.v4'))).includes('SYNTHETIC concurrent edit'));await owner.page.evaluate(rows=>localStorage.setItem('mri-alliance.templates.v4',JSON.stringify(rows)),ten);await owner.page.locator('.dialog [data-close]').first().click();await manager(owner.page);await owner.page.locator('#template-publication-list input[value="spine-shop"]').waitFor();await owner.page.locator('#template-publication-list input[value="spine-shop"]').check();await owner.page.locator('#template-admin-publish').click();await owner.page.getByRole('button',{name:'Да, опубликовать',exact:true}).click();await owner.page.waitForFunction(()=>document.querySelector('#template-admin-result')?.textContent.includes('Сверка личных версий выполнена'),null,{timeout:120000});
 assert.equal(releases.length,2,'one new catalog release');assert.equal(releases[1].tag_name,c.tag('1.0.7'));const updated=p.parse(p.unzip(releases[1].assets.find(a=>a.name==='catalog.xrszip').bytes,{catalog:true})['catalog.json'],p.LIMITS.archive),shop=updated.templates.find(t=>t.id==='spine-shop');assert.equal(updated.templates.length,113);assert.equal(shop.templateVersion,'0.0.4');assert.deepEqual(shop.doc,prepared);
 for(const before of templates.filter(t=>t.id!=='spine-shop'))assert.deepEqual(updated.templates.find(t=>t.id===before.id),before,'unselected '+before.id+' unchanged');
 const locals=await owner.page.evaluate(()=>JSON.parse(localStorage.getItem('mri-alliance.templates.v4')));assert.equal(locals['spine-shop'],undefined);assert.deepEqual(locals['spine-pop'],personalPop);assert.equal(await owner.page.locator('#template-publication-list input').count(),9);assert.equal(await owner.page.locator('#template-publication-list input[value="spine-pop"]').count(),1);
 assert.equal(await owner.page.evaluate(()=>JSON.parse(localStorage.getItem('mri-alliance.template-selections.v1')??'{}')['spine-shop']),undefined);await owner.page.locator('.dialog [data-close]').first().click();assert.deepEqual(await snap(owner.page),reportBefore,'open report remains unchanged');
 await owner.page.locator('#area-select').selectOption('spine');assert.equal(await owner.page.locator('[data-revision-template="spine-shop"] option').count(),1);assert.match(await owner.page.locator('[data-revision-template="spine-shop"]').textContent(),/0\.0\.4/);
 console.log('PASS SHOP 0.0.4 / catalog 1.0.7 published and installed; 112 unchanged; SHOP duplicate removed; POP retained');
 // A broken independent local revision must not hide the valid unpublished POP.
 await owner.page.evaluate(source=>{const key='mri-alliance.templates.v4',rows=JSON.parse(localStorage.getItem(key));const doc=structuredClone(source.doc);doc.content[1].content[0].content[0].marks=[{type:'bold'},{type:'bold'}];rows['spine-shop-art']=doc;localStorage.setItem(key,JSON.stringify(rows));},templates.find(t=>t.id==='spine-shop-art'));
 await manager(owner.page);await owner.page.getByRole('button',{name:'Подробности ошибки',exact:true}).click();await owner.page.getByText(/Код: TEMPLATE_DUPLICATE_MARK/).waitFor();assert.equal(await owner.page.locator('#template-publication-list input[value="spine-pop"]').count(),1);await owner.page.getByRole('button',{name:'Скопировать сведения',exact:true}).click();await owner.page.getByRole('button',{name:'Скопировано',exact:true}).waitFor();const copied=await owner.app.evaluate(({clipboard})=>clipboard.readText());assert.match(copied,/TEMPLATE_DUPLICATE_MARK/);assert.match(copied,/spine-shop-art/);assert.match(copied,/Структура: content\.1\.content\.0\.content\.0\.marks\.bold/);assert.ok(!copied.includes('SYNTHETIC'));
 await owner.app.evaluate(({ipcMain})=>{ipcMain.removeHandler('report:copy-plain');ipcMain.handle('report:copy-plain',()=>{throw Error('SYNTHETIC_CLIPBOARD_DENIED');});});await owner.page.getByRole('button',{name:'Скопировано',exact:true}).click();await owner.page.getByRole('button',{name:'Выделите и скопируйте сведения ниже',exact:true}).waitFor();assert.match(await owner.page.locator('.dialog pre').filter({hasText:'TEMPLATE_DUPLICATE_MARK'}).innerText(),/TEMPLATE_DUPLICATE_MARK/);await owner.page.locator('.dialog [data-close]').first().click();
 console.log('PASS original structural diagnostic, real clipboard and denied clipboard fallback');
 // Installation fails once on the second client. Its previous active catalog
 // and a different personal revision must remain usable until retry succeeds.
 await local(doctor.page,'spine-gop','SYNTHETIC second profile. ');const doctorLocal=await doctor.page.evaluate(()=>localStorage.getItem('mri-alliance.templates.v4'));
 await manager(doctor.page);await doctor.page.locator('[data-catalog-history] > summary').click();await doctor.page.locator('#template-catalog-check').click();failArchive=true;await doctor.page.getByRole('button',{name:'Установить',exact:true}).click();await doctor.page.getByRole('button',{name:'Подробности ошибки',exact:true}).click();await doctor.page.getByText(/Код: NETWORK_SERVER/).waitFor();assert.equal((await doctor.page.evaluate(()=>window.desktop.templateCatalogState())).version,'1.0.6');assert.equal(await doctor.page.evaluate(()=>localStorage.getItem('mri-alliance.templates.v4')),doctorLocal);
 await doctor.page.locator('#template-catalog-check').click();await doctor.page.getByRole('button',{name:'Установить',exact:true}).click();await doctor.page.waitForFunction(()=>document.querySelector('#template-catalog-status')?.textContent.includes('Установлено: 1.0.7'));assert.equal(await doctor.page.evaluate(()=>localStorage.getItem('mri-alliance.templates.v4')),doctorLocal);await doctor.page.locator('.dialog [data-close]').first().click();
 const alz=templates.find(t=>t.id==='head-gm-altsgeimer'),gm=templates.find(t=>t.id==='head-gm');await owner.page.evaluate(({alz,gm})=>{const key='xrs.template-conflicts.v1',conflicts=JSON.parse(localStorage.getItem(key)??'{}'),local=structuredClone(gm.doc),base=structuredClone(gm.doc);if(local.content[1].content[0].attrs?.editableHighlight)local.content[1].content[0].attrs.editableHighlight.edited=true;local.content[1].content[0].content=[{type:'text',text:'SYNTHETIC LOCAL CONFLICT'}];base.content[1].content[0].content=[{type:'text',text:'SYNTHETIC BASE CONFLICT'}];for(const [source,doc,before]of [[alz,alz.doc,alz.doc],[gm,local,base]])conflicts[source.id]={id:source.id,base:before,local:doc,incoming:source.doc,retired:false,reason:'overlap',catalogVersion:'1.0.7'};localStorage.setItem(key,JSON.stringify(conflicts));const bases=JSON.parse(localStorage.getItem('xrs.template-bases.v1')??'{}');bases[gm.id]=base;localStorage.setItem('xrs.template-bases.v1',JSON.stringify(bases));const selections=JSON.parse(localStorage.getItem('mri-alliance.template-selections.v1')??'{}');selections[gm.id]='current';localStorage.setItem('mri-alliance.template-selections.v1',JSON.stringify(selections));},{alz,gm});
 for(const client of [owner,doctor]){const state=await client.page.evaluate(()=>window.desktop.templateCatalogState());assert.equal(state.version,'1.0.7');assert.deepEqual(state.templates.find(t=>t.id==='spine-shop').doc,shop.doc);await client.app.close();}
 console.log('PASS second client interrupted installation recovered without local data loss');let restartedOwner=await launch(0,false);const restartedDoctor=await launch(1,false);
 for(const client of [restartedOwner,restartedDoctor]){await client.page.locator('[data-tab="templates"]').click();await client.page.locator('#area-select').selectOption('spine');await client.page.locator('[data-template="spine-shop"]').click();assert.ok(p.textOf(await snap(client.page)).includes('SYNTHETIC cervical edit.'));const state=await client.page.evaluate(()=>window.desktop.templateCatalogState());assert.equal(state.version,'1.0.7');assert.deepEqual(state.templates.find(t=>t.id==='spine-shop').doc,shop.doc);assert.ok(p.structure(state.templates.find(t=>t.id==='spine-shop').doc).sizes.some(s=>s.id===sizeId));}
 console.log('PASS two cold restarts and actual opened SHOP content');const stateA=await restartedOwner.page.evaluate(()=>window.desktop.templateCatalogState()),stateB=await restartedDoctor.page.evaluate(()=>window.desktop.templateCatalogState());assert.equal(stateA.manifestSha256,stateB.manifestSha256);assert.deepEqual(await restartedOwner.page.evaluate(()=>JSON.parse(localStorage.getItem('mri-alliance.templates.v4'))['spine-pop']),personalPop);
 console.log('Checking orphan conflicts after restart');const recovered=await restartedOwner.page.evaluate(()=>({locals:JSON.parse(localStorage.getItem('mri-alliance.templates.v4')),conflicts:JSON.parse(localStorage.getItem('xrs.template-conflicts.v1')??'{}')}));assert.equal(recovered.locals[alz.id],undefined);assert.equal(recovered.conflicts[alz.id],undefined,'orphan identical Alzheimer conflict is completed');assert.ok(recovered.locals[gm.id],'different orphan revision is recovered, never silently lost');
 await restartedOwner.page.locator('#area-select').selectOption(areas.get(gm.id));assert.equal(await restartedOwner.page.locator('[data-revision-template="'+gm.id+'"] option').count(),2);assert.equal(await restartedOwner.page.locator('[data-revision-template="'+gm.id+'"]').inputValue(),'current','previous explicit choice preserved');
 console.log('Resolving local conflict choice');await manager(restartedOwner.page);await restartedOwner.page.locator('[data-catalog-history] > summary').click();await restartedOwner.page.locator('[data-template-conflict="'+gm.id+'"][data-conflict-choice="local"]').click();assert.equal(await restartedOwner.page.evaluate(id=>JSON.parse(localStorage.getItem('xrs.template-conflicts.v1')??'{}')[id],gm.id),undefined);await restartedOwner.page.locator('.dialog [data-close]').first().click();assert.equal(await restartedOwner.page.locator('[data-revision-template="'+gm.id+'"]').inputValue(),'personal');
 await restartedOwner.app.close();restartedOwner=await launch(0,false);await restartedOwner.page.locator('[data-tab="templates"]').click();await restartedOwner.page.locator('#area-select').selectOption(areas.get(gm.id));assert.equal(await restartedOwner.page.locator('[data-revision-template="'+gm.id+'"]').inputValue(),'personal');
 await restartedOwner.page.evaluate(source=>{const local=JSON.parse(localStorage.getItem('mri-alliance.templates.v4'))[source.id],conflicts=JSON.parse(localStorage.getItem('xrs.template-conflicts.v1')??'{}');conflicts[source.id]={id:source.id,base:source.doc,local,incoming:source.doc,retired:false,reason:'overlap',catalogVersion:'1.0.7'};localStorage.setItem('xrs.template-conflicts.v1',JSON.stringify(conflicts));},gm);await manager(restartedOwner.page);await restartedOwner.page.locator('[data-catalog-history] > summary').click();await restartedOwner.page.locator('[data-template-conflict="'+gm.id+'"][data-conflict-choice="incoming"]').click();assert.equal(await restartedOwner.page.evaluate(id=>JSON.parse(localStorage.getItem('mri-alliance.templates.v4'))[id],gm.id),undefined);await restartedOwner.page.locator('.dialog [data-close]').first().click();assert.equal(await restartedOwner.page.locator('[data-revision-template="'+gm.id+'"] option').count(),1);console.log('PASS orphan Alzheimer conflict cleared; different personal revision recovered; both conflict actions update storage and version selection');
 // No difference on the already-installed SHOP can create another release.
 await manager(restartedOwner.page);await restartedOwner.page.locator('#template-publication-list input[value="spine-pop"]').waitFor();assert.equal(await restartedOwner.page.locator('#template-publication-list input[value="spine-shop"]').count(),0);assert.equal(releases.length,2);
 await manager(restartedDoctor.page);await restartedDoctor.page.locator('[data-catalog-history] > summary').click();await restartedDoctor.page.locator('#template-catalog-rollback').click();await restartedDoctor.page.getByRole('button',{name:'Подтвердить откат',exact:true}).click();await restartedDoctor.page.waitForFunction(()=>document.querySelector('#template-catalog-status')?.textContent.includes('Установлено: 1.0.6'));assert.equal(await restartedDoctor.page.evaluate(()=>localStorage.getItem('mri-alliance.templates.v4')),doctorLocal);await restartedDoctor.page.locator('#template-catalog-check').click();await restartedDoctor.page.getByRole('button',{name:'Установить',exact:true}).click();await restartedDoctor.page.waitForFunction(()=>document.querySelector('#template-catalog-status')?.textContent.includes('Установлено: 1.0.7'));assert.ok((await restartedDoctor.page.evaluate(()=>window.desktop.templateCatalogState())).history.length>=3);
 offline=true;await restartedDoctor.page.evaluate(async()=>{try{await window.desktop.checkTemplateUpdates();}catch{}});assert.equal((await restartedDoctor.page.evaluate(()=>window.desktop.templateCatalogState())).version,'1.0.7');
 await writeFile(out+'/acceptance-094.json',JSON.stringify({status:'PASS',baseline:'approved public 1.0.6 (read-only)',catalogVersion:'1.0.7',templateId:'spine-shop',templateVersion:shop.templateVersion,unchangedTemplates:112,twoColdRestarts:true,interruptedInstallRecovered:true,personalPopRetained:true,clipboard:'real Electron IPC; success and denial fallback',realGitHubPublication:false,performance:metrics,manifestSha256:stateA.manifestSha256},null,2));
 console.log('::notice title=XRS094 performance::'+JSON.stringify(metrics));console.log('PASS actual 1.0.6 SHOP → ordinary editor save/reopen → selective publication 1.0.7/0.0.4 → two installed/cold-started clients; 112 unchanged, POP retained, independent size and italic retained, real clipboard, failed installation retried; production unchanged.');

 }
}catch(error){console.error('ORIGINAL_E2E_FAILURE',error.stack);for(const app of apps){const page=app.windows().find(page=>!page.isClosed());if(!page)continue;console.error('SYNTHETIC DIAGNOSTIC',await page.evaluate(()=>({result:document.querySelector('#template-admin-result')?.textContent,details:[...document.querySelectorAll('.dialog pre')].map(n=>n.textContent)})));}throw error;}finally{for(const app of apps)await app.close().catch(()=>{});await new Promise(resolve=>server.close(resolve));await rm(temp,{recursive:true,force:true,maxRetries:10,retryDelay:200});}
