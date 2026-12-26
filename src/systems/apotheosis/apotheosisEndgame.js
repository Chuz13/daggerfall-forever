// @ts-check
/**
 * Apotheosis Phase 4.4 Final — Stage 4 Endgame 4X (36 -> 56 -> 71),
 * 3-Trial Escalating Avatar Gauntlet, Complete Pax Amaranth & Sovereign God Weapon.
 *
 * - 36..55/71: Coalition of non-allied deities (`war` forced, diplomacy blocked; allies stay loyal).
 * - 56..71/71: Total Pantheon War (all 16 deities declare war; `preTotalWarAllies` saved for rollback <= 55).
 * - 71/71: Unlocks Threshold of Amaranth (`gauntletUnlocked`, kept while >= 65/71).
 *   Completing 3 escalating Avatar Trials (3/5/7, 5/7/9, 7/9/11 by tier; 0 repeats; 0 escorts; 35% hit cap)
 *   grants Pax Amaranth: 0 Faith everywhere, all 4 Portfolios & Champion Auras, Word of Peace,
 *   Golden Age, Supreme Radiance (<20 flee + Mortal Mask toggle), and 1-time Unbreakable Godly Weapon forge.
 */

import { MOBILE_TYPES } from '../../characters/mobile/mobileTypes.js';
import { WEAPONS, WEAPON_MATERIALS, weaponMinDamage, weaponMaxDamage } from '../../characters/weapons.js';
import { REGION_NAMES } from '../../formats/mapsTables.js';
import { getPref } from '../uiPrefs.js';
import { t, getLocalizedRegionName } from '../textManager.js';
import { addItem } from '../inventory.js';
import { setItemFields, mintCondition } from '../item/itemTemplates.js';
import { unequipItem, equipItem, rebuildEquipState } from '../equip.js';
import {
  REGION_FLAGS,
  turnOnConditionFlag,
  turnOffConditionFlag,
  createRegionConditions,
} from '../region/regionConditions.js';
import { setRegionCrisis, CRISIS_TYPE, CRISIS_PHASE } from '../living/regionState.js';
import { isAscendedGod, isSupremeGod, triggerApotheosisCelebration } from './apotheosisLive.js';
import { addApotheosisFaith, spendApotheosisFaith } from './apotheosisStage2.js';
import {
  PANTHEON_DEITIES,
  TAMRIEL_REGION_COUNT,
  getPantheonDeity,
  ensurePantheonState,
  getGlobalInfluenceSummary,
  shiftRegionInfluence,
  appendPantheonChronicle,
  setEndgameDailyHook,
  setEndgameDiplomacyHook,
  setEndgame4xHook,
  setCombatVictoryWaveHook,
} from './apotheosisStage3.js';
import { getAllCultSites } from './apotheosisCult.js';
import { DEITY_CHAMPION_PROFILES, rollChampionExecutionLoot } from './apotheosisChampionFate.js';

export const ENDGAME_COALITION_THRESHOLD = 36;
export const ENDGAME_TOTAL_WAR_THRESHOLD = 56;
export const ENDGAME_DEESCALATE_MAX = 35;
export const ENDGAME_TOTAL_WAR_DEESCALATE_MAX = 55;
export const ENDGAME_DEESCALATE_HYSTERESIS_DAYS = 2;
export const ENDGAME_GAUNTLET_MIN_KEEP = 65;
export const ENDGAME_SUPREME_THRESHOLD = TAMRIEL_REGION_COUNT; // 71
export const ENDGAME_TRIAL_WINS_TO_BREAK = 3;
export const DIVINE_MISSION_FAITH_COST = 250;

export const AVATAR_PHASE_INVULN_MS = 4000;
export const AVATAR_SPELL_TAKEN_MULT = 0.35;
export const AVATAR_HIT_CAP_BY_TIER = Object.freeze({
  standard: 0.35,
  fierce: 0.35,
  total_war: 0.35,
});
export const AVATAR_BASE_HP_BY_TIER = Object.freeze({
  standard: 3200,
  fierce: 4400,
  total_war: 5600,
});
export const AVATAR_COUNT_BY_TIER = Object.freeze({
  standard: 3,
  fierce: 5,
  total_war: 7,
});
export const AVATAR_TRIAL_COUNTS_BY_TIER = Object.freeze({
  standard: Object.freeze([3, 5, 7]),
  fierce: Object.freeze([5, 7, 9]),
  total_war: Object.freeze([7, 9, 11]),
});

export const SOVEREIGN_WEAPON_TYPES = Object.freeze([
  Object.freeze({ templateIndex: WEAPONS.Dagger, key: 'dagger', label: 'Dagger' }),
  Object.freeze({ templateIndex: WEAPONS.Tanto, key: 'tanto', label: 'Tanto' }),
  Object.freeze({ templateIndex: WEAPONS.Staff, key: 'staff', label: 'Staff' }),
  Object.freeze({ templateIndex: WEAPONS.Shortsword, key: 'shortsword', label: 'Shortsword' }),
  Object.freeze({ templateIndex: WEAPONS.Wakazashi, key: 'wakazashi', label: 'Wakazashi' }),
  Object.freeze({ templateIndex: WEAPONS.Broadsword, key: 'broadsword', label: 'Broadsword' }),
  Object.freeze({ templateIndex: WEAPONS.Saber, key: 'saber', label: 'Saber' }),
  Object.freeze({ templateIndex: WEAPONS.Longsword, key: 'longsword', label: 'Longsword' }),
  Object.freeze({ templateIndex: WEAPONS.Katana, key: 'katana', label: 'Katana' }),
  Object.freeze({ templateIndex: WEAPONS.Claymore, key: 'claymore', label: 'Claymore' }),
  Object.freeze({ templateIndex: WEAPONS.Dai_Katana, key: 'dai_katana', label: 'Dai-Katana' }),
  Object.freeze({ templateIndex: WEAPONS.Mace, key: 'mace', label: 'Mace' }),
  Object.freeze({ templateIndex: WEAPONS.Flail, key: 'flail', label: 'Flail' }),
  Object.freeze({ templateIndex: WEAPONS.Warhammer, key: 'warhammer', label: 'Warhammer' }),
  Object.freeze({ templateIndex: WEAPONS.Battle_Axe, key: 'battle_axe', label: 'Battle Axe' }),
  Object.freeze({ templateIndex: WEAPONS.War_Axe, key: 'war_axe', label: 'War Axe' }),
  Object.freeze({ templateIndex: WEAPONS.Short_Bow, key: 'short_bow', label: 'Short Bow' }),
  Object.freeze({ templateIndex: WEAPONS.Long_Bow, key: 'long_bow', label: 'Long Bow' }),
]);

