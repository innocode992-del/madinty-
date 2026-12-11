const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');
const path = require('node:path');

const html = fs.readFileSync(path.join(__dirname, '..', 'index.html'), 'utf8');
const start = html.indexOf('let transitRevision=0,transitGraphSerial=0;');
const end = html.indexOf('// ===== END PUBLIC TRANSPORT ROUTES =====', start);
const actionStart = html.indexOf('function buildingAction(b,action){');
const actionEnd = html.indexOf('function defensePower()', actionStart);
const engineSource = html.slice(start, end + '// ===== END PUBLIC TRANSPORT ROUTES ====='.length);
const actionSource = html.slice(actionStart, actionEnd);
assert.ok(start >= 0 && end > start && actionStart > end && actionEnd > actionStart);

function harness(roads) {
  const state = {
    roads: roads || Array.from({ length: 6 }, (_, x) => ({ x, y: 0 })),
    buildings: [
      { id: 1, type: 'transportHQ', x: 1, y: 1 },
      { id: 2, type: 'busstop', x: 0, y: 0 },
      { id: 3, type: 'busstop', x: 5, y: 0 },
    ],
    vehicles: [{ id: 30, type: 'bus', x: 0, y: 0, speed: 0.5, route: [], routeIndex: 0 }],
    coins: 1000,
    nextId: 100,
    transport: { fares: { bus: 5, minibus: 4, tuktuk: 3, taxi: 9 }, active: { bus: true, minibus: true, tuktuk: true, taxi: true }, daily: {}, passengers: {}, routes: [], routeDraft: null },
  };
  const notices = [];
  const routeTypeSelect = { value: 'bus' };
  const sandbox = {
    GAME_CONFIG: { road: { maxCapacityLevel: 4, vehiclesPerLevel: 2, upgradeCostPerLevel: 90, maxRouteCongestion: 5, routeCongestionWeight: 0.55 }, transport: { capacity: { bus: 42, minibus: 18, tuktuk: 3, taxi: 4 }, operatingCost: { bus: 18, minibus: 12, tuktuk: 5, taxi: 10 } }, economy: { treasuryRescue: { minimumBalance: 40, grant: 260, cooldownDays: 3, repayThreshold: 500, repayRate: 0.15, maxDailyRepayment: 80, reserveAfterRepayment: 350 } } },
    state,
    HT: ['house', 'villa', 'apartment'],
    Math, Map, Set, Number, String, Array, Object, Infinity,
    dist: (a, b) => Math.hypot(a.x - b.x, a.y - b.y),
    trafficSignalAtNode: () => null,
    trafficSignalAllows: () => true,
    notify: msg => notices.push(msg),
    recomputeCity: () => {}, updateStats: () => {}, save: () => {}, updateInfo: () => {},
    $: id => id === 'route-type-select' ? routeTypeSelect : { value: '' },
    notices,
  };
  vm.createContext(sandbox);
  vm.runInContext(`${engineSource}\n${actionSource}`, sandbox);
  return { state, notices, buildingAction: sandbox.buildingAction };
}

test('Ministry UI actions create a line and dispatch the matching available bus', () => {
  const h = harness();
  const hq = h.state.buildings[0], stopA = h.state.buildings[1], stopB = h.state.buildings[2];
  h.buildingAction(hq, 'route-create');
  assert.deepEqual(Array.from(h.state.transport.routeDraft.stops), []);
  h.buildingAction(stopA, 'route-add-stop');
  h.buildingAction(stopB, 'route-add-stop');
  assert.deepEqual(Array.from(h.state.transport.routeDraft.stops), [2, 3]);
  h.buildingAction(stopB, 'route-finish');
  assert.equal(h.state.transport.routeDraft, null);
  assert.equal(h.state.transport.routes.length, 1);
  assert.equal(h.state.vehicles[0].serviceRouteId, h.state.transport.routes[0].id);
});

test('Ministry UI refuses to add a stop on a disconnected road island', () => {
  const h = harness([{ x: 0, y: 0 }, { x: 1, y: 0 }, { x: 5, y: 0 }]);
  const hq = h.state.buildings[0], stopA = h.state.buildings[1], stopB = h.state.buildings[2];
  h.buildingAction(hq, 'route-create');
  h.buildingAction(stopA, 'route-add-stop');
  h.buildingAction(stopB, 'route-add-stop');
  assert.deepEqual(Array.from(h.state.transport.routeDraft.stops), [2]);
  assert.ok(h.notices.some(n => n.includes('غير متصل')));
});

test('Ministry route deletion detaches assigned vehicles without deleting them', () => {
  const h = harness();
  const route = { id: 77, type: 'bus', stopIds: [2, 3], paths: [], revision: -1, active: true, vehicleIds: [], waitingByStop: {} };
  h.state.transport.routes.push(route);
  h.buildingAction(h.state.buildings[0], 'route-dispatch-77');
  assert.equal(h.state.vehicles[0].serviceRouteId, 77);
  h.buildingAction(h.state.buildings[0], 'route-remove-77');
  assert.equal(h.state.transport.routes.length, 0);
  assert.equal(h.state.vehicles.length, 1);
  assert.equal(h.state.vehicles[0].serviceRouteId, null);
});
