// @ts-check
// Wave 6A (offline adaptation of upstream #1897 + #1950): treasure pile richness for rerolled outer-Tamriel lairs.
// Moves item count chance and gold stack counts only; never changes item rarity or enemy body drops.
// Offline Delve vaults route through `rollPileItems`, so they inherit the same multiplier automatically.
import { isGoldPieces } from '../../systems/inventory.js';
import { dayRollOf } from './dungeonDayRoll.js';

/** Pile loot multiplier per richness tier (economy-neutral average across poor/normal/rich). */
export const RICHNESS_LOOT = Object.freeze({ poor: 0.5, normal: 1, rich: 1.5 });

/**
 * The richness key of a location's dungeon ('poor' | 'normal' | 'rich').
 * @param {any} location
 * @returns {'poor' | 'normal' | 'rich'}
 */
export function richnessKeyOf(location) {
  const key = dayRollOf(location)?.roll?.richness;
  return key === 'poor' || key === 'rich' ? key : 'normal';
}

/**
 * Pile loot multiplier for a location (1 for normal / static / Iliac Bay dungeons).
 * @param {any} location
 * @returns {number}
 */
export const richnessOf = (location) => RICHNESS_LOOT[richnessKeyOf(location)] ?? 1;

/**
 * Scale gold stack counts by `richness` (never below 1); leaves every other item untouched.
 * @param {any[]} items
 * @param {number} richness
 * @returns {any[]}
 */
export const richerGold = (items, richness) =>
  richness === 1
    ? items
    : items.map((item) =>
        isGoldPieces(item) ? { ...item, stackCount: Math.max(1, Math.round((item.stackCount ?? 1) * richness)) } : item,
      );
