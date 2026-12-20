import test from 'node:test';
import assert from 'node:assert/strict';
import { pdfFromPages } from '../public/js/blank-practice-sheets.js';

test('blank sheet PDF has one page per image and valid object offsets', async () => {
  const image={bytes:new Uint8Array([255,216,255,217]),width:2,height:2};
  const pdf=pdfFromPages([image,image]);
  assert.equal(pdf.type,'application/pdf');
  const bytes=Buffer.from(await pdf.arrayBuffer());
  const text=bytes.toString('latin1');
  assert.ok(text.startsWith('%PDF-1.4'));
  assert.match(text,/\/Type \/Pages \/Count 2/);
  assert.equal((text.match(/\/Type \/Page\b/g)||[]).length,2);
  const xref=Number(text.match(/startxref\n(\d+)/)[1]);
  assert.equal(bytes.subarray(xref,xref+4).toString(),'xref');
  const offsets=text.slice(xref).split('\n').slice(3,11);
  offsets.forEach((row,i)=>assert.ok(bytes.subarray(Number(row.slice(0,10))).toString('latin1').startsWith((i+1)+' 0 obj')));
});
