import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import {
  SPELL_TOME_TEMPLATE,
  SPELL_TOME_BOOK_RECORDS,
  SPELL_TOME_FAIL_CONDITION_LOSS,
  SPELL_TOME_DROP_CHANCES,
  SPELL_TOMES_PREF,
  spellTomesEnabled,
  isSpellTome,
  isExcludedFromSpellTome,
  getEligibleTomeSpells,
  spellTomeLearnChance,
  createSpellTome,
  useSpellTome,
  classifySpellTomeEnemyTier,
  rollEnemySpellTome,
  rollPileSpellTome,
  rollContainerSpellTome,
  rollMiniDungeonSpellTome,
  spellTomeDisplayName,
} from '../../src/systems/spell/spellTome.js';
import { FEATURES, checkFeature } from '../../src/systems/features.js';
import { whereIs } from '../../src/ui/settings/settingsMap.js';
import { setPref, _resetForTests as resetPrefs } from '../../src/systems/uiPrefs.js';
import { getAllNecroSpells } from '../../src/systems/necromancy/necroGrimoire.js';
import { necroLevitateSpell, mortalDisguiseSpell } from '../../src/systems/necromancy/necromanticSpells.js';
import { ENEMY_BASICS } from '../../src/characters/enemy/enemyBasics.js';
import { MOBILE_TYPES } from '../../src/characters/mobile/mobileTypes.js';
import { lawfulItem, itemFindings } from '../../src/systems/item/itemLaw.js';
import { inventoryItemImage } from '../../src/systems/item/itemTemplates.js';
import { snapshotPlayer, restorePlayer } from '../../src/systems/save/save.js';
import { readSpellsStd, spellsByIndexMap } from '../../src/formats/spellsStd.js';

function makePlayer(intel = 50) {
  return {
    isPlayer: true,
    name: 'Tester',
    level: 5,
    stats: { intelligence: intel },
    skills: new Array(35).fill(50),
    spells: [],
    items: [],
  };
}

test('Spell Tome: pool excludes all necromancy spells (including Mortal Disguise) and !-internal spells', () => {
  const necroList = [...getAllNecroSpells(), mortalDisguiseSpell(), necroLevitateSpell()];
  for (const sp of necroList) {
    assert.equal(isExcludedFromSpellTome(sp), true, `necromancy spell ${sp.name} (${sp.index}) must be excluded`);
  }
  assert.equal(isExcludedFromSpellTome({ name: '!InternalTest', index: 999, effects: [] }), true);

  const fakeMap = new Map([
    [1, { index: 1, name: 'Fireball', rangeType: 4, element: 0, effects: [{ type: 4, subType: 0, magnitudeBaseLow: 5, magnitudeBaseHigh: 15, magnitudeLevelBase: 1, magnitudeLevelHigh: 2, magnitudePerLevel: 1 }] }],
    [2, { index: 2, name: '!Secret', rangeType: 0, element: 0, effects: [] }],
    [-47, necroList[0]],
    [-54, mortalDisguiseSpell()],
  ]);
  const pool = getEligibleTomeSpells({ spellsByIndex: fakeMap });
  assert.ok(pool.some((s) => s.name === 'Fireball'));
  assert.equal(pool.some((s) => s.name === '!Secret'), false);
  assert.equal(pool.some((s) => s.index === -47 || s.index === -54), false);
});

test('Spell Tome: INT roll scales monotonically with Intelligence and inversely with spell cost', () => {
  const cheap = { index: 2, name: 'Buoyancy', rangeType: 0, element: 4, effects: [{ type: 30, subType: 255, durationBase: 2, durationMod: 1, durationPerLevel: 1 }] };
  const costly = { index: 55, name: 'Sphere of Negation', rangeType: 4, element: 4, effects: [{ type: 6, subType: 0, chanceBase: 60, chanceMod: 10, chancePerLevel: 1 }] };

  const lowIntCheap = spellTomeLearnChance(makePlayer(25), cheap);
  const highIntCheap = spellTomeLearnChance(makePlayer(95), cheap);
  assert.ok(highIntCheap.chance >= lowIntCheap.chance);

  const midIntCheap = spellTomeLearnChance(makePlayer(55), cheap);
  const midIntCostly = spellTomeLearnChance(makePlayer(55), costly);
  assert.ok(midIntCheap.baseSp < midIntCostly.baseSp);
  assert.ok(midIntCheap.chance > midIntCostly.chance);
  assert.ok(lowIntCheap.chance >= 5 && highIntCheap.chance <= 100);
});

