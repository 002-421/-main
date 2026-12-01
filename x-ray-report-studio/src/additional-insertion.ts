import {Fragment,Slice} from '@tiptap/pm/model';
import {TextSelection} from '@tiptap/pm/state';
import type {Editor} from '@tiptap/core';
import type {RichNode} from './model.ts';
import {prepareInlineDocument,resetInlineTemplate,initializeTemplateTracking} from './inline-fields.ts';

export function rekeyAdditionalDescription(input:RichNode):RichNode{
 const doc=prepareInlineDocument(resetInlineTemplate(input));
 doc.content=doc.content?.flatMap(n=>n.type==='reportSection'?n.content??[]:[n]);
 const ids=new Map<string,string>();
 const id=(old:string,prefix:string)=>{if(!ids.has(old))ids.set(old,prefix+crypto.randomUUID());return ids.get(old)!;};
 const walk=(n:RichNode)=>{
  if(n.attrs?.editableHighlight){const field=n.attrs.editableHighlight;n.attrs.editableHighlight={...field,id:id(field.id,'editable.additional.')};}
  for(const m of n.marks??[]){if(m.type==='templateField')m.attrs={...m.attrs,id:id(m.attrs!.id,'local.editable.additional.')};if(m.type==='templateSize')m.attrs={...m.attrs,id:id(m.attrs!.id,'measurement.additional.')};if(m.type==='templateHighlight')m.attrs={...m.attrs,id:id(m.attrs!.id,'editable.additional.')};}
  n.content?.forEach(walk);
 };walk(doc);return initializeTemplateTracking(doc);
}
/** A one-paragraph snippet is inline; block insertion stays one history transaction. */
export function insertAdditionalDescription(editor:Editor,input:RichNode){
 const {from,to,$from}=editor.state.selection,doc=rekeyAdditionalDescription(input);
 const inherited=(editor.state.storedMarks??$from.marks()).filter(m=>!['templateField','templateSize','templateHighlight','highlight'].includes(m.type.name));
 const inherit=(n:RichNode)=>{if(n.type==='text'){const marks=n.marks??[];n.marks=[...inherited.filter(m=>!marks.some(mark=>mark.type===m.type.name)).map(m=>m.toJSON()),...marks];}n.content?.forEach(inherit);};doc.content?.forEach(inherit);
 const paragraphStyle=Object.fromEntries(['fontFamily','fontSizePt','textAlign','lineHeight','spaceBeforePt','spaceAfterPt','firstLineIndentPt','indentLeftPt','indentRightPt'].filter(key=>$from.parent.attrs[key]!=null).map(key=>[key,$from.parent.attrs[key]]));
 for(const block of doc.content??[])if(block.type==='paragraph')block.attrs={...paragraphStyle,...block.attrs};
 const blocks=doc.content??[],inline=blocks.length===1&&blocks[0].type==='paragraph'&&$from.parent.isTextblock;
 if(inline)return editor.chain().focus().insertContentAt({from,to},blocks[0].content??[]).run();
 if(blocks.length>1&&blocks.every(n=>n.type==='paragraph')&&$from.parent.type.name==='paragraph'&&editor.state.selection.$to.parent.type.name==='paragraph'){
  const nodes=blocks.map(n=>editor.schema.nodeFromJSON(n));
  const tr=editor.state.tr.replaceRange(from,to,new Slice(Fragment.fromArray(nodes),1,1));
  // Splitting a yellow source paragraph must not clone its structural identity.
  const prompt=$from.parent.attrs.editableHighlight?.id;let seen=false;
  if(prompt)tr.doc.descendants((node,pos)=>{if(node.attrs.editableHighlight?.id===prompt){if(!seen){seen=true;return;}tr.setNodeMarkup(pos,undefined,{...node.attrs,editableHighlight:null});tr.removeMark(pos+1,pos+node.nodeSize-1,editor.schema.marks.templateHighlight);}});
  tr.setSelection(TextSelection.near(tr.doc.resolve(tr.mapping.map(to))));editor.view.dispatch(tr.scrollIntoView());editor.view.focus();return true;
 }
 return editor.chain().focus().insertContentAt({from,to},blocks).run();
}
