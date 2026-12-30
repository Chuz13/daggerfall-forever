// @ts-check
// Stage 1: Mini-Location Blueprint Registry & Climate-Aware Picker.

import {
  CLIMATE_BASES,
  MINI_DUNGEON_SAMPLE_BLUEPRINTS,
  sanitizeClimateBase,
  validateMiniDungeonBlueprint,
} from '../../world/miniDungeons/miniDungeonBlueprint.js';
import { MINI_DUNGEON_ENTRANCE_BLUEPRINTS } from '../../world/miniDungeons/miniDungeonEntranceBlueprints.js';
import { getPref } from '../uiPrefs.js';

const CLIMATE_NAME_BY_BASE = Object.freeze({
  [CLIMATE_BASES.Desert]: 'Desert',
  [CLIMATE_BASES.Mountain]: 'Mountain',
  [CLIMATE_BASES.Temperate]: 'Temperate',
  [CLIMATE_BASES.Swamp]: 'Swamp',
});

const BUILTINS = [...MINI_DUNGEON_SAMPLE_BLUEPRINTS, ...MINI_DUNGEON_ENTRANCE_BLUEPRINTS].filter(
  (bp) => bp.kind === 'overworld' || bp.kind === 'underground' || bp.kind === 'sea_island',
);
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

/** Returns all active mini-location blueprints (Stage 1 built-ins + entrances + external). */
export function listMiniLocationBlueprints() {
  return [...BUILTINS, ..._external.values()];
}

/** Looks up a blueprint by id (always resolves saved sites even if entrances are toggled off). */
export function getMiniLocationBlueprint(id) {
  if (typeof id !== 'string') return null;
  return _external.get(id) ?? BUILTINS.find((b) => b.id === id) ?? null;
}

/**
 * Picks a weighted random blueprint matching the given climateBase, allowed kinds, and optional province.
 * @param {number} climateBase
 * @param {() => number} [rng]
 * @param {ReadonlyArray<string>} [allowedKinds]
 * @param {{ provinceKey?: string | null, includeEntrances?: boolean }} [opts]
 */
export function pickMiniLocationBlueprint(climateBase, rng = Math.random, allowedKinds = ['overworld', 'underground'], opts = {}) {
  const safeClimate = sanitizeClimateBase(climateBase);
  const climateName = CLIMATE_NAME_BY_BASE[safeClimate] ?? 'Temperate';
  const kindSet = new Set(allowedKinds);
  const includeEntrances = opts?.includeEntrances ?? (getPref('miniDungeonsEntrances') !== false);
  const provinceKey = typeof opts?.provinceKey === 'string' && opts.provinceKey ? opts.provinceKey : null;
  const allowFilter = (bp) => kindSet.has(bp.kind) && (includeEntrances || !bp.entranceSite);
  const pool = listMiniLocationBlueprints().filter((bp) => {
    if (!allowFilter(bp)) return false;
    if (!Array.isArray(bp.climates) || bp.climates.length === 0) return true;
    return bp.climates.includes(climateName);
  });
  const candidates = pool.length ? pool : listMiniLocationBlueprints().filter(allowFilter);
  if (candidates.length === 0) return null;

  const weightOf = (bp) => {
    const base = Math.max(0.1, Number(bp.weight) || 1);
    if (!provinceKey || !Array.isArray(bp.provinces) || bp.provinces.length === 0) return base;
    return bp.provinces.includes(provinceKey) ? base * 2.5 : base * 0.25;
  };
  let totalWeight = 0;
  for (const bp of candidates) totalWeight += weightOf(bp);
  let roll = rng() * totalWeight;
  for (const bp of candidates) {
    roll -= weightOf(bp);
    if (roll <= 0) return bp;
  }
  return candidates[candidates.length - 1];
}
