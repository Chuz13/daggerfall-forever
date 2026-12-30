// @ts-check
// ═══════════════════════════════════════════════════════════════════
// WAYS OF TAMRIEL — WAVE 3: WILD-BOND, WILDCRAFT & NATURE DEFENSE TESTS
// ═══════════════════════════════════════════════════════════════════

import { test, beforeEach } from 'node:test';
import assert from 'node:assert/strict';

import { _resetForTests as resetPrefs, setPref } from '../../src/systems/uiPrefs.js';
import { MOBILE_TYPES } from '../../src/characters/mobile/mobileTypes.js';
import { itemFindings, lawfulItem } from '../../src/systems/item/itemLaw.js';
import { setItemFields, mintCondition } from '../../src/systems/item/itemTemplates.js';
import { COMPANION_SLOTS, companionsWithYou } from '../../src/systems/companionSlots.js';
import { restKind, restCost, restBlock, REST_KIND } from '../../src/systems/survival/rest.js';
import { applyPoisonToWeapon } from '../../src/systems/alchemy/weaponPoison.js';
import { CRISIS_EVENTS, DRUID_NATURE_EVENT_IDS, matchLivingCrisisEvent } from '../../src/systems/living/crisisRegistry.js';
import { isSparProtected } from '../../src/systems/living/sparSurrender.js';
import { buildParleyDealsSpec } from '../../src/systems/parley/parleyDialog.js';
import { calculateAttackDamage } from '../../src/combat/formulas.js';
import { herbKind } from '../../src/scenes/herbHost.js';
import { companionPageShown } from '../../src/ui/companionRoster.js';
import { resetWaysState, _ensureWaysSaveRegisteredForTests } from '../../src/systems/ways/waysStore.js';
import {
  discoverWay,
  swearWay,
  setWayRankDirect,
  setActiveSynergy,
  wayRank,
} from '../../src/systems/ways/waysCore.js';
import {
  MAX_WILD_BONDS,
  WILD_BOND_MAX_PACK_ITEMS,
  WAY_WILDBOND_WHISTLE_TAG,
  wildBondCap,
  getWildBondBeasts,
  isEligibleWildBondBeast,
  bondWildBeast,
  addItemToWildBeastPack,
  takeItemFromWildBeastPack,
  petWildBeast,
  feedWildBeast,
  renameWildBeast,
  cycleWildBeastEpithet,
  wildBondDisplayName,
  dismissWildBeast,
  triggerBeastWhistle,
  enforceWildBondCapCleanup,
  setWildBondPlayerProvider,
  buildWildBondTameSpec,
  hasActiveWildBondCampWatch,
} from '../../src/systems/ways/wildBond.js';
import { createWildBondHost, isWildBondProtectedTarget } from '../../src/scenes/ways/wildBondHost.js';
import {
  DRUID_WILDCRAFT_TEMPLATES,
  DRUID_WILDCRAFT_LIST,
  createWildcraftItem,
  wildcraftYieldMult,
  wildcraftWeaponPoisonDurationMult,
  consumeWildheartLureForTrap,
  craftWildcraftItem,
  useWildcraftItem,
  stepWildcraftRuntime,
  checkSacredGrovePlacement,
  activeSacredGroveWaystone,
  isShelteredBySacredGrove,
  forageFloraStandalone,
  gentleHarvestBonus,
  _resetWildcraftForTests,
} from '../../src/systems/ways/druidWildcraft.js';
import { arrowCraftBatchCount } from '../../src/systems/ways/rangerArrows.js';
import { trapCraftBatchCount, RANGER_TRAP_TEMPLATES } from '../../src/systems/ways/rangerTraps.js';
import {
  createDruidNatureHost,
  isNatureDefensePixelSafe,
  checkCursedBeastCeasefire,
  buildWhisperOfWildsNoticeCard,
} from '../../src/scenes/ways/druidNatureHost.js';
import { createWaysHost } from '../../src/scenes/ways/waysHost.js';

function makePlayer(level = 20) {
  return {
    isPlayer: true,
    level,
    health: 100,
    maxHealth: 100,
    magicka: 100,
    maxMagicka: 100,
    fatigue: 6400,
    maxFatigue: 6400,
    stats: { strength: 60, intelligence: 70, willpower: 70, agility: 60, endurance: 60, personality: 60, speed: 60, luck: 50 },
    skills: new Array(35).fill(70),
    customSkills: {},
    items: [],
    spells: [],
  };
}

