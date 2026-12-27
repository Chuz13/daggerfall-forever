// @ts-check
// Stage 2: Cohesive faction-group encounter roller (level & climate scaled).

import { MOBILE_TYPES } from '../../characters/mobile/mobileTypes.js';
import { enemyDisplayName } from '../../characters/enemy/enemyBasics.js';
import { CLIMATE_BASES, sanitizeClimateBase } from '../../world/miniDungeons/miniDungeonBlueprint.js';
import { mwBestiaryMiniDungeonExtras } from '../mwBestiary/mwBestiarySpawns.js';

const CLIMATE_NAME_BY_BASE = Object.freeze({
  [CLIMATE_BASES.Desert]: 'Desert',
  [CLIMATE_BASES.Mountain]: 'Mountain',
  [CLIMATE_BASES.Temperate]: 'Temperate',
  [CLIMATE_BASES.Swamp]: 'Swamp',
});

const MOBILE_ALIAS = Object.freeze({
  Rat: MOBILE_TYPES.Rat,
  Imp: MOBILE_TYPES.Imp,
  Spriggan: MOBILE_TYPES.Spriggan,
  GiantBat: MOBILE_TYPES.GiantBat,
  GrizzlyBear: MOBILE_TYPES.GrizzlyBear,
  SabertoothTiger: MOBILE_TYPES.SabertoothTiger,
  Spider: MOBILE_TYPES.Spider,
  Orc: MOBILE_TYPES.Orc,
  Centaur: MOBILE_TYPES.Centaur,
  Werewolf: MOBILE_TYPES.Werewolf,
  Nymph: MOBILE_TYPES.Nymph,
  Slaughterfish: MOBILE_TYPES.Slaughterfish,
  OrcSergeant: MOBILE_TYPES.OrcSergeant,
  Harpy: MOBILE_TYPES.Harpy,
  Wereboar: MOBILE_TYPES.Wereboar,
  SkeletalWarrior: MOBILE_TYPES.SkeletalWarrior,
  Skeleton: MOBILE_TYPES.SkeletalWarrior,
  Giant: MOBILE_TYPES.Giant,
  Zombie: MOBILE_TYPES.Zombie,
  Ghost: MOBILE_TYPES.Ghost,
  Mummy: MOBILE_TYPES.Mummy,
  GiantScorpion: MOBILE_TYPES.GiantScorpion,
  OrcShaman: MOBILE_TYPES.OrcShaman,
  Gargoyle: MOBILE_TYPES.Gargoyle,
  Wraith: MOBILE_TYPES.Wraith,
  OrcWarlord: MOBILE_TYPES.OrcWarlord,
  FrostDaedra: MOBILE_TYPES.FrostDaedra,
  FireDaedra: MOBILE_TYPES.FireDaedra,
  Daedroth: MOBILE_TYPES.Daedroth,
  Vampire: MOBILE_TYPES.Vampire,
  DaedraSeducer: MOBILE_TYPES.DaedraSeducer,
  VampireAncient: MOBILE_TYPES.VampireAncient,
  DaedraLord: MOBILE_TYPES.DaedraLord,
  Lich: MOBILE_TYPES.Lich,
  AncientLich: MOBILE_TYPES.AncientLich,
  Dragonling: MOBILE_TYPES.Dragonling,
  Dragonling_Alternate: MOBILE_TYPES.Dragonling_Alternate,
  FireAtronach: MOBILE_TYPES.FireAtronach,
  IronAtronach: MOBILE_TYPES.IronAtronach,
  FleshAtronach: MOBILE_TYPES.FleshAtronach,
  IceAtronach: MOBILE_TYPES.IceAtronach,
  Dreugh: MOBILE_TYPES.Dreugh,
  Lamia: MOBILE_TYPES.Lamia,
  Mage: MOBILE_TYPES.Mage,
  Spellsword: MOBILE_TYPES.Spellsword,
  Battlemage: MOBILE_TYPES.Battlemage,
  Sorcerer: MOBILE_TYPES.Sorcerer,
  Healer: MOBILE_TYPES.Healer,
  Nightblade: MOBILE_TYPES.Nightblade,
  Bard: MOBILE_TYPES.Bard,
  Burglar: MOBILE_TYPES.Burglar,
  Rogue: MOBILE_TYPES.Rogue,
  Acrobat: MOBILE_TYPES.Acrobat,
  Thief: MOBILE_TYPES.Thief,
  Assassin: MOBILE_TYPES.Assassin,
  Monk: MOBILE_TYPES.Monk,
  Archer: MOBILE_TYPES.Archer,
  Ranger: MOBILE_TYPES.Ranger,
  Barbarian: MOBILE_TYPES.Barbarian,
  Warrior: MOBILE_TYPES.Warrior,
  Knight: MOBILE_TYPES.Knight,
});

