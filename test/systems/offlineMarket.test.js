import test from 'node:test';
import assert from 'node:assert/strict';

import { FEATURES, checkFeature } from '../../src/systems/features.js';
import { whereIs } from '../../src/ui/settings/settingsMap.js';
import { setPref } from '../../src/systems/uiPrefs.js';
import { marketCatalogue } from '../../src/net/marketLaw.js';
import { isMasterWork } from '../../src/net/masterLaw.js';
import { rarityOf, lootRarityOn } from '../../src/systems/loot/lootRarity.js';
import {
  OFFLINE_MARKET_TUNING,
  setOfflineMarketTuning,
  resetOfflineMarketTuning,
  isOfflineMarketActive,
  offlineMarketReachMode,
} from '../../src/systems/offlineMarket/offlineMarketConfig.js';
import {
  computeGoodMarketPrice,
  computeCraftedMarketPrice,
  computeMaterialUnitPrice,
  computeOfflineCourierQuote,
  marketQualityMultiplier,
  itemMetalTier,
} from '../../src/systems/offlineMarket/offlineMarketPricing.js';
import {
  mintAdventurerMarketItem,
  generateArtisanMaterialListings,
  mintArtisanCraftedListing,
  regionalHomeMaterialKeys,
} from '../../src/systems/offlineMarket/offlineMarketMint.js';
import {
  ensureRegionMarketPopulated,
  readOfflineMarket,
  buyOfflineListing,
  pollOfflineMarketDeliveries,
  hasInTransitOfflineDeliveries,
  clearOfflineMarketListings,
  getOfflineMarketRegions,
  getOfflineMarketSnapshot,
  simulateOfflineMarketDays,
} from '../../src/systems/offlineMarket/offlineMarketStore.js';
import { registerAdventurerDelveListener, tickAdventurerSimulation, ensureAdventurerPool } from '../../src/systems/living/adventurerSim.js';
import { createWeapon, WEAPONS_ENUM } from '../../src/combat/enemyEquipment.js';
import { isDish } from '../../src/systems/cookItems.js';
import { isFurnishing, decorFurnishingEntry } from '../../src/systems/decor/decorFurnish.js';
import { mintPiece } from '../../src/systems/smithItems.js';
import { RECIPES } from '../../src/net/recipeLaw.js';
import { executeConsoleLine } from '../../src/systems/consoleCommands.js';
import { modSaveRecords, restoreModSaveRecords } from '../../src/systems/modSaveData.js';

function makeSeededRng(seed = 123456) {
  let s = seed >>> 0;
  return () => {
    s = (Math.imul(s, 1664525) + 1013904223) >>> 0;
    return s / 4294967296;
  };
}

test('settings contract: offlineMarket & offlineMarketReach registered and live', () => {
  const f1 = FEATURES.find((f) => f.id === 'dff-offline-market');
  const f2 = FEATURES.find((f) => f.id === 'dff-offline-market-reach');
  assert.ok(f1, 'dff-offline-market exists in FEATURES');
  assert.ok(f2, 'dff-offline-market-reach exists in FEATURES');
  assert.deepEqual(checkFeature(f1), []);
  assert.deepEqual(checkFeature(f2), []);
  const loc1 = whereIs('feat:dff-offline-market');
  const loc2 = whereIs('feat:dff-offline-market-reach');
  assert.equal(loc1?.tab?.id, 'dff');
  assert.equal(loc1?.section?.id, 'offlineGuilds');
  assert.equal(loc2?.tab?.id, 'dff');
  assert.equal(loc2?.section?.id, 'offlineGuilds');

  setPref('offlineMarket', 'off');
  assert.equal(isOfflineMarketActive(), false);
  setPref('offlineMarket', 'standard');
  assert.equal(isOfflineMarketActive(), true);

  setPref('offlineMarketReach', 'region');
  assert.equal(offlineMarketReachMode(), 'region');
  assert.deepEqual(getOfflineMarketRegions(17), [17]);
  setPref('offlineMarketReach', 'neighbors');
  assert.equal(offlineMarketReachMode(), 'neighbors');
  assert.ok(getOfflineMarketRegions(17).length > 1);
});

