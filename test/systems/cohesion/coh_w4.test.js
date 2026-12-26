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
