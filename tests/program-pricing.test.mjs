import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import vm from 'node:vm';

const source=readFileSync(new URL('../public/js/app.js',import.meta.url),'utf8');
const body=source.slice(source.indexOf('function programCost('),source.indexOf('function renderRegistrationReview('));
const context=vm.createContext({});
vm.runInContext(body,context);
test('full program pricing uses session price and percentage',()=>{
  const p={session_price_cents:6000,session_count:10,full_program_discount_pct:10,single_session_available:true};
  assert.equal(context.programCost(p),540);
  assert.equal(context.singleSessionPrice(p),60);
});
test('fixed full price and legacy programs remain supported',()=>{
  assert.equal(context.programCost({session_price_cents:6000,session_count:10,full_program_price_cents:50000}),500);
  assert.equal(context.programCost({fee:'600.00'}),600);
  assert.equal(context.singleSessionPrice({fee:'600',session_count:10,single_session_available:true}),60);
});
