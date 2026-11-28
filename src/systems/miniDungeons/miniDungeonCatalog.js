// @ts-check
// Stage 1: Mini-Location Blueprint Registry & Climate-Aware Picker.

import {
  CLIMATE_BASES,
  MINI_DUNGEON_SAMPLE_BLUEPRINTS,
  sanitizeClimateBase,
  validateMiniDungeonBlueprint,
} from '../../world/miniDungeons/miniDungeonBlueprint.js';

const STAGE1_BUILTIN_IDS = new Set(['ruined_watchtower', 'ruined_cellar', 'hillside_beast_cave']);

const CLIMATE_NAME_BY_BASE = Object.freeze({
  [CLIMATE_BASES.Desert]: 'Desert',
  [CLIMATE_BASES.Mountain]: 'Mountain',
  [CLIMATE_BASES.Temperate]: 'Temperate',
  [CLIMATE_BASES.Swamp]: 'Swamp',
});

const BUILTINS = MINI_DUNGEON_SAMPLE_BLUEPRINTS.filter((bp) => STAGE1_BUILTIN_IDS.has(bp.id));
/** @type {Map<string, any>} */
const _external = new Map();

/** Registers an external/modded Mini-Location blueprint after schema validation. */
export function registerExternalMiniLocation(bp) {
  const res = validateMiniDungeonBlueprint(bp);
  if (!res.ok) return res;
  _external.set(bp.id, bp);
  return res;
}

/** Clears all externally registered mini-location blueprints. */
export function clearExternalMiniLocations() {
  _external.clear();
}

/** Returns all active mini-location blueprints (Stage 1 built-ins + external). */
export function listMiniLocationBlueprints() {
  return [...BUILTINS, ..._external.values()];
}

/** Looks up a blueprint by id. */
export function getMiniLocationBlueprint(id) {
  if (typeof id !== 'string') return null;
  return _external.get(id) ?? BUILTINS.find((b) => b.id === id) ?? null;
}

/**
 * Picks a weighted random blueprint matching the given climateBase and allowed kinds.
 * @param {number} climateBase
 * @param {() => number} [rng]
 * @param {ReadonlyArray<string>} [allowedKinds]
 */
export function pickMiniLocationBlueprint(climateBase, rng = Math.random, allowedKinds = ['overworld', 'underground']) {
  const safeClimate = sanitizeClimateBase(climateBase);
  const climateName = CLIMATE_NAME_BY_BASE[safeClimate] ?? 'Temperate';
  const kindSet = new Set(allowedKinds);
  const pool = listMiniLocationBlueprints().filter((bp) => {
    if (!kindSet.has(bp.kind)) return false;
    if (!Array.isArray(bp.climates) || bp.climates.length === 0) return true;
    return bp.climates.includes(climateName);
  });
  const candidates = pool.length ? pool : listMiniLocationBlueprints().filter((bp) => kindSet.has(bp.kind));
  if (candidates.length === 0) return null;

  let totalWeight = 0;
  for (const bp of candidates) {
    totalWeight += Math.max(0.1, Number(bp.weight) || 1);
  }
  let roll = rng() * totalWeight;
  for (const bp of candidates) {
    roll -= Math.max(0.1, Number(bp.weight) || 1);
    if (roll <= 0) return bp;
  }
  return candidates[candidates.length - 1];
}
