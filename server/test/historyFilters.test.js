import test from 'node:test';
import assert from 'node:assert/strict';
import {isValidHistoryDate,allowedHistoryLevels,parseHistoryFilters,HISTORY_PAGE_SIZE} from '../src/historyFilters.js';

test('valid ticket dates, including leap days',()=>{
  assert.equal(isValidHistoryDate('2028-02-29'),true);
  for(const date of ['2026-02-29','2026-13-02','2026-00-01','2026-04-31','11/15/2026',null,'2026-1-01'])
    assert.equal(isValidHistoryDate(date),false);
});
test('admin can filter any school level independently',()=>{
  assert.deepEqual(new Set(allowedHistoryLevels('admin',1)),new Set(['elementary','junior_high','college','senior_high']));
  const filters=parseHistoryFilters({date:'2026-11-15',level:'college',page:'2'},'admin',1);
  assert.deepEqual(filters,{date:'2026-11-15',level:'college',page:2,pageSize:HISTORY_PAGE_SIZE,offset:25,restrictedWindow:null});
});
test('ordinary Window 1 staff may see Elementary or Junior High separately',()=>{
  assert.deepEqual(allowedHistoryLevels('staff',1),['elementary','junior_high']);
  assert.equal(parseHistoryFilters({date:'2026-11-15',level:'junior_high'},'staff',1).restrictedWindow,1);
  assert.throws(()=>parseHistoryFilters({date:'2026-11-15',level:'college'},'staff',1),/assigned window/);
});
test('ordinary Window 2 and 3 staff cannot view other windows',()=>{
  assert.deepEqual(allowedHistoryLevels('staff',2),['college']);
  assert.deepEqual(allowedHistoryLevels('staff',3),['senior_high']);
  assert.throws(()=>parseHistoryFilters({date:'2026-11-15',level:'elementary'},'staff',3),/assigned window/);
});
test('invalid dates, levels and pages are rejected',()=>{
  for(const query of [
    {date:'2026-02-30',level:'college'},
    {date:'2026-11-15',level:'unknown'},
    {date:'2026-11-15',level:'college',page:'0'},
    {date:'2026-11-15',level:'college',page:'1 OR 1=1'},
    {date:'2026-11-15',level:'college',page:'10001'}
  ]) assert.throws(()=>parseHistoryFilters(query,'admin',2));
});
