// @ts-check
/**
 * Apotheosis Phase 4.2 — Hostile Champion Hunts, Captured Champion Judgment & Allied Siege Reinforcement.
 *
 * Pure state, loot, and UI-model layer:
 * 1. Hostile Champion Hunts: Rival gods (status `'war'` or `'hostile'`, relation <= -60) dispatch a
 *    Divine Champion + Living-Tamriel-scaled Acolytes (`getLivingEncounterScale()` -> 1-2 / 3-4 / 6-8)
 *    during land fast-travel or wilderness roaming (strictly blocked for mortals, cities, and ocean/afloat).
 * 2. Captured Champion Judgment: Defeating a hostile Champion freezes them at 1 HP in the Revenant-style
 *    yield state, opening a 3-choice Judgment window (Execute [K], Spare [S], Convert [C] for 150 Faith).
 *    Execution drops a named trophy weapon + real offline relic spoils (offline-only, `!isOnline`).
 * 3. Allied God Champion Siege Reinforcement: Any `allied` deity dispatches its Champion as an allied
 *    defender during Sanctuary Siege battles and surfaces on Siege Preview cards.
 */

import { MOBILE_TYPES } from '../../characters/mobile/mobileTypes.js';
import { REGION_NAMES } from '../../formats/mapsTables.js';
import { getPref } from '../uiPrefs.js';
import { t, getLocalizedRegionName } from '../textManager.js';
import { getLivingEncounterScale, rollEncounterRange } from '../living/livingConfig.js';
import { revenantTrophy } from '../revenant/revenantTrophy.js';
import { rollOfflinePreApotheosisSpoils } from '../offlineRelicLoot.js';
import { sigilStone } from '../gate/gateSpoils.js';
import { starglass } from '../starfall/starglass.js';
import { createArtifact, getMagicItemTemplates } from '../loot/loot.js';
import { isAscendedGod, hasPortfolio } from './apotheosisLive.js';
import {
  addApotheosisFaith,
  spendApotheosisFaith,
  clearApotheosisApostasy,
  getApotheosisWorldHostilityMultiplier,
  recruitConvertedApotheosisChampion,
} from './apotheosisStage2.js';
import {
  PANTHEON_DEITIES,
  getPantheonDeity,
  ensurePantheonState,
  changeDeityRelation,
  shiftRegionInfluence,
  appendPantheonChronicle,
  getAlliedGodChampionBonus,
  emitCombatVictory4xWave,
} from './apotheosisStage3.js';
import { ensureCultState } from './apotheosisCult.js';

export const CHAMPION_CONVERT_FAITH_COST = 150;
export const CHAMPION_EXECUTE_FAITH_GAIN = 40;
export const CHAMPION_EXECUTE_INFLUENCE_GAIN = 2.0;
export const CHAMPION_EXECUTE_REL_DELTA = -15;
export const CHAMPION_SPARE_REL_DELTA = 20;
export const CHAMPION_SPARE_FAITH_GAIN = 25;
export const CHAMPION_SPARE_ORDER_FAITH_GAIN = 40;
export const CHAMPION_CONVERT_INFLUENCE_GAIN = 3.5;
export const CHAMPION_CONVERT_REL_DELTA = -25;
export const CHAMPION_YIELD_MS = 60000;
export const CHAMPION_YIELD_REACH = 60;

export const CHAMPION_HUNT_COOLDOWN_MINUTES_BY_HOSTILITY = Object.freeze({
  calm: 6 * 1440,
  normal: 4 * 1440,
  aggressive: Math.round(2.5 * 1440),
  relentless: Math.round(1.5 * 1440),
});

/**
 * Canonical ground-only Champion & Acolyte profiles for all 16 Pantheon deities.
 * Uses strictly verified ground MOBILE_TYPES matching `ALLIED_DEITY_CHAMPIONS`.
 */
