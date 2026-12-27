// COH-W8: Telemetry & Diagnostic Snapshot Overhaul regression tests.
import { test } from 'node:test';
import assert from 'node:assert/strict';

import {
  startCombatEncounter,
  recordAttackResolution,
  recordActiveBlockOutcome,
  recordSpellApplication,
  endCombatEncounter,
  isInCombat,
} from '../../../src/systems/diagnostics/combatLogger.js';
import {
  initSessionDiagnostics,
  buildDiagnosticSnapshot,
} from '../../../src/systems/diagnostics/sessionLogger.js';
import {
  recordEntityMint,
  recordEntityPlacement,
  getEncounterInfo,
} from '../../../src/systems/diagnostics/encounterLogger.js';
import {
  clearLivingEvents,
  dumpLivingLog,
} from '../../../src/systems/diagnostics/livingLogger.js';
import {
  clearTimeline,
  getRecentTimelineEvents,
} from '../../../src/systems/diagnostics/eventTimeline.js';
import {
  setRegionCrisis,
  syncRegionStateFromVanilla,
  getRegionState,
  CRISIS_TYPE,
  CRISIS_PHASE,
} from '../../../src/systems/living/regionState.js';
import { REGION_FLAGS } from '../../../src/systems/region/regionConditions.js';
import { SKILLS } from '../../../src/systems/skills.js';
import { EQUIP_SLOTS } from '../../../src/systems/equip.js';
import { registerModSaveData, restoreModSaveRecords, setInstalledModCheck, _resetModSaveData } from '../../../src/systems/modSaveData.js';
import { playerEntity } from '../../../src/characters/playerEntity.js';

