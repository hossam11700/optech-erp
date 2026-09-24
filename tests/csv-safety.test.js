const { test } = require('node:test');
const assert = require('node:assert');
const { csvCell } = require('../server/lib/csv');

test('csvCell neuters spreadsheet formula prefixes', () => {
  for (const p of ['=SUM(A1:A9)', '+1-1', '-2+3', '@cmd', '\t=cmd', '\r=cmd', '\n=cmd']) {
    const out = csvCell(p);
    assert.ok(out.startsWith('"\'') || out.startsWith("'\""), 'formula prefix neutralised for: ' + JSON.stringify(p) + ' -> ' + out);
  }
});

test('csvCell quotes and double-escapes embedded quotes', () => {
  assert.strictEqual(csvCell('a"b'), '"a""b"');
  assert.strictEqual(csvCell(null), '""');
  assert.strictEqual(csvCell(undefined), '""');
  assert.strictEqual(csvCell(42), '"42"');
  assert.strictEqual(csvCell('plain'), '"plain"');
});

test('csvCell JSON-stringifies object values', () => {
  assert.strictEqual(csvCell({ a: 1 }), '"{""a"":1}"');
});