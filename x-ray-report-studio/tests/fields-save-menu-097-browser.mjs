import assert from 'node:assert/strict';
import {chromium} from 'playwright-core';
import {createServer} from 'node:http';
import {readFile} from 'node:fs/promises';
import runtime from '../electron/template-publisher-runtime.cjs';
import {prepareInlineDocument,collectInlineFields} from '../src/inline-fields.ts';
const html=await readFile('dist/index.html');
const server=createServer((q,s)=>s.end(html));
await new Promise(r=>server.listen(0,r));
let browser;
try{
 browser=await chromium.launch({headless:true,...(process.env.CHROMIUM_PATH?{executablePath:process.env.CHROMIUM_PATH}:{}),args:['--no-sandbox']});
 const {sources}=await new runtime.SimplePublisher().loadSources();
 for(const deviceScaleFactor of [1,1.5,2]){
  const page=await browser.newPage({viewport:{width:1500,height:850},deviceScaleFactor});
  await page.goto('http://localhost:'+server.address().port);
  const body=page.locator('#editor .report-content');
  await body.waitFor();
  const source=structuredClone(sources.get('spine-kkop').doc);
  source.content=source.content.flatMap(section=>section.content);
  await body.evaluate((el,doc)=>el.editor.commands.setContent(doc),prepareInlineDocument(source));
  const ids=collectInlineFields(source).map(field=>field.id);
  for(const [index,id] of ids.entries()){
   await body.evaluate((el,id)=>{
    let range;el.editor.state.doc.descendants((n,pos)=>{
     if(n.isText&&n.marks.some(m=>m.type.name==='templateField'&&m.attrs.id===id))range={from:pos,to:pos+n.nodeSize};
    });
    el.editor.view.focus();el.editor.commands.setTextSelection(range);
   },id);
   await page.keyboard.insertText('SYNTHETIC '+index);
   const field=body.locator('[data-field-id="'+id+'"]');
   assert.equal(await field.getAttribute('data-filled'),'true');
   assert.equal(await field.locator('mark').count(),0);
   await page.keyboard.press('Control+z');
   assert.equal(await body.locator('[data-field-id="'+id+'"]').getAttribute('data-filled'),'false');
   await page.keyboard.press('Control+y');
   assert.equal(await body.locator('[data-field-id="'+id+'"]').getAttribute('data-filled'),'true');
  }
  const saved=await body.evaluate(el=>el.editor.getJSON());
  await body.evaluate((el,doc)=>el.editor.commands.setContent(doc),prepareInlineDocument(saved));
  assert.ok(collectInlineFields(await body.evaluate(el=>el.editor.getJSON())).every(f=>f.filled));
  for(const [width,height] of [[1500,850],[900,260],[700,600]]){
   await page.setViewportSize({width,height});
   for(const zoom of ['100','190']){
    await page.locator('#zoom').evaluate((el,value)=>el.value=value,zoom);await page.locator('#zoom').dispatchEvent('input');
    await page.evaluate(()=>new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve))));
    const before=await body.evaluate(el=>({json:JSON.stringify(el.editor.getJSON()),rect:JSON.stringify(el.getBoundingClientRect().toJSON())}));
    await page.locator('#save-menu-toggle').evaluate(el=>el.click());
    const metrics=await page.locator('#save-menu-items').evaluate(el=>{
     const rect=el.getBoundingClientRect();
     return {visible:rect.left>=0&&rect.right<=innerWidth&&rect.top>=0&&rect.bottom<=innerHeight,
      buttons:[...el.querySelectorAll('button')].every(b=>{const r=b.getBoundingClientRect();return document.elementFromPoint(r.x+r.width/2,r.y+r.height/2)?.closest('button')===b;})};
    });
    assert.deepEqual(metrics,{visible:true,buttons:true});
    await page.locator('#save-menu-toggle').evaluate(el=>el.click());
    assert.deepEqual(await body.evaluate(el=>({json:JSON.stringify(el.editor.getJSON()),rect:JSON.stringify(el.getBoundingClientRect().toJSON())})),before);
   }
  }
  await page.close();
 }
 console.log('PASS A–H and K–M/O: old service fields, independent edits, undo/redo, reload, menu geometry at 100/190% and device scales 1/1.5/2');
}finally{await browser?.close();server.close();}
