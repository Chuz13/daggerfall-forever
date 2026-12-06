import test from 'node:test';
import assert from 'node:assert/strict';

import {
  _resetSkillRegistryForTests,
  registerSkill,
  unregisterSkill,
  unregisterModSkills,
  getSkillDef,
  isSkillRegistered,
  isSkillActive,
  getCustomSkillIds,
  getChargenCustomSkillIds,
  getTrainersFor,
  getGuildRankSkillsFor,
  getEnchantableCustomSkills,
  getLootPoolCustomSkillIds,
} from '../../src/systems/skills/skillRegistry.js';

import {
  SKILLS,
  SKILL_COUNT,
  permanentSkillValue,
  skillValue,
  tallySkill,
  getSkillRecentlyIncreased,
  setSkillRecentlyIncreased,
  resetSkillsRecentlyRaised,
  levelUpSkillSum,
  skillName,
  allActiveSkillIds,
  isMagicSkill,
  isLanguageSkill,
  isArmorSkill,
  orphanedCareerSkills,
  ensureCustomSkillEntry,
} from '../../src/systems/skills.js';

import {
  masterSkill,
  masteryRefusal,
  masteryChoiceRows,
  setMasterSkillsGate,
  setMasterSkills,
} from '../../src/systems/masterSkills.js';

import {
  raiseSkills,
  skillAdvanceProgress,
  skillAdvancementMultiplier,
  alreadyMasteredASkill,
} from '../../src/systems/advancement.js';

import { addSkillProgress, levelingSettings } from '../../src/systems/oblivionLeveling.js';
import { snapshotPlayer, restorePlayer, SAVE_VERSION } from '../../src/systems/save/save.js';
import { swapOutChoices, swapInChoices, swapCostFor, swapSkill } from '../../src/systems/skillSwap.js';
import { trainSkill } from '../../src/systems/guild/guildServiceActions.js';
import { groupsOf, writePlayer, hearthOf, bornValues, foundFamily, readFamily } from '../../src/systems/legacy/family.js';
import { registerEntityFold, computeEntityMods, EMPTY_MODS } from '../../src/systems/entityMods.js';
import { playerEntity } from '../../src/characters/playerEntity.js';

function makeTestEntity(overrides = {}) {
  return {
    ...structuredClone(playerEntity),
    name: 'TestHero',
    characterId: 'char-test-1',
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
    startingLevelUpSkillSum: 180,
    currentLevelUpSkillSum: 180,
    goldPieces: 200000,
    items: [],
    spells: [],
    activeEffects: [],
    masteredSkills: [],
    masteryPrompted: [],
    ...overrides,
  };
}

test('1. SkillRegistry: validation, opt-in gating, queries, and unregister', () => {
  _resetSkillRegistryForTests();

  assert.throws(() => registerSkill({ id: 'badid', name: 'Bad', category: 'magic' }), TypeError);
  assert.throws(() => registerSkill({ id: 'test:bad_cat', name: 'Bad', category: 'invalid' }), TypeError);

  let enabled = true;
  const chrono = registerSkill({
    id: 'dff:chronomancy',
    name: 'Chronomancy',
    category: 'magic',
    primaryAttribute: 'int',
    advancementMultiplier: 2,
    isActive: () => enabled,
    trainers: ['mages_guild'],
    guildRankSkills: ['mages_guild'],
    enchantable: true,
    lootPool: true,
    modId: 'dff_core',
    startingValue: 12,
  });

  assert.equal(chrono.id, 'dff:chronomancy');
  assert.equal(isSkillRegistered('dff:chronomancy'), true);
  assert.equal(isSkillActive('dff:chronomancy'), true);
  assert.throws(() => registerSkill({ id: 'dff:chronomancy', name: 'Dup', category: 'magic' }), Error);

  assert.deepEqual(getCustomSkillIds({ activeOnly: true }), ['dff:chronomancy']);
  assert.deepEqual(getChargenCustomSkillIds(), ['dff:chronomancy']);
  assert.equal(getTrainersFor('mages_guild').length, 1);
  assert.equal(getGuildRankSkillsFor('mages_guild').length, 1);
  assert.equal(getEnchantableCustomSkills().length, 1);
  assert.deepEqual(getLootPoolCustomSkillIds(), ['dff:chronomancy']);

  enabled = false;
  assert.equal(isSkillActive('dff:chronomancy'), false);
  assert.deepEqual(getCustomSkillIds({ activeOnly: true }), []);
  assert.deepEqual(getCustomSkillIds({ activeOnly: false }), ['dff:chronomancy']);
  assert.deepEqual(getChargenCustomSkillIds(), []);
  assert.equal(getTrainersFor('mages_guild').length, 0);

  assert.equal(unregisterModSkills('dff_core'), 1);
  assert.equal(isSkillRegistered('dff:chronomancy'), false);
  assert.equal(unregisterSkill('dff:chronomancy'), false);

  _resetSkillRegistryForTests();
});

