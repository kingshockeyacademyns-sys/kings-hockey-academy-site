import test from 'node:test';
import assert from 'node:assert/strict';
import {createWorkspaceSync} from '../public/js/tryout-workspace-sync.mjs';
test('private workspace migrates local data and detects conflicting edits',async()=>{
  const values=new Map(), storage={getItem:k=>values.get(k)??null,setItem:(k,v)=>values.set(k,String(v))};
  globalThis.localStorage=storage;
  const local={version:1,events:[{id:'a'}]}; storage.setItem('lab',JSON.stringify(local));
  let cloud={payload:null,revision:0};
  const client={rpc:async(name,args)=>{
    if(name.endsWith('_get'))return {data:structuredClone(cloud)};
    if(args.p_revision!==cloud.revision)return {error:{code:'40001'}};
    cloud={payload:structuredClone(args.p_payload),revision:cloud.revision+1}; return {data:cloud.revision};
  }};
  let state='';
  const sync=createWorkspaceSync(client,'lab',(_,s)=>{state=s;},()=>{});
  assert.deepEqual(await sync.open(),local);
  await sync.start();
  assert.equal(cloud.revision,1); assert.equal(state,'saved');
  cloud.revision=2;
  sync.save({version:1,events:[{id:'b'}]});
  await new Promise(resolve=>setTimeout(resolve,0));
  assert.equal(state,'conflict');
  await sync.resolve(false);
  assert.equal(state,'saved');
  assert.deepEqual(JSON.parse(storage.getItem('lab')),local);
  assert.equal(JSON.parse(storage.getItem('lab:backup')).events[0].id,'b');
});
