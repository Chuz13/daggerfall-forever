import test from 'node:test';
import assert from 'node:assert/strict';

import { _resetSkillRegistryForTests, registerSkill, unregisterSkill } from '../../src/systems/skills/skillRegistry.js';
import { SKILLS, SKILL_COUNT, skillName, isSkillActive, levelUpSkillSum } from '../../src/systems/skills.js';
import {
  availableSkills,
  buildCustomCareer,
  customSpellSetIndex,
  customClassDoc,
  parseCustomClassDoc,
} from '../../src/systems/customClass.js';
import { rollSkills, createCharacter, applyCharacter } from '../../src/systems/chargen.js';
import { sheetModel } from '../../src/ui/enhanced/enhancedCharSheet.js';
import { announceSkillRaise, announceSkillMilestone } from '../../src/ui/levelUp/levelNotice.js';
import { trainingSkills } from '../../src/systems/guild/guildServices.js';
import { GUILDS, numHighLowSkills, rankNeeds } from '../../src/systems/guild/guilds.js';
import {
  enchantmentCost,
  enchantmentParamValues,
  enchantmentParams,
  enchantmentParamName,
} from '../../src/systems/enchantmentCatalogue.js';
import { AFFIX_KINDS, kindParams, validAffix, affixLabel } from '../../src/systems/loot/lootRarity.js';
import {
  createModApi,
  setModApiContext,
  cleanupModResources,
  _resetModPluginApi,
} from '../../src/systems/mods/modPluginApi.js';
import { onModEvent, offModEvent } from '../../src/systems/mods/modEventBus.js';
import { raiseSkills } from '../../src/systems/advancement.js';
import { playerEntity } from '../../src/characters/playerEntity.js';

function makeEntity(overrides = {}) {
  return {
    ...structuredClone(playerEntity),
    name: 'Phase2Hero',
    characterId: 'char-phase2',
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
    goldPieces: 10000,
    items: [],
    spells: [],
    activeEffects: [],
    masteredSkills: [],
    masteryPrompted: [],
    ...overrides,
  };
}

test('1. Chargen & CustomClass: availableSkills, customSpellSetIndex, doc round-trip, rollSkills, createCharacter', () => {
  _resetSkillRegistryForTests();

  // Vanilla rollSkills has no customSkills key when no custom skills are registered
  const vanillaCareer = makeEntity().career;
  const vanillaRoll = rollSkills(vanillaCareer, () => 0.5);
  assert.equal(vanillaRoll.skills.length, SKILL_COUNT);
  assert.equal('customSkills' in vanillaRoll, false);

  registerSkill({ id: 'dff:chronomancy', name: 'Chronomancy', category: 'magic', chargen: true });
  registerSkill({ id: 'dff:hidden_skill', name: 'Hidden', category: 'misc', chargen: false });

  const avail = availableSkills([SKILLS.LongBlade]);
  assert.ok(avail.includes('dff:chronomancy'));
  assert.equal(avail.includes('dff:hidden_skill'), false);
  assert.equal(avail.includes(SKILLS.LongBlade), false);

  const customCareer = buildCustomCareer({
    name: 'Chronomancer',
    hp: 8,
    skills: [
      'dff:chronomancy', SKILLS.LongBlade, SKILLS.Dodging,
      SKILLS.Running, SKILLS.CriticalStrike, SKILLS.Stealth,
      SKILLS.Climbing, SKILLS.Jumping, SKILLS.Mercantile, SKILLS.Etiquette, SKILLS.Medical, SKILLS.Backstabbing,
    ],
    stats: { strength: 50, intelligence: 60, willpower: 50, agility: 50, endurance: 50, personality: 40, speed: 50, luck: 50 },
  });
  assert.equal(customSpellSetIndex(customCareer), 1);

  const doc = customClassDoc({
    className: 'Chronomancer',
    hp: 8,
    skills: [
      ...customCareer.primarySkills,
      ...customCareer.majorSkills,
      ...customCareer.minorSkills,
    ],
    stats: { strength: 50, intelligence: 60, willpower: 50, agility: 50, endurance: 50, personality: 40, speed: 50, luck: 50 },
    advantages: [],
    disadvantages: [],
    reps: {},
  });
  assert.equal(doc.skills.primary[0], 'Chronomancy');
  const parsed = parseCustomClassDoc(doc);
  assert.equal(parsed.ok, true);
  assert.equal(parsed.value.skills[0], 'dff:chronomancy');

  const rollWithCustom = rollSkills(customCareer, () => 0.5);
  assert.ok(rollWithCustom.customSkills['dff:chronomancy'] >= 28);
  assert.equal(rollWithCustom.skills.length, SKILL_COUNT);

  const hero = makeEntity();
  createCharacter(hero, customCareer, 0, { rolls: () => 0.5 });
  assert.ok(hero.customSkills['dff:chronomancy'].value >= 28);
  assert.equal(Number.isFinite(levelUpSkillSum(hero)), true);

  // applyCharacter preserves explicit customSkills map
  const hero2 = makeEntity();
  applyCharacter(hero2, customCareer, 0, {
    stats: hero.stats,
    skills: hero.skills,
    customSkills: { 'dff:chronomancy': 44 },
  });
  assert.equal(hero2.customSkills['dff:chronomancy'].value, 44);

  _resetSkillRegistryForTests();
});

