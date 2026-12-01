// @ts-check
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import assert from 'node:assert/strict';

import {
  APOTHEOSIS_STAGES,
  APOTHEOSIS_MAX_APOSTASY,
  APOTHEOSIS_PREACH_DAILY_CAP,
  ensureApotheosisState,
  selectApotheosisPortfolio,
  addApotheosisFaith,
  evaluateMiracleWitnessReaction,
  getApotheosisApostasyInfo,
  clearApotheosisApostasy,
  applyApotheosisChampionStrength,
  applyChampionOnHitAura,
  tickChampionSupportAuras,
  getChampionAuraInfo,
  foundPlayerUndergroundSanctuary,
  playerHatchSiteKey,
  communeAtCultAltar,
  getRegionInfluence,
  getPreachStatus,
  getPreachQuestionText,
  attemptTownsfolkPreach,
  resetPreachDailyForDebug,
} from '../../src/systems/apotheosis/apotheosisCore.js';
import { POISONS } from '../../src/systems/poisons.js';
import { statusTiles } from '../../src/ui/hud/hudStatus.js';
import { statusTip } from '../../src/ui/hud/statusTips.js';
import { snapshotPlayer, restorePlayer } from '../../src/systems/save/save.js';
import { _resetForTests as resetOfflineHomes } from '../../src/systems/offlineHomes.js';

function makeMortal({ region = 17, level = 10 } = {}) {
  return {
    name: 'MortalHero',
    level,
    currentRegionIndex: region,
    goldPieces: 100000,
    health: 120,
    maxHealth: 120,
    currentHealth: 120,
    magicka: 100,
    maxMagicka: 100,
    fatigue: 200,
    maxFatigue: 200,
    items: [],
    activeEffects: [],
    stats: { personality: 60 },
    skills: {},
    apotheosis: ensureApotheosisState({}).apotheosis ?? {
      ascended: false,
      stage: APOTHEOSIS_STAGES.MORTAL,
    },
  };
}

function makeAscended(portfolio = 'order', { region = 17, faith = 600, nowMinutes = 10000 } = {}) {
  const ent = makeMortal({ region, level: 20 });
  ent.apotheosis = {
    ascended: true,
    stage: APOTHEOSIS_STAGES.AWAITING_PORTFOLIO,
    source: 'mantella',
    faith,
    sacrificedArtifacts: [],
  };
  selectApotheosisPortfolio(ent, portfolio, { nowMinutes });
  ent.apotheosis.faith = faith;
  return ent;
}

test('Phase 4.1: Townsfolk Preaching grants Faith & Influence, enforces 1/NPC & 5/day cap, and resets next day', () => {
  const nowMin = 30 * 1440 + 400;
  const mortal = makeMortal();
  const denied = attemptTownsfolkPreach(mortal, { npcId: 'npc1', nowMinutes: nowMin });
  assert.equal(denied.ok, false);
  assert.equal(denied.reason, 'not_ascended');

  const god = makeAscended('order', { region: 17, faith: 400, nowMinutes: nowMin });
  assert.ok(getPreachQuestionText(god, 0, 17).length > 5);
  assert.ok(getPreachQuestionText(god, 1, 17).length > 5);
  assert.ok(getPreachQuestionText(god, 2, 17).length > 5);

  const infStart = getRegionInfluence(god, 17).playerShare;

  // Crit preach (roll 0.01) -> +25 Faith, +2.0% Influence
  const crit = attemptTownsfolkPreach(god, {
    npcId: 'npc_a',
    npcName: 'Bramwell',
    regionIndex: 17,
    tone: 0,
    nowMinutes: nowMin,
    rng: () => 0.01,
  });
  assert.equal(crit.ok, true);
  assert.equal(crit.outcome, 'crit');
  assert.equal(crit.faithGained, 25);
  assert.equal(crit.influenceDelta, 2.0);
  assert.equal(crit.remainingToday, APOTHEOSIS_PREACH_DAILY_CAP - 1);
  assert.ok(Math.abs(getRegionInfluence(god, 17).playerShare - (infStart + 2.0)) <= 0.2);

  // Same NPC on same day is blocked without spending a daily charge
  const dup = attemptTownsfolkPreach(god, {
    npcId: 'npc_a',
    npcName: 'Bramwell',
    regionIndex: 17,
    nowMinutes: nowMin + 10,
    rng: () => 0.01,
  });
  assert.equal(dup.ok, false);
  assert.equal(dup.reason, 'already_preached');
  assert.equal(dup.remainingToday, APOTHEOSIS_PREACH_DAILY_CAP - 1);

  // Normal success (roll 0.40) -> +15 Faith, +1.0% Influence
  const succ = attemptTownsfolkPreach(god, {
    npcId: 'npc_b',
    npcName: 'Marena',
    regionIndex: 17,
    tone: 0,
    nowMinutes: nowMin + 20,
    rng: () => 0.40,
  });
  assert.equal(succ.ok, true);
  assert.equal(succ.outcome, 'success');
  assert.equal(succ.faithGained, 15);
  assert.equal(succ.influenceDelta, 1.0);

  // Exhaust remaining 3 daily charges
  for (let i = 0; i < 3; i++) {
    const r = attemptTownsfolkPreach(god, {
      npcId: `npc_extra_${i}`,
      regionIndex: 17,
      nowMinutes: nowMin + 30 + i,
      rng: () => 0.99,
    });
    assert.equal(r.ok, true);
    assert.equal(r.outcome, 'fail');
  }

  assert.equal(getPreachStatus(god, { nowMinutes: nowMin + 40 }).remainingToday, 0);
  const capped = attemptTownsfolkPreach(god, {
    npcId: 'npc_sixth',
    regionIndex: 17,
    nowMinutes: nowMin + 40,
    rng: () => 0.01,
  });
  assert.equal(capped.ok, false);
  assert.equal(capped.reason, 'daily_cap');

  // Next day resets quota & NPC list
  const nextDay = nowMin + 1440;
  assert.equal(getPreachStatus(god, { nowMinutes: nextDay }).remainingToday, APOTHEOSIS_PREACH_DAILY_CAP);
  const nextRes = attemptTownsfolkPreach(god, {
    npcId: 'npc_a',
    npcName: 'Bramwell',
    regionIndex: 17,
    nowMinutes: nextDay,
    rng: () => 0.40,
  });
  assert.equal(nextRes.ok, true);

  // Save/Restore preserves preach state; debug reset clears it
  const snap = snapshotPlayer(god);
  const restored = makeMortal();
  restorePlayer(restored, snap);
  assert.equal(restored.apotheosis.cult.preachCount, 1);
  assert.equal(resetPreachDailyForDebug(restored), true);
  assert.equal(restored.apotheosis.cult.preachCount, 0);
});

