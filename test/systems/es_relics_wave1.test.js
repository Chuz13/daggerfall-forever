import '../modsOff.js';
import { test, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import {
  DEFAULT_COLLECTION_NAMES,
  parseStringTableCsv,
  patchLocaleTable,
  setLocale,
  _resetTextManagerForTests,
} from '../../src/systems/textManager.js';

import { itemFindings } from '../../src/systems/item/itemLaw.js';
import { inventoryItemImage } from '../../src/systems/item/itemTemplates.js';
import { itemLongName, itemInfoRows, survivalInfoTokens } from '../../src/systems/item/itemInfo.js';
import { modelIconUrl } from '../../src/ui/item/itemIconUrl.js';
import { useItem } from '../../src/systems/useItem.js';
import { equipItem, unequipItem, rebuildEquipState, getItemHands, ITEM_HANDS } from '../../src/systems/equip.js';
import { computeEntityMods, weaponDamageMods, weaponBlowMods } from '../../src/systems/entityMods.js';
import { tryAbsorption } from '../../src/systems/absorption.js';
import { calculateAttackDamage } from '../../src/combat/formulas.js';
import { stepActiveBlock, resolveIncomingBlock, resetActiveBlock } from '../../src/combat/activeBlock.js';
import { setPref } from '../../src/systems/uiPrefs.js';
import { isLightSource } from '../../src/systems/item/itemKinds.js';
import { tickPlayerTorch } from '../../src/systems/playerTorch.js';
import { isHeldLight } from '../../src/systems/handheldTorches.js';
import { isLitTorch } from '../../src/combat/weapon/weaponRig.js';
import { dfWeaponShape, dfWeaponToMw, pickWeaponRecord } from '../../src/formats/morrowind/mwFirstPerson.js';
import { fpWeaponKey, createFpArm } from '../../src/combat/fpArm.js';
import { meshGlow, glowSpec } from '../../src/systems/weaponGlow.js';
import { fixtureBodyDeps, countingRenderer } from '../fixtures/mw/bodyRig.mjs';
import { WEAPONS } from '../../src/characters/weapons.js';
import {
  scanInventoryArtifactsForApotheosis,
  startApotheosisFromArtifacts,
  setDebugFateWeight,
  REQUIRED_FATE_WEIGHT,
  mintCanonicalArtifact,
} from '../../src/systems/apotheosis/apotheosisCore.js';
import { snapshotPlayer, restorePlayer } from '../../src/systems/save/save.js';
import { enchantmentCost, enchantmentParamName } from '../../src/systems/enchantmentCatalogue.js';
import { doItemEnchantmentPayloads, PAYLOAD } from '../../src/systems/enchantments.js';
import { setPassiveSpecialsHost } from '../../src/systems/passiveSpecials.js';
import { massAnimateDeadSpell } from '../../src/systems/necromancy/necromanticSpells.js';
import { validLootItem } from '../../src/systems/loot/loot.js';
import { calculateCastCost } from '../../src/systems/spellcost.js';
import { spellPowerMult, spellPierce } from '../../src/systems/spell/spellPower.js';
import { runMagicRoundsFor } from '../../src/systems/worldTick.js';
import { hurtPlayer } from '../../src/characters/playerEntity.js';
import { DUNGEON_TYPES } from '../../src/formats/mapsFile.js';
import { modSaveRecords, restoreModSaveRecords, newGameModSaveRecords } from '../../src/systems/modSaveData.js';
import { survivalOf } from '../../src/systems/survival/needs.js';
import { sigilStone } from '../../src/systems/gate/gateSpoils.js';
import { starglass } from '../../src/systems/starfall/starglass.js';
import { exchangeDaedricReliquary, DAEDRIC_RELIQUARY_EMBERS, DAEDRIC_RELIQUARY_STARGLASS } from '../../src/systems/sigil/offlineBroker.js';
import { rarityOf, rarityEligible } from '../../src/systems/loot/lootRarity.js';
import { salvageRefusal, imbueTarget } from '../../src/systems/reforge.js';
import { markable } from '../../src/systems/acquireWatch.js';
import { addItem, tellTaken, effectiveUnitWeightInKg } from '../../src/systems/inventory.js';
import { applyTransfer } from '../../src/systems/item/itemTransfer.js';
import { liveStat, maxFatigue, FATIGUE_MULTIPLIER } from '../../src/systems/statMods.js';
import { defineLiveMaxMagicka } from '../../src/systems/chargen.js';
import { SKILLS, displaySkillValue } from '../../src/systems/skills.js';
import { EFFECT_FLAGS } from '../../src/systems/spellcast.js';
import { ES_RELICS_ARCHIVE } from '../../src/systems/esRelics/esRelicsArt.js';
import {
  ES_RELIC_RECORDS,
  DAEDRIC_RELIQUARY_IDS,
  setEsRelicClock,
  mintEsRelic,
  noteEsRelicFind,
  esRelicFoundIds,
  esRelicStatus,
  resetEsRelicCooldowns,
  resetSteamVentCooldownForTest,
  esRelicCardLines,
  rollEsRelicForContext,
  esRelicHudChips,
  bootsBlindingState,
  esRelicDebugSnapshot,
} from '../../src/systems/esRelics/esRelics.js';
import { esRelicCodexRows } from '../../src/systems/esRelics/esRelicsStore.js';

function makePlayer(overrides = {}) {
  return {
    isPlayer: true,
    level: 16,
    health: 80,
    maxHealth: 150,
    magicka: 40,
    maxMagicka: 120,
    fatigue: 60,
    maxFatigue: 140,
    items: [],
    activeEffects: [],
    stats: {
      strength: 60,
      intelligence: 70,
      willpower: 55,
      agility: 50,
      endurance: 65,
      personality: 40,
      speed: 55,
      luck: 50,
    },
    skills: new Array(35).fill(80),
    ...overrides,
  };
}

beforeEach(() => {
  newGameModSaveRecords();
});

test('ES Relics Waves 1-3: all 67 items mint lawfully (save & wire), withhold material prefix, and bypass MW 3D icon', () => {
  assert.equal(ES_RELIC_RECORDS.length, 67);
  for (const rec of ES_RELIC_RECORDS) {
    const it = mintEsRelic(rec.id, { identified: true });
    assert.ok(it, `minted ${rec.id}`);
    assert.equal(it.artifact, undefined, `${rec.id} must NOT set item.artifact`);
    assert.equal(it.esArtifact, rec.id);
    assert.deepEqual(itemFindings(it), [], `${rec.id} save findings`);
    assert.deepEqual(itemFindings(it, { receiver: true }), [], `${rec.id} wire findings`);
    assert.equal(itemLongName(it), rec.name, `${rec.id} should not prepend metal prefix`);

    const img = inventoryItemImage(it);
    assert.ok(img, `${rec.id} has inventory icon`);
    assert.equal(img.archive, ES_RELICS_ARCHIVE);
    assert.equal(modelIconUrl(it, 64, { itemIcon: () => ({ width: 1, height: 1, data: new Uint8ClampedArray(4) }) }), null);
  }
});

test('ES Relics Wave 1: King Orgnum Coffer, Bittercup, White Phial, Everflow Ewer, Lamp, Flask, Awl, Coffer of Restoration', () => {
  const player = makePlayer();
  const bag = player.items;

  // 1. King Orgnum's Coffer (590): weightless & credits entity.goldPieces purse
  const coffer = mintEsRelic('king-orgnums-coffer');
  assert.equal(effectiveUnitWeightInKg(coffer), 0);
  bag.push(coffer);
  const goldBefore = player.goldPieces ?? 0;
  const r1 = useItem(coffer, bag, { entity: player, rolls: () => 0.5, nowMinute: 100 });
  assert.equal(r1.kind, 'text');
  assert.ok((player.goldPieces ?? 0) - goldBefore >= 100);
  assert.ok(!bag.some((it) => it.group === 'Currency'));
  const r1Cd = useItem(coffer, bag, { entity: player, nowMinute: 200 });
  assert.equal(r1Cd.refused, true);

  // 2. Bittercup (591)
  const cup = mintEsRelic('bittercup');
  bag.push(cup);
  const r2 = useItem(cup, bag, { entity: player });
  assert.equal(r2.kind, 'text');
  assert.equal(player.stats.intelligence, 90);
  assert.equal(player.stats.personality, 20);
  assert.ok(!bag.includes(cup));

  // 3. The White Phial (592) - picker + quickslot fallback
  const phial = mintEsRelic('white-phial');
  bag.push(phial);
  const r3Pick = useItem(phial, bag, { entity: player, nowMinute: 100, chooseTarget: true });
  assert.equal(r3Pick.kind, 'chooseTarget');
  assert.deepEqual(r3Pick.targets, ['heal', 'magicka', 'fury', 'ward']);
  const r3Use = useItem(phial, bag, { entity: player, nowMinute: 100, target: 'ward', chooseTarget: true });
  assert.equal(r3Use.kind, 'text');
  computeEntityMods(player);
  assert.equal(player._mods.resist.magic, 25);

  // 4. Everflow Ewer (593)
  const s = survivalOf(player, 100);
  s.thirst = 95;
  s.exposure = 40;
  const ewer = mintEsRelic('everflow-ewer');
  bag.push(ewer);
  useItem(ewer, bag, { entity: player, nowMinute: 100 });
  assert.equal(s.thirst, 0);
  assert.equal(s.exposure, 0);

  // 5. Lamp of the Satakalaam (594)
  player.activeEffects.push({ kind: 'poison' });
  const lamp = mintEsRelic('lamp-of-satakalaam');
  bag.push(lamp);
  useItem(lamp, bag, { entity: player, nowMinute: 100 });
  assert.equal(player.activeEffects.length, 0);

  // 6. Flask of Lillandril (595)
  const flask = mintEsRelic('flask-of-lillandril');
  bag.push(flask);
  player._lastTime = 100;
  player.magicka = 0;
  player.maxMagicka = 500;
  const fireEff = { type: 4, subType: 0, magnitudeBaseLow: 10, magnitudeBaseHigh: 20, magnitudeLevelBase: 1, magnitudeLevelHigh: 2, magnitudePerLevel: 1 };
  assert.ok(tryAbsorption(fireEff, 2, player, { rolls: () => 0.05, paid: 15 }) > 0);
  assert.equal(tryAbsorption(fireEff, 2, player, { rolls: () => 0.15, paid: 15 }), 0);
  useItem(flask, bag, { entity: player, nowMinute: 100 });
  assert.ok(tryAbsorption(fireEff, 2, player, { rolls: () => 0.45, paid: 15 }) > 0);
  assert.equal(tryAbsorption(fireEff, 2, player, { rolls: () => 0.65, paid: 15 }), 0);

  // 7. Zenithar's Blessed Awl (596) + 8. Coffer of Restoration (597)
  const sword = mintEsRelic('goldbrand');
  sword.currentCondition = 100;
  bag.push(sword);
  const awl = mintEsRelic('zenithars-blessed-awl');
  bag.push(awl);
  computeEntityMods(player);
  assert.equal(player._mods.skills[14], 10); // Mercantile
  useItem(awl, bag, { entity: player, nowMinute: 100, target: sword, chooseTarget: true });
  assert.equal(sword.currentCondition, 850);

  const restCoffer = mintEsRelic('coffer-of-restoration');
  bag.push(restCoffer);
  useItem(restCoffer, bag, { entity: player, target: sword, chooseTarget: true });
  assert.equal(sword.currentCondition, 1500);
  assert.ok(!bag.includes(restCoffer));
});

test('ES Relics Wave 1: gear folds, Boots of Blinding Speed penalty scaling, Umbra/Goldbrand combat', () => {
  const player = makePlayer();
  const cuirass = mintEsRelic('dragonbone-cuirass');
  const boots = mintEsRelic('boots-of-blinding-speed');
  const ring = mintEsRelic('ring-of-phynaster');
  const goldbrand = mintEsRelic('goldbrand');

  player.items.push(cuirass, boots, ring, goldbrand);
  equipItem(player, cuirass);
  equipItem(player, boots);
  equipItem(player, goldbrand);
  computeEntityMods(player);

  assert.equal(player._mods.resist.fire, 100);
  assert.equal(player._mods.stats.speed, 100);
  // Without 100% magic resist, Boots apply glare penalty on blow; with 100% MR, 0% penalty
  const dmgNoMr = weaponBlowMods(goldbrand, 100, player, {}, {});
  assert.ok(dmgNoMr < 115, `expected glare penalty when MR < 100 (got ${dmgNoMr})`);

  equipItem(player, ring); // +25% MR
  player._mods.resist.magic = 100;
  const dmgFullMr = weaponBlowMods(goldbrand, 100, player, {}, {});
  assert.equal(dmgFullMr, 115); // +15% Goldbrand, 0% glare penalty

  // Umbra +15% weapon damage & kill heal
  const umbra = mintEsRelic('umbra');
  assert.equal(weaponDamageMods(umbra, 100), 115);
  player.health = 50;
  const foe = { health: 5, mobileType: 0, stats: { agility: 20, luck: 20 }, skills: new Array(35).fill(10), armorValues: [0, 0, 0, 0, 0, 0, 0] };
  const dealt = calculateAttackDamage(player, foe, { weapon: umbra, rolls: () => 0.01, dfRand: () => 10 });
  assert.ok(dealt >= 5, `expected lethal Umbra hit (got ${dealt})`);
  assert.equal(player.health, 65);
});

test('ES Relics Wave 1: Coven Daedric Reliquary, loot roller, and modSaveData roundtrip', () => {
  const bag = [
    Object.assign(sigilStone(), { stackCount: DAEDRIC_RELIQUARY_EMBERS }),
    starglass(DAEDRIC_RELIQUARY_STARGLASS),
  ];
  const res = exchangeDaedricReliquary({ items: bag, rolls: () => 0 });
  assert.equal(res.ok, true);
  assert.ok(DAEDRIC_RELIQUARY_IDS.includes(res.item.esArtifact));
  assert.deepEqual(esRelicFoundIds(), [res.item.esArtifact]);

  const saved = modSaveRecords();
  newGameModSaveRecords();
  assert.deepEqual(esRelicFoundIds(), []);
  restoreModSaveRecords(saved);
  assert.deepEqual(esRelicFoundIds(), [res.item.esArtifact]);

  resetEsRelicCooldowns();
  assert.equal(esRelicStatus(0).foundCount, 1);

  const rolled = rollEsRelicForContext({ source: 'sea', level: 16 }, () => 0.001);
  assert.equal(rolled.length, 1);
  assert.deepEqual(itemFindings(rolled[0]), []);
});

test('ES Relics Wave 1: all 26 locales have all 87 keys with matching placeholders and RU display localization preserves canonical item.name', () => {
  const locales = readdirSync('locales', { withFileTypes: true }).filter((d) => d.isDirectory()).map((d) => d.name);
  assert.equal(locales.length, 26);

  const requiredKeys = [
    'broker.coven.daedricReliquary',
    'broker.coven.daedricReliquarySub',
    'broker.coven.reliquaryPrice',
    'broker.coven.gotReliquary',
    'esrelic.cooldown',
    'esrelic.orgnum.exhausted',
    'esrelic.orgnum.used',
    'esrelic.bittercup.used',
    'esrelic.phial.title',
    'esrelic.phial.heal',
    'esrelic.phial.magicka',
    'esrelic.phial.fury',
    'esrelic.phial.ward',
    'esrelic.phial.mode.heal',
    'esrelic.phial.mode.magicka',
    'esrelic.phial.mode.fury',
    'esrelic.phial.mode.ward',
    'esrelic.phial.used',
    'esrelic.ewer.used',
    'esrelic.lamp.used',
    'esrelic.lillandril.used',
    'esrelic.repair.none',
    'esrelic.awl.title',
    'esrelic.awl.used',
    'esrelic.coffer.title',
    'esrelic.coffer.pickInBag',
    'esrelic.coffer.used',
    'esrelic.buff.meta',
    'esrelic.buff.remaining',
    'esrelic.buff.phialFury.name',
    'esrelic.buff.phialFury.desc',
    'esrelic.buff.phialWard.name',
    'esrelic.buff.phialWard.desc',
    'esrelic.buff.lamp.name',
    'esrelic.buff.lamp.desc',
    'esrelic.buff.lillandril.name',
    'esrelic.buff.lillandril.desc',
    'esrelic.buff.bootsBlind.name',
    'esrelic.buff.bootsBlind.desc',
    'esrelic.buff.bootsClear.desc',
    'esrelic.folium.used',
    'esrelic.xarxes.used',
    'esrelic.xarxes.burned',
    'esrelic.totem.used',
    'esrelic.eyebaandar.used',
    'esrelic.buff.eyeBaanDar.name',
    'esrelic.buff.eyeBaanDar.desc',
    'esrelic.buff.totemBeast.name',
    'esrelic.buff.totemBeast.desc',
    'esrelic.stat.strength',
    'esrelic.stat.intelligence',
    'esrelic.stat.willpower',
    'esrelic.stat.agility',
    'esrelic.stat.endurance',
    'esrelic.stat.personality',
    'esrelic.stat.speed',
    'esrelic.stat.luck',
    'esrelic.buff.everflame.name',
    'esrelic.buff.everflame.desc',
    'esrelic.buff.dawnfang.name',
    'esrelic.buff.duskfang.name',
    'esrelic.buff.dawnfang.desc',
    'esrelic.buff.dawnfangSup.desc',
    'esrelic.buff.stagPrince.name',
    'esrelic.buff.stagPrince.desc',
    'esrelic.buff.gambolpuddy.name',
    'esrelic.buff.gambolpuddy.desc',
    'esrelic.buff.rourkenParry.name',
    'esrelic.buff.rourkenParry.desc',
    'esrelic.buff.rourkenClassic.name',
    'esrelic.buff.rourkenClassic.desc',
    'esrelic.buff.esoteric.name',
    'esrelic.buff.esotericActive.desc',
    'esrelic.buff.esotericLow.desc',
    'esrelic.buff.torcTonal.name',
    'esrelic.buff.torcTonal.desc',
    'esrelic.buff.velothi.name',
    'esrelic.buff.velothi.desc',
    ...ES_RELIC_RECORDS.flatMap((r) => [`esrelic.${r.id}.name`, `esrelic.${r.id}.lore`, `esrelic.${r.id}.power`]),
  ];
  assert.equal(requiredKeys.length, 279);

  const phOf = (s) => [...s.matchAll(/\{[a-z]+\}/g)].map((m) => m[0]).sort().join(',');
  const enMap = new Map(parseStringTableCsv(readFileSync('locales/en/Port_Strings.csv', 'utf8')));

  for (const lang of locales) {
    const map = new Map(parseStringTableCsv(readFileSync(`locales/${lang}/Port_Strings.csv`, 'utf8')));
    for (const k of requiredKeys) {
      const val = map.get(k);
      assert.ok(typeof val === 'string' && val.trim().length > 0, `${lang} missing ${k}`);
      assert.equal(phOf(val), phOf(enMap.get(k)), `${lang} placeholder mismatch for ${k}`);
    }
  }

  // Runtime display localization in Russian preserves canonical item.name & itemLaw
  try {
    const ruRows = parseStringTableCsv(readFileSync('locales/ru/Port_Strings.csv', 'utf8'));
    patchLocaleTable('ru', DEFAULT_COLLECTION_NAMES.Port, ruRows);
    setLocale('ru');

    const goldbrand = mintEsRelic('goldbrand', { identified: true });
    assert.equal(goldbrand.name, 'Goldbrand');
    assert.deepEqual(itemFindings(goldbrand), []);
    assert.equal(itemLongName(goldbrand), 'Золотая Марка');
    const [lore, power] = esRelicCardLines(goldbrand);
    assert.match(lore, /Боэтии/);
    assert.match(power, /Огонь мага/);

    const player = makePlayer();
    const phial = mintEsRelic('white-phial');
    player.items.push(phial, goldbrand);
    goldbrand.currentCondition = 500;

    const phialRes = useItem(phial, player.items, { entity: player, nowMinute: 100, target: 'ward', chooseTarget: true });
    assert.equal(phialRes.text, 'Вы пьёте из Белого Флакона (Оберег).');

    const awl = mintEsRelic('zenithars-blessed-awl');
    player.items.push(awl);
    const awlRes = useItem(awl, player.items, { entity: player, nowMinute: 100, target: goldbrand, chooseTarget: true });
    assert.equal(awlRes.text, 'Благословенное шило Зенитара чинит: Золотая Марка.');

    const bag = [
      Object.assign(sigilStone(), { stackCount: DAEDRIC_RELIQUARY_EMBERS }),
      starglass(DAEDRIC_RELIQUARY_STARGLASS),
    ];
    const brokerRes = exchangeDaedricReliquary({ items: bag, rolls: () => 0 });
    assert.equal(brokerRes.ok, true);
    assert.equal(brokerRes.text, 'Ковен распечатывает даэдрический реликварий: Горькая Чаша.');
  } finally {
    _resetTextManagerForTests();
  }
});

test('ES Relics Wave 1 bugfixes: clock expiry, Lamp infection safety, Bittercup >100, Boots MR, rarity/reforge/banner guards, info card & take listener', () => {
  let simMin = 1000;
  setEsRelicClock(() => simMin);
  try {
    const player = makePlayer();

    // 1. Clock expiry for Phial Ward, Lamp (+15 Mysticism), Flask (+40% absorb / +30% MR)
    const phial = mintEsRelic('white-phial');
    const lamp = mintEsRelic('lamp-of-satakalaam');
    const flask = mintEsRelic('flask-of-lillandril');
    player.items.push(phial, lamp, flask);

    useItem(phial, player.items, { entity: player, target: 'ward', chooseTarget: true });
    useItem(lamp, player.items, { entity: player });
    useItem(flask, player.items, { entity: player });
    computeEntityMods(player);
    assert.equal(player._mods.resist.magic, 55); // 25 + 30
    assert.equal(player._mods.skills[SKILLS.Mysticism], 15); // Mysticism

    // Advance past Phial (10m) & Flask (20m), before Lamp (180m)
    simMin = 1025;
    computeEntityMods(player);
    assert.equal(player._mods.resist.magic ?? 0, 0);
    assert.equal(player._mods.skills[SKILLS.Mysticism], 15);

    // Advance past Lamp (180m)
    simMin = 1200;
    computeEntityMods(player);
    assert.equal(player._mods.skills[SKILLS.Mysticism] ?? 0, 0);

    // 2. Lamp cures plain poison & plain disease while keeping lycanthropy infection when plain disease is present
    player.activeEffects = [
      { kind: 'poison', statMods: { strength: -10 } },
      { kind: 'disease', statMods: { endurance: -5 } },
      { kind: 'disease', infection: true },
    ];
    resetEsRelicCooldowns();
    useItem(lamp, player.items, { entity: player });
    assert.equal(player.activeEffects.length, 1);
    assert.equal(player.activeEffects[0].infection, true);

    // 3. Bittercup >100 stat overflow preserved via statMax/stats fold + save roundtrip
    player.stats.strength = 95;
    const cup = mintEsRelic('bittercup');
    player.items.push(cup);
    useItem(cup, player.items, { entity: player });
    assert.equal(player.stats.strength, 100);
    assert.equal(liveStat(player, 'strength'), 115);

    const saved = modSaveRecords();
    newGameModSaveRecords();
    computeEntityMods(player);
    assert.equal(liveStat(player, 'strength'), 100);
    restoreModSaveRecords(saved);
    computeEntityMods(player);
    assert.equal(liveStat(player, 'strength'), 115);

    // 4. Equip Dawnbreaker & test heldWeaponEsId (integer EQUIP_SLOTS) when weapon arg omitted
    const dawn = mintEsRelic('dawnbreaker');
    player.items.push(dawn);
    equipItem(player, dawn);
    player.health = 40;
    player.fatigue = 40;
    const skel = { health: 5, mobileType: 15, stats: { agility: 20, luck: 20 }, skills: new Array(35).fill(10), armorValues: [0, 0, 0, 0, 0, 0, 0] };
    calculateAttackDamage(player, skel, { weapon: dawn, rolls: () => 0.01, dfRand: () => 10 });
    assert.equal(player.health, 52);
    assert.equal(player.fatigue, 40 + 15 * FATIGUE_MULTIPLIER);

    // 5. Boots of Blinding Speed honor Breton racial / resistMagic tolerance
    const boots = mintEsRelic('boots-of-blinding-speed');
    const goldbrand = mintEsRelic('goldbrand');
    player.items.push(boots, goldbrand);
    equipItem(player, boots);
    computeEntityMods(player);
    player.career = { immunityFlags: EFFECT_FLAGS.Magic }; // Immune => sc.immune = true
    assert.equal(weaponBlowMods(goldbrand, 100, player, {}, {}), 115);

    // 6. Rarity, Reforge, and AcquireWatch Banner guards for all 20 relics
    for (const rec of ES_RELIC_RECORDS) {
      const it = mintEsRelic(rec.id, { identified: true });
      assert.equal(rarityOf(it), 'artifact', `${rec.id} rarityOf`);
      assert.equal(rarityEligible(it), false, `${rec.id} rarityEligible`);
      assert.equal(salvageRefusal(it), 'artifact', `${rec.id} salvageRefusal`);
      assert.equal(imbueTarget(it), null, `${rec.id} imbueTarget`);
      assert.equal(markable(it), true, `${rec.id} markable`);
    }

    // 7. Unidentified ES Relic hides esRelicCardLines; identified reveals them in itemInfoRows
    const unid = mintEsRelic('goldbrand', { identified: false });
    const unidRows = itemInfoRows(unid, () => [{ text: 'Longsword', center: true }]).map((r) => r.text);
    assert.ok(!unidRows.some((txt) => txt.includes('Boethiah')));
    assert.ok(!survivalInfoTokens(unid).some((r) => r.text.includes('Boethiah')));

    const idSword = mintEsRelic('goldbrand', { identified: true });
    const idRows = itemInfoRows(idSword, () => [{ text: 'Goldbrand', center: true }]).map((r) => r.text);
    assert.ok(idRows.some((txt) => txt.includes('Boethiah')));

    // 8. Single-roll chanceOverride in rollEsRelicForContext
    assert.equal(rollEsRelicForContext({ source: 'pile', level: 16, boss: true, chanceOverride: 0.03 }, () => 0.02).length, 1);
    assert.equal(rollEsRelicForContext({ source: 'pile', level: 16, boss: true, chanceOverride: 0.03 }, () => 0.04).length, 0);

    // 9. registerTakeListener records ES Relic on tellTaken
    newGameModSaveRecords();
    const takenBag = [];
    const ring = mintEsRelic('ring-of-phynaster', { identified: false });
    addItem(takenBag, ring);
    tellTaken(ring);
    assert.deepEqual(esRelicFoundIds(), ['ring-of-phynaster']);
  } finally {
    setEsRelicClock(null);
  }
});

test('ES Relics Wave 1 playtest fixes: HUD buff cards, Boots screen blind scaling, applyTransfer Mercantile refresh, fatigue x64, and debug snapshot', () => {
  let simMin = 2000;
  setEsRelicClock(() => simMin);
  try {
    const player = makePlayer();
    const phial = mintEsRelic('white-phial');
    const lamp = mintEsRelic('lamp-of-satakalaam');
    const flask = mintEsRelic('flask-of-lillandril');
    const boots = mintEsRelic('boots-of-blinding-speed');
    const awl = mintEsRelic('zenithars-blessed-awl');
    const ewer = mintEsRelic('everflow-ewer');
    player.items.push(phial, lamp, flask, boots, ewer);

    // 1. HUD buff cards for Fury, Lamp, Lillandril + expiry
    useItem(phial, player.items, { entity: player, target: 'fury', chooseTarget: true });
    useItem(lamp, player.items, { entity: player });
    useItem(flask, player.items, { entity: player });
    let chips = esRelicHudChips(player, simMin);
    assert.ok(chips.some((c) => c.key === 'mod:esrelic:phial-fury' && c.foot === '10m' && c.lines.length > 0));
    assert.ok(chips.some((c) => c.key === 'mod:esrelic:lamp' && c.foot === '3h 0m' && c.lines.length > 0));
    assert.ok(chips.some((c) => c.key === 'mod:esrelic:lillandril' && c.foot === '20m' && c.lines.length > 0));

    // Phial Ward card after cooldown reset
    resetEsRelicCooldowns();
    useItem(phial, player.items, { entity: player, target: 'ward', chooseTarget: true });
    chips = esRelicHudChips(player, simMin);
    assert.ok(chips.some((c) => c.key === 'mod:esrelic:phial-ward' && c.foot === '10m'));

    // 2. Boots of Blinding Speed screen overlay scales smoothly with MR -> 0 at 100% MR
    assert.equal(bootsBlindingState(player).worn, false);
    assert.equal(bootsBlindingState(player).overlayAlpha, 0);

    equipItem(player, boots);
    computeEntityMods(player); // 25% (phialWard) + 30% (lillandril) = 55% MR
    const midBlind = bootsBlindingState(player);
    assert.equal(midBlind.worn, true);
    assert.equal(midBlind.effectiveMr, 55);
    assert.ok(midBlind.overlayAlpha > 0.35 && midBlind.overlayAlpha < 0.45);
    assert.ok(esRelicHudChips(player, simMin).some((c) => c.key === 'mod:esrelic:boots-blind' && c.kind === 'warn'));

    player.career = { immunityFlags: EFFECT_FLAGS.Magic }; // 100% MR
    const clearBlind = bootsBlindingState(player);
    assert.equal(clearBlind.effectiveMr, 100);
    assert.equal(clearBlind.overlayAlpha, 0);
    assert.equal(clearBlind.dmgPenaltyPct, 0);
    assert.ok(esRelicHudChips(player, simMin).some((c) => c.key === 'mod:esrelic:boots-blind' && c.kind === 'buff' && c.foot === '+100'));

    // 3. applyTransfer immediately updates displaySkillValue(Mercantile)
    player.career = null;
    const baseMerc = displaySkillValue(player, SKILLS.Mercantile);
    const groundPile = [awl];
    applyTransfer(awl, { amount: 1 }, groundPile, player.items, { entity: player, toPlayer: true });
    assert.equal(displaySkillValue(player, SKILLS.Mercantile), baseMerc + 10);
    applyTransfer(awl, { amount: 1 }, player.items, groundPile, { entity: player, fromLocal: true });
    assert.equal(displaySkillValue(player, SKILLS.Mercantile), baseMerc);

    // 4. Everflow Ewer restores 20 * FATIGUE_MULTIPLIER fatigue points
    player.fatigue = 100;
    useItem(ewer, player.items, { entity: player });
    assert.equal(player.fatigue, 100 + 20 * FATIGUE_MULTIPLIER);

    // 5. Debug snapshot contains live values
    const snap = esRelicDebugSnapshot(player, simMin);
    assert.equal(snap.speed.foldMod, 100);
    assert.equal(snap.mysticism.foldMod, 15);
    assert.equal(snap.absorption.esRelicPassivePct, 10);
    assert.equal(snap.absorption.esRelicActivePct, 40);
  } finally {
    setEsRelicClock(null);
  }
});

test('ES Relics Wave 2: all 20 new relics (Folium, Xarxes, Totem, Eye of Baan Dar, 7 weapons, 2 shields, 3 armor, 4 jewellery) & thematic rolls', () => {
  let simMin = 3000;
  setEsRelicClock(() => simMin);
  try {
    const player = makePlayer();
    player.stats.intelligence = 99;
    player.stats.willpower = 98;
    player.stats.personality = 97;

    // 1. Folium Discognitum (+3 Int/Wil/Per with >100 overflow + save roundtrip)
    const folium = mintEsRelic('folium-discognitum');
    player.items.push(folium);
    useItem(folium, player.items, { entity: player });
    assert.ok(!player.items.includes(folium));
    assert.equal(liveStat(player, 'intelligence'), 102);
    assert.equal(liveStat(player, 'willpower'), 101);
    assert.equal(liveStat(player, 'personality'), 100);

    const saved = modSaveRecords();
    newGameModSaveRecords();
    computeEntityMods(player);
    assert.equal(liveStat(player, 'intelligence'), 100);
    restoreModSaveRecords(saved);
    computeEntityMods(player);
    assert.equal(liveStat(player, 'intelligence'), 102);

    // 2. Mysterium Xarxes (+8 Destruction & 30% fire backlash)
    const xarxes = mintEsRelic('mysterium-xarxes');
    player.items.push(xarxes);
    player.health = 100;
    const xRes = useItem(xarxes, player.items, { entity: player, rolls: () => 0.1 });
    assert.ok(!player.items.includes(xarxes));
    assert.equal(player.skills[SKILLS.Destruction], 88);
    assert.equal(player.health, 20);
    assert.ok(xRes.text.includes('80'));

    // 3. Totem of Claw and Fang (mortal +10 Crit vs beast +15 Speed, +25% blow, HUD card)
    const totem = mintEsRelic('totem-of-claw-and-fang');
    player.items.push(totem);
    computeEntityMods(player);
    assert.equal(player._mods.skills[SKILLS.CriticalStrike], 10);
    assert.equal(esRelicHudChips(player, simMin).some((c) => c.key === 'mod:esrelic:totem-beast'), false);

    player.isInBeastForm = true;
    computeEntityMods(player);
    assert.equal(player._mods.stats.speed, 15);
    assert.equal(weaponBlowMods(null, 100, player, {}, {}), 125);
    assert.ok(esRelicHudChips(player, simMin).some((c) => c.key === 'mod:esrelic:totem-beast'));
    player.isInBeastForm = false;

    // 4. Eye of Baan Dar (+15 Pickpocket/Stealth pack + 6h CD active +30 Stealth / +25% ambush + HUD card)
    const eye = mintEsRelic('eye-of-baan-dar');
    player.items.push(eye);
    computeEntityMods(player);
    assert.equal(player._mods.skills[SKILLS.Pickpocket], 15);
    assert.equal(player._mods.skills[SKILLS.Stealth], 15);
    useItem(eye, player.items, { entity: player });
    assert.equal(player._mods.skills[SKILLS.Stealth], 45);
    assert.ok(esRelicHudChips(player, simMin).some((c) => c.key === 'mod:esrelic:eye-baan-dar' && c.foot === '20m'));
    const eyeCd = useItem(eye, player.items, { entity: player });
    assert.equal(eyeCd.refused, true);
    simMin = 3025;
    computeEntityMods(player);
    assert.equal(player._mods.skills[SKILLS.Stealth], 15);
    assert.equal(esRelicHudChips(player, simMin).some((c) => c.key === 'mod:esrelic:eye-baan-dar'), false);

    // 5. Wave-2 Weapons
    const scourge = mintEsRelic('scourge');
    const fang = mintEsRelic('fang-of-haynekhtnamet');
    const soulSword = mintEsRelic('soul-sword');
    const skullCrusher = mintEsRelic('skull-crusher');
    const bladeWoe = mintEsRelic('blade-of-woe');
    const crescent = mintEsRelic('daedric-crescent');
    const magebane = mintEsRelic('magebane');

    assert.equal(weaponBlowMods(scourge, 100, player, { mobileType: 27, team: 'Daedra' }, {}), 125); // Fire Daedra
    assert.equal(weaponBlowMods(scourge, 100, player, { mobileType: 0, team: 'Vermin' }, {}), 100);
    assert.equal(weaponBlowMods(fang, 100, player, {}, {}), 120);
    assert.equal(weaponBlowMods(soulSword, 100, player, { mobileType: 15, team: 'Undead' }, {}), 130);
    assert.equal(weaponBlowMods(soulSword, 100, player, { mobileType: 0, team: 'Vermin' }, {}), 120);
    assert.equal(weaponDamageMods(skullCrusher, 100), 120);
    assert.equal(weaponDamageMods(crescent, 100), 115);
    assert.equal(weaponBlowMods(bladeWoe, 100, player, {}, { unaware: true }), 135);
    assert.equal(weaponBlowMods(bladeWoe, 100, player, {}, { unaware: false }), 100);

    player.items.push(magebane);
    equipItem(player, magebane);
    computeEntityMods(player);
    assert.equal(player._mods.resist.magic, 15);

    // 6. Wave-2 Shields, Armor & Jewellery
    const chorrol = mintEsRelic('escutcheon-of-chorrol');
    const crusader = mintEsRelic('shield-of-the-crusader');
    const bearclaw = mintEsRelic('helm-of-oreyn-bearclaw');
    const randagulf = mintEsRelic('fists-of-randagulf');
    const apostle = mintEsRelic('boots-of-the-apostle');
    const mentors = mintEsRelic('mentors-ring');
    const denstagmer = mintEsRelic('denstagmers-ring');
    const barilzar = mintEsRelic('barilzars-mazed-band');
    const torug = mintEsRelic('armlet-of-torug');

    player.items.push(chorrol, bearclaw, randagulf, apostle, mentors, torug);
    equipItem(player, chorrol);
    equipItem(player, bearclaw);
    equipItem(player, randagulf);
    equipItem(player, apostle);
    equipItem(player, mentors);
    equipItem(player, torug);
    computeEntityMods(player);

    assert.equal(player._mods.stats.endurance, 30); // +10 chorrol +20 bearclaw
    assert.equal(player._mods.stats.agility, 50); // +20 bearclaw +20 randagulf +10 apostle
    assert.equal(player._mods.stats.strength, 35); // +20 randagulf +15 torug
    assert.equal(player._mods.stats.intelligence, 12); // +2 Folium overflow +10 mentors
    assert.equal(player._mods.stats.willpower, 26); // +1 Folium overflow +10 mentors +15 torug
    assert.equal(player._mods.skills[SKILLS.HandToHand], 15);
    assert.equal(player._mods.fallLess, 0.5);
    assert.equal(player._mods.armorParts[0], 4); // +2 chorrol +2 torug

    // Escutcheon of Chorrol -15% incoming damage
    player.health = 100;
    hurtPlayer(player, 100);
    assert.equal(player.health, 15); // took 85 damage

    // Crusader, Denstagmer, Barilzar
    player.items.push(crusader, denstagmer, barilzar);
    equipItem(player, crusader);
    equipItem(player, denstagmer);
    equipItem(player, barilzar);
    computeEntityMods(player);
    assert.equal(player._mods.skills[SKILLS.Restoration], 10);
    assert.equal(player._mods.skills[SKILLS.Mysticism], 15);
    assert.equal(player._mods.resist.fire, 30);
    assert.equal(player._mods.resist.frost, 30);
    assert.equal(player._mods.resist.shock, 30);

    // 7. Thematic Wave-2 pool roll (OrcStronghold)
    const orcRoll = rollEsRelicForContext({ source: 'foe', level: 16, dungeonType: DUNGEON_TYPES.OrcStronghold, titled: true, chanceOverride: 1 }, () => 0);
    assert.equal(orcRoll.length, 1);
    assert.ok(['helm-of-oreyn-bearclaw', 'armlet-of-torug', 'fists-of-randagulf', 'scourge', 'skull-crusher'].includes(orcRoll[0].esArtifact));
  } finally {
    setEsRelicClock(null);
  }
});

test('ES Relics Wave 3: 67/67 catalog, 3 surgical hooks, Rourken Steamguards Active Block ON/OFF safety, HUD cards & save roundtrip', () => {
  assert.equal(ES_RELIC_RECORDS.length, 67);
  assert.equal(ES_RELIC_RECORDS.filter((r) => r.wave === 3).length, 27);

  let clock = 720; // Noon (day)
  setEsRelicClock(() => clock);
  try {
    const player = makePlayer({
      health: 100,
      maxHealth: 200,
      magicka: 100,
      maxMagicka: 200,
      fatigue: 8000,
      maxFatigue: 9000,
    });
    computeEntityMods(player);

    // 1. Everflame Torch: light source, eternal burn, +15 warmth, HUD card
    const torch = mintEsRelic('everflame-torch');
    assert.equal(isLightSource(torch), true);
    player.items.push(torch);
    const litRes = useItem(torch, player.items, { entity: player });
    assert.equal(litRes.kind, 'lit');
    assert.equal(player.lightSource, torch);
    assert.equal(player._mods.warmth, 15);
    const startCond = torch.currentCondition;
    tickPlayerTorch(player, 25, { fromItems: true });
    assert.equal(torch.currentCondition, startCond);
    assert.ok(esRelicHudChips(player, clock).some((c) => c.key === 'mod:esrelic:everflame'));
    useItem(torch, player.items, { entity: player });
    assert.equal(player.lightSource, null);

    // 2. Staff of Worms & Bloodworm Helm: custom -47 Animate Dead & -25% Necro cost
    const worms = mintEsRelic('staff-of-worms');
    const bwHelm = mintEsRelic('bloodworm-helm');
    assert.equal(enchantmentParamName('CastWhenUsed', -47), 'Animate Dead');
    const dummyNecroSpell = {
      index: -47,
      name: 'Animate Dead',
      rangeType: 1,
      necro: true,
      effects: [{ type: 20, subType: 0, durationBase: 5, durationMod: 1, durationPerLevel: 1, chanceBase: 0, chanceMod: 0, chancePerLevel: 1, magnitudeBaseLow: 10, magnitudeBaseHigh: 20, magnitudeLevelBase: 0, magnitudeLevelHigh: 0, magnitudePerLevel: 1 }],
    };
    const baseCost = calculateCastCost(dummyNecroSpell, player).sp;
    player.items.push(worms, bwHelm);
    equipItem(player, bwHelm);
    computeEntityMods(player);
    assert.equal(player._mods.skills[SKILLS.Mysticism], 15);
    const reducedCost = calculateCastCost(dummyNecroSpell, player).sp;
    assert.equal(reducedCost, Math.max(1, Math.round(baseCost * 0.75)));

    // 3. Rourken Steamguards: Active Block ON (Timed Parry) vs Active Block OFF (Classic Vent fallback)
    const steamguards = mintEsRelic('rourken-steamguards');
    player.items.push(steamguards);
    equipItem(player, steamguards);
    computeEntityMods(player);
    assert.equal(player._mods.stats.endurance, 10);
    assert.equal(player._mods.armorParts[0], 2);

    // 3a. Active Block ON -> Timed Parry listener fires via resolveIncomingBlock
    setPref('activeBlock', true);
    resetActiveBlock();
    const foe = { health: 60, maxHealth: 60, isPlayer: false };
    const sword = mintEsRelic('dawnfang-duskfang');
    player.items.push(sword);
    equipItem(player, sword);
    player.fatigue = 2000;
    stepActiveBlock(0.016, { inputHeld: true, entity: player, weapon: sword, shield: null });
    const parryRes = resolveIncomingBlock({
      damage: 30,
      attackerPos: [0, 0, 2],
      playerPos: [0, 0, 0],
      playerYaw: 0,
      playerEntity: player,
      foeEntity: foe,
      weapon: sword,
      shield: null,
    });
    assert.equal(parryRes.outcome, 'parry');
    assert.equal(foe.health, 35); // 60 - 25 steam burst
    assert.ok(player.fatigue >= 2000 + 20 * FATIGUE_MULTIPLIER);
    assert.ok(esRelicHudChips(player, clock).some((c) => c.key === 'mod:esrelic:rourken' && c.foot === '25'));

    // 3b. Active Block OFF -> safe classic fallback (-12% incoming dmg & +10 Fatigue on hit, 10s CD)
    setPref('activeBlock', false);
    resetSteamVentCooldownForTest();
    player.health = 100;
    player.fatigue = 2000;
    hurtPlayer(player, 100);
    assert.equal(player.health, 12); // took 88 damage (-12%)
    assert.equal(player.fatigue, 2000 + 10 * FATIGUE_MULTIPLIER);
    assert.ok(esRelicHudChips(player, clock).some((c) => c.key === 'mod:esrelic:rourken' && c.foot === '-12%'));
    setPref('activeBlock', true);

    // 4. Stendarr's Hammer: 85kg weight, +65% dmg, -15 Fatigue per hit
    const hammer = mintEsRelic('stendarrs-hammer');
    assert.equal(effectiveUnitWeightInKg(hammer), 85);
    assert.equal(weaponDamageMods(hammer, 100), 165);
    player.items.push(hammer);
    equipItem(player, hammer);
    player.fatigue = 5000;
    calculateAttackDamage(player, foe, { weapon: hammer, rolls: () => 0.01 });
    assert.equal(player.fatigue, 5000 - 15 * FATIGUE_MULTIPLIER);

    // 5. Dawnfang & Duskfang: +20 elemental dmg + 12-kill Superior +8 HP heal
    equipItem(player, sword);
    assert.equal(weaponBlowMods(sword, 50, player, foe, {}), 70);
    const killFoe = { health: 1, maxHealth: 60, mobileType: 0 };
    for (let i = 0; i < 12; i++) {
      killFoe.health = 1;
      calculateAttackDamage(player, killFoe, { weapon: sword, rolls: () => 0.01 });
    }
    player.health = 100;
    calculateAttackDamage(player, foe, { weapon: sword, rolls: () => 0.01 });
    assert.equal(player.health, 108);
    assert.ok(esRelicHudChips(player, clock).some((c) => c.key === 'mod:esrelic:dawnfang' && c.foot === '★'));

    // 6. Esoteric Environment Greaves: -30% dmg when Fatigue > 50%
    const greaves = mintEsRelic('esoteric-greaves');
    player.items.push(greaves);
    equipItem(player, greaves);
    player.fatigue = 9000;
    player.health = 100;
    hurtPlayer(player, 100);
    assert.equal(player.health, 30); // took 70 damage (-30%)
    assert.ok(esRelicHudChips(player, clock).some((c) => c.key === 'mod:esrelic:esoteric' && c.kind === 'buff'));

    // 7. Torc of Tonal Constancy & Gambolpuddy magic round + HUD cards
    const torc = mintEsRelic('torc-of-tonal-constancy');
    const gambol = mintEsRelic('gambolpuddy');
    player.items.push(torc, gambol);
    equipItem(player, torc);
    equipItem(player, gambol);
    player.fatigue = 1000; // < 50%
    player.magicka = 50; // < 50%
    runMagicRoundsFor(player, clock, clock + 1, { sinks: {} });
    assert.equal(player.magicka, 53);
    assert.equal(player.fatigue, 1000 + 5 * FATIGUE_MULTIPLIER);
    const chips = esRelicHudChips(player, clock + 1);
    assert.ok(chips.some((c) => c.key === 'mod:esrelic:torc-tonal'));
    assert.ok(chips.some((c) => c.key === 'mod:esrelic:gambolpuddy'));

    // 8. Stag Prince Bow + Velothi Ur-Mage's Amulet + Spellturn Cloak + Mantle of Woe
    const stagBow = mintEsRelic('stag-prince-bow');
    const velothi = mintEsRelic('velothi-ur-mage-amulet');
    const cloak = mintEsRelic('spellturn-cloak');
    const mantle = mintEsRelic('mantle-of-woe');
    player.items.push(stagBow, velothi, cloak, mantle);
    equipItem(player, stagBow);
    const beast = { health: 1, maxHealth: 20, mobileType: 0 };
    for (let i = 0; i < 10; i++) {
      beast.health = 1;
      calculateAttackDamage(player, beast, { weapon: stagBow, arrow: true, rolls: () => 0.01 });
    }
    equipItem(player, velothi);
    equipItem(player, cloak);
    equipItem(player, mantle);
    computeEntityMods(player);
    assert.equal(player._mods.magicka, 100);
    assert.equal(player._mods.skills[SKILLS.Destruction], 15);
    assert.equal(spellPowerMult(player, foe), 1.25);
    assert.equal(spellPierce(player, foe), 15); // +15 velothi
    assert.equal(weaponBlowMods(stagBow, 100, player, foe, {}), 26); // 100 * 1.05 * 0.25 = 26

    // 9. ModSaveData roundtrip for Wave 3 fields
    const saved = modSaveRecords();
    newGameModSaveRecords();
    assert.equal(esRelicDebugSnapshot(player, clock).stagBeastKills, 0);
    restoreModSaveRecords(saved);
    const restoredSnap = esRelicDebugSnapshot(player, clock);
    assert.equal(restoredSnap.stagBeastKills, 10);
    assert.equal(restoredSnap.dawnfang.count, 12);
    assert.ok(restoredSnap.gambolpuddy?.plusStat);
  } finally {
    resetActiveBlock();
    setPref('activeBlock', true);
    setEsRelicClock(null);
  }
});

test('ES Relics Wave 2 & 3 audit fixes: magicka leech on strike, fatigue/magicka clamp on equip swap, FeatherWeight 0.25kg & no double-counted skills', () => {
  const player = makePlayer({
    health: 150,
    maxHealth: 200,
    magicka: 20,
    maxMagicka: 200,
    fatigue: 4000,
  });
  defineLiveMaxMagicka(player);
  computeEntityMods(player);

  // 1. Magicka Leech on Fang, Magebane, Scourge, Cleaver (even vs 0-MP Fire Daedra) & Fatigue Leech on Dragonsword
  const fireDaedra = { health: 200, maxHealth: 200, magicka: 0, mobileType: 29 };
  const fang = mintEsRelic('fang-of-haynekhtnamet');
  const magebane = mintEsRelic('magebane');
  const scourge = mintEsRelic('scourge');
  const cleaver = mintEsRelic('cleaver-of-st-felms');
  const dragonsword = mintEsRelic('dragonsword-of-lainlyn');

  player.items.push(fang, magebane, scourge, cleaver, dragonsword);

  equipItem(player, fang);
  player.magicka = 20;
  calculateAttackDamage(player, fireDaedra, { weapon: fang, rolls: () => 0.01 });
  assert.equal(player.magicka, 32); // +12 MP

  equipItem(player, magebane);
  calculateAttackDamage(player, fireDaedra, { weapon: magebane, rolls: () => 0.01 });
  assert.equal(player.magicka, 47); // +15 MP

  equipItem(player, scourge);
  calculateAttackDamage(player, fireDaedra, { weapon: scourge, rolls: () => 0.01 });
  assert.equal(player.magicka, 57); // +10 MP

  equipItem(player, cleaver);
  calculateAttackDamage(player, fireDaedra, { weapon: cleaver, rolls: () => 0.01 });
  assert.equal(player.magicka, 69); // +12 MP

  equipItem(player, dragonsword);
  player.fatigue = 3000;
  calculateAttackDamage(player, fireDaedra, { weapon: dragonsword, rolls: () => 0.01 });
  assert.equal(player.fatigue, 3000 + 10 * FATIGUE_MULTIPLIER);

  // 2. FeatherWeight 0.25kg on Skull Crusher & Cleaver of St. Felms
  const skull = mintEsRelic('skull-crusher');
  assert.equal(effectiveUnitWeightInKg(skull), 0.25);
  assert.equal(effectiveUnitWeightInKg(cleaver), 0.25);

  // 3. Shield (+10 End) -> 2H Magebane swap immediately clamps fatigue down to new maxFatigue(player)
  const chorrol = mintEsRelic('escutcheon-of-chorrol');
  player.items.push(chorrol);
  equipItem(player, chorrol);
  const boostedMaxFat = maxFatigue(player);
  player.fatigue = boostedMaxFat;
  equipItem(player, magebane); // 2H unequips shield
  const droppedMaxFat = maxFatigue(player);
  assert.ok(droppedMaxFat < boostedMaxFat);
  assert.equal(player.fatigue, droppedMaxFat);

  // 4. Mantle of Woe (+100 Max Magicka) unequip immediately clamps magicka
  const mantle = mintEsRelic('mantle-of-woe');
  player.items.push(mantle);
  equipItem(player, mantle);
  player.magicka = player.maxMagicka;
  assert.ok(player.maxMagicka >= 100);
  unequipItem(player, mantle);
  assert.equal(player.magicka, player.maxMagicka);

  // 5. Moon Reiver & Dagger of Symmachus do NOT double-count +15 in esRelicsWave1 fold
  const moonReiver = mintEsRelic('moon-reiver');
  const symmachus = mintEsRelic('dagger-of-symmachus');
  player.items.push(moonReiver, symmachus);
  equipItem(player, moonReiver);
  assert.equal(player._mods.skills[SKILLS.LongBlade] ?? 0, 0);
  equipItem(player, symmachus);
  assert.equal(player._mods.skills[SKILLS.ShortBlade] ?? 0, 0);
  assert.equal(player._mods.skills[SKILLS.CriticalStrike], 15);

  // 6. Save-restore rebuildEquipState must NOT clip saved fatigue/magicka before activeEffects/ExtraSpellPts restore
  player.fatigue = maxFatigue(player) + 500;
  player.magicka = player.maxMagicka + 50;
  rebuildEquipState(player);
  assert.equal(player.fatigue, maxFatigue(player) + 500);
  assert.equal(player.magicka, player.maxMagicka + 50);
});

test('ES Relics Wave 3 playtest bugfix round: torch visibility, Moon Reiver & Dawnfang models, Worms/Sheogorath spells, Bloodworm cost, Ruin procs, Sunburn & Spellturn HUD', () => {
  let clock = 720; // Noon
  setEsRelicClock(() => clock);
  const prevPassive = setPassiveSpecialsHost({
    now: () => clock,
    isInside: () => false,
    inPrison: () => false,
    isHolyPlace: () => false,
  });
  try {
    const player = makePlayer({
      health: 120,
      maxHealth: 200,
      magicka: 100,
      maxMagicka: 250,
      fatigue: 8000,
      maxFatigue: 9000,
    });
    player.skills[SKILLS.Mysticism] = 100;
    computeEntityMods(player);

    // 1. Everflame Torch: recognized by both 2D (isHeldLight) and 3D (isLitTorch)
    const torch = mintEsRelic('everflame-torch');
    assert.equal(isHeldLight(torch), true);
    assert.equal(isLitTorch(torch), true);
    assert.equal(isLitTorch(null), false);

    // 2. Moon Reiver resolves to daedric longsword (not daedric katana)
    const moonReiver = mintEsRelic('moon-reiver');
    assert.equal(dfWeaponShape(moonReiver, WEAPONS), 'longsword');
    const swordPool = [
      { id: 'daedric katana', type: 1, model: 'w/katana.nif', enchanted: false },
      { id: 'daedric longsword', type: 1, model: 'w/longsword.nif', enchanted: false },
      { id: 'dwarven longsword', type: 1, model: 'w/dw_longsword.nif', enchanted: false },
      { id: 'ebony saber', type: 1, model: 'w/eb_saber.nif', enchanted: false },
    ];
    assert.equal(
      pickWeaponRecord(swordPool, dfWeaponToMw(moonReiver, WEAPONS), 'Daedric', { shape: dfWeaponShape(moonReiver, WEAPONS) }).id,
      'daedric longsword',
    );

    // 3. Dawnfang & Duskfang flips glowSet, mwShapeOverride, mwMaterialOverride & fpWeaponKey day <-> night
    const dawnfang = mintEsRelic('dawnfang-duskfang');
    player.items.push(dawnfang);
    equipItem(player, dawnfang);
    computeEntityMods(player);
    assert.equal(dawnfang.glowSet, 'fire3');
    assert.equal(dawnfang.mwShapeOverride, 'longsword');
    assert.equal(dawnfang.mwMaterialOverride, 'Dwarven');
    const dayKey = fpWeaponKey(dawnfang, false);
    clock = 60; // 01:00 AM (night)
    computeEntityMods(player);
    assert.equal(dawnfang.glowSet, 'frost3');
    assert.equal(dawnfang.mwShapeOverride, 'saber');
    assert.equal(dawnfang.mwMaterialOverride, 'Ebony');
    const nightKey = fpWeaponKey(dawnfang, false);
    assert.notEqual(dayKey, nightKey);
    assert.deepEqual(itemFindings(dawnfang), []);
    assert.ok(validLootItem(dawnfang));
    clock = 720; // Back to noon

    // 4. Staff of Worms (-47) has 50% base cast chance + 2%/level scaling
    const worms = mintEsRelic('staff-of-worms');
    let readiedWorms = null;
    doItemEnchantmentPayloads(PAYLOAD.Used, worms, {
      entity: player,
      ctx: { setReadySpell: (rec) => { readiedWorms = rec; } },
    });
    assert.equal(readiedWorms?.index, -47);
    assert.equal(readiedWorms?.effects?.[0]?.chanceBase, 50);
    assert.equal(readiedWorms?.effects?.[0]?.chanceMod, 2);
    assert.equal(readiedWorms?.effects?.[0]?.chancePerLevel, 1);
    assert.ok((readiedWorms?.effects?.[0]?.magnitudeLevelBase ?? 0) > 0);

    // 5. Staff of Sheogorath (-50) uses Ranged Paralyze (NOT Disintegrate 35)
    const sheo = mintEsRelic('staff-of-sheogorath');
    assert.equal(sheo.enchantments[0].param, -50);
    assert.equal(enchantmentCost('CastWhenUsed', -50), 1620);
    let readiedSheo = null;
    doItemEnchantmentPayloads(PAYLOAD.Used, sheo, {
      entity: player,
      ctx: { setReadySpell: (rec) => { readiedSheo = rec; } },
    });
    assert.equal(readiedSheo?.index, -50);
    assert.equal(readiedSheo?.rangeType, 2);
    assert.equal(readiedSheo?.effects?.[0]?.type, 0);
    assert.equal(readiedSheo?.effects?.[0]?.subType, 255);

    // 6. Ruin's Edge triggers all 5 chaos procs cleanly
    const ruinsEdge = mintEsRelic('ruins-edge');
    player.items.push(ruinsEdge);
    equipItem(player, ruinsEdge);
    const origRandom = Math.random;
    try {
      for (const [idx, rVal] of [0.05, 0.25, 0.45, 0.65, 0.85].entries()) {
        Math.random = () => rVal;
        const target = { health: 100, maxHealth: 100, magicka: 50, mobileType: 0 };
        player.health = 100;
        player.magicka = 50;
        player.fatigue = 3000;
        calculateAttackDamage(player, target, { weapon: ruinsEdge, arrow: true, rolls: () => 0.01 });
        if (idx === 1) assert.equal(player.magicka, 65);
        if (idx === 2) assert.equal(player.fatigue, 3000 + 15 * FATIGUE_MULTIPLIER);
        if (idx === 3) assert.equal(player.health, 112);
      }
    } finally {
      Math.random = origRandom;
    }

    // 7. Bloodworm Helm with Mysticism=100 (display=115) prices Mass Animate Dead safely (not 4 MP!)
    const bwHelm = mintEsRelic('bloodworm-helm');
    player.items.push(bwHelm);
    equipItem(player, bwHelm);
    computeEntityMods(player);
    assert.equal(displaySkillValue(player, SKILLS.Mysticism), 115);
    const madCost = calculateCastCost(massAnimateDeadSpell(), player).sp;
    assert.ok(madCost > 50, `Expected Mass Animate Dead cost > 50, got ${madCost}`);

    // 8. Darksun Shield & Mantle of Woe sunlight HUD card + 4-round burn
    const darksun = mintEsRelic('darksun-shield');
    const mantle = mintEsRelic('mantle-of-woe');
    player.items.push(darksun, mantle);
    equipItem(player, darksun);
    equipItem(player, mantle);
    computeEntityMods(player);
    const sunChips = esRelicHudChips(player, clock);
    assert.ok(sunChips.some((c) => c.key === 'mod:esrelic:sunburn' && c.foot === '-12 HP'));
    let sunHurt = 0;
    runMagicRoundsFor(player, clock + 3, clock + 4, {
      sinks: { hurt: (n) => { sunHurt += n; } },
    });
    assert.equal(sunHurt, 10); // 5 * 2 worn sunlight relics (plus 1 each from DFU UserTakesDamage when hosted)

    // 9. Spellturn Cloak emits +15% Spell Absorption HUD chip & snapshot field
    const cloak = mintEsRelic('spellturn-cloak');
    player.items.push(cloak);
    equipItem(player, cloak);
    computeEntityMods(player);
    assert.ok(esRelicHudChips(player, clock).some((c) => c.key === 'mod:esrelic:spellturn' && c.foot === '+15%'));
    assert.equal(esRelicDebugSnapshot(player, clock).absorption.spellturnCloakPct, 15);

    // 10. Esoteric Environment Greaves: -30% dmg & -10 Fatigue when > 50% Fatigue
    const greaves = mintEsRelic('esoteric-greaves');
    player.items.push(greaves);
    equipItem(player, greaves);
    player.fatigue = maxFatigue(player);
    player.health = 100;
    hurtPlayer(player, 100);
    assert.equal(player.health, 30);
    assert.equal(player.fatigue, maxFatigue(player) - 10 * FATIGUE_MULTIPLIER);
  } finally {
    setPassiveSpecialsHost(prevPassive);
    setEsRelicClock(null);
  }
});

test('ES Relics Dev+GD polish pass: Cleaver 1H, Gambolpuddy instant roll, land pools, Codex 67 rows, HUD cards, card progress & save/load computeEntityMods', () => {
  setEsRelicClock(() => 1000);
  try {
    const player = makePlayer({ level: 20 });

    // 1. Cleaver of St. Felms is 1H Battle Axe (templateIndex 127, ITEM_HANDS.Either)
    const cleaver = mintEsRelic('cleaver-of-st-felms');
    assert.equal(cleaver.templateIndex, 127);
    assert.equal(getItemHands(cleaver), ITEM_HANDS.Either);

    // 2. Gambolpuddy rolls its +25/-15 stats immediately on equip (before magicRound)
    const gambol = mintEsRelic('gambolpuddy');
    player.items.push(gambol);
    equipItem(player, gambol);
    const gambolStats = Object.values(player._mods?.stats ?? {});
    assert.ok(gambolStats.includes(25), 'gambolPlus (+25) applied on equip');
    assert.ok(gambolStats.includes(-15), 'gambolMinus (-15) applied on equip');

    // 3. King Orgnum's Coffer & Everflow Ewer can drop from land dungeon pools too (not sea-locked)
    const castleSeen = new Set();
    const templeSeen = new Set();
    let seed = 1337;
    const prng = () => {
      seed = (seed * 1664525 + 1013904223) >>> 0;
      return seed / 4294967296;
    };
    for (let i = 0; i < 400; i += 1) {
      newGameModSaveRecords();
      const r1 = rollEsRelicForContext(
        { source: 'foe', level: 16, dungeonType: DUNGEON_TYPES.RuinedCastle, titled: true, chanceOverride: 1 },
        prng,
      );
      if (r1[0]) castleSeen.add(r1[0].esArtifact);

      newGameModSaveRecords();
      const r2 = rollEsRelicForContext(
        { source: 'foe', level: 16, dungeonType: DUNGEON_TYPES.DesecratedTemple, titled: true, chanceOverride: 1 },
        prng,
      );
      if (r2[0]) templeSeen.add(r2[0].esArtifact);
    }
    assert.ok(castleSeen.has('king-orgnums-coffer'), 'RuinedCastle pool includes king-orgnums-coffer');
    assert.ok(templeSeen.has('everflow-ewer'), 'DesecratedTemple pool includes everflow-ewer');

    // 4. Codex rows: 67 entries with localized hints and found status tracking
    newGameModSaveRecords();
    const rowsBefore = esRelicCodexRows();
    assert.equal(rowsBefore.length, 67);
    assert.ok(rowsBefore.every((r) => typeof r.hint === 'string' && r.hint.length > 0 && r.found === false));
    noteEsRelicFind(cleaver);
    const rowsAfter = esRelicCodexRows();
    assert.equal(rowsAfter.find((r) => r.id === 'cleaver-of-st-felms')?.found, true);

    // 5. Card progress lines for Orgnum's Coffer & White Phial
    const coffer = mintEsRelic('king-orgnums-coffer');
    const cofferLines = esRelicCardLines(coffer);
    assert.ok(cofferLines.some((l) => /25.*000|0\s*\//.test(l)), 'Orgnum card shows gold progress');
    const phial = mintEsRelic('white-phial');
    const phialLines = esRelicCardLines(phial);
    assert.ok(phialLines.length >= 2, 'White Phial card shows current draught line');

    // 6. New HUD chips: Moon Reiver burden, Pale Order, Shadowrend pierce, Chorrol reflect
    const plateChest = {
      group: 'Armor',
      templateIndex: 102,
      material: 0x0200,
      hits: 100,
      maxHits: 100,
    };
    const moonReiver = mintEsRelic('moon-reiver');
    const paleOrder = mintEsRelic('ring-of-pale-order');
    const shadowrend = mintEsRelic('shadowrend');
    const chorrol = mintEsRelic('escutcheon-of-chorrol');
    player.items.push(plateChest, moonReiver, paleOrder, shadowrend, chorrol);
    equipItem(player, plateChest);
    equipItem(player, moonReiver);
    equipItem(player, paleOrder);
    equipItem(player, chorrol);
    const chipKeys1H = new Set(esRelicHudChips(player, 1000).map((c) => c.key));
    assert.ok(chipKeys1H.has('mod:esrelic:moon-reiver-pen'));
    assert.ok(chipKeys1H.has('mod:esrelic:pale-order'));
    assert.ok(chipKeys1H.has('mod:esrelic:chorrol'));
    equipItem(player, shadowrend);
    const chipKeys2H = new Set(esRelicHudChips(player, 1000).map((c) => c.key));
    assert.ok(chipKeys2H.has('mod:esrelic:shadowrend'));

    // 7. Save/Load simulation: restoreModSaveRecords + computeEntityMods immediately restores Stag Prince & Dawnfang
    const bow = mintEsRelic('stag-prince-bow');
    const saver = makePlayer({ items: [bow] });
    equipItem(saver, bow);
    const saved = modSaveRecords();
    if (saved?.EsRelicsWave1) saved.EsRelicsWave1.stagBeastKills = 10;

    newGameModSaveRecords();
    const loader = makePlayer({ items: [structuredClone(bow)] });
    rebuildEquipState(loader);
    computeEntityMods(loader);
    assert.equal(loader._mods?.stats?.strength ?? 0, 0, 'Stag Prince strength is 0 before modSaveRecords restore');
    restoreModSaveRecords(saved);
    computeEntityMods(loader);
    assert.equal(loader._mods?.stats?.strength, 5, 'Stag Prince strength restored immediately after save/load');

    const dawn = mintEsRelic('dawnfang-duskfang');
    const dawnSaver = makePlayer({ items: [dawn] });
    equipItem(dawnSaver, dawn);
    const dawnLoader = makePlayer({ items: [structuredClone(dawn)] });
    setEsRelicClock(() => 0); // midnight -> Duskfang
    rebuildEquipState(dawnLoader);
    computeEntityMods(dawnLoader);
    assert.equal(dawnLoader.items[0]?.mwShapeOverride, 'saber');
    assert.equal(dawnLoader.items[0]?.glowSet, 'frost3');
  } finally {
    setEsRelicClock(null);
  }
});

test('ES Relics 0.7.7 release: zero mojibake, White Phial capitalized draught, and Ascension 13-artifact shattering', () => {
  // 1. Zero mojibake in ES_RELIC_RECORDS fallbacks & all 26 locales esrelic.* strings
  for (const rec of ES_RELIC_RECORDS) {
    const joined = `${rec.name} ${rec.loreFallback} ${rec.powerBriefFallback} ${rec.sourceHint}`;
    assert.equal(/вЂ|Р[^\p{L}]|Ð|Ã|â€|\uFFFD/u.test(joined), false, `No mojibake in ${rec.id}`);
  }
  for (const loc of readdirSync('locales')) {
    const csv = readFileSync(`locales/${loc}/Port_Strings.csv`, 'utf8');
    for (const line of csv.split(/\r?\n/)) {
      if (line.startsWith('esrelic.')) {
        assert.equal(/вЂ|Р[^\p{L}]|Ð|Ã|â€|\uFFFD/u.test(line), false, `No mojibake in ${loc}: ${line}`);
      }
    }
  }

  // 2. White Phial current draught fallback is capitalized (never raw lowercase "fury")
  _resetTextManagerForTests();
  const phial = mintEsRelic('white-phial');
  const hero = makePlayer({ items: [phial] });
  useItem(phial, hero.items, { entity: hero, target: 'fury', nowMinute: 500 });
  const lines = esRelicCardLines(phial);
  assert.ok(lines.some((l) => l.includes('Fury') && !l.includes(': fury')), 'White Phial card shows capitalized Fury');

  // 3. Ascension Shattering accepts ES Relics (deduplicated, equipped-protected, mixed with canonical artifacts)
  const asc = makePlayer({ items: [] });
  setDebugFateWeight(asc, REQUIRED_FATE_WEIGHT);
  const eqSword = mintEsRelic('umbra');
  const dupSword = mintEsRelic('umbra');
  asc.items.push(eqSword, dupSword);
  equipItem(asc, eqSword);

  // Add 10 more distinct unequipped ES Relics + 2 canonical artifacts = 13 total unequipped distinct
  const extraIds = [
    'king-orgnums-coffer',
    'white-phial',
    'everflow-ewer',
    'lamp-of-satakalaam',
    'flask-of-lillandril',
    'zenithars-blessed-awl',
    'goldbrand',
    'dawnbreaker',
    'dragonsword-of-lainlyn',
    'ice-blade-of-the-monarch',
  ];
  for (const id of extraIds) asc.items.push(mintEsRelic(id));
  asc.items.push(mintCanonicalArtifact(0), mintCanonicalArtifact(1));

  const scan = scanInventoryArtifactsForApotheosis(asc);
  assert.equal(scan.equippedCount, 1, 'equipped ES Relic is protected');
  assert.equal(scan.distinctUnequippedCount, 13, '11 distinct ES Relics + 2 canonical = 13 distinct unequipped');

  const picked = scan.distinctUnequippedSubTypes
    .slice(0, 13)
    .map((key) => scan.unequippedEntries.find((e) => e.subType === key).item);
  const res = startApotheosisFromArtifacts(asc, picked);
  assert.equal(res.ok, true, 'Ascension shattering succeeds with mixed ES Relics + canonical artifacts');
  assert.equal(asc.apotheosis.sacrificedArtifacts.length, 2);
  assert.equal(asc.apotheosis.sacrificedEsRelics.length, 11);
  for (const item of picked) {
    assert.equal(asc.items.includes(item), false, 'shattered relic removed from inventory');
  }
  assert.equal(asc.items.includes(eqSword), true, 'equipped ES Relic remains in inventory');

  // 4. sacrificedEsRelics round-trips through snapshotPlayer / restorePlayer
  const snap = snapshotPlayer(asc);
  const restored = makePlayer();
  restorePlayer(restored, snap);
  assert.deepEqual(restored.apotheosis.sacrificedEsRelics, asc.apotheosis.sacrificedEsRelics);
});

test('ES Relics Dawnfang & Duskfang: 3D fpArm glowKey & offGlowKey stay synced across save load, day/night transitions, and unload', async () => {
  let clock = 720; // 12:00 PM (day)
  setEsRelicClock(() => clock);
  setPref('weaponGlow', true);
  try {
    const player = makePlayer({ level: 20 });
    const dawnfang = mintEsRelic('dawnfang-duskfang');
    const dawnfangOff = mintEsRelic('dawnfang-duskfang');
    player.items.push(dawnfang, dawnfangOff);
    equipItem(player, dawnfang);

    const cam = () => ({ pos: [0, 0, 0], yaw: 0, pitch: 0, move: { forward: 0, speed: 0, grounded: true } });
    const rig = createFpArm();
    rig.attach(countingRenderer(), cam);
    assert.equal((await rig.build({ race: 'fprace', deps: fixtureBodyDeps(), weapon: dawnfang })).ok, true);
    const run = () => { for (let i = 0; i < 200; i += 1) rig.update(0.05); };

    const fireSpec = glowSpec('fire', 3);
    const frostSpec = glowSpec('frost', 3);

    // 1. Freshly minted/loaded item before syncDawnfangVisuals (no overrides yet)
    rig.setSheathed(false);
    run();
    rig.setWeaponGlow(meshGlow(dawnfang), dawnfang);
    assert.equal(rig.weaponGlow(), fireSpec, 'initial fire3 glow before day overrides');

    // 2. Day sync applies Dwarven/longsword overrides in place
    computeEntityMods(player);
    await rig.setWeapon(dawnfang);
    run();
    rig.setWeaponGlow(meshGlow(dawnfang), dawnfang);
    assert.equal(rig.weaponGlow(), fireSpec, 'fire3 glow stays synced after day overrides');

    // 3. Night transition (01:00 AM) mutates the same item in place to Ebony/saber + frost3
    clock = 60;
    computeEntityMods(player);
    const swap = rig.setWeapon(dawnfang);
    rig.setWeaponGlow(meshGlow(dawnfang), dawnfang);
    assert.equal(rig.weaponGlow(), null, 'mid-swap glow suppressed while old mesh is still bound');
    await swap;
    run();
    assert.equal(rig.weaponGlow(), frostSpec, 'frost3 glow appears once Duskfang mesh is bound');

    // 4. Dual-wield off-hand: same in-place override sync (reset clock to day first)
    clock = 720;
    computeEntityMods(player);
    rig.setHands({ mode: 'dual', lead: 'R' });
    await rig.setOffWeapon(dawnfangOff);
    run();
    rig.setOffWeaponGlow(meshGlow(dawnfangOff), dawnfangOff);
    assert.equal(rig.offWeaponGlow(), fireSpec, 'initial off-hand fire3 glow');
    Object.defineProperty(dawnfangOff, 'glowSet', { value: 'frost3', writable: true, configurable: true, enumerable: true });
    Object.defineProperty(dawnfangOff, 'mwMaterialOverride', { value: 'Ebony', writable: true, configurable: true, enumerable: false });
    Object.defineProperty(dawnfangOff, 'mwShapeOverride', { value: 'saber', writable: true, configurable: true, enumerable: false });
    await rig.setOffWeapon(dawnfangOff);
    run();
    rig.setOffWeaponGlow(meshGlow(dawnfangOff), dawnfangOff);
    assert.equal(rig.offWeaponGlow(), frostSpec, 'off-hand frost3 glow stays synced after in-place overrides');

    // 5. Unload + rebuild clears cached glowItem/glowKey cleanly
    rig.unload();
    assert.equal((await rig.build({ race: 'fprace', deps: fixtureBodyDeps(), weapon: dawnfang })).ok, true);
    rig.setSheathed(false);
    run();
    rig.setWeaponGlow(meshGlow(dawnfang), dawnfang);
    assert.equal(rig.weaponGlow(), fireSpec, 'glow works cleanly after unload and rebuild');
  } finally {
    setEsRelicClock(null);
  }
});