export const GOD_AVATAR_TITLES = Object.freeze({
  akatosh: 'Avatar of Akatosh — Auriel’s Time-Dragon',
  arkay: 'Avatar of Arkay — Lord of the Final Cycle',
  dibella: 'Avatar of Dibella — Sovereign of Radiance',
  julianos: 'Avatar of Julianos — Grand Magister of Logic',
  kynareth: 'Avatar of Kynareth — Sovereign of the Tempest',
  mara: 'Avatar of Mara — Arch-Seraph of Mercy',
  stendarr: 'Avatar of Stendarr — High Justiciar of Aetherius',
  zenithar: 'Avatar of Zenithar — Unyielding Anvil',
  mehrunes_dagon: 'Avatar of Mehrunes Dagon — Lord of the Razor',
  molag_bal: 'Avatar of Molag Bal — Harvester of Souls',
  boethiah: 'Avatar of Boethiah — Sovereign of Plots',
  mephala: 'Avatar of Mephala — Spinner of Fate',
  nocturnal: 'Avatar of Nocturnal — Empress of Shadows',
  hermaeus_mora: 'Avatar of Hermaeus Mora — Eye of Apocrypha',
  azura: 'Avatar of Azura — Queen of Dawn and Dusk',
  sheogorath: 'Avatar of Sheogorath — Sovereign of Mania',
});

let _avatarSeq = 1;
let _trialSeq = 1;

function dayFromMinutes(nowMinutes = 0) {
  return Math.max(0, Math.floor((Number(nowMinutes) || 0) / 1440));
}

export function getEndgameCrisisTier() {
  const v = String(getPref('apotheosisEndgameCrisis') ?? 'standard');
  return ['off', 'standard', 'fierce', 'total_war'].includes(v) ? v : 'standard';
}

/** Ensures `entity.apotheosis.endgame` exists with all Phase 4.4 Final fields. */
export function ensureEndgameState(entity) {
  if (!entity || typeof entity !== 'object') return null;
  if (!entity.apotheosis || typeof entity.apotheosis !== 'object') {
    entity.apotheosis = {};
  }
  const cur = entity.apotheosis.endgame;
  if (!cur || typeof cur !== 'object') {
    entity.apotheosis.endgame = {
      coalitionActive: false,
      coalitionDeities: [],
      belowThresholdDays: 0,
      totalWarActive: false,
      totalWarBelowDays: 0,
      preTotalWarAllies: [],
      gauntletUnlocked: false,
      coalitionBroken: false,
      supremeGod: false,
      supremeAtMinutes: null,
      avatarsDefeated: [],
      trialWins: 0,
      lastTrialMinutes: null,
      activeTrial: null,
      hideRadiance: false,
      godWeaponForged: false,
      godWeaponName: null,
    };
  } else {
    cur.coalitionActive = Boolean(cur.coalitionActive);
    if (!Array.isArray(cur.coalitionDeities)) cur.coalitionDeities = [];
    cur.belowThresholdDays = Math.max(0, Math.trunc(Number(cur.belowThresholdDays) || 0));
    cur.totalWarActive = Boolean(cur.totalWarActive);
    cur.totalWarBelowDays = Math.max(0, Math.trunc(Number(cur.totalWarBelowDays) || 0));
    if (!Array.isArray(cur.preTotalWarAllies)) cur.preTotalWarAllies = [];
    cur.gauntletUnlocked = Boolean(cur.gauntletUnlocked);
    cur.coalitionBroken = Boolean(cur.coalitionBroken);
    cur.supremeGod = Boolean(cur.supremeGod);
    if (cur.supremeAtMinutes !== null && !Number.isFinite(Number(cur.supremeAtMinutes))) cur.supremeAtMinutes = null;
    if (!Array.isArray(cur.avatarsDefeated)) cur.avatarsDefeated = [];
    cur.trialWins = Math.max(0, Math.trunc(Number(cur.trialWins) || 0));
    if (cur.lastTrialMinutes !== null && !Number.isFinite(Number(cur.lastTrialMinutes))) cur.lastTrialMinutes = null;
    if (cur.activeTrial && typeof cur.activeTrial !== 'object') cur.activeTrial = null;
    cur.hideRadiance = Boolean(cur.hideRadiance);
    cur.godWeaponForged = Boolean(cur.godWeaponForged);
    if (cur.godWeaponName != null && typeof cur.godWeaponName !== 'string') cur.godWeaponName = null;
  }
  return entity.apotheosis.endgame;
}

function forceDeityWar(entry) {
  if (!entry) return;
  entry.allied = false;
  entry.pact = false;
  entry.truceUntilMinutes = null;
  entry.manualWar = true;
  entry.relation = Math.min(Number(entry.relation) || 0, -70);
  entry.status = 'war';
}

function releaseCoalitionWar(entry) {
  if (!entry) return;
  if (entry.manualWar) entry.manualWar = false;
  if (entry.relation < -35) entry.relation = -35;
  entry.status = entry.relation <= -40 ? 'hostile' : 'wary';
}

/** Releases forced coalition/Total-War `war` status across all 16 Pantheon deities. */
export function releaseAllPantheonWars(entity, nowMinutes = 0) {
  const p = ensurePantheonState(entity, { nowMinutes });
  for (const d of PANTHEON_DEITIES) {
    if (p?.deities?.[d.id]) releaseCoalitionWar(p.deities[d.id]);
  }
}

/**
 * Evaluates Stage 4 Endgame Crisis (36 Coalition -> 56 Total War -> 71 Gauntlet) & Pax Amaranth state.
 */