test('Phase 4.1: Public Miracles shift regional Influence & Opposed Miracles stack Apostasy cleansed by Communion', () => {
  resetOfflineHomes();
  const nowMin = 40 * 1440 + 500;
  const god = makeAscended('order', { region: 17, faith: 700, nowMinutes: nowMin });
  god.goldPieces = 100000;
  assert.equal(foundPlayerUndergroundSanctuary(god, { mapId: 9010, regionIndex: 17, locationName: 'Daggerfall', nowMinutes: nowMin }).ok, true);
  god.apotheosis.faith = 600;

  const inf0 = getRegionInfluence(god, 17).playerShare;

  // Aligned miracle before 5+ witnesses -> +15 Faith, +2.5% Influence
  const aligned = evaluateMiracleWitnessReaction(god, 'pacifyall', [], {
    witnessCount: 6,
    nowMinutes: nowMin,
    apply: true,
    regionIndex: 17,
  });
  assert.equal(aligned.alignment, 'aligned');
  assert.equal(aligned.influenceDelta, 2.5);
  assert.equal(aligned.apostasyAdded, 0);
  const inf1 = getRegionInfluence(god, 17).playerShare;
  assert.ok(Math.abs(inf1 - (inf0 + 2.5)) <= 0.2);

  // Opposed miracle (killall for Order) before 5+ witnesses -> -20 Faith, -3.0% Influence, +1 Apostasy
  const opposed = evaluateMiracleWitnessReaction(god, 'killall', [], {
    witnessCount: 5,
    nowMinutes: nowMin + 10,
    apply: true,
    regionIndex: 17,
  });
  assert.equal(opposed.alignment, 'opposed');
  assert.equal(opposed.influenceDelta, -3.0);
  assert.equal(opposed.apostasyAdded, 1);
  assert.equal(opposed.apostasyCount, 1);
  assert.equal(getApotheosisApostasyInfo(god)?.faithPenaltyPct, 10);

  // 3 Apostasy stacks -> -30% Faith gain & hypocrite preach failure
  god.apotheosis.apostasyCount = 3;
  const reducedGain = addApotheosisFaith(god, 100, { nowMinutes: nowMin + 20 });
  assert.equal(reducedGain.added, 70);

  const hypocrite = attemptTownsfolkPreach(god, {
    npcId: 'hypo_npc',
    regionIndex: 17,
    nowMinutes: nowMin + 25,
    rng: () => 0.99,
  });
  assert.equal(hypocrite.ok, true);
  assert.equal(hypocrite.influenceDelta, -0.5);

  // HUD tile & statusTip render Apostasy debuff cleanly
  const tile = statusTiles({
    blessing: {
      key: 'apotheosis_apostasy',
      kind: 'debuff',
      glyph: 'rules',
      active: true,
      name: 'Apostasy',
      foot: '3/5',
      say: 'Apostasy (3/5): -30% Faith gain.',
    },
  })[0];
  assert.equal(tile.kind, 'debuff');
  assert.equal(tile.glyph, 'rules');
  const tip = statusTip(tile, god);
  assert.equal(tip.title, 'Apostasy');
  assert.deepEqual(tip.lines, ['Apostasy (3/5): -30% Faith gain.']);

  // Communion cleanses 1 stack; clearApotheosisApostasy clears remainder; cap is 5
  const com = communeAtCultAltar(god, playerHatchSiteKey(9010), { nowMinutes: nowMin + 30 });
  assert.equal(com.ok, true);
  assert.equal(com.clearedApostasy, true);
  assert.equal(god.apotheosis.apostasyCount, 2);
  clearApotheosisApostasy(god, Infinity);
  assert.equal(getApotheosisApostasyInfo(god), null);

  god.apotheosis.apostasyCount = APOTHEOSIS_MAX_APOSTASY;
  const atCap = evaluateMiracleWitnessReaction(god, 'killall', [], {
    witnessCount: 2,
    nowMinutes: nowMin + 40,
    apply: true,
    regionIndex: 17,
  });
  assert.equal(atCap.apostasyCount, APOTHEOSIS_MAX_APOSTASY);
  assert.equal(atCap.apostasyAdded, 0);
});

