import test from 'node:test';
import assert from 'node:assert/strict';
import {blankStore,newEvent,validate,removeItem,exampleEvent} from '../public/js/tryout-lab-model.mjs';

test('example contains valid independent test records', () => {
  let n=0;
  const event=exampleEvent(() => String(++n));
  assert.equal(validate('event',event), '');
  for (const kind of ['sessions','players','evaluators']) {
    for (const row of event[kind]) assert.equal(validate(kind,row,event,row.id),'');
  }
  assert.equal(blankStore().events.length,0);
});
test('duplicate numbers and invalid session times are rejected', () => {
  const event=newEvent({name:'Test',season:'Test',age:'U9',capacity:12},'e');
  event.players.push({id:'1',name:'A',number:'001',position:'Forward'});
  assert.ok(validate('players',{name:'B',number:'001',position:'Goalie'},event,'2'));
  assert.ok(validate('sessions',{name:'Skate',date:'2027-01-01',start:'10:00',end:'09:00'},event));
  assert.ok(validate('event',{name:'Test',season:'Test',age:'U9',capacity:0}));
});
test('removing an evaluator clears session assignments', () => {
  let n=0;
  const event=exampleEvent(() => String(++n));
  removeItem(event,'evaluators',event.evaluators[0].id);
  assert.equal(event.evaluators.length,0);
  assert.ok(event.sessions.every(s => s.evaluatorIds.length === 0));
});
