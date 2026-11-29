import test from 'node:test';
import assert from 'node:assert/strict';
import p from '../electron/template-protocol.cjs';
import {fixture} from './helpers/template-fixture.mjs';

function editable(text, id = 'local.editable.synthetic') {
  return {type:'text', text, marks:[{
    type:'templateField', attrs:{id, hint:'Synthetic prompt', original:'Synthetic prompt', filled:false},
  }]};
}

test('continuity allows an added editable field split by formatting and protects existing field IDs and hints', () => {
  const before = fixture().template();
  const after = structuredClone(before);
  const formatted = editable('prompt');
  formatted.marks.push({type:'bold'});
  after.doc.content[1].content.unshift({type:'paragraph', content:[editable('Synthetic '), formatted]});
  p.validateTemplate(after);
  p.continuity(before, after);
  p.continuity({...before, doc:undefined, contract:p.structure(before.doc)}, after);

  const renamed = structuredClone(after);
  renamed.doc.content[0].content[0].content[0].marks[0].attrs.id = 'local.editable.replacement';
  assert.throws(() => p.continuity(before, renamed), {code:'FIELD_CONTINUITY'});
  const changed = structuredClone(after);
  const original = changed.doc.content[0].content[0].content[0].marks[0].attrs;
  original.hint = 'Changed';
  original.original = original.hint;
  assert.throws(() => p.continuity(before, changed), {code:'FIELD_CONTINUITY'});
  const nativeAddition = structuredClone(after);
  for (const node of nativeAddition.doc.content[1].content[0].content) node.marks[0].attrs.id = 'synthetic.new';
  assert.throws(() => p.continuity(before, nativeAddition), {code:'FIELD_CONTINUITY'});
});

test('field IDs cannot span separate runs or collide with an atomic field', () => {
  const doc = fixture().template().doc;
  const paragraph = {type:'paragraph', content:[editable('Synthetic '), {type:'text', text:'gap'}, editable('prompt')]};
  doc.content[1].content.unshift(paragraph);
  assert.throws(() => p.validateDocument(doc), {code:'DUPLICATE_FIELD'});
  paragraph.content.splice(1, 1);
  paragraph.content.push({type:'reportField', attrs:{id:'local.editable.synthetic', hint:'Synthetic prompt', value:''}});
  assert.throws(() => p.validateDocument(doc), {code:'DUPLICATE_FIELD'});
});