export function resolveMobileType(nameOrId) {
  if (Number.isInteger(nameOrId) && nameOrId >= 0) return nameOrId;
  if (typeof nameOrId === 'string' && MOBILE_ALIAS[nameOrId] !== undefined) {
    return MOBILE_ALIAS[nameOrId];
  }
  return MOBILE_TYPES.Rogue;
}

function weightedPick(items, weightFn, rng) {
  let total = 0;
  for (const item of items) total += Math.max(0.1, weightFn(item));
  let r = rng() * total;
  for (const item of items) {
    r -= Math.max(0.1, weightFn(item));
    if (r <= 0) return item;
  }
  return items[items.length - 1];
}

function pickGroup(groups, lvl, climateName, forcedGroupId, rng) {
  const valid = groups.filter((g) => g && Array.isArray(g.pool) && g.pool.length > 0);
  if (valid.length === 0) return null;
  if (forcedGroupId) {
    const exact = valid.find((g) => String(g.id) === String(forcedGroupId));
    if (exact) return exact;
  }
  const byLevel = (g, useMax) => (Number(g.minLevel) || 1) <= lvl && (!useMax || g.maxLevel == null || lvl <= Number(g.maxLevel));
  const byClimate = (g) => !Array.isArray(g.climates) || g.climates.length === 0 || g.climates.includes(climateName);

  let eligible = valid.filter((g) => byLevel(g, true) && byClimate(g));
  if (eligible.length === 0) eligible = valid.filter((g) => byLevel(g, false) && byClimate(g));
  if (eligible.length === 0) eligible = valid.filter((g) => byLevel(g, false));
  if (eligible.length === 0) eligible = valid;

  return weightedPick(eligible, (g) => Number(g?.weight) || 1, rng);
}

function filterPoolEntries(poolRaw, lvl, climateName) {
  const byLevel = (e, useMax) => (Number(e?.minLevel) || 1) <= lvl && (!useMax || e.maxLevel == null || lvl <= Number(e.maxLevel));
  const byClimate = (e) => !Array.isArray(e?.climates) || e.climates.length === 0 || e.climates.includes(climateName);

  let pool = poolRaw.filter((e) => byLevel(e, true) && byClimate(e));
  if (pool.length === 0) pool = poolRaw.filter((e) => byLevel(e, false) && byClimate(e));
  if (pool.length === 0) pool = poolRaw.filter((e) => byLevel(e, false));
  return pool.length > 0 ? pool : poolRaw;
}

/**
 * Rolls whether a mini-location is hostile and builds a cohesive, level- and climate-scaled roster.
 * @param {any} bp
 * @param {{ enemyChance?: number, playerLevel?: number, climateBase?: number, forcedHostile?: boolean | null, forcedGroupId?: string | null, forcedLeader?: boolean, rng?: () => number }} [opts]
 * @returns {{ hostile: boolean, groupId: string | null, hasLeader: boolean, leaderName: string | null, roster: Array<{ mobileType: number, name: string, isLeader?: boolean }> }}
 */
