// @ts-check
/**
 * Apotheosis Phase 4.4 v1 — Stage 4 Endgame Crisis, Supreme God (71/71 Pax Amaranth)
 * & Player-Ready Anti-Oneshot God Avatar Trial.
 *
 * - Coalition triggers at >= 36/71 dominated regions (unless setting `'off'` or already broken),
 *   uniting all non-allied Pantheon deities (Aedra, Daedra, or Both dynamically).
 * - Reversible de-escalation at <= 35/71 with 2-day hysteresis.
 * - Supreme God (71/71): `Pax Amaranth` — 0 daily Mythic Decay, 0 Faith Scroll of Aurbis,
 *   and offline `tgm`/`tcl` unlocked.
 * - God Avatar Trial: launched when the player chooses (`I Am Ready` / `apo crisis trial`),
 *   enforcing hard per-hit caps (6%-10% maxHP), anti-instakill, spell ward, and 3 phases
 *   with 4s invulnerable Divine Aegis shifts at 66% and 33% HP.
 */

import { MOBILE_TYPES } from '../../characters/mobile/mobileTypes.js';
import { REGION_NAMES } from '../../formats/mapsTables.js';
import { getPref } from '../uiPrefs.js';
import { t, getLocalizedRegionName } from '../textManager.js';
import { isAscendedGod } from './apotheosisLive.js';
import { addApotheosisFaith } from './apotheosisStage2.js';
import {
  PANTHEON_DEITIES,
  TAMRIEL_REGION_COUNT,
  getPantheonDeity,
  ensurePantheonState,
  getGlobalInfluenceSummary,
  shiftRegionInfluence,
  appendPantheonChronicle,
  setEndgameDailyHook,
} from './apotheosisStage3.js';
import { DEITY_CHAMPION_PROFILES, rollChampionExecutionLoot } from './apotheosisChampionFate.js';

export const ENDGAME_COALITION_THRESHOLD = 36;
export const ENDGAME_DEESCALATE_MAX = 35;
export const ENDGAME_DEESCALATE_HYSTERESIS_DAYS = 2;
export const ENDGAME_SUPREME_THRESHOLD = TAMRIEL_REGION_COUNT; // 71
export const ENDGAME_TRIAL_WINS_TO_BREAK = 3;

export const AVATAR_PHASE_INVULN_MS = 4000;
export const AVATAR_SPELL_TAKEN_MULT = 0.35;
export const AVATAR_HIT_CAP_BY_TIER = Object.freeze({
  standard: 0.10,
  fierce: 0.08,
  total_war: 0.06,
});
export const AVATAR_BASE_HP_BY_TIER = Object.freeze({
  standard: 4800,
  fierce: 6800,
  total_war: 9200,
});
export const AVATAR_COUNT_BY_TIER = Object.freeze({
  standard: 1,
  fierce: 2,
  total_war: 3,
});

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

function dayFromMinutes(nowMinutes = 0) {
  return Math.max(0, Math.floor((Number(nowMinutes) || 0) / 1440));
}

export function getEndgameCrisisTier() {
  const v = String(getPref('apotheosisEndgameCrisis') ?? 'standard');
  return ['off', 'standard', 'fierce', 'total_war'].includes(v) ? v : 'standard';
}

/** Ensures `entity.apotheosis.endgame` exists and returns it. */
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
      coalitionBroken: false,
      supremeGod: false,
      supremeAtMinutes: null,
      avatarsDefeated: [],
      trialWins: 0,
      lastTrialMinutes: null,
    };
  } else {
    cur.coalitionActive = Boolean(cur.coalitionActive);
    if (!Array.isArray(cur.coalitionDeities)) cur.coalitionDeities = [];
    cur.belowThresholdDays = Math.max(0, Math.trunc(Number(cur.belowThresholdDays) || 0));
    cur.coalitionBroken = Boolean(cur.coalitionBroken);
    cur.supremeGod = Boolean(cur.supremeGod);
    if (cur.supremeAtMinutes !== null && !Number.isFinite(Number(cur.supremeAtMinutes))) cur.supremeAtMinutes = null;
    if (!Array.isArray(cur.avatarsDefeated)) cur.avatarsDefeated = [];
    cur.trialWins = Math.max(0, Math.trunc(Number(cur.trialWins) || 0));
    if (cur.lastTrialMinutes !== null && !Number.isFinite(Number(cur.lastTrialMinutes))) cur.lastTrialMinutes = null;
  }
  return entity.apotheosis.endgame;
}