test('Phase 4.1: Unique Portfolio Champion Auras (War lifesteal, Shadows poison, Magic mana, Order heal)', () => {
  assert.ok(getChampionAuraInfo('war').label().length > 0);
  assert.ok(getChampionAuraInfo('magic').label().length > 0);
  assert.ok(getChampionAuraInfo('shadows').label().length > 0);
  assert.ok(getChampionAuraInfo('order').label().length > 0);

  // 1) War: 25% lifesteal on hit
  const warBody = { entity: { maxHealth: 200, health: 100, stats: {} } };
  applyApotheosisChampionStrength(warBody.entity, { portfolio: 'war', healthMult: 1, damageScale: 1, rank: 1, title: 'War Champ' });
  warBody.entity.health = 100;
  assert.equal(warBody.entity.apotheosisAuraId, 'war');
  const warHit = applyChampionOnHitAura(warBody, { entity: { health: 50 } }, 40);
  assert.equal(warHit.aura, 'war');
  assert.equal(warHit.healed, 10);
  assert.equal(warBody.entity.health, 110);

  // 2) Shadows: inflicts instant Moonseed poison + 20% bonus venom damage on hit
  const shBody = { entity: { maxHealth: 200, health: 200, stats: {} } };
  applyApotheosisChampionStrength(shBody.entity, { portfolio: 'shadows', healthMult: 1, damageScale: 1, rank: 1, title: 'Shadow Champ' });
  const victim = { entity: { level: 10, activeEffects: [], stats: {} } };
  const shHit = applyChampionOnHitAura(shBody, victim, 25, { rolls: () => 0.1, currentMinute: 1200 });
  assert.equal(shHit.aura, 'shadows');
  assert.equal(shHit.poisoned, true);
  assert.equal(shHit.poisonType, POISONS.Moonseed);
  assert.equal(shHit.bonusDamage, 5);
  assert.ok(victim.entity.activeEffects.some((e) => e.kind === 'poison' && e.minutesToStart === 0));

  // 3) Magic & Order: periodic support auras within 14m, skipped beyond 14m
  const player = makeMortal();
  player.maxHealth = 400;
  player.health = 200;
  player.currentHealth = 200;
  player.maxMagicka = 300;
  player.magicka = 100;

  const magicChamp = {
    dead: false,
    ai: { feet: [3, 0, 0] },
    entity: { divineChampion: true, apotheosisPortfolio: 'magic', health: 200, maxHealth: 200, magicka: 50, maxMagicka: 120 },
  };
  const orderChamp = {
    dead: false,
    ai: { feet: [2, 0, 0] },
    entity: { divineChampion: true, apotheosisPortfolio: 'order', health: 200, maxHealth: 200 },
  };
  const farMagicChamp = {
    dead: false,
    ai: { feet: [40, 0, 0] },
    entity: { divineChampion: true, apotheosisPortfolio: 'magic', health: 200, maxHealth: 200, magicka: 50, maxMagicka: 120 },
  };

  const nearRes = tickChampionSupportAuras([magicChamp, orderChamp, warBody], player, { playerPos: [0, 0, 0] });
  assert.ok(nearRes.playerMagickaRestored >= 9);
  assert.ok(nearRes.playerHealed >= 10);
  assert.equal(player.currentHealth, player.health);
  assert.ok(magicChamp.entity.magicka > 50);

  const mpBeforeFar = player.magicka;
  const farRes = tickChampionSupportAuras([farMagicChamp], player, { playerPos: [0, 0, 0] });
  assert.equal(farRes.playerMagickaRestored, 0);
  assert.equal(player.magicka, mpBeforeFar);
});

test('Phase 4.1 Regression: townTalk.js uses hud.add (never hud.say) for Preach Your Faith', () => {
  const src = readFileSync(new URL('../../src/scenes/townTalk.js', import.meta.url), 'utf8');
  assert.match(src, /hud\.add\(res\.hudMessage\)/);
  assert.doesNotMatch(src, /hud\.say\(/);
});