export function evaluateEndgameCrisisState(entity, nowMinutes = 0, { dayStep = false } = {}) {
  const tier = getEndgameCrisisTier();
  const eg = ensureEndgameState(entity);
  if (!eg || !isAscendedGod(entity)) {
    return {
      ascended: false,
      crisisTier: tier,
      dominatedCount: 0,
      totalRegions: TAMRIEL_REGION_COUNT,
      coalitionActive: false,
      totalWarActive: false,
      coalitionDeities: [],
      aedraCount: 0,
      daedraCount: 0,
      coalitionBroken: false,
      gauntletUnlocked: false,
      supremeGod: false,
      belowThresholdDays: 0,
      daysUntilDeescalate: 0,
      totalWarBelowDays: 0,
      daysUntilTotalWarDeescalate: 0,
      trialReady: false,
      nextTrialNumber: 1,
      avatarsDefeated: [],
      trialWins: 0,
      activeTrial: null,
      hideRadiance: false,
      godWeaponForged: false,
      godWeaponName: null,
    };
  }

  const now = Math.trunc(Number(nowMinutes) || 0);
  const day = dayFromMinutes(now);
  const p = ensurePantheonState(entity, { nowMinutes: now });
  const summary = getGlobalInfluenceSummary(entity);
  const dominatedCount = Number(summary?.dominatedCounts?.player ?? 0) || 0;

  if (dominatedCount >= ENDGAME_SUPREME_THRESHOLD && !eg.gauntletUnlocked) {
    eg.gauntletUnlocked = true;
    appendPantheonChronicle(entity, {
      day,
      minutes: now,
      category: 'my_cult',
      text: t(
        'apotheosis.endgame.gauntletUnlockedLog',
        'All 71 regions kneel! The Threshold of Amaranth opens — survive 3 Avatar Trials to claim Pax Amaranth.',
      ),
    });
  }

  if (tier === 'off') {
    eg.coalitionActive = false;
    eg.totalWarActive = false;
    eg.belowThresholdDays = 0;
    eg.totalWarBelowDays = 0;
  } else if (!eg.supremeGod) {
    if (dominatedCount >= ENDGAME_TOTAL_WAR_THRESHOLD) {
      const wasTotal = eg.totalWarActive;
      if (!wasTotal) {
        eg.preTotalWarAllies = PANTHEON_DEITIES
          .filter((d) => p?.deities?.[d.id]?.status === 'allied' || p?.deities?.[d.id]?.allied === true)
          .map((d) => d.id);
      }
      eg.totalWarActive = true;
      eg.coalitionActive = true;
      eg.totalWarBelowDays = 0;
      eg.belowThresholdDays = 0;
      for (const d of PANTHEON_DEITIES) {
        forceDeityWar(p?.deities?.[d.id]);
      }
      eg.coalitionDeities = PANTHEON_DEITIES.map((d) => d.id);
      if (!wasTotal) {
        appendPantheonChronicle(entity, {
          day,
          minutes: now,
          category: 'against_me',
          text: t(
            'apotheosis.endgame.totalWarFormed',
            'Total Pantheon War! All 16 Aedra and Daedra sever every alliance and unite against you ({cur}/71 regions)!',
            { cur: dominatedCount },
          ),
        });
      }
    } else {
      // Check Total War rollback if currently active and <= 55/71
      if (eg.totalWarActive && dominatedCount <= ENDGAME_TOTAL_WAR_DEESCALATE_MAX && dayStep) {
        eg.totalWarBelowDays++;
        if (eg.totalWarBelowDays >= ENDGAME_DEESCALATE_HYSTERESIS_DAYS) {
          eg.totalWarActive = false;
          eg.totalWarBelowDays = 0;
          for (const allyId of eg.preTotalWarAllies) {
            releaseCoalitionWar(p?.deities?.[allyId]);
          }
          appendPantheonChronicle(entity, {
            day,
            minutes: now,
            category: 'world',
            text: t(
              'apotheosis.endgame.totalWarRolledBack',
              'Total Pantheon War eases ({cur}/71): former allies are open to diplomacy once more.',
              { cur: dominatedCount },
            ),
          });
        }
      }

      // If still in Total War (waiting hysteresis), keep all 16 warring
      if (eg.totalWarActive) {
        eg.coalitionActive = true;
        eg.belowThresholdDays = 0;
        for (const d of PANTHEON_DEITIES) forceDeityWar(p?.deities?.[d.id]);
        eg.coalitionDeities = PANTHEON_DEITIES.map((d) => d.id);
      } else if (dominatedCount >= ENDGAME_COALITION_THRESHOLD && !eg.coalitionBroken) {
        const wasActive = eg.coalitionActive;
        eg.coalitionActive = true;
        eg.belowThresholdDays = 0;
        const opposing = [];
        for (const d of PANTHEON_DEITIES) {
          const entry = p?.deities?.[d.id];
          if (!entry) continue;
          const isAlly = entry.status === 'allied' || entry.allied === true;
          const isReleasedFormerAlly = eg.preTotalWarAllies.includes(d.id);
          if (isAlly || isReleasedFormerAlly) continue;
          forceDeityWar(entry);
          opposing.push(d.id);
        }
        eg.coalitionDeities = opposing;
        if (!wasActive) {
          appendPantheonChronicle(entity, {
            day,
            minutes: now,
            category: 'against_me',
            text: t(
              'apotheosis.endgame.coalitionFormed',
              'The Pantheon Coalition forms! {n} opposing deities unite to halt your dominion ({cur}/71 regions).',
              { n: opposing.length, cur: dominatedCount },
            ),
          });
        }
      } else if (eg.coalitionActive && dominatedCount <= ENDGAME_DEESCALATE_MAX && dayStep) {
        eg.belowThresholdDays++;
        if (eg.belowThresholdDays >= ENDGAME_DEESCALATE_HYSTERESIS_DAYS) {
          eg.coalitionActive = false;
          eg.totalWarActive = false;
          eg.belowThresholdDays = 0;
          eg.totalWarBelowDays = 0;
          for (const d of PANTHEON_DEITIES) {
            releaseCoalitionWar(p?.deities?.[d.id]);
          }
          eg.coalitionDeities = [];
          eg.preTotalWarAllies = [];
          appendPantheonChronicle(entity, {
            day,
            minutes: now,
            category: 'world',
            text: t(
              'apotheosis.endgame.coalitionDissolved',
              'Your dominion ebbed below half Tamriel ({cur}/71); the Pantheon Coalition stands down.',
              { cur: dominatedCount },
            ),
          });
        }
      }
    }
  }

  let aedraCount = 0;
  let daedraCount = 0;
  for (const id of eg.coalitionDeities) {
    const def = getPantheonDeity(id);
    if (def?.kind === 'aedra') aedraCount++;
    else if (def?.kind === 'daedra') daedraCount++;
  }

  const trialReady = eg.supremeGod || (eg.gauntletUnlocked && dominatedCount >= ENDGAME_GAUNTLET_MIN_KEEP);

  return {
    ascended: true,
    crisisTier: tier,
    dominatedCount,
    totalRegions: TAMRIEL_REGION_COUNT,
    coalitionActive: eg.coalitionActive,
    totalWarActive: eg.totalWarActive,
    coalitionDeities: [...eg.coalitionDeities],
    aedraCount,
    daedraCount,
    coalitionBroken: eg.coalitionBroken,
    gauntletUnlocked: eg.gauntletUnlocked,
    supremeGod: eg.supremeGod,
    belowThresholdDays: eg.belowThresholdDays,
    daysUntilDeescalate: eg.coalitionActive && !eg.totalWarActive && eg.belowThresholdDays > 0
      ? Math.max(0, ENDGAME_DEESCALATE_HYSTERESIS_DAYS - eg.belowThresholdDays)
      : 0,
    totalWarBelowDays: eg.totalWarBelowDays,
    daysUntilTotalWarDeescalate: eg.totalWarActive && eg.totalWarBelowDays > 0
      ? Math.max(0, ENDGAME_DEESCALATE_HYSTERESIS_DAYS - eg.totalWarBelowDays)
      : 0,
    trialReady,
    nextTrialNumber: Math.min(ENDGAME_TRIAL_WINS_TO_BREAK, eg.trialWins + 1),
    avatarsDefeated: [...eg.avatarsDefeated],
    trialWins: eg.trialWins,
    activeTrial: eg.activeTrial ? { ...eg.activeTrial } : null,
    hideRadiance: eg.hideRadiance,
    godWeaponForged: eg.godWeaponForged,
    godWeaponName: eg.godWeaponName,
  };
}

