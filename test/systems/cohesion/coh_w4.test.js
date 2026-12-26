import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import {
  initUndeadCompanionAdapter,
  addUndeadMinion,
  activeUndeadCount,
  clearAllUndeadMinions,
  _resetUndeadCapacityForTests,
} from '../../../src/systems/necromancy/undeadCapacity.js';
import { companionsWithYou, _resetCompanionSlotsForTests } from '../../../src/systems/companionSlots.js';
import {
  modSaveRecords,
  restoreModSaveRecords,
  newGameModSaveRecords,
} from '../../../src/systems/modSaveData.js';
import {
  summonApotheosisChampions,
  getActiveApotheosisChampions,
  clearApotheosisChampions,
  tickApotheosisMythicDecay,
} from '../../../src/systems/apotheosis/apotheosisStage2.js';
import { getRegionalEdictBountyMultiplier } from '../../../src/systems/apotheosis/apotheosisEdictBounty.js';
import { getConsoleCommand, setDebugSceneContext } from '../../../src/systems/consoleCommands.js';
import { playerEntity } from '../../../src/characters/playerEntity.js';

test('COH-W4a: undead minions do not occupy companionSlots', () => {
  _resetCompanionSlotsForTests();
  _resetUndeadCapacityForTests();
  try {
    initUndeadCompanionAdapter();
    addUndeadMinion({ id: 'w4a_sk1', type: 'skeleton', name: 'Bones' });
    addUndeadMinion({ id: 'w4a_zb1', type: 'zombie', name: 'Shambler' });
    assert.equal(activeUndeadCount(), 2);
    assert.equal(companionsWithYou(), 0, 'COMPANION_SLOTS belongs exclusively to Crew & Revenants');
  } finally {
    _resetUndeadCapacityForTests();
    _resetCompanionSlotsForTests();
  }
});

test('COH-W4a: hostMagic companionMarksFor uses TypedArray-safe finite check', () => {
  const src = fs.readFileSync('src/scenes/hostMagic.js', 'utf8');
  assert.match(src, /typeof f\.length === 'number' && f\.length >= 3/);
  assert.doesNotMatch(src, /!Array\.isArray\(f\)/);
});

test('COH-W4a: undead minions and divine champions persist via modSaveData without sceneBody', () => {
  _resetUndeadCapacityForTests();
  clearApotheosisChampions();
  try {
    addUndeadMinion({ id: 'u_keep', type: 'skeleton', name: 'Keeper' });
    addUndeadMinion({ id: 'u_ctrl', type: 'zombie', name: 'Controlled', controlled: true });
    // Simulate a live sceneBody attached to minion
    const saved = modSaveRecords();
    assert.ok(saved['dff-undead-minions']);
    assert.equal(saved['dff-undead-minions'].minions.length, 1, 'controlled/dead excluded');
    assert.equal('sceneBody' in saved['dff-undead-minions'].minions[0], false);

    const god = {
      isPlayer: true,
      apotheosis: { ascended: true, portfolio: 'war', faith: 500, cultFaithBonus: 0 },
    };
    const sum = summonApotheosisChampions(god, 1, { nowMinutes: 1000 });
    assert.equal(sum.ok, true);
    const saved2 = modSaveRecords();
    assert.ok(saved2['dff-apotheosis-champions']);
    assert.equal(saved2['dff-apotheosis-champions'].champions.length, 1);
    const prevCounter = saved2['dff-apotheosis-champions'].counter;
    assert.ok(prevCounter >= 2);

    // Clear and restore round-trip
    newGameModSaveRecords();
    assert.equal(activeUndeadCount(), 0);
    assert.equal(getActiveApotheosisChampions().length, 0);

    restoreModSaveRecords(saved2);
    assert.equal(activeUndeadCount(), 1);
    assert.equal(getActiveApotheosisChampions().length, 1);
    assert.equal(getActiveApotheosisChampions()[0].id, sum.champions[0].id);

    // New counter stays ahead of restored id
    const sumNext = summonApotheosisChampions(god, 1, { nowMinutes: 1100 });
    assert.notEqual(sumNext.champions[0].id, sum.champions[0].id);
  } finally {
    clearAllUndeadMinions();
    clearApotheosisChampions();
  }
});