function makeBeastFoe(mobileType = MOBILE_TYPES.GrizzlyBear, extra = {}) {
  return {
    id: `foe_${mobileType}`,
    mobileType,
    dead: false,
    _gone: false,
    entity: {
      name: mobileType === MOBILE_TYPES.Spriggan ? 'Spriggan' : 'Grizzly Bear',
      level: 5,
      health: 60,
      maxHealth: 60,
      mobileType,
      careerIndex: mobileType,
    },
    ai: { isHostile: false, feet: [2, 0, 2] },
    ...extra,
  };
}

beforeEach(() => {
  resetPrefs();
  _ensureWaysSaveRegisteredForTests();
  resetWaysState();
  _resetWildcraftForTests();
});

test('W3-WB1: Wild-Bond operates strictly outside COMPANION_SLOTS (3), caps at 2 (Druid IV / Wyrd-Warden), and registers Beast Whistle', () => {
  const player = makePlayer(20);
  discoverWay('druid', { silent: true });
  swearWay('druid', { entity: player });
  setWayRankDirect('druid', 1, { entity: player });
  assert.equal(wildBondCap(), 1);
  assert.equal(COMPANION_SLOTS, 3);
  assert.equal(companionsWithYou(), 0);

  const b1 = bondWildBeast(makeBeastFoe(MOBILE_TYPES.GrizzlyBear), player, { calmed: true });
  assert.equal(b1.ok, true);
  assert.equal(getWildBondBeasts().length, 1);
  assert.equal(companionsWithYou(), 0, 'Wild-Bond never consumes COMPANION_SLOTS');
  assert.ok(player.spells.some((s) => s?.tag === WAY_WILDBOND_WHISTLE_TAG), 'Beast Whistle innate added');

  // Cap 1 blocks 2nd beast until Druid IV or Wyrd-Warden synergy
  const b2Blocked = bondWildBeast(makeBeastFoe(MOBILE_TYPES.SabertoothTiger), player, { calmed: true });
  assert.equal(b2Blocked.ok, false);

  // Unlock Wyrd-Warden synergy (Druid + Ranger) -> raises cap to MAX_WILD_BONDS = 2!
  discoverWay('ranger', { silent: true });
  swearWay('ranger', { entity: player });
  setActiveSynergy('wyrd_warden', { entity: player });
  assert.equal(wildBondCap(), MAX_WILD_BONDS);

  const b2 = bondWildBeast(makeBeastFoe(MOBILE_TYPES.SabertoothTiger), player, { calmed: true });
  assert.equal(b2.ok, true);
  assert.equal(getWildBondBeasts().length, 2);

  // Beast Whistle recalls beasts without needing any new keybind
  const wh = triggerBeastWhistle(player);
  assert.equal(wh.ok, true);
  assert.equal(wh.called, 2);
});

test('W3-WB2: Partial Druid-OFF preserves Ranger 1st beast untouched and strips equipSlot on rescued items', () => {
  const player = makePlayer(20);
  discoverWay('ranger', { silent: true });
  swearWay('ranger', { entity: player });
  discoverWay('druid', { silent: true });
  swearWay('druid', { entity: player });
  setWayRankDirect('druid', 4, { entity: player });

  const bearRes = bondWildBeast(makeBeastFoe(MOBILE_TYPES.GrizzlyBear), player, { calmed: true });
  const sprigRes = bondWildBeast(makeBeastFoe(MOBILE_TYPES.Spriggan), player, { calmed: true });
  assert.equal(bearRes.ok, true);
  assert.equal(sprigRes.ok, true);

  // Place item with stale equipSlot in Spriggan's pack + test 12-item cap
  const carried = mintCondition(setItemFields({ group: 'Weapons', templateIndex: 118, weightInKg: 3, value: 100 }));
  carried.equipSlot = 17;
  assert.equal(addItemToWildBeastPack(sprigRes.beast.id, carried).ok, true);
  assert.equal('equipSlot' in carried, false, 'addItemToWildBeastPack strips equipSlot');
  // Re-stamp stale equipSlot to verify rescue also strips it
  carried.equipSlot = 17;

  // Register player provider (as wildBondHost does at runtime) so live pref toggle-OFF rescues items!
  setWildBondPlayerProvider(() => player);
  try {
    // Toggle Druid OFF while Ranger remains ON -> auto-triggers scoped cleanup via addPrefListener!
    setPref('dffWayDruid', false);
    assert.equal(getWildBondBeasts().length, 1);
    assert.equal(getWildBondBeasts()[0].id, bearRes.beast.id, 'Ranger 1st beast preserved untouched');
    const rescued = player.items.find((it) => it.templateIndex === 118);
    assert.ok(rescued, 'item rescued to player pack automatically on Druid toggle-OFF');
    assert.equal('equipSlot' in rescued, false, 'equipSlot stripped on rescue');
    // Re-running enforceWildBondCapCleanup is idempotent and keeps Ranger beast untouched
    const idemp = enforceWildBondCapCleanup('druid', player);
    assert.equal(idemp.evicted.length, 0);
    assert.equal(getWildBondBeasts().length, 1);
  } finally {
    setWildBondPlayerProvider(null);
  }
});

