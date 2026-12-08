import test from 'node:test';
import assert from 'node:assert/strict';

import { _resetSkillRegistryForTests, registerSkill } from '../../src/systems/skills/skillRegistry.js';
import { SKILLS, SKILL_COUNT, allActiveSkillIds } from '../../src/systems/skills.js';
import {
  registerCustomEffectCost,
  unregisterCustomEffectCost,
  getEffectCostEntry,
  effectSchool,
  castSchool,
  effectCost,
  calculateCastCost,
} from '../../src/systems/spellcost.js';
import {
  registerEnemyLanguage,
  unregisterEnemyLanguage,
  enemyLanguageSkill,
  calculateEnemyPacification,
} from '../../src/combat/formulas.js';
import { tryLanguagePacification } from '../../src/scenes/hostCombat.js';
import { CharSheet, CLASSIC_MISC_PER_PAGE } from '../../src/ui/charsheet.js';
import { kitMightParts } from '../../src/net/kitMight.js';
import { setPref, _resetForTests as resetPrefs } from '../../src/systems/uiPrefs.js';
import { ARMOR_MATERIAL } from '../../src/systems/armorMaterials.js';
import { armorOfMaterial } from '../../src/combat/enemyEquipment.js';
import { EQUIP_SLOTS, equipTableOf } from '../../src/systems/equip.js';
import { availableSkills } from '../../src/systems/customClass.js';
import { trainingSkills } from '../../src/systems/guild/guildServices.js';
import { GUILDS } from '../../src/systems/guild/guilds.js';
import { enchantmentParams } from '../../src/systems/enchantmentCatalogue.js';
import { kindParams } from '../../src/systems/loot/lootRarity.js';
import { EMPTY_MODS } from '../../src/systems/entityMods.js';
import {
  ARMOR_SKILLS,
  armorSkillsEnabled,
  armorWeightOfItem,
  armorSkillBonus,
  computeArmorSkillMods,
  onArmorSkillStruck,
  registerBuiltinArmorSkills,
} from '../../src/systems/skills/builtinArmorSkills.js';
import {
  createModApi,
  cleanupModResources,
  _resetModPluginApi,
} from '../../src/systems/mods/modPluginApi.js';
import { playerEntity } from '../../src/characters/playerEntity.js';

function makeEntity(overrides = {}) {
  return {
    ...structuredClone(playerEntity),
    name: 'Phase3Hero',
    characterId: 'char-phase3',
    chargenDone: true,
    isPlayer: true,
    level: 1,
    reflexes: 2,
    stats: {
      strength: 50,
      intelligence: 50,
      willpower: 50,
      agility: 50,
      endurance: 50,
      personality: 50,
      speed: 50,
      luck: 50,
    },
    skills: new Array(SKILL_COUNT).fill(30),
    skillUses: new Array(SKILL_COUNT).fill(0),
    customSkills: {},
    career: {
      name: 'TestClass',
      advancementMultiplier: 1,
      hitPointsPerLevel: 8,
      primarySkills: [SKILLS.LongBlade, SKILLS.Destruction, SKILLS.Restoration],
      majorSkills: [SKILLS.Dodging, SKILLS.Running, SKILLS.CriticalStrike],
      minorSkills: [SKILLS.Climbing, SKILLS.Jumping, SKILLS.Stealth, SKILLS.Mercantile, SKILLS.Etiquette, SKILLS.Medical],
    },
    items: [],
    spells: [],
    activeEffects: [],
    masteredSkills: [],
    masteryPrompted: [],
    ...overrides,
  };
}

