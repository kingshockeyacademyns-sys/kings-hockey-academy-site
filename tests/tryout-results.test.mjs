import test from 'node:test';
import assert from 'node:assert/strict';
import {equalWeights,validateWeights,calculateResults} from '../public/js/tryout-results-model.mjs';
import {criteriaFor,setAttendance,upsertEvaluation} from '../public/js/tryout-scoring-model.mjs';
function fixture(){
  const event={sessions:[{id:'s1',name:'Skills',date:'2027-01-01',start:'09:00',evaluatorIds:['a','b']},
    {id:'s2',name:'Game',date:'2027-01-02',start:'09:00',evaluatorIds:['a','b']}],
    evaluators:[{id:'a',name:'A'},{id:'b',name:'B'}],
    players:[{id:'p',number:'01',position:'Forward'},{id:'q',number:'02',position:'Defence'},{id:'g',number:'03',position:'Goalie'}],
    resultWeights:{s1:25,s2:75}};
  function fill(player,session,evaluator,score){
    setAttendance(event,session,player.id,'Present');
    upsertEvaluation(event,{sessionId:session,playerId:player.id,evaluatorId:evaluator,status:'Submitted',
      scores:Object.fromEntries(criteriaFor(player).map(([key])=>[key,score]))});
  }
  return {event,fill};
}
test('weights total 100 and zero excludes a session',()=>{
  const {event}=fixture();
  assert.deepEqual(equalWeights(event.sessions),{s1:50,s2:50});
  assert.ok(validateWeights(event.sessions,{s1:30,s2:60}));
  assert.ok(validateWeights(event.sessions,{s1:-1,s2:101}));
  assert.equal(validateWeights(event.sessions,{s1:0,s2:100}),'');
});
test('weighted rankings separate goalies, flag spread, and exclude incomplete scores',()=>{
  const {event,fill}=fixture();
  const [p,q,g]=event.players;
  for(const session of ['s1','s2'])for(const evaluator of ['a','b']){
    fill(p,session,evaluator,session==='s1'?6:10);
    fill(g,session,evaluator,8);
  }
  fill(q,'s1','a',5);fill(q,'s1','b',8);
  const rows=calculateResults(event);
  assert.equal(rows.find(r=>r.player.id==='p').average,9);
  assert.equal(rows.find(r=>r.player.id==='p').rank,1);
  assert.equal(rows.find(r=>r.player.id==='g').rank,1);
  const incomplete=rows.find(r=>r.player.id==='q');
  assert.equal(incomplete.rank,null);
  assert.equal(incomplete.average,6.5);
  assert.equal(incomplete.disagreement,true);
  event.resultWeights={s1:100,s2:0};
  assert.equal(calculateResults(event).find(r=>r.player.id==='q').rank,1);
});
test('drafts and absences cannot create a complete rank; ties share rank',()=>{
  const {event,fill}=fixture();
  event.resultWeights={s1:100,s2:0};
  for(const player of event.players.slice(0,2))for(const evaluator of ['a','b'])fill(player,'s1',evaluator,7);
  let rows=calculateResults(event);
  assert.equal(rows.find(r=>r.player.id==='p').rank,1);
  assert.equal(rows.find(r=>r.player.id==='q').rank,1);
  event.evaluations[0].status='Draft';
  setAttendance(event,'s1','q','Absent');
  rows=calculateResults(event);
  assert.equal(rows.find(r=>r.player.id==='p').rank,null);
  assert.equal(rows.find(r=>r.player.id==='q').average,null);
});
