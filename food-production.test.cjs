const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');
const path = require('node:path');

const html = fs.readFileSync(path.join(__dirname, '..', 'index.html'), 'utf8');
const recipeStart = html.indexOf('const FOOD_FACTORY_RECIPES=');
const recipeEnd = html.indexOf('const FOOD_GOODS=', recipeStart);
const helperStart = html.indexOf('function foodFactoryCanRun(');
const helperEnd = html.indexOf('function updateFactories(dt){', helperStart);
assert.ok(recipeStart >= 0 && recipeEnd > recipeStart && helperStart >= 0 && helperEnd > helperStart);
const recipeSource = html.slice(recipeStart, html.indexOf(';', recipeEnd) + 1);
const engineSource = html.slice(helperStart, helperEnd);

function harness({ type = 'mill', queue = 1, workers = 1, level = 1, goods = {}, grain = 8, corn = 6, vegetable = 5, animals = [], connected = true, progress = 0 } = {}) {
  const state = {
    buildings: [{ id: 2, type, x: 0, y: 0, queue, workers, level, progress }],
    goods: { flour: 0, bread: 0, milk: 0, juice: 0, snacks: 0, sauce: 0, meat: 0, fish: 0, cannedFish: 0, ...goods },
    grain, corn, rice: 0, vegetable, animals: structuredClone(animals),
  };
  const sandbox = {
    state, Math, Number, Object, Array,
    transitGraph: () => ({ nodes: new Map() }),
    nearestRoadEntrance: () => connected ? { node: { key: '0,0', x: 0, y: 0 } } : null,
    notify: () => {},
  };
  vm.createContext(sandbox);
  vm.runInContext(`${recipeSource}\nconst FOOD_GOOD_NAMES={flour:'دقيق',bread:'خبز',milk:'ألبان',juice:'عصائر',snacks:'مقرمشات',sauce:'صلصة',meat:'لحوم',fish:'أسماك',cannedFish:'أسماك معلبة'};\n${engineSource}`, sandbox);
  return { state, recipes: sandbox.FOOD_FACTORY_RECIPES, update: sandbox.updateFoodFactories, canRun: sandbox.foodFactoryCanRun };
}

test('food factory does not run without a queued production order', () => {
  const h = harness({ queue: 0 }); h.update(100);
  assert.equal(h.state.goods.flour, 0);
});

test('food factory requires a worker and a connected road', () => {
  const noWorker = harness({ workers: 0 }); noWorker.update(100);
  const noRoad = harness({ connected: false }); noRoad.update(100);
  assert.equal(noWorker.state.goods.flour, 0);
  assert.equal(noRoad.state.goods.flour, 0);
});

test('mill consumes grain and produces flour', () => {
  const h = harness({ type: 'mill', grain: 8 }); h.update(28);
  assert.equal(h.state.grain, 0);
  assert.equal(h.state.goods.flour, 7);
  assert.equal(h.state.buildings[0].queue, 0);
  assert.equal(h.state.buildings[0].produced, 1);
});

test('bakery consumes mill flour and produces bread', () => {
  const h = harness({ type: 'bakery', goods: { flour: 5 } }); h.update(32);
  assert.equal(h.state.goods.flour, 0);
  assert.equal(h.state.goods.bread, 8);
});

test('factory keeps its order when raw material is missing', () => {
  const h = harness({ type: 'mill', grain: 0 }); h.update(500);
  assert.equal(h.state.goods.flour, 0);
  assert.equal(h.state.buildings[0].queue, 1);
  assert.equal(h.state.buildings[0].inputBlocked, true);
});

test('dairy production requires an existing cow pen stock', () => {
  const empty = harness({ type: 'dairy' }); empty.update(100);
  const stocked = harness({ type: 'dairy', animals: [{ type: 'cow', count: 3 }] }); stocked.update(34);
  assert.equal(empty.state.goods.milk, 0);
  assert.equal(stocked.state.goods.milk, 6);
  assert.equal(stocked.state.animals[0].count, 3);
});

test('meat production consumes one sheep from livestock stock', () => {
  const h = harness({ type: 'meatFactory', animals: [{ type: 'sheep', count: 3 }] }); h.update(42);
  assert.equal(h.state.goods.meat, 6);
  assert.equal(h.state.animals[0].count, 2);
});

test('juice, snacks, and sauce consume their real crop inputs', () => {
  const juice = harness({ type: 'juiceFactory', vegetable: 5 }); juice.update(30);
  const snacks = harness({ type: 'snackFactory', corn: 6 }); snacks.update(34);
  const sauce = harness({ type: 'sauceFactory', grain: 2, vegetable: 4 }); sauce.update(36);
  assert.equal(juice.state.goods.juice, 7); assert.equal(juice.state.vegetable, 0);
  assert.equal(snacks.state.goods.snacks, 8); assert.equal(snacks.state.corn, 0);
  assert.equal(sauce.state.goods.sauce, 7); assert.equal(sauce.state.grain, 0); assert.equal(sauce.state.vegetable, 0);
});

test('fish cannery cannot run without stored fish', () => {
  const h = harness({ type: 'fishCannery', goods: { fish: 0 } }); h.update(100);
  assert.equal(h.state.goods.cannedFish, 0);
  assert.equal(h.state.buildings[0].queue, 1);
});

test('higher factory level accelerates production without skipping inputs', () => {
  const base = harness({ type: 'mill', grain: 8, level: 1 });
  const high = harness({ type: 'mill', grain: 8, level: 3 });
  base.update(10); high.update(10);
  assert.equal(base.state.goods.flour, 0);
  assert.equal(high.state.goods.flour, 7);
  assert.equal(high.state.grain, 0);
});
