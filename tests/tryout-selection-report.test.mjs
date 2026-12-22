import test from 'node:test';
import assert from 'node:assert/strict';
import {selectionReportPages} from '../public/js/tryout-selection-report.mjs';
test('selection report groups by status and team, paginates and preserves custom notes',()=>{
  const players=Array.from({length:24},(_,i)=>({id:'p'+i,number:String(i+1),position:i===0?'Goalie':'Forward'}));
  const event={players,sessions:[],evaluators:[],selection:{teams:[{id:'a',name:'Kings A'},{id:'b',name:'Kings B'}],
    decisions:players.map((p,i)=>({playerId:p.id,status:'Selected',teamId:i===23?'b':'a',approved:i===0,
      reason:i===0?'Strong positioning.':'Suggested from completed skaters rankings.'})),history:[]}};
  const pages=selectionReportPages(event);
  assert.deepEqual(pages.filter(p=>p.rows).map(p=>[p.team,p.rows.length]),[['Kings A',20],['Kings A',3],['Kings B',1]]);
  assert.equal(pages.flatMap(p=>p.rows || []).length,24);
  assert.equal(pages.find(p=>p.notes).notes[0].text,'Strong positioning.');
  assert.equal(pages.flatMap(p=>p.notes || []).length,1);
});