/**
 * Evaluates Stage 4 Endgame Crisis & Supreme God (71/71) state.
 * Pass `dayStep: true` during daily Pantheon ticks to advance the 2-day de-escalation hysteresis.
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
      coalitionDeities: [],
      aedraCount: 0,
      daedraCount: 0,
      coalitionBroken: false,
      supremeGod: false,
      trialReady: false,
      avatarsDefeated: [],
      trialWins: 0,
    };
  }

  const now = Math.trunc(Number(nowMinutes) || 0);
  const day = dayFromMinutes(now);
  const p = ensurePantheonState(entity, { nowMinutes: now });
  const summary = getGlobalInfluenceSummary(entity);
  const dominatedCount = Number(summary?.dominatedCounts?.player ?? 0) || 0;

  if (dominatedCount >= ENDGAME_SUPREME_THRESHOLD && !eg.supremeGod) {
    eg.supremeGod = true;
    eg.supremeAtMinutes = now;
    eg.coalitionActive = false;
    eg.coalitionBroken = true;
    appendPantheonChronicle(entity, {
      day,
      minutes: now,
      category: 'my_cult',
      text: t('apotheosis.endgame.supremeAwakened', 'Pax Amaranth! All 71 regions of Tamriel kneel to your divinity — Supreme Godhead achieved.'),
    });
  }

  if (tier === 'off') {
    eg.coalitionActive = false;
    eg.belowThresholdDays = 0;
  } else if (!eg.coalitionBroken && !eg.supremeGod) {
    if (dominatedCount >= ENDGAME_COALITION_THRESHOLD) {
      const wasActive = eg.coalitionActive;
      eg.coalitionActive = true;
      eg.belowThresholdDays = 0;
      const opposing = PANTHEON_DEITIES
        .filter((d) => p?.deities?.[d.id]?.status !== 'allied')
        .map((d) => d.id);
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
        eg.belowThresholdDays = 0;
        eg.coalitionDeities = [];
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

  let aedraCount = 0;
  let daedraCount = 0;
  for (const id of eg.coalitionDeities) {
    const def = getPantheonDeity(id);
    if (def?.kind === 'aedra') aedraCount++;
    else if (def?.kind === 'daedra') daedraCount++;
  }

  return {
    ascended: true,
    crisisTier: tier,
    dominatedCount,
    totalRegions: TAMRIEL_REGION_COUNT,
    coalitionActive: eg.coalitionActive,
    coalitionDeities: [...eg.coalitionDeities],
    aedraCount,
    daedraCount,
    coalitionBroken: eg.coalitionBroken,
    supremeGod: eg.supremeGod,
    belowThresholdDays: eg.belowThresholdDays,
    daysUntilDeescalate: eg.coalitionActive && eg.belowThresholdDays > 0
      ? Math.max(0, ENDGAME_DEESCALATE_HYSTERESIS_DAYS - eg.belowThresholdDays)
      : 0,
    trialReady: eg.coalitionActive || eg.supremeGod || dominatedCount >= ENDGAME_COALITION_THRESHOLD,
    avatarsDefeated: [...eg.avatarsDefeated],
    trialWins: eg.trialWins,
  };
}

/**
 * Builds an anti-oneshot 3-phase God Avatar Trial encounter when the player is ready.
 * `scope`: `'coalition'` (balanced Aedra + Daedra from opposing gods), `'aedra'`, `'daedra'`, or explicit `godId`.
 */
