import test, { afterEach } from 'node:test';
import assert from 'node:assert/strict';

import { setPref, _resetForTests as resetPrefs } from '../../src/systems/uiPrefs.js';
import { ARMOR_MATERIAL } from '../../src/systems/armorMaterials.js';
import { armorOfMaterial } from '../../src/combat/enemyEquipment.js';
import { EQUIP_SLOTS, equipTableOf } from '../../src/systems/equip.js';
import { createEquipTable } from '../../src/characters/equipTable.js';
import { SKILL_COUNT } from '../../src/systems/skills.js';
import { itemStatRows, armourModString } from '../../src/systems/item/itemInfo.js';
import { itemLine } from '../../src/ui/enhanced/enhancedInventory.js';
import { wearComparison } from '../../src/ui/armourCard.js';
import { computeEntityMods } from '../../src/systems/entityMods.js';
import { foldQuickLoot, quickLootStats, resetQuickLoot } from '../../src/systems/quickLoot.js';
import {
  ARMOR_SKILLS,
  armorSkillBonus,
  armorSkillBonusPercent,
  armorSkillMinBonus,
  armorTooltipLines,
  itemArmorSkillInfo,
  formatArmorSkillBonusText,
  registerBuiltinArmorSkills,
} from '../../src/systems/skills/builtinArmorSkills.js';

function makeHero(overrides = {}) {
  return {
    name: 'ArmorBalanceHero',
    characterId: 'char-armor-bal',
    chargenDone: true,
    isPlayer: true,
    level: 10,
    stats: { strength: 50, intelligence: 50, willpower: 50, agility: 50, endurance: 50, personality: 50, speed: 50, luck: 50 },
    skills: new Array(SKILL_COUNT).fill(30),
    skillUses: new Array(SKILL_COUNT).fill(0),
    armorValues: new Array(7).fill(100),
    equip: createEquipTable(),
    customSkills: {
      [ARMOR_SKILLS.LightArmor]: { value: 50, uses: 0, recentlyRaised: false },
      [ARMOR_SKILLS.MediumArmor]: { value: 50, uses: 0, recentlyRaised: false },
      [ARMOR_SKILLS.HeavyArmor]: { value: 50, uses: 0, recentlyRaised: false },
    },
    career: {
      name: 'TestWarrior',
      weaponArmorShieldsBitfield: 0,
      forbiddenMaterialsFlags: 0,
    },
    items: [],
    spells: [],
    activeEffects: [],
    masteredSkills: [],
    masteryPrompted: [],
    ...overrides,
  };
}

function armorPiece(material, templateIndex = 102, extra = {}) {
  return {
    ...armorOfMaterial(templateIndex, material),
    maxCondition: 1000,
    currentCondition: 1000,
    ...extra,
  };
}

afterEach(() => {
  resetPrefs();
  resetQuickLoot();
  registerBuiltinArmorSkills();
});

test('Option A armor skill formula: exact table values, shields/zero-base, and monotonicity', () => {
  assert.equal(armorSkillBonusPercent(0), 0);
  assert.equal(armorSkillBonusPercent(25), 12.5);
  assert.equal(armorSkillBonusPercent(50), 25);
  assert.equal(armorSkillBonusPercent(100), 50);
  assert.equal(armorSkillBonusPercent(140), 70);

  assert.equal(armorSkillMinBonus(24), 0);
  assert.equal(armorSkillMinBonus(25), 1);
  assert.equal(armorSkillMinBonus(100), 4);
  assert.equal(armorSkillMinBonus(140), 5);

  assert.equal(armorSkillBonus(100, 0), 0);
  assert.equal(armorSkillBonus(100, -5), 0);
  assert.equal(armorSkillBonus(0, 21), 0);

  // Vanilla Leather (3)
  assert.deepEqual([25, 50, 100, 140].map((s) => armorSkillBonus(s, 3)), [1, 2, 4, 5]);
  // Vanilla Chain (6)
  assert.deepEqual([25, 50, 100, 140].map((s) => armorSkillBonus(s, 6)), [1, 2, 4, 5]);
  // Iron Plate (7)
  assert.deepEqual([25, 50, 100, 140].map((s) => armorSkillBonus(s, 7)), [1, 2, 4, 5]);
  // Steel Plate (9)
  assert.deepEqual([25, 50, 100, 140].map((s) => armorSkillBonus(s, 9)), [1, 2, 5, 6]);
  // Mithril Plate (15)
  assert.deepEqual([25, 50, 100, 140].map((s) => armorSkillBonus(s, 15)), [2, 4, 8, 11]);
  // Daedric Plate (21)
  assert.deepEqual([25, 50, 100, 140].map((s) => armorSkillBonus(s, 21)), [3, 5, 11, 15]);

  // Monotonic non-decreasing across skill 0..140 and baseArmor 1..25
  for (let base = 1; base <= 25; base++) {
    let prev = 0;
    for (let skill = 0; skill <= 140; skill++) {
      const cur = armorSkillBonus(skill, base);
      assert.ok(cur >= prev, `Skill monotonicity broken at base=${base}, skill=${skill}: ${cur} < ${prev}`);
      prev = cur;
    }
  }
  for (let skill = 0; skill <= 140; skill += 5) {
    let prev = 0;
    for (let base = 1; base <= 25; base++) {
      const cur = armorSkillBonus(skill, base);
      assert.ok(cur >= prev, `Base AR monotonicity broken at skill=${skill}, base=${base}: ${cur} < ${prev}`);
      prev = cur;
    }
  }
});