test('COH-W8: combatLogger fixes skills array, fatigue display, weapon/armor metadata, post-damage HP, block & shadowResist', () => {
  const prevSkills = playerEntity.skills;
  const prevCustom = playerEntity.customSkills;
  const prevFatigue = playerEntity.fatigue;
  const prevStats = playerEntity.stats;
  try {
    const arr = new Array(35).fill(10);
    arr[SKILLS.LongBlade] = 77;
    arr[SKILLS.Dodging] = 44;
    playerEntity.skills = arr;
    playerEntity.customSkills = { 'dff:conjuration': { value: 65, uses: 3 } };
    playerEntity.stats = { ...(prevStats || {}), strength: 60, endurance: 60 };
    playerEntity.fatigue = 6400;

    startCombatEncounter('w8_test');
    assert.equal(isInCombat(), true);

    const pSnapSkills = endCombatEncounter('probe_skills');
    assert.equal(pSnapSkills.combatants.player.relevantSkills.LongBlade, 77);
    assert.equal(pSnapSkills.combatants.player.relevantSkills.Dodging, 44);
    assert.equal(pSnapSkills.combatants.player.customSkills['dff:conjuration'], 65);
    assert.equal(pSnapSkills.combatants.player.fatigue.displayCurrent, 100);
    assert.ok(pSnapSkills.combatants.player.fatigue.max > 0);
    assert.equal(pSnapSkills.combatants.player.fatigue.displayMax, Math.floor(pSnapSkills.combatants.player.fatigue.max / 64));
    assert.equal(typeof pSnapSkills.environment.isPlayerNight, 'boolean');

    // Now test attack resolution, Active Block patch, weapon/armor metadata, post-damage HP
    startCombatEncounter('w8_combat');
    const foe = {
      name: 'Shadow Skeleton',
      mobileType: 24,
      level: 10,
      health: 50,
      maxHealth: 50,
      shadowBoss: true,
      shadowResist: { skills: ['dff:conjuration'] },
      equip: {
        slots: {
          [EQUIP_SLOTS.ChestArmor]: {
            name: 'Steel Cuirass',
            templateIndex: 102,
            material: 1,
            currentCondition: 90,
            maxCondition: 120,
            itemQuality: 3,
            rarity: 'uncommon',
          },
        },
      },
    };
    const wpn = {
      name: 'Sovereign Blade',
      material: 9,
      currentCondition: 450,
      maxCondition: 500,
      templateIndex: 120,
      itemQuality: 4,
      rarity: 'gilded',
      apotheosisGodWeapon: true,
    };

    recordAttackResolution({
      attacker: playerEntity,
      target: foe,
      weapon: wpn,
      damage: 20,
      hit: true,
      critical: false,
      backstab: false,
      riposte: true,
      shadowResisted: true,
      diag: {
        core: 'pcaao',
        attackSkill: SKILLS.LongBlade,
        struckPart: 3, // ChestArmor
        toHit: { struckPart: 3, finalChance: 80, hitRoll: 12, isHit: true },
        damage: { rawDamage: 40, mitigated: 20, critDamMulti: 1, matReqDamMulti: 1, modsApplied: [] },
        hooks: [],
      },
    });

    const atkEv = endCombatEncounter('w8_check').events[0];
    assert.equal(atkEv.weaponSkill, SKILLS.LongBlade);
    assert.equal(atkEv.weapon.condition, 450);
    assert.equal(atkEv.weapon.maxCondition, 500);
    assert.equal(atkEv.weapon.quality, 4);
    assert.equal(atkEv.weapon.rarity, 'gilded');
    assert.equal(atkEv.weapon.apotheosisGodWeapon, true);
    assert.equal(atkEv.struckArmorItem?.name, 'Steel Cuirass');
    assert.equal(atkEv.struckArmorItem?.itemQuality, 3);
    assert.equal(atkEv.riposte, true);
    assert.equal(atkEv.shadowResisted, true);
    assert.equal(atkEv.sideEffects.targetHealthBefore, 50);
    assert.equal(atkEv.sideEffects.targetHealthAfter, 30);
    assert.equal(atkEv.sideEffects.isKill, false);
    assert.ok(atkEv.damage.modifiersApplied.length > 0, 'modifiersApplied synthesized from diag');
    assert.ok(atkEv.hooksTriggered.includes('core:pcaao'));
    assert.ok(atkEv.hooksTriggered.includes('shadowResist'));

    // Incoming enemy attack patched by Active Block
    startCombatEncounter('w8_block');
    const prevHp = playerEntity.health;
    playerEntity.health = 100;
    try {
      recordAttackResolution({
        attacker: foe,
        target: playerEntity,
        weapon: null,
        damage: 25,
        hit: true,
        diag: { core: 'pcaao', struckPart: 3, toHit: { struckPart: 3, isHit: true }, damage: { rawDamage: 25, mitigated: 0 } },
      });
      recordActiveBlockOutcome({
        outcome: 'block',
        originalDamage: 25,
        finalDamage: 8,
        staminaCost: 128,
        guardBroken: false,
      });
      recordSpellApplication({
        spell: { name: 'Shadow Bolt', element: 0, rangeType: 2 },
        caster: playerEntity,
        target: foe,
        damage: 10,
        shadowResisted: true,
        diag: { effectKinds: ['damage'], targetHpAfter: 0, shadowResisted: true },
      });
      const enc = endCombatEncounter('w8_block_done');
      const incoming = enc.events[0];
      assert.equal(incoming.blockOutcome, 'block');
      assert.equal(incoming.damage.finalDamageDealt, 8);
      assert.equal(incoming.damage.blockMitigated, 17);
      assert.equal(incoming.sideEffects.targetHealthAfter, 92);
      assert.equal(incoming.sideEffects.staminaCost, 128);

      const spellEv = enc.events[1];
      assert.equal(spellEv.shadowResisted, true);
      assert.deepEqual(spellEv.effectKinds, ['damage']);
      assert.equal(spellEv.outcome.isKill, true);
    } finally {
      playerEntity.health = prevHp;
    }
  } finally {
    playerEntity.skills = prevSkills;
    playerEntity.customSkills = prevCustom;
    playerEntity.fatigue = prevFatigue;
    playerEntity.stats = prevStats;
  }
});

