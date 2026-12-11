/* Central balancing settings for the Madinaty simulation.
   Values here are intentionally plain data so they can be tuned without editing game logic. */
window.MADINATY_CONFIG = Object.freeze({
  road: Object.freeze({
    maxCapacityLevel: 4,
    vehiclesPerLevel: 2,
    upgradeCostPerLevel: 90,
    maxRouteCongestion: 5,
    routeCongestionWeight: 0.55
  }),
  transport: Object.freeze({
    capacity: Object.freeze({ bus: 42, minibus: 18, tuktuk: 3, taxi: 4 }),
    operatingCost: Object.freeze({ bus: 18, minibus: 12, tuktuk: 5, taxi: 10 })
  }),
  farming: Object.freeze({
    waterRoadRange: 13,
    plotBaseYield: 2,
    workerYieldDivisor: 3,
    maxWorkerYieldBonus: 2,
    growthPerWorker: 0.12,
    maxWorkerGrowthBonus: 1.5,
    cropGrowthTime: Object.freeze({ wheat: 34, corn: 40, rice: 46, vegetable: 30 })
  }),
  fishing: Object.freeze({
    initialCageStock: 18,
    maximumCageStock: 50,
    regenerationPerSecond: 0.14,
    catchPerTrip: 6,
    boatSpeed: 0.82,
    boatPurchaseCost: 220,
    fishermanHireCost: 35
  }),
  livestock: Object.freeze({
    initialHerdCount: 3,
    baseCapacity: 6,
    capacityPerLevel: 2,
    feedPerAnimalDivisor: 4,
    healthGainWhenFed: 7,
    healthLossWhenHungry: 14,
    reproductionDays: 3,
    purchaseCount: 3,
    cowPurchaseCost: 105,
    sheepPurchaseCost: 85
  }),
  services: Object.freeze({
    emergencyStaffHireCost: 35,
    firstIncidentDelayDays: 3,
    incidentIntervalDays: 4,
    emergencyUnitCost: Object.freeze({ police: 190, fire: 280, ambulance: 240 })
  }),
  economy: Object.freeze({
    treasuryRescue: Object.freeze({
      minimumBalance: 40,
      grant: 260,
      cooldownDays: 3,
      repayThreshold: 500,
      repayRate: 0.15,
      maxDailyRepayment: 80,
      reserveAfterRepayment: 350
    })
  })
});