test('COH-W4a: apotheosisEdictBounty zero-import leaf halves Shadow Tithe fines', () => {
  const leafSrc = fs.readFileSync('src/systems/apotheosis/apotheosisEdictBounty.js', 'utf8');
  assert.doesNotMatch(leafSrc, /^\s*import\s/m, 'leaf must have zero imports for boot2');
  const god = {
    apotheosis: {
      cult: {
        edicts: {
          17: { edictId: 'shadow', daysRemaining: 5 },
          18: { edictId: 'shadow', daysRemaining: 0 },
        },
      },
    },
  };
  assert.equal(getRegionalEdictBountyMultiplier(god, 17), 0.5);
  assert.equal(getRegionalEdictBountyMultiplier(god, 18), 1.0);
  assert.equal(getRegionalEdictBountyMultiplier(god, 19), 1.0);
});

test('COH-W4a: bounty clear clears regional banishment and calls onBountyCleared', () => {
  const reg = 17;
  const prevBounty = playerEntity.regionalBounties?.[reg];
  const prevCrime = playerEntity.crimeCommitted;
  const prevRc = playerEntity.regionConditions?.[reg] ? { ...playerEntity.regionConditions[reg] } : null;
  let clearedReg = null;
  try {
    if (!playerEntity.regionalBounties) playerEntity.regionalBounties = {};
    if (!playerEntity.regionConditions) playerEntity.regionConditions = {};
    playerEntity.regionalBounties[reg] = 500;
    playerEntity.crimeCommitted = 1;
    playerEntity.regionConditions[reg] = { severePunishmentFlags: 1, banishedUntil: 999999 };
    setDebugSceneContext({ onBountyCleared: (r) => { clearedReg = r; } });

    getConsoleCommand('bounty').callback(['clear', String(reg)]);
    assert.equal(playerEntity.regionalBounties[reg], 0);
    assert.equal(playerEntity.crimeCommitted, 0);
    assert.equal(playerEntity.regionConditions[reg].severePunishmentFlags & 1, 0);
    assert.equal(playerEntity.regionConditions[reg].banishedUntil, null);
    assert.equal(clearedReg, reg);
  } finally {
    setDebugSceneContext(null);
    if (prevBounty !== undefined) playerEntity.regionalBounties[reg] = prevBounty;
    playerEntity.crimeCommitted = prevCrime;
    if (prevRc) playerEntity.regionConditions[reg] = prevRc;
    else if (playerEntity.regionConditions) delete playerEntity.regionConditions[reg];
  }
});

test('COH-W4a: orderLawful checks canonical regionData legalRep, crimeCommitted, and banishment', () => {
  const baseGod = () => ({
    isPlayer: true,
    currentRegionIndex: 17,
    regionalBounties: { 17: 0 },
    regionData: { 17: { legalRep: 20 } },
    crimeCommitted: 0,
    regionConditions: { 17: { severePunishmentFlags: 0, banishedUntil: null } },
    apotheosis: {
      ascended: true,
      portfolio: 'order',
      faith: 400,
      lastFaithDecayDay: 10,
      cultFaithBonus: 0,
    },
  });

  // Lawful -> Order bonus applies (+10/day)
  const ok = tickApotheosisMythicDecay(baseGod(), 11 * 1440);
  assert.equal(ok.orderBonus, 10);

  // Active crime -> denied
  const withCrime = baseGod();
  withCrime.crimeCommitted = 1;
  assert.equal(tickApotheosisMythicDecay(withCrime, 11 * 1440).orderBonus, 0);

  // Banished -> denied
  const banished = baseGod();
  banished.regionConditions[17] = { severePunishmentFlags: 1, banishedUntil: 20 * 1440 };
  assert.equal(tickApotheosisMythicDecay(banished, 11 * 1440).orderBonus, 0);

  // Low canonical regionData legalRep -> denied
  const lowRep = baseGod();
  lowRep.regionData[17].legalRep = 10;
  assert.equal(tickApotheosisMythicDecay(lowRep, 11 * 1440).orderBonus, 0);
});

