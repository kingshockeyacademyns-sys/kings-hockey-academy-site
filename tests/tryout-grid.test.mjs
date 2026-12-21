import test from 'node:test';
import assert from 'node:assert/strict';
import {makeGridRows,planGridUpdates} from '../public/js/tryout-grid-model.mjs';
const event=()=>({players:[{id:'a',number:'2',position:'Skater'},{id:'b',number:'10',position:'Goalie'}],attendance:[],evaluations:[]});
test('grid saves partial drafts and submits complete rows',()=>{
  const e=event(), original=makeGridRows(e,'s','v'), rows=structuredClone(original);
  rows[0].attendance='Present';rows[0].scores.skating='8';
  rows[1].attendance='Present';for(const k of Object.keys(rows[1].scores))rows[1].scores[k]='9';
  const plan=planGridUpdates(e,'s','v',rows,original,true);
  assert.equal(plan.changes[0].evaluation.status,'Draft');
  assert.equal(plan.changes[1].evaluation.status,'Submitted');
});
test('grid rejects invalid scores and protects other evaluators’ attendance',()=>{
  const e=event();e.attendance=[{sessionId:'s',playerId:'a',status:'Present'}];
  e.evaluations=[{sessionId:'s',playerId:'a',evaluatorId:'other'}];
  const original=makeGridRows(e,'s','v'), rows=structuredClone(original);
  rows[0].scores.skating='11';
  assert.match(planGridUpdates(e,'s','v',rows,original,false).error,/1 to 10/);
  rows[0].scores.skating='';rows[0].attendance='Absent';
  assert.match(planGridUpdates(e,'s','v',rows,original,false).error,/another evaluator/);
});
test('unchanged submitted evaluations remain untouched',()=>{
  const e=event();e.attendance=[{sessionId:'s',playerId:'a',status:'Present'}];
  e.evaluations=[{sessionId:'s',playerId:'a',evaluatorId:'v',status:'Submitted',scores:{skating:8}}];
  const original=makeGridRows(e,'s','v');
  assert.deepEqual(planGridUpdates(e,'s','v',structuredClone(original),original,false).changes,[]);
});
