// @ts-check
import '../modsOff.js';
import { test, beforeEach } from 'node:test';
import assert from 'node:assert/strict';

import {
  ALCHEMY_APPARATUS,
  APPARATUS_TEMPLATE_IDS,
  APPRENTICE_APPARATUS_IDS,
  JOURNEYMAN_APPARATUS_IDS,
  MASTER_APPARATUS_IDS,
  GRANDMASTER_APPARATUS_IDS,
  SECRET_MASTER_APPARATUS_IDS,
  createApparatus,
  isAlchemyApparatus,
  isMortarApparatus,
  carriedApparatusByKind,
  resolveActiveApparatus,
  apparatusCardLines,
} from '../../src/systems/alchemy/alchemyApparatus.js';
import { ALCHEMY_ART_ARCHIVE, apparatusArtOf } from '../../src/systems/alchemy/alchemyArt.js';
import { evaluateSkyrimMix } from '../../src/systems/alchemy/alchemyEngine.js';
import { resetAlchemyKnowledge, foundApparatusIds, noteApparatusFind } from '../../src/systems/alchemy/alchemyStore.js';
import { itemFindings } from '../../src/systems/item/itemLaw.js';
import { useItem } from '../../src/systems/useItem.js';
import { mwCatalogItemRecord } from '../../src/formats/morrowind/mwItemCatalog.js';
import { stockShopShelf, stockGuildMagicItems, shopBuysItem } from '../../src/systems/shopStock.js';
import { BUILDING_TYPES } from '../../src/world/buildingNames.js';
import {
  exchangeSecretMasterApparatus,
  SECRET_MASTER_EMBERS,
  SECRET_MASTER_STARGLASS,
  _resetOfflineBrokerForTests,
} from '../../src/systems/sigil/offlineBroker.js';
import { sigilStone } from '../../src/systems/gate/gateSpoils.js';
import { starglass } from '../../src/systems/starfall/starglass.js';
import { setPref, _resetForTests } from '../../src/systems/uiPrefs.js';
import { FEATURES, checkFeature } from '../../src/systems/features.js';
import { whereIs } from '../../src/ui/settings/settingsMap.js';
import { executeConsoleCommand } from '../../src/systems/consoleCommands.js';
import { playerEntity } from '../../src/characters/playerEntity.js';
import { DUNGEON_TYPES } from '../../src/formats/mapsFile.js';
import { rollOfflinePreApotheosisSpoils } from '../../src/systems/offlineRelicLoot.js';
import { generateMiniDungeonContainerLoot } from '../../src/systems/miniDungeons/miniDungeonLoot.js';
import { VANILLA_INGREDIENT_EFFECTS } from '../../src/systems/alchemy/alchemyIngredients.js';
import { alchemyEffectById } from '../../src/systems/alchemy/alchemyEffects.js';

function findPairWithEffect(targetEffectId) {
  const ids = Object.keys(VANILLA_INGREDIENT_EFFECTS).map(Number);
  for (let i = 0; i < ids.length; i++) {
    const a = VANILLA_INGREDIENT_EFFECTS[ids[i]].effects;
    if (!a.includes(targetEffectId)) continue;
    for (let j = i + 1; j < ids.length; j++) {
      const b = VANILLA_INGREDIENT_EFFECTS[ids[j]].effects;
      if (!b.includes(targetEffectId)) continue;
      const shared = a.filter((e) => b.includes(e));
      if (shared.length === 1 && shared[0] === targetEffectId) return [ids[i], ids[j]];
    }
  }
  return null;
}

function findImpurePair(primaryPolarity) {
  const ids = Object.keys(VANILLA_INGREDIENT_EFFECTS).map(Number);
  for (let i = 0; i < ids.length; i++) {
    const a = VANILLA_INGREDIENT_EFFECTS[ids[i]].effects;
    for (let j = i + 1; j < ids.length; j++) {
      const b = VANILLA_INGREDIENT_EFFECTS[ids[j]].effects;
      const shared = a.filter((e) => b.includes(e)).map((id) => alchemyEffectById(id)).filter(Boolean);
      const hasPos = shared.some((e) => e.polarity === 'positive');
      const hasNeg = shared.some((e) => e.polarity === 'negative');
      if (!hasPos || !hasNeg) continue;
      const sorted = [...shared].sort((x, y) => y.baseValue - x.baseValue);
      if (sorted[0].polarity === primaryPolarity) return [ids[i], ids[j]];
    }
  }
  return null;
}

