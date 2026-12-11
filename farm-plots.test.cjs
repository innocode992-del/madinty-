const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');
const path = require('node:path');

const html = fs.readFileSync(path.join(__dirname, '..', 'index.html'), 'utf8');
const graphStart = html.indexOf('let transitRevision=0,transitGraphSerial=0;');
const graphEnd = html.indexOf('// ===== END MADINATY TRANSIT NETWORK =====', graphStart) + '// ===== END MADINATY TRANSIT NETWORK ====='.length;
const farmStart = html.indexOf('// ===== FARM PLOTS:', graphEnd);
const farmEnd = html.indexOf('// ===== END FARM PLOTS =====', farmStart) + '// ===== END FARM PLOTS ====='.length;
assert.ok(graphStart >= 0 && graphEnd > graphStart && farmStart > graphEnd && farmEnd > farmStart);
const graphSource = html.slice(graphStart, graphEnd);
const farmSource = html.slice(farmStart, farmEnd);

function harness({ roads, buildings } = {}) {
  const state = {
    roads: roads || Array.from({ length: 7 }, (_, x) => ({ x, y: 0 })), sidewalks: [],
    buildings: buildings || [
      { id: 1, type: 'farm', x: 1, y: 1, crop: 'wheat', workers: 2, seeded: true, auto: true },
      { id: 2, type: 'water', x: 6, y: 1 },
    ],
    people: [], grain: 0, corn: 0, rice: 0, vegetable: 0, food: 0, seeds: 20, vehicles: [],
  };
  const dummy = { insertAdjacentHTML() {}, querySelectorAll() { return []; }, addEventListener() {}, textContent: '' };
  const sandbox = {
    GAME_CONFIG: { road: { maxCapacityLevel: 4, vehiclesPerLevel: 2, upgradeCostPerLevel: 90, maxRouteCongestion: 5, routeCongestionWeight: 0.55 }, transport: { capacity: { bus: 42, minibus: 18, tuktuk: 3, taxi: 4 }, operatingCost: { bus: 18, minibus: 12, tuktuk: 5, taxi: 10 } }, economy: { treasuryRescue: { minimumBalance: 40, grant: 260, cooldownDays: 3, repayThreshold: 500, repayRate: 0.15, maxDailyRepayment: 80, reserveAfterRepayment: 350 } } },
    state, HT: ['house', 'villa', 'apartment'], CROP: {
      wheat: { name: 'قمح', time: 34 }, corn: { name: 'ذرة', time: 40 }, rice: { name: 'أرز', time: 46 }, vegetable: { name: 'خضراوات', time: 30 },
    },
    Math, Map, Set, Number, String, Array, Object, Infinity,
    trafficSignalAtNode: () => null,
    dist: (a, b) => Math.hypot(a.x - b.x, a.y - b.y),
    isRiverCell: () => false,
    notify: () => {}, save: () => {}, updateStats: () => {}, recomputeCity: () => {},
    addBuilding: () => {}, updateFarm: () => {}, movePeople: () => {}, drawBuilding: () => {}, updateInfo: () => {}, buildingAction: () => {},
    $: () => dummy, zoom: 1, worldToScreen: (x, y) => ({ x, y }), pRect: () => {}, pPoly: () => {},
    window: { __mad: {} },
  };
  vm.createContext(sandbox);
  vm.runInContext(`${graphSource}\n${farmSource}`, sandbox);
  return { state, sandbox, api: sandbox.window.__mad.farming };
}

test('farm generates multiple independent crop plots around its building', () => {
  const h = harness();
  const plots = h.api.plots(h.state.buildings[0]);
  assert.ok(plots.length >= 4);
  assert.equal(new Set(plots.map(p => `${p.x},${p.y}`)).size, plots.length);
  assert.ok(plots.every(p => p.x !== 1 || p.y !== 1));
});

test('farm water source must connect through the road graph', () => {
  const connected = harness();
  assert.equal(connected.api.waterConnected(connected.state.buildings[0]), true);
  const disconnected = harness({
    roads: [
      ...Array.from({ length: 7 }, (_, x) => ({ x, y: 0 })),
      { x: 9, y: 0 }, { x: 10, y: 0 },
    ],
    buildings: [
      { id: 1, type: 'farm', x: 1, y: 1, crop: 'wheat', workers: 2, seeded: true, auto: true, plots: [{ id: '1-a', x: 1, y: 2, crop: 'wheat', growth: 0, seeded: true }] },
      { id: 2, type: 'water', x: 10, y: 1 },
    ],
  });
  assert.equal(disconnected.api.waterConnected(disconnected.state.buildings[0]), false);
});

test('each seeded plot grows and delivers its crop to the matching city inventory', () => {
  const h = harness({ buildings: [
    { id: 1, type: 'farm', x: 1, y: 1, crop: 'wheat', workers: 2, seeded: true, auto: true, plots: [{ id: '1-a', x: 1, y: 2, crop: 'wheat', growth: 0, seeded: true }] },
    { id: 2, type: 'water', x: 6, y: 1 },
  ] });
  const farm = h.state.buildings[0];
  h.sandbox.updateFarm(farm, 35);
  assert.ok(h.state.grain >= 2);
  assert.equal(farm.plots[0].harvests, 1);
  assert.equal(h.state.seeds, 19);
});

test('disconnected water source pauses crop growth without consuming seeds', () => {
  const h = harness({
    roads: [{ x: 0, y: 0 }, { x: 1, y: 0 }, { x: 8, y: 0 }, { x: 9, y: 0 }],
    buildings: [
      { id: 1, type: 'farm', x: 1, y: 1, crop: 'wheat', workers: 2, seeded: true, auto: true, plots: [{ id: '1-a', x: 1, y: 2, crop: 'wheat', growth: .4, seeded: true }] },
      { id: 2, type: 'water', x: 9, y: 1 },
    ],
  });
  h.sandbox.updateFarm(h.state.buildings[0], 100);
  assert.equal(h.state.buildings[0].plots[0].growth, .4);
  assert.equal(h.state.seeds, 20);
  assert.equal(h.state.grain, 0);
});

test('farm workers receive field-plot destinations instead of travelling directly to a water source', () => {
  const h = harness();
  const farm = h.state.buildings[0];
  h.state.people.push({ id: 90, role: 'worker', homeId: farm.id, x: farm.x, y: farm.y, speed: .4, phase: 0 });
  h.sandbox.movePeople(1);
  const worker = h.state.people[0];
  assert.ok(farm.plots.some(p => p.x === worker.target.x && p.y === worker.target.y));
});
