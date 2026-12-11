const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');
const path = require('node:path');

const html = fs.readFileSync(path.join(__dirname, '..', 'index.html'), 'utf8');
const start = html.indexOf('function updateLivestockDay(){');
const end = html.indexOf('function dayTick(){', start);
assert.ok(start >= 0 && end > start);
const source = html.slice(start, end);

function harness({ type = 'cow', count = 3, level = 1, health = 100, breedDays = 0, corn = 0, grain = 0, vegetable = 0 } = {}) {
  const pen = { id: 1, type, x: 0, y: 0, level };
  const state = { buildings: [pen], animals: [{ id: 2, penId: 1, type, x: 0, y: 0, count, health, breedDays }], corn, grain, vegetable };
  const sandbox = { state, Math, Number, Object, Array, clamp: (v, lo, hi) => Math.max(lo, Math.min(hi, v)), dist: (a, b) => Math.hypot(a.x - b.x, a.y - b.y) };
  vm.createContext(sandbox);
  vm.runInContext(source, sandbox);
  return { state, update: sandbox.updateLivestockDay };
}

test('livestock consumes feed and improves herd health', () => {
  const h = harness({ corn: 1, health: 60 });
  h.update();
  assert.equal(h.state.corn, 0);
  assert.equal(h.state.animals[0].health, 67);
});

test('herd reproduces after three fed days', () => {
  const h = harness({ count: 3, corn: 3 });
  h.update(); h.update(); h.update();
  assert.equal(h.state.animals[0].count, 4);
  assert.equal(h.state.animals[0].breedDays, 0);
  assert.equal(h.state.corn, 0);
});

test('herd does not reproduce without feed', () => {
  const h = harness({ count: 3, corn: 0, grain: 0, vegetable: 0 });
  h.update(); h.update(); h.update();
  assert.equal(h.state.animals[0].count, 3);
  assert.equal(h.state.animals[0].health, 58);
});

test('herd cannot grow beyond its upgraded pen capacity', () => {
  const h = harness({ count: 8, level: 1, corn: 3, breedDays: 2 });
  h.update();
  assert.equal(h.state.animals[0].count, 8);
});

test('animals eventually lose one head when feed shortage exhausts health', () => {
  const h = harness({ count: 3, health: 14 });
  h.update();
  assert.equal(h.state.animals[0].count, 2);
  assert.equal(h.state.animals[0].health, 28);
});

test('legacy herds without a pen id attach to the nearest matching pen', () => {
  const h = harness();
  delete h.state.animals[0].penId;
  h.update();
  assert.equal(h.state.animals[0].penId, 1);
});