/**
 * Returns whether diplomacy (Offering, Pact, Alliance, Truce) with `deityId` is blocked
 * by an active Coalition (`>=36`) or Total Pantheon War (`>=56`).
 */
export function getEndgameDiplomacyBlock(entity, deityId) {
  const eg = entity?.apotheosis?.endgame;
  if (!eg || eg.supremeGod || !eg.coalitionActive) return { blocked: false };
  if (eg.totalWarActive) {
    return {
      blocked: true,
      reason: t(
        'apotheosis.endgame.diploBlockedTotalWar',
        'Total Pantheon War! All 16 deities refuse diplomacy until your dominion drops to <= 55/71 or you achieve Pax Amaranth.',
      ),
    };
  }
  const entry = entity?.apotheosis?.pantheon?.deities?.[deityId];
  if (entry?.status === 'allied' || entry?.allied === true || eg.preTotalWarAllies?.includes(deityId)) {
    return { blocked: false };
  }
  return {
    blocked: true,
    reason: t(
      'apotheosis.endgame.diploBlockedCoalition',
      'Pantheon Coalition Active! Opposing deities refuse diplomacy while you dominate >= 36/71 regions.',
    ),
  };
}

function shuffleWithRng(arr, rand) {
  const out = [...arr];
  for (let i = out.length - 1; i > 0; i--) {
    const j = Math.floor(rand() * (i + 1)) % (i + 1);
    const tmp = out[i];
    out[i] = out[j];
    out[j] = tmp;
  }
  return out;
}

/**
 * Builds a 3-phase anti-oneshot God Avatar Trial encounter (`3/5/7`, `5/7/9`, or `7/9/11` by tier & trialNumber).
 * Guarantees zero duplicate deities within a trial and zero phase reinforcement escorts.
 */
export function buildAvatarTrialEncounter(
  entity,
  { scope = 'coalition', godId = null, tier = null, trialNumber = null, rng = Math.random } = {},
) {
  const rand = typeof rng === 'function' ? rng : Math.random;
  const eg = ensureEndgameState(entity);
  const resolvedTier = tier && tier !== 'off' ? tier : (getEndgameCrisisTier() === 'off' ? 'standard' : getEndgameCrisisTier());
  const rawTrialNum = trialNumber != null
    ? Math.trunc(Number(trialNumber) || 1)
    : (eg?.supremeGod ? 3 : Math.min(ENDGAME_TRIAL_WINS_TO_BREAK, (eg?.trialWins ?? 0) + 1));
  const resolvedTrialNum = Math.max(1, Math.min(ENDGAME_TRIAL_WINS_TO_BREAK, rawTrialNum));

  const counts = AVATAR_TRIAL_COUNTS_BY_TIER[resolvedTier] ?? AVATAR_TRIAL_COUNTS_BY_TIER.standard;
  const baseHp = AVATAR_BASE_HP_BY_TIER[resolvedTier] ?? AVATAR_BASE_HP_BY_TIER.standard;
  const hitCapPct = AVATAR_HIT_CAP_BY_TIER[resolvedTier] ?? AVATAR_HIT_CAP_BY_TIER.standard;
  const lv = Math.max(20, Math.trunc(Number(entity?.level ?? 30) || 30));
  const scaledHp = Math.round(baseHp * (1 + Math.max(0, lv - 20) * 0.025));

  const effectiveScope = eg?.supremeGod ? scope : 'coalition';

  let picks = [];
  if (godId) {
    const d = getPantheonDeity(godId);
    if (d) picks.push(d);
  } else {
    const desiredCount = counts[resolvedTrialNum - 1] ?? counts[0];
    const aedraShuf = shuffleWithRng(PANTHEON_DEITIES.filter((d) => d.kind === 'aedra'), rand);
    const daedraShuf = shuffleWithRng(PANTHEON_DEITIES.filter((d) => d.kind === 'daedra'), rand);

    if (effectiveScope === 'aedra') {
      picks = aedraShuf.slice(0, Math.min(desiredCount, aedraShuf.length));
    } else if (effectiveScope === 'daedra') {
      picks = daedraShuf.slice(0, Math.min(desiredCount, daedraShuf.length));
    } else {
      const targetAedra = Math.ceil(desiredCount / 2);
      const targetDaedra = desiredCount - targetAedra;
      picks.push(...aedraShuf.slice(0, targetAedra));
      picks.push(...daedraShuf.slice(0, targetDaedra));
      const used = new Set(picks.map((d) => d.id));
      for (const d of shuffleWithRng(PANTHEON_DEITIES, rand)) {
        if (picks.length >= desiredCount) break;
        if (!used.has(d.id)) {
          used.add(d.id);
          picks.push(d);
        }
      }
      picks = shuffleWithRng(picks, rand);
    }
  }

  if (picks.length === 0) picks = [PANTHEON_DEITIES[0]];

  const trialId = `apotrial_${resolvedTrialNum}_${_trialSeq++}`;
  const avatars = picks.map((deity) => {
    const prof = DEITY_CHAMPION_PROFILES[deity.id] ?? DEITY_CHAMPION_PROFILES.mehrunes_dagon;
    return {
      id: `apoavatar_${deity.id}_${_avatarSeq++}`,
      trialId,
      trialNumber: resolvedTrialNum,
      godId: deity.id,
      deityName: deity.name,
      deityKind: deity.kind,
      given: prof.given,
      name: GOD_AVATAR_TITLES[deity.id] ?? `Avatar of ${deity.name}`,
      mobile: prof.championMobile ?? MOBILE_TYPES.DaedraLord,
      gender: prof.gender || 'male',
      portfolio: prof.portfolio || 'war',
      acolyteMobiles: prof.acolyteMobiles ?? [MOBILE_TYPES.Knight],
      tier: resolvedTier,
      maxHealth: scaledHp,
      hitCapPct,
      level: lv + 8,
      rank: 4,
      dread: 3,
    };
  });

  return {
    trialId,
    trialNumber: resolvedTrialNum,
    scope: effectiveScope,
    tier: resolvedTier,
    avatars,
    escortsPerPhase: 0,
  };
}

