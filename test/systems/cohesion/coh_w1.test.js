// @ts-check
// COH-W1a: Foundation, Save-Safety & Offline Hygiene regression contracts.
import { test, afterEach } from 'node:test';
import assert from 'node:assert/strict';

import {
  registerModSaveData,
  modSaveRecords,
  restoreModSaveRecords,
  newGameModSaveRecords,
  setInstalledModCheck,
  _resetModSaveData,
} from '../../../src/systems/modSaveData.js';
import { getPref, setPref, _resetForTests as resetPrefs } from '../../../src/systems/uiPrefs.js';
import { FEATURES } from '../../../src/systems/features.js';
import {
  tileStates,
  classicSegment,
  featuresAllOff,
  featuresRestore,
  FEATURES_RESTORE_PREF,
} from '../../../src/ui/enhanced/enhancedMenu.js';
import {
  NecroConfig,
  SOCIAL_LAW_MODES,
  isNecroActive,
  resetNecroConfig,
} from '../../../src/systems/necromancy/necroConfig.js';
import {
  HAMMERFELL_REGIONS,
  checkSettlementInfraction,
  hasOpenNecroViolation,
} from '../../../src/systems/necromancy/cityLaw.js';
import { CRIMES } from '../../../src/systems/crimes.js';
import { applyLichdom, isAnyLich } from '../../../src/systems/necromancy/lichdomStatus.js';
import { lichdomTabShown } from '../../../src/ui/lichdomPane.js';
import { applySpell } from '../../../src/systems/effects.js';
import {
  LivingTamrielConfig,
  PRESENCE,
  enableLivingBountyScaling,
  isLivingBountyScalingEnabled,
  resetLivingConfig,
} from '../../../src/systems/living/livingConfig.js';

afterEach(() => {
  _resetModSaveData();
  resetPrefs();
  resetNecroConfig();
  resetLivingConfig();
  enableLivingBountyScaling(false);
});

test('COH-W1a: modSaveData preserves dormant records only for installed-but-disabled mods and excludes external keys', () => {
  const installed = new Set(['disabled-installed-mod', 'late-mod']);
  setInstalledModCheck((id) => installed.has(id));

  let activeState = { hp: 10 };
  registerModSaveData('active-mod', {
    newSaveData: () => ({ hp: 0 }),
    getSaveData: () => activeState,
    restoreSaveData: (r) => { activeState = r ?? { hp: 0 }; },
  });

  restoreModSaveRecords({
    'active-mod': { hp: 42 },
    'disabled-installed-mod': { flag: 'kept' },
    'late-mod': { stage: 3 },
    'uninstalled-mod': { junk: true },
    'horse-cart-and-cargo': { hcc: true },
    miniDungeons: { md: true },
  });

  const saved = modSaveRecords();
  assert.deepEqual(saved['active-mod'], { hp: 42 });
  assert.deepEqual(saved['disabled-installed-mod'], { flag: 'kept' });
  assert.deepEqual(saved['late-mod'], { stage: 3 });
  assert.equal(saved['uninstalled-mod'], undefined, 'uninstalled mod data is dropped');
  assert.equal(saved['horse-cart-and-cargo'], undefined, 'external HCC key excluded');
  assert.equal(saved.miniDungeons, undefined, 'external miniDungeons key excluded');

  // Late hydration pops dormant payload into newly registered handler
  let lateRestored = null;
  registerModSaveData('late-mod', {
    newSaveData: () => ({ stage: 0 }),
    getSaveData: () => lateRestored,
    restoreSaveData: (r) => { lateRestored = r; },
  });
  assert.deepEqual(lateRestored, { stage: 3 });

  // Replace-not-merge across loads
  restoreModSaveRecords({ 'active-mod': { hp: 9 } });
  assert.equal(modSaveRecords()['disabled-installed-mod'], undefined, 'subsequent load replaces dormant map');

  // newGame clears dormant map
  restoreModSaveRecords({ 'disabled-installed-mod': { flag: 'again' } });
  newGameModSaveRecords();
  assert.equal(modSaveRecords()['disabled-installed-mod'], undefined, 'newGame clears dormant records');
});

test('COH-W1a: enhancedMenu All Off / Restore uses canonical values and falls back to legacy labels', () => {
  const risk = FEATURES.find((f) => f.id === 'regional-risk-zones');
  const hero = FEATURES.find((f) => f.id === 'hero-threat-scaling');
  assert.ok(risk && hero);
  assert.equal(classicSegment(risk, tileStates(risk)), 0);
  assert.equal(classicSegment(hero, tileStates(hero)), 0);

  setPref('blood-gore', 'heavy');
  const blood = FEATURES.find((f) => f.id === 'blood');
  assert.ok(blood);
  const stBefore = tileStates(blood);
  assert.ok(Array.isArray(stBefore.values), 'tileStates exposes canonical values');
  featuresAllOff([blood]);
  assert.equal(getPref(FEATURES_RESTORE_PREF).blood, 'heavy');
  featuresRestore([blood]);
  assert.equal(getPref('blood-gore'), 'heavy');

  // Legacy localized/display label backup still restores
  setPref('blood-gore', 'light');
  setPref(FEATURES_RESTORE_PREF, { blood: 'Heavy' });
  const restored = featuresRestore([blood]);
  assert.equal(restored, 1);
  assert.equal(getPref('blood-gore'), 'heavy');
});