beforeEach(() => {
  resetAlchemyKnowledge();
  _resetOfflineBrokerForTests();
  _resetForTests();
  playerEntity.items = [];
  playerEntity.wagonItems = [];
});

test('all 20 apparatus templates pass itemLaw, have tinted icons, and all 5 mortars open potionMaker', () => {
  assert.equal(ALCHEMY_APPARATUS.length, 20);
  assert.equal(APPARATUS_TEMPLATE_IDS.length, 19);
  assert.equal(APPRENTICE_APPARATUS_IDS.length, 4);
  assert.equal(JOURNEYMAN_APPARATUS_IDS.length, 4);
  assert.equal(MASTER_APPARATUS_IDS.length, 4);
  assert.equal(GRANDMASTER_APPARATUS_IDS.length, 4);
  assert.equal(SECRET_MASTER_APPARATUS_IDS.length, 4);

  const seenRecords = new Set();
  for (const def of ALCHEMY_APPARATUS) {
    const item = createApparatus(def.templateIndex);
    assert.ok(item, `Failed to mint ${def.templateIndex}`);
    assert.ok(isAlchemyApparatus(item));
    assert.deepEqual(itemFindings(item), [], `itemLaw findings for ${def.templateIndex}`);
    const art = apparatusArtOf(def.kind, def.tier);
    assert.equal(art.archive, ALCHEMY_ART_ARCHIVE);
    assert.ok(art.record >= 40 && art.record <= 59);
    assert.equal(seenRecords.has(art.record), false, `duplicate icon record ${art.record}`);
    seenRecords.add(art.record);

    const lines = apparatusCardLines(item);
    assert.ok(lines.length >= 2, `Expected card lines for ${def.name}`);

    if (def.kind === 'mortar') {
      assert.ok(isMortarApparatus(item));
      const res = useItem(item, [item], {});
      assert.deepEqual(res, { kind: 'potionMaker', item });
    } else {
      assert.equal(isMortarApparatus(item), false);
    }
  }
});

test('mwCatalogItemRecord maps all 20 apparatus to their exact Morrowind APPA ids', () => {
  const cat = {
    items: ALCHEMY_APPARATUS.map((d) => ({
      id: d.mwId,
      kind: 'APPA',
      appaType: d.kind === 'mortar' ? 0 : d.kind === 'alembic' ? 1 : d.kind === 'calcinator' ? 2 : 3,
      model: `m/${d.mwId}.nif`,
      icon: `m/tx_${d.mwId}.tga`,
    })),
    lights: [],
    clothes: [],
    weapons: [],
  };
  for (const def of ALCHEMY_APPARATUS) {
    const rec = mwCatalogItemRecord(cat, createApparatus(def.templateIndex), { needIcon: false });
    assert.equal(rec?.id, def.mwId);
  }
});

test('auto-selects best carried apparatus across pack+wagon, supports overrides, station lent mortar, and setting off', () => {
  const player = {
    items: [createApparatus(744), createApparatus(746)], // apprentice + master alembic
    wagonItems: [createApparatus(753)], // secret master retort in wagon
  };
  const carried = carriedApparatusByKind(player);
  assert.deepEqual(carried.alembic.map((d) => d.templateIndex), [746, 744]);
  assert.deepEqual(carried.retort.map((d) => d.templateIndex), [753]);

  const active = resolveActiveApparatus(player, { atStation: true });
  assert.equal(active.alembic?.templateIndex, 746);
  assert.equal(active.retort?.templateIndex, 753);
  assert.equal(active.mortar?.templateIndex, 586);
  assert.equal(active.stationLentMortar, true);

  const overridden = resolveActiveApparatus(player, {
    atStation: true,
    overrides: { alembic: 744, retort: 0 },
  });
  assert.equal(overridden.alembic?.templateIndex, 744);
  assert.equal(overridden.retort, null);

  setPref('alchemyApparatus', false);
  const off = resolveActiveApparatus(player, { atStation: true });
  assert.equal(off.enabled, false);
  assert.equal(off.alembic, null);
  assert.equal(off.retort, null);
  assert.equal(off.mortar, null);
});