test('2. Dual-key facade: skills.js read/write, enemy flat skills, classification, and levelUpSkillSum', () => {
  _resetSkillRegistryForTests();
  registerSkill({ id: 'dff:chronomancy', name: 'Chronomancy', category: 'magic' });
  registerSkill({ id: 'dff:elvish', name: 'Elvish', category: 'language' });
  registerSkill({ id: 'dff:heavy_armor', name: 'Heavy Armor', category: 'armor', armorWeight: 'heavy' });

  const entity = makeTestEntity();
  ensureCustomSkillEntry(entity, 'dff:chronomancy');
  entity.customSkills['dff:chronomancy'].value = 45;

  assert.equal(permanentSkillValue(entity, 'dff:chronomancy'), 45);
  assert.equal(skillValue(entity, 'dff:chronomancy'), 45);
  assert.equal(skillName('dff:chronomancy'), 'Chronomancy');
  assert.equal(isMagicSkill('dff:chronomancy'), true);
  assert.equal(isLanguageSkill('dff:elvish'), true);
  assert.equal(isArmorSkill('dff:heavy_armor'), true);
  assert.ok(allActiveSkillIds().includes('dff:chronomancy'));

  // Enemy flat numeric skills must return the flat number even for custom skill IDs
  const enemy = { skills: 55 };
  assert.equal(permanentSkillValue(enemy, 'dff:chronomancy'), 55);

  // Tally + recentlyRaised
  tallySkill(entity, 'dff:chronomancy', 3);
  assert.equal(entity.customSkills['dff:chronomancy'].uses, 3);
  setSkillRecentlyIncreased(entity, 'dff:chronomancy');
  assert.equal(getSkillRecentlyIncreased(entity, 'dff:chronomancy'), true);
  resetSkillsRecentlyRaised(entity);
  assert.equal(getSkillRecentlyIncreased(entity, 'dff:chronomancy'), false);

  // Orphaned career skill never produces NaN in levelUpSkillSum
  entity.career.primarySkills[0] = 'missing_mod:blood_magic';
  assert.deepEqual(orphanedCareerSkills(entity), ['missing_mod:blood_magic']);
  const sum = levelUpSkillSum(entity);
  assert.equal(Number.isFinite(sum), true);

  _resetSkillRegistryForTests();
});

