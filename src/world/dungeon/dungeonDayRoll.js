// @ts-check
// Wave 6A (offline adaptation of upstream #1897): deterministic epoch-based rerolls for outer-Tamriel lairs.
// Every lair past the Iliac Bay keeps its map pixel and mapId, while its kind, dungeon type, size (including rare
// 'huge'), block layout, name, and treasure pile richness reroll deterministically on each game-calendar epoch.
import { LOCATION_TYPES, DUNGEON_TYPES } from '../../formats/mapsFile.js';
import { pickWeighted } from '../../systems/livingWorld/seed.js';
import { getPref } from '../../systems/uiPrefs.js';
import { hash32 } from '../spawnedDungeons.js';
import { LAIR_LANE } from '../tamrielCountry.js';

/** Wave 6A (upstream #1897): the rare huge size rolled for outer-Tamriel lairs. */
export const HUGE_DAY_SIZE = 'huge';

/** A lair's cell index read back from its map id; null for any other id. */
export function lairCellOfId(id) {
  const v = Number(id) >>> 0;
  if (((v >>> 20) & 0xfff) !== LAIR_LANE || (v & 0x80000) === 0) return null;
  return v & 0x7ffff;
}

/** @typedef {{ kind: number, dungeonType: number, size: string, richness: string, layoutSeed: number, nameSeed: number }} LairDayRoll */
/** @typedef {{ day: number, roll: ?LairDayRoll }} DayRollEntry */
/** @typedef {{ kinds: Record<string, number>, dungeonTypes: Record<string, Record<string, number>>, sizes: Record<string, number>, richness: Record<string, number> }} DayOdds */

/** Pref key for `feat:dff-outer-dungeon-rerolls`. */
export const OUTER_DUNGEON_REROLL_PREF = 'dffOuterDungeonRerolls';
/** Allowed rotation period values (in-game days, or 'off'). */
export const OUTER_DUNGEON_REROLL_VALUES = Object.freeze(['off', '1', '7', '14', '30']);
/** Salt for offline deterministic lair epoch rolls. */
export const LAIR_DAY_ROLL_SALT = 0x7a4d2c91;

/** All sizes a rolled outer-Tamriel lair can take. */
export const DAY_ROLL_SIZES = Object.freeze(['small', 'medium', 'full', HUGE_DAY_SIZE]);
/** Loot pile richness levels, least to richest. */
export const DAY_RICHNESS = Object.freeze(['poor', 'normal', 'rich']);

const SEED_SPAN = 2 ** 32;
const MINUTES_PER_DAY = 1440;

const byDungeonType = (/** @type {number[]} */ counts) =>
  Object.freeze(Object.fromEntries(counts.map((count, dungeonType) => [dungeonType, count])));

/** The Iliac Bay's mix of lair kinds and dungeon types, counted over MAPS.BSA (main story excluded). */
export const BAY_LAIR_MIX = Object.freeze({
  [LOCATION_TYPES.DungeonLabyrinth]: byDungeonType([
    110, 75, 71, 74, 104, 163, 154, 98, 102, 80, 57, 104, 65, 68, 21, 50, 41, 52,
  ]),
  [LOCATION_TYPES.DungeonKeep]: byDungeonType([63, 62, 37, 38, 59, 85, 64, 54, 53, 54, 25, 72, 35, 47, 9, 39, 20, 27]),
  [LOCATION_TYPES.DungeonRuin]: byDungeonType([
    98, 68, 47, 49, 73, 139, 148, 40, 66, 54, 21, 89, 44, 48, 19, 38, 35, 36,
  ]),
  [LOCATION_TYPES.Graveyard]: Object.freeze({ [DUNGEON_TYPES.Cemetery]: 774 }),
});

/** Default odds: Bay mix of kinds/types, 1-in-25 huge size (1:2:1 for small:medium:full), equal poor/rich share. */
export const DEFAULT_DAY_ODDS = Object.freeze({
  kinds: Object.freeze({
    [LOCATION_TYPES.DungeonLabyrinth]: 1538,
    [LOCATION_TYPES.DungeonKeep]: 850,
    [LOCATION_TYPES.DungeonRuin]: 1179,
    [LOCATION_TYPES.Graveyard]: 774,
  }),
  dungeonTypes: BAY_LAIR_MIX,
  sizes: Object.freeze({ small: 6, medium: 12, full: 6, [HUGE_DAY_SIZE]: 1 }),
  richness: Object.freeze({ poor: 1, normal: 2, rich: 1 }),
});

/**
 * Current configured rotation period in in-game days (0 when disabled).
 * Always reads `getPref` dynamically so in-game changes take effect immediately.
 * @returns {number}
 */
export function outerDungeonRerollDays() {
  const raw = String(getPref(OUTER_DUNGEON_REROLL_PREF) ?? '14').trim().toLowerCase();
  if (raw === 'off' || raw === '0' || raw === 'false') return 0;
  const n = Number(raw);
  return Number.isFinite(n) && n > 0 ? Math.floor(n) : 14;
}