test('armorTooltipLines uses effectiveSkill for mastered skills above 100', () => {
  const [line100] = armorTooltipLines(100);
  assert.match(line100, /100%.*\+50%.*min \+4/);

  const [line200] = armorTooltipLines(200);
  // 200 raw -> 140 effective -> +70%, min +5 (not +100%)
  assert.match(line200, /200%.*\+70%.*min \+5/);
});

test('itemArmorSkillInfo respects dffArmorSkills OFF/ON, shields, artifacts, and all 4 statuses', () => {
  registerBuiltinArmorSkills();
  const hero = makeHero({
    masterSkills: true,
    masteredSkills: [ARMOR_SKILLS.HeavyArmor],
    customSkills: {
      [ARMOR_SKILLS.LightArmor]: { value: 60, uses: 0, recentlyRaised: false },
      [ARMOR_SKILLS.MediumArmor]: { value: 40, uses: 0, recentlyRaised: false },
      [ARMOR_SKILLS.HeavyArmor]: { value: 100, uses: 0, recentlyRaised: false },
    },
  });

  const daedricCuirass = armorPiece(ARMOR_MATERIAL.Daedric, 102);
  const shield = armorPiece(ARMOR_MATERIAL.Daedric, 112);

  // OFF -> always null
  setPref('dffArmorSkills', false);
  assert.equal(itemArmorSkillInfo(daedricCuirass, hero), null);

  setPref('dffArmorSkills', true);
  assert.equal(itemArmorSkillInfo(shield, hero), null);
  assert.equal(itemArmorSkillInfo({ group: 'Weapons', templateIndex: 113, material: 3 }, hero), null);

  // Without entity -> skill name & base AR only, no bonus
  const noEnt = itemArmorSkillInfo(daedricCuirass, null);
  assert.equal(noEnt.skillId, ARMOR_SKILLS.HeavyArmor);
  assert.equal(noEnt.skillName, 'Heavy Armor');
  assert.equal(noEnt.baseArmor, 21);
  assert.equal(noEnt.bonusArmor, null);
  assert.equal(noEnt.status, null);

  // On equip
  const onEquip = itemArmorSkillInfo(daedricCuirass, hero);
  assert.equal(onEquip.status, 'onEquip');
  assert.equal(onEquip.bonusPercent, 50);
  assert.equal(onEquip.bonusArmor, 11);
  assert.equal(onEquip.totalArmor, 32);
  assert.equal(formatArmorSkillBonusText(onEquip), '+11 (+50%) · on equip');

  // Foreign item with stale equipSlot is NOT active unless in equipTableOf(entity)
  const foreignWithSlot = armorPiece(ARMOR_MATERIAL.Daedric, 102, { equipSlot: EQUIP_SLOTS.ChestArmor });
  assert.equal(itemArmorSkillInfo(foreignWithSlot, hero).status, 'onEquip');

  // Equipped on hero -> active
  equipTableOf(hero)[EQUIP_SLOTS.ChestArmor] = daedricCuirass;
  const active = itemArmorSkillInfo(daedricCuirass, hero);
  assert.equal(active.status, 'active');
  assert.equal(active.equipped, true);
  assert.equal(formatArmorSkillBonusText(active), '+11 (+50%) · active');

  // Broken piece -> +0 · broken
  const brokenSteel = armorPiece(ARMOR_MATERIAL.Steel, 102, { currentCondition: 0 });
  const brokenInfo = itemArmorSkillInfo(brokenSteel, hero);
  assert.equal(brokenInfo.status, 'broken');
  assert.equal(brokenInfo.bonusArmor, 0);
  assert.equal(formatArmorSkillBonusText(brokenInfo), '+0 · broken');

  // Class-forbidden piece (bar plate: bit 4 << 6)
  const lightOnlyHero = makeHero({
    career: { name: 'Thief', weaponArmorShieldsBitfield: 4 << 6, forbiddenMaterialsFlags: 0 },
    customSkills: { [ARMOR_SKILLS.HeavyArmor]: { value: 100, uses: 0, recentlyRaised: false } },
  });
  const forbiddenInfo = itemArmorSkillInfo(armorPiece(ARMOR_MATERIAL.Iron, 102), lightOnlyHero);
  assert.equal(forbiddenInfo.status, 'forbidden');
  assert.equal(forbiddenInfo.bonusArmor, 4);
  assert.equal(formatArmorSkillBonusText(forbiddenInfo), '+4 (+50%) · class restricted');

  // Artifact armor halves base AR (Daedric 21 -> 10) and skill scales off 10 (10 * 50% = +5)
  const ebonMail = armorPiece(ARMOR_MATERIAL.Daedric, 102, { artifact: true });
  const artInfo = itemArmorSkillInfo(ebonMail, hero);
  assert.equal(artInfo.baseArmor, 10);
  assert.equal(artInfo.bonusArmor, 5);
});

