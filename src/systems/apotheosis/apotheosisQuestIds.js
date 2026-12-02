/**
 * Pure identifiers for the Apotheosis main-quest journal entry (`_APOTHEO`).
 * Kept dependency-free so `quest/machine.js`, `quest/questLists.js`, and
 * `questlines/qlFamilies.js` can reference it without circular imports.
 */

export const APOTHEOSIS_QUEST_NAME = '_APOTHEO';

export const APOTHEOSIS_QUEST_NAMES = Object.freeze([APOTHEOSIS_QUEST_NAME]);

export const isApotheosisQuestName = (questName) => questName === APOTHEOSIS_QUEST_NAME;

/** @type {((entity?: any) => any) | null} */
let _syncFn = null;

/** Registers the live `syncApotheosisQuests` bridge without creating an ESM import cycle. */
export function registerApotheosisQuestSync(fn) {
  _syncFn = typeof fn === 'function' ? fn : null;
}

/** Synchronizes the live host's `_APOTHEO` quest after any `apotheosisCore` transition. */
export function notifyApotheosisQuestSync(entity = null) {
  return _syncFn ? _syncFn(entity) : null;
}
