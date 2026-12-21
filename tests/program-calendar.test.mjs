import test from 'node:test';
import assert from 'node:assert/strict';
import {calendarDates,calendarPlan,saveCalendar} from '../public/js/program-calendar.js';

test('weekly and multiple-weekday schedules create exactly the requested sessions',()=>{
  assert.deepEqual(calendarDates('2026-12-26',3,[6]),['2026-12-26','2027-01-02','2027-01-09']);
  assert.deepEqual(calendarDates('2028-02-28',3,[1,2]),['2028-02-28','2028-02-29','2028-03-06']);
});
test('invalid start dates, weekdays and times are rejected',()=>{
  assert.throws(()=>calendarDates('2027-02-30',1,[2]));
  assert.throws(()=>calendarDates('2026-12-26',2,[1]));
  assert.throws(()=>calendarPlan('2026-12-26',2,[6],'19:00','18:00','Arena',true));
});
test('publishing occurs only after sessions are saved',async()=>{
  const calls=[];
  const client={from(table){return table==='program_sessions'
    ?{async upsert(rows){calls.push(['sessions',rows.length]);return {error:null};}}
    :{update(){return {async eq(){calls.push(['publish']);return {error:null};}};}};}};
  await saveCalendar(client,'program',calendarPlan('2026-12-26',2,[6],'18:00','19:00','Arena',true));
  assert.deepEqual(calls,[['sessions',2],['publish']]);
});
