// @ts-check
import { test } from 'node:test';
import assert from 'node:assert/strict';

import {
  APOTHEOSIS_STAGES,
  ENDGAME_COALITION_THRESHOLD,
  AVATAR_PHASE_INVULN_MS,
  ensureApotheosisState,
  selectApotheosisPortfolio,
  ensurePantheonState,
  setRegionInfluenceShare,
  tickPantheonDay,
  tickApotheosisMythicDecay,
  evaluateAurbisCommand,
  evaluateEndgameCrisisState,
  buildAvatarTrialEncounter,
  filterAvatarIncomingDamage,
  resolveAvatarDefeated,
} from '../../src/systems/apotheosis/apotheosisCore.js';
import { setPref } from '../../src/systems/uiPrefs.js';
import { snapshotPlayer, restorePlayer } from '../../src/systems/save/save.js';
import { _resetForTests as resetOfflineHomes } from '../../src/systems/offlineHomes.js';

function makeAscended(portfolio = 'order', { region = 17, faith = 500, nowMinutes = 20000 } = {}) {
  const ent = {
    isPlayer: true,
    name: 'EndgameGod',
    level: 35,
    currentRegionIndex: region,
    items: [],
    activeEffects: [],
    stats: { personality: 65, luck: 60 },
    skills: {},
    apotheosis: {
      ascended: true,
      stage: APOTHEOSIS_STAGES.AWAITING_PORTFOLIO,
      source: 'mantella',
      faith,
      maxFaith: 1500,
      ascendedAtMinutes: nowMinutes - 1440,
      sacrificedArtifacts: [],
    },
  };
  ensureApotheosisState(ent);
  selectApotheosisPortfolio(ent, portfolio, { free: true, nowMinutes });
  ensurePantheonState(ent, { nowMinutes });
  return ent;
}

test('Phase 4.4 v1: Coalition activates >=36/71, adapts to alliances, and de-escalates at <=35/71 with 2-day hysteresis', () => {
  setPref('apotheosisEndgameCrisis', 'standard');
  const god = makeAscended('order', { nowMinutes: 50000 });
  god.apotheosis.pantheon.deities.stendarr.personalHistory = 95;
  god.apotheosis.pantheon.deities.stendarr.status = 'allied';
  god.apotheosis.pantheon.deities.stendarr.relation = 95;
  god.apotheosis.pantheon.deities.mara.personalHistory = 95;
  god.apotheosis.pantheon.deities.mara.status = 'allied';
  god.apotheosis.pantheon.deities.mara.relation = 95;

  for (let r = 0; r < 71; r++) {
    setRegionInfluenceShare(god, r, r < ENDGAME_COALITION_THRESHOLD ? 'player' : 'akatosh', 70);
  }
  const st = evaluateEndgameCrisisState(god, 50000);
  assert.equal(st.coalitionActive, true);
  assert.equal(st.dominatedCount, 36);
  assert.equal(st.coalitionDeities.includes('stendarr'), false, 'allied deity excluded from coalition');
  assert.equal(st.coalitionDeities.includes('mehrunes_dagon'), true);
  assert.ok(st.aedraCount > 0 && st.daedraCount > 0, 'both opposing Aedra and Daedra unite');

  // Drop to 35/71 -> 1 day keeps coalition, 2nd day dissolves it
  setRegionInfluenceShare(god, 35, 'akatosh', 75);
  tickPantheonDay(god, 50000 + 1440, { daysOverride: 1, rng: () => 0.99 });
  assert.equal(god.apotheosis.endgame.coalitionActive, true, 'day 1 keeps coalition (2-day hysteresis)');
  tickPantheonDay(god, 50000 + 2880, { daysOverride: 1, rng: () => 0.99 });
  assert.equal(god.apotheosis.endgame.coalitionActive, false, 'day 2 de-escalates cleanly');
});

