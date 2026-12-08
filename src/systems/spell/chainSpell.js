// @ts-check
// Chain Spell Form (rangeType 5): pure laws, hop scaling, target selection, and 4 built-in vendor spells.
// Leaf module (only imports textManager.js) so spellMaker.js, spellcast.js, and UI can import it cycle-free.

import { t } from '../textManager.js';
import { isRealEffect } from './effectKeys.js';

export const CHAIN_RANGE_TYPE = 5;
export const CHAIN_COST_MULT = 2.25;
export const CHAIN_MAX_TARGETS = 4; // 1st target + up to 3 hops
export const CHAIN_JUMP_RADIUS = 7.0;
export const CHAIN_DECAY_PER_HOP = 0.15; // 1.0 -> 0.85 -> 0.70 -> 0.55
export const CHAIN_HOP_DELAY_S = 0.055;

const TARGET_FLAGS_OTHER_MASK = 30; // bits 1..4 (ByTouch, SingleTargetAtRange, AreaAroundCaster, AreaAtRange)

/**
 * @param {any} spell
 * @returns {boolean}
 */
export function isChainSpell(spell) {
  return spell?.rangeType === CHAIN_RANGE_TYPE;
}

/**
 * Chain is allowed whenever any non-CasterOnly target flag is permitted.
 * @param {number} allowedTargets
 * @returns {boolean}
 */
export function chainAllowedForTargets(allowedTargets) {
  return Boolean((allowedTargets | 0) & TARGET_FLAGS_OTHER_MASK);
}

/**
 * Magnitude multiplier for hop index (0 = initial hit -> 1.0, 1 -> 0.85, 2 -> 0.70, 3 -> 0.55, floor 0.40).
 * @param {number} hopIndex
 * @returns {number}
 */
export function chainHopScale(hopIndex) {
  const h = Math.max(0, hopIndex | 0);
  return Math.max(0.4, 1 - h * CHAIN_DECAY_PER_HOP);
}

/**
 * Returns a non-mutating copy of `spell` with positive magnitude fields scaled for `hopIndex`.
 * @param {any} spell
 * @param {number} hopIndex
 * @returns {any}
 */
export function scaleSpellForChainHop(spell, hopIndex) {
  if (!spell || hopIndex <= 0) return spell;
  const s = chainHopScale(hopIndex);
  if (s >= 1) return spell;
  const scalePos = (v) => (typeof v === 'number' && v > 0 ? Math.max(1, Math.round(v * s)) : (v ?? 0));
  return {
    ...spell,
    effects: (spell.effects ?? []).map((e) => {
      if (!isRealEffect(e)) return e;
      const baseLow = scalePos(e.magnitudeBaseLow);
      const baseHigh = Math.max(baseLow, scalePos(e.magnitudeBaseHigh));
      const lvlBase = scalePos(e.magnitudeLevelBase);
      const lvlHigh = Math.max(lvlBase, scalePos(e.magnitudeLevelHigh));
      return {
        ...e,
        magnitudeBaseLow: baseLow,
        magnitudeBaseHigh: baseHigh,
        magnitudeLevelBase: lvlBase,
        magnitudeLevelHigh: lvlHigh,
      };
    }),
  };
}

/**
 * Picks the nearest unvisited candidate within `radius` that has clear line of sight from `originPos`.
 * @template T
 * @param {readonly number[]} originPos
 * @param {readonly T[]} candidates
 * @param {Set<T> | null | undefined} visited
 * @param {{
 *   radius?: number,
 *   posOf?: (c: T) => readonly number[] | null | undefined,
 *   losClear?: (from: readonly number[], to: readonly number[], dist: number) => boolean,
 * }} [opts]
 * @returns {{ target: T, pos: readonly number[], dist: number } | null}
 */