test('3. Save-integrity matrix: legacy load, load-order independence, dormant retention, and 0-gold orphan swap', () => {
  _resetSkillRegistryForTests();

  // 3a. Legacy 35-skill snapshot loads cleanly when a custom skill is registered
  registerSkill({ id: 'mod_a:chronomancy', name: 'Chronomancy', category: 'magic', startingValue: 15 });
  const legacySource = makeTestEntity();
  delete legacySource.customSkills;
  const legacySnap = snapshotPlayer(legacySource);
  legacySnap.v = SAVE_VERSION;
  const restoredFromLegacy = makeTestEntity();
  restorePlayer(restoredFromLegacy, legacySnap, null, { dryRun: true });
  assert.equal(restoredFromLegacy.customSkills['mod_a:chronomancy'].value, 15);
  assert.equal(Number.isFinite(levelUpSkillSum(restoredFromLegacy)), true);

  // 3b. Dormant retention across save/load when mod is unloaded, then reloaded in different order
  registerSkill({ id: 'mod_b:blood_magic', name: 'Blood Magic', category: 'magic', startingValue: 10 });
  restoredFromLegacy.customSkills['mod_b:blood_magic'] = { value: 64, uses: 7, recentlyRaised: true };
  restoredFromLegacy.customSkillUseFrac = { 'mod_b:blood_magic': 0.75, bad_key: 0.5, 'mod_b:nan_key': NaN };
  restoredFromLegacy.customSkillProgress = { 'mod_b:blood_magic': 0.25, bad_key: 0.9 };
  restoredFromLegacy.masteredSkills = [SKILLS.LongBlade, 'mod_b:blood_magic'];
  restoredFromLegacy.masteryPrompted = ['mod_b:blood_magic'];
  restoredFromLegacy.career.primarySkills[0] = 'mod_b:blood_magic';
  const snapWithCustom = snapshotPlayer(restoredFromLegacy);
  assert.deepEqual(snapWithCustom.customSkillUseFrac, { 'mod_b:blood_magic': 0.75 });
  assert.deepEqual(snapWithCustom.customSkillProgress, { 'mod_b:blood_magic': 0.25 });

  // Unload mod_b: save/restore must keep dormant customSkills & allow 0-gold swap
  unregisterSkill('mod_b:blood_magic');
  const whileUnloaded = makeTestEntity();
  restorePlayer(whileUnloaded, snapWithCustom, null, { dryRun: true });
  assert.equal(whileUnloaded.customSkills['mod_b:blood_magic'].value, 64);
  assert.equal(whileUnloaded.customSkills['mod_b:blood_magic'].uses, 7);
  assert.deepEqual(whileUnloaded.customSkillUseFrac, { 'mod_b:blood_magic': 0.75 });
  assert.deepEqual(whileUnloaded.customSkillProgress, { 'mod_b:blood_magic': 0.25 });
  assert.ok(whileUnloaded.masteredSkills.includes('mod_b:blood_magic'));

  // Orphaned career skill can be swapped out for 0 gold and frees its mastery slot
  assert.equal(swapCostFor('mod_b:blood_magic'), 0);
  assert.ok(swapOutChoices(whileUnloaded).includes('mod_b:blood_magic'));
  assert.ok(swapInChoices(whileUnloaded).includes('mod_a:chronomancy'));
  const goldBefore = whileUnloaded.goldPieces;
  const swapRes = swapSkill(whileUnloaded, 'mod_b:blood_magic', 'mod_a:chronomancy');
  assert.equal(swapRes.ok, true);
  assert.equal(whileUnloaded.goldPieces, goldBefore);
  assert.equal(whileUnloaded.masteredSkills.includes('mod_b:blood_magic'), false);

  // Reload mod_b in a different registration order -> dormant value 64 is still intact
  const snapDormant = snapshotPlayer(whileUnloaded);
  _resetSkillRegistryForTests();
  registerSkill({ id: 'mod_b:blood_magic', name: 'Blood Magic', category: 'magic', startingValue: 10 });
  registerSkill({ id: 'mod_a:chronomancy', name: 'Chronomancy', category: 'magic', startingValue: 15 });
  const reloaded = makeTestEntity();
  restorePlayer(reloaded, snapDormant, null, { dryRun: true });
  assert.equal(reloaded.customSkills['mod_b:blood_magic'].value, 64);

  _resetSkillRegistryForTests();
});

