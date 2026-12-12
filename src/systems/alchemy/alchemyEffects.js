// @ts-check
// ═══════════════════════════════════════════════════════════════════
// SKYRIM-LIKE ALCHEMY — EFFECT CATALOG (Daggerfall Forever)
//
// Always-on core effects built strictly on canonical effects.js keys
// (independent of optional dffExpandedSpells). Supports Mod API v2
// registration via registerModAlchemyEffects / clearModAlchemyEffects.
// ═══════════════════════════════════════════════════════════════════

import { t } from '../textManager.js';
import { HEAL_SPELL_POINTS_KEY } from '../potionRecipes.js';

/** @typedef {'positive'|'negative'} AlchemyPolarity */
/** @typedef {'instant'|'duration'|'dot'|'cure'} AlchemyEffectKind */

/**
 * @typedef {{
 *   id: string,
 *   name: string,
 *   polarity: AlchemyPolarity,
 *   kind: AlchemyEffectKind,
 *   effectKey: string,
 *   baseMag: number,
 *   baseDur: number,
 *   baseValue: number,
 *   tint: string,
 *   chanceBase?: number,
 *   chanceMin?: number,
 *   chanceMax?: number,
 *   maxDur?: number,
 *   icdS?: number,
 * }} AlchemyEffectDef
 */

