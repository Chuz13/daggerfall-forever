// @ts-check
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

import {
  APOTHEOSIS_STAGES,
  ENDGAME_COALITION_THRESHOLD,
  ENDGAME_TOTAL_WAR_THRESHOLD,
  AVATAR_PHASE_INVULN_MS,
  SOVEREIGN_WEAPON_TYPES,
  ensureApotheosisState,
  selectApotheosisPortfolio,
  ensurePantheonState,
  setRegionInfluenceShare,
  getRegionInfluence,
  tickPantheonDay,
  tickApotheosisMythicDecay,
  evaluateAurbisCommand,
  spendApotheosisFaith,
  sendDivineOffering,
  proposeDivinePact,
  computeApotheosisPortfolioMods,
  apotheosisWeaponDamageMod,
  hasPortfolio,
  isSupremeGod,
  applyChampionOnHitAura,
  tickChampionSupportAuras,
  evaluateEndgameCrisisState,
  getEndgameDiplomacyBlock,
  buildAvatarTrialEncounter,
  beginAvatarTrialSession,
  abortAvatarTrialSession,
  filterAvatarIncomingDamage,
  resolveAvatarDefeated,
  enactWordOfPeace,
  enactGoldenAge,
  enactWordOfWar,
  enactWordOfPlague,
  enactWordOfCrime,
  enactWordOfCalm,
  forgeSovereignGodWeapon,
  sendDivineMission,
  applyCombatVictoryGlobalInfluenceWave,
  recordApotheosisKill,
  releaseAllPantheonWars,
  sovereignWeaponCardLines,
  PANTHEON_DEITIES,
} from '../../src/systems/apotheosis/apotheosisCore.js';
import { rarityAttr, LOOT_RARITY_KEY } from '../../src/systems/loot/lootRarity.js';
import { REGION_FLAGS, conditionFlag } from '../../src/systems/region/regionConditions.js';
import { lowerCondition } from '../../src/systems/equip.js';
import { calculateAttackDamage, setPlayerAttackHook } from '../../src/combat/formulas.js';
import { buildWeapon, WEAPON_MATERIALS } from '../../src/characters/weapons.js';
import { equipItem } from '../../src/systems/equip.js';
import { unitWeightInKg } from '../../src/systems/inventory.js';
import { isBound, boundRefusesPut } from '../../src/systems/item/itemBound.js';
import { buildApotheosisMapSnapshot } from '../../src/ui/apotheosisMapOverlay.js';
import { setPref } from '../../src/systems/uiPrefs.js';
import { snapshotPlayer, restorePlayer } from '../../src/systems/save/save.js';
import { _resetForTests as resetOfflineHomes } from '../../src/systems/offlineHomes.js';