test('W3-WB3: Pack cap <= 12, Pet/Feed (#760)/Rename/Trust >= 80 epithets, Camp Watch -50%, Parley ON & OFF ChoiceWindow', () => {
  const player = makePlayer(20);
  discoverWay('druid', { silent: true });
  swearWay('druid', { entity: player });

  // Parley OFF native ChoiceWindow taming spec works cleanly
  setPref('dffParley', false);
  const foe = makeBeastFoe(MOBILE_TYPES.GrizzlyBear);
  const offSpec = buildWildBondTameSpec({ foe, playerEntity: player, calmed: true });
  assert.ok(offSpec.options.some((o) => o.code === '1'), 'Parley-OFF ChoiceWindow offers Bond option');
  offSpec.options[0].action();
  assert.equal(getWildBondBeasts().length, 1);
  const beast = getWildBondBeasts()[0];

  // Camp Watch halves rough rest encounter rolls (HARD_RULES.roughRest.encounters = 2 -> 1)
  assert.equal(hasActiveWildBondCampWatch(), true);
  const baseCost = restCost(REST_KIND.Rough, undefined, { bivouac: false, wildBondGuard: false, sacredGrove: false });
  const cost = restCost(REST_KIND.Rough, undefined, { bivouac: false, wildBondGuard: true, sacredGrove: false });
  assert.equal(cost.encounters, baseCost.encounters * 0.5, 'Wild-Bond Camp Watch halves rest ambush chance');

  // Pack cap <= 12 + takeItem strips equipSlot
  for (let i = 0; i < WILD_BOND_MAX_PACK_ITEMS; i++) {
    const it = mintCondition(setItemFields({ group: 'MiscItems', templateIndex: 760, stackCount: 1, weightInKg: 0.25, value: 28 }));
    assert.equal(addItemToWildBeastPack(beast.id, it).ok, true);
  }
  const over = addItemToWildBeastPack(beast.id, { templateIndex: 760 });
  assert.equal(over.ok, false);
  const taken = takeItemFromWildBeastPack(beast.id, 0, player);
  assert.ok(taken && !('equipSlot' in taken));

  // Feed #760 Living Poultice + Pet -> Trust >= 80 unlocks epithet + Rename works
  const poultice = createWildcraftItem(760, 2, { ensureArt: false });
  player.items.push(poultice);
  beast.health = 10;
  const fed = feedWildBeast(beast.id, player);
  assert.equal(fed.ok, true);
  assert.ok(beast.health > 10);
  petWildBeast(beast.id, 100);
  petWildBeast(beast.id, 200);
  petWildBeast(beast.id, 300);
  assert.ok(beast.trust >= 80);
  renameWildBeast(beast.id, 'Bramble');
  assert.match(wildBondDisplayName(beast), /^Bramble /);
  const cyc = cycleWildBeastEpithet(beast.id);
  assert.equal(cyc?.ok, true);

  // Dismiss returns all remaining pack items safely
  const dis = dismissWildBeast(beast.id, player);
  assert.equal(dis.ok, true);
  assert.equal(dis.returnedCount, WILD_BOND_MAX_PACK_ITEMS - 1);

  // Parley ON exposes Wild-Bond right inside buildParleyDealsSpec
  setPref('dffParley', true);
  const onSpec = buildParleyDealsSpec({
    foe: makeBeastFoe(MOBILE_TYPES.GrizzlyBear),
    playerEntity: player,
    state: {},
  });
  assert.ok(onSpec.options.some((o) => /Wild Companion/i.test(o.label)), 'Parley ON deals menu includes Wild-Bond option');
});

