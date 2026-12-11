const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const root = path.join(__dirname, '..');
const configSource = fs.readFileSync(path.join(root, 'game-config.js'), 'utf8');
const html = fs.readFileSync(path.join(root, 'index.html'), 'utf8');

function loadConfig() {
  const window = {};
  vm.runInNewContext(configSource, { window, Object });
  return window.MADINATY_CONFIG;
}

test('central config exposes immutable road, transport and rescue settings', () => {
  const config = loadConfig();
  assert.equal(config.road.maxCapacityLevel, 4);
  assert.equal(config.road.vehiclesPerLevel, 2);
  assert.equal(config.transport.capacity.bus, 42);
  assert.equal(config.transport.capacity.minibus, 18);
  assert.equal(config.transport.operatingCost.tuktuk, 5);
  assert.equal(config.economy.treasuryRescue.grant, 260);
  assert.equal(config.farming.waterRoadRange, 13);
  assert.equal(config.fishing.regenerationPerSecond, 0.14);
  assert.equal(config.fishing.catchPerTrip, 6);
  assert.equal(config.livestock.reproductionDays, 3);
  assert.equal(config.services.emergencyUnitCost.fire, 280);
  assert.equal(Object.isFrozen(config), true);
  assert.equal(Object.isFrozen(config.road), true);
  assert.equal(Object.isFrozen(config.transport.capacity), true);
  assert.equal(Object.isFrozen(config.farming.cropGrowthTime), true);
  assert.equal(Object.isFrozen(config.livestock), true);
  assert.equal(Object.isFrozen(config.services.emergencyUnitCost), true);
});

test('game loads game-config.js before the main inline simulation script', () => {
  const externalConfig = html.indexOf('<script src="game-config.js"></script>');
  const firstInlineScript = html.indexOf('<script>', externalConfig);
  assert.ok(externalConfig >= 0, 'external central config script must be present');
  assert.ok(firstInlineScript > externalConfig, 'main inline game script must follow config');
  assert.match(html.slice(firstInlineScript, firstInlineScript + 260), /const GAME_CONFIG=window\.MADINATY_CONFIG/);
});

test('simulation logic reads tunable config values instead of duplicating key road and fleet numbers', () => {
  assert.match(html, /GAME_CONFIG\.road\.maxCapacityLevel/);
  assert.match(html, /GAME_CONFIG\.road\.upgradeCostPerLevel/);
  assert.match(html, /GAME_CONFIG\.road\.routeCongestionWeight/);
  assert.match(html, /GAME_CONFIG\.transport\.capacity/);
  assert.match(html, /GAME_CONFIG\.transport\.operatingCost/);
  assert.match(html, /GAME_CONFIG\.economy\.treasuryRescue/);
  assert.match(html, /fishingTuning\.regenerationPerSecond/);
  assert.match(html, /tuning\.healthGainWhenFed/);
  assert.match(html, /FARMING_TUNING\.plotBaseYield/);
  assert.match(html, /emergencyTuning\.emergencyUnitCost/);
});
