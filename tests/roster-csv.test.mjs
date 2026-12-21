import test from 'node:test';
import assert from 'node:assert/strict';
import {csvCell,rosterCsv} from '../public/js/roster-csv.mjs';
test('CSV quotes names and protects spreadsheet formula cells',()=>{
  assert.equal(csvCell('Smith, "A"'),'"Smith, ""A"""');
  assert.equal(csvCell(' =1+1'),'"\' =1+1"');
  assert.equal(csvCell(0),'"0"');
});
test('roster export contains requested fields and leadership without family information',()=>{
  const csv=rosterCsv([{team_slug:'nova-scotia-kings',age_group:'U13',player:'Test Player',jersey_number:7,
    position:'Centre',leadership_role:'captain',parent_email:'private@example.com'}]);
  assert.ok(csv.startsWith('\uFEFF'));
  assert.ok(csv.includes('"Nova Scotia Kings","U13","Test Player","7","Centre","Captain"'));
  assert.ok(!csv.includes('private@example.com'));
});
