import test from 'node:test';
import assert from 'node:assert/strict';
import {criteriaFor,checkScores,scoreKey,upsertEvaluation,attendanceFor,setAttendance,pruneScoring} from '../public/js/tryout-scoring-model.mjs';

test('skaters and goalies have separate complete scorecards',()=>{
  const skater={position:'Forward'}, goalie={position:'Goalie'};
  const scores=Object.fromEntries(criteriaFor(goalie).map(([key])=>[key,8]));
  assert.equal(checkScores(goalie,scores,true),'');
  assert.ok(checkScores(skater,scores,true));
  assert.ok(checkScores(goalie,{angles:11}));
  assert.ok(checkScores(goalie,{angles:2.5}));
  assert.equal(checkScores(goalie,{angles:4}), '');
  assert.ok(checkScores(goalie,{angles:4},true));
});
test('evaluations remain separate by session, player and evaluator',()=>{
  const event={};
  const row={sessionId:'s',playerId:'p',evaluatorId:'e',scores:{skating:7},status:'Draft'};
  upsertEvaluation(event,row);
  upsertEvaluation(event,{...row,evaluatorId:'f'});
  upsertEvaluation(event,{...row,status:'Submitted'});
  assert.equal(event.evaluations.length,2);
  assert.equal(event.evaluations.find(r=>scoreKey(r.sessionId,r.playerId,r.evaluatorId)===scoreKey('s','p','e')).status,'Submitted');
});
test('attendance and deletion are scoped to the correct session and player',()=>{
  const event={};
  assert.equal(attendanceFor(event,'s','p'),'Unmarked');
  setAttendance(event,'s','p','Present');
  setAttendance(event,'s2','p','Absent');
  upsertEvaluation(event,{sessionId:'s',playerId:'p',evaluatorId:'e'});
  upsertEvaluation(event,{sessionId:'s2',playerId:'p',evaluatorId:'e'});
  pruneScoring(event,'sessions','s');
  assert.equal(attendanceFor(event,'s','p'),'Unmarked');
  assert.equal(attendanceFor(event,'s2','p'),'Absent');
  assert.equal(event.evaluations.length,1);
  pruneScoring(event,'evaluators','e');
  assert.equal(event.evaluations.length,0);
});
