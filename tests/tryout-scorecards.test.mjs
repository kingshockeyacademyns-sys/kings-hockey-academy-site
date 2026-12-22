import test from 'node:test';
import assert from 'node:assert/strict';
import {scorecardPages} from '../public/js/tryout-scorecards.mjs';
test('scorecards use assigned evaluators and anonymous numbers with position criteria',()=>{
  const event={name:'Test',age:'U13',sessions:[{id:'s',evaluatorIds:['e']}],
    evaluators:[{id:'e',name:'Evaluator'},{id:'other',name:'Other'}],
    players:[{id:'p',number:'12',position:'Goalie',name:'Private name'},{id:'q',number:'2',position:'Forward'}]};
  const pages=scorecardPages(event,'s',['e','other']);
  assert.equal(pages.length,1);
  assert.equal(pages[0].players[0].number,'#2');
  assert.equal(pages[0].players[1].criteria[0][0],'angles');
  assert.equal(JSON.stringify(pages).includes('Private name'),false);
  assert.deepEqual(scorecardPages(event,'missing',['e']),[]);
});
