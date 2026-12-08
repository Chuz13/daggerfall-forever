import { test, afterEach } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';

import {
  registerSkill,
  unregisterSkill,
  PRIMARY_ATTR_TO_STAT,
  governingStatForCustomSkill,
} from '../../src/systems/skills/skillRegistry.js';
import {
  skillName,
  skillCustomDescription,
} from '../../src/systems/skills.js';
import { ARMOR_SKILLS, registerBuiltinArmorSkills } from '../../src/systems/skills/builtinArmorSkills.js';
import { skillDescription, skillTooltip } from '../../src/systems/chargenTooltips.js';
import { readPlayerSkill, resolveLivingRoll } from '../../src/systems/living/livingRolls.js';
import { getConsoleCommand } from '../../src/systems/consoleCommands.js';
import { playerEntity } from '../../src/characters/playerEntity.js';
import { EQUIP_SLOTS, equipTableOf } from '../../src/systems/equip.js';
import { armorOfMaterial } from '../../src/combat/enemyEquipment.js';
import { ARMOR_MATERIAL } from '../../src/systems/armorMaterials.js';
import { computeEntityMods, entityModsOf } from '../../src/systems/entityMods.js';
import { setPref, _resetForTests as resetPrefs } from '../../src/systems/uiPrefs.js';
import * as tm from '../../src/systems/textManager.js';

const TEMP_IDS = ['test:chronomancy', 'test:nodesc', 'test:bad_getname'];

const origLevel = playerEntity.level;

afterEach(() => {
  for (const id of TEMP_IDS) unregisterSkill(id);
  resetPrefs();
  tm._resetTextManagerForTests();
  playerEntity.level = origLevel;
  delete playerEntity.customSkills;
  delete playerEntity.masterSkills;
  delete playerEntity.masteredSkills;
  const table = equipTableOf(playerEntity);
  if (table) {
    for (const slot of Object.values(EQUIP_SLOTS)) table[slot] = null;
  }
  computeEntityMods(playerEntity);
  registerBuiltinArmorSkills();
});

test('CSF Polish: skillRegistry validates getName, description, getTooltipLines and maps governing stats', () => {
  assert.equal(PRIMARY_ATTR_TO_STAT.str, 'strength');
  assert.equal(PRIMARY_ATTR_TO_STAT.agi, 'agility');
  assert.equal(PRIMARY_ATTR_TO_STAT.end, 'endurance');
  assert.equal(PRIMARY_ATTR_TO_STAT.wil, 'willpower');
  assert.equal(PRIMARY_ATTR_TO_STAT.luc, 'luck');

  assert.throws(
    () => registerSkill({ id: 'test:bad_getname', name: 'Bad', category: 'misc', getName: /** @type {any} */ ('nope') }),
    TypeError,
  );
  assert.throws(
    () => registerSkill({ id: 'test:bad_getname', name: 'Bad', category: 'misc', description: /** @type {any} */ (123) }),
    TypeError,
  );
  assert.throws(
    () => registerSkill({ id: 'test:bad_getname', name: 'Bad', category: 'misc', getTooltipLines: /** @type {any} */ (42) }),
    TypeError,
  );

  registerSkill({
    id: 'test:chronomancy',
    name: 'Chronomancy',
    category: 'magic',
    primaryAttribute: 'wil',
    description: '  Manipulates the flow of time.  ',
  });
  assert.equal(governingStatForCustomSkill('test:chronomancy'), 'willpower');
  assert.equal(governingStatForCustomSkill('test:unknown'), null);
  assert.equal(skillCustomDescription('test:chronomancy'), 'Manipulates the flow of time.');
});