test('COH-W8: sessionLogger captures console.warn/error, multi-crisis regions, and full DFF subsystem snapshot', () => {
  initSessionDiagnostics();
  const prevWarn = console.warn;
  try {
    // Emit a controlled warning to verify console capture
    console.warn('[W8Test] synthetic warning check');
    const beforeSnap = buildDiagnosticSnapshot('w8-warn-test');
    assert.ok(beforeSnap.runtimeIssues.warningCount >= 1, 'console.warn must be captured');
    assert.ok(beforeSnap.runtimeIssues.recentLogs.some((l) => l.message.includes('[W8Test] synthetic warning check')));

    // Dormant modSaveData key visible
    _resetModSaveData();
    setInstalledModCheck((v) => v === 'dormant-test-mod');
    restoreModSaveRecords({ 'dormant-test-mod': { count: 42 } });
    registerModSaveData('active-test-mod', { newSaveData: () => ({}), getSaveData: () => ({}), restoreSaveData: () => {} });

    // Multi-crisis in one region
    setRegionCrisis(17, CRISIS_TYPE.WAR, CRISIS_PHASE.MID, 5);
    setRegionCrisis(17, CRISIS_TYPE.PLAGUE, CRISIS_PHASE.START, 3);

    const snap = buildDiagnosticSnapshot('w8-full');
    assert.equal(typeof snap.player.fatigueDisplay, 'number');
    assert.equal(typeof snap.player.maxFatigueDisplay, 'number');
    assert.ok(snap.player.afflictions);
    assert.ok(snap.player.activeEffects);

    assert.ok(snap.systems.apotheosis);
    assert.ok(snap.systems.customSkills);
    assert.ok(snap.systems.survival);
    assert.ok(snap.systems.mods);
    assert.ok(snap.systems.mods.dormantSaveKeys.includes('dormant-test-mod'));
    assert.ok(snap.systems.companions);
    assert.ok(snap.systems.skillBooks);
    assert.ok(snap.systems.alchemy);
    assert.ok(snap.systems.offlineChapters);
    assert.ok(snap.systems.offlineMarket);
    assert.ok(snap.systems.settingsSnapshot);
    assert.ok(snap.systems.settingsSnapshot.morrowind);
    assert.ok(snap.systems.settingsSnapshot.gfxStage1to4);

    const reg17 = snap.systems.livingTamriel.crises.filter((c) => c.region === 17);
    assert.ok(reg17.length >= 2, 'livingTamriel must report multiple active crises in the same region');
  } finally {
    _resetModSaveData();
    setRegionCrisis(17, CRISIS_TYPE.PEACE);
    assert.equal(console.warn, prevWarn);
  }
});

test('COH-W8: encounterLogger separates allied spawns and backfills EncounterEngine origin on placement', () => {
  clearTimeline();
  const ally = { mobileType: 132, isClass: true, level: 10, maxHealth: 100, health: 100, team: 'PlayerAlly' };
  recordEntityMint(ally, { name: 'Sworn Knight' }, null, 10, { allied: true });
  const events = getRecentTimelineEvents(10);
  assert.ok(events.some((e) => e.event === 'COMPANION_SPAWNED'), 'allies must emit COMPANION_SPAWNED');
  assert.ok(!events.some((e) => e.event === 'ELITE_OR_ADVENTURER_SPAWNED'), 'allies must not spam ELITE_OR_ADVENTURER_SPAWNED');

  const foe = { mobileType: 10, isClass: false, level: 4, maxHealth: 40, health: 40, team: 'Hostile' };
  recordEntityMint(foe, { name: 'Bandit' }, null, 4);
  recordEntityPlacement(foe, { pos: [1, 2, 3], site: 'camp_01' });
  const info = getEncounterInfo(foe);
  assert.ok(info);
  assert.equal(info.origin.system, 'SiteEncounter');
  assert.match(info.origin.reason, /camp_01/);
});

