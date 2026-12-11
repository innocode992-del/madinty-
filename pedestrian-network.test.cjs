const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');
const path = require('node:path');

const html = fs.readFileSync(path.join(__dirname, '..', 'index.html'), 'utf8');
const graphStart = html.indexOf('let transitRevision=0,transitGraphSerial=0;');
const graphEnd = html.indexOf('// ===== END MADINATY TRANSIT NETWORK =====', graphStart) + '// ===== END MADINATY TRANSIT NETWORK ====='.length;
const helperStart = html.indexOf('// ===== PEDESTRIAN ROUTING HELPERS =====', graphEnd);
const helperEnd = html.indexOf('// ===== END PEDESTRIAN ROUTING HELPERS =====', helperStart);
assert.ok(graphStart >= 0 && graphEnd > graphStart && helperStart > graphEnd && helperEnd > helperStart);
const graphSource = html.slice(graphStart, graphEnd);
const helperSource = html.slice(helperStart, helperEnd);

function harness({ roads = [], sidewalks = [], buildings = [{ id: 1, type: 'house', x: 0, y: 1 }], people = [] } = {}) {
  const state = { roads, sidewalks, railways: [], vehicles: [], buildings, people, nextId: 100, coins: 1000 };
  const stableMath = Object.create(Math);
  stableMath.random = () => .99;
  const sandbox = {
    GAME_CONFIG: { road: { maxCapacityLevel: 4, vehiclesPerLevel: 2, upgradeCostPerLevel: 90, maxRouteCongestion: 5, routeCongestionWeight: 0.55 }, transport: { capacity: { bus: 42, minibus: 18, tuktuk: 3, taxi: 4 }, operatingCost: { bus: 18, minibus: 12, tuktuk: 5, taxi: 10 } }, economy: { treasuryRescue: { minimumBalance: 40, grant: 260, cooldownDays: 3, repayThreshold: 500, repayRate: 0.15, maxDailyRepayment: 80, reserveAfterRepayment: 350 } } },
    state, HT: ['house', 'villa', 'apartment', 'duplex', 'tower'],
    Math: stableMath, Map, Set, Number, String, Array, Object, Infinity,
    trafficSignalAtNode: () => null,
    trafficSignalAllows: () => true,
    window: { __mad: {} },
  };
  vm.createContext(sandbox);
  vm.runInContext(`${graphSource}\n${helperSource}`, sandbox);
  return { state, sandbox, graph: () => sandbox.transitGraph('walk') };
}

test('pedestrian graph uses sidewalks only and never falls back to vehicle roads', () => {
  const h = harness({ roads: Array.from({ length: 6 }, (_, x) => ({ x, y: 0 })) });
  assert.equal(h.graph().nodes.size, 0);
  const person = { id: 9, role: 'citizen', homeId: 1, x: 0, y: 1, speed: .5 };
  h.state.people.push(person);
  h.sandbox.movePeople(20);
  assert.deepEqual([person.x, person.y], [0, 1]);
  assert.equal(person.walkLeg, 'waiting-sidewalk');
});

test('sidewalk path connects orthogonal footpath tiles but does not cut diagonally', () => {
  const straight = harness({ sidewalks: Array.from({ length: 5 }, (_, x) => ({ x, y: 0 })) });
  const graph = straight.graph();
  assert.ok(straight.sandbox.findTransitPath(graph, '0,0', '4,0'));
  const diagonal = harness({ sidewalks: [{ x: 0, y: 0 }, { x: 1, y: 1 }] });
  assert.equal(diagonal.sandbox.findTransitPath(diagonal.graph(), '0,0', '1,1'), null);
});

test('marked crosswalk connects opposite sidewalk ends only through a crossing street', () => {
  const valid = harness({
    roads: [{ x: 1, y: 0 }, { x: 1, y: 1 }],
    sidewalks: [{ x: 0, y: 0 }, { x: 2, y: 0 }],
  });
  const graph = valid.graph();
  assert.ok(graph.crosswalks.length >= 1);
  assert.ok(graph.nodes.get('0,0').edges.some(edge => edge.key === '2,0' && edge.crosswalk));
  assert.deepEqual(Array.from(valid.sandbox.findTransitPath(graph, '0,0', '2,0')), ['0,0', '2,0']);

  const unmarked = harness({
    roads: [{ x: 1, y: 0 }],
    sidewalks: [{ x: 0, y: 0 }, { x: 2, y: 0 }],
  });
  assert.equal(unmarked.graph().crosswalks.length, 0);
  assert.equal(unmarked.sandbox.findTransitPath(unmarked.graph(), '0,0', '2,0'), null);
});

test('citizens leave their home for a reachable sidewalk route and follow its nodes', () => {
  const h = harness({
    sidewalks: Array.from({ length: 7 }, (_, x) => ({ x, y: 0 })),
    people: [{ id: 9, role: 'citizen', homeId: 1, x: 0, y: 1, speed: 1 }],
  });
  const person = h.state.people[0];
  h.sandbox.advancePedestrian(person, 1, h.graph()); // arrive home state
  h.sandbox.advancePedestrian(person, 1, h.graph()); // approach sidewalk and plan route
  assert.equal(person.walkLeg, 'outbound');
  assert.ok(person.walkRoute.length >= 3);
  for (let i = 0; i < 10; i++) h.sandbox.advancePedestrian(person, 1, h.graph());
  assert.ok(person.walkLeg === 'rest' || person.walkLeg === 'returning');
  assert.ok(person.x >= 0 && person.x <= 6);
  assert.ok(Math.abs(person.y) < .001);
});

test('citizen path is rebuilt after sidewalk changes without teleporting off-network', () => {
  const h = harness({
    sidewalks: Array.from({ length: 7 }, (_, x) => ({ x, y: 0 })),
    people: [{ id: 9, role: 'citizen', homeId: 1, x: 0, y: 1, speed: .5 }],
  });
  const person = h.state.people[0];
  h.sandbox.advancePedestrian(person, 1, h.graph());
  h.sandbox.advancePedestrian(person, 1, h.graph());
  h.sandbox.advancePedestrian(person, 1, h.graph());
  assert.equal(person.walkLeg, 'outbound');
  const before = { x: person.x, y: person.y };
  h.state.sidewalks = h.state.sidewalks.filter(tile => !(tile.x === 3 && tile.y === 0));
  h.sandbox.invalidateTransitGraphs();
  h.sandbox.advancePedestrian(person, .1, h.graph());
  assert.ok(Math.hypot(person.x - before.x, person.y - before.y) < .1);
  assert.ok(['waiting-sidewalk', 'outbound'].includes(person.walkLeg));
});
