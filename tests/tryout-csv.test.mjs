import test from 'node:test';
import assert from 'node:assert/strict';
import {parsePlayerCsv,randomTestNumber} from '../public/js/tryout-csv.mjs';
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
test('CSV rejects invalid positions and small anonymous categories',()=>{
  assert.throws(()=>parsePlayerCsv('name,position\nA,F\nB,D\nC,G'));
  assert.throws(()=>parsePlayerCsv('name,position\nA,X\nB,F\nC,F'));
  assert.throws(()=>parsePlayerCsv('name,position\n"A,F'));
});
test('generated test numbers are unique six-digit values',()=>{
  const used=new Set();
  const numbers=Array.from({length:1000},()=>randomTestNumber(used));
  assert.equal(new Set(numbers).size,1000);
  assert.ok(numbers.every(n=>/^[1-9][0-9]{5}$/.test(n)));
});