test('4. Master Skills 100->200 for custom skills (including hold/return practice)', () => {
  _resetSkillRegistryForTests();
  setMasterSkillsGate(() => null);
  registerSkill({ id: 'dff:chronomancy', name: 'Chronomancy', category: 'magic', advancementMultiplier: 1 });

  const entity = makeTestEntity({ masterSkills: true });
  entity.career.primarySkills[0] = 'dff:chronomancy';
  entity.customSkills['dff:chronomancy'] = { value: 100, uses: 15, recentlyRaised: false };

  assert.equal(masteryRefusal(entity, 'dff:chronomancy'), null);
  const rows = masteryChoiceRows(entity, 'dff:chronomancy', skillName);
  assert.ok(rows[0].includes('Chronomancy'));
  const res = masterSkill(entity, 'dff:chronomancy', skillName);
  assert.equal(res.ok, true);
  assert.ok(res.text.includes('Chronomancy'));
  assert.equal(entity.customSkills['dff:chronomancy'].uses, 0);

  // Tally overcap & advance 100 -> 101
  tallySkill(entity, 'dff:chronomancy', 5000);
  assert.ok(entity.customSkills['dff:chronomancy'].uses > 0);
  // Single-burst tally is intentionally spam-damped by skillSoftcap; accumulate enough uses for 100 -> 101
  entity.customSkills['dff:chronomancy'].uses = 500;
  const raised = raiseSkills(entity);
  assert.ok(raised.includes('dff:chronomancy'));
  assert.equal(entity.customSkills['dff:chronomancy'].value, 101);

  // Toggle Master Skills off -> holds practice; toggle back on -> returns practice
  entity.customSkills['dff:chronomancy'].uses = 42;
  setMasterSkills(entity, false);
  assert.equal(entity.masterSkills, false);
  assert.equal(entity.masterPracticeHeld['dff:chronomancy'], 42);
  entity.customSkills['dff:chronomancy'].uses = 0;
  setMasterSkills(entity, true);
  assert.equal(entity.masterSkills, true);
  assert.equal(entity.customSkills['dff:chronomancy'].uses, 42);

  _resetSkillRegistryForTests();
});

test('5. 95-lock in advancement.js respects custom skills', () => {
  _resetSkillRegistryForTests();
  registerSkill({ id: 'dff:chronomancy', name: 'Chronomancy', category: 'magic', advancementMultiplier: 1 });

  const entity = makeTestEntity({ masterSkills: false });
  entity.skills[SKILLS.LongBlade] = 100; // primary already mastered -> 95 lock active
  assert.equal(alreadyMasteredASkill(entity), true);

  entity.customSkills['dff:chronomancy'] = { value: 95, uses: 5000, recentlyRaised: false };
  const prog = skillAdvanceProgress(entity, 'dff:chronomancy');
  assert.equal(prog.held, 'lock');
  assert.equal(prog.ready, false);

  const raised = raiseSkills(entity);
  assert.equal(raised.includes('dff:chronomancy'), false);
  assert.equal(entity.customSkills['dff:chronomancy'].value, 95);

  // With Master Skills enabled, 95-lock lifts
  entity.masterSkills = true;
  entity.customSkills['dff:chronomancy'].uses = 5000;
  const raisedMaster = raiseSkills(entity);
  assert.equal(raisedMaster.includes('dff:chronomancy'), true);
  assert.equal(entity.customSkills['dff:chronomancy'].value, 96);

  _resetSkillRegistryForTests();
});

test('6. Oblivion leveling: addSkillProgress supports custom skill IDs', () => {
  _resetSkillRegistryForTests();
  registerSkill({ id: 'dff:chronomancy', name: 'Chronomancy', category: 'magic' });

  const entity = makeTestEntity({ levelProgress: 0 });
  entity.career.primarySkills[0] = 'dff:chronomancy';
  entity.customSkills['dff:chronomancy'] = { value: 40, uses: 0, recentlyRaised: false };

  const added = addSkillProgress(entity, 'dff:chronomancy', levelingSettings());
  assert.ok(added > 0);
  assert.ok(entity.levelProgress > 0);

  entity.customSkills['dff:chronomancy'].value = 100;
  assert.equal(addSkillProgress(entity, 'dff:chronomancy', levelingSettings()), 0);

  _resetSkillRegistryForTests();
});