export const DEITY_CHAMPION_PROFILES = Object.freeze({
  akatosh: Object.freeze({
    title: 'Dragon-Knight of Time',
    given: 'Aurelius',
    championMobile: MOBILE_TYPES.Knight,
    gender: 'male',
    acolyteMobiles: Object.freeze([MOBILE_TYPES.Knight, MOBILE_TYPES.Battlemage, MOBILE_TYPES.Spellsword]),
    portfolio: 'order',
    plea: 'Time itself fractures... Yet even an Hour-Knight must kneel when outmatched.',
  }),
  arkay: Object.freeze({
    title: 'Warden of the Cycle',
    given: 'Valerius',
    championMobile: MOBILE_TYPES.Spellsword,
    gender: 'male',
    acolyteMobiles: Object.freeze([MOBILE_TYPES.Spellsword, MOBILE_TYPES.Healer, MOBILE_TYPES.Mage]),
    portfolio: 'magic',
    plea: 'Life and death turn on Arkay’s wheel. What sentence do you pass, ascended one?',
  }),
  dibella: Object.freeze({
    title: 'Muse of Radiance',
    given: 'Seraphine',
    championMobile: MOBILE_TYPES.Bard,
    gender: 'female',
    acolyteMobiles: Object.freeze([MOBILE_TYPES.Bard, MOBILE_TYPES.Spellsword, MOBILE_TYPES.Healer]),
    portfolio: 'shadows',
    plea: 'Strike down beauty if you dare—or bend it to your own shrine.',
  }),
  julianos: Object.freeze({
    title: 'Arch-Scribe of Logic',
    given: 'Thaddeus',
    championMobile: MOBILE_TYPES.Mage,
    gender: 'male',
    acolyteMobiles: Object.freeze([MOBILE_TYPES.Mage, MOBILE_TYPES.Battlemage, MOBILE_TYPES.Sorcerer]),
    portfolio: 'magic',
    plea: 'The theorem ends in your favour. My mind is still useful to a god who listens.',
  }),
  kynareth: Object.freeze({
    title: 'Tempest-Ranger of the Sky',
    given: 'Sylvara',
    championMobile: MOBILE_TYPES.Ranger,
    gender: 'female',
    acolyteMobiles: Object.freeze([MOBILE_TYPES.Ranger, MOBILE_TYPES.Warrior, MOBILE_TYPES.Archer]),
    portfolio: 'war',
    plea: 'The gale breaks upon your shield. I yield to the storm that bested me.',
  }),
  mara: Object.freeze({
    title: 'Seraphic Templar of Mercy',
    given: 'Mirabelle',
    championMobile: MOBILE_TYPES.Healer,
    gender: 'female',
    acolyteMobiles: Object.freeze([MOBILE_TYPES.Healer, MOBILE_TYPES.Knight, MOBILE_TYPES.Monk]),
    portfolio: 'order',
    plea: 'If any spark of grace lives in your new divinity, stay your hand.',
  }),
  stendarr: Object.freeze({
    title: 'Crusader of Mercy',
    given: 'Garrick',
    championMobile: MOBILE_TYPES.Knight,
    gender: 'male',
    acolyteMobiles: Object.freeze([MOBILE_TYPES.Knight, MOBILE_TYPES.Warrior, MOBILE_TYPES.Healer]),
    portfolio: 'order',
    plea: 'My shield is shattered. Finish the crusade or test your own mercy.',
  }),
  zenithar: Object.freeze({
    title: 'Ironclad Arbiter of Toil',
    given: 'Torvald',
    championMobile: MOBILE_TYPES.Warrior,
    gender: 'male',
    acolyteMobiles: Object.freeze([MOBILE_TYPES.Warrior, MOBILE_TYPES.Knight, MOBILE_TYPES.Barbarian]),
    portfolio: 'order',
    plea: 'A debt paid in blood or service—name your price, new god.',
  }),
  mehrunes_dagon: Object.freeze({
    title: 'Dremora Scourge of Destruction',
    given: 'Krazak',
    championMobile: MOBILE_TYPES.FireDaedra,
    gender: 'male',
    acolyteMobiles: Object.freeze([MOBILE_TYPES.FireDaedra, MOBILE_TYPES.Daedroth, MOBILE_TYPES.FireAtronach]),
    portfolio: 'war',
    plea: 'Ruin recognizes ruin! Claim my blade, or burn my essence for your altar!',
  }),
  molag_bal: Object.freeze({
    title: 'Harvester of Coldharbour',
    given: 'Vaelkor',
    championMobile: MOBILE_TYPES.DaedraLord,
    gender: 'male',
    acolyteMobiles: Object.freeze([MOBILE_TYPES.DaedraLord, MOBILE_TYPES.Daedroth, MOBILE_TYPES.FrostDaedra]),
    portfolio: 'war',
    plea: 'You have broken my grip. Domination bows only to greater domination.',
  }),
  boethiah: Object.freeze({
    title: 'Blade of Plots',
    given: 'Vespera',
    championMobile: MOBILE_TYPES.Assassin,
    gender: 'female',
    acolyteMobiles: Object.freeze([MOBILE_TYPES.Assassin, MOBILE_TYPES.Nightblade, MOBILE_TYPES.Rogue]),
    portfolio: 'shadows',
    plea: 'Strength proves the right to rule. Command me, or take the steel from my ribs.',
  }),
  mephala: Object.freeze({
    title: 'Webspinner Seducer',
    given: 'Lyrisse',
    championMobile: MOBILE_TYPES.DaedraSeducer,
    gender: 'female',
    acolyteMobiles: Object.freeze([MOBILE_TYPES.DaedraSeducer, MOBILE_TYPES.Assassin, MOBILE_TYPES.Nightblade]),
    portfolio: 'shadows',
    plea: 'Even the tightest web can be re-spun around a new patron...',
  }),
  nocturnal: Object.freeze({
    title: 'Nightingale Shadow-Wraith',
    given: 'Nyxia',
    championMobile: MOBILE_TYPES.Nightblade,
    gender: 'female',
    acolyteMobiles: Object.freeze([MOBILE_TYPES.Nightblade, MOBILE_TYPES.Thief, MOBILE_TYPES.Assassin]),
    portfolio: 'shadows',
    plea: 'The shadows turn from me. Strike, release, or bind me to your twilight.',
  }),
  hermaeus_mora: Object.freeze({
    title: 'Seeker of Apocrypha',
    given: 'Xarxes',
    championMobile: MOBILE_TYPES.Sorcerer,
    gender: 'male',
    acolyteMobiles: Object.freeze([MOBILE_TYPES.Sorcerer, MOBILE_TYPES.Mage, MOBILE_TYPES.IceAtronach]),
    portfolio: 'magic',
    plea: 'An unforeseen variable... My forbidden lore is yours if you bind me.',
  }),
  azura: Object.freeze({
    title: 'Starlight Dawn-Guard',
    given: 'Seryna',
    championMobile: MOBILE_TYPES.Battlemage,
    gender: 'female',
    acolyteMobiles: Object.freeze([MOBILE_TYPES.Battlemage, MOBILE_TYPES.Spellsword, MOBILE_TYPES.FireAtronach]),
    portfolio: 'magic',
    plea: 'Twilight dims my starlight. Choose swiftly before the dawn fades.',
  }),
  sheogorath: Object.freeze({
    title: 'Golden Jester of Mania',
    given: 'Fimmion',
    championMobile: MOBILE_TYPES.Daedroth,
    gender: 'male',
    acolyteMobiles: Object.freeze([MOBILE_TYPES.Daedroth, MOBILE_TYPES.DaedraSeducer, MOBILE_TYPES.FireAtronach]),
    portfolio: 'magic',
    plea: 'Oh, splendid! Off with my head, let me skip away, or give me a shiny new hat!',
  }),
});