test('Retort boosts potions only; Calcinator boosts both; Alembic strips side-effects and extends poison dur without nerfing damage', () => {
  const healPair = findPairWithEffect('restoreHealth');
  const poisonPair = findPairWithEffect('damageHealth');
  const impurePoisonPair = findImpurePair('negative');
  const impurePotionPair = findImpurePair('positive');
  assert.ok(healPair && poisonPair && impurePoisonPair && impurePotionPair);

  const mkPlayer = (items = []) => ({
    stats: { intelligence: 50 },
    skills: new Array(35).fill(20),
    customSkills: { 'dff:alchemy': { value: 20, uses: 0 } },
    items,
    wagonItems: [],
  });

  // Potion: Retort boosts potency, Alembic does not reduce pure potion
  const baseHeal = evaluateSkyrimMix(healPair, { playerEntity: mkPlayer([]) });
  const retortHeal = evaluateSkyrimMix(healPair, { playerEntity: mkPlayer([createApparatus(753)]) }); // Secret Master Retort +32%
  const calcHeal = evaluateSkyrimMix(healPair, { playerEntity: mkPlayer([createApparatus(758)]) }); // Secret Master Calcinator +28%
  assert.ok(retortHeal.effects[0].mag > baseHeal.effects[0].mag);
  assert.ok(calcHeal.effects[0].mag > baseHeal.effects[0].mag);

  // Poison: Retort does NOT boost poison; Calcinator DOES; Alembic extends durationS and does NOT nerf damage
  const basePoison = evaluateSkyrimMix(poisonPair, { playerEntity: mkPlayer([]) });
  const retortPoison = evaluateSkyrimMix(poisonPair, { playerEntity: mkPlayer([createApparatus(753)]) });
  const calcPoison = evaluateSkyrimMix(poisonPair, { playerEntity: mkPlayer([createApparatus(758)]) });
  const alembicPoison = evaluateSkyrimMix(poisonPair, { playerEntity: mkPlayer([createApparatus(748)]) });
  assert.equal(retortPoison.effects[0].mag, basePoison.effects[0].mag);
  assert.ok(calcPoison.effects[0].mag > basePoison.effects[0].mag);
  assert.equal(alembicPoison.effects[0].mag, basePoison.effects[0].mag);
  assert.ok(alembicPoison.durationS > basePoison.durationS);

  // Impure potion & impure poison: Grandmaster/Secret Master Alembic strips off-polarity side-effects
  const impurePot = evaluateSkyrimMix(impurePotionPair, { playerEntity: mkPlayer([]) });
  const purePot = evaluateSkyrimMix(impurePotionPair, { playerEntity: mkPlayer([createApparatus(747)]) });
  assert.equal(impurePot.impure, true);
  assert.equal(purePot.impure, false);
  assert.equal(purePot.purified, true);

  const impurePsn = evaluateSkyrimMix(impurePoisonPair, { playerEntity: mkPlayer([]) });
  const purePsn = evaluateSkyrimMix(impurePoisonPair, { playerEntity: mkPlayer([createApparatus(747)]) });
  assert.equal(impurePsn.impure, true);
  assert.equal(purePsn.impure, false);
  assert.equal(purePsn.purified, true);

  // Purity (rank 75+) + Alembic boosts reagentSaveChance
  const masterNoTool = evaluateSkyrimMix(healPair, {
    playerEntity: { stats: { intelligence: 50 }, skills: new Array(35).fill(80), customSkills: { 'dff:alchemy': { value: 80, uses: 0 } }, items: [] },
  });
  const masterAlembic = evaluateSkyrimMix(healPair, {
    playerEntity: { stats: { intelligence: 50 }, skills: new Array(35).fill(80), customSkills: { 'dff:alchemy': { value: 80, uses: 0 } }, items: [createApparatus(748)] },
  });
  assert.ok(masterAlembic.reagentSaveChance > masterNoTool.reagentSaveChance);
});