test('itemLine, itemStatRows, and quickLootStats expose armor skill cleanly without mutating line.armour or Type order', () => {
  registerBuiltinArmorSkills();
  setPref('dffArmorSkills', true);

  const hero = makeHero({
    customSkills: { [ARMOR_SKILLS.HeavyArmor]: { value: 80, uses: 0, recentlyRaised: false } },
  });
  const mithrilCuirass = armorPiece(ARMOR_MATERIAL.Mithril, 102);

  const line = itemLine(mithrilCuirass, hero);
  assert.equal(line.armour, armourModString(mithrilCuirass));
  assert.equal(line.armorType, 'Plate');
  assert.equal(line.armorSkill.skillName, 'Heavy Armor');
  assert.equal(line.armorSkill.displaySkill, 80);
  assert.equal(line.armorSkill.bonusPercent, 40);
  assert.equal(line.armorSkill.bonusArmor, 6); // round(15 * 0.4) = 6

  const rows = itemStatRows(mithrilCuirass, hero);
  const labels = rows.map((r) => r.label);
  assert.equal(labels.indexOf('Type'), labels.indexOf('Armour') + 1);
  assert.equal(labels.indexOf('Skill'), labels.indexOf('Type') + 1);
  assert.equal(labels.indexOf('Skill Bonus'), labels.indexOf('Skill') + 1);
  assert.equal(rows.find((r) => r.label === 'Skill')?.text, 'Heavy Armor · 80');
  assert.equal(rows.find((r) => r.label === 'Skill Bonus')?.text, '+6 (+40%) · on equip');

  setPref('quickLoot', true);
  const frame = { key: 'loot:test', kind: 'items', title: 'Loot', rows: [{ item: mithrilCuirass, text: 'Mithril Cuirass' }], subs: [], rest: 0, empty: false };
  foldQuickLoot(frame);
  const qlRows = quickLootStats(frame, hero);
  assert.equal(qlRows.find((r) => r.label === 'Skill')?.text, 'Heavy Armor · 80');
  assert.equal(qlRows.find((r) => r.label === 'Skill Bonus')?.text, '+6 (+40%) · on equip');
});

test('wearComparison reflects Option A armor skill bonuses on cross-weight swaps', () => {
  registerBuiltinArmorSkills();
  setPref('dffArmorSkills', true);

  const hero = makeHero({
    customSkills: {
      [ARMOR_SKILLS.LightArmor]: { value: 100, uses: 0, recentlyRaised: false },
      [ARMOR_SKILLS.HeavyArmor]: { value: 20, uses: 0, recentlyRaised: false },
    },
  });

  const leatherCuirass = armorPiece(ARMOR_MATERIAL.Leather, 102);
  const ironCuirass = armorPiece(ARMOR_MATERIAL.Iron, 102);

  // Equip leather cuirass: base 3 + skill bonus 4 = 7 on chest (part 3)
  equipTableOf(hero)[EQUIP_SLOTS.ChestArmor] = leatherCuirass;
  hero.armorValues[3] = 100 - 3 * 5;
  computeEntityMods(hero);

  const cmp = wearComparison(hero, ironCuirass);
  const chest = cmp.parts.find((p) => p.part === 3);
  assert.ok(chest);
  assert.equal(chest.before, 7); // 3 base + 4 Light Armor(100)
  // Iron base 7 + Heavy Armor(20) bonus round(7 * 0.1) = 1 => 8
  assert.equal(chest.after, 8);
});