let _huntSeq = 1;

function dayFromMinutes(nowMinutes = 0) {
  return Math.max(0, Math.floor((Number(nowMinutes) || 0) / 1440));
}

function getProfileForDeity(godId) {
  return DEITY_CHAMPION_PROFILES[godId] ?? DEITY_CHAMPION_PROFILES.mehrunes_dagon;
}

/** Returns the cooldown in game minutes between Hostile Champion Hunts for the active world hostility setting. */
export function getChampionHuntCooldownMinutes(entity = null) {
  const mode = String(getPref('apotheosisWorldHostility') ?? 'normal');
  const base = CHAMPION_HUNT_COOLDOWN_MINUTES_BY_HOSTILITY[mode] ?? CHAMPION_HUNT_COOLDOWN_MINUTES_BY_HOSTILITY.normal;
  const eg = entity?.apotheosis?.endgame;
  if (eg?.totalWarActive) return Math.round(base * 0.55);
  if (eg?.coalitionActive) return Math.round(base * 0.70);
  return base;
}

/**
 * Returns the Acolyte escort count for a Hostile Champion Hunt, scaling directly with
 * Living Tamriel's `encounterScale` (`LOW=1` -> 1-2, `MID=2` -> 3-4, `HIGH=4` -> 6-8).
 */
export function getChampionHuntAcolyteCount(scale = null, rng = Math.random) {
  const s = scale != null && Number.isFinite(Number(scale))
    ? Number(scale)
    : getLivingEncounterScale();
  if (s >= 4) return rollEncounterRange(6, 8, rng);
  if (s >= 2) return rollEncounterRange(3, 4, rng);
  return rollEncounterRange(1, 2, rng);
}

/**
 * Picks a Pantheon deity to dispatch a Hostile Champion Hunt.
 * Prioritizes `'war'` deities; falls back to `'hostile'` (or `relation <= -60`).
 */
export function pickHuntingDeity(entity, { rng = Math.random } = {}) {
  if (!isAscendedGod(entity)) return null;
  const deities = entity?.apotheosis?.pantheon?.deities;
  if (!deities || typeof deities !== 'object') return null;

  const warPool = [];
  const hostilePool = [];
  for (const d of PANTHEON_DEITIES) {
    const entry = deities[d.id];
    if (!entry || entry.status === 'allied') continue;
    const rel = Number(entry.relation) || 0;
    if (entry.status === 'war') {
      warPool.push({ deity: d, entry, relation: rel });
    } else if (entry.status === 'hostile' || rel <= -60) {
      hostilePool.push({ deity: d, entry, relation: rel });
    }
  }

  const pool = warPool.length > 0 ? warPool : hostilePool;
  if (pool.length === 0) return null;
  const idx = Math.min(pool.length - 1, Math.floor((typeof rng === 'function' ? rng() : Math.random()) * pool.length));
  return pool[idx];
}

