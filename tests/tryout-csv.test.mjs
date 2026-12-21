import test from 'node:test';
import assert from 'node:assert/strict';
import {parsePlayerCsv,parseRosterCsv,randomTestNumber} from '../public/js/tryout-csv.mjs';
test('CSV handles quoted names, BOM and position aliases',()=>{
  const rows=parsePlayerCsv('\uFEFFname,position\r\n"Example, A",F\r\nExample B,D\r\nExample C,Skater');
  assert.deepEqual(rows[0],{name:'Example, A',position:'Forward'});
  assert.equal(rows.length,3);
});
test('CSV supports separate names and semicolon delimiters',()=>{
  const rows=parsePlayerCsv('first_name;last_name;position\nA;One;G\nB;Two;G\nC;Three;G');
  assert.equal(rows[0].name,'A One');
  assert.equal(rows[0].position,'Goalie');
});
test('CSV rejects invalid positions and undersized imports',()=>{
  assert.throws(()=>parsePlayerCsv('name,position\nA,F\nB,D'));
  assert.throws(()=>parsePlayerCsv('name,position\nA,X\nB,F\nC,F'));
  assert.throws(()=>parsePlayerCsv('name,position\n"A,F'));
});
test('Kings roster exports accept wings, a single goalie and blank positions',()=>{
  const parsed=parseRosterCsv('Team,Age group,Player,Jersey number,Position,Leadership\nKings,U9,A,21,Right Wing,\nKings,U9,B,15,Left Wing,\nKings,U9,C,3,,\nKings,U9,D,4,Centre,\nKings,U9,E,5,Defence,\nKings,U9,F,6,Goalie,');
  assert.equal(parsed.players.length,6);
  assert.deepEqual(parsed.ages,['U9']);
  assert.equal(parsed.unspecified,1);
  assert.equal(parsed.players[2].position,'Skater');
  assert.equal(parsed.players[5].position,'Goalie');
  assert.ok(parsed.players.every(p=>!('number' in p)));
});
test('generated test numbers are unique six-digit values',()=>{
  const used=new Set();
  const numbers=Array.from({length:1000},()=>randomTestNumber(used));
  assert.equal(new Set(numbers).size,1000);
  assert.ok(numbers.every(n=>/^[1-9][0-9]{5}$/.test(n)));
});
