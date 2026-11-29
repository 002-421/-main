import assert from 'node:assert/strict';import {mkdtemp,mkdir,readFile,writeFile,rm} from 'node:fs/promises';import path from'node:path';import os from'node:os';import{_electron}from'playwright-core';import{unzipSync,strFromU8}from'fflate';import{ownerRuntime}from'./helpers/owner-runtime.mjs';import{chooseExport}from'./print-export-helpers.mjs';
const temp=await mkdtemp(path.join(os.tmpdir(),'xrs-export-096-')),runtime=await ownerRuntime(path.join(temp,'Runtime')),out=path.resolve('test-output/export-096');await mkdir(out,{recursive:true});let app;
try{app=await _electron.launch({executablePath:process.env.ELECTRON_PATH||path.resolve('node_modules/electron/dist',process.platform==='win32'?'electron.exe':'electron'),cwd:runtime,args:['.',`--user-data-dir=${temp}`,'--no-sandbox','--ozone-platform=headless','--disable-gpu']});const page=await app.firstWindow();page.setDefaultTimeout(30000);await page.locator('#editor .report-content').waitFor();
 const p=(text,attrs={})=>({type:'paragraph',attrs:{fontFamily:'Arial',fontSizePt:11,lineHeight:1.05,spaceBeforePt:0,spaceAfterPt:0,...attrs},content:text?[{type:'text',text}]:[]});

 const cases={A:[3,3],B:[50,8],C:[30,38],D:[8,75],E:[35,8],F:[80,8]};
 for(const [name,[descriptionCount,conclusionCount]] of Object.entries(cases)){
  const doc={type:'doc',attrs:{editableHighlightsVersion:1,fontFamily:'Arial',fontSizePt:11,lineHeight:1.05,spaceAfterPt:0},content:[
   ...Array.from({length:descriptionCount},(_,i)=>p('DESC'+name+String(i).padStart(3,'0')+' Синтетическое описание.')),
   ...Array.from({length:conclusionCount},(_,i)=>p((i===0?'ЗАКЛЮЧЕНИЕ: ':'')+'CONC'+name+String(i).padStart(3,'0')+' Синтетический пункт.')),
   ...Array.from({length:name==='E'?30:1},(_,i)=>p('Рекомендации: REC'+name+i)),
   p('Врач: Синтетический'),p('Дата: 01.01.2000')]};
  if(name==='F')doc.content[0].content.push({type:'text',text:'0,0',marks:[{type:'templateSize',attrs:{id:'synthetic.096',original:'0,0',filled:false}}]});
  await page.locator('#editor .report-content').evaluate((el,doc)=>{
   const e=el.editor,root=e.schema.nodeFromJSON(doc);e.commands.setContent(doc);
   let tr=e.state.tr;for(const [key,value]of Object.entries(root.attrs))tr=tr.setDocAttribute(key,value);e.view.dispatch(tr);
  },doc);
  const before=await page.locator('#editor .report-content').evaluate(el=>JSON.stringify(el.editor.getJSON()));
  const docxPath=path.join(out,name+'.docx'),pdfPath=path.join(out,name+'.pdf');
  await rm(docxPath,{force:true});await rm(pdfPath,{force:true});
  await app.evaluate(({session},file)=>session.defaultSession.once('will-download',(_event,item)=>item.setSavePath(file)),docxPath);
  await chooseExport(page,'#save-docx');
  async function ready(file){for(let i=0;i<600;i++){try{const raw=await readFile(file);if(file.endsWith('.docx')){unzipSync(raw);return raw;}if(raw.subarray(-1024).toString().includes('%%EOF'))return raw;}catch{}await new Promise(r=>setTimeout(r,50));}throw Error('EXPORT_NOT_WRITTEN '+file);}
  const zip=unzipSync(await ready(docxPath)),xml=strFromU8(zip['word/document.xml']);
  assert.ok(xml.includes('CONC'+name+String(conclusionCount-1).padStart(3,'0')));
  assert.ok(xml.includes('widowControl'));
  await app.evaluate(({dialog},file)=>{dialog.showSaveDialog=async()=>({canceled:false,filePath:file});},pdfPath);
  await chooseExport(page,'#export-pdf');await ready(pdfPath);
  assert.equal(await page.locator('#editor .report-content').evaluate(el=>JSON.stringify(el.editor.getJSON())),before);
  console.log('PASS export '+name);
 }

}finally{await app?.close().catch(()=>{});await rm(temp,{recursive:true,force:true,maxRetries:10,retryDelay:200});}
