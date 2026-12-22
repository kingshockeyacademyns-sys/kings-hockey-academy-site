import test from 'node:test';
import assert from 'node:assert/strict';
import {ensureSelection,validateTeam,validateDecision,recordDecision,selectedCount,pruneSelection} from '../public/js/tryout-selection-model.mjs';
function fixture(){
  const event={players:[{id:'p'},{id:'q'}]};
  ensureSelection(event).teams.push({id:'t',name:'Kings A',capacity:3});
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

test('each team reserves two goalie places and rejects a third goalie',()=>{
  const event={players:[...['g1','g2','g3'].map(id=>({id,position:'Goalie'})),
    ...['s1','s2'].map(id=>({id,position:'Forward'}))]};
  ensureSelection(event).teams.push({id:'t',name:'Team',capacity:3,goalieSlots:5});
  const select=id=>recordDecision(event,{playerId:id,status:'Selected',teamId:'t',reason:'Reviewed'},'Admin');
  assert.equal(select('s1'),'');
  assert.match(select('s2'),/reserved for goalies/);
  assert.equal(select('g1'),'');
  assert.equal(select('g2'),'');
  assert.match(select('g3'),/capacity|two selected goalies/);
  event.selection.teams[0].capacity=5;
  assert.match(select('g3'),/two selected goalies/);
  assert.equal(validateDecision(event,{playerId:'g1',status:'Selected',teamId:'t',reason:'Review'},true),'');
});