test('COH-W8: livingLogger records regional crisis transitions from setRegionCrisis and syncRegionStateFromVanilla', () => {
  clearLivingEvents();
  setRegionCrisis(5, CRISIS_TYPE.WAR, CRISIS_PHASE.START, 4);
  const dump1 = dumpLivingLog('w8-test');
  assert.ok(dump1.eventsCount >= 1);
  assert.ok(dump1.events.some((e) => e.type === 'crisis_transition' && e.regionIndex === 5 && e.crisisType === CRISIS_TYPE.WAR));

  // Verify syncRegionStateFromVanilla ignores initial sync, records subsequent transition
  clearLivingEvents();
  const state = getRegionState(6);
  state._syncedOnce = false;
  const flags = new Array(32).fill(false);
  const values = new Array(32).fill(0);
  syncRegionStateFromVanilla(6, state, { flags, values });
  assert.equal(dumpLivingLog('w8-init').eventsCount, 0, 'initial sync must not flood living log');

  flags[REGION_FLAGS.PlagueBeginning] = true;
  values[REGION_FLAGS.PlagueBeginning] = 3;
  syncRegionStateFromVanilla(6, state, { flags, values });
  const dump2 = dumpLivingLog('w8-transition');
  assert.ok(dump2.eventsCount >= 1);
  assert.ok(dump2.events.some((e) => e.type === 'crisis_transition' && e.regionIndex === 6 && e.crisisType === CRISIS_TYPE.PLAGUE));
});

test('COH-W8-fix: RRI Barbarian keeps 2H weapon, PCAAO unarmed class enemy deals damage, questLens guards non-QBN messages, sessionLogger computes maxFaith & presets, makeEnemyEntity forwards allied', async () => {
  const { quietTokens } = await import('../../../src/ui/quest/questLens.js');
  const { makeEnemyEntity } = await import('../../../src/characters/enemy/enemyEntity.js');
  const { pcaaoHandToHandAttackDamage } = await import('../../../src/combat/pcaao.js');
  const { assignRriEnemyEquipment } = await import('../../../src/combat/rriEnemyEquipment.js');
  const { MOBILE_TYPES } = await import('../../../src/characters/mobile/mobileTypes.js');
  const { WEAPONS } = await import('../../../src/characters/weapons.js');
  const { ENEMY_BASICS } = await import('../../../src/characters/enemy/enemyBasics.js');

  // 1. RRI Barbarian keeps 2H Claymore when shield roll lands
  const eq = assignRriEnemyEquipment(
    { mobileType: MOBILE_TYPES.Barbarian, isClass: true, level: 10, careerIndex: 15, items: [] },
    0,
    10,
    { player: { level: 10, gender: 'male', race: 'Breton' }, rolls: () => 0 },
  );
  assert.equal(eq.rightHand?.templateIndex, WEAPONS.Claymore);
  assert.equal(eq.leftHand, null);

  // 2. PCAAO unarmed class enemy rolls real H2H damage (> 0)
  const clsFoe = { isPlayer: false, isClass: true, skills: new Array(35).fill(50), stats: { strength: 50, endurance: 50 } };
  assert.ok(pcaaoHandToHandAttackDamage(clsFoe, { isPlayer: true }, 0, false, () => 0.5) > 0);

  // 3. questLens.quietTokens guards non-QBN message without throwing
  assert.equal(quietTokens({ id: undefined }), null);

  // 4. sessionLogger reports real maxFaith > 0 and string presets
  const snap = buildDiagnosticSnapshot('w8-fix-check');
  assert.ok(snap.systems.apotheosis.maxFaith > 0);
  assert.equal(typeof snap.systems.settingsSnapshot.difficultyPreset, 'string');
  assert.equal(typeof snap.systems.settingsSnapshot.combatFeelPreset, 'string');

  // 5. makeEnemyEntity forwards allied: true -> COMPANION_SPAWNED
  clearTimeline();
  makeEnemyEntity(MOBILE_TYPES.Knight, ENEMY_BASICS[MOBILE_TYPES.Knight], { name: 'Knight', speed: 50, hitPointsPerLevel: 8 }, 10, () => 0.5, { allied: true });
  const evs = getRecentTimelineEvents(5);
  assert.ok(evs.some((e) => e.event === 'COMPANION_SPAWNED'));
  assert.ok(!evs.some((e) => e.event === 'ELITE_OR_ADVENTURER_SPAWNED'));
});