/** Returns current Champion Hunt status & Judgment tally for UI and QA console inspection. */
export function getChampionHuntStatus(entity, nowMinutes = 0) {
  const cult = ensureCultState(entity);
  const now = Number(nowMinutes) || 0;
  const cooldownMinutes = getChampionHuntCooldownMinutes(entity);
  const last = cult?.lastChampionHuntMinutes;
  const cooldownRemainingMinutes = last != null && Number.isFinite(Number(last))
    ? Math.max(0, cooldownMinutes - Math.max(0, now - Number(last)))
    : 0;

  const deities = entity?.apotheosis?.pantheon?.deities ?? {};
  const eligible = [];
  for (const d of PANTHEON_DEITIES) {
    const entry = deities[d.id];
    if (!entry || entry.status === 'allied') continue;
    const rel = Number(entry.relation) || 0;
    if (entry.status === 'war' || entry.status === 'hostile' || rel <= -60) {
      eligible.push({ id: d.id, name: d.name, status: entry.status, relation: rel });
    }
  }

  const scale = getLivingEncounterScale();
  const acolyteRange = scale >= 4 ? [6, 8] : scale >= 2 ? [3, 4] : [1, 2];
  const judged = cult?.championsJudged ?? { executed: 0, spared: 0, converted: 0 };

  return {
    ascended: isAscendedGod(entity),
    hostilityMode: String(getPref('apotheosisWorldHostility') ?? 'normal'),
    cooldownMinutes,
    lastChampionHuntMinutes: last ?? null,
    cooldownRemainingMinutes,
    encounterScale: scale,
    acolyteRange,
    eligibleDeities: eligible,
    judged: {
      executed: Number(judged.executed) || 0,
      spared: Number(judged.spared) || 0,
      converted: Number(judged.converted) || 0,
    },
  };
}

/**
 * Evaluates whether a Hostile Champion Hunt should trigger right now.
 * Strictly blocked for mortals, ocean/afloat travel, and inside cities, as well as during cooldown.
 */
export function shouldTriggerChampionHunt(
  entity,
  regionIndex,
  nowMinutes = 0,
  { isOcean = false, isAfloat = false, inCity = false, isFastTravel = false, rng = Math.random } = {},
) {
  if (!isAscendedGod(entity)) return { trigger: false, reason: 'mortal' };
  if (isOcean || isAfloat) return { trigger: false, reason: 'ocean' };
  if (inCity) return { trigger: false, reason: 'city' };

  const cult = ensureCultState(entity);
  const now = Number(nowMinutes) || 0;
  const cooldownMin = getChampionHuntCooldownMinutes(entity);
  if (cult?.lastChampionHuntMinutes != null && Number.isFinite(Number(cult.lastChampionHuntMinutes))) {
    const elapsed = now - Number(cult.lastChampionHuntMinutes);
    if (elapsed < cooldownMin) {
      return { trigger: false, reason: 'cooldown', remainingMinutes: cooldownMin - Math.max(0, elapsed) };
    }
  }

  const picked = pickHuntingDeity(entity, { rng });
  if (!picked) return { trigger: false, reason: 'no_hostile_deity' };

  const baseChance = isFastTravel
    ? (picked.entry.status === 'war' ? 0.35 : 0.22)
    : (picked.entry.status === 'war' ? 0.12 : 0.07);
  const mult = getApotheosisWorldHostilityMultiplier();
  const chance = Math.max(0.05, Math.min(0.65, baseChance * (0.75 + 0.25 * mult)));
  const roll = typeof rng === 'function' ? rng() : Math.random();
  if (roll >= chance) return { trigger: false, reason: 'roll_miss', chance };

  return {
    trigger: true,
    reason: 'triggered',
    regionIndex: Number.isInteger(regionIndex) ? regionIndex : (entity?.currentRegionIndex ?? 17),
    godId: picked.deity.id,
    deityName: picked.deity.name,
    status: picked.entry.status,
    relation: picked.relation,
  };
}

/** Records that a Hostile Champion Hunt occurred at `nowMinutes`. */
export function markChampionHuntTriggered(entity, nowMinutes = 0) {
  const cult = ensureCultState(entity);
  if (!cult) return false;
  cult.lastChampionHuntMinutes = Math.trunc(Number(nowMinutes) || 0);
  return true;
}

/** Clears the Hostile Champion Hunt cooldown (for QA console testing). */
export function clearChampionHuntCooldown(entity) {
  const cult = ensureCultState(entity);
  if (!cult) return false;
  cult.lastChampionHuntMinutes = null;
  return true;
}

/**
 * Builds the Champion + Acolytes spawn blueprint for a Hostile Champion Hunt.
 * Uses strictly verified ground `MOBILE_TYPES` and `getChampionHuntAcolyteCount`.
 */