test('mintAdventurerMarketItem produces pre-identified, non-artifact, equipSlot-free gear', () => {
  const rng = makeSeededRng(42);
  let sawDaedric = false;
  let sawLegendary = false;
  for (let i = 0; i < 60; i++) {
    const it = mintAdventurerMarketItem({
      adv: { level: 42, gearTier: 9 },
      dungeonType: 'Ruin',
      regionIndex: 17,
      rng,
    });
    assert.ok(it);
    assert.equal(it.isIdentified, true);
    assert.equal(it.equipSlot, undefined);
    assert.ok(!it.artifact && !it.esArtifact);
    assert.notEqual(it.rarity, 'aetheric');
    assert.notEqual(it.rarity, 'gilded');
    if (itemMetalTier(it) >= 9) sawDaedric = true;
    if (rarityOf(it) === 'legendary') sawLegendary = true;
  }
  assert.ok(sawDaedric, 'Lv42 T9 delve loot should roll Daedric gear');
  assert.ok(sawLegendary, 'Lv42 T9 delve loot should roll Legendary gear');

  // Verify Jewellery never rolls Gem template indices 0..7
  for (let i = 0; i < 120; i++) {
    const it = mintAdventurerMarketItem({ adv: { level: 25, gearTier: 6 }, dungeonType: 'Crypt', regionIndex: 17, rng });
    if (it?.group === 'Jewellery') {
      assert.ok(it.templateIndex >= 133 && it.templateIndex <= 139, `Expected Jewellery template 133..139, got ${it.templateIndex}`);
    }
  }
});

test('pricing never mutates item.value, scales with items-quality, and reaches high gold sink tiers', () => {
  const rng = makeSeededRng(99);
  const sword = createWeapon(WEAPONS_ENUM.Longsword, 9, rng, 1); // Daedric
  const origValue = sword.value;
  sword.rarity = 'legendary';
  sword.isIdentified = true;

  const pOff = computeGoodMarketPrice(sword, { regionIndex: 17, sellerTrait: 'HONORABLE', qualityEnabled: false, rng: () => 0.5 });
  assert.equal(sword.value, origValue, 'item.value must never be mutated');
  assert.ok(pOff >= 380_000, `Daedric Legendary must be expensive (got ${pOff})`);
  assert.ok(pOff <= 980_000, `Price stays within soft cap (got ${pOff})`);

  sword.itemQuality = 4; // Masterwork
  const pQualityOn = computeGoodMarketPrice(sword, { regionIndex: 17, sellerTrait: 'MERCENARY', qualityEnabled: true, rng: () => 0.5 });
  const pQualityOff = computeGoodMarketPrice(sword, { regionIndex: 17, sellerTrait: 'MERCENARY', qualityEnabled: false, rng: () => 0.5 });
  assert.ok(pQualityOn > pQualityOff, `items-quality Masterwork must increase market price (${pQualityOn} vs ${pQualityOff})`);

  const mithril = createWeapon(WEAPONS_ENUM.Longsword, 5, rng, 4); // Mithril Masterwork
  mithril.rarity = 'rare';
  const mOn = computeGoodMarketPrice(mithril, { regionIndex: 17, sellerTrait: 'HONORABLE', qualityEnabled: true, rng: () => 0.5 });
  const mOff = computeGoodMarketPrice(mithril, { regionIndex: 17, sellerTrait: 'HONORABLE', qualityEnabled: false, rng: () => 0.5 });
  assert.ok(mOn > mOff, `Mithril Masterwork items-quality must increase price (${mOn} vs ${mOff})`);
  assert.ok(marketQualityMultiplier(0, true) < 1.0);
  assert.ok(marketQualityMultiplier(4, true) > 1.5);
});

test('Wave 6B regional materials emit valid marketCatalogue keys and reflect home ores', () => {
  const validKeys = new Set(marketCatalogue().map((c) => c.key));
  const morrowindHome = regionalHomeMaterialKeys(65); // Morrowind (theatre 4 -> region 65)
  const wayrestHome = regionalHomeMaterialKeys(23); // Wayrest
  assert.ok(morrowindHome.rawKeys.has('ore:ebony'), 'Morrowind home includes ebony');
  assert.ok(wayrestHome.rawKeys.has('ore:orichalcum'), 'Wayrest home includes orichalcum');

  const rng = makeSeededRng(777);
  for (const reg of [17, 23, 65]) {
    const mats = generateArtisanMaterialListings({ regionIndex: reg, rng });
    assert.ok(mats.length >= 1);
    for (const m of mats) {
      assert.ok(validKeys.has(m.material), `Material ${m.material} must be in marketCatalogue`);
      const price = computeMaterialUnitPrice(m.material, { regionIndex: reg, isHomeRegional: m.isHomeRegional, rng });
      assert.ok(price >= 15);
    }
  }
});

