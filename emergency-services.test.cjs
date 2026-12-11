const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');
const path = require('node:path');

const html = fs.readFileSync(path.join(__dirname, '..', 'index.html'), 'utf8');
const graphStart = html.indexOf('let transitRevision=0,transitGraphSerial=0;');
const graphEnd = html.indexOf('// ===== END MADINATY TRANSIT NETWORK =====', graphStart) + '// ===== END MADINATY TRANSIT NETWORK ====='.length;
const emergencyStart = html.indexOf('// ===== EMERGENCY RESPONSE NETWORK:', graphEnd);
const emergencyEnd = html.indexOf('// ===== END EMERGENCY RESPONSE NETWORK =====', emergencyStart) + '// ===== END EMERGENCY RESPONSE NETWORK ====='.length;
assert.ok(graphStart >= 0 && graphEnd > graphStart && emergencyStart > graphEnd && emergencyEnd > emergencyStart);
const graphSource = html.slice(graphStart, graphEnd);
const emergencySource = html.slice(emergencyStart, emergencyEnd);

function harness({ roads, buildings, vehicles = [], emergencies = [], coins = 1000 } = {}) {
  const state = {
    day: 1, nextId: 100, coins, population: 8,
    roads: roads || Array.from({ length: 7 }, (_, x) => ({ x, y: 0 })),
    buildings: buildings || [
      { id: 1, type: 'police', x: 0, y: 1, level: 1, workers: 1 },
      { id: 2, type: 'house', x: 6, y: 1, familySize: 4 },
    ],
    vehicles: structuredClone(vehicles), emergencies: structuredClone(emergencies),
  };
  const notices = [];
  const dummyElement = { insertAdjacentHTML() {}, querySelectorAll() { return []; }, addEventListener() {}, textContent: '' };
  const sandbox = {
    GAME_CONFIG: { road: { maxCapacityLevel: 4, vehiclesPerLevel: 2, upgradeCostPerLevel: 90, maxRouteCongestion: 5, routeCongestionWeight: 0.55 }, transport: { capacity: { bus: 42, minibus: 18, tuktuk: 3, taxi: 4 }, operatingCost: { bus: 18, minibus: 12, tuktuk: 5, taxi: 10 } }, economy: { treasuryRescue: { minimumBalance: 40, grant: 260, cooldownDays: 3, repayThreshold: 500, repayRate: 0.15, maxDailyRepayment: 80, reserveAfterRepayment: 350 } } },
    state, HT: ['house', 'villa', 'apartment', 'duplex', 'tower'],
    Math, Map, Set, Number, String, Array, Object, Infinity,
    dist: (a, b) => Math.hypot(a.x - b.x, a.y - b.y),
    trafficSignalAtNode: () => null,
    trafficSignalAllows: () => true,
    notify: msg => notices.push(msg), addMood: () => {},
    recomputeCity: () => {}, updateStats: () => {}, save: () => {},
    updateInfo: () => {}, buildingAction: () => {}, moveVehicles: () => {}, dayTick: () => {}, update: () => {}, draw: () => {}, drawCar: () => {},
    worldToScreen: (x, y) => ({ x, y }), ctx: { save() {}, restore() {}, fillRect() {}, set fillStyle(v) {} },
    performance: { now: () => 1000 }, paused: false,
    $: () => dummyElement,
    window: { __mad: {} },
    notices,
  };
  vm.createContext(sandbox);
  vm.runInContext(`${graphSource}\n${emergencySource}`, sandbox);
  return { state, notices, api: sandbox.window.__mad.emergency, sandbox };
}

test('emergency unit purchase requires staff, connected road and sufficient funds', () => {
  const staffless = harness({ buildings: [{ id: 1, type: 'police', x: 0, y: 1, level: 1, workers: 0 }] });
  assert.equal(staffless.api.order(staffless.state.buildings[0]), false);
  const isolated = harness({ roads: [{ x: 0, y: 0 }], buildings: [{ id: 1, type: 'police', x: 0, y: 1, level: 1, workers: 1 }] });
  assert.equal(isolated.api.order(isolated.state.buildings[0]), false);
  const poor = harness({ coins: 100, buildings: [{ id: 1, type: 'police', x: 0, y: 1, level: 1, workers: 1 }] });
  assert.equal(poor.api.order(poor.state.buildings[0]), false);
  assert.equal(poor.state.vehicles.length, 0);
});

test('service center buys a road-based responder and respects level capacity', () => {
  const h = harness();
  const station = h.state.buildings[0];
  assert.equal(h.api.order(station), true);
  assert.equal(h.state.vehicles.length, 1);
  assert.equal(h.state.vehicles[0].emergencyResponder, true);
  assert.equal(h.state.vehicles[0].emergencyKind, 'police');
  assert.equal(h.state.vehicles[0].emergencyIdle, true);
  assert.equal(h.state.coins, 810);
  assert.equal(h.api.order(station), false);
  assert.equal(h.state.vehicles.length, 1);
});