test('W3-WB4: Frontier v2 allied roadside post NPCs & Cursed Beast ceasefire are strictly protected from Wild-Bond targeting/taming', () => {
  const roadsideWatchman = {
    mobileType: MOBILE_TYPES.GrizzlyBear,
    allied: true,
    hostile: false,
    crimeOnAssault: true,
    _frontierMeta: { siteKey: 'roadside_10_10' },
    entity: { name: 'Waystation Watchman', level: 5 },
    ai: { isHostile: false },
  };
  assert.equal(isEligibleWildBondBeast(roadsideWatchman), false);
  assert.equal(isWildBondProtectedTarget(roadsideWatchman), true);

  const cursedAlpha = makeBeastFoe(MOBILE_TYPES.GrizzlyBear, {
    _isCursedBeastAlpha: true,
    _cursedBeastCeasefire: true,
  });
  assert.equal(isWildBondProtectedTarget(cursedAlpha), true, 'Wild-Bond never finishes off Cursed Alpha during 5s cease-fire');

  const host = createWildBondHost({ isOnline: () => false });
  assert.deepEqual(host.bodies(), []);
  host.dispose();
});

test('W3-WC1: Wildcraft #760..#764 itemLaw clean, wildcraftYieldMult 1.5x, #761->#788 lure, #764 +20% weaponPoison, 1.3s channel', () => {
  const player = makePlayer(20);
  discoverWay('druid', { silent: true });
  swearWay('druid', { entity: player });
  setWayRankDirect('druid', 2, { entity: player });

  for (const def of DRUID_WILDCRAFT_LIST) {
    const it = createWildcraftItem(def.index, 2, { ensureArt: false });
    assert.ok(it);
    assert.deepEqual(itemFindings(it), []);
    assert.equal(lawfulItem(it), true);
  }

  // Broad Botanical Families crafting spending directly from canonical offlineProfessions Stores (p1:9 { own, bought })!
  const mockStores = { 'p1:9': { material: 'p1:9', own: 2, bought: 0 } };
  const crafted = craftWildcraftItem(760, player, { stores: mockStores });
  assert.equal(crafted.ok, true);
  assert.equal(mockStores['p1:9'], undefined, 'Spent canonical p1:9 { own, bought } directly from offlineProfessions Stores');

  // Regression: furniture indices (219..252) must NEVER count as herbs; real PlantIngredients1/2 (8..32) craft cleanly!
  player.items.push(mintCondition(setItemFields({ group: 'Furniture', templateIndex: 220, stackCount: 5, weightInKg: 20, value: 50 })));
  const blockedFurn = craftWildcraftItem(760, player);
  assert.equal(blockedFurn.ok, false, 'Furniture #220 is never accepted as an herb');
  player.items.push(mintCondition(setItemFields({ group: 'PlantIngredients1', templateIndex: 9, name: 'Green Leaves', stackCount: 2, weightInKg: 0.1, value: 10 })));
  const fromPack = craftWildcraftItem(760, player);
  assert.equal(fromPack.ok, true, 'Canonical PlantIngredients1 #9 Green Leaves crafts Living Poultice');

  // #764 Wyrd Pitch -> 1.5x yield on #772/#773/#774/#789 + +20% weaponPoison duration
  player.items.push(createWildcraftItem(DRUID_WILDCRAFT_TEMPLATES.wyrdPitchResin, 2, { ensureArt: false }));
  assert.equal(wildcraftYieldMult(player, 772), 1.5);
  assert.equal(wildcraftYieldMult(player, 789), 1.5);
  assert.equal(wildcraftYieldMult(player, 770), 1.0, 'non-resin arrow stays 1.0x');
  assert.equal(arrowCraftBatchCount(772, 20, player), 30);
  assert.equal(trapCraftBatchCount(RANGER_TRAP_TEMPLATES.frostVenomSnare, 2, player), 3);
  assert.equal(wildcraftWeaponPoisonDurationMult(player), 1.2);

  const sword = mintCondition(setItemFields({ group: 'Weapons', templateIndex: 118, weightInKg: 3, value: 100 }));
  const poisonBottle = { alch: { kind: 'poison', name: 'Viper', durationS: 50, effects: [] } };
  assert.equal(applyPoisonToWeapon(sword, poisonBottle, { entity: player }), true);
  assert.equal(sword.alchPoison.remainingS, 60, '+20% weaponPoison duration from #764');

  // #761 Wildheart Lure empowers #788 Hunter's Lure
  player.items.push(createWildcraftItem(DRUID_WILDCRAFT_TEMPLATES.wildheartLure, 1, { ensureArt: false }));
  assert.equal(consumeWildheartLureForTrap(player, { consume: true }), true);
  assert.equal(consumeWildheartLureForTrap(player, { consume: false }), false);

  // Tactical 1.3s combat channel for #760 when tactical consumables ON
  setPref('tacticalConsumables', true);
  const poultice = createWildcraftItem(760, 1, { ensureArt: false });
  player.items.push(poultice);
  player.health = 50;
  const ch = useWildcraftItem(poultice, player, { inCombat: true });
  assert.equal(ch.ok, true);
  assert.equal(ch.kind, 'channeling');
  assert.equal(ch.durationS, 1.3);
  stepWildcraftRuntime(1.35, { entity: player, paused: false });
  stepWildcraftRuntime(2.0, { entity: player, paused: false });
  assert.ok(player.health > 50, 'Living Poultice HoT restores health after 1.3s channel');
});

