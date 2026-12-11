const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const html = fs.readFileSync(path.join(__dirname, '..', 'index.html'), 'utf8');
const start = html.indexOf('// ===== MADINATY TRANSIT NETWORK: connected graph + A* routing =====');
const end = html.indexOf('// ===== END MADINATY TRANSIT NETWORK =====', start);
assert.ok(start >= 0 && end > start, 'Transit engine markers must exist in index.html');
const engine = html.slice(start, end);
const mvStart = html.indexOf('function moveVehicles(dt){');
const mvEnd = html.indexOf('function updateFarm(', mvStart);
assert.ok(mvStart >= 0 && mvEnd > mvStart, 'moveVehicles function must exist');
const movement = html.slice(mvStart, mvEnd).trim();
const placeStart = html.indexOf('function placeVehicle(', end);
const placeEnd = html.indexOf('function worldToScreen(', placeStart);
assert.ok(placeStart >= 0 && placeEnd > placeStart, 'placeVehicle function must exist');
const placement = html.slice(placeStart, placeEnd).trim();

function createHarness(roads, railways = [], vehicles = []) {
  const notices = [];
  const state = { roads: roads.map(([x, y, lanes]) => ({ x, y, ...(lanes ? { lanes } : {}) })), railways: railways.map(([x, y]) => ({ x, y })), sidewalks: [], vehicles: vehicles.map(v => ({ ...v })), buildings: [], coins: 4500, nextId: 1 };
  const sandbox = {
    GAME_CONFIG: { road: { maxCapacityLevel: 4, vehiclesPerLevel: 2, upgradeCostPerLevel: 90, maxRouteCongestion: 5, routeCongestionWeight: 0.55 }, transport: { capacity: { bus: 42, minibus: 18, tuktuk: 3, taxi: 4 }, operatingCost: { bus: 18, minibus: 12, tuktuk: 5, taxi: 10 } }, economy: { treasuryRescue: { minimumBalance: 40, grant: 260, cooldownDays: 3, repayThreshold: 500, repayRate: 0.15, maxDailyRepayment: 80, reserveAfterRepayment: 350 } } },
    state, notices,
    dist: (a, b) => Math.hypot(a.x - b.x, a.y - b.y),
    count: type => state.buildings.filter(b => b.type === type).length,
    nearRoad: (x, y, r = 2) => state.roads.some(p => Math.abs(p.x - x) + Math.abs(p.y - y) <= r),
    notify: msg => notices.push(msg),
    Math,
  };
  const api = vm.runInNewContext(`${engine}\n${placement}\n${movement}\n({transitGraph,findTransitPath,assignVehicleRoute,moveVehicles,placeVehicle,validateTransitVehicles,invalidateTransitGraphs})`, sandbox);
  return { state, api, notices };
}

function assertPathUsesExistingEdges(graph, path) {
  assert.ok(Array.isArray(path) && path.length >= 2);
  for (let i = 1; i < path.length; i++) {
    const from = graph.nodes.get(path[i - 1]);
    assert.ok(from, `missing node ${path[i - 1]}`);
    assert.ok(from.edges.some(edge => edge.key === path[i]), `non-adjacent route edge ${path[i - 1]} -> ${path[i]}`);
  }
}

test('A* finds a route only through adjacent road tiles', () => {
  const { api } = createHarness([[0, 0], [1, 0], [2, 0], [2, 1]]);
  const graph = api.transitGraph('road');
  const route = api.findTransitPath(graph, '0,0', '2,1');
  assertPathUsesExistingEdges(graph, route);
  assert.equal(route[0], '0,0');
  assert.equal(route.at(-1), '2,1');
});

test('disconnected road islands never receive a route', () => {
  const { api } = createHarness([[0, 0], [1, 0], [8, 8], [9, 8]]);
  const graph = api.transitGraph('road');
  assert.equal(api.findTransitPath(graph, '0,0', '8,8'), null);
  assert.equal(graph.components.length, 2);
});

test('diagonal road links are represented as one adjacent edge', () => {
  const { api } = createHarness([[0, 0], [1, 1], [2, 2]]);
  const graph = api.transitGraph('road');
  const route = api.findTransitPath(graph, '0,0', '2,2');
  assert.deepEqual(Array.from(route), ['0,0', '1,1', '2,2']);
  assertPathUsesExistingEdges(graph, route);
});

test('vehicles advance along their route rather than jumping to random road coordinates', () => {
  const { state, api } = createHarness([[0, 0], [1, 0], [2, 0]]);
  const vehicle = { id: 1, type: 'car', x: 0, y: 0, speed: 1, route: [], routeIndex: 0, routeRevision: -1 };
  const graph = api.transitGraph('road');
  assert.equal(api.assignVehicleRoute(vehicle, graph, '0,0'), true);
  state.vehicles.push(vehicle);
  api.moveVehicles(0.5);
  assert.ok(vehicle.x > 0 && vehicle.x < 1, `expected vehicle between first two tiles, got ${vehicle.x}`);
  assert.ok(Math.abs(vehicle.y) < 1e-9, 'vehicle must remain on the road centerline');
});