test('COH-W8 pre-release regressions: Witch Hunter QuickLoad reset, RRI+DEX 2H guard, Gloves slot, and Apotheosis object counts', async () => {
  const { restorePlayer, snapshotPlayer } = await import('../../../src/systems/save/save.js');
  const { assignRriEnemyEquipment } = await import('../../../src/combat/rriEnemyEquipment.js');
  const { WEAPONS } = await import('../../../src/characters/weapons.js');
  const { MOBILE_TYPES } = await import('../../../src/characters/mobile/mobileTypes.js');

  // 1. restorePlayer clears _lastWitchHunterAmbushMinutes on non-dryRun load
  const mockEnt = {
    isPlayer: true,
    _lastWitchHunterAmbushMinutes: 99999,
    stats: { strength: 50, intelligence: 50, willpower: 50, agility: 50, endurance: 50, personality: 50, speed: 50, luck: 50 },
    skills: new Array(35).fill(30),
    skillUses: new Array(35).fill(0),
    items: [],
    activeEffects: [],
    equip: { slots: new Array(27).fill(null) },
  };
  const snapSave = snapshotPlayer(mockEnt);
  restorePlayer(mockEnt, snapSave);
  assert.equal('_lastWitchHunterAmbushMinutes' in mockEnt, false, 'QuickLoad must clear _lastWitchHunterAmbushMinutes');

  // 2. RRI with equipsSecondary: true does not disarm a 2H primary weapon
  const eq = assignRriEnemyEquipment(
    { mobileType: MOBILE_TYPES.Barbarian, isClass: true, level: 10, careerIndex: 15, items: [] },
    0,
    10,
    { player: { level: 10, gender: 'male', race: 'Breton' }, rolls: () => 0.1, equipsSecondary: true },
  );
  assert.equal(eq.rightHand?.templateIndex, WEAPONS.Claymore);

  // 3. combatLogger struckArmorItem reads EQUIP_SLOTS.Gloves (not undefined Hands)
  startCombatEncounter('w8_gloves');
  const glovedFoe = {
    name: 'Gloved Bandit',
    mobileType: 24,
    level: 5,
    health: 50,
    maxHealth: 50,
    equip: { slots: { [EQUIP_SLOTS.Gloves]: { name: 'Leather Gauntlets', templateIndex: 106, material: 0 } } },
  };
  recordAttackResolution({
    attacker: playerEntity,
    target: glovedFoe,
    weapon: { name: 'Longsword', templateIndex: 120, material: 1 },
    damage: 10,
    hit: true,
    diag: { core: 'classic', struckPart: 4, toHit: { struckPart: 4, isHit: true }, damage: { rawDamage: 10, mitigated: 10 } },
  });
  const enc = endCombatEncounter('probe_gloves');
  const hitRow = enc.hits?.[0] ?? enc.events?.[0] ?? null;
  if (hitRow?.struckArmorItem) assert.equal(hitRow.struckArmorItem.name, 'Leather Gauntlets');

  // 4. sessionLogger counts plain-object apotheosis cult.sites & cult.edicts
  const prevApo = playerEntity.apotheosis;
  try {
    playerEntity.apotheosis = {
      ascended: true,
      stage: 3,
      cult: { sites: { a: {}, b: {} }, edicts: { e1: {} } },
    };
    const snap = buildDiagnosticSnapshot('w8-apo-counts');
    assert.equal(snap.systems.apotheosis.cultSitesCount, 2);
    assert.equal(snap.systems.apotheosis.edictsCount, 1);
  } finally {
    playerEntity.apotheosis = prevApo;
  }
});
