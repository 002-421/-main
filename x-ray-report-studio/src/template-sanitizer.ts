import type { RichNode } from './model.ts';

const PERSONAL_FIELD = /(?:^|\.)(?:patient|birthdate|number|doctor|reportdate)$/i;
const PHYSICIAN_FIELD = 'HEAD.BASE.2.FIELD.0043';
const isPersonalField = (id:string,includeSharedPhysician=false) => PERSONAL_FIELD.test(id) || includeSharedPhysician&&id === PHYSICIAN_FIELD;
const placeholder = (kind: 'person' | 'physician' | 'date' | 'number', marks: RichNode['marks'] = []) => {
  const value = kind === 'physician' ? 'Ф.И.О. врача' : kind === 'person' ? 'Ф.И.О.' : kind === 'date' ? 'дд.мм.гггг' : 'номер исследования';
  const next = structuredClone(marks ?? []);
  if (!next.some(mark => mark.type === 'bold')) next.push({ type: 'bold' });
  const hi = next.find(mark => mark.type === 'highlight');
  if (hi) hi.attrs = { ...hi.attrs, color: '#ffff00' };
  else next.push({ type: 'highlight', attrs: { color: '#ffff00' } });
  return { type: 'text', text: value, marks: next } as RichNode;
};

function textOf(node: RichNode): string {
  if (node.type === 'text') return node.text ?? '';
  if (node.type === 'reportField') return String(node.attrs?.value || node.attrs?.hint || '');
  return node.content?.map(textOf).join('') ?? '';
}

function replaceIdentityLine(node: RichNode, kind: 'person' | 'date' | 'number',universalPhysician=false) {
  const full = textOf(node);
  const match = kind === 'person'
    ? /^(\s*(?:Врач(?:-рентгенолог)?|Ф\.?\s*И\.?\s*О\.?\s*пациента|Пациент)\s*:\s*)/iu.exec(full)
    : kind === 'date'
      ? /^(\s*(?:Дата\s+рождения|Дата)\s*:\s*)/iu.exec(full)
      : /^(\s*(?:Протокол\s+(?:МРТ|КТ)?-?исследования|Номер\s+исследования)\s*№?\s*:?\s*)/iu.exec(full);
  if (!match) return false;
  const label = kind === 'person' && /Врач/i.test(match[1]) ? 'Врач: ' : match[1];
  const marks = node.content?.find(child => child.type === 'text')?.marks ?? [];
  const content: RichNode[] = [{ type: 'text', text: label, marks: structuredClone(marks) }];
  if (kind === 'person' && /Врач/i.test(label) && /(?:^|\s)дата\s*:/iu.test(full)) {
    content.push(placeholder(universalPhysician?'physician':'person', marks), { type: 'text', text: ' дата: ', marks: structuredClone(marks) }, placeholder('date', marks));
  } else content.push(placeholder(universalPhysician&&kind==='person'&&/Врач/i.test(label)?'physician':kind, marks));
  node.content = content;
  return true;
}

/** Remove personal identity values only from template-package exports. */
export function sanitizeTemplateForExport(input: RichNode, includeSharedPhysician=false): RichNode {
  const doc = structuredClone(input);
  const personalRuns=new Map<string,{parent?:RichNode;index?:number;mergeable:boolean}>();
  const visit = (node: RichNode,parent?:RichNode,index?:number) => {
    if (node.type === 'reportField') {
      const id = String(node.attrs?.id ?? '');
      if (isPersonalField(id,includeSharedPhysician)) {
        node.attrs = { ...node.attrs, value: '', hint: id===PHYSICIAN_FIELD?'Ф.И.О. врача':/birthdate|reportdate/i.test(id) ? 'дд.мм.гггг' : /number/i.test(id) ? 'номер исследования' : 'Ф.И.О.' };
      }
    }
    if (node.type === 'text') {
      const mark = node.marks?.find(item => item.type === 'templateField' && isPersonalField(String(item.attrs?.id ?? ''),includeSharedPhysician));
      if (mark) {
        const id = String(mark.attrs?.id ?? '');
        if(includeSharedPhysician){
          const previous=personalRuns.get(id);
          const adjacent=previous&&previous.parent===parent&&previous.index!==undefined&&previous.index===index!-1;
          if(adjacent){
            personalRuns.set(id,{...previous,index});
            if(previous.mergeable){node.text='';return;}
          }else{
            const siblings=parent?.content??[];
            let end=index??0;
            while(end<siblings.length&&siblings[end].type==='text'&&siblings[end].marks?.some(item=>item.type==='templateField'&&item.attrs?.id===id))end++;
            const run=siblings.slice(index,end);
            const consistent=run.every(child=>child.marks?.some(item=>item.type==='templateField'
              &&item.attrs?.id===id&&item.attrs?.hint===mark.attrs?.hint
              &&item.attrs?.original===mark.attrs?.original&&item.attrs?.filled===mark.attrs?.filled));
            const mergeable=consistent&&(mark.attrs?.filled===true||run.map(textOf).join('')===mark.attrs?.hint);
            personalRuns.set(id,{parent,index,mergeable});
          }
        }
        node.text = id===PHYSICIAN_FIELD?'Ф.И.О. врача':/birthdate|reportdate/i.test(id) ? 'дд.мм.гггг' : /number/i.test(id) ? 'номер исследования' : 'Ф.И.О.';
        mark.attrs = { ...mark.attrs, hint:node.text, original:node.text, filled: false };
        node.marks = [...(node.marks ?? []).filter(item => item.type !== 'highlight'), { type: 'highlight', attrs: { color: '#ffff00' } }];
      }
    }
    if (node.type==='paragraph'||includeSharedPhysician&&node.type==='heading') {
      const hasFields=(n:RichNode):boolean=>n.type==='reportField'||Boolean(n.marks?.some(m=>m.type==='templateField'))||Boolean(n.content?.some(hasFields));
      if (!hasFields(node) && (replaceIdentityLine(node, 'person',includeSharedPhysician) || replaceIdentityLine(node, 'date',includeSharedPhysician) || replaceIdentityLine(node, 'number',includeSharedPhysician))){
        if(includeSharedPhysician&&node.attrs?.templateOriginal!=null)node.attrs.templateOriginal=textOf(node);
        if(includeSharedPhysician&&node.attrs?.editableHighlight)node.attrs.editableHighlight={...node.attrs.editableHighlight,original:textOf(node)};
        return;
      }
    }
    node.content?.forEach((child,index)=>visit(child,node,index));
    if(includeSharedPhysician&&node.content)node.content=node.content.filter(child=>child.type!=='text'||Boolean(child.text));
    if(includeSharedPhysician&&['paragraph','heading'].includes(node.type)&&node.content?.some(child=>
      child.type==='reportField'&&isPersonalField(String(child.attrs?.id??''),true)
      ||child.marks?.some(mark=>mark.type==='templateField'&&isPersonalField(String(mark.attrs?.id??''),true)))){
      if(includeSharedPhysician&&node.attrs?.templateOriginal!=null)node.attrs.templateOriginal=textOf(node);
      if(includeSharedPhysician&&node.attrs?.editableHighlight)node.attrs.editableHighlight={...node.attrs.editableHighlight,original:textOf(node)};
    }
  };
  visit(doc);
  return doc;
}