test('2. Enhanced CharSheet & LevelNotice: custom career/misc/inactive skills and announcements', () => {
  _resetSkillRegistryForTests();
  registerSkill({ id: 'dff:chronomancy', name: 'Chronomancy', category: 'magic' });
  registerSkill({ id: 'dff:blood_magic', name: 'Blood Magic', category: 'magic' });

  const entity = makeEntity({ masterSkills: true });
  entity.career.primarySkills[0] = 'dff:chronomancy';
  entity.career.majorSkills[0] = 'missing:dormant_art';
  entity.customSkills['dff:chronomancy'] = { value: 100, uses: 0, recentlyRaised: false };
  entity.customSkills['dff:blood_magic'] = { value: 40, uses: 0, recentlyRaised: false };

  const m = sheetModel(entity);
  const miscGroup = m.groups.find((g) => !g.career);
  assert.ok(miscGroup.ids.includes('dff:blood_magic'));
  assert.equal(m.skill('dff:blood_magic'), 40);
  assert.ok(m.master.candidates.some((c) => c.id === 'dff:chronomancy' && c.name === 'Chronomancy'));

  const majorRows = m.master.groups.find((g) => g.group === 'major').skills;
  const orphanRow = majorRows.find((r) => r.id === 'missing:dormant_art');
  assert.equal(orphanRow.why, 'Inactive');

  const lines = [];
  announceSkillRaise('dff:chronomancy', 45, { say: (s) => lines.push(s), doc: null });
  announceSkillMilestone('dff:chronomancy', { at: 125, title: 'Expert' }, { say: (s) => lines.push(s), doc: null });
  assert.ok(lines[0].includes('Chronomancy'));
  assert.ok(lines[1].includes('Expert of Chronomancy'));

  _resetSkillRegistryForTests();
});

test('3. Guilds: trainingSkills, numHighLowSkills, and rankNeeds include custom guild skills', () => {
  _resetSkillRegistryForTests();
  registerSkill({
    id: 'dff:chronomancy',
    name: 'Chronomancy',
    category: 'magic',
    trainers: ['MagesGuild', 'Julianos'],
    guildRankSkills: ['MagesGuild'],
  });

  assert.ok(trainingSkills(GUILDS.MagesGuild).includes('dff:chronomancy'));
  assert.ok(trainingSkills({ divine: 'Julianos' }).includes('dff:chronomancy'));
  assert.equal(trainingSkills({ order: 'Order of the Candle' }), null);

  const entity = makeEntity();
  entity.customSkills['dff:chronomancy'] = { value: 60, uses: 0, recentlyRaised: false };
  const hl = numHighLowSkills(entity, GUILDS.MagesGuild, 1);
  assert.ok(hl.high >= 1);

  const store = { dict: new Map([[GUILDS.MagesGuild.factionId, { rep: 20 }]]) };
  const memberships = { [GUILDS.MagesGuild.guildGroup]: { guild: GUILDS.MagesGuild.name, rank: 0 } };
  const needs = rankNeeds(memberships, GUILDS.MagesGuild, entity, store);
  assert.equal(needs.best.skill, 'dff:chronomancy');
  assert.equal(needs.best.value, 60);

  _resetSkillRegistryForTests();
});

