import test from 'node:test';
import assert from 'node:assert/strict';
import {mergeLinked,criteriaFromText} from '../public/js/tryout-linked-model.mjs';
import {criteriaFor} from '../public/js/tryout-scoring-model.mjs';
import {calculateResults} from '../public/js/tryout-results-model.mjs';
const source=()=>({id:'t',name:'Academy U13',age:'U13',
  players:[{id:'p',number:'123456',position:'Skater',active:true}],
  sessions:[{id:'s',name:'Skills',date:'2027-01-01',start:'09:00'}]});
test('linked preview preserves scores, assignments and inactive history on sync',()=>{
  const first=mergeLinked(source(),null);
  first.evaluators=[{id:'e',name:'Evaluator'}];first.sessions[0].evaluatorIds=['e'];
  first.evaluations=[{sessionId:'s',playerId:'p',evaluatorId:'e',status:'Submitted',scores:{skating:8}}];
  const next=source();next.players=[];next.sessions=[{id:'new',name:'Changed',date:'2027-01-02',start:'09:00'}];
  const merged=mergeLinked(next,first);
  assert.equal(merged.players[0].active,false);
  assert.equal(merged.archivedSessions[0].id,'s');
  assert.deepEqual(merged.sessions[0].evaluatorIds,['e']);
  assert.equal(merged.evaluations.length,1);
  assert.equal(calculateResults(merged).length,0);
});
test('custom criteria and scored player category survive source changes',()=>{
  const first=mergeLinked(source(),null);
  first.scoringCriteria.Skater=criteriaFromText('Skating\nBalance');
  first.evaluations=[{sessionId:'s',playerId:'p',evaluatorId:'e'}];
  const next=source();next.players[0].position='Goalie';
  const merged=mergeLinked(next,first);
  assert.equal(merged.players[0].position,'Skater');assert.equal(merged.players[0].positionReview,true);
  assert.equal(criteriaFor(merged.players[0])[1][1],'Balance');
  assert.throws(()=>criteriaFromText('Skating\nSkating'));
});
