import test from 'node:test';
import assert from 'node:assert/strict';
import { practiceTimeline, stationTiming } from '../public/js/practice-timing.js';

const slots=[{planKey:'warm',minutes:5},{planKey:'a',minutes:10},{planKey:'b',minutes:15},{planKey:'end',minutes:4}];
const members=[{item:slots[1]},{item:slots[2]}];
test('simultaneous stations share a start and use the longest duration',()=>{
  const result=practiceTimeline(slots,[{timing:'simultaneous',members}]);
  assert.equal(result.minutes,24);
  assert.deepEqual(result.entries[1].members.map(m=>m.item.range),['Minutes 5–15','Minutes 5–20']);
  assert.equal(result.entries[2].range,'Minutes 20–24');
  assert.equal(slots[1].range,undefined);
});
test('existing blocks retain sequential timing',()=>{
  assert.equal(stationTiming({}),'sequential');
  const result=practiceTimeline(slots,[{members}]);
  assert.equal(result.minutes,34);
  assert.deepEqual(result.entries[1].members.map(m=>m.item.range),['Minutes 5–15','Minutes 15–30']);
});
test('rotation rounds contribute to the total practice time',()=>{
  const result=practiceTimeline(slots,[{timing:'simultaneous',rounds:3,members}]);
  assert.equal(result.entries[1].minutes,45);
  assert.equal(result.entries[1].range,'Minutes 5–50');
  assert.equal(result.minutes,54);
});
