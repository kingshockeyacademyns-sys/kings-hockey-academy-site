import test from 'node:test';
import assert from 'node:assert/strict';
import {exampleEvent,isUntouchedExample} from '../public/js/tryout-lab-model.mjs';
test('only untouched built-in examples are removed',()=>{
  let i=0; const sample=exampleEvent(()=>String(++i));
  assert.equal(isUntouchedExample(sample),true);
  sample.sessions[0].location='My rink';
  assert.equal(isUntouchedExample(sample),false);
  const own=exampleEvent(()=>String(++i)); own.hasPrivateImport=true;
  assert.equal(isUntouchedExample(own),false);
});
