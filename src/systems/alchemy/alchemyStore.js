// @ts-check
// ═══════════════════════════════════════════════════════════════════
// SKYRIM-LIKE ALCHEMY — DISCOVERY STORE (Daggerfall Forever)
//
// Stores per-character ingredient effect discovery (4-bit masks) and
// failed mixing pairs via registerModSaveData('skyrimAlchemy', ...).
// ═══════════════════════════════════════════════════════════════════

import { registerModSaveData } from '../modSaveData.js';
import { potionRecipeByKey } from '../potions.js';
import { alchemyEffectById } from './alchemyEffects.js';
import { ingredientEffectsOf, allAlchemyIngredientIds } from './alchemyIngredients.js';

export const SKYRIM_ALCHEMY_SAVE_KEY = 'skyrimAlchemy';
const MAX_TRIED_PAIRS = 2000;

function freshState() {
  return {
    known: /** @type {Record<string, number>} */ ({}),
    tried: /** @type {string[]} */ ([]),
    foundApparatus: /** @type {number[]} */ ([]),
  };
}

let _state = freshState();
let _triedSet = new Set();
let _foundApparatusSet = new Set();

function sanitizeState(raw) {
  const out = freshState();
  if (raw && typeof raw === 'object') {
    if (raw.known && typeof raw.known === 'object' && !Array.isArray(raw.known)) {
      for (const [k, v] of Object.entries(raw.known)) {
        if (/^\d+$/.test(k) && Number.isInteger(v) && v > 0 && v <= 15) {
          out.known[k] = v;
        }
      }
    }
    if (Array.isArray(raw.tried)) {
      for (const p of raw.tried) {
        if (typeof p === 'string' && /^\d+:\d+$/.test(p) && out.tried.length < MAX_TRIED_PAIRS) {
          out.tried.push(p);
        }
      }
    }
    if (Array.isArray(raw.foundApparatus)) {
      const seen = new Set();
      for (const id of raw.foundApparatus) {
        if (Number.isInteger(id) && id > 0 && !seen.has(id)) {
          seen.add(id);
          out.foundApparatus.push(id);
        }
      }
    }
  }
  return out;
}

function setState(next) {
  _state = sanitizeState(next);
  _triedSet = new Set(_state.tried);
  _foundApparatusSet = new Set(_state.foundApparatus);
}

registerModSaveData(SKYRIM_ALCHEMY_SAVE_KEY, {
  newSaveData: () => freshState(),
  getSaveData: () => ({
    known: { ..._state.known },
    tried: [..._state.tried],
    foundApparatus: [..._state.foundApparatus],
  }),
  restoreSaveData: (data) => {
    setState(data);
  },
  newGame: () => {
    setState(freshState());
  },
});

/** Record a found high-tier alchemy apparatus templateIndex for unfound-biased drops/trades. @param {number} templateIndex */
export function noteApparatusFind(templateIndex) {
  if (!Number.isInteger(templateIndex) || templateIndex <= 0) return false;
  if (_foundApparatusSet.has(templateIndex)) return false;
  _foundApparatusSet.add(templateIndex);
  _state.foundApparatus.push(templateIndex);
  return true;
}

/** Return array of discovered/obtained apparatus templateIndices. @returns {number[]} */
export function foundApparatusIds() {
  return [..._state.foundApparatus];
}

/** @param {number} templateIndex */
export function knownMask(templateIndex) {
  if (!Number.isInteger(templateIndex)) return 0;
  return _state.known[String(templateIndex)] ?? 0;
}

/**
 * @param {number} templateIndex
 * @param {number} slotIndex 0..3
 */
export function isEffectKnown(templateIndex, slotIndex) {
  if (!Number.isInteger(slotIndex) || slotIndex < 0 || slotIndex > 3) return false;
  return (knownMask(templateIndex) & (1 << slotIndex)) !== 0;
}

/**
 * Return array of discovered effect IDs on `templateIndex`.
 * @param {number} templateIndex
 * @returns {string[]}
 */
export function knownEffectsOf(templateIndex) {
  const effects = ingredientEffectsOf(templateIndex);
  if (!effects) return [];
  const mask = knownMask(templateIndex);
  const out = [];
  for (let i = 0; i < effects.length; i++) {
    if (mask & (1 << i)) out.push(effects[i]);
  }
  return out;
}

