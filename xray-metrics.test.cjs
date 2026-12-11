const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');
const path = require('node:path');

const html = fs.readFileSync(path.join(__dirname, '..', 'index.html'), 'utf8');
const start = html.indexOf('// ===== XRAY QUERY HELPERS =====');
const end = html.indexOf('// ===== END XRAY QUERY HELPERS =====', start);
assert.ok(start >= 0 && end > start, 'X-Ray helper block should exist');
const source = html.slice(start, end);

function harness(overrides = {}) {
  const state = {
    vehicles: [], buildings: [], animals: [],
    transport: { active: { bus: true }, routes: [] },
    ...overrides,
  };
  let roadConnected = true;
  const nodes = new Map([
    ['1,0', { key: '1,0', x: 1, y: 0 }],
    ['2,0', { key: '2,0', x: 2, y: 0 }],
    ['3,0', { key: '3,0', x: 3, y: 0 }],
  ]);
  const sandbox = {
    state,
    Math, Number, Array, Object, Infinity,
    c01: value => Math.max(0, Math.min(1, value)),
    roadDistanceBetweenPoints(a, b) {
      if (!roadConnected || a.disconnected || b.disconnected) return Infinity;
      return Math.hypot(a.x - b.x, a.y - b.y);
    },
    transitGraph: () => ({ nodes }),
    nearestRoadEntrance: (_graph, x, y) => roadConnected && Number.isFinite(x + y) ? { node: { x, y } } : null,
    FOOD_FACTORY_RECIPES: { bakery: { inputs: {} } },
    roadTrafficMetrics: () => state.roadMetrics || null,
  };
  vm.createContext(sandbox);
  vm.runInContext(source, sandbox);
  return { state, sandbox, setRoadConnected: value => { roadConnected = value; } };
}

test('emergency X-Ray coverage requires a matching deployed response unit', () => {
  const h = harness({ buildings: [{ id: 1, type: 'police', x: 0, y: 0 }], vehicles: [
    { emergencyResponder: true, emergencyKind: 'police', emergencyMode: 'idle', x: 0, y: 0 },
  ] });
  assert.ok(h.sandbox.xrayEmergencyCoverage('police', 1, 0) > 0);
  assert.equal(h.sandbox.xrayEmergencyCoverage('fire', 1, 0), 0);
  h.state.vehicles.length = 0;
  assert.equal(h.sandbox.xrayEmergencyCoverage('police', 1, 0), 0);
});

test('field X-Ray highlights individual planted plots rather than the whole farm', () => {
  const h = harness({ buildings: [{ id: 1, type: 'farm', x: 0, y: 0, plots: [
    { x: 2, y: 2, seeded: true, growth: .4 },
  ] }] });
  assert.ok(h.sandbox.xrayFarmCoverage(2, 2) > .6);
  assert.equal(h.sandbox.xrayFarmCoverage(9, 9), 0);
});

test('irrigation X-Ray uses road-connected water and stays dark when disconnected', () => {
  const h = harness({ buildings: [
    { id: 1, type: 'farm', x: 4, y: 2 },
    { id: 2, type: 'water', x: 0, y: 2 },
  ] });
  assert.ok(h.sandbox.xrayFarmWaterCoverage(4, 2) > .9);
  h.setRoadConnected(false);
  assert.equal(h.sandbox.xrayFarmWaterCoverage(4, 2), 0);
});

test('transit X-Ray follows an assigned active route path', () => {
  const h = harness({
    vehicles: [{ serviceRouteId: 'R1', type: 'bus' }],
    transport: { active: { bus: true }, routes: [{ id: 'R1', type: 'bus', active: true, paths: [['1,0', '2,0', '3,0']] }] },
  });
  assert.equal(h.sandbox.xrayTransitCoverage(2, 0), 1);
  assert.equal(h.sandbox.xrayTransitCoverage(8, 8), 0);
  h.state.transport.active.bus = false;
  assert.equal(h.sandbox.xrayTransitCoverage(2, 0), 0);
});

test('fish X-Ray scales with cage inventory and local proximity', () => {
  const h = harness({ buildings: [{ id: 1, type: 'fishCage', x: 5, y: 5, stock: 25, maxStock: 50 }] });
  assert.equal(h.sandbox.xrayFishStock(5, 5), .5);
  h.state.buildings[0].stock = 0;
  assert.equal(h.sandbox.xrayFishStock(5, 5), 0);
});

test('livestock X-Ray reflects herd size and health around its pen', () => {
  const h = harness({
    buildings: [{ id: 1, type: 'cow', x: 3, y: 3 }],
    animals: [{ penId: 1, type: 'cow', count: 5, health: 80, x: 3, y: 3 }],
  });
  assert.equal(h.sandbox.xrayLivestock(3, 3), .4);
  h.state.animals[0].health = 0;
  assert.equal(h.sandbox.xrayLivestock(3, 3), 0);
});

test('food-industry X-Ray requires staff, a queued order and a road entrance', () => {
  const h = harness({ buildings: [{ id: 1, type: 'bakery', x: 2, y: 0, workers: 1, queue: 1 }] });
  assert.equal(h.sandbox.xrayFoodIndustry(2, 0), 1);
  h.state.buildings[0].queue = 0;
  assert.equal(h.sandbox.xrayFoodIndustry(2, 0), 0);
  h.state.buildings[0].queue = 1;
  h.setRoadConnected(false);
  assert.equal(h.sandbox.xrayFoodIndustry(2, 0), 0);
});


test('road-pressure X-Ray reports the live load ratio from road capacity metrics', () => {
  const h = harness({ roadMetrics: { utilization: .75 } });
  assert.equal(h.sandbox.xrayRoadPressure(2, 0), .75);
  h.state.roadMetrics = null;
  assert.equal(h.sandbox.xrayRoadPressure(2, 0), 0);
});
