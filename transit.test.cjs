const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');
const path = require('node:path');

const htmlPath = path.join(__dirname, '..', 'index.html');
const html = fs.readFileSync(htmlPath, 'utf8');
const start = html.indexOf('let transitRevision=0,transitGraphSerial=0;');
const endMarker = '// ===== END PUBLIC TRANSPORT ROUTES =====';
const end = html.indexOf(endMarker, start);
assert.ok(start >= 0 && end > start, 'transit route source markers exist');
const engineSource = html.slice(start, end + endMarker.length);

function makeHarness(overrides = {}) {
  const roads = Array.from({ length: 6 }, (_, x) => ({ x, y: 0 }));
  const buildings = [
    { id: 1, type: 'transportHQ', x: 1, y: 1 },
    { id: 2, type: 'busstop', x: 0, y: 0 },
    { id: 3, type: 'busstop', x: 5, y: 0 },
    { id: 4, type: 'house', x: 2, y: 1, familySize: 50 },
  ];
  const state = {
    roads,
    buildings,
    vehicles: [],
    coins: 1000,
    population: 50,
    nextId: 100,
    transport: {
      fares: { bus: 5, minibus: 4, tuktuk: 3, taxi: 9 },
      active: { bus: true, minibus: true, tuktuk: true, taxi: true },
      daily: {},
      passengers: {},
      routes: [],
      routeDraft: null,
    },
    ...overrides,
  };
  const sandbox = {
    GAME_CONFIG: { road: { maxCapacityLevel: 4, vehiclesPerLevel: 2, upgradeCostPerLevel: 90, maxRouteCongestion: 5, routeCongestionWeight: 0.55 }, transport: { capacity: { bus: 42, minibus: 18, tuktuk: 3, taxi: 4 }, operatingCost: { bus: 18, minibus: 12, tuktuk: 5, taxi: 10 } }, economy: { treasuryRescue: { minimumBalance: 40, grant: 260, cooldownDays: 3, repayThreshold: 500, repayRate: 0.15, maxDailyRepayment: 80, reserveAfterRepayment: 350 } } },
    state,
    HT: ['house', 'villa', 'apartment'],
    Math,
    Map,
    Set,
    Infinity,
    Number,
    String,
    Array,
    Object,
    trafficSignalAtNode: () => null,
    trafficSignalAllows: () => true,
    dist: (a, b) => Math.hypot(a.x - b.x, a.y - b.y),
    notify: () => {},
    console,
  };
  vm.createContext(sandbox);
  vm.runInContext(engineSource, sandbox, { filename: 'transit-engine.js' });
  sandbox.api = {
    transitGraph: sandbox.transitGraph,
    findTransitPath: sandbox.findTransitPath,
    roadDistanceBetweenPoints: sandbox.roadDistanceBetweenPoints,
    rebuildTransitRoute: sandbox.rebuildTransitRoute,
    assignTransitVehicle: sandbox.assignTransitVehicle,
    dispatchTransitVehicles: sandbox.dispatchTransitVehicles,
    arriveTransitStop: sandbox.arriveTransitStop,
    moveTransitVehicle: sandbox.moveTransitVehicle,
    updateTransitEconomy: sandbox.updateTransitEconomy,
    invalidateTransitGraphs: sandbox.invalidateTransitGraphs,
    getTransitRoute: sandbox.getTransitRoute,
  };
  return sandbox;
}

function sampleRoute() {
  return {
    id: 90,
    type: 'bus',
    stopIds: [2, 3],
    paths: [],
    revision: -1,
    active: true,
    vehicleIds: [],
    waitingByStop: { 2: 0, 3: 0 },
    todayPassengers: 0,
    todayRevenue: 0,
  };
}

test('A* builds a contiguous road path between the two stops', () => {
  const h = makeHarness();
  const graph = h.api.transitGraph('road');
  const path = h.api.findTransitPath(graph, '0,0', '5,0');
  assert.deepEqual(Array.from(path), ['0,0', '1,0', '2,0', '3,0', '4,0', '5,0']);
});

test('route build creates both outbound and return paths', () => {
  const h = makeHarness();
  const route = sampleRoute();
  assert.equal(h.api.rebuildTransitRoute(route), true);
  assert.equal(route.paths.length, 2);
  assert.deepEqual(Array.from(route.paths[0]), ['0,0', '1,0', '2,0', '3,0', '4,0', '5,0']);
  assert.deepEqual(Array.from(route.paths[1]), ['5,0', '4,0', '3,0', '2,0', '1,0', '0,0']);
});

test('route build rejects stops on disconnected road islands', () => {
  const h = makeHarness({ roads: [{ x: 0, y: 0 }, { x: 1, y: 0 }, { x: 5, y: 0 }] });
  assert.equal(h.api.rebuildTransitRoute(sampleRoute()), false);
});

test('route build rejects fewer than two stops', () => {
  const h = makeHarness();
  assert.equal(h.api.rebuildTransitRoute({ type: 'bus', stopIds: [2] }), false);
});

test('dispatch assigns a matching free vehicle and routes it to the first stop', () => {
  const h = makeHarness();
  const vehicle = { id: 10, type: 'bus', x: 3, y: 0, speed: 0.5, route: [], routeIndex: 0 };
  h.state.vehicles.push(vehicle);
  const route = sampleRoute();
  h.state.transport.routes.push(route);
  assert.equal(h.api.dispatchTransitVehicles(route), 1);
  assert.equal(vehicle.serviceRouteId, route.id);
  assert.equal(vehicle.serviceApproach, true);
  assert.equal(vehicle.serviceTargetStopIndex, 0);
  assert.equal(vehicle.routeIndex, 1);
  assert.deepEqual(Array.from(route.vehicleIds), [vehicle.id]);
});