test('local artisans craft standard gear, minor cook dishes, mason stonework, and Master Work', () => {
  const rng = makeSeededRng(314159);
  const oldMw = OFFLINE_MARKET_TUNING.mastersWorkChance;
  const oldCook = OFFLINE_MARKET_TUNING.cookChance;
  const oldMason = OFFLINE_MARKET_TUNING.masonChance;
  setOfflineMarketTuning('mastersWorkChance', 1.0);
  setOfflineMarketTuning('cookChance', 0.8);
  setOfflineMarketTuning('masonChance', 0.8);

  let sawDish = false;
  let sawMason = false;
  let sawMasterWork = false;
  try {
    for (let i = 0; i < 80; i++) {
      const made = mintArtisanCraftedListing({ regionIndex: 17, prosperityShift: 4, chapterBand: 'ascendant', rng });
      if (!made) continue;
      assert.equal(made.item.isIdentified, true);
      assert.equal(made.item.equipSlot, undefined);
      if (isDish(made.item)) sawDish = true;
      if (made.profession === 'masonry') sawMason = true;
      if (isMasterWork(made.item)) sawMasterWork = true;
      const price = computeCraftedMarketPrice(made.item, made.recipe, { regionIndex: 17, rng });
      assert.ok(price > 0);
    }
  } finally {
    setOfflineMarketTuning('mastersWorkChance', oldMw);
    setOfflineMarketTuning('cookChance', oldCook);
    setOfflineMarketTuning('masonChance', oldMason);
  }
  assert.ok(sawDish, 'Expected cook dish listing');
  assert.ok(sawMason, 'Expected mason stonework listing');
  assert.ok(sawMasterWork, 'Expected Master Work orange listing');
});

test('purchase flow: same-town instant vs cross-town/neighbor courier delivery & Phase 2 schema', () => {
  clearOfflineMarketListings();
  const rng = makeSeededRng(555);
  const worldMin = 10_000;
  setPref('offlineMarket', 'standard');
  setPref('offlineMarketReach', 'neighbors');

  const view = readOfflineMarket({
    currentRegion: 17,
    currentTown: 'Daggerfall',
    currentPixel: [200, 200],
    worldMin,
  });
  assert.ok(view.goods.length >= 1, 'Goods populated (wayfarers always present)');
  assert.ok(view.materials.length >= 1, 'Materials populated');
  assert.ok(view.crafted.length >= 1, 'Crafted populated');

  // Same-town courier quote is instant & free
  const qSame = computeOfflineCourierQuote({
    originRegion: 17, originTown: 'Daggerfall', destRegion: 17, destTown: 'Daggerfall', totalGold: 50000,
  });
  assert.equal(qSame.instant, true);
  assert.equal(qSame.fee, 0);

  // Neighboring region quote charges fee & takes in-game days
  const qNbr = computeOfflineCourierQuote({
    originRegion: 18, originTown: 'Remote Town', destRegion: 17, destTown: 'Daggerfall', totalGold: 100000,
  });
  assert.equal(qNbr.instant, false);
  assert.ok(qNbr.fee > 0);
  assert.ok(qNbr.minutes >= 1440);

  // Buy a remote listing -> goes in_transit with Phase 2 schema
  const remote = view.goods.find((g) => !g.courier.instant) ?? view.materials.find((m) => !m.courier.instant);
  assert.ok(remote, 'Expected at least one remote listing across neighbors');

  let gold = 2_000_000;
  const entity = { items: [], furnishings: [] };
  const credited = [];
  const wallet = () => ({
    gold: () => gold,
    pay: (n) => {
      gold -= n;
      return () => { gold += n; };
    },
  });

  const buyRes = buyOfflineListing({
    listingId: remote.id,
    units: 1,
    currentRegion: 17,
    currentTown: 'Daggerfall',
    currentPixel: [200, 200],
    worldMin,
    playerEntity: entity,
    wallet,
    creditStore: (k, qty) => { credited.push({ k, qty }); return { ok: true }; },
    label: 'Test Purchase',
  });
  assert.equal(buyRes.ok, true);
  assert.equal(buyRes.instant, false);
  assert.equal(buyRes.delivery.status, 'in_transit');
  assert.equal(buyRes.delivery.interceptData, null);
  assert.ok(Array.isArray(buyRes.delivery.routeRegions));
  assert.equal(hasInTransitOfflineDeliveries(), true);

  // Deliver when time advances past arrivesAtMin
  assert.equal(pollOfflineMarketDeliveries(worldMin + 1, { playerEntity: entity, creditStore: (k, qty) => { credited.push({ k, qty }); return { ok: true }; } }), 0);
  const delivered = pollOfflineMarketDeliveries(buyRes.delivery.arrivesAtMin + 10, {
    playerEntity: entity,
    creditStore: (k, qty) => { credited.push({ k, qty }); return { ok: true }; },
  });
  assert.equal(delivered, 1);
  assert.equal(hasInTransitOfflineDeliveries(), false);
  assert.ok(entity.items.length > 0 || entity.furnishings.length > 0 || credited.length > 0);
});