test('COH-W1a: isNecroActive gates cityLaw while existing Lich keeps lichdomTabShown', () => {
  const ent = {
    level: 25,
    health: 300,
    maxHealth: 300,
    magicka: 300,
    maxMagicka: 300,
    activeEffects: [],
    spells: [],
    items: [],
    stats: { intelligence: 100, willpower: 100, personality: 50 },
    crimeCommitted: CRIMES.None,
  };
  assert.ok(applyLichdom(ent, { nowMinutes: 500 }));
  assert.equal(isAnyLich(ent), true);

  setPref('necroEnabled', false);
  assert.equal(isNecroActive(), false);
  assert.equal(hasOpenNecroViolation(ent, { isInsideSettlement: true }), false);
  assert.equal(lichdomTabShown(ent), true, 'existing Lich retains status tab when necro disabled');
  assert.equal(lichdomTabShown({ booksRead: [585] }), false, 'non-Lich hides tab when necro disabled');
});

test('COH-W1a: hostMagic readySpell blocks tagged necro spells (Dark Flight, Finger of Death, Mass Animate Dead) when necroEnabled=false', async () => {
  const { createPlayerMagic } = await import('../../../src/scenes/hostMagic.js');
  const { necroLevitateSpell, fingerOfDeathSpell, massAnimateDeadSpell } = await import('../../../src/systems/necromancy/necromanticSpells.js');
  const said = [];
  const player = { isPlayer: true, level: 20, health: 200, maxHealth: 200, magicka: 200, maxMagicka: 200, activeEffects: [], stats: { intelligence: 80, willpower: 80 } };
  const engine = createPlayerMagic({
    playerEntity: player,
    say: (msg) => said.push(msg),
    renderer: {},
    audio: null,
    collider: {},
    playerSinks: {},
    surfacePlayer: () => {},
    foes: () => [],
    foeSinks: () => ({}),
    absorbCtx: () => ({ inside: false, day: true }),
  });

  setPref('necroEnabled', false);
  for (const sp of [necroLevitateSpell(), fingerOfDeathSpell(), massAnimateDeadSpell()]) {
    assert.equal(engine.readySpell(sp), false, `${sp.name} must be refused when necroEnabled=false`);
    assert.equal(player.magicka, 200, `${sp.name} must not spend SP`);
  }
  assert.equal(said.length, 3);
});

test('COH-W1a: cityLaw covers Hammerfell/Ephesus and MILD mode is non-lethal', () => {
  assert.ok(HAMMERFELL_REGIONS.has('Hammerfell'));
  assert.ok(HAMMERFELL_REGIONS.has('Ephesus'));
  assert.equal(HAMMERFELL_REGIONS.has('Ephes'), false);

  const ent = {
    level: 25,
    activeEffects: [],
    spells: [],
    items: [],
    stats: { intelligence: 100, willpower: 100, personality: 50 },
    crimeCommitted: CRIMES.None,
  };
  assert.ok(applyLichdom(ent, { nowMinutes: 500 }));

  NecroConfig.socialLaw = SOCIAL_LAW_MODES.MILD;
  const mildRes = checkSettlementInfraction(ent, { isInsideSettlement: true, regionName: 'Hammerfell' });
  assert.equal(mildRes.infraction, true);
  assert.equal(mildRes.crime, CRIMES.Vagrancy);
  assert.equal(mildRes.isHostile, false);

  ent.crimeCommitted = CRIMES.None;
  NecroConfig.socialLaw = SOCIAL_LAW_MODES.HARDCORE;
  const hardRes = checkSettlementInfraction(ent, { isInsideSettlement: true, regionName: 'Ephesus' });
  assert.equal(hardRes.infraction, true);
  assert.equal(hardRes.crime, CRIMES.High_Treason);
  assert.equal(hardRes.isHostile, true);
});