const BASE_EFFECTS = /** @type {const} */ ([
  // ── Positive Effects (19) ─────────────────────────────────────────
  { id: 'restoreHealth', name: 'Restore Health', polarity: 'positive', kind: 'instant', effectKey: '10,8', baseMag: 24, baseDur: 0, baseValue: 28, tint: 'health' },
  { id: 'restoreFatigue', name: 'Restore Fatigue', polarity: 'positive', kind: 'instant', effectKey: '10,9', baseMag: 28, baseDur: 0, baseValue: 20, tint: 'stamina' },
  { id: 'restoreMagicka', name: 'Restore Magicka', polarity: 'positive', kind: 'instant', effectKey: HEAL_SPELL_POINTS_KEY, baseMag: 22, baseDur: 0, baseValue: 32, tint: 'magicka' },
  { id: 'regenerate', name: 'Regenerate Health', polarity: 'positive', kind: 'duration', effectKey: '18,255', baseMag: 4, baseDur: 6, baseValue: 55, tint: 'regen' },
  { id: 'fortifyStrength', name: 'Fortify Strength', polarity: 'positive', kind: 'duration', effectKey: '9,0', baseMag: 10, baseDur: 8, baseValue: 34, tint: 'fortify' },
  { id: 'fortifyIntelligence', name: 'Fortify Intelligence', polarity: 'positive', kind: 'duration', effectKey: '9,1', baseMag: 10, baseDur: 8, baseValue: 34, tint: 'magicka' },
  { id: 'fortifyWillpower', name: 'Fortify Willpower', polarity: 'positive', kind: 'duration', effectKey: '9,2', baseMag: 10, baseDur: 8, baseValue: 34, tint: 'magicka' },
  { id: 'fortifyAgility', name: 'Fortify Agility', polarity: 'positive', kind: 'duration', effectKey: '9,3', baseMag: 10, baseDur: 8, baseValue: 34, tint: 'fortify' },
  { id: 'fortifyEndurance', name: 'Fortify Endurance', polarity: 'positive', kind: 'duration', effectKey: '9,4', baseMag: 10, baseDur: 8, baseValue: 34, tint: 'fortify' },
  { id: 'fortifySpeed', name: 'Fortify Speed', polarity: 'positive', kind: 'duration', effectKey: '9,6', baseMag: 10, baseDur: 8, baseValue: 36, tint: 'fortify' },
  { id: 'resistFire', name: 'Resist Fire', polarity: 'positive', kind: 'duration', effectKey: '8,0', baseMag: 0, baseDur: 10, baseValue: 38, tint: 'resistFire', chanceBase: 100 },
  { id: 'resistFrost', name: 'Resist Frost', polarity: 'positive', kind: 'duration', effectKey: '8,1', baseMag: 0, baseDur: 10, baseValue: 38, tint: 'resistFrost', chanceBase: 100 },
  { id: 'resistShock', name: 'Resist Shock', polarity: 'positive', kind: 'duration', effectKey: '8,3', baseMag: 0, baseDur: 10, baseValue: 38, tint: 'resistShock', chanceBase: 100 },
  { id: 'resistPoison', name: 'Resist Poison', polarity: 'positive', kind: 'duration', effectKey: '8,2', baseMag: 0, baseDur: 10, baseValue: 42, tint: 'cure', chanceBase: 100 },
  { id: 'cureDisease', name: 'Cure Disease', polarity: 'positive', kind: 'cure', effectKey: '3,0', baseMag: 0, baseDur: 0, baseValue: 45, tint: 'cure', chanceBase: 100 },
  { id: 'curePoison', name: 'Cure Poison', polarity: 'positive', kind: 'cure', effectKey: '3,1', baseMag: 0, baseDur: 0, baseValue: 45, tint: 'cure', chanceBase: 100 },
  { id: 'freeAction', name: 'Free Action', polarity: 'positive', kind: 'duration', effectKey: '26,255', baseMag: 0, baseDur: 10, baseValue: 48, tint: 'cure', chanceBase: 100 },
  { id: 'waterBreathing', name: 'Water Breathing', polarity: 'positive', kind: 'duration', effectKey: '30,255', baseMag: 0, baseDur: 12, baseValue: 35, tint: 'water' },
  { id: 'waterWalking', name: 'Water Walking', polarity: 'positive', kind: 'duration', effectKey: '31,255', baseMag: 0, baseDur: 12, baseValue: 35, tint: 'water' },
  { id: 'levitation', name: 'Levitation', polarity: 'positive', kind: 'duration', effectKey: '14,255', baseMag: 0, baseDur: 8, baseValue: 60, tint: 'arcane' },
  { id: 'slowFalling', name: 'Slow Falling', polarity: 'positive', kind: 'duration', effectKey: '25,255', baseMag: 0, baseDur: 10, baseValue: 36, tint: 'arcane' },
  { id: 'invisibility', name: 'Invisibility', polarity: 'positive', kind: 'duration', effectKey: '13,0', baseMag: 0, baseDur: 8, baseValue: 70, tint: 'illusion' },
  { id: 'chameleon', name: 'Chameleon', polarity: 'positive', kind: 'duration', effectKey: '23,0', baseMag: 0, baseDur: 10, baseValue: 55, tint: 'illusion' },
  { id: 'shield', name: 'Shield', polarity: 'positive', kind: 'duration', effectKey: '35,255', baseMag: 20, baseDur: 8, baseValue: 52, tint: 'arcane' },
  { id: 'spellAbsorption', name: 'Spell Absorption', polarity: 'positive', kind: 'duration', effectKey: '20,255', baseMag: 0, baseDur: 8, baseValue: 68, tint: 'arcane', chanceBase: 65, chanceMin: 45, chanceMax: 95 },
  { id: 'light', name: 'Light', polarity: 'positive', kind: 'duration', effectKey: '15,255', baseMag: 0, baseDur: 14, baseValue: 25, tint: 'gold' },

  // ── Negative / Poison Effects (9) ─────────────────────────────────
  { id: 'damageHealth', name: 'Damage Health', polarity: 'negative', kind: 'instant', effectKey: '4,0', baseMag: 20, baseDur: 0, baseValue: 32, tint: 'poison', icdS: 2.5 },
  { id: 'lingeringPoison', name: 'Lingering Poison', polarity: 'negative', kind: 'dot', effectKey: '1,0', baseMag: 8, baseDur: 5, baseValue: 40, tint: 'poison' },
  { id: 'damageFatigue', name: 'Damage Fatigue', polarity: 'negative', kind: 'instant', effectKey: '4,1', baseMag: 26, baseDur: 0, baseValue: 24, tint: 'poison', icdS: 2.5 },
  { id: 'damageMagicka', name: 'Damage Magicka', polarity: 'negative', kind: 'instant', effectKey: '4,2', baseMag: 24, baseDur: 0, baseValue: 30, tint: 'poisonArcane', icdS: 2.5 },
  { id: 'drainStrength', name: 'Drain Strength', polarity: 'negative', kind: 'instant', effectKey: '7,0', baseMag: 10, baseDur: 0, baseValue: 36, tint: 'poison' },
  { id: 'drainAgility', name: 'Drain Agility', polarity: 'negative', kind: 'instant', effectKey: '7,3', baseMag: 10, baseDur: 0, baseValue: 36, tint: 'poison' },
  { id: 'drainSpeed', name: 'Drain Speed', polarity: 'negative', kind: 'instant', effectKey: '7,6', baseMag: 10, baseDur: 0, baseValue: 38, tint: 'poison' },
  { id: 'paralyze', name: 'Paralyze', polarity: 'negative', kind: 'duration', effectKey: '0,255', baseMag: 0, baseDur: 2, maxDur: 5, baseValue: 65, tint: 'poison', chanceBase: 85, chanceMin: 65, chanceMax: 100, icdS: 10.0 },
  { id: 'silence', name: 'Silence', polarity: 'negative', kind: 'duration', effectKey: '19,255', baseMag: 0, baseDur: 5, baseValue: 48, tint: 'poisonArcane', chanceBase: 90, chanceMin: 65, chanceMax: 100 },
]);