test('Phase 4.4 v1: Supreme God (71/71 Pax Amaranth) grants 0 Mythic Decay, 0 Faith Scroll, and offline tgm/tcl', () => {
  setPref('apotheosisFaithDecayMult', '1');
  const god = makeAscended('war', { faith: 400, nowMinutes: 60000 });
  for (let r = 0; r < 71; r++) {
    setRegionInfluenceShare(god, r, 'player', 80);
  }
  const st = evaluateEndgameCrisisState(god, 60000);
  assert.equal(st.supremeGod, true);

  // Zero daily Mythic Decay
  const decay = tickApotheosisMythicDecay(god, 60000 + 5 * 1440, { daysOverride: 5 });
  assert.equal(decay.faithLost, 0, 'Supreme God has 0 Mythic Decay');

  // Scroll of Aurbis costs 0 Faith
  const evHeal = evaluateAurbisCommand('heal', god, { online: false });
  assert.equal(evHeal.allowed, true);
  assert.equal(evHeal.faithCost, 0, 'Scroll of Aurbis is free at 71/71');

  // tgm/tcl unlocked offline, still blocked online
  const evTgmOffline = evaluateAurbisCommand('tgm', god, { online: false });
  assert.equal(evTgmOffline.allowed, true);
  assert.equal(evTgmOffline.faithCost, 0);
  const evTgmOnline = evaluateAurbisCommand('tgm', god, { online: true });
  assert.equal(evTgmOnline.allowed, false);
});

test('Phase 4.4 v1: Anti-oneshot cap, spell ward & 3-phase Divine Aegis for God Avatars', () => {
  setPref('apotheosisEndgameCrisis', 'fierce');
  const god = makeAscended('magic', { nowMinutes: 70000 });
  const enc = buildAvatarTrialEncounter(god, { scope: 'coalition', tier: 'fierce', rng: () => 0.2 });
  assert.equal(enc.avatars.length, 2, 'fierce tier spawns 2 Avatars (Aedra + Daedra)');
  assert.ok(enc.avatars.some((a) => a.deityKind === 'aedra'));
  assert.ok(enc.avatars.some((a) => a.deityKind === 'daedra'));

  const av = enc.avatars[0];
  const avEnt = {
    maxHealth: av.maxHealth,
    health: av.maxHealth,
    apotheosisAvatar: av,
    _avatarPhase: 1,
    _avatarInvulnUntilMs: 0,
  };

  // Massive 999999 hit or whole instakill cannot 1-shot; capped to 8% maxHP in fierce
  const r1 = filterAvatarIncomingDamage(avEnt, 999999, { kind: 'melee', whole: true, nowMs: 1000 });
  assert.equal(r1.blocked, false);
  assert.equal(r1.damage, Math.floor(av.maxHealth * 0.08));

  // Crossing 66% clamps damage to 66% floor and triggers Phase 2 + 4s invulnerability
  avEnt.health = Math.ceil(av.maxHealth * 0.66) + 10;
  const r2 = filterAvatarIncomingDamage(avEnt, 999999, { kind: 'melee', nowMs: 2000 });
  assert.equal(r2.phaseTriggered, 2);
  assert.equal(r2.damage, 10);
  assert.equal(avEnt._avatarPhase, 2);

  // Hits during 4s invulnerability deal 0 damage
  const rBlocked = filterAvatarIncomingDamage(avEnt, 500, { kind: 'melee', nowMs: 2000 + AVATAR_PHASE_INVULN_MS - 100 });
  assert.equal(rBlocked.blocked, true);
  assert.equal(rBlocked.damage, 0);

  // After invulnerability ends, crossing 33% triggers Phase 3
  avEnt.health = Math.ceil(av.maxHealth * 0.33) + 5;
  const r3 = filterAvatarIncomingDamage(avEnt, 999999, { kind: 'spell', nowMs: 2000 + AVATAR_PHASE_INVULN_MS + 10 });
  assert.equal(r3.phaseTriggered, 3);
  assert.equal(r3.damage, 5);
});

