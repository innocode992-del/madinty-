const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const html = fs.readFileSync(path.join(__dirname, '..', 'index.html'), 'utf8');
const start = html.indexOf('// ===== MUNICIPAL TREASURY RELIEF: recoverable aid instead of a soft-lock =====');
const end = html.indexOf('// ===== END MUNICIPAL TREASURY RELIEF =====', start);
assert.ok(start >= 0 && end > start);
const source = html.slice(start, end);

function harness({ coins = 0, day = 1, population = 10, relief = null } = {}) {
  const state = { coins, day, population, treasuryRelief: relief };
  const messages = [];
  const sandbox = {
    GAME_CONFIG: { road: { maxCapacityLevel: 4, vehiclesPerLevel: 2, upgradeCostPerLevel: 90, maxRouteCongestion: 5, routeCongestionWeight: 0.55 }, transport: { capacity: { bus: 42, minibus: 18, tuktuk: 3, taxi: 4 }, operatingCost: { bus: 18, minibus: 12, tuktuk: 5, taxi: 10 } }, economy: { treasuryRescue: { minimumBalance: 40, grant: 260, cooldownDays: 3, repayThreshold: 500, repayRate: 0.15, maxDailyRepayment: 80, reserveAfterRepayment: 350 } } }, state, window: {}, Number, Math, dayTick() { state.day++; }, updateInfo() {}, notify: message => messages.push(message), updateStats() {}, save() {} };
  vm.createContext(sandbox);
  vm.runInContext(source, sandbox);
  return { state, messages, api: sandbox.window.__mad.economy, tick: () => sandbox.dayTick() };
}

test('empty municipal treasury grants recoverable aid instead of leaving the city stuck', () => {
  const h = harness();
  const result = h.api.treasuryRelief();
  assert.equal(result.action, 'grant');
  assert.equal(h.state.coins, 260);
  assert.equal(h.state.treasuryRelief.debt, 260);
  assert.equal(h.state.treasuryRelief.grants, 1);
  assert.ok(h.messages[0].includes('صندوق إنقاذ البلدية'));
});

test('relief grants respect the cooldown and do not repeat every simulation tick', () => {
  const h = harness({ coins: 0, day: 2, relief: { lastGrantDay: 1, grants: 1, debt: 260 } });
  assert.equal(h.api.treasuryRelief().action, 'none');
  h.state.day = 4;
  assert.equal(h.api.treasuryRelief().action, 'grant');
  assert.equal(h.state.treasuryRelief.grants, 2);
});

test('the relief debt is repaid gradually only while preserving a treasury reserve', () => {
  const h = harness({ coins: 900, relief: { debt: 500 } });
  const result = h.api.treasuryRelief();
  assert.equal(result.action, 'repay');
  assert.equal(result.amount, 80);
  assert.equal(h.state.coins, 820);
  assert.equal(h.state.treasuryRelief.debt, 420);
});

test('cities without residents do not receive treasury relief', () => {
  const h = harness({ coins: 0, population: 0 });
  assert.equal(h.api.treasuryRelief().action, 'none');
  assert.equal(h.state.coins, 0);
});


test('daily simulation tick automatically invokes the treasury relief mechanism', () => {
  const h = harness({ coins: 0, day: 1, population: 8 });
  h.tick();
  assert.equal(h.state.day, 2);
  assert.equal(h.state.coins, 260);
  assert.equal(h.state.treasuryRelief.debt, 260);
});