/**
 * Deterministic 1-based rotation epoch for `classicMinutes` and `periodDays` (0 when disabled or invalid).
 * @param {number} classicMinutes
 * @param {number} [periodDays]
 * @returns {number}
 */
export function lairEpochOf(classicMinutes, periodDays = outerDungeonRerollDays()) {
  if (!(periodDays > 0) || !Number.isFinite(classicMinutes)) return 0;
  return 1 + Math.floor(Math.max(0, classicMinutes) / (MINUTES_PER_DAY * periodDays));
}

/**
 * The roll entry a location past the Bay was laid from (`{ day, roll }`), or null if none.
 * @param {any} location
 * @returns {?DayRollEntry}
 */
export const dayRollOf = (location) => location?.country?.dayRoll ?? location?.dayRoll ?? null;

/**
 * The epoch a location's dungeon was rolled for, or null for static / Bay dungeons.
 * @param {any} location
 * @returns {?number}
 */
export const rolledDayOf = (location) => {
  const held = dayRollOf(location);
  return held?.roll && Number.isSafeInteger(held.day) && held.day > 0 ? held.day : null;
};

/** @param {unknown} value */
const isSeed = (value) => Number.isInteger(value) && Number(value) >= 0 && Number(value) < SEED_SPAN;

/**
 * Validate that `value` is a well-formed lair roll object.
 * @param {any} value
 * @returns {value is LairDayRoll}
 */
export function isLairDayRoll(value) {
  if (!value || typeof value !== 'object' || !Number.isInteger(value.kind) || !Number.isInteger(value.dungeonType)) {
    return false;
  }
  const mixOfKind = /** @type {Record<string, number> | undefined} */ (BAY_LAIR_MIX[value.kind]);
  return (
    (mixOfKind?.[value.dungeonType] ?? 0) > 0 &&
    DAY_ROLL_SIZES.includes(value.size) &&
    DAY_RICHNESS.includes(value.richness) &&
    isSeed(value.layoutSeed) &&
    isSeed(value.nameSeed)
  );
}

/**
 * Value equality for two `{ day, roll } | null` entries.
 * Two static locks (`roll == null`) are considered equal regardless of day.
 * @param {?DayRollEntry | undefined} a
 * @param {?DayRollEntry | undefined} b
 * @returns {boolean}
 */
export function sameDayRoll(a, b) {
  const ar = a?.roll ?? null;
  const br = b?.roll ?? null;
  if (!ar && !br) return true;
  if (!ar || !br) return false;
  return (
    (a?.day ?? 0) === (b?.day ?? 0) &&
    ar.kind === br.kind &&
    ar.dungeonType === br.dungeonType &&
    ar.size === br.size &&
    ar.richness === br.richness &&
    ar.layoutSeed === br.layoutSeed &&
    ar.nameSeed === br.nameSeed
  );
}

const seedOf = (/** @type {() => number} */ random) => Math.floor(random() * SEED_SPAN) >>> 0;

/** Simple deterministic 32-bit PRNG (mulberry32). */
function mulberry32(/** @type {number} */ seed) {
  let s = seed >>> 0;
  return () => {
    s = (s + 0x6d2b79f5) >>> 0;
    let t = Math.imul(s ^ (s >>> 15), 1 | s);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / SEED_SPAN;
  };
}

/**
 * Draw one lair roll from `odds` using `random`.
 * @param {DayOdds} odds
 * @param {() => number} random
 * @returns {?LairDayRoll}
 */
export function rollLairDay(odds, random) {
  const kind = pickWeighted(random, odds.kinds);
  if (kind === null) return null;
  const dungeonType = pickWeighted(random, odds.dungeonTypes[kind] ?? {});
  const size = pickWeighted(random, odds.sizes);
  const richness = pickWeighted(random, odds.richness);
  if (dungeonType === null || size === null || richness === null) return null;
  return {
    kind: Number(kind),
    dungeonType: Number(dungeonType),
    size,
    richness,
    layoutSeed: seedOf(random),
    nameSeed: seedOf(random),
  };
}

/**
 * Deterministic epoch roll for an outer-Tamriel lair `mapId`.
 * Returns `null` for non-lair IDs or when `epoch <= 0` (feature off).
 * @param {number} mapId
 * @param {number} epoch
 * @param {DayOdds} [odds]
 * @returns {?Readonly<{ day: number, roll: Readonly<LairDayRoll> }>}
 */
export function rollLairForEpoch(mapId, epoch, odds = DEFAULT_DAY_ODDS) {
  if (lairCellOfId(mapId) === null || !Number.isInteger(epoch) || epoch <= 0) return null;
  const rng = mulberry32(hash32(LAIR_DAY_ROLL_SALT, mapId >>> 0, epoch >>> 0));
  const roll = rollLairDay(odds, rng);
  if (!roll) return null;
  return Object.freeze({ day: epoch, roll: Object.freeze(roll) });
}
