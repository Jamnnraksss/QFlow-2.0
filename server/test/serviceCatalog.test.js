import test from 'node:test';
import assert from 'node:assert/strict';
import { parseServicePayload } from '../src/serviceCatalog.js';
const good = () => ({name:'  Transcript   Request ',avgServiceMinutes:8,levels:['elementary','junior_high'],active:true});
test('normalizes valid catalog entries',()=>{
 assert.deepEqual(parseServicePayload(good()),{
  name:'Transcript Request',avgServiceMinutes:8,levels:['elementary','junior_high'],active:true});
});
test('allows inactive services and exact max time',()=>{
 const data={...good(),active:false,avgServiceMinutes:'240'};
 assert.equal(parseServicePayload(data).avgServiceMinutes,240);
});
test('rejects empty, oversized, and non-string names',()=>{
 for(const name of ['', '    ', 'x'.repeat(121),1])
  assert.throws(()=>parseServicePayload({...good(),name}));
});
test('rejects invalid average times',()=>{
 for(const avgServiceMinutes of [0,-1,241,3.5,'3.5','five',Infinity,{},null,' 5'])
  assert.throws(()=>parseServicePayload({...good(),avgServiceMinutes}));
});
test('rejects missing, unknown or duplicated educational levels',()=>{
 for(const levels of [[], ['unknown'], ['college','college'], 'college',null,['elementary','junior_high','college','senior_high','unknown']])
  assert.throws(()=>parseServicePayload({...good(),levels}));
});
test('rejects non-boolean active and non-object payloads',()=>{
 for(const active of ['true',1,null])assert.throws(()=>parseServicePayload({...good(),active}));
 for(const data of [null,[],7,'bad'])assert.throws(()=>parseServicePayload(data));
});
