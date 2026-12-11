const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');
const path = require('node:path');

const html = fs.readFileSync(path.join(__dirname, '..', 'index.html'), 'utf8');
const start = html.indexOf('let transitRevision=0,transitGraphSerial=0;');
const end = html.indexOf('// ===== END PUBLIC TRANSPORT ROUTES =====', start);
const engineSource = html.slice(start, end + '// ===== END PUBLIC TRANSPORT ROUTES ====='.length);
const factoryStart = html.indexOf('function updateFactories(dt){');
const factoryEnd = html.indexOf('function dayTick(){', factoryStart);
assert.ok(start >= 0 && end > start && factoryStart >= 0 && factoryEnd > factoryStart);
const factorySource = html.slice(factoryStart, factoryEnd);

function harness({ roads = [{ x: 0, y: 0 }, { x: 1, y: 0 }, { x: 2, y: 0 }], factory = {} } = {}) {
  const state = {
    roads,
    buildings: [{ id: 1, type: 'busFactory', x: 0, y: 0, queue: 1, workers: 1, level: 1, ...factory }],
    vehicles: [],
    nextId: 10,
  };
  const sandbox = {
    GAME_CONFIG: { road: { maxCapacityLevel: 4, vehiclesPerLevel: 2, upgradeCostPerLevel: 90, maxRouteCongestion: 5, routeCongestionWeight: 0.55 }, transport: { capacity: { bus: 42, minibus: 18, tuktuk: 3, taxi: 4 }, operatingCost: { bus: 18, minibus: 12, tuktuk: 5, taxi: 10 } }, economy: { treasuryRescue: { minimumBalance: 40, grant: 260, cooldownDays: 3, repayThreshold: 500, repayRate: 0.15, maxDailyRepayment: 80, reserveAfterRepayment: 350 } } },
    state,
    Math,
    Map,
    Set,
    Number,
    String,
    Array,
    Object,
    trafficSignalAtNode: () => null,
    trafficSignalAllows: () => true,
    notify: () => {},
    dist: (a, b) => Math.hypot(a.x - b.x, a.y - b.y),
  };
  vm.createContext(sandbox);
  vm.runInContext(`${engineSource}\n${factorySource}`, sandbox);
  return { state, updateFactories: sandbox.updateFactories };
}

test('factory does not manufacture without a queued order', () => {
  const h = harness({ factory: { queue: 0 } });
  h.updateFactories(100);
  assert.equal(h.state.vehicles.length, 0);
});

test('factory waits until at least one worker is hired', () => {
  const h = harness({ factory: { workers: 0 } });
  h.updateFactories(100);
  assert.equal(h.state.vehicles.length, 0);
  assert.equal(h.state.buildings[0].queue, 1);
});

test('factory waits for a connected road entrance', () => {
  const h = harness({ roads: [], factory: { workers: 2 } });
  h.updateFactories(100);
  assert.equal(h.state.vehicles.length, 0);
  assert.equal(h.state.buildings[0].queue, 1);
});

test('factory produces the requested vehicle type on the road graph', () => {
  const h = harness({ factory: { workers: 1, progress: 0.99 } });
  h.updateFactories(1);
  assert.equal(h.state.vehicles.length, 1);
  assert.equal(h.state.vehicles[0].type, 'bus');
  assert.ok(h.state.roads.some(r => r.x === h.state.vehicles[0].x && r.y === h.state.vehicles[0].y));
  assert.equal(h.state.buildings[0].queue, 0);
  assert.equal(h.state.buildings[0].produced, 1);
});

test('higher factory levels shorten the production interval', () => {
  const base = harness({ factory: { workers: 1, level: 1 } });
  const upgraded = harness({ factory: { workers: 1, level: 3 } });
  base.updateFactories(20);
  upgraded.updateFactories(20);
  assert.equal(base.state.vehicles.length, 0);
  assert.equal(upgraded.state.vehicles.length, 1);
});