test('Phase 4.4 v1: Avatar victory awards identified loot, shatters Coalition after 3 wins, and persists in Save/Load', () => {
  resetOfflineHomes();
  const god = makeAscended('order', { region: 17, faith: 300, nowMinutes: 80000 });
  for (let r = 0; r < 36; r++) setRegionInfluenceShare(god, r, 'player', 70);
  evaluateEndgameCrisisState(god, 80000);
  assert.equal(god.apotheosis.endgame.coalitionActive, true);

  const enc = buildAvatarTrialEncounter(god, { godId: 'mehrunes_dagon', tier: 'standard' });
  const v1 = resolveAvatarDefeated(god, enc.avatars[0], { nowMinutes: 80010, regionIndex: 17, isOnline: false, rolls: () => 0.2 });
  assert.equal(v1.ok, true);
  assert.equal(v1.drops.every((d) => d.isIdentified === true), true);
  assert.equal(v1.coalitionShattered, false);

  resolveAvatarDefeated(god, enc.avatars[0], { nowMinutes: 80020, regionIndex: 17, isOnline: false });
  const v3 = resolveAvatarDefeated(god, enc.avatars[0], { nowMinutes: 80030, regionIndex: 17, isOnline: false });
  assert.equal(v3.coalitionShattered, true);
  assert.equal(god.apotheosis.endgame.coalitionActive, false);
  assert.equal(god.apotheosis.endgame.coalitionBroken, true);

  const snap = snapshotPlayer(god, { position: [0, 0, 0], yaw: 0 }, 0, { offline: true });
  const restored = makeAscended('war', { region: 17, faith: 100 });
  restorePlayer(restored, snap, []);
  assert.equal(restored.apotheosis.endgame.trialWins, 3);
  assert.equal(restored.apotheosis.endgame.coalitionBroken, true);
});

test('Phase 4.4 UX polish: de-escalation countdown, aegis remainingSec, repeatable victory wording, and duplicate trial guard', async () => {
  const { readFileSync } = await import('node:fs');
  resetOfflineHomes();
  const god = makeAscended('order', { region: 17, faith: 300, nowMinutes: 90000 });
  for (let r = 0; r < 36; r++) setRegionInfluenceShare(god, r, 'player', 70);
  evaluateEndgameCrisisState(god, 90000);
  setRegionInfluenceShare(god, 35, 'player', 20);

  const sDay1 = evaluateEndgameCrisisState(god, 90000 + 1440, { dayStep: true });
  assert.equal(sDay1.belowThresholdDays, 1);
  assert.equal(sDay1.daysUntilDeescalate, 1);

  const sDay2 = evaluateEndgameCrisisState(god, 90000 + 1440 * 2, { dayStep: true });
  assert.equal(sDay2.coalitionActive, false);
  assert.equal(sDay2.belowThresholdDays, 0);
  assert.equal(sDay2.daysUntilDeescalate, 0);

  const enc = buildAvatarTrialEncounter(god, { godId: 'azura', tier: 'standard' });
  const av = enc.avatars[0];
  const avEnt = { health: Math.ceil(av.maxHealth * 0.66) + 5, maxHealth: av.maxHealth, apotheosisAvatar: av, _avatarPhase: 1, _avatarInvulnUntilMs: 0 };
  const p2 = filterAvatarIncomingDamage(avEnt, 500, { nowMs: 1000 });
  assert.equal(p2.phaseTriggered, 2);
  const blocked = filterAvatarIncomingDamage(avEnt, 50, { nowMs: 2500 });
  assert.equal(blocked.blocked, true);
  assert.ok(blocked.remainingSec >= 2);

  god.apotheosis.endgame.coalitionBroken = true;
  god.apotheosis.endgame.trialWins = 3;
  const v4 = resolveAvatarDefeated(god, av, { nowMinutes: 90050, regionIndex: 17, isOnline: false });
  assert.equal(v4.trialWins, 4);
  assert.equal(v4.message.includes('/3'), false, 'repeatable post-shatter victory should not show 4/3');
  assert.ok(v4.message.includes('4'));

  const cultHostSrc = readFileSync(new URL('../../src/scenes/apotheosisCultHost.js', import.meta.url), 'utf8');
  assert.ok(cultHostSrc.includes('trialAlreadyActive'), 'startAvatarTrial must guard against duplicate active Avatar Trials');
  assert.ok(cultHostSrc.includes('f.entity.noInstakill = true'), 'Avatar spawn must preserve noInstakill');
});