test('passengers board at stops and fare is charged at boarding, not from city population alone', () => {
  const h = makeHarness();
  const vehicle = { id: 11, type: 'bus', x: 0, y: 0, speed: 0.5, route: [], routeIndex: 0 };
  h.state.vehicles.push(vehicle);
  const route = sampleRoute();
  route.waitingByStop[2] = 3;
  h.state.transport.routes.push(route);
  h.api.dispatchTransitVehicles(route);
  assert.equal(vehicle.serviceOnboard, 3);
  assert.equal(h.state.coins, 1015);
  assert.equal(route.todayPassengers, 3);
  assert.equal(route.todayRevenue, 15);
});

test('a dispatched bus visits the next stop along the route and boards its waiting queue', () => {
  const h = makeHarness();
  const vehicle = { id: 12, type: 'bus', x: 0, y: 0, speed: 0.5, route: [], routeIndex: 0 };
  h.state.vehicles.push(vehicle);
  const route = sampleRoute();
  route.waitingByStop[3] = 4;
  h.state.transport.routes.push(route);
  h.api.dispatchTransitVehicles(route);
  h.api.moveTransitVehicle(vehicle, 1.2); // leave the first stop
  h.api.moveTransitVehicle(vehicle, 20); // traverse the six road nodes
  assert.equal(vehicle.serviceStopIndex, 1);
  assert.equal(vehicle.serviceLastStop, 3);
  assert.equal(vehicle.serviceOnboard, 4);
  assert.equal(route.todayPassengers, 4);
  assert.equal(h.state.coins, 1020);
});

test('day accounting creates stop queues from reachable households and records actual service costs', () => {
  const h = makeHarness();
  const vehicle = { id: 13, type: 'bus', x: 0, y: 0, speed: 0.5, route: [], routeIndex: 0 };
  h.state.vehicles.push(vehicle);
  const route = sampleRoute();
  route.todayPassengers = 2;
  route.todayRevenue = 10;
  h.state.transport.routes.push(route);
  h.api.dispatchTransitVehicles(route);
  const coinsBefore = h.state.coins;
  h.api.updateTransitEconomy();
  assert.equal(route.waitingByStop[2] + route.waitingByStop[3], 3);
  assert.ok([route.waitingByStop[2], route.waitingByStop[3]].filter(q => q > 0).length === 1, 'each household is assigned to only its nearest stop');
  assert.equal(route.lastDayPassengers, 2);
  assert.equal(route.lastDayRevenue, 10);
  assert.equal(h.state.transport.daily.bus, -8); // 10 revenue minus 18 operating cost
  assert.equal(h.state.coins, coinsBefore - 18);
});

test('unrouted vehicles earn no estimated passenger revenue', () => {
  const h = makeHarness();
  const coinsBefore = h.state.coins;
  h.state.buildings = h.state.buildings.filter(b => b.type !== 'busstop');
  h.state.vehicles.push({ id: 14, type: 'bus', x: 0, y: 0 });
  h.api.updateTransitEconomy();
  assert.equal(h.state.coins, coinsBefore);
  assert.equal(h.state.transport.daily.bus, 0);
});

test('route becomes invalid when a required road link is removed', () => {
  const h = makeHarness();
  const route = sampleRoute();
  assert.equal(h.api.rebuildTransitRoute(route), true);
  h.state.roads = h.state.roads.filter(r => r.x !== 2);
  h.api.invalidateTransitGraphs();
  assert.equal(h.api.rebuildTransitRoute(route), false);
});

test('a vehicle of the wrong type cannot be assigned to a route', () => {
  const h = makeHarness();
  const vehicle = { id: 15, type: 'taxi', x: 0, y: 0, route: [], routeIndex: 0 };
  assert.equal(h.api.assignTransitVehicle(vehicle, sampleRoute()), false);
  assert.equal(vehicle.serviceRouteId, undefined);
});

test('a disabled fleet pauses assigned vehicles and charges no operating cost', () => {
  const h = makeHarness();
  const vehicle = { id: 22, type: 'bus', x: 0, y: 0, speed: 0.5, route: [], routeIndex: 0 };
  h.state.vehicles.push(vehicle);
  const route = sampleRoute();
  h.state.transport.routes.push(route);
  h.api.dispatchTransitVehicles(route);
  const before = { x: vehicle.x, y: vehicle.y, coins: h.state.coins };
  h.state.transport.active.bus = false;
  h.api.moveTransitVehicle(vehicle, 10);
  h.api.updateTransitEconomy();
  assert.equal(vehicle.x, before.x);
  assert.equal(vehicle.y, before.y);
  assert.equal(h.state.coins, before.coins);
  assert.equal(h.state.transport.daily.bus, 0);
});

test('taxi boarding respects the smaller vehicle capacity and configured fare', () => {
  const h = makeHarness();
  const taxi = { id: 23, type: 'taxi', x: 0, y: 0, speed: 0.8, route: [], routeIndex: 0 };
  h.state.vehicles.push(taxi);
  h.state.transport.fares.taxi = 9;
  const route = { ...sampleRoute(), id: 92, type: 'taxi', waitingByStop: { 2: 20, 3: 0 } };
  h.state.transport.routes.push(route);
  h.api.dispatchTransitVehicles(route);
  assert.equal(taxi.serviceOnboard, 4);
  assert.equal(h.state.coins, 1036);
  assert.equal(route.todayPassengers, 4);
});