test('CSF Polish: skillName and armor descriptions update dynamically with locale switches', () => {
  registerBuiltinArmorSkills();
  setPref('dffArmorSkills', true);

  tm.patchLocaleTable('ru', 'Port_Strings', [
    ['skill.dff.heavyArmor', 'Тяжёлая броня'],
    ['skill.desc.dff.heavyArmor', 'Владение латной бронёй.'],
    ['tooltip.skill.armor.bonus', 'Бонус класса брони при {skill}%: +{pct}% к базе подходящей части (мин. +{min})'],
  ]);

  assert.equal(skillName(ARMOR_SKILLS.HeavyArmor), 'Heavy Armor');
  assert.match(skillDescription(ARMOR_SKILLS.HeavyArmor), /plate armor/i);

  tm.setLocale('ru');
  assert.equal(skillName(ARMOR_SKILLS.HeavyArmor), 'Тяжёлая броня');
  assert.equal(skillDescription(ARMOR_SKILLS.HeavyArmor), 'Владение латной бронёй.');

  const tipRu = skillTooltip(ARMOR_SKILLS.HeavyArmor, 50);
  assert.match(tipRu, /Владение латной бронёй/);
  assert.match(tipRu, /Бонус класса брони при 50%: \+25% к базе подходящей части \(мин\. \+2\)/);
});

test('CSF Polish: chargenTooltips renders custom skill descriptions, governing attributes, magic/armor bonuses, and omits empty lines', () => {
  registerBuiltinArmorSkills();
  setPref('dffArmorSkills', true);

  const lightTip = skillTooltip(ARMOR_SKILLS.LightArmor, 40, { group: 'primary' });
  assert.match(lightTip, /Proficiency with leather armor/);
  assert.match(lightTip, /Governing Attribute: Agility/);
  assert.match(lightTip, /Class Skill \(Primary\)/);
  assert.match(lightTip, /Armor rating bonus at 40%: \+20% of each matching piece \(min \+1\)/);

  const heavyTip = skillTooltip(ARMOR_SKILLS.HeavyArmor, 30);
  assert.match(heavyTip, /Governing Attribute: Strength/);
  assert.match(heavyTip, /Armor rating bonus at 30%: \+15% of each matching piece \(min \+1\)/);

  registerSkill({
    id: 'test:chronomancy',
    name: 'Chronomancy',
    category: 'magic',
    primaryAttribute: 'wil',
    description: 'Temporal magic school.',
  });
  const chronoTip = skillTooltip('test:chronomancy', 60);
  assert.match(chronoTip, /Temporal magic school\./);
  assert.match(chronoTip, /Governing Attribute: Willpower/);
  assert.match(chronoTip, /Spell cost reduction at 60%: -50% SP/);

  registerSkill({
    id: 'test:nodesc',
    name: 'No Desc Skill',
    category: 'misc',
    primaryAttribute: 'end',
  });
  const noDescTip = skillTooltip('test:nodesc', 15);
  assert.equal(noDescTip.startsWith('\n'), false);
  assert.match(noDescTip, /^Governing Attribute: Endurance/);
});

test('CSF Polish: livingRolls reads customSkills values and resolves governing stat automatically', () => {
  registerBuiltinArmorSkills();
  setPref('dffArmorSkills', true);

  const hero = {
    level: 5,
    stats: { Strength: 90, Agility: 75, Endurance: 60, Personality: 20, Luck: 50 },
    skills: new Array(35).fill(10),
    customSkills: {
      [ARMOR_SKILLS.HeavyArmor]: { value: 85, uses: 0, recentlyRaised: false },
    },
  };

  assert.equal(readPlayerSkill(hero, ARMOR_SKILLS.HeavyArmor), 85);

  const roll = resolveLivingRoll({
    playerEntity: hero,
    skillId: ARMOR_SKILLS.HeavyArmor,
    difficulty: 50,
    rng: () => 0.5,
  });
  assert.equal(roll.skill, 85);
  // Strength 90 -> statModifier ((90 - 50) * 0.35 = +14), NOT Personality 20 (-10.5)
  assert.equal(roll.stat, 90);
});

