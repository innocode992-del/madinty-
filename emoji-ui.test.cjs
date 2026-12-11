const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const html = fs.readFileSync(path.join(__dirname, '..', 'index.html'), 'utf8');
const start = html.indexOf('// ===== GAME UI EMOJI FILTER: keep labels and Canvas text symbol-free =====');
const end = html.indexOf('// ===== END GAME UI EMOJI FILTER =====', start);
assert.ok(start >= 0 && end > start, 'emoji filter block should exist');
const source = html.slice(start, end);

function strip(value) {
  const sandbox = { window: {}, document: undefined, CanvasRenderingContext2D: undefined, MutationObserver: undefined, Object, Array, String };
  vm.createContext(sandbox);
  vm.runInContext(`${source}\nwindow.__mad.text.stripEmoji`, sandbox);
  return sandbox.window.__mad.text.stripEmoji(value);
}

test('filter strips emoji from Arabic building labels and alerts', () => {
  assert.equal(strip('🏠 بيت وأسرة'), 'بيت وأسرة');
  assert.equal(strip('بلاغ جديد 🚒 مطلوب قرب 🏡'), 'بلاغ جديد مطلوب قرب');
});

test('filter preserves Arabic letters, punctuation and prices', () => {
  assert.equal(strip('ترقية الطريق: 3/4 · 270 عملة!'), 'ترقية الطريق: 3/4 · 270 عملة!');
});

test('filter removes joined flags, modifiers and keycap sequences', () => {
  assert.equal(strip('🏳️‍🌈 👩🏽‍🔧 1️⃣'), '');
});