export function buildAvatarTrialEncounter(
  entity,
  { scope = 'coalition', godId = null, tier = null, rng = Math.random } = {},
) {
  const rand = typeof rng === 'function' ? rng : Math.random;
  const resolvedTier = tier && tier !== 'off' ? tier : (getEndgameCrisisTier() === 'off' ? 'standard' : getEndgameCrisisTier());
  const baseHp = AVATAR_BASE_HP_BY_TIER[resolvedTier] ?? AVATAR_BASE_HP_BY_TIER.standard;
  const hitCapPct = AVATAR_HIT_CAP_BY_TIER[resolvedTier] ?? AVATAR_HIT_CAP_BY_TIER.standard;
  const lv = Math.max(20, Math.trunc(Number(entity?.level ?? 30) || 30));
  const scaledHp = Math.round(baseHp * (1 + Math.max(0, lv - 20) * 0.04));
  const p = entity?.apotheosis?.pantheon;

  let picks = [];
  if (godId) {
    const d = getPantheonDeity(godId);
    if (d) picks.push(d);
  } else {
    const count = AVATAR_COUNT_BY_TIER[resolvedTier] ?? 1;
    const isAllowed = (d) => {
      if (scope === 'aedra') return d.kind === 'aedra';
      if (scope === 'daedra') return d.kind === 'daedra';
      return p?.deities?.[d.id]?.status !== 'allied';
    };
    const aedraPool = PANTHEON_DEITIES.filter((d) => d.kind === 'aedra' && isAllowed(d));
    const daedraPool = PANTHEON_DEITIES.filter((d) => d.kind === 'daedra' && isAllowed(d));
    const allPool = [...aedraPool, ...daedraPool];
    const fallbackPool = allPool.length > 0 ? allPool : PANTHEON_DEITIES;

    // For 'coalition' with count >= 2 and both sides opposing, guarantee at least 1 Aedra + 1 Daedra!
    if (scope === 'coalition' && count >= 2 && aedraPool.length > 0 && daedraPool.length > 0) {
      picks.push(aedraPool[Math.floor(rand() * aedraPool.length) % aedraPool.length]);
      picks.push(daedraPool[Math.floor(rand() * daedraPool.length) % daedraPool.length]);
    }
    while (picks.length < count) {
      const cand = fallbackPool[Math.floor(rand() * fallbackPool.length) % fallbackPool.length];
      if (!picks.some((x) => x.id === cand.id) || fallbackPool.length <= picks.length) {
        picks.push(cand);
      }
      if (picks.length >= 3 && fallbackPool.length === 1) break;
    }
  }

  if (picks.length === 0) picks = [PANTHEON_DEITIES[0]];

  const avatars = picks.map((deity) => {
    const prof = DEITY_CHAMPION_PROFILES[deity.id] ?? DEITY_CHAMPION_PROFILES.mehrunes_dagon;
    return {
      id: `apoavatar_${deity.id}_${_avatarSeq++}`,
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
    scope,
    tier: resolvedTier,
    avatars,
    escortsPerPhase: 2,
  };
}

/**
 * Pure anti-oneshot & 3-phase boss damage filter.
 * Guarantees an Avatar cannot be 1-shot by high damage, `whole` instakill, or spell nukes,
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

  const maxHp = Math.max(1, Number(avatarEntity.maxHealth ?? meta.maxHealth) || 4800);
  const curHp = Math.max(0, Number(avatarEntity.health ?? maxHp));
  const hitCapPct = Math.max(0.03, Math.min(0.25, Number(meta.hitCapPct) || 0.10));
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
 * Resolves defeating a God Avatar: awards Faith, Influence, identified Legendary Trophy + offline relics,
 * and shatters the active Coalition after 3 Avatar Trial victories.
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
  eg.trialWins++;
  eg.lastTrialMinutes = now;

  addApotheosisFaith(playerEntity, 250, { reason: 'avatar_trial_victory', nowMinutes: now, force: true });
  shiftRegionInfluence(playerEntity, reg, 'player', 10.0);

  const loot = rollChampionExecutionLoot(playerEntity, avatarMeta, { isOnline, rolls });
  const drops = [
    ...(loot.trophy ? [loot.trophy] : []),
    ...(Array.isArray(loot.spoils) ? loot.spoils : []),
  ];

  let coalitionShattered = false;
  if (eg.coalitionActive && eg.trialWins >= ENDGAME_TRIAL_WINS_TO_BREAK) {
    eg.coalitionActive = false;
    eg.coalitionBroken = true;
    eg.coalitionDeities = [];
    coalitionShattered = true;
  }

  const msg = coalitionShattered
    ? t(
      'apotheosis.endgame.coalitionBrokenHud',
      'Shattered {name}! The Pantheon Coalition breaks before you (+250 Faith, +10% Influence in {region})!',
      { name: avatarMeta.name, region: regName },
    )
    : (eg.coalitionBroken || eg.supremeGod)
      ? t(
        'apotheosis.endgame.avatarDefeatedRepeatableHud',
        'Vanquished {name}! +250 Faith, +10% Influence in {region} (Total Avatars Defeated: {wins}).',
        { name: avatarMeta.name, region: regName, wins: eg.trialWins },
      )
      : t(
        'apotheosis.endgame.avatarDefeatedHud',
        'Vanquished {name}! +250 Faith, +10% Influence in {region} (Trial Victories: {wins}/3).',
        { name: avatarMeta.name, region: regName, wins: eg.trialWins },
      );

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
    coalitionShattered,
    message: msg,
  };
}

setEndgameDailyHook((entity, simMin) => evaluateEndgameCrisisState(entity, simMin, { dayStep: true }));