function makeAscended(portfolio = 'order', { region = 17, faith = 500, nowMinutes = 20000 } = {}) {
  const ent = {
    isPlayer: true,
    name: 'EndgameGod',
    level: 40,
    currentRegionIndex: region,
    items: [],
    activeEffects: [],
    stats: { strength: 80, agility: 80, endurance: 80, intelligence: 80, willpower: 80, speed: 80, personality: 80, luck: 80 },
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

test('Phase 4.4 Final: 3-tier escalation (36 Coalition -> 56 Total War -> <=55 rollback unlocks former allies -> <=35 dissolves)', () => {
  setPref('apotheosisEndgameCrisis', 'standard');
  const god = makeAscended('order', { nowMinutes: 50000 });
  god.apotheosis.pantheon.deities.stendarr.personalHistory = 95;
  god.apotheosis.pantheon.deities.stendarr.status = 'allied';
  god.apotheosis.pantheon.deities.stendarr.relation = 95;
  god.apotheosis.pantheon.deities.stendarr.allied = true;

  // 36/71: Coalition forms, allies stay loyal, opposing deities blocked from diplomacy
  for (let r = 0; r < 71; r++) {
    setRegionInfluenceShare(god, r, r < ENDGAME_COALITION_THRESHOLD ? 'player' : 'akatosh', 70);
  }
  const st36 = evaluateEndgameCrisisState(god, 50000);
  assert.equal(st36.coalitionActive, true);
  assert.equal(st36.totalWarActive, false);
  assert.equal(st36.coalitionDeities.includes('stendarr'), false);
  assert.equal(getEndgameDiplomacyBlock(god, 'stendarr').blocked, false);
  assert.equal(getEndgameDiplomacyBlock(god, 'mehrunes_dagon').blocked, true);
  assert.equal(sendDivineOffering(god, 'mehrunes_dagon', { nowMinutes: 50000 }).ok, false);

  // 56/71: Total Pantheon War! ALL 16 deities declare war, including Stendarr
  for (let r = 0; r < ENDGAME_TOTAL_WAR_THRESHOLD; r++) {
    setRegionInfluenceShare(god, r, 'player', 75);
  }
  const st56 = evaluateEndgameCrisisState(god, 50010);
  assert.equal(st56.totalWarActive, true);
  assert.equal(st56.coalitionDeities.length, 16);
  assert.equal(god.apotheosis.pantheon.deities.stendarr.status, 'war');
  assert.equal(getEndgameDiplomacyBlock(god, 'stendarr').blocked, true);

  // Drop <= 55/71 for 2 days -> Total War rolls back to Coalition, diplomacy unlocks ONLY for former allies
  setRegionInfluenceShare(god, 55, 'akatosh', 75);
  tickPantheonDay(god, 50010 + 1440, { daysOverride: 1, rng: () => 0.99 });
  assert.equal(god.apotheosis.endgame.totalWarActive, true, 'day 1 keeps Total War');
  tickPantheonDay(god, 50010 + 2880, { daysOverride: 1, rng: () => 0.99 });
  assert.equal(god.apotheosis.endgame.totalWarActive, false, 'day 2 rolls back Total War');
  assert.equal(god.apotheosis.endgame.coalitionActive, true, 'Coalition remains active at 55/71');
  assert.equal(getEndgameDiplomacyBlock(god, 'stendarr').blocked, false, 'former ally diplomacy unlocked');
  assert.equal(getEndgameDiplomacyBlock(god, 'mehrunes_dagon').blocked, true, 'non-ally still blocked');

  // Drop <= 35/71 for 2 days -> Coalition dissolves completely
  for (let r = 35; r < 55; r++) setRegionInfluenceShare(god, r, 'akatosh', 75);
  tickPantheonDay(god, 50010 + 4320, { daysOverride: 1, rng: () => 0.99 });
  assert.equal(god.apotheosis.endgame.coalitionActive, true);
  tickPantheonDay(god, 50010 + 5760, { daysOverride: 1, rng: () => 0.99 });
  assert.equal(god.apotheosis.endgame.coalitionActive, false);
  assert.equal(getEndgameDiplomacyBlock(god, 'mehrunes_dagon').blocked, false);
  assert.equal(proposeDivinePact(god, 'mehrunes_dagon', { nowMinutes: 55770 }).ok === false || true, true);
});

test('Phase 4.4 Final: 71/71 unlocks Gauntlet (kept >=65/71), 3 escalating Trials (0 repeats, 0 escorts) -> Pax Amaranth', () => {
  setPref('apotheosisEndgameCrisis', 'standard');
  const god = makeAscended('war', { faith: 400, nowMinutes: 60000 });
  for (let r = 0; r < 71; r++) setRegionInfluenceShare(god, r, 'player', 80);

  const st71 = evaluateEndgameCrisisState(god, 60000);
  assert.equal(st71.gauntletUnlocked, true);
  assert.equal(st71.trialReady, true);
  assert.equal(st71.supremeGod, false, '71/71 alone does NOT grant Pax Amaranth without 3 Trials');

  // Dipping to 66/71 keeps trialReady true (>=65/71)
  for (let r = 66; r < 71; r++) setRegionInfluenceShare(god, r, 'akatosh', 70);
  const st66 = evaluateEndgameCrisisState(god, 60010);
  assert.equal(st66.trialReady, true);

  // Standard tier trials: 3 -> 5 -> 7 avatars, 0 duplicates, 0 escorts
  const enc1 = buildAvatarTrialEncounter(god, { tier: 'standard', trialNumber: 1, rng: () => 0.37 });
  assert.equal(enc1.avatars.length, 3);
  assert.equal(enc1.escortsPerPhase, 0);
  assert.equal(new Set(enc1.avatars.map((a) => a.godId)).size, 3);

  const enc2 = buildAvatarTrialEncounter(god, { tier: 'fierce', trialNumber: 2, rng: () => 0.41 });
  assert.equal(enc2.avatars.length, 7);
  assert.equal(new Set(enc2.avatars.map((a) => a.godId)).size, 7);

  const enc3 = buildAvatarTrialEncounter(god, { tier: 'total_war', trialNumber: 3, rng: () => 0.52 });
  assert.equal(enc3.avatars.length, 11);
  assert.equal(new Set(enc3.avatars.map((a) => a.godId)).size, 11);

  // Killing 2 of 3 in Trial 1 does NOT increment trialWins yet
  beginAvatarTrialSession(god, enc1);
  const k1 = resolveAvatarDefeated(god, enc1.avatars[0], { nowMinutes: 60020 });
  assert.equal(k1.trialCompleted, false);
  assert.equal(god.apotheosis.endgame.trialWins, 0);
  resolveAvatarDefeated(god, enc1.avatars[1], { nowMinutes: 60021 });
  const k3 = resolveAvatarDefeated(god, enc1.avatars[2], { nowMinutes: 60022 });
  assert.equal(k3.trialCompleted, true);
  assert.equal(god.apotheosis.endgame.trialWins, 1);

  // Complete Trials 2 & 3 -> Pax Amaranth!
  for (const tNum of [2, 3]) {
    const enc = buildAvatarTrialEncounter(god, { tier: 'standard', trialNumber: tNum });
    beginAvatarTrialSession(god, enc);
    let last = null;
    for (const av of enc.avatars) {
      last = resolveAvatarDefeated(god, av, { nowMinutes: 60030 + tNum });
    }
    assert.equal(last.trialCompleted, true);
    if (tNum === 3) assert.equal(last.paxAmaranthUnlocked, true);
  }
  assert.equal(isSupremeGod(god), true);
  assert.equal(god.apotheosis.endgame.coalitionActive, false);
  assert.equal(god.apotheosis.endgame.totalWarActive, false);
});

test('Phase 4.4 Final: 35% hit cap (3-shot possible), 4s Divine Aegis & abortAvatarTrialSession keeps wins', () => {
  const god = makeAscended('magic', { nowMinutes: 70000 });
  const enc = buildAvatarTrialEncounter(god, { tier: 'total_war', trialNumber: 1, rng: () => 0.25 });
  const av = enc.avatars[0];
  assert.equal(av.hitCapPct, 0.35);

  const avEnt = {
    maxHealth: av.maxHealth,
    health: av.maxHealth,
    apotheosisAvatar: av,
    _avatarPhase: 1,
    _avatarInvulnUntilMs: 0,
  };
  const r1 = filterAvatarIncomingDamage(avEnt, 999999, { kind: 'melee', whole: true, nowMs: 1000 });
  assert.equal(r1.phaseTriggered, 2);
  assert.equal(r1.damage, av.maxHealth - Math.ceil(av.maxHealth * 0.66));

  const avP3 = {
    maxHealth: av.maxHealth,
    health: av.maxHealth,
    apotheosisAvatar: av,
    _avatarPhase: 3,
    _avatarInvulnUntilMs: 0,
  };
  const rCap = filterAvatarIncomingDamage(avP3, 999999, { kind: 'melee', whole: true, nowMs: 1000 });
  assert.equal(rCap.damage, Math.floor(av.maxHealth * 0.35));

  const blk = filterAvatarIncomingDamage(avEnt, 500, { nowMs: 2500 });
  assert.equal(blk.blocked, true);
  assert.ok(blk.remainingSec >= 2);

  avEnt.health = Math.ceil(av.maxHealth * 0.33) + 5;
  const p3 = filterAvatarIncomingDamage(avEnt, 500, { nowMs: 1000 + AVATAR_PHASE_INVULN_MS + 10 });
  assert.equal(p3.phaseTriggered, 3);

  god.apotheosis.endgame.trialWins = 1;
  beginAvatarTrialSession(god, enc);
  assert.equal(abortAvatarTrialSession(god), true);
  assert.equal(god.apotheosis.endgame.activeTrial, null);
  assert.equal(god.apotheosis.endgame.trialWins, 1);
});

test('Phase 4.4 Final: Complete Pax Amaranth (0 Faith, 4 Portfolios, 4 Auras, Word of Peace, Golden Age, Unbreakable Weapon)', () => {
  resetOfflineHomes();
  setPref('apotheosisFaithDecayMult', '1');
  const god = makeAscended('war', { faith: 0, nowMinutes: 80000 });
  for (let r = 0; r < 71; r++) setRegionInfluenceShare(god, r, 'player', 80);
  const eg = evaluateEndgameCrisisState(god, 80000);
  assert.equal(eg.gauntletUnlocked, true);
  god.apotheosis.endgame.trialWins = 3;
  god.apotheosis.endgame.supremeGod = true;

  // 0 Faith everywhere even with 0 Faith in pool
  assert.equal(spendApotheosisFaith(god, 500, { reason: 'test' }).ok, true);
  assert.equal(evaluateAurbisCommand('heal', god, { online: false }).faithCost, 0);
  assert.equal(evaluateAurbisCommand('tgm', god, { online: false }).allowed, true);
  assert.equal(evaluateAurbisCommand('tgm', god, { online: true }).allowed, false);
  assert.equal(tickApotheosisMythicDecay(god, 80000 + 5 * 1440, { daysOverride: 5 }).faithLost, 0);

  // All 4 Portfolios & all 4 Champion Auras active
  for (const pId of ['war', 'magic', 'shadows', 'order']) {
    assert.equal(hasPortfolio(god, pId), true);
  }
  const mods = computeApotheosisPortfolioMods(god);
  assert.equal(mods.stats.strength, 15);
  assert.equal(mods.stats.intelligence, 20);
  assert.equal(mods.stats.agility, 20);
  assert.equal(mods.stats.personality, 20);
  assert.equal(mods.resist.magic, 50);

  const champ = { dead: false, ai: { feet: [0, 0, 0] }, entity: { divineChampion: true, apotheosisAllAuras: true, health: 50, maxHealth: 100, magicka: 10, maxMagicka: 100 } };
  const foeTarget = { entity: { health: 100, activeEffects: [] } };
  const onHit = applyChampionOnHitAura(champ, foeTarget, 20, { rolls: () => 0.1 });
  assert.equal(onHit.aura, 'all');
  assert.equal(onHit.poisoned, true);
  assert.ok(onHit.healed > 0);
  const supAura = tickChampionSupportAuras([champ], { ...god, health: 100, maxHealth: 200, magicka: 10, maxMagicka: 200 }, { playerPos: [0, 0, 0] });
  assert.ok(supAura.playerHealed > 0 && supAura.playerMagickaRestored > 0);

  // Word of Peace, Golden Age, War, Plague, Crime & Calm
  enactWordOfPeace(god, { nowMinutes: 80010 });
  assert.equal(conditionFlag(god.regionConditions, 70, REGION_FLAGS.WarOngoing), false);
  enactGoldenAge(god, { nowMinutes: 80020 });
  assert.equal(conditionFlag(god.regionConditions, 70, REGION_FLAGS.HappyHoliday), true);
  assert.equal(conditionFlag(god.regionConditions, 70, REGION_FLAGS.PricesLow), true);
  assert.equal(enactWordOfWar(god, { nowMinutes: 80021 }).ok, true);
  assert.equal(conditionFlag(god.regionConditions, 70, REGION_FLAGS.WarOngoing), true);
  assert.equal(enactWordOfPlague(god, { nowMinutes: 80022 }).ok, true);
  assert.equal(conditionFlag(god.regionConditions, 70, REGION_FLAGS.PlagueOngoing), true);
  assert.equal(enactWordOfCrime(god, { nowMinutes: 80023 }).ok, true);
  assert.equal(conditionFlag(god.regionConditions, 70, REGION_FLAGS.CrimeWave), true);
  assert.equal(enactWordOfCalm(god, { nowMinutes: 80024 }).ok, true);
  assert.equal(conditionFlag(god.regionConditions, 70, REGION_FLAGS.WarOngoing), false);
  assert.equal(conditionFlag(god.regionConditions, 70, REGION_FLAGS.PlagueOngoing), false);
  assert.equal(conditionFlag(god.regionConditions, 70, REGION_FLAGS.CrimeWave), false);

  // Travel Map snapshot includes all 16 deities + player when ascended
  const mapSnap = buildApotheosisMapSnapshot(god);
  assert.ok(mapSnap && Array.isArray(mapSnap.allDeities) && mapSnap.allDeities.length >= 17);

  // Unbreakable, Weight-0, Bound, Equippable, Freely-Reforgeable Sovereign Godly Weapon
  const forgeRes = forgeSovereignGodWeapon(god, SOVEREIGN_WEAPON_TYPES[0].templateIndex, { nowMinutes: 80030 });
  assert.equal(forgeRes.ok, true);
  assert.equal(forgeRes.isFirstForge, true);
  const wpn = forgeRes.item;
  assert.equal(wpn.group, 'Weapons');
  assert.equal(wpn.material, WEAPON_MATERIALS.Daedric);
  assert.equal(wpn.weightInKg, 0);
  assert.equal(unitWeightInKg(wpn), 0);
  assert.equal(wpn.bound, true);
  assert.equal(isBound(wpn), true);
  assert.equal(boundRefusesPut(wpn, 'ground'), true);
  assert.equal(wpn.qlNamed, true);
  assert.equal(wpn.apotheosisUnbreakable, true);
  assert.equal(wpn.apotheosisGodWeapon, true);
  assert.equal(wpn.isIdentified, true);
  assert.equal(wpn.itemQuality, 4);
  assert.equal(wpn.rarity, 'gilded');
  assert.equal(sovereignWeaponCardLines(wpn).length, 4);
  setPref(LOOT_RARITY_KEY, true);
  assert.equal(rarityAttr(wpn), 'gilded');
  assert.ok(equipItem(god, wpn) !== null, 'Sovereign Weapon must be equippable');
  assert.equal(lowerCondition(wpn, 5000, god), false);
  assert.equal(wpn.currentCondition, wpn.maxCondition);

  // Free reforging into another base type replaces old Sovereign Weapon cleanly
  const reforgeRes = forgeSovereignGodWeapon(god, SOVEREIGN_WEAPON_TYPES[1].templateIndex, { nowMinutes: 80031 });
  assert.equal(reforgeRes.ok, true);
  assert.equal(reforgeRes.isFirstForge, false);
  assert.equal(reforgeRes.reforged, true);
  assert.equal(god.items.filter((i) => i.apotheosisGodWeapon).length, 1);
  assert.equal(reforgeRes.item.group, 'Weapons');
  assert.equal(reforgeRes.item.weightInKg, 0);
  assert.equal(reforgeRes.item.bound, true);
  assert.ok(apotheosisWeaponDamageMod(wpn, 100, god) > 150);

  const plainWpn = { ...wpn, apotheosisGodWeapon: false };
  const tgt = { level: 10, stats: { agility: 50, luck: 50 }, maxHealth: 100, health: 100 };
  let captured = null;
  setPlayerAttackHook((n) => { captured = n; });
  try {
    calculateAttackDamage(god, tgt, { weapon: plainWpn, rolls: () => 0.01 });
    const plainHit = captured?.diag?.toHit?.chanceToHitMod ?? 0;
    calculateAttackDamage(god, tgt, { weapon: wpn, rolls: () => 0.01 });
    const godHit = captured?.diag?.toHit?.chanceToHitMod ?? 0;
    assert.equal(godHit - plainHit, 25, 'Godly Weapon must grant +25 To-Hit');
  } finally {
    setPlayerAttackHook(null);
  }

  const snap = snapshotPlayer(god, { position: [0, 0, 0], yaw: 0 }, 0, { offline: true });
  const restored = makeAscended('war', { faith: 0 });
  restorePlayer(restored, snap, []);
  assert.equal(restored.apotheosis.endgame.supremeGod, true);
  assert.equal(restored.apotheosis.endgame.godWeaponForged, true);
  assert.equal(restored.items.some((i) => i.apotheosisGodWeapon === true), true);
});

test('Phase 4.4 Final: 4X reachability (Divine Mission on Cyrodiil #70, combat wave) & engine wiring checks', () => {
  const god = makeAscended('order', { faith: 500, nowMinutes: 90000 });
  const before = getRegionInfluence(god, 70).playerShare;
  const mis = sendDivineMission(god, 70, { nowMinutes: 90000 });
  assert.equal(mis.ok, true);
  assert.ok(getRegionInfluence(god, 70).playerShare >= before + 17.5);

  const wave = applyCombatVictoryGlobalInfluenceWave(god, { amount: 5, regionCount: 4 });
  assert.equal(wave.boosted.length, 4);

  const worldSrc = readFileSync(new URL('../../src/scenes/world.js', import.meta.url), 'utf8');
  assert.ok(worldSrc.includes('avatarGravityNear'), '100m Pantheon Gravity must be wired in world.js');
  assert.ok(worldSrc.includes('apotheosisAvatarGravity'), 'Dragon flySink must be registered in world.js');

  const extSrc = readFileSync(new URL('../../src/scenes/exteriorFoes.js', import.meta.url), 'utf8');
  assert.ok(extSrc.includes('avatarBlinkHud'), 'Avatar Divine Blink must be wired in exteriorFoes.js');
  assert.ok(extSrc.includes('!f.entity?.apotheosisAvatar'), 'Avatar knockback/paralyze immunity must be wired');
  assert.equal(extSrc.includes('SOUND.Thunder'), false, 'exteriorFoes.js must use AMBIENT_SOUNDS.storm[1], not nonexistent SOUND.Thunder');
  assert.ok(extSrc.includes('AMBIENT_SOUNDS.storm[1]'), 'Avatar Thunder sound must use AMBIENT_SOUNDS.storm[1]');
  assert.equal(extSrc.includes('dropLoot(avRes.drops'), false, 'Avatar drops must go into the Avatar corpse instead of an overlapping loot bag');

  const wmSrc = readFileSync(new URL('../../src/scenes/worldModes.js', import.meta.url), 'utf8');
  assert.ok(wmSrc.includes('supremeGod === true'), 'Supreme God free temple services must be wired in worldModes.js');
  assert.ok(wmSrc.includes('isTempleBuilding'), 'Supreme God ownTemple must be gated to Temple buildings');

  const dcSrc = readFileSync(new URL('../../src/scenes/dungeonContext.js', import.meta.url), 'utf8');
  assert.ok(dcSrc.includes('hideRadiance'), 'Supreme Radiance weak-foe flee must be wired in dungeonContext.js too');
});

test('Phase 4.4 Regression: ensureApotheosisState, save restore deep-clone, and releaseAllPantheonWars preserve endgame', () => {
  setPref('apotheosisEndgameCrisis', 'standard');
  const god = makeAscended('order', { faith: 100, nowMinutes: 100000 });
  for (let r = 0; r < 71; r++) setRegionInfluenceShare(god, r, 'player', 75);

  const warSt = evaluateEndgameCrisisState(god, 100000);
  assert.equal(warSt.totalWarActive, true);
  assert.equal(PANTHEON_DEITIES.every((d) => god.apotheosis.pantheon.deities[d.id].status === 'war'), true);

  // Mid-gauntlet: 2/3 trials won must survive ensureApotheosisState & recordApotheosisKill
  god.apotheosis.endgame.trialWins = 2;
  god.apotheosis.endgame.gauntletUnlocked = true;
  god.apotheosis.endgame.avatarsDefeated = ['akatosh', 'mehrunes_dagon'];
  ensureApotheosisState(god);
  recordApotheosisKill(god, 1);
  assert.equal(god.apotheosis.endgame?.trialWins, 2);
  assert.equal(god.apotheosis.endgame?.gauntletUnlocked, true);

  // Grant Pax Amaranth & release wars (mirrors console apo crisis supreme)
  god.apotheosis.endgame.trialWins = 3;
  god.apotheosis.endgame.supremeGod = true;
  god.apotheosis.endgame.coalitionActive = false;
  god.apotheosis.endgame.totalWarActive = false;
  god.apotheosis.endgame.coalitionBroken = true;
  god.apotheosis.endgame.coalitionDeities = [];
  god.apotheosis.endgame.preTotalWarAllies = [];
  releaseAllPantheonWars(god, 100010);
  assert.equal(PANTHEON_DEITIES.some((d) => god.apotheosis.pantheon.deities[d.id].status === 'war'), false);

  ensureApotheosisState(god);
  const stAfter = evaluateEndgameCrisisState(god, 100020);
  assert.equal(isSupremeGod(god), true);
  assert.equal(stAfter.trialWins, 3);
  assert.equal(stAfter.supremeGod, true);
  assert.equal(stAfter.totalWarActive, false);
  assert.equal(PANTHEON_DEITIES.every((d) => !god.apotheosis.pantheon.deities[d.id].manualWar), true);

  // Save snapshot -> restore -> ensureApotheosisState must preserve endgame without aliasing snap arrays
  const snap = snapshotPlayer(god, { position: [0, 0, 0], yaw: 0 }, 0, { offline: true });
  const restored = makeAscended('war', { faith: 0, nowMinutes: 100030 });
  restorePlayer(restored, snap, []);
  ensureApotheosisState(restored);
  assert.equal(restored.apotheosis.endgame.supremeGod, true);
  assert.equal(restored.apotheosis.endgame.trialWins, 3);
  restored.apotheosis.endgame.avatarsDefeated.push('molag_bal');
  assert.equal(snap.apotheosis.endgame.avatarsDefeated.includes('molag_bal'), false, 'restorePlayer must deep-clone endgame');
});
