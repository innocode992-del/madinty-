const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const html = fs.readFileSync(path.join(__dirname, '..', 'index.html'), 'utf8');
const engineStart = html.indexOf('// ===== MADINATY TRANSIT NETWORK: connected graph + A* routing =====');
const capacityStart = html.indexOf('function roadTrafficMetrics(x,y){');
const capacityEnd = html.indexOf('// ===== END MADINATY TRANSIT NETWORK =====', capacityStart);
assert.ok(engineStart >= 0 && capacityStart > engineStart && capacityEnd > capacityStart);
const source = html.slice(engineStart, capacityEnd);

function createHarness({ roads = [[0,0],[1,0],[2,0]], vehicles = [], coins = 500 } = {}) {
  const state = { roads: roads.map(([x,y,lanes]) => ({x,y,lanes})), sidewalks: [], railways: [], buildings: [], vehicles: vehicles.map(v => ({...v})), coins };
  let invalidations = 0, saves = 0, updates = 0;
  const sandbox = {
    GAME_CONFIG: { road: { maxCapacityLevel: 4, vehiclesPerLevel: 2, upgradeCostPerLevel: 90, maxRouteCongestion: 5, routeCongestionWeight: 0.55 }, transport: { capacity: { bus: 42, minibus: 18, tuktuk: 3, taxi: 4 }, operatingCost: { bus: 18, minibus: 12, tuktuk: 5, taxi: 10 } }, economy: { treasuryRescue: { minimumBalance: 40, grant: 260, cooldownDays: 3, repayThreshold: 500, repayRate: 0.15, maxDailyRepayment: 80, reserveAfterRepayment: 350 } } },
    state, Math, Number, Array, Object, Infinity,
    dist: (a,b) => Math.hypot(a.x-b.x,a.y-b.y),
    clamp: (v,a,b) => Math.max(a,Math.min(b,v)),
    invalidateTransitGraphs: () => invalidations++, save: () => saves++, updateStats: () => updates++,
    trafficSignalAtNode: () => null,
  };
  const api = vm.runInNewContext(`${source}\n({transitGraph,roadTrafficMetrics,upgradeRoadCapacity,analyzeRoadTile,nearestTransitNode})`, sandbox);
  return { state, api, counters: () => ({invalidations,saves,updates}) };
}

test('road metrics compute nominal capacity from one to four lane levels', () => {
  const one = createHarness({ roads: [[0,0]] });
  assert.equal(one.api.roadTrafficMetrics(0,0).capacity, 2);
  const four = createHarness({ roads: [[0,0,4]] });
  assert.equal(four.api.roadTrafficMetrics(0,0).capacity, 8);
});

test('road analysis reports load, capacity and pressure', () => {
  const h = createHarness({ vehicles: [{type:'car',x:0,y:0},{type:'taxi',x:0,y:0}] });
  const report = h.api.analyzeRoadTile(0,0);
  assert.equal(report.vehicles, 2);
  assert.equal(report.capacity, 2);
  assert.equal(report.utilization, 1);
  assert.equal(report.level, 'مرتفع');
});

test('capacity upgrade charges the player, persists lane level and invalidates route caches', () => {
  const h = createHarness({ coins: 500 });
  const graphBefore = h.api.transitGraph('road');
  const result = h.api.upgradeRoadCapacity(1,0);
  assert.deepEqual(JSON.parse(JSON.stringify(result)), {ok:true,lanes:2,cost:90});
  assert.equal(h.state.roads[1].lanes, 2);
  assert.equal(h.state.coins, 410);
  assert.deepEqual(h.counters(), {invalidations:0,saves:1,updates:1});
  assert.notEqual(h.api.transitGraph('road'), graphBefore, 'road graph cache should rebuild after upgrade');
});

test('capacity upgrades reject insufficient funds and stop at level four', () => {
  const poor = createHarness({ coins: 10 });
  assert.equal(poor.api.upgradeRoadCapacity(1,0).ok, false);
  assert.equal(poor.state.roads[1].lanes, undefined);
  const max = createHarness({ roads: [[0,0,4]] });
  assert.equal(max.api.upgradeRoadCapacity(0,0).ok, false);
});
