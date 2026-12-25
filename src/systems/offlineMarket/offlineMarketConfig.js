// @ts-check
// ═══════════════════════════════════════════════════════════════════
// OFFLINE NOTICE BOARD MARKET — CONFIGURATION & TUNING (Daggerfall Forever)
//
// Central tuning knobs for delve listing odds/counts, wayfarer fallback,
// regional caps, multi-week expiry windows, artisan mix, and courier timing.
// All values are adjustable live via `market tune <key> <value>` in console.
// ═══════════════════════════════════════════════════════════════════

import { FORK_FLAGS } from '../../config/forkFlags.js';
import { getPref } from '../uiPrefs.js';
import { isOfflineChaptersActive, isOnlinePage } from '../offlineChapters.js';

export const OFFLINE_MARKET_VENDOR = 'offlineMarket';
export const OFFLINE_MARKET_SAVE_VERSION = 1;

export const OFFLINE_MARKET_DEFAULTS = Object.freeze({
  // Adventurer delve loot generation
  delveListChance: 0.38,
  delveMinItems: 1,
  delveMaxItems: 2,
  delveEliteMaxItems: 3,

  // Wayfarer travelers (always active even when LT adventurers are enabled)
  wayfarerPerRegion: 2,

  // Active listing caps per region (scaled by density setting)
  goodsCap: 18,
  craftedCap: 10,
  materialsCap: 14,

  // Multi-week expiration windows (in-game days)
  materialsExpiryMinDays: 7,
  materialsExpiryMaxDays: 14,
  commonExpiryMinDays: 14,
  commonExpiryMaxDays: 21,
  topExpiryMinDays: 21,
  topExpiryMaxDays: 30,

  // Global multipliers
  expiryScale: 1.0,
  priceScale: 1.0,

  // Local artisan supply per daily refresh
  artisanMaterialsMin: 2,
  artisanMaterialsMax: 4,
  artisanCraftedMin: 1,
  artisanCraftedMax: 3,
  mastersWorkChance: 0.08,
  cookChance: 0.28,
  masonChance: 0.22,

  // Courier delivery timing & insurance (in-game time)
  sameRegionHoursMin: 4,
  sameRegionHoursMax: 36,
  neighborDaysMin: 1,
  neighborDaysMax: 4,
  courierInsuranceSamePct: 0.018,
  courierInsuranceNeighborPct: 0.032,
});

/** Valid numeric bounds for live console tuning (`market tune`). */
export const OFFLINE_MARKET_TUNING_BOUNDS = Object.freeze({
  delveListChance: Object.freeze([0, 1]),
  delveMinItems: Object.freeze([1, 8]),
  delveMaxItems: Object.freeze([1, 10]),
  delveEliteMaxItems: Object.freeze([1, 12]),
  wayfarerPerRegion: Object.freeze([0, 8]),
  goodsCap: Object.freeze([2, 80]),
  craftedCap: Object.freeze([2, 50]),
  materialsCap: Object.freeze([2, 60]),
  materialsExpiryMinDays: Object.freeze([1, 60]),
  materialsExpiryMaxDays: Object.freeze([1, 90]),
  commonExpiryMinDays: Object.freeze([1, 60]),
  commonExpiryMaxDays: Object.freeze([1, 90]),
  topExpiryMinDays: Object.freeze([1, 90]),
  topExpiryMaxDays: Object.freeze([1, 120]),
  expiryScale: Object.freeze([0.1, 5]),
  priceScale: Object.freeze([0.1, 5]),
  artisanMaterialsMin: Object.freeze([0, 10]),
  artisanMaterialsMax: Object.freeze([0, 15]),
  artisanCraftedMin: Object.freeze([0, 8]),
  artisanCraftedMax: Object.freeze([0, 12]),
  mastersWorkChance: Object.freeze([0, 1]),
  cookChance: Object.freeze([0, 1]),
  masonChance: Object.freeze([0, 1]),
  sameRegionHoursMin: Object.freeze([1, 72]),
  sameRegionHoursMax: Object.freeze([1, 96]),
  neighborDaysMin: Object.freeze([1, 14]),
  neighborDaysMax: Object.freeze([1, 21]),
  courierInsuranceSamePct: Object.freeze([0, 0.25]),
  courierInsuranceNeighborPct: Object.freeze([0, 0.35]),
});

/** Live mutable tuning object read dynamically by simulation and UI. */
export const OFFLINE_MARKET_TUNING = { ...OFFLINE_MARKET_DEFAULTS };

/** Restore all tuning keys to canonical defaults. */
export function resetOfflineMarketTuning() {
  Object.assign(OFFLINE_MARKET_TUNING, OFFLINE_MARKET_DEFAULTS);
  return { ...OFFLINE_MARKET_TUNING };
}

/**
 * Safely update a single tuning parameter with bounds clamping.
 * @param {string} key
 * @param {number} rawValue
 * @returns {{ ok: boolean, key: string, value?: number, error?: string }}
 */
export function setOfflineMarketTuning(key, rawValue) {
  if (!Object.hasOwn(OFFLINE_MARKET_TUNING_BOUNDS, key)) {
    return { ok: false, key, error: `Unknown tuning key "${key}".` };
  }
  const num = Number(rawValue);
  if (!Number.isFinite(num)) {
    return { ok: false, key, error: `Value must be a finite number.` };
  }
  const [lo, hi] = OFFLINE_MARKET_TUNING_BOUNDS[key];
  const clamped = Math.max(lo, Math.min(hi, num));
  const integerKey =
    key.endsWith('Items') ||
    key.endsWith('Cap') ||
    key.endsWith('Region') ||
    key.endsWith('Min') ||
    key.endsWith('Max') ||
    key.endsWith('Days');
  OFFLINE_MARKET_TUNING[key] = integerKey ? Math.round(clamped) : clamped;
  return { ok: true, key, value: OFFLINE_MARKET_TUNING[key] };
}

/** Whether the offline notice board market is enabled right now. */
export function isOfflineMarketActive() {
  return Boolean(
    FORK_FLAGS.ENABLE_OFFLINE_MARKET &&
      !isOnlinePage() &&
      getPref('offlineMarket') !== 'off' &&
      isOfflineChaptersActive(),
  );
}

/** Density multiplier from the `offlineMarket` setting (`standard` = 1.0, `abundant` = 1.6). */
export function offlineMarketDensityMult() {
  return getPref('offlineMarket') === 'abundant' ? 1.6 : 1.0;
}

/** Reach mode from the `offlineMarketReach` setting (`'region'` | `'neighbors'`). */
export function offlineMarketReachMode() {
  return getPref('offlineMarketReach') === 'region' ? 'region' : 'neighbors';
}