import {
  handleLichMortalFall,
  setLichReconstitutionBlockedHook,
  setLichCemeteryRespawnHook,
} from '../../../src/systems/necromancy/lichdomRitual.js';
import {
  applyLichdom,
  cureLichdom,
} from '../../../src/systems/necromancy/lichdomStatus.js';
import {
  hurtPlayer,
  setAvoidDeathHook,
} from '../../../src/characters/playerEntity.js';
import {
  shiftApotheosisTimersForLichRespawn,
} from '../../../src/systems/apotheosis/apotheosisLive.js';
import {
  checkTravelWitchHunterAmbush,
  checkRestWitchHunterAmbush,
  WITCH_HUNTER_COOLDOWN_MINUTES,
} from '../../../src/systems/necromancy/witchHunters.js';
import { NecroConfig, WITCH_HUNTER_MODES } from '../../../src/systems/necromancy/necroConfig.js';
import {
  IT_POPUP,
  itPopUpDefaults,
  itTogglePress,
} from '../../../src/systems/immersiveTravel.js';

test('COH-W4b: isLichReconstitutionBlocked stops handleLichMortalFall before healing or cemetery hook', () => {
  const lich = {
    isPlayer: true,
    health: 0,
    maxHealth: 200,
    magicka: 0,
    maxMagicka: 100,
    fatigue: 0,
    maxFatigue: 1000,
    stats: { Intelligence: 80, Willpower: 80, Personality: 50 },
    skills: {},
    activeEffects: [],
    racialOverride: null,
  };
  let respawnCalls = 0;
  try {
    applyLichdom(lich, { phylacteryId: 'w4b_test_urn' });
    setLichReconstitutionBlockedHook(() => true);
    setLichCemeteryRespawnHook(() => { respawnCalls++; return { name: 'Cemetery' }; });
    const res = handleLichMortalFall(lich);
    assert.equal(res.reconstituted, false);
    assert.equal(res.blocked, true);
    assert.equal(respawnCalls, 0, 'cemetery hook must not run when blocked');
    assert.equal(lich.health, 0, 'vitals must not be restored when blocked');
  } finally {
    setLichReconstitutionBlockedHook(null);
    setLichCemeteryRespawnHook(null);
    cureLichdom(lich);
  }
});

test('COH-W4b: Stendarr avoidDeath runs before paid God Rebirth and God Rebirth preserves infection effects', () => {
  const god = {
    isPlayer: true,
    health: 50,
    maxHealth: 500,
    magicka: 200,
    maxMagicka: 200,
    fatigue: 1000,
    maxFatigue: 1000,
    stats: { strength: 50 },
    activeEffects: [
      { kind: 'disease', infection: true, ended: false },
      { kind: 'poison', ended: false },
    ],
    apotheosis: {
      ascended: true,
      portfolio: 'war',
      faith: 400,
      cultFaithBonus: 0,
      rebirthCount: 0,
    },
  };
  try {
    // 1. Stendarr saves for free before spending 150 Faith
    let stendarrCalls = 0;
    setAvoidDeathHook(() => { stendarrCalls++; return true; });
    const dead1 = hurtPlayer(god, 999, { bypassShield: true });
    assert.equal(dead1, false);
    assert.equal(stendarrCalls, 1);
    assert.equal(god.apotheosis.faith, 400, 'Faith must NOT be spent when Stendarr saves');
    assert.equal(god.health, 50, '10% of 500 maxHealth');

    // 2. Without Stendarr save, paid God Rebirth runs and keeps infection === true
    setAvoidDeathHook(null);
    const dead2 = hurtPlayer(god, 999, { bypassShield: true });
    assert.equal(dead2, false);
    assert.equal(god.apotheosis.faith, 250, '150 Faith spent');
    assert.equal(god.activeEffects[0].ended, false, 'infection incubation preserved');
    assert.equal(god.activeEffects[1].ended, true, 'ordinary poison cleared');
  } finally {
    setAvoidDeathHook(null);
  }
});