/** Starts tracking an active multi-Avatar Trial session. */
export function beginAvatarTrialSession(playerEntity, encounter) {
  const eg = ensureEndgameState(playerEntity);
  if (!eg || !encounter || !Array.isArray(encounter.avatars)) return null;
  eg.activeTrial = {
    id: encounter.trialId,
    trialNumber: encounter.trialNumber ?? 1,
    tier: encounter.tier ?? 'standard',
    totalAvatars: encounter.avatars.length,
    remainingIds: encounter.avatars.map((a) => a.id),
    defeatedCount: 0,
  };
  return eg.activeTrial;
}

/** Aborts an unfinished Avatar Trial without clearing completed `trialWins`. */
export function abortAvatarTrialSession(playerEntity) {
  const eg = ensureEndgameState(playerEntity);
  if (!eg || !eg.activeTrial) return false;
  eg.activeTrial = null;
  return true;
}

/**
 * Pure anti-oneshot & 3-phase boss damage filter.
 * Guarantees an Avatar cannot be 1-shot (`35%` max per hit), softens spell nukes,
 * and triggers 4s invulnerable Divine Aegis shifts cleanly at 66% and 33% HP.
 */
export function filterAvatarIncomingDamage(
  avatarEntity,
  rawDamage,
  { kind = 'melee', whole = false, nowMs = Date.now() } = {},
) {
  const meta = avatarEntity?.apotheosisAvatar;
  if (!meta) return { damage: rawDamage, blocked: false, phaseTriggered: null };

  const invulnUntil = Number(avatarEntity._avatarInvulnUntilMs) || 0;
  if (nowMs < invulnUntil) {
    return {
      damage: 0,
      blocked: true,
      reason: 'phase_aegis',
      remainingSec: Math.max(1, Math.ceil((invulnUntil - nowMs) / 1000)),
      phaseTriggered: null,
    };
  }

  const maxHp = Math.max(1, Number(avatarEntity.maxHealth ?? meta.maxHealth) || 3200);
  const curHp = Math.max(0, Number(avatarEntity.health ?? maxHp));
  const hitCapPct = Math.max(0.05, Math.min(0.45, Number(meta.hitCapPct) || 0.35));
  const cap = Math.max(1, Math.floor(maxHp * hitCapPct));

  let dmg = whole ? cap : Math.max(0, Math.round(Number(rawDamage) || 0));
  if (kind === 'spell' && dmg > 0) {
    dmg = Math.max(1, Math.round(dmg * AVATAR_SPELL_TAKEN_MULT));
  }
  dmg = Math.min(dmg, cap);

  const phase = Number(avatarEntity._avatarPhase) || 1;
  const p2Floor = Math.ceil(maxHp * 0.66);
  const p3Floor = Math.ceil(maxHp * 0.33);

  if (phase === 1 && curHp - dmg <= p2Floor) {
    const clamped = Math.max(0, curHp - p2Floor);
    avatarEntity._avatarPhase = 2;
    avatarEntity._avatarInvulnUntilMs = nowMs + AVATAR_PHASE_INVULN_MS;
    return { damage: clamped, blocked: false, phaseTriggered: 2 };
  }
  if (phase === 2 && curHp - dmg <= p3Floor) {
    const clamped = Math.max(0, curHp - p3Floor);
    avatarEntity._avatarPhase = 3;
    avatarEntity._avatarInvulnUntilMs = nowMs + AVATAR_PHASE_INVULN_MS;
    return { damage: clamped, blocked: false, phaseTriggered: 3 };
  }

  return { damage: dmg, blocked: false, phaseTriggered: null };
}

/**
 * Resolves defeating a God Avatar: awards Faith, Influence, identified Legendary Trophy + offline relics.
 * Advances `trialWins` ONLY when all Avatars in `eg.activeTrial` have fallen, unlocking Pax Amaranth at 3/3!
 */