test('removing a connecting tile strands the vehicle safely instead of teleporting it', () => {
  const { state, api } = createHarness([[0, 0], [1, 0], [2, 0]]);
  const vehicle = { id: 1, type: 'car', x: 0, y: 0, speed: 1, route: [], routeIndex: 0, routeRevision: -1 };
  const graph = api.transitGraph('road');
  assert.equal(api.assignVehicleRoute(vehicle, graph, '0,0'), true);
  state.vehicles.push(vehicle);
  api.moveVehicles(0.25);
  const before = { x: vehicle.x, y: vehicle.y };
  state.roads = state.roads.filter(r => !(r.x === 1 && r.y === 0));
  api.invalidateTransitGraphs();
  api.moveVehicles(0.25);
  assert.equal(vehicle.x, before.x);
  assert.equal(vehicle.y, before.y);
  assert.equal(vehicle.stalled, true);
  assert.ok(api.validateTransitVehicles().issues.some(i => i.issue === 'isolated-node'));
});

test('rail routing uses only track-connected orthogonal neighbors', () => {
  const { api } = createHarness([], [[0, 0], [1, 0], [1, 1], [4, 4]]);
  const graph = api.transitGraph('train');
  assert.deepEqual(Array.from(api.findTransitPath(graph, '0,0', '1,1')), ['0,0', '1,0', '1,1']);
  assert.equal(api.findTransitPath(graph, '0,0', '4,4'), null);
});
test('head-on vehicles use a deterministic right-of-way instead of both freezing', () => {
  const { state, api } = createHarness([[0, 0], [1, 0], [2, 0]]);
  const first = { id: 1, type: 'car', x: 0, y: 0, speed: 1, route: ['0,0', '1,0', '2,0'], routeIndex: 1, routeRevision: 0 };
  const second = { id: 2, type: 'car', x: 1, y: 0, speed: 1, route: ['1,0', '0,0'], routeIndex: 1, routeRevision: 0 };
  state.vehicles.push(first, second);
  api.moveVehicles(0.5);
  assert.ok(first.x > 0, 'the right-of-way vehicle should keep moving');
  assert.equal(second.x, 1, 'the yielding vehicle should wait while the leader clears its tile');
  for (let i = 0; i < 5; i++) api.moveVehicles(0.5);
  assert.ok(second.x < 1, 'the yielding vehicle should resume after the shared tile clears');
});



test('vehicle placement rejects isolated roads without charging the player', () => {
  const { state, api, notices } = createHarness([[0, 0]]);
  api.placeVehicle('car', 0, 0);
  assert.equal(state.vehicles.length, 0);
  assert.equal(state.coins, 4500);
  assert.ok(notices.some(s => s.includes('معزول')));
});

test('vehicle placement succeeds on a connected road and starts with an A* route', () => {
  const { state, api } = createHarness([[0, 0], [1, 0], [2, 0]]);
  api.placeVehicle('car', 0, 0);
  assert.equal(state.vehicles.length, 1);
  assert.equal(state.coins, 4410);
  assert.ok(state.vehicles[0].route.length >= 2);
});

test('A* scales to a 40 by 40 road grid', () => {
  const tiles = [];
  for (let x = 0; x < 40; x++) for (let y = 0; y < 40; y++) tiles.push([x, y]);
  const { api } = createHarness(tiles);
  const graph = api.transitGraph('road');
  const route = api.findTransitPath(graph, '0,0', '39,39');
  assert.ok(route.length > 1);
  assertPathUsesExistingEdges(graph, route);
});


test('road graph retains legacy one-lane defaults and explicit upgrades', () => {
  const { api } = createHarness([[0, 0], [1, 0, 3]]);
  const graph = api.transitGraph('road');
  assert.equal(graph.nodes.get('0,0').lanes, 1);
  assert.equal(graph.nodes.get('1,0').lanes, 3);
});

test('A* avoids an overloaded narrow road but uses it after capacity is upgraded', () => {
  const roads = [[0,0],[1,0],[2,0],[0,1],[0,2],[1,2],[2,2],[2,1]];
  const traffic = Array.from({ length: 5 }, (_, id) => ({ id, type: 'car', x: 1, y: 0 }));
  const narrow = createHarness(roads, [], traffic);
  const narrowPath = narrow.api.findTransitPath(narrow.api.transitGraph('road'), '0,0', '2,0');
  assert.ok(narrowPath.includes('1,2'), `expected detour through lower road, got ${narrowPath}`);

  const wider = createHarness([[0,0],[1,0,4],[2,0],[0,1],[0,2],[1,2],[2,2],[2,1]], [], traffic);
  const widePath = wider.api.findTransitPath(wider.api.transitGraph('road'), '0,0', '2,0');
  assert.deepEqual(Array.from(widePath), ['0,0','1,0','2,0']);
});