test('COH-W4b: Decision B shifts all Apotheosis timers +30d before advance(43200)', () => {
  const beforeDay = 10;
  const beforeMin = beforeDay * 1440 + 120;
  const delta = 43200; // 30 days
  const god = {
    isPlayer: true,
    apotheosis: {
      ascended: true,
      portfolio: 'war',
      faith: 100,
      cultFaithBonus: 0,
      lastFaithDecayDay: null, // tests null -> beforeDay + 30 anchoring
      lastFaithGainDay: beforeDay,
      witnessMiracleDay: beforeDay,
      donationFaithDay: beforeDay,
      lastPortfolioSwitchMinutes: beforeMin,
      communionBuff: { startedAtMinutes: beforeMin, expiresAtMinutes: beforeMin + 1440 },
      roadBlessing: { grantedAtMinutes: beforeMin, expiresAtMinutes: beforeMin + 720 },
      pantheon: {
        lastPantheonTickDay: null,
        deities: {
          akatosh: { graceUntilMinutes: beforeMin + 1000, truceUntilMinutes: beforeMin + 2000, lastOfferingDay: beforeDay },
        },
        activeGodWars: [{ startedDay: beforeDay, expiresDay: beforeDay + 10 }],
      },
      cult: {
        lastSiegeStartedDay: beforeDay,
        preachDay: beforeDay,
        lastPetitionAtMinutes: beforeMin,
        lastChampionHuntMinutes: beforeMin,
        lastWarSkirmishMinutes: beforeMin,
        petition: { createdAtMinutes: beforeMin, expiresAtMinutes: beforeMin + 10080 },
        edicts: { 17: { edictId: 'shadow', issuedDay: beforeDay, issuedAtMinutes: beforeMin, expiresAtMinutes: beforeMin + 43200, daysRemaining: 30 } },
        sites: {
          s1: {
            bashCooldownUntilMinutes: beforeMin + 60,
            branchCooldownUntilMinutes: beforeMin + 10080,
            siege: { startedAtMinutes: beforeMin, expiresAtMinutes: beforeMin + 4320 },
          },
        },
      },
    },
  };

  assert.equal(shiftApotheosisTimersForLichRespawn(god, beforeMin, delta), true);
  const apo = god.apotheosis;
  assert.equal(apo.lastFaithDecayDay, beforeDay + 30);
  assert.equal(apo.pantheon.lastPantheonTickDay, beforeDay + 30);
  assert.equal(apo.lastPortfolioSwitchMinutes, beforeMin + delta);
  assert.equal(apo.communionBuff.expiresAtMinutes, beforeMin + 1440 + delta);
  assert.equal(apo.roadBlessing.expiresAtMinutes, beforeMin + 720 + delta);
  assert.equal(apo.pantheon.deities.akatosh.truceUntilMinutes, beforeMin + 2000 + delta);
  assert.equal(apo.pantheon.activeGodWars[0].expiresDay, beforeDay + 40);
  assert.equal(apo.cult.edicts[17].issuedDay, beforeDay + 30);
  assert.equal(apo.cult.sites.s1.siege.expiresAtMinutes, beforeMin + 4320 + delta);

  // Now simulate advancing 30 days -> ZERO Mythic Decay!
  const tick = tickApotheosisMythicDecay(god, beforeMin + delta);
  assert.equal(tick.decayedDays, 0);
  assert.equal(god.apotheosis.faith, 100);
});