test('Spell Tome: random book icon from verified TEXTURE.209 records and passes Item Law', () => {
  const records = new Set();
  for (let i = 0; i < 20; i++) {
    const tome = createSpellTome({ rolls: () => (i % SPELL_TOME_BOOK_RECORDS.length) / SPELL_TOME_BOOK_RECORDS.length });
    assert.equal(tome.templateIndex, SPELL_TOME_TEMPLATE);
    assert.equal(isSpellTome(tome), true);
    assert.equal(tome.worldTextureArchive, 209);
    assert.ok(SPELL_TOME_BOOK_RECORDS.includes(tome.worldTextureRecord));
    records.add(tome.worldTextureRecord);
    const img = inventoryItemImage(tome);
    assert.deepEqual({ archive: img.archive, record: img.record }, { archive: 209, record: tome.worldTextureRecord });
    assert.deepEqual(itemFindings(tome), []);
    assert.equal(lawfulItem(tome), true);
  }
  assert.equal(records.size, SPELL_TOME_BOOK_RECORDS.length);
});

test('Spell Tome: already known keeps tome intact & latches identity; success learns & destroys; 3rd fail crumbles', () => {
  const spell = { index: 10, name: 'Free Action', rangeType: 0, element: 4, effects: [{ type: 26, subType: 255, durationBase: 2, durationMod: 1, durationPerLevel: 1 }] };
  const fakeMap = new Map([[10, spell]]);

  // 1. Known spell -> keeps tome intact and latches identity
  const p1 = makePlayer(60);
  p1.spells.push(spell);
  const t1 = createSpellTome({ rolls: () => 0.2 });
  p1.items.push(t1);
  assert.equal(spellTomeDisplayName(t1), 'Spell Tome');
  const rKnown = useSpellTome(t1, p1.items, { entity: p1, forcedSpell: spell, spellsByIndex: fakeMap });
  assert.equal(rKnown.outcome, 'known');
  assert.equal(rKnown.consumed, false);
  assert.equal(p1.items.length, 1);
  assert.equal(t1.tomeSpellIndex, 10);
  assert.equal(t1.tomeSpellName, 'Free Action');
  assert.equal(lawfulItem(t1), true);

  // 2. Success -> adds spell & destroys tome
  const p2 = makePlayer(90);
  const t2 = createSpellTome({ rolls: () => 0.4 });
  p2.items.push(t2);
  const rOk = useSpellTome(t2, p2.items, { entity: p2, rolls: () => 0.0, forcedSpell: spell, spellsByIndex: fakeMap });
  assert.equal(rOk.outcome, 'learned');
  assert.equal(rOk.consumed, true);
  assert.equal(p2.spells.length, 1);
  assert.equal(p2.items.length, 0);

  // 3. Failure -> -34 condition per fail, crumbles on 3rd fail (100 -> 66 -> 32 -> 0)
  const p3 = makePlayer(20);
  const t3 = createSpellTome({ rolls: () => 0.6 });
  p3.items.push(t3);
  const f1 = useSpellTome(t3, p3.items, { entity: p3, rolls: () => 0.99, forcedSpell: spell, spellsByIndex: fakeMap });
  assert.equal(f1.outcome, 'failed');
  assert.equal(t3.currentCondition, 100 - SPELL_TOME_FAIL_CONDITION_LOSS);
  assert.equal(p3.items.length, 1);
  assert.equal(t3.tomeSpellIndex, 10);

  const f2 = useSpellTome(t3, p3.items, { entity: p3, rolls: () => 0.99, spellsByIndex: fakeMap });
  assert.equal(f2.outcome, 'failed');
  assert.equal(t3.currentCondition, 100 - 2 * SPELL_TOME_FAIL_CONDITION_LOSS);
  assert.equal(p3.items.length, 1);

  const f3 = useSpellTome(t3, p3.items, { entity: p3, rolls: () => 0.99, spellsByIndex: fakeMap });
  assert.equal(f3.outcome, 'crumbled');
  assert.equal(f3.consumed, true);
  assert.equal(p3.items.length, 0);
});

