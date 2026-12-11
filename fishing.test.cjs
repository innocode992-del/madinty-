const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');
const path = require('node:path');

const html = fs.readFileSync(path.join(__dirname, '..', 'index.html'), 'utf8');
const shoreStart = html.indexOf('const riverCenterAt=');
const shoreEnd = html.indexOf(';const dist=', shoreStart) + 1;
const engineStart = html.indexOf('function nearestFishingCage(');
const engineEnd = html.indexOf('function foodFactoryCanRun(', engineStart);
const actionStart = html.indexOf('function buildingAction(b,action){');
const actionEnd = html.indexOf('function defensePower()', actionStart);
assert.ok(shoreStart >= 0 && shoreEnd > shoreStart && engineStart >= 0 && engineEnd > engineStart && actionStart >= 0 && actionEnd > actionStart);
const shoreSource = html.slice(shoreStart, shoreEnd);
const engineSource = html.slice(engineStart, engineEnd);
const actionSource = html.slice(actionStart, actionEnd);

function harness({ boats = [], cages = [{ id: 2, type: 'fishCage', x: -10, y: 6, stock: 18, maxStock: 50, growth: 0 }], harbor = { id: 1, type: 'harbor', x: -7, y: 0, workers: 1, totalFish: 0 }, goods = {} } = {}) {
  const state = { buildings: [harbor, ...cages], boats: structuredClone(boats), goods: { fish: 0, cannedFish: 0, ...goods } };
  const sandbox = { state, Math, Number, Object, Array, Infinity };
  vm.createContext(sandbox);
  vm.runInContext(`${shoreSource}\n${engineSource}`, sandbox);
  return { state, update: sandbox.updateFishing, nearest: sandbox.nearestFishingCage, riverX: y => -10 + Math.round(Math.sin(y / 5) * 2.5), isRiver: (x, y) => Math.abs(Math.round(x) - (-10 + Math.round(Math.sin(Math.round(y) / 5) * 2.5))) <= 2, isBank: (x, y) => Math.abs(Math.abs(Math.round(x) - (-10 + Math.round(Math.sin(Math.round(y) / 5) * 2.5))) - 3) <= 1 };
}

test('river coordinate helpers distinguish water channel from riverbank', () => {
  const h = harness();
  assert.equal(h.isRiver(h.riverX(0), 0), true);
  assert.equal(h.isBank(h.riverX(0) + 3, 0), true);
  assert.equal(h.isRiver(h.riverX(0) + 5, 0), false);
});

test('fish cages regenerate stock but never exceed their capacity', () => {
  const h = harness({ cages: [{ id: 2, type: 'fishCage', x: -10, y: 6, stock: 49, maxStock: 50, growth: 0 }] });
  h.update(20);
  assert.equal(h.state.buildings[1].stock, 50);
});

test('fishing boat stays in the river channel and catches fish from the assigned cage', () => {
  const h = harness({ boats: [{ id: 9, harborId: 1, cageId: 2, x: -10, y: 0, phase: 'toCage', caught: 0, trips: 0, speed: 0.82 }] });
  h.update(10); h.update(0.01);
  const boat = h.state.boats[0], cage = h.state.buildings[1];
  assert.equal(boat.phase, 'toHarbor');
  assert.equal(boat.caught, 6);
  assert.ok(Math.abs(cage.stock - 13.4014) < 0.0001);
  assert.equal(boat.x, h.riverX(boat.y));
});

test('catch is delivered to city inventory only after the boat returns to the marina', () => {
  const h = harness({ boats: [{ id: 9, harborId: 1, cageId: 2, x: -10, y: 6, phase: 'toHarbor', caught: 6, trips: 0, speed: 0.82 }] });
  h.update(10); h.update(0.01);
  assert.equal(h.state.goods.fish, 6);
  assert.equal(h.state.buildings[0].totalFish, 6);
  assert.equal(h.state.boats[0].trips, 1);
  assert.equal(h.state.boats[0].phase, 'toCage');
});

test('boats cannot harvest after their assigned cage is removed and do not teleport to land', () => {
  const h = harness({ cages: [], boats: [{ id: 9, harborId: 1, cageId: 2, x: -10, y: 0, phase: 'toCage', caught: 0, trips: 0, speed: 0.82 }] });
  h.update(30);
  assert.equal(h.state.goods.fish, 0);
  assert.equal(h.state.boats[0].y, 0);
});


test('marina cannot buy a boat without a fisherman, cage, road, or enough funds', () => {
  function run({ workers = 1, cage = true, connected = true, coins = 500 } = {}) {
    const state = { coins, nextId: 50, boats: [], goods: { fish: 0 }, buildings: [{ id: 1, type: 'harbor', x: -7, y: 0, workers, totalFish: 0 }, ...(cage ? [{ id: 2, type: 'fishCage', x: -10, y: 6, stock: 18 }] : [])], roads: [{ x: -6, y: 0 }] };
    const sandbox = { state, Math, Map, Set, Number, String, Array, Object, Infinity,
      nearestRoadEntrance: () => connected ? { node: { x: -6, y: 0, key: '-6,0' } } : null,
      transitGraph: () => ({ nodes: new Map() }),
      recomputeCity: () => {}, updateStats: () => {}, save: () => {}, updateInfo: () => {}, notify: () => {},
      $: () => ({ value: '' }) };
    vm.createContext(sandbox);
    vm.runInContext(`${shoreSource}\n${engineSource}\n${actionSource}`, sandbox);
    sandbox.buildingAction(state.buildings[0], 'boat-order');
    return state;
  }
  assert.equal(run({ workers: 0 }).boats.length, 0);
  assert.equal(run({ cage: false }).boats.length, 0);
  assert.equal(run({ connected: false }).boats.length, 0);
  assert.equal(run({ coins: 100 }).boats.length, 0);
  const good = run();
  assert.equal(good.boats.length, 1);
  assert.equal(good.boats[0].harborId, 1);
  assert.equal(good.coins, 280);
});