test('1. Magic School hooks: registerCustomEffectCost, effectSchool, castSchool, effectCost, calculateCastCost', () => {
  _resetSkillRegistryForTests();
  registerSkill({ id: 'dff:chronomancy', name: 'Chronomancy', category: 'magic' });

  registerCustomEffectCost('201,255', {
    skill: 'dff:chronomancy',
    duration: { A: 20, B: 40, offset: 0 },
  });

  const eff = {
    type: 201,
    subType: 255,
    durationBase: 2,
    durationMod: 2,
    durationPerLevel: 1,
  };
  assert.ok(getEffectCostEntry(eff));
  assert.equal(effectSchool(eff), 'dff:chronomancy');

  const lowCaster = makeEntity();
  lowCaster.customSkills['dff:chronomancy'] = { value: 10, uses: 0, recentlyRaised: false };
  const highCaster = makeEntity();
  highCaster.customSkills['dff:chronomancy'] = { value: 95, uses: 0, recentlyRaised: false };

  const spell = { rangeType: 0, effects: [eff] };
  assert.equal(castSchool(highCaster, spell, eff), 'dff:chronomancy');

  const lowCost = calculateCastCost(spell, lowCaster, { portMods: false, online: false });
  const highCost = calculateCastCost(spell, highCaster, { portMods: false, online: false });
  assert.ok(highCost.sp < lowCost.sp, `Expected higher Chronomancy skill to lower SP (${highCost.sp} < ${lowCost.sp})`);

  const customSchoolSpell = {
    rangeType: 0,
    customSchool: 'dff:chronomancy',
    effects: [{ type: 4, subType: 0, magnitudeBaseLow: 10, magnitudeBaseHigh: 10, magnitudeLevelBase: 0, magnitudeLevelHigh: 0, magnitudePerLevel: 1 }],
  };
  assert.equal(castSchool(highCaster, customSchoolSpell, customSchoolSpell.effects[0]), 'dff:chronomancy');
  const effRes = effectCost(eff, () => 95, { online: false });
  assert.ok(effRes.gold > 0 && effRes.sp > 0);

  assert.equal(unregisterCustomEffectCost('201,255'), true);
  assert.equal(getEffectCostEntry(eff), null);

  _resetSkillRegistryForTests();
});

test('2. Language pacification hooks: keyed registerEnemyLanguage and tryLanguagePacification with custom skill', () => {
  _resetSkillRegistryForTests();
  registerSkill({ id: 'dff:kothringi', name: 'Kothringi', category: 'language' });

  registerEnemyLanguage('test:kothringi', (e) => (e?.customLang === 'kothringi' ? 'dff:kothringi' : null));
  const foe = { customLang: 'kothringi' };
  assert.equal(enemyLanguageSkill(foe), 'dff:kothringi');

  const player = makeEntity();
  player.customSkills['dff:kothringi'] = { value: 90, uses: 0, recentlyRaised: false };
  const ai = { justEncountered: true, isHostile: true };
  const lines = [];

  const res = tryLanguagePacification(ai, foe, 1, player, {
    sheathed: true,
    enemyLanguageSkill,
    calculateEnemyPacification: (p, l, s, _r) => calculateEnemyPacification(p, l, s, 0.01),
    say: (msg) => lines.push(msg),
  });

  assert.equal(res?.pacified, true);
  assert.equal(res?.lang, 'dff:kothringi');
  assert.equal(ai.isHostile, false);
  assert.ok(lines[0].includes('Kothringi'), `Expected Kothringi in "${lines[0]}"`);
  assert.equal(player.customSkills['dff:kothringi'].uses, 3);

  assert.equal(unregisterEnemyLanguage('test:kothringi'), true);
  assert.equal(enemyLanguageSkill(foe), -1);

  _resetSkillRegistryForTests();
});

