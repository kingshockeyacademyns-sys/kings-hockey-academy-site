import test from 'node:test';
import assert from 'node:assert/strict';
import {finalizeSelection,finalizationIssue,isSelectionFinalized,finalReportScopes,pendingApprovals,approveReviewedDrafts} from '../public/js/tryout-selection-final.mjs';
import {finalNamedPages} from '../public/js/tryout-selection-report.mjs';
function fixture(){
  const players=[{id:'g1',position:'Goalie'},{id:'g2',position:'Goalie'},{id:'s1',position:'Forward'},
    {id:'s2',position:'Defence'},{id:'s3',position:'Forward'}];
  return {players,sessions:[],evaluators:[],selection:{teams:[{id:'a',name:'Kings A',capacity:4}],history:[],
    decisions:players.map((p,i)=>({playerId:p.id,status:i<3?'Selected':i===3?'Alternate':'Released',
      teamId:i<3?'a':'',approved:true,updatedAt:'2027-01-01'}))}};
}
test('final reports separate teams and outcomes and contain names only',()=>{
  const e=fixture();assert.equal(finalizeSelection(e,'Admin'),'');
  assert.ok(isSelectionFinalized(e));
  assert.deepEqual(finalReportScopes(e).map(s=>s.label),['Kings A · Selected','Alternate','Released']);
  const pages=finalNamedPages(e,'team:a',new Map([['g1','Alex Smith'],['g2','Blair Jones'],['s1','Casey Lee']]));
  assert.deepEqual(pages[0].rows.map(r=>r.name),['Alex Smith','Blair Jones','Casey Lee']);
  assert.ok(pages[0].rows.every(r=>Object.keys(r).join(',')==='name,position'));
  assert.throws(()=>finalNamedPages(e,'team:a',new Map()),/name is unavailable/);
});
test('unapproved decisions and incomplete goalie rosters block finalization',()=>{
  const e=fixture();e.selection.decisions[0].approved=false;
  assert.match(finalizationIssue(e),/Approve/);assert.ok(finalizeSelection(e,'Admin'));
  e.selection.decisions[0].approved=true;e.selection.decisions[1].status='Released';e.selection.decisions[1].teamId='';
  assert.match(finalizationIssue(e),/two selected goalies/);
});
test('changes invalidate final reports, including after score or roster changes',()=>{
  const e=fixture();finalizeSelection(e,'Admin');
  const roundTrip=JSON.parse(JSON.stringify(e));assert.ok(isSelectionFinalized(roundTrip));
  e.players.push({id:'new',position:'Forward'});
  assert.equal(isSelectionFinalized(e),false);assert.deepEqual(finalReportScopes(e),[]);
  assert.throws(()=>finalNamedPages(e,'team:a',new Map()),/Finalize/);
});
test('reviewed drafts can be approved together with validation and history',()=>{
  const e=fixture();e.selection.decisions.forEach(d=>{d.approved=false;d.reason='Reviewed';});
  assert.equal(pendingApprovals(e).length,5);
  assert.equal(approveReviewedDrafts(e,'Admin'),5);
  assert.equal(e.selection.history.length,5);
  assert.equal(finalizeSelection(e,'Admin'),'');
  const invalid=fixture();invalid.selection.decisions[0].approved=false;invalid.selection.decisions[0].reason='';
  assert.throws(()=>approveReviewedDrafts(invalid,'Admin'),/reason/);
  assert.equal(invalid.selection.decisions[0].approved,false);
});