export function buildChampionHuntSquad(
  entity,
  { godId = null, playerLevel = null, encounterScale = null, rng = Math.random } = {},
) {
  const rand = typeof rng === 'function' ? rng : Math.random;
  let resolvedDeity = godId ? getPantheonDeity(godId) : null;
  if (!resolvedDeity) {
    const picked = pickHuntingDeity(entity, { rng: rand });
    resolvedDeity = picked?.deity ?? getPantheonDeity('mehrunes_dagon') ?? PANTHEON_DEITIES[0];
  }
  const profile = getProfileForDeity(resolvedDeity.id);
  const lv = Math.max(12, Math.trunc(Number(playerLevel ?? entity?.level ?? 20) || 20));
  const seq = _huntSeq++;
  const champId = `apohunt_${resolvedDeity.id}_${seq}`;
  const acolyteCount = getChampionHuntAcolyteCount(encounterScale, rand);
  const acolytes = [];
  for (let i = 0; i < acolyteCount; i++) {
    const mIdx = Math.min(profile.acolyteMobiles.length - 1, Math.floor(rand() * profile.acolyteMobiles.length));
    acolytes.push({
      mobile: profile.acolyteMobiles[mIdx],
      gender: i % 2 === 0 ? profile.gender : (profile.gender === 'male' ? 'female' : 'male'),
      portfolio: profile.portfolio,
      level: Math.max(8, lv - 2),
    });
  }

  return {
    godId: resolvedDeity.id,
    deityName: resolvedDeity.name,
    profile,
    champion: {
      id: champId,
      godId: resolvedDeity.id,
      deityName: resolvedDeity.name,
      given: profile.given,
      title: profile.title,
      name: `${profile.title} (${resolvedDeity.name})`,
      mobile: profile.championMobile,
      gender: profile.gender,
      portfolio: profile.portfolio,
      plea: profile.plea,
      rank: 3,
      dread: 2,
      level: lv + 3,
    },
    acolytes,
  };
}

/**
 * Rolls Execution loot for a captured Champion:
 * - Always mints a named trophy weapon (`revenantTrophy`).
 * - When `!isOnline`, also rolls real offline relic spoils (`rollOfflinePreApotheosisSpoils`,
 *   with guaranteed `sigilStone`/`starglass` fallback + rare 15% unowned canonical Daedric Artifact).
 */
export function rollChampionExecutionLoot(
  playerEntity,
  champMeta,
  { isOnline = false, rolls = Math.random, magicTemplates = null } = {},
) {
  const rand = typeof rolls === 'function' ? rolls : Math.random;
  const level = Math.max(15, Math.trunc(Number(champMeta?.level ?? playerEntity?.level ?? 20) || 20));
  const trophy = revenantTrophy(
    {
      id: champMeta?.id ?? `apohunt_${Date.now()}`,
      given: champMeta?.given ?? 'Champion',
      name: champMeta?.name ?? 'Divine Champion',
      mobileType: champMeta?.mobile ?? MOBILE_TYPES.Knight,
      rank: champMeta?.rank ?? 3,
      dread: champMeta?.dread ?? 2,
    },
    { entity: playerEntity, level, rolls: rand },
  );

  const spoils = [];
  if (!isOnline) {
    try {
      const rolled = rollOfflinePreApotheosisSpoils(
        {
          source: 'foe',
          level,
          mobileType: champMeta?.mobile ?? MOBILE_TYPES.Knight,
          titled: true,
          boss: true,
          eliteDungeon: true,
          entity: playerEntity,
        },
        rand,
      );
      if (Array.isArray(rolled) && rolled.length > 0) {
        spoils.push(...rolled);
      }
    } catch { /* ignore if offline loot tables unavailable in minimal unit test */ }

    if (spoils.length === 0) {
      spoils.push(rand() < 0.5 ? sigilStone() : starglass(1));
    }

    // Rare (15%) bonus roll for an unowned canonical Daedric Artifact in offline single-player mode.
    if (rand() < 0.15) {
      try {
        const templates = magicTemplates ?? getMagicItemTemplates?.();
        if (templates) {
          const ownedIdx = new Set();
          for (const it of (playerEntity?.items ?? [])) {
            if (it?.artifact && Number.isInteger(it.artifactIndexBitfield)) {
              ownedIdx.add(it.artifactIndexBitfield >> 1);
            }
          }
          for (const sIdx of (playerEntity?.apotheosis?.sacrificedArtifacts ?? [])) {
            if (Number.isInteger(sIdx)) ownedIdx.add(sIdx);
          }
          const candidates = [];
          for (let i = 0; i < 23; i++) {
            if (!ownedIdx.has(i)) candidates.push(i);
          }
          if (candidates.length > 0) {
            const pick = candidates[Math.min(candidates.length - 1, Math.floor(rand() * candidates.length))];
            const art = createArtifact(templates, pick, { gender: playerEntity?.gender ?? 'male' });
            if (art) spoils.push(art);
          }
        }
      } catch { /* ignore when magic templates are not loaded */ }
    }
  }

  if (trophy && typeof trophy === 'object') trophy.isIdentified = true;
  for (const it of spoils) {
    if (it && typeof it === 'object') it.isIdentified = true;
  }

  return { trophy, spoils };
}