test('CSF Polish: console set_skill, setskill, and mod_skill support custom skills, multi-word names, mastery >100, and recompute entityMods', () => {
  registerBuiltinArmorSkills();
  const setSkill = getConsoleCommand('set_skill');
  const setAlias = getConsoleCommand('setskill');
  const modSkill = getConsoleCommand('mod_skill');

  // When dffArmorSkills is OFF, refuse gracefully
  setPref('dffArmorSkills', false);
  const blocked = setSkill.callback(['dff:heavy_armor', '60']);
  assert.match(blocked, /currently disabled/i);

  // Enable armor skills and equip an Iron Cuirass (plate family -> Heavy Armor)
  setPref('dffArmorSkills', true);
  playerEntity.level = 10;
  const ironCuirass = armorOfMaterial(102, ARMOR_MATERIAL.Iron);
  const table = equipTableOf(playerEntity);
  table[EQUIP_SLOTS.ChestArmor] = ironCuirass;

  // Multi-word lookup: "Heavy Armor 60"
  const res1 = setSkill.callback(['Heavy', 'Armor', '60']);
  assert.equal(res1, 'Skill Heavy Armor set to 60.');
  assert.equal(playerEntity.customSkills[ARMOR_SKILLS.HeavyArmor].value, 60);
  // Iron Cuirass (base 7) at Heavy Armor 60 (+30%, min +2): round(7 * 0.3) = 2
  assert.equal(entityModsOf(playerEntity).armorParts?.[3], 2);

  // Slug lookup via setskill alias + mastery > 100
  const res2 = setAlias.callback(['light_armor', '120']);
  assert.equal(res2, 'Skill Light Armor set to 120.');
  assert.equal(playerEntity.customSkills[ARMOR_SKILLS.LightArmor].value, 120);
  assert.equal(playerEntity.masterSkills, true);
  assert.ok(playerEntity.masteredSkills.includes(ARMOR_SKILLS.LightArmor));

  // Exact ID lookup with mod_skill
  const res3 = modSkill.callback(['dff:heavy_armor', '+20']);
  assert.equal(res3, 'Skill Heavy Armor modified by +20 to 80.');
  assert.equal(playerEntity.customSkills[ARMOR_SKILLS.HeavyArmor].value, 80);
  // Iron Cuirass (base 7) at Heavy Armor 80 (+40%, min +3): round(7 * 0.4) = 3
  assert.equal(entityModsOf(playerEntity).armorParts?.[3], 3);
});

test('CSF Polish: all 26 Port_Strings.csv files contain the CSF & armorSkill keys with valid ICU placeholders', () => {
  const requiredKeys = [
    'settings.sec.customSkills',
    'features.dffArmorSkills.title',
    'features.dffArmorSkills.note',
    'skill.dff.lightArmor',
    'skill.dff.mediumArmor',
    'skill.dff.heavyArmor',
    'skill.desc.dff.lightArmor',
    'skill.desc.dff.mediumArmor',
    'skill.desc.dff.heavyArmor',
    'tooltip.skill.armor.bonus',
    'item.armorSkill.label',
    'item.armorSkill.bonusLabel',
    'item.armorSkill.active',
    'item.armorSkill.onEquip',
    'item.armorSkill.forbidden',
    'item.armorSkill.broken',
  ];

  const localesRoot = new URL('../../locales/', import.meta.url);
  const dirs = readdirSync(localesRoot, { withFileTypes: true }).filter((d) => d.isDirectory()).map((d) => d.name);
  assert.equal(dirs.length, 26);

  for (const code of dirs) {
    const csv = readFileSync(join(localesRoot.pathname.replace(/^\/([A-Za-z]:)/, '$1'), code, 'Port_Strings.csv'), 'utf8');
    const rows = tm.parseStringTableCsv(csv);
    const map = new Map(rows);
    for (const k of requiredKeys) {
      const val = map.get(k);
      assert.ok(typeof val === 'string' && val.trim().length > 0, `${code}: missing or empty ${k}`);
      assert.doesNotThrow(() => tm.parseMessage(val), `${code}: invalid ICU pattern for ${k}`);
    }
    const bonusPattern = map.get('tooltip.skill.armor.bonus');
    assert.ok(
      bonusPattern.includes('{skill}') && bonusPattern.includes('{pct}') && bonusPattern.includes('{min}'),
      `${code}: tooltip.skill.armor.bonus missing placeholders`,
    );
  }
});