export function pickNextChainTarget(originPos, candidates, visited, { radius = CHAIN_JUMP_RADIUS, posOf, losClear = () => true } = {}) {
  if (!originPos || !Array.isArray(candidates) || typeof posOf !== 'function') return null;
  let best = null;
  let bestDist = Infinity;
  for (const c of candidates) {
    if (!c || visited?.has(c)) continue;
    const pos = posOf(c);
    if (!pos || pos.length < 3) continue;
    const d = Math.hypot(pos[0] - originPos[0], pos[1] - originPos[1], pos[2] - originPos[2]);
    if (!(d <= radius) || d >= bestDist) continue;
    if (!losClear(originPos, pos, d)) continue;
    best = { target: c, pos, dist: d };
    bestDist = d;
  }
  return best;
}

const emptySlot = () => ({
  type: -1,
  subType: -1,
  durationBase: 0,
  durationMod: 0,
  durationPerLevel: 0,
  chanceBase: 0,
  chanceMod: 0,
  chancePerLevel: 0,
  magnitudeBaseLow: 0,
  magnitudeBaseHigh: 0,
  magnitudeLevelBase: 0,
  magnitudeLevelHigh: 0,
  magnitudePerLevel: 0,
});

function makeChainSpell({ index, name, element, icon, effects }) {
  const padded = effects.map((e) => ({ ...emptySlot(), ...e }));
  while (padded.length < 3) padded.push(emptySlot());
  return {
    effects: padded.slice(0, 3),
    element,
    rangeType: CHAIN_RANGE_TYPE,
    name,
    icon,
    cost: 0,
    index,
    custom: true,
    dffChain: true,
  };
}

/**
 * 4 ready-made Chain spells offered by Mages Guild / Temple spell vendors and `give_chain_spells`.
 */
export function builtinChainSpells() {
  return [
    makeChainSpell({
      index: -2101,
      name: t('spell.dff.chainLightning', 'Chain Lightning'),
      element: 3, // Shock
      icon: 12,
      effects: [
        {
          type: 4,
          subType: 0, // Damage Health
          magnitudeBaseLow: 8,
          magnitudeBaseHigh: 18,
          magnitudeLevelBase: 2,
          magnitudeLevelHigh: 4,
          magnitudePerLevel: 1,
        },
      ],
    }),
    makeChainSpell({
      index: -2102,
      name: t('spell.dff.arcingFlame', 'Arcing Flame'),
      element: 0, // Fire
      icon: 1,
      effects: [
        {
          type: 4,
          subType: 0, // Damage Health
          magnitudeBaseLow: 7,
          magnitudeBaseHigh: 15,
          magnitudeLevelBase: 2,
          magnitudeLevelHigh: 3,
          magnitudePerLevel: 1,
        },
        {
          type: 1,
          subType: 0, // Continuous Damage Health
          durationBase: 2,
          durationMod: 1,
          durationPerLevel: 3,
          magnitudeBaseLow: 2,
          magnitudeBaseHigh: 4,
          magnitudeLevelBase: 1,
          magnitudeLevelHigh: 1,
          magnitudePerLevel: 3,
        },
      ],
    }),
    makeChainSpell({
      index: -2103,
      name: t('spell.dff.bitingFrostChain', 'Biting Frost Chain'),
      element: 1, // Frost
      icon: 3,
      effects: [
        {
          type: 4,
          subType: 0, // Damage Health
          magnitudeBaseLow: 6,
          magnitudeBaseHigh: 14,
          magnitudeLevelBase: 2,
          magnitudeLevelHigh: 3,
          magnitudePerLevel: 1,
        },
        {
          type: 4,
          subType: 1, // Damage Fatigue
          magnitudeBaseLow: 8,
          magnitudeBaseHigh: 14,
          magnitudeLevelBase: 2,
          magnitudeLevelHigh: 3,
          magnitudePerLevel: 1,
        },
      ],
    }),
    makeChainSpell({
      index: -2104,
      name: t('spell.dff.chainMend', 'Chain Mend'),
      element: 4, // Magic
      icon: 10,
      effects: [
        {
          type: 10,
          subType: 8, // Heal Health
          magnitudeBaseLow: 10,
          magnitudeBaseHigh: 20,
          magnitudeLevelBase: 2,
          magnitudeLevelHigh: 4,
          magnitudePerLevel: 1,
        },
      ],
    }),
  ];
}
