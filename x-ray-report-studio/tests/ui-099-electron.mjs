import assert from 'node:assert/strict';
import {mkdtemp,mkdir,readFile,writeFile,rm} from 'node:fs/promises';
import path from 'node:path';
import os from 'node:os';
import {_electron} from 'playwright-core';
import {unzipSync,strFromU8} from 'fflate';
import {ownerRuntime} from './helpers/owner-runtime.mjs';
import runtime from '../electron/template-publisher-runtime.cjs';
const temp=await mkdtemp(path.join(os.tmpdir(),'xrs-099-'));
const root=await ownerRuntime(path.join(temp,'app')),out=path.resolve('test-output/ui-099');
await mkdir(out,{recursive:true});
let app;
try{
 app=await _electron.launch({executablePath:process.env.ELECTRON_PATH||path.resolve('node_modules/electron/dist',process.platform==='win32'?'electron.exe':'electron'),cwd:root,args:['.', '--user-data-dir='+path.join(temp,'profile'),'--no-sandbox','--ozone-platform=headless','--disable-gpu']});
 const page=await app.firstWindow();page.setDefaultTimeout(30000);
 const body=page.locator('#editor .report-content');
 await body.waitFor();
 await page.setViewportSize({width:1500,height:1000});
 const doc={type:'doc',content:[{type:'paragraph',content:[{type:'text',text:'SYNTHETIC editable text for visual confirmation.'}]}]};
 for(const mode of ['report','template']){
  if(mode==='template')await page.locator('#edit-template').click();
  for(const theme of ['light','dark'])for(const zoom of [100,140,190]){
   await page.evaluate(({theme,zoom})=>{
    document.documentElement.dataset.theme=theme;
    const input=document.querySelector('#zoom');input.value=zoom;input.dispatchEvent(new Event('input',{bubbles:true}));
   },{theme,zoom});
   await body.evaluate((el,doc)=>{el.editor.commands.setContent(doc);el.editor.view.focus();el.editor.commands.setTextSelection({from:1,to:10});},doc);
   await page.locator('#fill-text').click();
   const selection=await body.evaluate(el=>({from:el.editor.state.selection.from,to:el.editor.state.selection.to,focused:el.editor.view.hasFocus()}));
   assert.deepEqual(selection,{from:1,to:10,focused:true});
   assert.equal(await body.locator('[data-template-field]').count(),1);
   await page.screenshot({path:path.join(out,mode+'-'+theme+'-'+zoom+'.png')});
   const saved=await body.evaluate(el=>el.editor.getJSON());
   await page.keyboard.press('Control+z');assert.equal(await body.locator('[data-template-field]').count(),0);
   await page.keyboard.press('Control+y');assert.equal(await body.locator('[data-template-field]').count(),1);
   await body.evaluate((el,doc)=>el.editor.commands.setContent(doc),saved);
   assert.equal(await body.locator('[data-template-field]').count(),1);
   if(mode==='template'){
    await body.evaluate(el=>{el.editor.view.focus();el.editor.commands.setTextSelection({from:1,to:el.editor.state.doc.child(0).nodeSize-1});});
    await page.locator('#create-editable-paragraph').click();
    assert.equal(await body.locator('[data-template-highlight]').count(),1);
    await page.screenshot({path:path.join(out,'paragraph-'+theme+'-'+zoom+'.png')});
   }
  }
  if(mode==='template')await page.locator('#cancel-template').click();
 }
 const loaded=await new runtime.SimplePublisher().loadSources(),source=structuredClone(loaded.sources.get('head-gm').doc);
 const walk=node=>{
  for(const mark of node.marks??[])if(mark.type==='templateField'&&mark.attrs.id==='HEAD.BASE.2.FIELD.0043'){
   node.text='SYNTHETIC LOCAL';mark.attrs={...mark.attrs,hint:node.text,original:node.text,filled:true};
  }
  node.content?.forEach(walk);
 };walk(source);
 await page.evaluate(doc=>{
  const settings=JSON.parse(localStorage.getItem('mri-alliance.settings.v3')??'{}');settings.doctor='SYNTHETIC PROFILE';
  localStorage.setItem('mri-alliance.settings.v3',JSON.stringify(settings));
  localStorage.setItem('mri-alliance.templates.v4',JSON.stringify({'head-gm':doc}));
  localStorage.setItem('mri-alliance.template-selections.v1',JSON.stringify({'head-gm':'personal'}));
 },source);
 await page.reload();await body.waitFor();
 await page.locator('#add-report-tab').click();
 assert.equal(await page.locator('.sidebar #export-template-docx,.sidebar #import-template-docx,.sidebar #restore-template-backup').count(),0);
 const before=await page.evaluate(()=>({templates:localStorage.getItem('mri-alliance.templates.v4'),versions:localStorage.getItem('mri-alliance.template-versions.v1')}));
 for(const theme of ['light','dark']){
  await page.evaluate(theme=>document.documentElement.dataset.theme=theme,theme);
  const contrast=await page.locator('#template-packages').evaluate(el=>{
   const style=getComputedStyle(el),rgb=s=>s.match(/[\d.]+/g).slice(0,3).map(Number);
   const luminance=values=>values.map(v=>{v/=255;return v<=.04045?v/12.92:((v+.055)/1.055)**2.4;}).reduce((sum,v,i)=>sum+v*[.2126,.7152,.0722][i],0);
   const a=luminance(rgb(style.color)),b=luminance(rgb(style.backgroundColor==='rgba(0, 0, 0, 0)'?'rgb(255,255,255)':style.backgroundColor));
   return (Math.max(a,b)+.05)/(Math.min(a,b)+.05);
  });
  assert.ok(contrast>=4.5);
 }
 await page.locator('#template-packages').focus();await page.keyboard.press('Enter');
 await page.locator('#package-list').waitFor();
 assert.equal(await page.locator('#export-template-docx,#import-template-docx,#restore-template-backup').count(),3);
 async function download(selector,file){
  await rm(file,{force:true});
  await app.evaluate(({session},file)=>session.defaultSession.once('will-download',(_event,item)=>item.setSavePath(file)),file);
  await page.locator(selector).click();
  if(await page.locator('#continue-yellow-export').count())await page.locator('#continue-yellow-export').click();
  for(let attempt=0;attempt<600;attempt++){
   try{return unzipSync(await readFile(file));}catch{}
   await new Promise(resolve=>setTimeout(resolve,50));
  }
  throw Error('DOWNLOAD_TIMEOUT');
 }
 for(let i=0;i<2;i++){
  const zip=await download('#export-template-docx',path.join(out,'template-'+i+'.docx'));
  const xml=strFromU8(zip['word/document.xml']);
  assert.ok(xml.includes('Ф.И.О. врача'));assert.ok(xml.includes('дд.мм.гггг'));
  assert.match(xml,/<w:highlight w:val="yellow"/);
  for(const bytes of Object.values(zip))assert.ok(!Buffer.from(bytes).toString().includes('SYNTHETIC LOCAL')&&!Buffer.from(bytes).toString().includes('SYNTHETIC PROFILE'));
 }
 assert.deepEqual(await page.evaluate(()=>({templates:localStorage.getItem('mri-alliance.templates.v4'),versions:localStorage.getItem('mri-alliance.template-versions.v1')})),before);
 await page.locator('#restore-template-backup').click();
 await page.getByRole('heading',{name:'Резервные копии шаблонов',exact:true}).waitFor();
 await page.locator('.dialog [data-close]').first().click();
 await page.setViewportSize({width:800,height:800});
 await page.locator('#toggle-sidebar').click();
 await page.locator('#template-packages').hover();
 await page.screenshot({path:path.join(out,'sidebar-dark-narrow.png')});
 await page.locator('#template-packages').click();
 const chooserPromise=page.waitForEvent('filechooser');
 await page.locator('#import-template-docx').click();
 await (await chooserPromise).setFiles([]);
 await page.locator('.dialog [data-close]').first().click();
 await page.locator('#toggle-sidebar').click();
 await page.locator('#save-menu-toggle').click();
 const report=await download('#save-docx',path.join(out,'report.docx'));
 assert.ok(strFromU8(report['word/document.xml']).includes('SYNTHETIC PROFILE'));
 await writeFile(path.join(out,'acceptance.json'),JSON.stringify({status:'PASS',themes:['light','dark'],zoom:[100,140,190],selectionPreserved:true,templateIdentityReset:true,reportIdentityRetained:true,localSourceUnchanged:true,sidebarActionsMoved:true},null,2));
 console.log('PASS real Electron selection, template/report DOCX and sidebar entry points');
}finally{await app?.close().catch(()=>{});await rm(temp,{recursive:true,force:true,maxRetries:10,retryDelay:200});}