export function resolveAvatarDefeated(
  playerEntity,
  avatarMeta,
  { nowMinutes = 0, regionIndex = null, isOnline = false, rolls = Math.random } = {},
) {
  if (!playerEntity || !avatarMeta) return null;
  const now = Math.trunc(Number(nowMinutes) || 0);
  const day = dayFromMinutes(now);
  const reg = Number.isInteger(regionIndex) ? regionIndex : (playerEntity?.currentRegionIndex ?? 17);
  const regName = getLocalizedRegionName(reg, (i) => REGION_NAMES[i] ?? `Region ${i}`);
  const eg = ensureEndgameState(playerEntity);

  if (!eg.avatarsDefeated.includes(avatarMeta.godId)) {
    eg.avatarsDefeated.push(avatarMeta.godId);
  }
  eg.lastTrialMinutes = now;

  addApotheosisFaith(playerEntity, 250, { reason: 'avatar_trial_victory', nowMinutes: now, force: true });
  shiftRegionInfluence(playerEntity, reg, 'player', 10.0);

  const loot = rollChampionExecutionLoot(playerEntity, avatarMeta, { isOnline, rolls });
  const drops = [
    ...(loot.trophy ? [loot.trophy] : []),
    ...(Array.isArray(loot.spoils) ? loot.spoils : []),
  ];

  let trialCompleted = false;
  let remainingCount = 0;
  let totalAvatars = 1;
  let trialNumber = Math.min(ENDGAME_TRIAL_WINS_TO_BREAK, eg.trialWins + 1);

  if (eg.activeTrial && Array.isArray(eg.activeTrial.remainingIds)) {
    totalAvatars = eg.activeTrial.totalAvatars || eg.activeTrial.remainingIds.length || 1;
    trialNumber = eg.activeTrial.trialNumber || trialNumber;
    const idx = eg.activeTrial.remainingIds.indexOf(avatarMeta.id);
    if (idx >= 0) {
      eg.activeTrial.remainingIds.splice(idx, 1);
      eg.activeTrial.defeatedCount = (eg.activeTrial.defeatedCount || 0) + 1;
    }
    remainingCount = eg.activeTrial.remainingIds.length;
    if (remainingCount === 0) {
      eg.activeTrial = null;
      eg.trialWins++;
      trialCompleted = true;
    }
  } else {
    eg.trialWins++;
    trialCompleted = true;
  }

  let paxAmaranthUnlocked = false;
  if (trialCompleted && !eg.supremeGod && eg.trialWins >= ENDGAME_TRIAL_WINS_TO_BREAK) {
    eg.supremeGod = true;
    eg.supremeAtMinutes = now;
    eg.coalitionActive = false;
    eg.totalWarActive = false;
    eg.coalitionBroken = true;
    eg.coalitionDeities = [];
    eg.preTotalWarAllies = [];
    paxAmaranthUnlocked = true;
    releaseAllPantheonWars(playerEntity, now);
    triggerApotheosisCelebration();
    appendPantheonChronicle(playerEntity, {
      day,
      minutes: now,
      category: 'my_cult',
      text: t('apotheosis.endgame.supremeAwakened', 'Pax Amaranth! All 3 Avatar Trials conquered — Supreme Godhead achieved.'),
    });
  }

  let msg;
  if (paxAmaranthUnlocked) {
    msg = t(
      'apotheosis.endgame.paxUnlockedHud',
      'Pax Amaranth Achieved! Vanquished {name} to complete Trial 3/3 — you are Supreme God of Tamriel!',
      { name: avatarMeta.name },
    );
  } else if (!trialCompleted) {
    msg = t(
      'apotheosis.endgame.trialProgressHud',
      'Vanquished {name}! Trial {num}/3 progress: {done}/{total} ({rem} remaining).',
      {
        name: avatarMeta.name,
        num: trialNumber,
        done: totalAvatars - remainingCount,
        total: totalAvatars,
        rem: remainingCount,
      },
    );
  } else if (eg.supremeGod) {
    msg = t(
      'apotheosis.endgame.avatarDefeatedRepeatableHud',
      'Trial Conquered ({name})! +250 Faith, +10% Influence in {region} (Total Trials Won: {wins}).',
      { name: avatarMeta.name, region: regName, wins: eg.trialWins },
    );
  } else {
    msg = t(
      'apotheosis.endgame.trialCompletedHud',
      'Trial {wins}/3 Conquered! Vanquished {name} (+250 Faith, +10% Influence in {region}).',
      { name: avatarMeta.name, region: regName, wins: eg.trialWins },
    );
  }

  appendPantheonChronicle(playerEntity, {
    day,
    minutes: now,
    category: 'my_cult',
    regionIndex: reg,
    text: msg,
  });

  return {
    ok: true,
    drops,
    trialWins: eg.trialWins,
    trialCompleted,
    remainingCount,
    totalAvatars,
    paxAmaranthUnlocked,
    coalitionShattered: paxAmaranthUnlocked,
    message: msg,
  };
}

/**
 * Shared executor for Supreme God global Words across all 71 regions.
 */
function runSupremeGlobalWord(entity, nowMinutes, applyFn, msg) {
  if (!isSupremeGod(entity)) {
    return { ok: false, reason: t('apotheosis.endgame.errNeedSupreme', 'Requires Pax Amaranth (Supreme God).') };
  }
  const now = Math.trunc(Number(nowMinutes) || 0);
  const day = dayFromMinutes(now);
  const p = ensurePantheonState(entity, { nowMinutes: now });
  if (!Array.isArray(entity.regionConditions)) {
    entity.regionConditions = createRegionConditions(TAMRIEL_REGION_COUNT);
  }
  applyFn(p);
  appendPantheonChronicle(entity, { day, minutes: now, category: 'world', text: msg });
  return { ok: true, message: msg };
}

/**
 * Supreme God Global Decree: Word of Peace.
 * Ends all regional wars, plagues, famines, crime waves, and active inter-god wars across all 71 regions.
 */
export function enactWordOfPeace(entity, { nowMinutes = 0 } = {}) {
  const msg = t('apotheosis.endgame.wordOfPeaceHud', 'Word of Peace spoken: all wars and crises across 71 Tamriel regions fall silent!');
  return runSupremeGlobalWord(entity, nowMinutes, (p) => {
    for (let r = 0; r < TAMRIEL_REGION_COUNT; r++) {
      turnOffConditionFlag(entity.regionConditions, r, REGION_FLAGS.WarBeginning);
      turnOffConditionFlag(entity.regionConditions, r, REGION_FLAGS.WarOngoing);
      turnOffConditionFlag(entity.regionConditions, r, REGION_FLAGS.CrimeWave);
      turnOffConditionFlag(entity.regionConditions, r, REGION_FLAGS.PlagueBeginning);
      turnOffConditionFlag(entity.regionConditions, r, REGION_FLAGS.PlagueOngoing);
      turnOffConditionFlag(entity.regionConditions, r, REGION_FLAGS.FamineBeginning);
      turnOffConditionFlag(entity.regionConditions, r, REGION_FLAGS.FamineOngoing);
      turnOffConditionFlag(entity.regionConditions, r, REGION_FLAGS.PersecutedTemple);
      try { setRegionCrisis(r, CRISIS_TYPE.PEACE, CRISIS_PHASE.NONE); } catch { /* ignore */ }
    }
    if (p) {
      p.regionWars = {};
      p.activeGodWars = [];
      for (const d of PANTHEON_DEITIES) {
        if (p.deities?.[d.id]?.manualWar) p.deities[d.id].manualWar = false;
      }
    }
  }, msg);
}

/**
 * Supreme God Global Decree: Golden Age of Tamriel.
 * Bestows HappyHoliday & PricesLow across all 71 regions while clearing plagues, famines, and crime waves.
 */