export function rollMiniDungeonEncounter(bp, {
  enemyChance = 0.7,
  playerLevel = 1,
  climateBase = 300,
  forcedHostile = null,
  forcedGroupId = null,
  forcedLeader = false,
  rng = Math.random,
} = {}) {
  const groupsRaw = Array.isArray(bp?.encounters?.groups) ? bp.encounters.groups : [];
  const legacyPool = Array.isArray(bp?.encounters?.pool) ? bp.encounters.pool : [];
  const hasGroups = groupsRaw.some((g) => Array.isArray(g?.pool) && g.pool.length > 0);
  if (!hasGroups && legacyPool.length === 0) {
    return { hostile: false, groupId: null, hasLeader: false, leaderName: null, roster: [] };
  }

  const clampedChance = Math.max(0, Math.min(1, Number.isFinite(enemyChance) ? enemyChance : 0.7));
  const hostile = forcedHostile != null ? Boolean(forcedHostile) : (rng() < clampedChance);
  if (!hostile) {
    return { hostile: false, groupId: null, hasLeader: false, leaderName: null, roster: [] };
  }

  const lvl = Math.max(1, Math.trunc(Number(playerLevel) || 1));
  const safeClimate = sanitizeClimateBase(climateBase);
  const climateName = CLIMATE_NAME_BY_BASE[safeClimate] ?? 'Temperate';

  let groupId = null;
  let poolRaw = legacyPool;
  let countRange = bp?.encounters?.count;
  let leaderSpec = bp?.encounters?.leader ?? null;

  if (hasGroups) {
    const chosen = pickGroup(groupsRaw, lvl, climateName, forcedGroupId, rng);
    if (chosen) {
      groupId = chosen.id != null ? String(chosen.id) : null;
      poolRaw = chosen.pool;
      if (Array.isArray(chosen.count)) countRange = chosen.count;
      if (chosen.leader) leaderSpec = chosen.leader;
    }
  }

  if (!Array.isArray(poolRaw) || poolRaw.length === 0) {
    return { hostile: false, groupId: null, hasLeader: false, leaderName: null, roster: [] };
  }

  const extras = mwBestiaryMiniDungeonExtras(groupId, climateName, lvl);
  const minionExtras = extras.filter((e) => !e.isLeader);
  const leaderExtras = extras.filter((e) => e.isLeader && lvl >= (Number(e.minLevel) || 1));
  const mergedRaw = minionExtras.length ? [...poolRaw, ...minionExtras] : poolRaw;
  const pool = filterPoolEntries(mergedRaw, lvl, climateName);
  const range = Array.isArray(countRange) ? countRange : [1, 3];
  const minCount = Math.max(1, Math.trunc(Number(range[0]) || 1));
  const maxCount = Math.max(minCount, Math.trunc(Number(range[1]) || minCount));
  const count = minCount + Math.floor(rng() * (maxCount - minCount + 1));

  const entryWeight = (e) => {
    const base = Math.max(0.1, Number(e?.weight) || 1);
    const pref = Array.isArray(e?.preferredClimates) && e.preferredClimates.includes(climateName);
    return pref ? base * 2 : base;
  };

  /** @type {Array<{ mobileType: number, name: string, isLeader?: boolean }>} */
  const roster = [];
  for (let i = 0; i < count; i++) {
    const picked = weightedPick(pool, entryWeight, rng);
    const mobile = picked?.mobile ?? picked?.mobileType ?? 'Rogue';
    const mobileType = resolveMobileType(mobile);
    const name = typeof mobile === 'string' ? mobile : (picked?.name ?? enemyDisplayName(mobileType) ?? String(mobileType));
    roster.push({
      mobileType,
      name,
    });
  }

  let leaderSpawned = null;
  const hasBaseLeader = leaderSpec && leaderSpec.mobile && (forcedLeader || lvl >= (Number(leaderSpec.minLevel) || 1));
  if (hasBaseLeader || leaderExtras.length > 0) {
    const chance = forcedLeader ? 1 : Math.max(0, Math.min(1, Number(leaderSpec?.chance ?? 0.45)));
    if (rng() < chance || forcedLeader) {
      const useExtra = leaderExtras.length > 0 && (!hasBaseLeader || rng() < 0.35);
      if (useExtra) {
        const pickedLeader = weightedPick(leaderExtras, entryWeight, rng);
        const mType = resolveMobileType(pickedLeader.mobileType);
        leaderSpawned = {
          mobileType: mType,
          name: pickedLeader.name ?? enemyDisplayName(mType) ?? String(mType),
          isLeader: true,
        };
      } else {
        leaderSpawned = {
          mobileType: resolveMobileType(leaderSpec.mobile),
          name: String(leaderSpec.mobile),
          isLeader: true,
        };
      }
      if (roster.length > 0) roster[roster.length - 1] = leaderSpawned;
      else roster.push(leaderSpawned);
    }
  }

  return {
    hostile: true,
    groupId,
    hasLeader: Boolean(leaderSpawned),
    leaderName: leaderSpawned ? leaderSpawned.name : null,
    roster,
  };
}