/**
 * Freezes a defeated Hostile Champion into the kneeling Revenant-style yield state
 * and pre-rolls its Execution trophy + offline relic spoils.
 */
export function beginApotheosisChampionYield(
  playerEntity,
  foe,
  { now = Date.now(), isOnline = false, rolls = Math.random } = {},
) {
  const meta = foe?.entity?.apotheosisEnemyChampion;
  if (!meta || foe.yielded || foe.executing || foe.sparing || foe.dead) return null;

  foe.entity.health = 1;
  foe.dead = false;
  if (foe.ai) foe.ai.isHostile = false;
  foe.swing = null;
  foe.casting = null;
  foe.yielded = { at: now, apotheosisChampion: true };

  const { trophy, spoils } = rollChampionExecutionLoot(playerEntity, meta, { isOnline, rolls });
  foe.trophy = trophy ?? null;
  foe.championSpoils = spoils ?? [];
  return { meta, trophy: foe.trophy, spoils: foe.championSpoils };
}

/**
 * Builds the 3-choice Judgment UI model compatible with `src/ui/revenant/revenantFateView.js`.
 * @param {any} playerEntity
 * @param {any} foe
 * @param {{ choose?: ((id: string) => void) | null }} [opts]
 */
export function buildChampionJudgmentModel(playerEntity, foe, { choose = null } = {}) {
  const meta = foe?.entity?.apotheosisEnemyChampion;
  if (!meta) return null;

  const trophy = foe.trophy ?? null;
  const spoils = Array.isArray(foe.championSpoils) ? foe.championSpoils : [];
  const spoilsNames = spoils.map((it) => it?.name || it?.shortName).filter(Boolean);
  const faith = Number(playerEntity?.apotheosis?.faith ?? 0) || 0;
  const isOrder = hasPortfolio(playerEntity, 'order');
  const spareFaith = isOrder ? CHAMPION_SPARE_ORDER_FAITH_GAIN : CHAMPION_SPARE_FAITH_GAIN;

  const killDetailParts = [];
  if (trophy) killDetailParts.push(`${trophy.name}`);
  if (spoilsNames.length > 0) killDetailParts.push(`+${spoilsNames.length} relic (${spoilsNames.slice(0, 2).join(', ')})`);
  killDetailParts.push(`+${CHAMPION_EXECUTE_FAITH_GAIN} Faith, +${CHAMPION_EXECUTE_INFLUENCE_GAIN}% Inf, ${CHAMPION_EXECUTE_REL_DELTA} ${meta.deityName} Rep`);

  return {
    kind: 'fate',
    id: meta.id,
    name: meta.name,
    given: meta.given,
    rank: meta.rank ?? 3,
    sub: t('apotheosis.judge.sub', 'Captured Champion of {god} · {title}', {
      god: meta.deityName,
      title: meta.title,
    }),
    mood: t('apotheosis.judge.mood', 'Defeated · Kneeling for Judgment'),
    blurb: t('apotheosis.judge.blurb', 'Domain: {portfolio}', {
      portfolio: String(meta.portfolio ?? 'war').toUpperCase(),
    }),
    plea: { speech: meta.plea, body: null },
    portrait: null,
    trophy,
    spoilsSummary: spoilsNames.length > 0 ? spoilsNames.join(', ') : null,
    options: [
      {
        id: 'kill',
        key: 'K',
        label: t('apotheosis.judge.btnExecute', 'Execute'),
        verb: t('apotheosis.judge.verbExecute', 'Execute'),
        tone: 'warn',
        title: t('apotheosis.judge.titleExecute', 'Execute {given}', { given: meta.given }),
        detail: killDetailParts.join(' · '),
        confirm: t('apotheosis.judge.confirmExecute', 'Execute {name}? Claim their trophy and spoils.', {
          name: meta.name,
        }),
        disabled: false,
      },
      {
        id: 'spare',
        key: 'S',
        label: t('apotheosis.judge.btnSpare', 'Spare'),
        verb: t('apotheosis.judge.verbSpare', 'Spare'),
        tone: 'primary',
        title: t('apotheosis.judge.titleSpare', 'Spare {given}', { given: meta.given }),
        detail: isOrder
          ? t('apotheosis.judge.detailSpareOrder', '+{rep} {god} Rep · +{faith} Faith & Cleanse 1 Apostasy', {
            rep: CHAMPION_SPARE_REL_DELTA,
            god: meta.deityName,
            faith: spareFaith,
          })
          : t('apotheosis.judge.detailSpare', '+{rep} {god} Rep · +{faith} Faith', {
            rep: CHAMPION_SPARE_REL_DELTA,
            god: meta.deityName,
            faith: spareFaith,
          }),
        confirm: t('apotheosis.judge.confirmSpare', 'Release {name} in mercy and improve standing with {god}?', {
          name: meta.name,
          god: meta.deityName,
        }),
        disabled: false,
      },
      {
        id: 'convert',
        key: 'C',
        label: t('apotheosis.judge.btnConvert', 'Convert ({cost}F)', { cost: CHAMPION_CONVERT_FAITH_COST }),
        verb: t('apotheosis.judge.verbConvert', 'Convert'),
        tone: 'convert',
        title: t('apotheosis.judge.titleConvert', 'Convert {given}', { given: meta.given }),
        detail: faith < CHAMPION_CONVERT_FAITH_COST
          ? t('apotheosis.judge.detailConvertNeedFaith', 'Requires {need} Faith (have {have})', {
            need: CHAMPION_CONVERT_FAITH_COST,
            have: Math.floor(faith),
          })
          : t('apotheosis.judge.detailConvert', 'Costs {cost} Faith · Joins your Champion Party for 24h · +{inf}% Inf · {rep} {god} Rep', {
            cost: CHAMPION_CONVERT_FAITH_COST,
            inf: CHAMPION_CONVERT_INFLUENCE_GAIN,
            rep: CHAMPION_CONVERT_REL_DELTA,
            god: meta.deityName,
          }),
        confirm: t('apotheosis.judge.confirmConvert', 'Spend {cost} Faith to bind {name} to your Portfolio for 24h?', {
          cost: CHAMPION_CONVERT_FAITH_COST,
          name: meta.name,
        }),
        disabled: faith < CHAMPION_CONVERT_FAITH_COST,
      },
    ],
    choose: (id) => choose?.(id),
    live: () => !!foe.yielded && !foe.dead,
  };
}