export function enactGoldenAge(entity, { nowMinutes = 0 } = {}) {
  const msg = t('apotheosis.endgame.goldenAgeHud', 'Golden Age proclaimed: prosperity and festival blessings sweep all 71 Tamriel regions!');
  return runSupremeGlobalWord(entity, nowMinutes, () => {
    for (let r = 0; r < TAMRIEL_REGION_COUNT; r++) {
      turnOffConditionFlag(entity.regionConditions, r, REGION_FLAGS.CrimeWave);
      turnOffConditionFlag(entity.regionConditions, r, REGION_FLAGS.PlagueBeginning);
      turnOffConditionFlag(entity.regionConditions, r, REGION_FLAGS.PlagueOngoing);
      turnOffConditionFlag(entity.regionConditions, r, REGION_FLAGS.FamineBeginning);
      turnOffConditionFlag(entity.regionConditions, r, REGION_FLAGS.FamineOngoing);
      turnOffConditionFlag(entity.regionConditions, r, REGION_FLAGS.PricesHigh);
      turnOnConditionFlag(entity.regionConditions, r, REGION_FLAGS.HappyHoliday);
      turnOnConditionFlag(entity.regionConditions, r, REGION_FLAGS.PricesLow);
    }
  }, msg);
}

/**
 * Supreme God Global Decree: Word of War — ignites regional war across all 71 regions.
 */
export function enactWordOfWar(entity, { nowMinutes = 0 } = {}) {
  const msg = t('apotheosis.endgame.wordOfWarHud', 'Word of War spoken: banners of battle rise across all 71 Tamriel regions!');
  return runSupremeGlobalWord(entity, nowMinutes, () => {
    for (let r = 0; r < TAMRIEL_REGION_COUNT; r++) {
      turnOffConditionFlag(entity.regionConditions, r, REGION_FLAGS.HappyHoliday);
      turnOnConditionFlag(entity.regionConditions, r, REGION_FLAGS.WarOngoing);
      try { setRegionCrisis(r, CRISIS_TYPE.WAR, CRISIS_PHASE.MID, 14); } catch { /* ignore */ }
    }
  }, msg);
}

/**
 * Supreme God Global Decree: Word of Plague — unleashes pestilence across all 71 regions.
 */
export function enactWordOfPlague(entity, { nowMinutes = 0 } = {}) {
  const msg = t('apotheosis.endgame.wordOfPlagueHud', 'Word of Plague spoken: a creeping blight settles over all 71 Tamriel regions!');
  return runSupremeGlobalWord(entity, nowMinutes, () => {
    for (let r = 0; r < TAMRIEL_REGION_COUNT; r++) {
      turnOffConditionFlag(entity.regionConditions, r, REGION_FLAGS.HappyHoliday);
      turnOnConditionFlag(entity.regionConditions, r, REGION_FLAGS.PlagueOngoing);
      try { setRegionCrisis(r, CRISIS_TYPE.PLAGUE, CRISIS_PHASE.MID, 14); } catch { /* ignore */ }
    }
  }, msg);
}

/**
 * Supreme God Global Decree: Word of Crime — triggers crime waves and civil strife across all 71 regions.
 */
export function enactWordOfCrime(entity, { nowMinutes = 0 } = {}) {
  const msg = t('apotheosis.endgame.wordOfCrimeHud', 'Word of Crime spoken: shadow syndicates and lawlessness grip all 71 Tamriel regions!');
  return runSupremeGlobalWord(entity, nowMinutes, () => {
    for (let r = 0; r < TAMRIEL_REGION_COUNT; r++) {
      turnOnConditionFlag(entity.regionConditions, r, REGION_FLAGS.CrimeWave);
      try { setRegionCrisis(r, CRISIS_TYPE.CIVIL_STRIFE, CRISIS_PHASE.MID, 14); } catch { /* ignore */ }
    }
  }, msg);
}

/**
 * Supreme God Global Decree: Word of Calm — halts all active crises and negative conditions across all 71 regions.
 */
export function enactWordOfCalm(entity, { nowMinutes = 0 } = {}) {
  const msg = t('apotheosis.endgame.wordOfCalmHud', 'Word of Calm spoken: all plagues, famines, wars, and unrest cease across all 71 Tamriel regions!');
  return runSupremeGlobalWord(entity, nowMinutes, (p) => {
    const clearFlags = [
      REGION_FLAGS.WarBeginning,
      REGION_FLAGS.WarOngoing,
      REGION_FLAGS.PlagueBeginning,
      REGION_FLAGS.PlagueOngoing,
      REGION_FLAGS.FamineBeginning,
      REGION_FLAGS.FamineOngoing,
      REGION_FLAGS.WitchBurnings,
      REGION_FLAGS.CrimeWave,
      REGION_FLAGS.BadHarvest,
      REGION_FLAGS.PersecutedTemple,
      REGION_FLAGS.PricesHigh,
      REGION_FLAGS.MadWizardNearby,
    ];
    for (let r = 0; r < TAMRIEL_REGION_COUNT; r++) {
      for (const fl of clearFlags) turnOffConditionFlag(entity.regionConditions, r, fl);
      try { setRegionCrisis(r, CRISIS_TYPE.PEACE, CRISIS_PHASE.NONE); } catch { /* ignore */ }
    }
    if (p) {
      p.regionWars = {};
      p.activeGodWars = [];
    }
  }, msg);
}

/**
 * Forging & free reforging of the Supreme God's Unbreakable, Weightless, Bound Daedric-tier Sovereign Weapon.
 */