test('4. Enchantments & Loot Rarity: EnhancesSkill and skill affix support custom skills', () => {
  _resetSkillRegistryForTests();
  registerSkill({
    id: 'dff:chronomancy',
    name: 'Chronomancy',
    category: 'magic',
    enchantable: true,
    lootPool: true,
  });

  assert.equal(enchantmentCost('EnhancesSkill', 'dff:chronomancy'), 900);
  assert.ok(enchantmentParamValues('EnhancesSkill').includes('dff:chronomancy'));
  assert.ok(enchantmentParams('EnhancesSkill').includes('Chronomancy'));
  assert.equal(enchantmentParamName('EnhancesSkill', 'dff:chronomancy'), 'Chronomancy');

  assert.ok(kindParams('skill', { group: 'Jewellery' }).includes('dff:chronomancy'));
  const affix = { id: 'skill', param: 'dff:chronomancy', value: 12 };
  assert.equal(validAffix(affix), true);
  assert.equal(affixLabel(affix), '+12 Chronomancy');
  assert.equal(AFFIX_KINDS.skill.label(affix), '+12 Chronomancy');

  // Dormant custom skill affix remains valid when skill is unregistered
  unregisterSkill('dff:chronomancy');
  assert.equal(validAffix(affix), true);
  assert.equal(enchantmentCost('EnhancesSkill', 'dff:chronomancy'), null);
  assert.equal(enchantmentParamName('EnhancesSkill', 'dff:chronomancy'), 'dff:chronomancy');

  _resetSkillRegistryForTests();
});

test('5. ModPluginApi: api.skills register, tally, ownership unregister, skillRaised event, cleanupModResources', () => {
  _resetSkillRegistryForTests();
  _resetModPluginApi();

  const entity = makeEntity();
  setModApiContext({ player: entity });

  const apiA = createModApi('mod_alpha');
  const apiB = createModApi('mod_beta');

  apiA.skills.register({ id: 'mod_alpha:blood_magic', name: 'Blood Magic', category: 'magic', advancementMultiplier: 1 });
  assert.equal(apiA.skills.isActive('mod_alpha:blood_magic'), true);
  assert.equal(apiA.skills.getDef('mod_alpha:blood_magic')?.modId, 'mod_alpha');
  assert.ok(apiA.skills.getAll().some((d) => d.id === 'mod_alpha:blood_magic'));

  // Cross-mod unregister must fail
  assert.equal(apiB.skills.unregister('mod_alpha:blood_magic'), false);

  const events = [];
  const handler = (evt) => events.push(evt);
  onModEvent('skillRaised', handler);

  apiA.skills.tally('mod_alpha:blood_magic', 500);
  assert.equal(entity.customSkills['mod_alpha:blood_magic'].uses, 500);
  const before = apiA.skills.getPermanentValue('mod_alpha:blood_magic');
  raiseSkills(entity);
  assert.equal(apiA.skills.getPermanentValue('mod_alpha:blood_magic'), before + 1);
  assert.equal(apiA.skills.getValue('mod_alpha:blood_magic'), before + 1);
  assert.ok(events.some((e) => e.skillId === 'mod_alpha:blood_magic' && e.newValue === before + 1));

  offModEvent('skillRaised', handler);

  // cleanupModResources unregisters mod_alpha's skills automatically
  cleanupModResources('mod_alpha');
  assert.equal(isSkillActive('mod_alpha:blood_magic'), false);

  _resetModPluginApi();
  _resetSkillRegistryForTests();
});