test('Spell Tome: mages drop at much higher rate than standard enemies, and learned spells survive save/load', () => {
  assert.equal(classifySpellTomeEnemyTier(ENEMY_BASICS[MOBILE_TYPES.Mage], MOBILE_TYPES.Mage), 'pureMage');
  assert.equal(classifySpellTomeEnemyTier(ENEMY_BASICS[MOBILE_TYPES.Sorcerer], MOBILE_TYPES.Sorcerer), 'pureMage');
  assert.equal(classifySpellTomeEnemyTier(ENEMY_BASICS[MOBILE_TYPES.Lich], MOBILE_TYPES.Lich), 'pureMage');
  assert.equal(classifySpellTomeEnemyTier(ENEMY_BASICS[MOBILE_TYPES.Spellsword], MOBILE_TYPES.Spellsword), 'hybridCaster');
  assert.equal(classifySpellTomeEnemyTier(ENEMY_BASICS[MOBILE_TYPES.Warrior], MOBILE_TYPES.Warrior), 'standard');
  assert.ok(SPELL_TOME_DROP_CHANCES.pureMage >= SPELL_TOME_DROP_CHANCES.standard * 10);

  const mageDrop = [];
  assert.equal(rollEnemySpellTome(mageDrop, ENEMY_BASICS[MOBILE_TYPES.Mage], () => 0.20, MOBILE_TYPES.Mage), true);
  assert.equal(mageDrop.length, 1);

  const warriorDrop = [];
  assert.equal(rollEnemySpellTome(warriorDrop, ENEMY_BASICS[MOBILE_TYPES.Warrior], () => 0.20, MOBILE_TYPES.Warrior), false);
  assert.equal(warriorDrop.length, 0);

  const pileMagic = [];
  assert.equal(rollPileSpellTome(pileMagic, 'U', () => 0.08), true);
  const pileStd = [];
  assert.equal(rollPileSpellTome(pileStd, 'C', () => 0.08), false);

  // Save/load round-trip with a DFF custom spell learned via tome
  const p = makePlayer(100);
  const pool = getEligibleTomeSpells();
  const customSp = pool.find((s) => s.custom === true);
  assert.ok(customSp);
  useSpellTome(createSpellTome(), p.items, { entity: p, rolls: () => 0.0, forcedSpell: customSp });
  const back = { name: 'Tester' };
  restorePlayer(back, JSON.parse(JSON.stringify(snapshotPlayer(p))), new Map());
  assert.equal(back.spells.some((s) => s.name === customSp.name), true);
});

test('Spell Tome: real SPELLS.STD pool loads cleanly if ARENA2_PATH is set', (tCtx) => {
  if (!process.env.ARENA2_PATH) return tCtx.skip('ARENA2_PATH not set');
  const map = spellsByIndexMap(readSpellsStd(new Uint8Array(readFileSync(join(process.env.ARENA2_PATH, 'SPELLS.STD')))));
  const pool = getEligibleTomeSpells({ spellsByIndex: map });
  assert.ok(pool.length >= 70, `expected >= 70 spells in pool, got ${pool.length}`);
});

test('Spell Tome: DFF setting toggles new loot drops without breaking existing tomes', () => {
  resetPrefs();
  try {
    const loc = whereIs('feat:dff-spell-tomes');
    assert.ok(loc);
    assert.equal(loc.tab.id, 'dff');
    assert.equal(loc.section.id, 'customSkills');

    const entry = FEATURES.find((f) => f.id === 'dff-spell-tomes');
    assert.deepEqual(checkFeature(entry), []);
    assert.equal(spellTomesEnabled(), true);

    setPref(SPELL_TOMES_PREF, false);
    assert.equal(spellTomesEnabled(), false);

    const enemyDrops = [];
    const pileDrops = [];
    const containerDrops = [];
    const mdDrops = [];
    assert.equal(rollEnemySpellTome(enemyDrops, ENEMY_BASICS[MOBILE_TYPES.Mage], () => 0, MOBILE_TYPES.Mage), false);
    assert.equal(rollPileSpellTome(pileDrops, 'U', () => 0), false);
    assert.equal(rollContainerSpellTome(5, containerDrops, () => 0), false);
    assert.equal(rollMiniDungeonSpellTome(mdDrops, true, () => 0), false);
    assert.equal(enemyDrops.length + pileDrops.length + containerDrops.length + mdDrops.length, 0);

    // Existing tome in inventory remains usable when drops are disabled
    const spell = { index: 10, name: 'Free Action', rangeType: 0, element: 4, effects: [{ type: 26, subType: 255, durationBase: 2, durationMod: 1, durationPerLevel: 1 }] };
    const p = makePlayer(90);
    const existing = createSpellTome({ spell });
    p.items.push(existing);
    const res = useSpellTome(existing, p.items, { entity: p, rolls: () => 0, forcedSpell: spell, spellsByIndex: new Map([[10, spell]]) });
    assert.equal(res.outcome, 'learned');
    assert.equal(p.spells.length, 1);
  } finally {
    resetPrefs();
  }
});