test('dispatch uses A* to reach incident and returns the responder to its station', () => {
  const h = harness({ vehicles: [{ id: 30, type: 'car', x: 0, y: 0, speed: 1, route: [], routeIndex: 0, emergencyResponder: true, emergencyKind: 'police', emergencyMode: 'idle', emergencyIdle: true, stationId: 1 }] });
  h.state.emergencies.push({ id: 40, serviceType: 'police', targetBuildingId: 2, severity: 1, status: 'waiting', createdDay: 1 });
  assert.equal(h.api.dispatch(), 1);
  const unit = h.state.vehicles[0];
  assert.equal(unit.emergencyMode, 'outbound');
  assert.equal(h.state.emergencies[0].status, 'dispatched');
  for (let i = 0; i < 40; i++) h.api.update(1);
  assert.equal(h.state.emergencies[0].status, 'resolved');
  assert.equal(unit.emergencyMode, 'idle');
  assert.equal(unit.emergencyIdle, true);
  assert.ok(Math.abs(unit.x) < 0.01 && Math.abs(unit.y) < 0.01);
  assert.equal(h.state.emergencyControl.completedResponses, 1);
});

test('a responder cannot dispatch across disconnected road islands', () => {
  const h = harness({
    roads: [{ x: 0, y: 0 }, { x: 1, y: 0 }, { x: 5, y: 0 }, { x: 6, y: 0 }],
    vehicles: [{ id: 30, type: 'car', x: 0, y: 0, speed: 1, route: [], routeIndex: 0, emergencyResponder: true, emergencyKind: 'police', emergencyMode: 'idle', emergencyIdle: true, stationId: 1 }],
  });
  h.state.emergencies.push({ id: 40, serviceType: 'police', targetBuildingId: 2, severity: 1, status: 'waiting', createdDay: 1 });
  assert.equal(h.api.dispatch(), 0);
  assert.equal(h.state.emergencies[0].status, 'waiting_route');
  assert.equal(h.state.vehicles[0].emergencyMode, 'idle');
});

test('road changes invalidate an emergency path and A* rebuilds a valid detour', () => {
  const roads = [
    ...Array.from({ length: 7 }, (_, x) => ({ x, y: 0 })),
    ...Array.from({ length: 7 }, (_, x) => ({ x, y: 1 })),
  ];
  const h = harness({ roads, vehicles: [{ id: 30, type: 'car', x: 0, y: 0, speed: .1, route: [], routeIndex: 0, emergencyResponder: true, emergencyKind: 'police', emergencyMode: 'idle', emergencyIdle: true, stationId: 1 }] });
  h.state.emergencies.push({ id: 40, serviceType: 'police', targetBuildingId: 2, severity: 1, status: 'waiting', createdDay: 1 });
  h.api.dispatch();
  h.state.roads = h.state.roads.filter(r => !(r.x === 2 && r.y === 0));
  h.sandbox.invalidateTransitGraphs();
  h.api.update(.01);
  const route = h.state.vehicles[0].route;
  assert.ok(route.includes('2,1'));
  assert.ok(!route.includes('2,0'));
});

test('emergency stations upgrade only through level three', () => {
  const h = harness();
  const station = h.state.buildings[0];
  assert.equal(h.api.upgrade(station), true);
  assert.equal(station.level, 2);
  assert.equal(h.api.upgrade(station), true);
  assert.equal(station.level, 3);
  assert.equal(h.api.upgrade(station), true);
  assert.equal(station.level, 3);
});

test('new incident generation is paced and requires a residential target and service center', () => {
  const h = harness();
  assert.equal(h.api.maybeCreate(), null);
  h.state.day = 4;
  const incident = h.api.maybeCreate();
  assert.ok(incident);
  assert.equal(incident.status, 'waiting_route');
  assert.equal(incident.targetBuildingId, 2);
  assert.equal(h.api.maybeCreate(), null);
  const empty = harness({ buildings: [{ id: 1, type: 'hq', x: 0, y: 0 }] });
  empty.state.day = 4;
  assert.equal(empty.api.maybeCreate(), null);
});

test('service center staff hiring deducts the correct amount', () => {
  const h = harness({ coins: 100, buildings: [{ id: 1, type: 'fire', x: 0, y: 1, level: 1, workers: 0 }] });
  assert.equal(h.api.hire(h.state.buildings[0]), true);
  assert.equal(h.state.buildings[0].workers, 1);
  assert.equal(h.state.coins, 65);
});

test('each incident type is matched only with its corresponding emergency unit', () => {
  const vehicles = [
    { id: 31, type: 'car', x: 0, y: 0, speed: 1, route: [], routeIndex: 0, emergencyResponder: true, emergencyKind: 'fire', emergencyMode: 'idle', emergencyIdle: true, stationId: 3 },
  ];
  const h = harness({ vehicles, buildings: [
    { id: 1, type: 'police', x: 0, y: 1, level: 1, workers: 1 },
    { id: 2, type: 'house', x: 6, y: 1 },
    { id: 3, type: 'fire', x: 0, y: 1, level: 1, workers: 1 },
  ] });
  h.state.emergencies.push({ id: 42, serviceType: 'police', targetBuildingId: 2, severity: 1, status: 'waiting', createdDay: 1 });
  assert.equal(h.api.dispatch(), 0);
  assert.equal(h.state.emergencies[0].status, 'waiting_route');
  assert.equal(h.state.vehicles[0].emergencyMode, 'idle');
});