test('W3-WC2: #762 Sacred Grove enforces Frontier v2 & water guards, shelters rest (-75% ambush, C&C camp), and Forage Flora works without Professions', () => {
  const player = makePlayer(20);
  discoverWay('druid', { silent: true });
  swearWay('druid', { entity: player });
  setWayRankDirect('druid', 2, { entity: player });

  // Blocked in Frontier v2 stronghold / roadside post / combat / water
  assert.equal(checkSacredGrovePlacement({ pixel: { frontierStronghold: { siteKey: 'sh1' } } }).ok, false);
  assert.equal(checkSacredGrovePlacement({ pixel: { frontierSite: { id: 'rp1' } } }).ok, false);
  assert.equal(checkSacredGrovePlacement({ inCombat: true }).ok, false);
  assert.equal(checkSacredGrovePlacement({ onWater: true }).ok, false);

  // Plant on clean wild dry ground -> sets Waystone, adoptLight, C&C camp, -75% rest ambush
  const seed = createWildcraftItem(762, 1, { ensureArt: false });
  player.items.push(seed);
  const planted = useWildcraftItem(seed, player, { px: 100, py: 100, region: 17, pos: [10, 1, 10], nowMin: 1000 });
  assert.equal(planted.ok, true);
  assert.ok(activeSacredGroveWaystone(1050));
  assert.equal(isShelteredBySacredGrove({ px: 100, py: 100, nowMin: 1050 }), true);
  assert.equal(restKind({ sacredGrove: true }), REST_KIND.Camp);
  assert.equal(restBlock({ noWildSleep: true, sacredGrove: true }), null);
  const baseRough = restCost(REST_KIND.Rough, undefined, { bivouac: false, wildBondGuard: false, sacredGrove: false });
  const gCost = restCost(REST_KIND.Rough, undefined, { sacredGrove: true });
  assert.equal(gCost.stiffHours, 0);
  assert.equal(gCost.encounters, baseRough.encounters * 0.25, 'Sacred Grove cuts rest ambushes by 75%');

  // Standalone Forage Flora works without Professions (1/px/day + Sickle #1602 bonus + Gentle Harvest)
  setPref('offlineProfessions', false);
  const f1 = forageFloraStandalone(player, { px: 42, py: 42, day: 10, climate: 231, rng: () => 0.2 });
  assert.equal(f1.ok, true);
  assert.ok(f1.count >= 2);
  assert.ok(f1.templateIndex >= 8 && f1.templateIndex <= 32, 'Forage Flora mints real PlantIngredients1/2 (8..32), never furniture');
  assert.ok(f1.items[0].group === 'PlantIngredients1' || f1.items[0].group === 'PlantIngredients2');
  const fDup = forageFloraStandalone(player, { px: 42, py: 42, day: 10, climate: 231, rng: () => 0.2 });
  assert.equal(fDup.ok, false, 'capped at 1 forage per pixel per day');
  const gh = gentleHarvestBonus(player, 9);
  assert.equal(gh.active, true);
  assert.equal(gh.bonusCount, 1);
  assert.equal(gh.ignoreRainWet, true);

  // Regression: herbKind.answered matches gatherHost.js (d, toast, { hauled, entity }) and grants +1 bonus herb
  const beforeLen = player.items.length;
  const hk = herbKind({ book: { track: () => ({ rank: 10, specs: {} }) } });
  hk.answered({ material: 'p1:10' }, () => {}, { hauled: true, entity: player });
  assert.ok(player.items.length > beforeLen || player.items.some((it) => it.templateIndex === 10), 'herbKind.answered grants Gentle Harvest bonus herb via gatherHost signature');

  // Regression: #764 Wyrd Pitch claw coating procs venom on unarmed Druid claw hits via registerPlayerStrikeListener
  const resin = createWildcraftItem(DRUID_WILDCRAFT_TEMPLATES.wyrdPitchResin, 1, { ensureArt: false });
  player.items.push(resin);
  useWildcraftItem(resin, player, { inCombat: false });
  const targetFoe = { isPlayer: false, name: 'Bandit', level: 5, health: 80, maxHealth: 80, minMetalToHit: -1, armorValues: new Array(7).fill(0), stats: { strength: 40, agility: 40, speed: 40, endurance: 40, luck: 40 }, skills: new Array(35).fill(20), activeEffects: [] };
  const strikeDmg = calculateAttackDamage(player, targetFoe, { weapon: null, rolls: () => 0.01, toHitMod: 100 });
  assert.ok(strikeDmg > 0);
  assert.ok(targetFoe.health < 80, `Wyrd Pitch claw venom applied bonus poison damage (foe HP ${targetFoe.health} < 80)`);
});

