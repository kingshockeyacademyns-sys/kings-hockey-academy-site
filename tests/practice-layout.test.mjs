import test from 'node:test';
import assert from 'node:assert/strict';
import { arrangeStationSheets, stationCandidates } from '../public/js/practice-layout.js';
import { flexibleSourceBounds } from '../public/js/practice-rink.js';

const drill=(key,surface,shapes=[],extra={})=>({
  planKey:key,diagram:{version:2,surface,shapes,...extra}
});
const cone=(x,y)=>({type:'cone',x,y,scale:1});
function check(items,placements) {
  assert.equal(placements.length,items.length);
  assert.equal(new Set(placements.map(p=>p.key)).size,items.length);
  for(const p of placements) {
    const item=items.find(s=>s.planKey===p.key);
    assert(stationCandidates(item,flexibleSourceBounds).some(c=>
      ['x','y','width','height'].every(k=>c.rect[k]===p.rect[k])));
    const peers=placements.filter(q=>q.sheet===p.sheet);
    assert(peers.length<=6);
    for(const q of peers) if(p!==q) {
      const a=p.rect,b=q.rect;
      assert(a.x+a.width<=b.x||b.x+b.width<=a.x||a.y+a.height<=b.y||b.y+b.height<=a.y);
    }
  }
}
test('corner drills can share a rink with center ice',()=>{
  const items=[drill('center','center',[cone(500,250)]),
    ...Array.from({length:4},(_,i)=>drill('corner'+i,'quarter',[cone(175,130)]))];
  const p=arrangeStationSheets(items,flexibleSourceBounds);
  check(items,p);
  assert.equal(new Set(p.map(s=>s.sheet)).size,1);
});
test('a drill extending beyond the end zone retains its space',()=>{
  const item=drill('wide','quarter',[{type:'move',x:150,y:130,points:[[0,0],[300,0]]}]);
  assert.deepEqual(flexibleSourceBounds(item.diagram),{x:0,y:0,width:500,height:250});
});
test('full rink drills stay separate and smaller stations do not overlap',()=>{
  const items=[drill('full','full'),...Array.from({length:10},(_,i)=>
    drill('corner'+i,'quarter',[cone(175,130)]))];
  const p=arrangeStationSheets(items,flexibleSourceBounds);
  check(items,p);
  assert.equal(p.filter(s=>s.sheet===p[0].sheet).length,1);
});