test('COH-W4b: witchHunters enforces <3h travel skip, cooldown, and off mode', () => {
  const prevFreq = NecroConfig.witchHunterFrequency;
  const defiler = {
    isPlayer: true,
    necromancy: { taint: 90 },
    necroTaint: 90,
  };
  try {
    NecroConfig.witchHunterFrequency = WITCH_HUNTER_MODES.FREQUENT;
    assert.equal(checkTravelWitchHunterAmbush(defiler, 2, { nowMinutes: 1000, rolls: () => 0.001 }).ambush, false, '<3h skipped');
    const first = checkTravelWitchHunterAmbush(defiler, 12, { nowMinutes: 1000, rolls: () => 0.001 });
    assert.equal(first.ambush, true);
    const second = checkRestWitchHunterAmbush(defiler, 8, { nowMinutes: 1200, rolls: () => 0.001 });
    assert.equal(second.ambush, false, 'cooldown suppresses back-to-back ambush');
    const afterCd = checkRestWitchHunterAmbush(defiler, 8, { nowMinutes: 1000 + WITCH_HUNTER_COOLDOWN_MINUTES + 1, rolls: () => 0.001 });
    assert.equal(afterCd.ambush, true);
    NecroConfig.witchHunterFrequency = WITCH_HUNTER_MODES.OFF;
    assert.equal(checkRestWitchHunterAmbush(defiler, 8, { nowMinutes: 99999, rolls: () => 0.001 }).ambush, false);
  } finally {
    NecroConfig.witchHunterFrequency = prevFreq;
  }
});

test('COH-W4b: immersiveTravel allows toggling ship ON when hasDockCaptains=false', () => {
  const settings = { enabled: true, disableShipTravelOutsideDocks: true };
  const def = itPopUpDefaults(IT_POPUP.carriage, settings, { hasDockCaptains: false });
  assert.equal(def.travelShip, false, 'still defaults to false');
  // Without dock captains, ship toggle succeeds instead of softlocking
  assert.equal(itTogglePress(IT_POPUP.carriage, def, settings, 'transportClick', { ship: true, hasDockCaptains: false }), null);
  assert.equal(def.travelShip, true);
  // Default hasDockCaptains=true keeps IL-exact refusal
  const defStrict = itPopUpDefaults(IT_POPUP.carriage, settings);
  assert.equal(itTogglePress(IT_POPUP.carriage, defStrict, settings, 'transportClick', { ship: true }), 'mustFindShip');
});

import { spawnEnemyLoot } from '../../../src/scenes/hostCombat.js';

test('COH-W4a-fix: spawnEnemyLoot with kitSeed produces deterministic equipment across doors and different rolls', () => {
  const makeFoe = () => ({
    careerIndex: 7, // Knight (class enemy)
    isClass: true,
    items: [],
    equipTable: new Array(27).fill(null),
    armorValues: new Array(7).fill(100),
    stats: { strength: 50, intelligence: 50, willpower: 50, agility: 50, endurance: 50, personality: 50, speed: 50, luck: 50 },
  });
  const player = { level: 12, gender: 'male', regionIndex: 17, stats: { luck: 50 } };
  const basics = { lootTableKey: '-' };

  const ext = makeFoe();
  const dun = makeFoe();
  const seed = 0x1234abcd;
  let r1 = 0.13;
  let r2 = 0.87;
  spawnEnemyLoot(ext, 135, basics, player, { kitSeed: seed, where: null, rolls: () => (r1 = (r1 + 0.17) % 1) });
  spawnEnemyLoot(dun, 135, basics, player, { kitSeed: seed, where: 'dungeon', rolls: () => (r2 = (r2 + 0.31) % 1) });

  assert.equal(ext.weapon?.templateIndex, dun.weapon?.templateIndex);
  assert.equal(ext.weapon?.material, dun.weapon?.material);
  assert.equal(ext.weapon?.mwStyle ?? null, dun.weapon?.mwStyle ?? null);
  assert.deepEqual(ext.armorValues, dun.armorValues);
  const eqSnap = (e) => e.equipTable.map((it) => (it ? [it.group, it.templateIndex, it.material, it.mwStyle ?? null] : null));
  assert.deepEqual(eqSnap(ext), eqSnap(dun));

  // Different kitSeed should vary independently
  const other = makeFoe();
  spawnEnemyLoot(other, 135, basics, player, { kitSeed: 0xdeadbeef, rolls: () => 0.5 });
  assert.ok(other.weapon, 'other foe still gets equipped');
});
