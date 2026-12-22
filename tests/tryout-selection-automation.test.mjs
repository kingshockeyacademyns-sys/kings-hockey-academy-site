import test from 'node:test';
import assert from 'node:assert/strict';
import {selectionSuggestions,applySuggestions} from '../public/js/tryout-selection-automation.mjs';
import {criteriaFor} from '../public/js/tryout-scoring-model.mjs';
import {recordDecision,selectedCount} from '../public/js/tryout-selection-model.mjs';
function fixture() {
  const players=[...Array.from({length:8},(_,i)=>({id:'s'+i,number:String(i+1),position:'Forward'})),
    ...Array.from({length:4},(_,i)=>({id:'g'+i,number:String(i+20),position:'Goalie'}))];
  const event={players,sessions:[{id:'session',date:'2027-01-01',start:'09:00',evaluatorIds:['e']}],
    evaluators:[{id:'e',name:'Evaluator'}],attendance:[],evaluations:[],
    selection:{teams:[{id:'a',name:'A',capacity:4,goalieSlots:1},{id:'b',name:'B',capacity:3,goalieSlots:1}],decisions:[],history:[]}};
  for(const p of players) {
    const score=p.position==='Goalie'?10-Number(p.id.slice(1))*2:10-Number(p.id.slice(1));
    event.attendance.push({sessionId:'session',playerId:p.id,status:'Present'});
    event.evaluations.push({sessionId:'session',playerId:p.id,evaluatorId:'e',status:'Submitted',
      scores:Object.fromEntries(criteriaFor(p).map(([key])=>[key,score]))});
  }
  return event;
}
test('suggests separate goalie and skater selections within capacity, alternates and releases',()=>{
  const e=fixture(), suggestions=selectionSuggestions(e,{alternates:1,margin:0});
  assert.equal(suggestions.filter(s=>s.status==='Selected').length,7);
  assert.equal(suggestions.filter(s=>s.status==='Alternate').length,1);
  assert.equal(suggestions.filter(s=>s.status==='Released').length,4);
  assert.equal(applySuggestions(e,{alternates:1,margin:0},'Admin'),12);
  assert.equal(selectedCount(e,'a'),4);assert.equal(selectedCount(e,'b'),3);
  assert.ok(e.selection.decisions.every(d=>!d.approved));
});
test('preserves existing decisions and sends incomplete and close scores to review',()=>{
  const e=fixture();
  recordDecision(e,{playerId:'s0',status:'Selected',teamId:'a',reason:'Reviewed'},'Admin',true);
  e.evaluations=e.evaluations.filter(r=>r.playerId!=='g3');
  const suggestions=selectionSuggestions(e,{alternates:1,margin:1});
  assert.ok(!suggestions.some(s=>s.playerId==='s0'));
  assert.equal(suggestions.find(s=>s.playerId==='g3').status,'Under review');
  assert.ok(suggestions.some(s=>s.reason.includes('Close scores')));
  applySuggestions(e,{alternates:1,margin:1},'Admin');
  assert.equal(e.selection.decisions.find(d=>d.playerId==='s0').approved,true);
});
test('requires teams and valid settings',()=>{
  const e=fixture();assert.throws(()=>selectionSuggestions(e,{alternates:-1,margin:0}));
  e.selection.teams=[];assert.throws(()=>selectionSuggestions(e,{}));
});