test('COH-W1a: effects.js gates Chronomancy (57..62) and Conjuration (63..66) by runtime prefs', () => {
  const caster = { entity: { isPlayer: true, level: 10, activeEffects: [], stats: {} } };
  const target = { isPlayer: true, level: 10, activeEffects: [], stats: {} };

  setPref('dffChronomancy', false);
  const chronoSpell = {
    name: 'Test Haste',
    rangeType: 0,
    element: 4,
    effects: [{ type: 57, subType: 255, durationBase: 5, durationPlus: 0, durationPerLevel: 1, magnitudeBaseMin: 10, magnitudeBaseMax: 10, magnitudePlusMin: 0, magnitudePlusMax: 0, magnitudePerLevel: 1 }],
  };
  const chronoOut = applySpell(chronoSpell, caster, target, {});
  assert.equal(chronoOut.continuous, 0);
  assert.equal(target.activeEffects.some((a) => a.kind === 'chronoHaste'), false);

  setPref('dffConjuration', false);
  const conjSpell = {
    name: 'Test Bound',
    rangeType: 0,
    element: 4,
    effects: [{ type: 64, subType: 1, durationBase: 5, durationPlus: 0, durationPerLevel: 1 }],
  };
  const conjOut = applySpell(conjSpell, caster, target, {});
  assert.equal(conjOut.conjureBoundWeapons, undefined);
});

test('COH-W1a: livingConfig keeps uninitialized default false and recovers after OFF->ON via setPref', () => {
  assert.equal(isLivingBountyScalingEnabled(), false, 'default remains false until director initializes');
  enableLivingBountyScaling(true);
  assert.equal(isLivingBountyScalingEnabled(), true);
  LivingTamrielConfig.bounties = PRESENCE.OFF;
  assert.equal(isLivingBountyScalingEnabled(), false);
  setPref('livingBounties', PRESENCE.MID);
  assert.equal(isLivingBountyScalingEnabled(), true, 're-enabling via setPref restores scaling');
});

test('COH-W1b: itemQualityOf isolates items-quality from DFO crafted item.quality and migrates all 4 containers losslessly', async () => {
  const { itemQualityOf } = await import('../../../src/systems/mods/modDataSync.js');
  const { setItemFields } = await import('../../../src/systems/item/itemTemplates.js');
  const { savedItemLists, repairItemLists } = await import('../../../src/systems/save/save.js');

  assert.equal(itemQualityOf({ itemQuality: 3 }), 3);
  assert.equal(itemQualityOf({ quality: 4, provenance: 'p_123' }), null, 'crafted item.quality ignored by items-quality');

  const crafted = setItemFields({ group: 'Weapons', templateIndex: 120, material: 1, quality: 4, provenance: 'p_123' });
  assert.equal(crafted.quality, 4);
  assert.equal(crafted.itemQuality, undefined, 'setItemFields does not stamp itemQuality on crafted items');

  const makeLegacy = (q, extra = {}) => ({ group: 'Weapons', templateIndex: 120, material: 1, quality: q, value: 100, ...extra });
  const snap = {
    items: [makeLegacy(0), makeLegacy(1), makeLegacy(4)],
    wagonItems: [],
    bagItems: [],
    furnishings: [],
    otherItems: [],
    dragonKeep: { bags: [makeLegacy(2)] },
    modData: {
      offlineHomes: { homes: [{ mapId: 1, buildingKey: 2, chests: { c1: [makeLegacy(3)] } }] },
      offlineMarket: {
        listingsByRegion: { 17: [{ id: 'l1', item: makeLegacy(4) }] },
        deliveries: [{ id: 'd1', item: makeLegacy(0) }],
      },
      miniDungeons: [{ id: 'md1', containers: [{ id: 'k1', items: [makeLegacy(4, { provenance: 'p_keep' })] }] }],
    },
  };

  const lists = savedItemLists(snap, snap);
  repairItemLists(lists);
  // Idempotent second pass
  repairItemLists(lists);

  // q=0, 1, 4 without provenance migrate cleanly & delete quality
  assert.equal(snap.items[0].itemQuality, 0);
  assert.equal(snap.items[0].quality, undefined);
  assert.equal(snap.items[1].itemQuality, 1);
  assert.equal(snap.items[1].quality, undefined);
  assert.equal(snap.items[2].itemQuality, 4);
  assert.equal(snap.items[2].quality, undefined);

  // q=2, 3 without provenance preserve BOTH fields losslessly
  assert.equal(snap.dragonKeep.bags[0].itemQuality, 2);
  assert.equal(snap.dragonKeep.bags[0].quality, 2);
  assert.equal(snap.modData.offlineHomes.homes[0].chests.c1[0].itemQuality, 3);
  assert.equal(snap.modData.offlineHomes.homes[0].chests.c1[0].quality, 3);

  // offlineMarket listing & delivery covered
  assert.equal(snap.modData.offlineMarket.listingsByRegion[17][0].item.itemQuality, 4);
  assert.equal(snap.modData.offlineMarket.listingsByRegion[17][0].item.quality, undefined);
  assert.equal(snap.modData.offlineMarket.deliveries[0].item.itemQuality, 0);
  assert.equal(snap.modData.offlineMarket.deliveries[0].item.quality, undefined);

  // miniDungeons crafted item keeps quality: 4 and never gets itemQuality
  assert.equal(snap.modData.miniDungeons[0].containers[0].items[0].quality, 4);
  assert.equal(snap.modData.miniDungeons[0].containers[0].items[0].itemQuality, undefined);
});
