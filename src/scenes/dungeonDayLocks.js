// @ts-check
// Wave 6A: lightweight offline lock registry for outer-Tamriel lair day rolls.
// Guarantees that a lair never changes layout underneath an active visit, active quest,
// fallen heir's remains (Project Legacy), loaded save, or Recall anchor.
import { lairCellOfId } from '../world/tamrielDungeons.js';
import { lairEpochOf, rollLairForEpoch } from '../world/dungeon/dungeonDayRoll.js';

/** Explicit lock to the pre-6A static `mapId` layout. */
export const STATIC_DAY_ROLL = Object.freeze({ day: 0, roll: null });

/**
 * @param {{ currentMinutes: () => number, questMachine?: () => any, remains?: () => any[] }} deps
 */
export function createDungeonDayLocks({ currentMinutes, questMachine = () => null, remains = () => [] }) {
  /** @type {{ mapId: number, entry: any } | null} */
  let insideLock = null;
  /** @type {{ mapId: number, entry: any } | null} */
  let savedLock = null;
  /** @type {Map<number, any>} */
  const questLocks = new Map();
  /** @type {Map<number, any>} */
  const remainsLocks = new Map();

  const normalizeEntry = (/** @type {any} */ dayRoll) =>
    dayRoll && typeof dayRoll === 'object' ? dayRoll : STATIC_DAY_ROLL;

  function syncExternal() {
    questLocks.clear();
    const machine = questMachine?.();
    for (const link of machine?.siteLinks ?? []) {
      const id = link?.mapId;
      if (lairCellOfId(id) === null || questLocks.has(id)) continue;
      const place = machine.getQuest?.(link.questUID)?.getPlace?.(link.placeSymbol);
      if (!place?.siteDetails) continue;
      questLocks.set(id, normalizeEntry(place.siteDetails.dayRoll));
    }

    remainsLocks.clear();
    for (const row of remains?.() ?? []) {
      const id = row?.place?.mapId;
      if (lairCellOfId(id) === null || remainsLocks.has(id)) continue;
      remainsLocks.set(id, normalizeEntry(row.place.dayRoll));
    }
  }

  /**
   * Which lock currently governs `mapId`: 'inside' | 'quest' | 'remains' | 'saved' | 'none'.
   * @param {number} mapId
   * @returns {'inside' | 'quest' | 'remains' | 'saved' | 'none'}
   */
  function lockStateOf(mapId) {
    if (lairCellOfId(mapId) === null) return 'none';
    syncExternal();
    if (insideLock?.mapId === mapId) return 'inside';
    if (questLocks.has(mapId)) return 'quest';
    if (remainsLocks.has(mapId)) return 'remains';
    if (savedLock?.mapId === mapId) return 'saved';
    return 'none';
  }

  /**
   * Effective day roll entry for outer-Tamriel lair `mapId`, or `null` when rerolls are off
   * and no lock is active (classic static layout).
   * @param {number} mapId
   * @returns {?{ day: number, roll: any }}
   */
  function effectiveEntry(mapId) {
    if (lairCellOfId(mapId) === null) return null;
    syncExternal();
    if (insideLock?.mapId === mapId) return insideLock.entry;
    if (questLocks.has(mapId)) return questLocks.get(mapId);
    if (remainsLocks.has(mapId)) return remainsLocks.get(mapId);
    if (savedLock?.mapId === mapId) return savedLock.entry;
    const epoch = lairEpochOf(currentMinutes());
    return epoch > 0 ? rollLairForEpoch(mapId, epoch) : null;
  }

  /** Lock a lair while the player is inside it. @param {number} mapId @param {any} dayRoll */
  function holdInside(mapId, dayRoll) {
    if (lairCellOfId(mapId) === null) return;
    insideLock = { mapId, entry: normalizeEntry(dayRoll) };
    if (savedLock?.mapId === mapId) savedLock = null;
  }

  /** Release the active dungeon-visit lock on exit. */
  function releaseInside() {
    insideLock = null;
  }

  /** Lock a lair ahead of a save load or Recall into it. @param {number} mapId @param {any} dayRoll */
  function holdSaved(mapId, dayRoll) {
    if (lairCellOfId(mapId) === null) return;
    if (insideLock && insideLock.mapId !== mapId) insideLock = null;
    savedLock = { mapId, entry: normalizeEntry(dayRoll) };
  }

  /** Release the pending save/Recall lock. */
  function releaseSaved() {
    savedLock = null;
  }

  /** Clear transient runtime locks on load/restore. */
  function resetTransient() {
    insideLock = null;
    savedLock = null;
  }

  return {
    effectiveEntry,
    holdInside,
    releaseInside,
    holdSaved,
    releaseSaved,
    resetTransient,
    lockStateOf,
    syncExternal,
  };
}
