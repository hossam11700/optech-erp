'use strict';
const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const path = require('path');
const vm = require('vm');
const ROOT = path.resolve(__dirname, '..');
const waSrc = fs.readFileSync(path.join(ROOT, 'public', 'js', 'modules', 'whatsapp.js'), 'utf8');
const i18nSrc = fs.readFileSync(path.join(ROOT, 'public', 'js', 'i18n.js'), 'utf8');

function sandbox(rows, label) {
  const sb = {
    _waCamp: { sel: new Set(['201000000009']) },
    _waInbox: { chats: [] },
    _waCampAllCustomers: () => rows,
    _waCampCustomers: () => rows,
    waCampFilter: () => { sb.paints = (sb.paints || 0) + 1; },
    document: { getElementById: (id) => ({ value: id === 'wa-camp-label-filter' ? label : '' }) }
  };
  const fn = waSrc.slice(waSrc.indexOf('function _waCampPhones('), waSrc.indexOf('function waCampaignOpen('));
  vm.runInNewContext(fn, sb);
  return sb;
}

test('label selection replaces the audience and dedupes phones', () => {
  const sb = sandbox([
    { phone: '201000000001', name: 'A', labels: ['VIP'] },
    { phone: '+20 100 000 0001', name: 'A duplicate', labels: ['VIP'] },
    { phone: '01000000002', name: 'B', labels: ['VIP'] }
  ], 'VIP');
  sb.waCampLabelChanged();
  assert.deepEqual([...sb._waCamp.sel], ['201000000001', '01000000002']);
  assert.equal(sb.paints, 1);
});

test('label changes replace the old label audience and All clears it', () => {
  const sb = sandbox([{ phone: '01000000003', labels: ['VIP'] }], 'VIP');
  sb.waCampLabelChanged();
  assert.deepEqual([...sb._waCamp.sel], ['01000000003']);
  sb.document.getElementById = (id) => ({ value: id === 'wa-camp-label-filter' ? 'Retail' : '' });
  sb._waCampCustomers = () => [{ phone: '01000000004', labels: ['Retail'] }];
  sb.waCampLabelChanged();
  assert.deepEqual([...sb._waCamp.sel], ['01000000004']);
  sb.document.getElementById = (id) => ({ value: id === 'wa-camp-label-filter' ? '' : '' });
  sb.waCampLabelChanged();
  assert.equal(sb._waCamp.sel.size, 0, 'All labels never auto-selects the CRM');
});

test('campaign matching includes labels attached to a chat phone', () => {
  const sb = sandbox([], 'VIP');
  sb._waInbox.chats = [
    { phone: '201000000001', labels: ['VIP'] },
    { phone: '199999999999', labels: ['Other'] }
  ];
  const labels = sb._waCampContactLabels({ phone: '201000000001', labels: ['CRM'] });
  assert.deepEqual(Array.from(labels).sort(), ['CRM', 'VIP']);
});

test('more than 50 matches selects only the first 50', () => {
  const rows = Array.from({ length: 55 }, (_, i) => ({ phone: '0100000' + String(i).padStart(4, '0'), labels: ['VIP'] }));
  const sb = sandbox(rows, 'VIP');
  sb.waCampLabelChanged();
  assert.equal(sb._waCamp.sel.size, 50);
});

test('send uses the selected audience, not the current search filter', () => {
  const send = waSrc.slice(waSrc.indexOf('async function waCampaignSend('), waSrc.indexOf('async function waCampaignStop('));
  assert.match(send, /for \(const c of _waCampAllCustomers\(\)\)/);
  assert.ok(!/for \(const c of _waCampCustomers\(\)\)/.test(send));
  assert.match(waSrc, /wa-camp-cap/);
  assert.match(waSrc, /wa-camp-toggle-all/);
  for (const key of ['matching customers', 'selected', 'First 50 only', 'Clear']) {
    assert.ok(i18nSrc.includes('"' + key + '"'), 'missing Arabic for ' + key);
  }
});