export const ALCHEMY_EFFECTS = Object.freeze(BASE_EFFECTS.map((e) => Object.freeze({ ...e })));

/** @type {Map<string, AlchemyEffectDef>} */
const _baseById = new Map(ALCHEMY_EFFECTS.map((e) => [e.id, e]));
/** @type {Map<string, AlchemyEffectDef>} */
const _modById = new Map();

/**
 * Register custom alchemy effects from active Mod API v2 mods.
 * @param {any[]} rows
 */
export function registerModAlchemyEffects(rows) {
  for (const r of rows ?? []) {
    if (!r || typeof r !== 'object' || typeof r.id !== 'string' || !r.id || typeof r.effectKey !== 'string') continue;
    const def = Object.freeze({
      id: r.id,
      name: typeof r.name === 'string' && r.name ? r.name : r.id,
      polarity: r.polarity === 'negative' ? 'negative' : 'positive',
      kind: r.kind === 'instant' || r.kind === 'dot' || r.kind === 'cure' ? r.kind : 'duration',
      effectKey: r.effectKey,
      baseMag: Number.isFinite(r.baseMag) ? Math.max(0, r.baseMag) : 10,
      baseDur: Number.isFinite(r.baseDur) ? Math.max(0, r.baseDur) : 6,
      baseValue: Number.isFinite(r.baseValue) ? Math.max(1, r.baseValue) : 30,
      tint: typeof r.tint === 'string' && r.tint ? r.tint : (r.polarity === 'negative' ? 'poison' : 'arcane'),
      ...(Number.isFinite(r.chanceBase) ? { chanceBase: r.chanceBase } : {}),
      ...(Number.isFinite(r.maxDur) ? { maxDur: r.maxDur } : {}),
      ...(Number.isFinite(r.icdS) ? { icdS: r.icdS } : {}),
      modded: true,
    });
    _modById.set(def.id, def);
  }
}

export function clearModAlchemyEffects() {
  _modById.clear();
}

/** @param {string} id @returns {AlchemyEffectDef|null} */
export function alchemyEffectById(id) {
  if (typeof id !== 'string') return null;
  return _modById.get(id) ?? _baseById.get(id) ?? null;
}

/** @returns {AlchemyEffectDef[]} */
export function allAlchemyEffects() {
  if (_modById.size === 0) return [...ALCHEMY_EFFECTS];
  const merged = new Map(_baseById);
  for (const [k, v] of _modById) merged.set(k, v);
  return [...merged.values()];
}

/**
 * Localized display name for an alchemy effect.
 * @param {string} id
 */
export function alchemyEffectName(id) {
  const def = alchemyEffectById(id);
  if (!def) return id;
  return t(`alch.eff.${def.id}`, def.name);
}

/**
 * Build a canonical effects.js effect entry from an alchemy effect definition and resolved mag/dur.
 * @param {AlchemyEffectDef} def
 * @param {number} mag
 * @param {number} dur
 * @param {number|null} [chance]
 */
export function buildAlchemyEffectEntry(def, mag, dur, chance = null) {
  const m = Math.max(1, Math.round(Number(mag) || 1));
  const d = Math.max(1, Math.round(Number(dur) || 1));
  const c = Number.isFinite(chance)
    ? Math.max(1, Math.min(100, Math.round(Number(chance))))
    : (Number.isFinite(def.chanceBase) ? def.chanceBase : 100);
  const pair = /^\d+,\d+$/.test(def.effectKey) ? def.effectKey.split(',').map(Number) : null;
  const base = pair
    ? { type: pair[0], subType: pair[1] }
    : { type: -1, subType: -1, key: def.effectKey };

  return {
    ...base,
    durationBase: def.kind === 'instant' || def.kind === 'cure' ? 1 : d,
    durationMod: 0,
    durationPerLevel: 1,
    chanceBase: c,
    chanceMod: 0,
    chancePerLevel: 1,
    magnitudeBaseLow: def.baseMag > 0 ? m : 1,
    magnitudeBaseHigh: def.baseMag > 0 ? m : 1,
    magnitudeLevelBase: 0,
    magnitudeLevelHigh: 0,
    magnitudePerLevel: 1,
  };
}