test('3. Classic CharSheet Misc pagination: >24 misc skills paginate within 200px height', () => {
  _resetSkillRegistryForTests();
  assert.equal(CLASSIC_MISC_PER_PAGE, 24);

  const entity = makeEntity();
  const sheet = new CharSheet(entity);
  sheet.page = 4;

  // With 0 custom skills (23 misc skills), no pagination row is shown
  const drawCalls = [];
  const fakeFont = { fnt: { glyphWidth: () => 4, hasGlyph: () => true, glyph: () => null }, tex: {} };
  const fakeRenderer = {
    drawScreenQuad: () => {},
    drawText: (_font, text) => drawCalls.push(text),
    drawGlyphs: () => {},
  };
  sheet._drawSkillPage(fakeRenderer, fakeFont, {});
  assert.equal(sheet._miscPageRow, null);

  // Register 4 custom skills -> 27 misc skills (> 24) -> 2 pages
  for (let i = 1; i <= 4; i++) {
    registerSkill({ id: `test:custom_${i}`, name: `Custom ${i}`, category: 'misc' });
    entity.customSkills[`test:custom_${i}`] = { value: 10 + i, uses: 0, recentlyRaised: false };
  }

  sheet._drawSkillPage(fakeRenderer, fakeFont, {});
  assert.ok(sheet._miscPageRow !== null);
  assert.equal(sheet._miscTotalPages, 2);
  assert.equal(sheet.miscPage, 0);
  assert.ok(sheet._miscPageRow[1] + sheet._miscPageRow[3] <= 200);

  // Keyboard & click pagination
  sheet.input('ArrowRight');
  assert.equal(sheet.miscPage, 1);
  sheet.input('ArrowLeft');
  assert.equal(sheet.miscPage, 0);
  const [rx, ry] = sheet._miscPageRow;
  assert.equal(sheet.click(rx + 2, ry + 2), true);
  assert.equal(sheet.miscPage, 1);
  assert.equal(sheet.page, 4);

  _resetSkillRegistryForTests();
});

test('4. kitMightParts remains safe with custom masteredSkills and customSkills', () => {
  const parts = kitMightParts(
    {
      skills: new Array(SKILL_COUNT).fill(50),
      masteredSkills: [SKILLS.LongBlade, 'mod_x:chronomancy'],
      customSkills: { 'mod_x:chronomancy': { value: 200, uses: 0, recentlyRaised: false } },
      items: [],
    },
    () => true,
  );
  assert.equal(Number.isFinite(parts.spell), true);
  assert.equal(parts.spell, 1);
});

