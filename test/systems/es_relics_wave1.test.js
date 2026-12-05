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
import { equipItem } from '../../src/systems/equip.js';
import { computeEntityMods, weaponDamageMods, weaponBlowMods } from '../../src/systems/entityMods.js';
import { tryAbsorption } from '../../src/systems/absorption.js';
import { calculateAttackDamage } from '../../src/combat/formulas.js';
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
import { liveStat, FATIGUE_MULTIPLIER } from '../../src/systems/statMods.js';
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
  esRelicCardLines,
  rollEsRelicForContext,
  esRelicHudChips,
  bootsBlindingState,
  esRelicDebugSnapshot,
} from '../../src/systems/esRelics/esRelics.js';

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

test('ES Relics Wave 1: all 40 items mint lawfully (save & wire), withhold material prefix, and bypass MW 3D icon', () => {
  assert.equal(ES_RELIC_RECORDS.length, 40);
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
    ...ES_RELIC_RECORDS.flatMap((r) => [`esrelic.${r.id}.name`, `esrelic.${r.id}.lore`, `esrelic.${r.id}.power`]),
  ];
  assert.equal(requiredKeys.length, 169);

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
