import test from 'node:test';
import assert from 'node:assert/strict';
import {createSelectionBoard} from '../public/js/tryout-selection-ui.mjs';

class Element {
  constructor(tag){this.tag=tag;this.children=[];this.attrs={};this.listeners={};this.dataset={};this.classList={add:()=>{}};this.textContent='';this.value='';}
  append(...nodes){this.children.push(...nodes);}
  prepend(...nodes){this.children.unshift(...nodes);}
  replaceChildren(...nodes){this.children=[...nodes];}
  setAttribute(k,v){this.attrs[k]=v;}
  addEventListener(k,fn){this.listeners[k]=fn;}
  dispatch(k){this.listeners[k]?.({target:this,preventDefault(){}});}
  find(fn){return [ ...(fn(this)?[this]:[]), ...this.children.flatMap(n=>n instanceof Element?n.find(fn):[]) ];}
  querySelector(){return null;}
}
test('compact board filters statuses, searches across statuses and limits rows',()=>{
  const oldDocument=globalThis.document,oldOption=globalThis.Option,oldWindow=globalThis.window;
  globalThis.window={addEventListener(){}};
  globalThis.document={createElement:tag=>new Element(tag)};
  globalThis.Option=class extends Element {constructor(text,value){super('option');this.textContent=text;this.value=value;}};
  try {
    const players=Array.from({length:35},(_,i)=>({id:'p'+i,number:String(i+1),position:'Forward'}));
    const event={id:'e',players,sessions:[],evaluators:[],selection:{teams:[],history:[],
      decisions:players.slice(0,30).map(p=>({playerId:p.id,status:'Released',approved:false}))}};
    const root=new Element('div');
    createSelectionBoard(root,()=>event,()=>true,()=> 'Admin').render();
    const tab=text=>root.find(n=>n.tag==='button' && n.textContent===text)[0];
    assert.ok(tab('Unassigned · 5'));
    tab('Released · 30').dispatch('click');
    assert.equal(root.find(n=>n.tag==='tbody')[0].children.length,25);
    tab('Show more').dispatch('click');
    assert.equal(root.find(n=>n.tag==='tbody')[0].children.length,30);
    const search=root.find(n=>n.tag==='input' && n.type==='search')[0];
    search.value='#35';search.dispatch('input');
    assert.equal(root.find(n=>n.tag==='tbody')[0].children.length,1);
    assert.ok(tab('Unassigned · 1'));
    tab('Review').dispatch('click');
    assert.ok(root.find(n=>n.tag==='form').length);
  } finally {globalThis.document=oldDocument;globalThis.Option=oldOption;globalThis.window=oldWindow;}
});