test('W3-ND1: All 4 Nature Defense events in CRISIS_EVENTS, 5s Cursed Beast cease-fire, Frontier v2 avoidance & Notice Board lead', () => {
  assert.equal(DRUID_NATURE_EVENT_IDS.length, 4);
  for (const id of DRUID_NATURE_EVENT_IDS) {
    const evt = CRISIS_EVENTS.find((e) => e.id === id);
    assert.ok(evt, `${id} present in CRISIS_EVENTS`);
    assert.equal(typeof evt.getFactionNames, 'function', `${id} has canonical getFactionNames`);
    assert.equal(typeof evt.getChoices, 'function', `${id} has canonical getChoices`);
    assert.ok(evt.getChoices('A', 'B').length >= 3, `${id} offers >=3 choices`);
    assert.ok(evt.regionFlags.every((f) => Number.isInteger(f)), `${id} regionFlags are valid REGION_FLAGS integers`);
  }

  // Frontier v2 stronghold / roadside post / ocean strictly excluded
  assert.equal(isNatureDefensePixelSafe({ px: 100, py: 100, pixel: { frontierStronghold: { siteKey: 's1' } } }), false);
  assert.equal(isNatureDefensePixelSafe({ px: 100, py: 100, pixel: { frontierSite: { id: 'p1' } } }), false);
  assert.equal(isNatureDefensePixelSafe({ px: 100, py: 100, isOcean: true }), false);

  // 5s sparSurrender cease-fire triggers below 35% HP and detaches allies
  const alpha = makeBeastFoe(MOBILE_TYPES.GrizzlyBear, {
    _isCursedBeastAlpha: true,
    entity: { name: 'Tormented Alpha', health: 20, maxHealth: 100, activeEffects: [] },
    ai: { isHostile: true, target: { isPlayer: true }, moving: true },
  });
  const ally = { ai: { target: alpha, secondaryTarget: alpha } };
  const triggered = checkCursedBeastCeasefire(alpha, 10_000, { foes: [ally] });
  assert.equal(triggered, true);
  assert.equal(alpha._cursedBeastCeasefire, true);
  assert.equal(isSparProtected(alpha), true, 'uses sparSurrender protection window');
  assert.equal(ally.ai.target, null, 'allies detached so they never finish off the beast');
  assert.equal(checkCursedBeastCeasefire(alpha, 16_000), false, 'cease-fire expires after 5s');

  // Standalone Nature Defense host + Notice Board *Whisper of the Wilds* card
  const player = makePlayer(20);
  discoverWay('druid', { silent: true });
  swearWay('druid', { entity: player });
  const nh = createDruidNatureHost({ playerEntity: () => player, isOnline: () => false });
  const site = nh.ensureSectorSite({ px: 100, py: 100, region: 17, pos: [5, 0, 5], force: true });
  assert.ok(site);
  const card = buildWhisperOfWildsNoticeCard(17);
  assert.ok(card && card.key === 'ways_druid_whisper');
  assert.equal(nh.resolveSite(site.id, player), true);
  nh.dispose();
});