test('shops, Mages Guild ranks, dungeon/mini-dungeon drops, and Coven Secret Master trade work cleanly', () => {
  // Alchemist shelf scales by quality
  const alcLow = stockShopShelf({ buildingType: BUILDING_TYPES.Alchemist, quality: 5 }, {}, { shelfIndex: 0 });
  assert.ok(alcLow.some((it) => it.templateIndex === 744));
  assert.ok(!alcLow.some((it) => it.templateIndex === 740));

  const alcMid = stockShopShelf({ buildingType: BUILDING_TYPES.Alchemist, quality: 10 }, {}, { shelfIndex: 0 });
  assert.ok(alcMid.some((it) => it.templateIndex === 740));
  assert.ok(!alcMid.some((it) => it.templateIndex === 741));

  const alcHigh = stockShopShelf({ buildingType: BUILDING_TYPES.Alchemist, quality: 16 }, {}, { shelfIndex: 0 });
  assert.ok(alcHigh.some((it) => it.templateIndex === 741));

  // Shops buy apparatus
  assert.equal(shopBuysItem(BUILDING_TYPES.Alchemist, createApparatus(748)), true);
  assert.equal(shopBuysItem(BUILDING_TYPES.GeneralStore, createApparatus(748)), true);
  assert.equal(shopBuysItem(BUILDING_TYPES.WeaponSmith, createApparatus(748)), false);

  // Mages Guild vault ranks 3/4/6/8
  const g3 = stockGuildMagicItems({ quality: 0, gameMinutes: 0 }, { magicItemTemplates: null, magesGuildRank: 3 });
  const g4 = stockGuildMagicItems({ quality: 0, gameMinutes: 0 }, { magicItemTemplates: null, magesGuildRank: 4 });
  const g6 = stockGuildMagicItems({ quality: 0, gameMinutes: 0 }, { magicItemTemplates: null, magesGuildRank: 6 });
  const g8 = stockGuildMagicItems({ quality: 0, gameMinutes: 0 }, { magicItemTemplates: null, magesGuildRank: 8 });
  assert.equal(g3.length, 1);
  assert.ok(MASTER_APPARATUS_IDS.includes(g4[g4.length - 1].templateIndex));
  assert.ok(GRANDMASTER_APPARATUS_IDS.includes(g6[g6.length - 1].templateIndex));
  assert.ok(SECRET_MASTER_APPARATUS_IDS.includes(g8[g8.length - 1].templateIndex));

  // High-risk dungeon & mini-dungeon drops
  const spoiled = rollOfflinePreApotheosisSpoils(
    { source: 'foe', level: 20, dungeonType: DUNGEON_TYPES.Laboratory, titled: true, boss: true, eliteDungeon: true },
    () => 0,
  );
  assert.ok(spoiled.some((it) => SECRET_MASTER_APPARATUS_IDS.includes(it.templateIndex)));

  const mdItems = generateMiniDungeonContainerLoot({ role: 'main', lootBias: 1 }, { playerLevel: 20, rng: () => 0 });
  assert.ok(mdItems.some((it) => SECRET_MASTER_APPARATUS_IDS.includes(it.templateIndex)));

  // Coven Secret Master black market exchange
  resetAlchemyKnowledge();
  const inv = [Object.assign(sigilStone(), { stackCount: SECRET_MASTER_EMBERS }), starglass(SECRET_MASTER_STARGLASS)];
  const refusedHeavy = exchangeSecretMasterApparatus({ items: inv, canCarry: () => false, rolls: () => 0 });
  assert.equal(refusedHeavy.ok, false);
  assert.equal(refusedHeavy.reason, 'heavy');
  assert.equal(inv[0].stackCount, SECRET_MASTER_EMBERS);

  const okTrade = exchangeSecretMasterApparatus({ items: inv, canCarry: () => true, rolls: () => 0 });
  assert.equal(okTrade.ok, true);
  assert.ok(SECRET_MASTER_APPARATUS_IDS.includes(okTrade.item.templateIndex));
  assert.ok(foundApparatusIds().includes(okTrade.item.templateIndex));
  noteApparatusFind(743);
  assert.ok(foundApparatusIds().includes(743));
});

test('settings contract and console QA alch tools command work end-to-end', () => {
  const feat = FEATURES.find((f) => f.id === 'alchemy-apparatus');
  assert.ok(feat);
  assert.deepEqual(checkFeature(feat), []);
  const where = whereIs('feat:alchemy-apparatus');
  assert.equal(where?.tab?.id, 'dff');
  assert.equal(where?.section?.id, 'alchemy');

  const out = executeConsoleCommand('alch', ['tools', 'secret']);
  assert.match(out, /Granted 4 alchemy apparatus \(secret\)/);
  const stats = executeConsoleCommand('alch', ['stats']);
  assert.match(stats, /Tools=\[mortar:secretMaster,alembic:secretMaster,retort:secretMaster,calcinator:secretMaster\]/);
});