/**
 * Unlock slot `slotIndex` (0..3) on `templateIndex`. Returns true if newly discovered.
 * @param {number} templateIndex
 * @param {number} slotIndex
 * @returns {boolean}
 */
export function discoverEffect(templateIndex, slotIndex) {
  if (!Number.isInteger(templateIndex) || !Number.isInteger(slotIndex) || slotIndex < 0 || slotIndex > 3) {
    return false;
  }
  if (!ingredientEffectsOf(templateIndex)) return false;
  const key = String(templateIndex);
  const prev = _state.known[key] ?? 0;
  const bit = 1 << slotIndex;
  if (prev & bit) return false;
  _state.known[key] = prev | bit;
  return true;
}

/**
 * Unlock all slots on `templateIndex` matching `effectId`. Returns count newly discovered.
 * @param {number} templateIndex
 * @param {string} effectId
 * @returns {number}
 */
export function discoverEffectsById(templateIndex, effectId) {
  const effects = ingredientEffectsOf(templateIndex);
  if (!effects) return 0;
  let count = 0;
  for (let i = 0; i < effects.length; i++) {
    if (effects[i] === effectId && discoverEffect(templateIndex, i)) {
      count++;
    }
  }
  return count;
}

const pairKey = (a, b) => (a <= b ? `${a}:${b}` : `${b}:${a}`);

/**
 * Record all distinct pairs in a failed cauldron so UI can dim already-failed combos.
 * @param {number[]} templateIndices
 */
export function recordFailedPairs(templateIndices) {
  const unique = [...new Set((templateIndices ?? []).filter(Number.isInteger))];
  for (let i = 0; i < unique.length; i++) {
    for (let j = i + 1; j < unique.length; j++) {
      const k = pairKey(unique[i], unique[j]);
      if (!_triedSet.has(k) && _state.tried.length < MAX_TRIED_PAIRS) {
        _triedSet.add(k);
        _state.tried.push(k);
      }
    }
  }
}

/**
 * @param {number} a
 * @param {number} b
 */
export function hasFailedPair(a, b) {
  if (!Number.isInteger(a) || !Number.isInteger(b) || a === b) return false;
  return _triedSet.has(pairKey(a, b));
}

/**
 * Learn effects on ingredients from a classic Potion Recipe scroll (`recipeKey`).
 * Matches the recipe's primary (or secondary) effect key against each ingredient's 4 slots.
 * @param {number} recipeKey
 * @returns {{ recipeName: string, learnedCount: number, newlyUnlocked: Array<{ templateIndex: number, effectId: string }> } | null}
 */
export function learnFromRecipeScroll(recipeKey) {
  const recipe = potionRecipeByKey(recipeKey);
  if (!recipe || !Array.isArray(recipe.ingredients)) return null;
  const keys = [recipe.effect, ...(recipe.secondary ?? [])].filter(Boolean);
  const newlyUnlocked = [];
  for (const tid of recipe.ingredients) {
    const slots = ingredientEffectsOf(tid);
    if (!slots) continue;
    for (let i = 0; i < slots.length; i++) {
      const eff = alchemyEffectById(slots[i]);
      if (eff && keys.includes(eff.effectKey)) {
        if (discoverEffect(tid, i)) {
          newlyUnlocked.push({ templateIndex: tid, effectId: eff.id });
        }
      }
    }
  }
  return {
    recipeName: recipe.displayName ?? recipe.name,
    learnedCount: newlyUnlocked.length,
    newlyUnlocked,
  };
}

/** Reveal all 4 effects on every known ingredient (QA console). */
export function revealAllAlchemyEffects() {
  let count = 0;
  for (const id of allAlchemyIngredientIds()) {
    const key = String(id);
    if ((_state.known[key] ?? 0) !== 15) count++;
    _state.known[key] = 15;
  }
  return count;
}

export function resetAlchemyKnowledge() {
  setState(freshState());
}

export function alchemyDiscoveryStats() {
  const ids = allAlchemyIngredientIds();
  let discoveredSlots = 0;
  let fullyKnown = 0;
  for (const id of ids) {
    const m = knownMask(id);
    let bits = 0;
    for (let b = 0; b < 4; b++) if (m & (1 << b)) bits++;
    discoveredSlots += bits;
    if (bits === 4) fullyKnown++;
  }
  return {
    totalIngredients: ids.length,
    totalSlots: ids.length * 4,
    discoveredSlots,
    fullyKnown,
    failedPairs: _state.tried.length,
  };
}
