import test from 'node:test';
import assert from 'node:assert/strict';
import {ensureSelection,validateTeam,validateDecision,recordDecision,selectedCount,pruneSelection} from '../public/js/tryout-selection-model.mjs';
function fixture(){
  const event={players:[{id:'p'},{id:'q'}]};
  ensureSelection(event).teams.push({id:'t',name:'Kings A',capacity:1});
  return event;
}
test('selection requires a team, reason and available capacity',()=>{
  const event=fixture(), decision={playerId:'p',status:'Selected',teamId:'t',reason:'Strong play'};
  assert.ok(validateDecision(event,{...decision,teamId:''}));
  assert.ok(validateDecision(event,{...decision,reason:''}));
  assert.equal(recordDecision(event,decision,'Admin',false,'2027-01-01'),'');
  assert.equal(selectedCount(event,'t'),1);
  assert.ok(validateDecision(event,{...decision,playerId:'q'}));
  assert.equal(validateDecision(event,decision,true),'');
  assert.ok(validateTeam(event,{id:'t',name:'Kings A',capacity:0}));
  assert.ok(validateTeam(event,{id:'other',name:'kings a',capacity:2}));
});
test('approval and revisions are recorded separately and editing resets approval',()=>{
  const event=fixture(), decision={playerId:'p',status:'Selected',teamId:'t',reason:'Strong play'};
  assert.ok(validateDecision(event,{...decision,status:'Under review',teamId:''},true));
  recordDecision(event,decision,'Admin',true,'2027-01-01');
  assert.equal(event.selection.decisions[0].approved,true);
  recordDecision(event,{...decision,status:'Released',teamId:'',reason:'Reconsidered'},'Admin',false,'2027-01-02');
  assert.equal(event.selection.decisions[0].approved,false);
  assert.equal(event.selection.history.length,2);
  assert.equal(selectedCount(event,'t'),0);
  pruneSelection(event,'players','p');
  assert.equal(event.selection.decisions.length,0);
  assert.equal(event.selection.history.length,0);
});