export function forgeSovereignGodWeapon(entity, templateIndex, { nowMinutes = 0, force = false } = {}) {
  if (!entity) return { ok: false, reason: 'No active character.' };
  const eg = ensureEndgameState(entity);
  if (!force && !isSupremeGod(entity)) {
    return { ok: false, reason: t('apotheosis.endgame.errNeedSupreme', 'Requires Pax Amaranth (Supreme God).') };
  }
  const isFirstForge = !eg.godWeaponForged;
  const tpl = Number(templateIndex);
  const spec = SOVEREIGN_WEAPON_TYPES.find((w) => w.templateIndex === tpl) ?? SOVEREIGN_WEAPON_TYPES[7]; // Longsword fallback

  let wasEquipped = false;
  if (Array.isArray(entity.items)) {
    for (let i = entity.items.length - 1; i >= 0; i--) {
      const old = entity.items[i];
      if (old?.apotheosisGodWeapon) {
        if (Array.isArray(entity.equipTable) && entity.equipTable.includes(old)) {
          wasEquipped = true;
          try { unequipItem(entity, old); } catch { /* ignore */ }
        }
        entity.items.splice(i, 1);
      }
    }
  }
  if (Array.isArray(entity.wagonItems)) {
    for (let i = entity.wagonItems.length - 1; i >= 0; i--) {
      if (entity.wagonItems[i]?.apotheosisGodWeapon) entity.wagonItems.splice(i, 1);
    }
  }

  const playerName = String(entity?.name || 'Godhead').trim() || 'Godhead';
  const baseName = t('apotheosis.endgame.godWeaponName', "{player}'s Sovereign {weapon}", {
    player: playerName,
    weapon: spec.label,
  });
  const item = mintCondition(setItemFields({
    name: baseName,
    templateIndex: spec.templateIndex,
    group: 'Weapons',
    material: WEAPON_MATERIALS.Daedric,
    flags: 0,
    minDamage: weaponMinDamage(spec.templateIndex),
    maxDamage: weaponMaxDamage(spec.templateIndex),
    quality: 4,
    itemQuality: 4,
  }));
  if (!item) return { ok: false, reason: 'Could not build weapon template.' };

  item.name = baseName;
  item.isIdentified = true;
  item.qlNamed = true;
  item.bound = true;
  item.weightInKg = 0;
  item.rarity = 'gilded';
  item.itemQuality = 4;
  delete item.quality;
  item.apotheosisUnbreakable = true;
  item.apotheosisGodWeapon = true;
  item.maxCondition = Math.max(Number(item.maxCondition) || 1600, 99999);
  item.currentCondition = item.maxCondition;
  item.value = Math.max(Number(item.value) || 10000, 250000);

  if (!Array.isArray(entity.items)) entity.items = [];
  addItem(entity.items, item);
  if (wasEquipped) {
    try { equipItem(entity, item); } catch { /* ignore */ }
  }
  try { rebuildEquipState(entity); } catch { /* ignore */ }

  eg.godWeaponForged = true;
  eg.godWeaponName = item.name;
  if (isFirstForge) triggerApotheosisCelebration();

  const now = Math.trunc(Number(nowMinutes) || 0);
  const msg = isFirstForge
    ? t('apotheosis.endgame.forgedHud', 'Forged Unbreakable Sovereign Weapon: {name}!', { name: item.name })
    : t('apotheosis.endgame.reforgedHud', 'Reforged Sovereign Weapon into {name}!', { name: item.name });
  appendPantheonChronicle(entity, { day: dayFromMinutes(now), minutes: now, category: 'my_cult', text: msg });
  return { ok: true, item, isFirstForge, reforged: !isFirstForge, message: msg };
}

/**
 * Sends a Divine Mission to ANY of the 71 Tamriel regions (including the 9 outer provinces).
 * Grants +18% Influence (+24% with Tier-3 Sanctuaries or local site). Costs 250 Faith (0 at Pax Amaranth).
 */
export function sendDivineMission(entity, regionIndex, { nowMinutes = 0, force = false } = {}) {
  if (!entity || (!force && !isAscendedGod(entity))) {
    return { ok: false, reason: t('apotheosis.cult.err.notAscended', 'Ascend to Godhood first.') };
  }
  const reg = Math.max(0, Math.min(TAMRIEL_REGION_COUNT - 1, Math.trunc(Number(regionIndex) || 0)));
  const cost = force ? 0 : DIVINE_MISSION_FAITH_COST;
  const spend = spendApotheosisFaith(entity, cost, { reason: `divine_mission_${reg}` });
  if (!spend.ok) return { ok: false, reason: spend.error ?? spend.reason };

  const ownedSites = getAllCultSites(entity, { ownedOnly: true });
  const hasTier3OrLocal = ownedSites.some((s) => s.regionIndex === reg || (Number(s.tier) || 1) >= 3);
  const gain = hasTier3OrLocal ? 24 : 18;
  const res = shiftRegionInfluence(entity, reg, 'player', gain);
  const regName = getLocalizedRegionName(reg, (i) => REGION_NAMES[i] ?? `Region ${i}`);
  const now = Math.trunc(Number(nowMinutes) || 0);
  const msg = t(
    'apotheosis.endgame.missionHud',
    'Divine Mission dispatched to {region}: +{gain}% Influence (now {share}%).',
    { region: regName, gain, share: Math.round(res?.playerShare ?? 0) },
  );
  appendPantheonChronicle(entity, {
    day: dayFromMinutes(now),
    minutes: now,
    category: 'my_cult',
    regionIndex: reg,
    text: msg,
  });
  return { ok: true, regionIndex: reg, gain, faithSpent: spend.spent ?? 0, playerShare: res?.playerShare ?? 0, message: msg };
}

/**
 * Grants a global influence wave (+amount% across up to `regionCount` vulnerable regions < 75% share)
 * whenever the player wins a Hostile Champion Hunt or defends a Temple Siege.
 */
export function applyCombatVictoryGlobalInfluenceWave(entity, { amount = 5, regionCount = 4 } = {}) {
  if (!entity || !isAscendedGod(entity)) return { boosted: [] };
  const p = ensurePantheonState(entity);
  if (!p) return { boosted: [] };

  const contested = [];
  const other = [];
  for (let r = 0; r < TAMRIEL_REGION_COUNT; r++) {
    const sh = Number(p.regionInfluence[r]?.player ?? 0);
    if (sh >= 75) continue;
    if (sh >= 5) contested.push({ r, sh });
    else other.push({ r, sh });
  }
  contested.sort((a, b) => a.sh - b.sh);
  other.sort((a, b) => a.sh - b.sh);
  const picks = [...contested, ...other].slice(0, Math.max(1, regionCount));
  const boosted = [];
  for (const item of picks) {
    shiftRegionInfluence(entity, item.r, 'player', amount);
    boosted.push(item.r);
  }
  return { boosted };
}

// Register cycle-free hooks into Stage 3
setEndgameDailyHook((entity, simMin) => evaluateEndgameCrisisState(entity, simMin, { dayStep: true }));
setEndgameDiplomacyHook((entity, deityId) => getEndgameDiplomacyBlock(entity, deityId));
setEndgame4xHook((entity) => {
  const eg = entity?.apotheosis?.endgame;
  const sum = getGlobalInfluenceSummary(entity);
  return {
    coalitionActive: Boolean(eg?.coalitionActive),
    totalWarActive: Boolean(eg?.totalWarActive),
    supremeGod: Boolean(eg?.supremeGod),
    dominatedCount: Number(sum?.dominatedCounts?.player ?? 0) || 0,
  };
});
setCombatVictoryWaveHook((entity, opts) => applyCombatVictoryGlobalInfluenceWave(entity, opts));