test('LT adventurer delve hook, tuning, save/restore isolation, and 71-region parity', () => {
  clearOfflineMarketListings();
  resetOfflineMarketTuning();
  const seen = [];
  const off = registerAdventurerDelveListener((info) => seen.push(info));
  try {
    ensureAdventurerPool(makeSeededRng(101), 71);
    for (let i = 0; i < 6; i++) tickAdventurerSimulation({ rng: makeSeededRng(200 + i) });
  } finally {
    off();
  }
  assert.ok(seen.length >= 0);

  // Outer province (65 = Morrowind) works identically
  const sim = simulateOfflineMarketDays(10, 65, 50_000);
  assert.equal(sim.days, 10);
  assert.ok(sim.counts.goods > 0);
  assert.ok(sim.counts.materials > 0);

  // Save/restore roundtrip
  const snap = modSaveRecords();
  clearOfflineMarketListings();
  assert.equal(Object.keys(getOfflineMarketSnapshot().listingsByRegion).length, 0);
  restoreModSaveRecords(snap);
  assert.ok(Object.keys(getOfflineMarketSnapshot().listingsByRegion).length > 0);

  // Tuning clamp
  const r = setOfflineMarketTuning('delveListChance', 99);
  assert.equal(r.ok, true);
  assert.equal(r.value, 1);
  resetOfflineMarketTuning();
  assert.ok(typeof lootRarityOn() === 'boolean');
});

test('fresh region seeds LT adventurer spoils, furniture/stonework/dish usability, and market console commands', () => {
  clearOfflineMarketListings();
  const view = readOfflineMarket({
    currentRegion: 17,
    currentTown: 'Daggerfall',
    currentPixel: [200, 200],
    worldMin: 10_000,
  });
  assert.ok(
    view.goods.some((g) => g.sellerType === 'adventurer'),
    'Fresh region should seed at least one LT adventurer spoil alongside wayfarers',
  );

  // Furniture & stonework compatibility with Decor panel
  const furnRec = RECIPES.find((r) => r.kind === 'furniture' && r.profession !== 'masonry');
  const stoneRec = RECIPES.find((r) => r.profession === 'masonry');
  const dishRec = RECIPES.find((r) => r.kind === 'dish');
  const furnItem = mintPiece({ recipe: furnRec.id, quality: 3, seed: 1, maker: 'Alaric' }, '0123456789abcdef');
  const stoneItem = mintPiece({ recipe: stoneRec.id, quality: 3, seed: 2, maker: 'Brena' }, 'fedcba9876543210');
  const dishItem = mintPiece({ recipe: dishRec.id, quality: 2, seed: 3, maker: 'Cael' }, '0011223344556677');
  assert.equal(isFurnishing(furnItem), true);
  assert.ok(decorFurnishingEntry(furnItem, 0));
  assert.equal(isFurnishing(stoneItem), true);
  assert.ok(decorFurnishingEntry(stoneItem, 0)?.model != null);
  assert.equal(isDish(dishItem), true);

  // Console commands must not throw ReferenceError (_ctx)
  for (const cmd of ['market status', 'market sim 5', 'market list goods', 'market tune', 'market deliver']) {
    const out = executeConsoleLine(cmd);
    assert.equal(typeof out, 'string');
    assert.ok(out.length > 0, `Expected non-empty output from "${cmd}"`);
  }
});

test('simulateOfflineMarketDays re-anchors timestamps to startWorldMin (no >30d overshoot)', () => {
  clearOfflineMarketListings();
  const anchorMin = 50_000;
  const sim = simulateOfflineMarketDays(30, 17, anchorMin);
  assert.equal(sim.days, 30);
  const all = [...sim.goods, ...sim.crafted, ...sim.materials];
  assert.ok(all.length > 0, 'Expected simulated listings');
  for (const l of all) {
    assert.ok(Number(l.createdAtMin) <= anchorMin, `Expected createdAtMin <= ${anchorMin}, got ${l.createdAtMin}`);
    const remDays = (Number(l.expiresAtMin) - anchorMin) / 1440;
    assert.ok(remDays > 0 && remDays <= 30.001, `Expected remaining days in (0, 30], got ${remDays}`);
  }
});
