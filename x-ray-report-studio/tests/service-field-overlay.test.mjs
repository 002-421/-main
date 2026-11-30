import test from 'node:test';
import assert from 'node:assert/strict';
import {prepareInlineDocument} from '../src/inline-fields.ts';
const yellow={type:'highlight',attrs:{color:'#ffff00'}};
test('previously published service fields shed the redundant static yellow overlay locally',()=>{
 const field={type:'templateField',attrs:{id:'spine-kkop.patient',hint:'Ф.И.О.',original:'Ф.И.О.',filled:true}};
 const source={type:'doc',content:[{type:'paragraph',content:[
  {type:'text',text:'Синтетический пациент',marks:[field,yellow,{type:'bold'}]},
  {type:'text',text:'Обычная заливка',marks:[yellow]}
 ]}]};
 const migrated=prepareInlineDocument(source);
 assert.deepEqual(migrated.content[0].content[0].marks,[field,{type:'bold'}]);
 assert.deepEqual(migrated.content[0].content[1].marks,[yellow]);
 assert.deepEqual(prepareInlineDocument(migrated),migrated);
 assert.equal(source.content[0].content[0].marks.length,3);
});
