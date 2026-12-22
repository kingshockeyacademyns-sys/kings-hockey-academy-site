import test from 'node:test';
import assert from 'node:assert/strict';
import {distributeEvaluators,applyDistribution,allocationReady,evaluatorsForPlayer} from '../public/js/tryout-evaluator-allocation.mjs';
import {makeGridRows} from '../public/js/tryout-grid-model.mjs';
import {scorecardPages} from '../public/js/tryout-scorecards.mjs';
import {calculateResults} from '../public/js/tryout-results-model.mjs';
import {criteriaFor,setAttendance} from '../public/js/tryout-scoring-model.mjs';
import {mergeLinked} from '../public/js/tryout-linked-model.mjs';

function fixture(n=4) {
  const evaluators=Array.from({length:n},(_,i)=>({id:'e'+i,name:'Evaluator '+i}));
  const sessions=[1,2,3].map(i=>({id:'s'+i,name:'Session '+i,date:'2027-01-0'+i,start:'09:00',evaluatorIds:evaluators.map(e=>e.id)}));
  const players=Array.from({length:60},(_,i)=>({id:'p'+i,number:String(i+1),jerseyGroup:Math.floor(i/20)+1,
    jerseyNumber:i%20+1,position:i%10===0?'Goalie':'Forward'}));
  return {id:'event',name:'Test',players,evaluators,sessions,evaluations:[],attendance:[]};
}
test('four evaluators share coverage, rotate teams and print exactly their assigned players',()=>{
  const e=fixture();
  for(const s of e.sessions)applyDistribution(e,s);
  assert.ok(allocationReady(e,e.sessions[0]));
  for(const s of e.sessions) {
    assert.ok(e.players.every(p=>evaluatorsForPlayer(s,p.id).length===2));
    const counts=e.evaluators.map(x=>makeGridRows(e,s.id,x.id).length);
    assert.equal(counts.reduce((a,b)=>a+b,0),120);
    assert.ok(Math.max(...counts)-Math.min(...counts)<=10);
    for(const evaluator of e.evaluators) {
      const pages=scorecardPages(e,s.id,[evaluator.id]);
      assert.equal(pages[0]?.players.length || 0,makeGridRows(e,s.id,evaluator.id).length);
    }
  }
  assert.notDeepEqual(e.sessions[0].playerEvaluatorIds.p0,e.sessions[1].playerEvaluatorIds.p0);
});
test('two evaluators split primary groups with a shared sample',()=>{
  const e=fixture(2), s=e.sessions[0];applyDistribution(e,s);
  const lists=Object.values(s.playerEvaluatorIds);
  assert.ok(lists.every(ids=>ids.length>=1 && ids.length<=2));
  assert.ok(lists.some(ids=>ids.length===2));
  assert.ok(lists.some(ids=>ids.length===1));
});
test('existing scores survive distribution and results require only assigned evaluators',()=>{
  const e=fixture();const s=e.sessions[0];
  e.evaluations.push({sessionId:s.id,playerId:'p0',evaluatorId:'e3',status:'Submitted',
    scores:Object.fromEntries(criteriaFor(e.players[0]).map(([k])=>[k,8]))});
  applyDistribution(e,s);
  assert.ok(s.playerEvaluatorIds.p0.includes('e3'));
  for(const session of e.sessions) {
    if(session!==s)applyDistribution(e,session);
    for(const p of e.players) {
      setAttendance(e,session.id,p.id,'Present');
      for(const id of session.playerEvaluatorIds[p.id]) {
        if(e.evaluations.some(r=>r.sessionId===session.id && r.playerId===p.id && r.evaluatorId===id))continue;
        e.evaluations.push({sessionId:session.id,playerId:p.id,evaluatorId:id,status:'Submitted',
          scores:Object.fromEntries(criteriaFor(p).map(([k])=>[k,8]))});
      }
    }
  }
  assert.ok(calculateResults(e).every(r=>r.complete));
  const linked=mergeLinked({id:e.id,name:e.name,age:'U9',players:e.players,sessions:e.sessions},e);
  assert.deepEqual(linked.sessions[0].playerEvaluatorIds,s.playerEvaluatorIds);
});
test('adding a player retains saved assignments and scores',()=>{
  const e=fixture(), s=e.sessions[0];applyDistribution(e,s);
  const old=structuredClone(s.playerEvaluatorIds.p0);
  e.evaluations.push({sessionId:s.id,playerId:'p0',evaluatorId:old[0],status:'Draft',scores:{}});
  e.players.push({id:'new',number:'99',jerseyGroup:4,jerseyNumber:1});
  assert.equal(allocationReady(e,s),false);applyDistribution(e,s);
  assert.deepEqual(s.playerEvaluatorIds.p0,old);
  assert.ok(s.playerEvaluatorIds.new.length);
});