test('W3-FACADE: waysHost integrates druidHost, wildBondHost, druidNatureHost, and innate spell tags cleanly', () => {
  const player = makePlayer(20);
  discoverWay('druid', { silent: true });
  swearWay('druid', { entity: player });
  setWayRankDirect('druid', 3, { entity: player });

  const host = createWaysHost({
    playerEntity: () => player,
    playerPos: () => new Float32Array([0, 0, 0]),
    isOnline: () => false,
  });
  assert.ok(host.druidHost);
  assert.ok(host.wildBondHost);
  assert.ok(host.druidNatureHost);
  assert.equal(host.tryTriggerInnateSpell({ tag: 'way_druid_form_wolf' }), true);
  assert.equal(host.tryTriggerInnateSpell({ tag: 'non_ways_spell' }), false);
  host.onSceneReset();
  host.dispose();
  assert.equal(wayRank('druid'), 3);
});

test('W3-REG-TOGGLE: crisisRegistry & companionRoster honor live Druid/Ways OFF toggles cleanly', () => {
  const player = makePlayer(20);
  discoverWay('druid', { silent: true });
  swearWay('druid', { entity: player });

  // Companion Roster hides dormant Wild-Bond companions when Ways is toggled OFF
  const bRes = bondWildBeast(makeBeastFoe(MOBILE_TYPES.GrizzlyBear), player, { calmed: true });
  assert.equal(bRes.ok, true);
  assert.equal(companionPageShown(), true);
  setPref('dffWays', false);
  assert.equal(companionPageShown(), false, 'Wild-Bond hidden from companion roster when Ways is OFF');

  // crisisRegistry.matchLivingCrisisEvent never selects druidNature events when dffWayDruidNatureEvents is OFF
  setPref('dffWays', true);
  setPref('dffWayDruidNatureEvents', false);
  const fakeCond = [];
  fakeCond[17] = { flags: new Array(26).fill(true) };
  for (let i = 0; i < 60; i++) {
    const picked = matchLivingCrisisEvent({ regionIndex: 17, locationType: 13, playerEntity: { regionConditions: fakeCond }, rng: () => (i % 10) / 10 });
    assert.equal(Boolean(picked?.druidNature), false, 'matchLivingCrisisEvent skips druidNature events when toggle OFF');
  }
});