test('5. Built-in Armor Skills: opt-in pref OFF/ON, equip mods, combat tally, and dormant safety', () => {
  _resetSkillRegistryForTests();
  resetPrefs();
  registerBuiltinArmorSkills();

  // OFF by default: zero gameplay & UI presence
  assert.equal(armorSkillsEnabled(), false);
  assert.equal(allActiveSkillIds().includes(ARMOR_SKILLS.HeavyArmor), false);
  assert.equal(availableSkills([]).includes(ARMOR_SKILLS.LightArmor), false);

  const entity = makeEntity();
  const slots = equipTableOf(entity);
  const chainHelm = armorOfMaterial(101, ARMOR_MATERIAL.Chain);
  const ironCuirass = armorOfMaterial(102, ARMOR_MATERIAL.Iron);
  const leatherGreaves = armorOfMaterial(104, ARMOR_MATERIAL.Leather);
  const daedricShield = armorOfMaterial(110, ARMOR_MATERIAL.Daedric);
  slots[EQUIP_SLOTS.Head] = chainHelm;
  slots[EQUIP_SLOTS.ChestArmor] = ironCuirass;
  slots[EQUIP_SLOTS.LeftArm] = daedricShield; // shield -> ignored; Legs left bare
  entity.customSkills[ARMOR_SKILLS.MediumArmor] = { value: 40, uses: 0, recentlyRaised: false };
  entity.customSkills[ARMOR_SKILLS.HeavyArmor] = { value: 50, uses: 0, recentlyRaised: false };
  entity.customSkills[ARMOR_SKILLS.LightArmor] = { value: 30, uses: 0, recentlyRaised: false };

  assert.equal(computeArmorSkillMods(entity), EMPTY_MODS);
  onArmorSkillStruck(null, entity, 10, { struckPart: 3 });
  assert.equal(entity.customSkills[ARMOR_SKILLS.HeavyArmor].uses, 0);

  // Turn ON via Options -> DFF -> Custom Skills (`dffArmorSkills`)
  setPref('dffArmorSkills', true);
  assert.equal(armorSkillsEnabled(), true);
  assert.equal(allActiveSkillIds().includes(ARMOR_SKILLS.HeavyArmor), true);
  assert.equal(availableSkills([]).includes(ARMOR_SKILLS.MediumArmor), true);
  assert.ok(trainingSkills(GUILDS.FightersGuild).includes(ARMOR_SKILLS.HeavyArmor));
  assert.ok(enchantmentParams('EnhancesSkill').includes('Heavy Armor'));
  assert.ok(kindParams('skill', { group: 'Armor' }).includes(ARMOR_SKILLS.HeavyArmor));

  assert.equal(armorWeightOfItem(chainHelm), 'medium');
  assert.equal(armorWeightOfItem(ironCuirass), 'heavy');
  assert.equal(armorWeightOfItem(leatherGreaves), 'light');
  assert.equal(armorWeightOfItem(daedricShield), null);
  assert.equal(armorSkillBonus(50, 7), 2);
  assert.equal(armorSkillBonus(100, 21), 11);

  const mods = computeArmorSkillMods(entity);
  assert.equal(mods.armorParts[0], 1); // Head = Chain Helm (base 6) -> Medium Armor 40 -> max(floor(40/25)=1, round(6*0.2)=1) = 1
  assert.equal(mods.armorParts[3], 2); // Chest = Iron Cuirass (base 7) -> Heavy Armor 50 -> max(floor(50/25)=2, round(7*0.25)=2) = 2
  assert.equal(mods.armorParts[5], 0); // Legs bare -> 0

  // Struck on Head (part 0): ONLY Medium Armor tallies
  onArmorSkillStruck(null, entity, 10, { struckPart: 0 });
  assert.equal(entity.customSkills[ARMOR_SKILLS.MediumArmor].uses, 1);
  assert.equal(entity.customSkills[ARMOR_SKILLS.HeavyArmor].uses, 0);
  assert.equal(entity.customSkills[ARMOR_SKILLS.LightArmor].uses, 0);

  // Struck on Chest (part 3): ONLY Heavy Armor tallies
  onArmorSkillStruck(null, entity, 10, { struckPart: 3 });
  assert.equal(entity.customSkills[ARMOR_SKILLS.HeavyArmor].uses, 1);
  assert.equal(entity.customSkills[ARMOR_SKILLS.LightArmor].uses, 0);

  // Struck on bare Legs (part 5): nothing tallies
  onArmorSkillStruck(null, entity, 10, { struckPart: 5 });
  assert.equal(entity.customSkills[ARMOR_SKILLS.LightArmor].uses, 0);

  // Toggle OFF -> armor mods vanish, stored skill value stays dormant
  setPref('dffArmorSkills', false);
  assert.equal(computeArmorSkillMods(entity), EMPTY_MODS);
  assert.equal(entity.customSkills[ARMOR_SKILLS.HeavyArmor].value, 50);

  resetPrefs();
  _resetSkillRegistryForTests();
});

test('6. ModPluginApi Phase 3: registerLanguage and registerEffectCost auto-cleanup on unload', () => {
  _resetSkillRegistryForTests();
  _resetModPluginApi();

  const api = createModApi('phase3_mod');
  api.skills.register({ id: 'phase3_mod:sload', name: 'Sload', category: 'language' });
  api.skills.register({ id: 'phase3_mod:time_magic', name: 'Time Magic', category: 'magic' });

  api.skills.registerLanguage('sload', (e) => (e?.isSload ? 'phase3_mod:sload' : null));
  api.skills.registerEffectCost('210,255', { skill: 'phase3_mod:time_magic', duration: { A: 10, B: 20, offset: 0 } });

  assert.equal(enemyLanguageSkill({ isSload: true }), 'phase3_mod:sload');
  assert.equal(effectSchool({ type: 210, subType: 255 }), 'phase3_mod:time_magic');

  cleanupModResources('phase3_mod');
  assert.equal(enemyLanguageSkill({ isSload: true }), -1);
  assert.equal(getEffectCostEntry({ type: 210, subType: 255 }), null);

  _resetModPluginApi();
  _resetSkillRegistryForTests();
});
