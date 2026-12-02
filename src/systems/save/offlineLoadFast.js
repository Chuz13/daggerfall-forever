// @ts-check
// Pure predicates and helpers for fast offline save loading (no network/realm changes).

import { appStorage } from '../appStorage.js';

/** One-line hotfix kill-switch for all offline fast-boot / fast-load optimizations. */
export const FAST_OFFLINE_BOOT = true;

/**
 * Whether offline fast-boot optimizations are active.
 * Disabled when `FAST_OFFLINE_BOOT` is false, online, `?fastboot=off|0|false`,
 * or `localStorage.df_fast_offline_boot` is `'off'|'0'|'false'`.
 * @param {{ online?: boolean, params?: URLSearchParams|null, flag?: boolean, storage?: Storage|null }} [opts]
 * @returns {boolean}
 */
export function fastOfflineBootOn({
  online = false,
  params = null,
  flag = FAST_OFFLINE_BOOT,
  storage = null,
} = {}) {
  if (!flag || online) return false;
  const p = params?.get?.('fastboot');
  if (p === 'off' || p === '0' || p === 'false') return false;
  try {
    const st = storage ?? appStorage();
    const v = st?.getItem?.('df_fast_offline_boot');
    if (v === 'off' || v === '0' || v === 'false') return false;
  } catch {
    /* appStorage unavailable */
  }
  return true;
}

export const OFFLINE_BOOT_PIXEL_STUB = Object.freeze({
  centerHeight: 0,
  avgY: 0,
  location: null,
  natureCount: 0,
});

/**
 * Whether `bootWorld` can skip building the throwaway start pixel when booting directly into an offline save.
 * Only true offline when the save has a valid version and a direct world or dungeon pixel target.
 * @param {{ online?: boolean, bootLoadPick?: any, snap?: any, saveVersion?: number, enabled?: boolean }} [opts]
 */
export function shouldSkipBootStartBuild({
  online = false,
  bootLoadPick = null,
  snap = null,
  saveVersion = 1,
  enabled = true,
} = {}) {
  if (!enabled || online || !bootLoadPick || !snap || snap.v !== saveVersion) return false;
  if (snap.locationKey === 'world') {
    return Number.isFinite(snap.world?.pixel?.x) && Number.isFinite(snap.world?.pixel?.y);
  }
  if (String(snap.locationKey ?? '').startsWith('dungeon:')) {
    return Number.isFinite(snap.dungeon?.pixel?.x) && Number.isFinite(snap.dungeon?.pixel?.y);
  }
  return false;
}

/**
 * Whether an offline `?load` boot needs to wait on `arenaTraced` before running `worldQuickLoad`.
 * Saves inside the Iliac Bay (`onBay(px, py) === true`) do not depend on the beyond-Bay trace.
 * @param {{ online?: boolean, snap?: any, onBay?: (x: number, y: number) => boolean, enabled?: boolean }} [opts]
 */
export function needsArenaTraceForSave({ online = false, snap = null, onBay = () => false, enabled = true } = {}) {
  if (!enabled || online || !snap) return true;
  if (snap.locationKey === 'world' && Number.isFinite(snap.world?.pixel?.x) && Number.isFinite(snap.world?.pixel?.y)) {
    return !onBay(snap.world.pixel.x, snap.world.pixel.y);
  }
  if (
    String(snap.locationKey ?? '').startsWith('dungeon:') &&
    Number.isFinite(snap.dungeon?.pixel?.x) &&
    Number.isFinite(snap.dungeon?.pixel?.y)
  ) {
    return !onBay(snap.dungeon.pixel.x, snap.dungeon.pixel.y);
  }
  return true;
}

/**
 * Whether `worldQuickLoad` needs to `await csa.preload()` before restoring mod data.
 * Offline saves with no placed boats, no temporary ship, no active boat helm, and no sailing cabin
 * can let `csa.preload()` finish in the background.
 * @param {{ online?: boolean, extras?: any, vendor?: string, enabled?: boolean }} [opts]
 */
export function saveNeedsCsaPreload({ online = false, extras = null, vendor = 'come-sail-away', enabled = true } = {}) {
  if (!enabled || online) return true;
  if (extras?.interior?.sailingCabin) return true;
  const rec = extras?.modData?.[vendor];
  if (!rec || typeof rec !== 'object') return false;
  if (Array.isArray(rec.placedBoats) && rec.placedBoats.length > 0) return true;
  if (rec.TemporaryShip) return true;
  if (Number.isInteger(rec.currentBoat) && rec.currentBoat >= 0) return true;
  return false;
}