test('W3-POLISH #8a, #9a & Audit: Kneeling Cursed Beast Cleanse/Bond, #762 Seed Consume, #761 Lure Calming, profBook Wildcraft, and #763 C&C-OFF Tonic', async () => {
  const { buildCursedBeastInteractSpec } = await import('../../src/scenes/ways/druidNatureHost.js');
  const { consumeSacredGroveSeed, useWildcraftItem, createWildcraftItem } = await import('../../src/systems/ways/druidWildcraft.js');
  const { waysEntityFold } = await import('../../src/systems/ways/waysFolds.js');
  const { activeWayHudChips } = await import('../../src/systems/ways/waysCore.js');
  const { bestiaryRecord } = await import('../../src/systems/bestiary/bestiaryStore.js');
  const { getWayEntry, getWayData } = await import('../../src/systems/ways/waysStore.js');

  setPref('dffWays', true);
  setPref('dffWayDruid', true);
  setPref('dffWayDruidWildbond', true);
  setPref('dffWayDruidHerbalism', true);
  setPref('dffWayDruidNatureEvents', true);

  const player = makePlayer(15);
  discoverWay('druid', { silent: true });
  swearWay('druid', { entity: player });
  setWayRankDirect('druid', 2, { entity: player });

  // 1. #8a Kneeling Cursed Alpha-Beast Cleanse & Free consumes 1x #760 Living Poultice, grants herb + Bestiary +2 + Kynareth rep + Druid harmony/deeds
  const poultice = createWildcraftItem(760, 2, { ensureArt: false });
  player.items.push(poultice);
  const cursedAlpha = makeBeastFoe(MOBILE_TYPES.GrizzlyBear);
  cursedAlpha._isCursedBeastAlpha = true;
  cursedAlpha._cursedBeastCeasefire = true;
  let resolvedInfo = null;
  const spec = buildCursedBeastInteractSpec({
    foe: cursedAlpha,
    playerEntity: player,
    regionIndex: 17,
    onResolved: (info) => { resolvedInfo = info; },
    rng: () => 0.1,
  });
  assert.equal(spec.options.length, 3, 'Cleanse, Wild-Bond, and Leave options offered');
  spec.options[0].action();
  assert.equal(resolvedInfo?.outcome, 'cleansed', 'Cleanse resolves event peacefully');
  assert.equal(cursedAlpha._cursedBeastCleansed, true, 'Cleanse marks foe._cursedBeastCleansed so LT resolveCursedBeastCeasefire never double-awards');
  assert.equal(poultice.stackCount, 1, 'Consumed 1x #760 Living Poultice');
  assert.ok((player.factionRep?.[35] ?? 0) >= 6, 'Granted Kynareth rep');
  assert.ok((bestiaryRecord(player, MOBILE_TYPES.GrizzlyBear)?.s ?? 0) >= 2, 'Granted +2 Bestiary study');
  assert.equal(getWayEntry('druid').harmony, 10, 'Shifted Druid harmony upward once (+10, no double-award)');
  assert.equal(getWayData('druid')?.natureDeeds, 1, 'Incremented natureDeeds exactly once');

  // 2. #8a Bond as Wild Companion directly from kneeling Cursed Beast choice
  const cursedAlpha2 = makeBeastFoe(MOBILE_TYPES.SabertoothTiger);
  cursedAlpha2._isCursedBeastAlpha = true;
  cursedAlpha2._cursedBeastCeasefire = true;
  let bondedOut = null;
  const spec2 = buildCursedBeastInteractSpec({
    foe: cursedAlpha2,
    playerEntity: player,
    regionIndex: 17,
    onBonded: (_f, b) => { bondedOut = b; },
  });
  const bondOpt = spec2.options.find((o) => o.code === '2');
  assert.ok(bondOpt, 'Wild-Bond option available when slot free');
  bondOpt.action();
  assert.ok(bondedOut, 'Kneeling Cursed Beast bonded directly as Wild Companion');

  // 3. #9a consumeSacredGroveSeed deducts 1x #762 Sacred Grove Seed cleanly
  const seed = createWildcraftItem(762, 2, { ensureArt: false });
  player.items.push(seed);
  assert.equal(consumeSacredGroveSeed(player, 1), true);
  assert.equal(seed.stackCount, 1);
  assert.equal(consumeSacredGroveSeed(player, 1), true);
  assert.equal(player.items.some((it) => it.templateIndex === 762), false);

  // 4. Parley-OFF #761 Wildheart Lure calms nearby hostile beast & consumes 1x #761
  const lure = createWildcraftItem(761, 1, { ensureArt: false });
  player.items.push(lure);
  const hostileWolf = makeBeastFoe(MOBILE_TYPES.GrizzlyBear);
  hostileWolf.ai.isHostile = true;
  hostileWolf.ai.feet = [5, 0, 0];
  const lureRes = useWildcraftItem(lure, player, { pos: [0, 0, 0], foes: [hostileWolf], nowMs: 1000 });
  assert.equal(lureRes.ok, true);
  assert.equal(lureRes.consumed, true, '#761 Wildheart Lure consumed when calming nearby beast');
  assert.equal(hostileWolf.ai.isHostile, false, 'Nearby hostile beast calmed by #761');
  assert.ok(hostileWolf._wildheartCalmUntil > 1000);
  assert.equal(player.items.some((it) => it.templateIndex === 761), false);

  // 5. Wildcraft crafting via waysHost reads & spends directly from profBook Stores
  player.items = []; // isolate profBook Stores spend from herbs granted in step 1
  const fakeProfBook = { state: { stores: { 'p1:9': { own: 3, bought: 0 } } } };
  const host = createWaysHost({
    playerEntity: () => player,
    playerPos: () => [0, 0, 0],
    profBook: () => fakeProfBook,
  });
  const craftRes = host.craftWildcraft(760, { free: false });
  assert.equal(craftRes.ok, true, 'Wildcraft crafts directly from offlineProfessions profBook Stores');
  assert.equal(fakeProfBook.state.stores['p1:9'].own, 1, 'Spent 2 leaf herbs from profBook Stores');
  host.dispose();

  // 6. #763 Hearthbloom Steep C&C-OFF tonic grants +15 disease resist & active-only HUD chip
  const steep = createWildcraftItem(763, 1, { ensureArt: false });
  player.items.push(steep);
  const steepRes = useWildcraftItem(steep, player, { survivalEnabled: false });
  assert.equal(steepRes.ok, true);
  assert.equal(steepRes.ccApplied, false);
  const fold = waysEntityFold(player);
  assert.ok((fold.resist.disease ?? 0) >= 15, 'Hearthbloom C&C-OFF tonic grants +15 disease resist');
  assert.ok(activeWayHudChips(player).some((c) => c.id === 'ways:hearthbloom'), 'Hearthbloom C&C-OFF tonic emits active HUD chip');
});