test('7. Guild training: trainSkill works cleanly for custom skills', () => {
  _resetSkillRegistryForTests();
  registerSkill({ id: 'dff:chronomancy', name: 'Chronomancy', category: 'magic', advancementMultiplier: 1 });

  const entity = makeTestEntity({ goldPieces: 5000 });
  entity.customSkills['dff:chronomancy'] = { value: 20, uses: 0, recentlyRaised: false };
  assert.equal(skillAdvancementMultiplier('dff:chronomancy'), 1);

  const out = trainSkill(entity, 'dff:chronomancy', 1000, () => 0.5);
  assert.equal(out.skill, 'dff:chronomancy');
  assert.ok(out.tally > 0);
  tallySkill(entity, out.skill, out.tally);
  assert.equal(entity.customSkills['dff:chronomancy'].uses, out.tally);
  assert.equal(Number.isFinite(entity.customSkills['dff:chronomancy'].value), true);

  _resetSkillRegistryForTests();
});

test('8. Project Legacy family: groupsOf, writePlayer, hearthOf, bornValues, readFamily', () => {
  _resetSkillRegistryForTests();
  registerSkill({ id: 'dff:chronomancy', name: 'Chronomancy', category: 'magic' });

  const entity = makeTestEntity();
  entity.career.primarySkills[0] = 'dff:chronomancy';
  entity.customSkills['dff:chronomancy'] = { value: 60, uses: 0, recentlyRaised: false };

  const grp = groupsOf(entity.career);
  assert.ok(grp.primary.includes('dff:chronomancy'));

  const person = writePlayer({}, entity);
  assert.equal(person.customSkills['dff:chronomancy'].value, 60);

  const hearth = hearthOf(person);
  assert.equal(hearth['dff:chronomancy'], 3);
  person.hearth = hearth;

  const rolled = {
    stats: { strength: 50, intelligence: 50, willpower: 50, agility: 50, endurance: 50, personality: 50, speed: 50, luck: 50 },
    skills: new Array(SKILL_COUNT).fill(20),
  };
  const born = bornValues(person, rolled);
  assert.equal(born.customSkills['dff:chronomancy'], 3);

  // Vanilla person with no custom hearth keeps exact { stats, skills } shape
  const vanillaBorn = bornValues({ blood: {}, hearth: { 0: 2 } }, rolled);
  assert.equal('customSkills' in vanillaBorn, false);

  const family = foundFamily(entity);
  const roundTripped = readFamily(family);
  assert.equal(roundTripped.people[0].customSkills['dff:chronomancy'].value, 60);

  _resetSkillRegistryForTests();
});

test('9. entityMods auto-recomputes when a custom skill raises', () => {
  _resetSkillRegistryForTests();
  registerSkill({ id: 'dff:iron_skin', name: 'Iron Skin', category: 'armor', armorWeight: 'heavy', advancementMultiplier: 1 });
  registerEntityFold('test_iron_skin', (entity) => {
    const v = entity?.customSkills?.['dff:iron_skin']?.value ?? 0;
    return { armorParts: [v, v, v, v, v, v, v] };
  });

  const entity = makeTestEntity();
  entity.customSkills['dff:iron_skin'] = { value: 20, uses: 5000, recentlyRaised: false };
  computeEntityMods(entity);
  assert.equal(entity._mods.armorParts[0], 20);

  const raised = raiseSkills(entity);
  assert.ok(raised.includes('dff:iron_skin'));
  assert.equal(entity.customSkills['dff:iron_skin'].value, 21);
  assert.equal(entity._mods.armorParts[0], 21);

  registerEntityFold('test_iron_skin', () => EMPTY_MODS);
  _resetSkillRegistryForTests();
});
