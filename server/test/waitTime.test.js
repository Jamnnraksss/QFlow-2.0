import test from 'node:test';
import assert from 'node:assert/strict';
import { estimateWaitingTimes } from '../src/waitTime.js';
import {windowForLevel, LEVELS} from '../src/queueRules.js';
const counter=(id)=>({id});
const ticket=(id,window_id,avg=5)=>({ticket_number:id,window_id,avg_service_minutes:avg});
test('elementary and junior high share Window 1; other levels have their own',()=>{
 assert.equal(windowForLevel('elementary'),1);
 assert.equal(windowForLevel('junior_high'),1);
 assert.equal(windowForLevel('college'),2);
 assert.equal(windowForLevel('senior_high'),3);
 assert.equal(windowForLevel('unknown'),null);
 assert.equal(Object.keys(LEVELS).length,4);
});
test('independent windows start with zero minutes even when other windows are busy',()=>{
 const out=estimateWaitingTimes([counter(1),counter(2),counter(3)],
  [{counter_id:1,avg_service_minutes:30,elapsed_seconds:0}],
  [ticket('A',1),ticket('B',2),ticket('C',3),ticket('D',1)]);
 assert.deepEqual(out.map(x=>x.estimatedWaitMinutes),[30,0,0,35]);
});
test('students in the same window have separate waiting estimates',()=>{
 const out=estimateWaitingTimes([counter(1),counter(3)],[],
  [ticket('JHS',1,8),ticket('SHS',3,4),ticket('Elementary',1,7)]);
 assert.deepEqual(out.map(x=>x.estimatedWaitMinutes),[0,0,8]);
});
test('window unavailable gives unknown estimate',()=>{
 const out=estimateWaitingTimes([counter(2)],[],[ticket('W1',1),ticket('W2',2)]);
 assert.deepEqual(out.map(x=>x.estimatedWaitMinutes),[null,0]);
});
test('serving remaining time rounds up and never becomes negative',()=>{
 const out=estimateWaitingTimes([counter(3)],
  [{counter_id:3,avg_service_minutes:5,elapsed_seconds:241}],
  [ticket('A',3),ticket('B',3)]);
 assert.deepEqual(out.map(x=>x.estimatedWaitMinutes),[1,6]);
});

test('waiting times recalculate after Call then Complete for the same window',()=>{
 const windows=[counter(1)];
 const before=estimateWaitingTimes(windows,[],[ticket('Q-01',1,8),ticket('Q-02',1,6)]);
 assert.deepEqual(before.map(x=>x.estimatedWaitMinutes),[0,8]);
 // After staff calls Q-01, its time is based on the remaining service duration.
 const during=estimateWaitingTimes(windows,[{counter_id:1,avg_service_minutes:8,elapsed_seconds:120}],
  [ticket('Q-02',1,6)]);
 assert.deepEqual(during.map(x=>x.estimatedWaitMinutes),[6]);
 // After staff completes Q-01, the next waiting ticket becomes next in line.
 const after=estimateWaitingTimes(windows,[],[ticket('Q-02',1,6)]);
 assert.deepEqual(after.map(x=>x.estimatedWaitMinutes),[0]);
});

test('one window clearing does not change another window waiting estimate',()=>{
 const windows=[counter(1),counter(3)];
 const queue=[ticket('Priority W1',1,6),ticket('Regular W1',1,7),ticket('W3',3,4)];
 const whileBusy=estimateWaitingTimes(windows,[{counter_id:1,avg_service_minutes:10,elapsed_seconds:60}],queue);
 assert.deepEqual(whileBusy.map(t=>t.estimatedWaitMinutes),[9,15,0]);
 const afterComplete=estimateWaitingTimes(windows,[],queue);
 assert.deepEqual(afterComplete.map(t=>t.estimatedWaitMinutes),[0,6,0]);
});

test('invalid or negative elapsed service time does not corrupt estimates',()=>{
 const windows=[counter(2)];
 for(const elapsed of ['unknown',-3600,NaN,Infinity]) {
  const result=estimateWaitingTimes(windows,[{counter_id:2,avg_service_minutes:5,elapsed_seconds:elapsed}],
   [ticket('N',2)]);
  assert.equal(result[0].estimatedWaitMinutes,5);
 }
});