/**
 * Resolves the player's Judgment (`'kill' | 'spare' | 'convert'`) on a captured Champion.
 * Idempotent: guarded against double execution via `foe._apotheosisJudged`.
 */
export function resolveChampionJudgment(
  playerEntity,
  foe,
  choice,
  { nowMinutes = 0, regionIndex = null } = {},
) {
  const meta = foe?.entity?.apotheosisEnemyChampion;
  if (!meta) return { ok: false, reason: 'not_apotheosis_champion' };
  if (foe._apotheosisJudged) return { ok: false, reason: 'already_judged' };

  const act = String(choice ?? '').toLowerCase();
  if (!['kill', 'spare', 'convert'].includes(act)) {
    return { ok: false, reason: 'invalid_choice' };
  }

  const now = Number(nowMinutes) || 0;
  const reg = Number.isInteger(regionIndex)
    ? regionIndex
    : (Number.isInteger(meta.regionIndex) ? meta.regionIndex : (playerEntity?.currentRegionIndex ?? 17));
  const regName = getLocalizedRegionName(reg, (i) => REGION_NAMES[i] ?? `Region ${i}`);
  const day = dayFromMinutes(now);

  if (act === 'convert') {
    const curFaith = Number(playerEntity?.apotheosis?.faith ?? 0) || 0;
    if (curFaith < CHAMPION_CONVERT_FAITH_COST) {
      return {
        ok: false,
        reason: 'not_enough_faith',
        message: t('apotheosis.cult.err.needFaith', 'Not enough Faith (need {need}, have {have}).', {
          need: CHAMPION_CONVERT_FAITH_COST,
          have: Math.floor(curFaith),
        }),
      };
    }
  }

  foe._apotheosisJudged = act;
  const p = ensurePantheonState(playerEntity, { nowMinutes: now });
  const cult = ensureCultState(playerEntity);
  if (!cult.championsJudged || typeof cult.championsJudged !== 'object') {
    cult.championsJudged = { executed: 0, spared: 0, converted: 0 };
  }
  if (p?.deities?.[meta.godId]) {
    p.deities[meta.godId].championsDefeated = (Number(p.deities[meta.godId].championsDefeated) || 0) + 1;
  }

  if (act === 'kill') {
    cult.championsJudged.executed = (Number(cult.championsJudged.executed) || 0) + 1;
    const faithRes = addApotheosisFaith(playerEntity, CHAMPION_EXECUTE_FAITH_GAIN, {
      reason: 'champion_execute',
      nowMinutes: now,
      force: true,
    });
    shiftRegionInfluence(playerEntity, reg, 'player', CHAMPION_EXECUTE_INFLUENCE_GAIN);
    emitCombatVictory4xWave(playerEntity, { amount: 5, regionCount: 4 });
    changeDeityRelation(playerEntity, meta.godId, CHAMPION_EXECUTE_REL_DELTA, {
      nowMinutes: now,
      reason: 'champion_execute',
    });
    const drops = [
      ...(foe.trophy ? [foe.trophy] : []),
      ...(Array.isArray(foe.championSpoils) ? foe.championSpoils : []),
    ];
    foe.trophy = null;
    foe.championSpoils = [];
    const msg = t(
      'apotheosis.judge.executedMsg',
      'Executed {name}! +{faith} Faith, +{inf}% Influence in {region}.',
      {
        name: meta.name,
        faith: faithRes?.requested ?? CHAMPION_EXECUTE_FAITH_GAIN,
        inf: CHAMPION_EXECUTE_INFLUENCE_GAIN,
        region: regName,
      },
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
      choice: 'kill',
      drops,
      faithDelta: faithRes?.requested ?? CHAMPION_EXECUTE_FAITH_GAIN,
      influenceDelta: CHAMPION_EXECUTE_INFLUENCE_GAIN,
      relDelta: CHAMPION_EXECUTE_REL_DELTA,
      message: msg,
    };
  }

  if (act === 'spare') {
    cult.championsJudged.spared = (Number(cult.championsJudged.spared) || 0) + 1;
    const isOrder = hasPortfolio(playerEntity, 'order');
    const faithGain = isOrder ? CHAMPION_SPARE_ORDER_FAITH_GAIN : CHAMPION_SPARE_FAITH_GAIN;
    addApotheosisFaith(playerEntity, faithGain, {
      reason: 'champion_spare',
      nowMinutes: now,
      force: true,
    });
    const apostasyCleared = isOrder ? clearApotheosisApostasy(playerEntity, 1) : 0;
    changeDeityRelation(playerEntity, meta.godId, CHAMPION_SPARE_REL_DELTA, {
      nowMinutes: now,
      reason: 'champion_spare',
    });
    emitCombatVictory4xWave(playerEntity, { amount: 5, regionCount: 4 });
    const msg = apostasyCleared > 0
      ? t(
        'apotheosis.judge.sparedOrderMsg',
        'Spared {name} in Order’s name: +{rep} {god} Rep, +{faith} Faith, cleansed 1 Apostasy.',
        { name: meta.name, rep: CHAMPION_SPARE_REL_DELTA, god: meta.deityName, faith: faithGain },
      )
      : t(
        'apotheosis.judge.sparedMsg',
        'Spared {name}: +{rep} {god} Rep, +{faith} Faith.',
        { name: meta.name, rep: CHAMPION_SPARE_REL_DELTA, god: meta.deityName, faith: faithGain },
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
      choice: 'spare',
      faithDelta: faithGain,
      relDelta: CHAMPION_SPARE_REL_DELTA,
      apostasyCleared,
      message: msg,
    };
  }

  // act === 'convert'
  cult.championsJudged.converted = (Number(cult.championsJudged.converted) || 0) + 1;
  spendApotheosisFaith(playerEntity, CHAMPION_CONVERT_FAITH_COST, { reason: 'champion_convert' });
  const champion = recruitConvertedApotheosisChampion(playerEntity, {
    godId: meta.godId,
    deityName: meta.deityName,
    title: meta.title,
    mobile: meta.mobile,
    gender: meta.gender,
    nowMinutes: now,
  });
  shiftRegionInfluence(playerEntity, reg, 'player', CHAMPION_CONVERT_INFLUENCE_GAIN);
  emitCombatVictory4xWave(playerEntity, { amount: 5, regionCount: 4 });
  changeDeityRelation(playerEntity, meta.godId, CHAMPION_CONVERT_REL_DELTA, {
    nowMinutes: now,
    reason: 'champion_convert',
  });
  const msg = t(
    'apotheosis.judge.convertedMsg',
    'Converted {name} (-{cost} Faith)! They now fight beside you for 24h (+{inf}% Influence in {region}).',
    {
      name: meta.name,
      cost: CHAMPION_CONVERT_FAITH_COST,
      inf: CHAMPION_CONVERT_INFLUENCE_GAIN,
      region: regName,
    },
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
    choice: 'convert',
    champion,
    faithDelta: -CHAMPION_CONVERT_FAITH_COST,
    influenceDelta: CHAMPION_CONVERT_INFLUENCE_GAIN,
    relDelta: CHAMPION_CONVERT_REL_DELTA,
    message: msg,
  };
}

/**
 * Returns the Allied God Champion siege reinforcement spec if the player has any `'allied'` deity,
 * or `null` otherwise. Shared by `getCultSiegePreview` and `apotheosisCultHost.spawnSiegeBattle`.
 */
export function getAlliedSiegeChampionSpec(entity) {
  const bonus = getAlliedGodChampionBonus(entity);
  if (!bonus) return null;
  const profile = DEITY_CHAMPION_PROFILES[bonus.deityId] ?? null;
  return {
    deityId: bonus.deityId,
    deityName: bonus.deityName,
    relation: bonus.relation,
    title: bonus.title,
    mobile: bonus.mobile,
    gender: bonus.gender || 'male',
    portfolio: profile?.portfolio ?? 'order',
  };
}
