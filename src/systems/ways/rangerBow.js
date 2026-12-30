// @ts-check
// ═══════════════════════════════════════════════════════════════════
// WAYS OF TAMRIEL — RANGER BOW CADENCE & DUAL-CORE COMBAT (W2)
//
// - Hunter's Cadence (`feat:dff-way-ranger-bow`: 'full' | 'subtle' | 'off'):
//   * Short Bow (129): snap <0.30s (-10%), sweet 0.35–1.05s, overhold >=2.8s (2.0/1.2/0 FP/s)
//   * Long Bow  (130): snap <0.45s (-15%), sweet 0.55–1.45s, overhold >=3.4s (2.5/1.5/0 FP/s)
//   * BowDrawback = False parity: 0.35s post-refill rhythm window after bowPaceMark fills
// - 4-mode combatStamina integration via registerWayStaminaMod('ways:rangerBow', ...)
//   * Zero over-hold drain in 'classic' / 'classicPlus'
//   * Zero Winded double penalty (triggerWinded: false while draining; single cancel on 0 FP)
// - Dual-core rangerBowCombatMods() consumed identically by formulas.js & pcaao.js
// - Bow Ambush post-core cap <= 2.25x (outside BLOW_TOPS.ways = 45)
// - Deterministic Pinning/Hamstring Shot on moving/charging foes (no fragile hitY!)
// - Interrupt Shot K_ARROW 1.0 (1.3 for #771 Silver-Bodkin)
// - drainFoeFatigue x Enhanced AI OFF fallback: forceStaggerFoe (5s per-foe CD)
// ═══════════════════════════════════════════════════════════════════

import { WEAPONS } from '../../characters/weapons.js';
import { getPref } from '../uiPrefs.js';
import { prefersReducedMotion } from '../hitFlash.js';
import { FATIGUE_MULTIPLIER } from '../effects.js';
import {
  isCombatStaminaActive,
  isLightStaminaOn,
  noteStaminaSpend,
  registerWayStaminaMod,
} from '../../combat/combatStamina.js';
import { windupHolds, forceStaggerFoe, tacticsSwitchOn, tacticsNow } from '../../ai/tactics.js';
import { drainFoeFatigue, drainLeavesEmpty } from '../../characters/enemy/foeFatigue.js';
import { registerRangerBowCombatHook } from '../../combat/formulas.js';
import { t } from '../textManager.js';
import { waysMasterOn, wayFeatureOn, registerWaysCleanupHandler } from './waysStore.js';
import { isWayActive, wayRank } from './waysCore.js';
import { quarryCombatMods, QUARRY_AMBUSH_MAX_MULT, QUARRY_ARMOR_PIERCE_MAX } from './rangerTracking.js';
import { rangerArrowHitMods, STANDARD_ARROW_TEMPLATE } from './rangerArrows.js';

export const BOW_CADENCE_CONST = Object.freeze({
  short: Object.freeze({
    snapMaxS: 0.30,
    snapDmgMultFull: 0.90,
    snapDmgMultSubtle: 0.95,
    sweetMinS: 0.35,
    sweetMaxS: 1.05,
    overHoldStartS: 2.80,
    overHoldFpPerSec: 2.0,
    overHoldLightFpPerSec: 1.2,
  }),
  long: Object.freeze({
    snapMaxS: 0.45,
    snapDmgMultFull: 0.85,
    snapDmgMultSubtle: 0.92,
    sweetMinS: 0.55,
    sweetMaxS: 1.45,
    overHoldStartS: 3.40,
    overHoldFpPerSec: 2.5,
    overHoldLightFpPerSec: 1.5,
  }),
  noDrawbackWindowS: 0.35,
  sweetFull: Object.freeze({
    dmgMult: 1.15,
    toHitBonus: 12,
    spreadMult: 0.0,
    speedMult: 1.25,
    poiseMult: 1.35,
  }),
  sweetSubtle: Object.freeze({
    dmgMult: 1.08,
    toHitBonus: 6,
    spreadMult: 0.35,
    speedMult: 1.12,
    poiseMult: 1.20,
  }),
  zoomDeg: -6,
  pinningSlowMult: 0.60,
  pinningSlowS: 4.0,
  pinningFatigueFp: 18,
  classicExhaustStaggerS: 1.0,
  classicExhaustCooldownS: 5.0,
  slowMoMinRangeM: 18,
  slowMoCooldownS: 5.0,
});

const VALID_BOW_MODES = new Set(['full', 'subtle', 'off']);

/** Live `feat:dff-way-ranger-bow` mode (`'full' | 'subtle' | 'off'`). Never cached at boot. */
export function rangerBowMode() {
  if (!waysMasterOn() || !wayFeatureOn('ranger')) return 'off';
  const v = String(getPref('dffWayRangerBow') ?? 'full');
  return VALID_BOW_MODES.has(v) ? v : 'full';
}

/** True when Hunter's Cadence is active (`'full'` or `'subtle'`). */
export function isRangerBowActive() {
  return rangerBowMode() !== 'off';
}

function bowProfileFor(weapon) {
  return weapon?.templateIndex === WEAPONS.Short_Bow ? BOW_CADENCE_CONST.short : BOW_CADENCE_CONST.long;
}

// ── Live Draw & Rhythm State (Zero-GC Singleton) ─────────────────────────────

const _cadence = {
  drawing: false,
  bowTemplate: WEAPONS.Long_Bow,
  drawTimeS: 0,
  inSweetSpot: false,
  sweetPhase01: 0,
  overHolding: false,
  cancelledByFatigue: false,
  // BowDrawback = False rhythm tracking (0.35s window after bowPaceMark finishes filling)
  lastPaceFilled: 1,
  noDrawbackReadyLeftS: 0,
  // Last sampled release snapshot (carried onto shot)
  lastRelease: null,
  // Zoom target (degrees, 0..-6)
  zoomDeg: 0,
  // Long-range kill slow-mo cooldown (seconds)
  slowMoReadyAtS: 0,
  clockS: 0,
};

/** Resets transient bow cadence state on scene reset / QuickLoad / Ways off. */
export function resetBowCadence() {
  _cadence.drawing = false;
  _cadence.drawTimeS = 0;
  _cadence.inSweetSpot = false;
  _cadence.sweetPhase01 = 0;
  _cadence.overHolding = false;
  _cadence.cancelledByFatigue = false;
  _cadence.lastPaceFilled = 1;
  _cadence.noDrawbackReadyLeftS = 0;
  _cadence.lastRelease = null;
  _cadence.zoomDeg = 0;
  _cadence.slowMoReadyAtS = 0;
}

/**
 * Steps Hunter's Cadence draw timer, BowDrawback=False rhythm window, and 4-mode over-hold stamina drain.
 * @param {number} dt unscaled real seconds
 * @param {{
 *   paused?: boolean,
 *   drawing?: boolean,
 *   bowDrawback?: boolean,
 *   weapon?: any,
 *   entity?: any,
 *   paceFilled?: number,
 *   quarryMarked?: boolean,
 *   quarryTarget?: any,
 *   onCancelDraw?: () => void,
 *   onSweetSpotEnter?: () => void,
 *   say?: (msg: string) => void,
 *   prefersReducedMotion?: boolean,
 *   combatFeelScale?: number,
 * }} ctx
 */
export function updateBowDrawCadence(dt, ctx = {}) {
  if (ctx.paused || !(dt > 0)) return bowCadenceVisualState();
  _cadence.clockS += dt;
  const mode = rangerBowMode();
  if (mode === 'off') {
    _cadence.drawing = false;
    _cadence.inSweetSpot = false;
    _cadence.overHolding = false;
    _cadence.zoomDeg = 0;
    return bowCadenceVisualState();
  }

  const prof = bowProfileFor(ctx.weapon);
  const bowDrawback = ctx.bowDrawback !== false;
  const qMods = ctx.quarryTarget
    ? quarryCombatMods(ctx.entity, ctx.quarryTarget, { staminaMode: isLightStaminaOn() ? 'light' : isCombatStaminaActive() ? 'combat' : 'classic' })
    : (ctx.quarryMarked ? { sweetSpotWindowMult: 1.15, overHoldDrainMult: 0.80 } : { sweetSpotWindowMult: 1.0, overHoldDrainMult: 1.0 });

  const sweetSpan = (prof.sweetMaxS - prof.sweetMinS) * qMods.sweetSpotWindowMult;
  const sweetMax = prof.sweetMinS + sweetSpan;

  if (!bowDrawback) {
    // BowDrawback = False: watch bowPaceMark refill transition (<1 -> >=1) to open 0.35s rhythm window
    const filled = Number.isFinite(ctx.paceFilled) ? /** @type {number} */ (ctx.paceFilled) : 1;
    if (_cadence.lastPaceFilled < 1 && filled >= 1) {
      _cadence.noDrawbackReadyLeftS = BOW_CADENCE_CONST.noDrawbackWindowS * qMods.sweetSpotWindowMult;
      ctx.onSweetSpotEnter?.();
    } else if (_cadence.noDrawbackReadyLeftS > 0) {
      _cadence.noDrawbackReadyLeftS = Math.max(0, _cadence.noDrawbackReadyLeftS - dt);
    }
    _cadence.lastPaceFilled = filled;
    _cadence.drawing = false;
    _cadence.drawTimeS = 0;
    _cadence.overHolding = false;
    _cadence.inSweetSpot = _cadence.noDrawbackReadyLeftS > 0;
    _cadence.sweetPhase01 = _cadence.inSweetSpot
      ? Math.max(0, Math.min(1, _cadence.noDrawbackReadyLeftS / (BOW_CADENCE_CONST.noDrawbackWindowS * qMods.sweetSpotWindowMult)))
      : 0;
    _cadence.zoomDeg = 0;
    return bowCadenceVisualState();
  }

  // BowDrawback = True: track held draw duration
  const wasSweet = _cadence.inSweetSpot;
  if (ctx.drawing) {
    if (!_cadence.drawing) {
      _cadence.drawing = true;
      _cadence.drawTimeS = 0;
      _cadence.cancelledByFatigue = false;
      _cadence.bowTemplate = ctx.weapon?.templateIndex ?? WEAPONS.Long_Bow;
    }
    _cadence.drawTimeS += dt;
    const tNow = _cadence.drawTimeS;
    _cadence.inSweetSpot = tNow >= prof.sweetMinS && tNow <= sweetMax;
    _cadence.sweetPhase01 = _cadence.inSweetSpot
      ? Math.max(0, Math.min(1, (tNow - prof.sweetMinS) / Math.max(0.05, sweetSpan)))
      : 0;
    if (_cadence.inSweetSpot && !wasSweet) {
      ctx.onSweetSpotEnter?.();
    }

    // Subtle draw zoom (-6 deg), respecting prefersReducedMotion and combatFeelScale
    const reduced = ctx.prefersReducedMotion ?? prefersReducedMotion();
    const prefFeel = getPref('combatFeel');
    const liveFeelScale = prefFeel === 'off' ? 0 : prefFeel === 'subtle' ? 0.55 : 1;
    const feelScale = Number.isFinite(ctx.combatFeelScale)
      ? Math.max(0, Math.min(1, /** @type {number} */ (ctx.combatFeelScale)))
      : liveFeelScale;
    const zoomTarget = reduced || feelScale <= 0
      ? 0
      : BOW_CADENCE_CONST.zoomDeg * feelScale * Math.min(1, tNow / prof.sweetMinS);
    if (reduced || feelScale <= 0) {
      _cadence.zoomDeg = 0;
    } else {
      const alpha = Math.min(1, dt * 14);
      _cadence.zoomDeg += (zoomTarget - _cadence.zoomDeg) * alpha;
    }

    // Over-hold stamina drain (4-mode combatStamina contract):
    // - 'classic' / 'classicPlus': ZERO over-hold drain!
    // - 'combat' / 'light': drain FP/s with triggerWinded: false; on 0 FP cancel once + triggerWinded: true
    _cadence.overHolding = tNow >= prof.overHoldStartS;
    if (_cadence.overHolding && isCombatStaminaActive() && ctx.entity && !_cadence.cancelledByFatigue) {
      const fpPerSec = (isLightStaminaOn() ? prof.overHoldLightFpPerSec : prof.overHoldFpPerSec) * qMods.overHoldDrainMult;
      const rawDrain = Math.max(1, Math.round(fpPerSec * dt * FATIGUE_MULTIPLIER));
      ctx.entity.fatigue = Math.max(0, (ctx.entity.fatigue ?? 0) - rawDrain);
      noteStaminaSpend(ctx.entity, rawDrain, { triggerWinded: false, combatAction: true });
      if ((ctx.entity.fatigue ?? 0) <= 0) {
        _cadence.cancelledByFatigue = true;
        _cadence.drawing = false;
        _cadence.inSweetSpot = false;
        _cadence.overHolding = false;
        _cadence.zoomDeg = 0;
        // Single clean Winded trigger + draw cancel (zero double penalty with exhaustedSwingSpeedMult/exhaustedDamageMult)
        noteStaminaSpend(ctx.entity, 1, { triggerWinded: true, combatAction: true });
        ctx.onCancelDraw?.();
        ctx.say?.(t('ways.bow.overHoldCancel', 'Your arms give out; the bowstring slackens.'));
      }
    }
  } else {
    _cadence.drawing = false;
    _cadence.inSweetSpot = false;
    _cadence.sweetPhase01 = 0;
    _cadence.overHolding = false;
    if (ctx.prefersReducedMotion || prefersReducedMotion() || getPref('combatFeel') === 'off') {
      _cadence.zoomDeg = 0;
    } else if (Math.abs(_cadence.zoomDeg) > 0.01) {
      const alpha = Math.min(1, dt * 16);
      _cadence.zoomDeg *= 1 - alpha;
      if (Math.abs(_cadence.zoomDeg) <= 0.02) _cadence.zoomDeg = 0;
    } else {
      _cadence.zoomDeg = 0;
    }
  }

  return bowCadenceVisualState();
}

const NEUTRAL_RELEASE = Object.freeze({
  state: 'off',
  dmgMult: 1.0,
  toHitBonus: 0,
  spreadMult: 1.0,
  speedMult: 1.0,
  poiseMult: 1.0,
  isSweetSpot: false,
  isSnap: false,
  cancelRRHoldPenalty: false,
});

/**
 * Evaluates the cadence outcome when a bow arrow is released.
 * Supports both `BowDrawback = True` (explicit `drawTimeS` or live `_cadence.drawTimeS`)
 * and `BowDrawback = False` (`0.35s` post-refill rhythm window).
 * @param {{
 *   weapon?: any,
 *   drawTimeS?: number,
 *   bowDrawback?: boolean,
 *   noDrawbackWindowActive?: boolean,
 *   quarrySweetMult?: number,
 * }} [ctx]
 */
export function sampleBowReleaseCadence(ctx = {}) {
  const mode = rangerBowMode();
  if (mode === 'off') {
    _cadence.lastRelease = NEUTRAL_RELEASE;
    return NEUTRAL_RELEASE;
  }
  const prof = bowProfileFor(ctx.weapon);
  const sweetCfg = mode === 'subtle' ? BOW_CADENCE_CONST.sweetSubtle : BOW_CADENCE_CONST.sweetFull;
  const bowDrawback = ctx.bowDrawback !== false;
  const sweetMult = Number.isFinite(ctx.quarrySweetMult) ? Math.max(1, /** @type {number} */ (ctx.quarrySweetMult)) : 1.0;

  if (!bowDrawback) {
    const inRhythm = ctx.noDrawbackWindowActive ?? (_cadence.noDrawbackReadyLeftS > 0);
    _cadence.noDrawbackReadyLeftS = 0;
    if (inRhythm) {
      const res = {
        state: 'sweet',
        dmgMult: sweetCfg.dmgMult,
        toHitBonus: sweetCfg.toHitBonus,
        spreadMult: sweetCfg.spreadMult,
        speedMult: sweetCfg.speedMult,
        poiseMult: sweetCfg.poiseMult,
        isSweetSpot: true,
        isSnap: false,
        cancelRRHoldPenalty: true,
      };
      _cadence.lastRelease = res;
      return res;
    }
    const res = {
      ...NEUTRAL_RELEASE,
      state: 'normal',
      cancelRRHoldPenalty: true,
    };
    _cadence.lastRelease = res;
    return res;
  }

  const drawS = Number.isFinite(ctx.drawTimeS) ? /** @type {number} */ (ctx.drawTimeS) : _cadence.drawTimeS;
  const sweetSpan = (prof.sweetMaxS - prof.sweetMinS) * sweetMult;
  const sweetMax = prof.sweetMinS + sweetSpan;

  let res;
  if (drawS < prof.snapMaxS) {
    res = {
      state: 'snap',
      dmgMult: mode === 'subtle' ? prof.snapDmgMultSubtle : prof.snapDmgMultFull,
      toHitBonus: 0,
      spreadMult: 1.0,
      speedMult: 1.0,
      poiseMult: 1.0,
      isSweetSpot: false,
      isSnap: true,
      cancelRRHoldPenalty: true,
    };
  } else if (drawS >= prof.sweetMinS && drawS <= sweetMax) {
    res = {
      state: 'sweet',
      dmgMult: sweetCfg.dmgMult,
      toHitBonus: sweetCfg.toHitBonus,
      spreadMult: sweetCfg.spreadMult,
      speedMult: sweetCfg.speedMult,
      poiseMult: sweetCfg.poiseMult,
      isSweetSpot: true,
      isSnap: false,
      cancelRRHoldPenalty: true,
    };
  } else if (drawS >= prof.overHoldStartS) {
    res = {
      state: 'overhold',
      dmgMult: 1.0,
      toHitBonus: 0,
      spreadMult: 1.0,
      speedMult: 1.0,
      poiseMult: 1.0,
      isSweetSpot: false,
      isSnap: false,
      cancelRRHoldPenalty: true,
    };
  } else {
    res = {
      state: 'normal',
      dmgMult: 1.0,
      toHitBonus: 0,
      spreadMult: 1.0,
      speedMult: 1.0,
      poiseMult: 1.0,
      isSweetSpot: false,
      isSnap: false,
      cancelRRHoldPenalty: true,
    };
  }

  _cadence.lastRelease = res;
  return res;
}

/** Visual readout for `bowPaceMark.js` (golden sweet-spot pulse) & camera zoom (`-6 deg`). */
export function bowCadenceVisualState() {
  return {
    active: isRangerBowActive(),
    drawing: _cadence.drawing,
    inSweetSpot: _cadence.inSweetSpot,
    sweetPhase01: _cadence.sweetPhase01,
    overHolding: _cadence.overHolding,
    zoomDeg: _cadence.zoomDeg,
    drawTimeS: _cadence.drawTimeS,
    lastRelease: _cadence.lastRelease,
  };
}

/** Smoothly damped camera vertical FOV delta in radians for Hunter's Cadence bow draw (`-6 deg` max).
 *  Strictly returns `0` when Hunter's Cadence is off, `prefersReducedMotion()` is on, or `combatFeel` is `'off'`. */
export function bowCadenceFovRad() {
  if (!isRangerBowActive() || prefersReducedMotion() || getPref('combatFeel') === 'off') return 0;
  const deg = _cadence.zoomDeg;
  if (!Number.isFinite(deg) || Math.abs(deg) < 1e-4) return 0;
  return (deg * Math.PI) / 180;
}

// ── Dual-Core Combat Helper (`formulas.js` + `pcaao.js`) ─────────────────────

const NEUTRAL_BOW_COMBAT = Object.freeze({
  active: false,
  toHitBonus: 0,
  dmgMult: 1.0,
  ambushMult: 1.0,
  armorPiercePct: 0,
  materialOverride: null,
  cancelRRHoldPenalty: false,
  arrowMods: null,
  quarryMods: null,
});

/**
 * Dual-core Ranger bow/arrow combat modifier summary consumed by BOTH `formulas.js` AND `pcaao.js`.
 * - Replaces RR `advancedArchery` hold-decay when cadence is active (`cancelRRHoldPenalty`).
 * - Applies Sweet-Spot / Snap multipliers, custom arrow `#770..#775` bonuses & rank-scaled Silver-Bodkin
 *   material override, Quarry to-hit & armor pierce (capped at 0.50 total).
 * - Computes post-core Bow Ambush multiplier (`crouching && unaware`): `1.5x -> 2.0x` (scaled by Quarry,
 *   strictly clamped `<= 2.25x` so `BLOW_TOPS.ways = 45` never clips it).
 * @param {any} attacker
 * @param {any} target
 * @param {any} weapon
 * @param {{
 *   arrowTemplate?: number,
 *   cadence?: any,
 *   unaware?: boolean,
 *   crouching?: boolean,
 *   isInterrupt?: boolean,
 *   nowMs?: number,
 * }} [ctx]
 */
export function rangerBowCombatMods(attacker, target, weapon, ctx = {}) {
  if (!attacker?.isPlayer || attacker.peer || !waysMasterOn()) return NEUTRAL_BOW_COMBAT;
  const tpl = weapon?.templateIndex ?? -1;
  const isBow = tpl === WEAPONS.Short_Bow || tpl === WEAPONS.Long_Bow;
  if (!isBow) return NEUTRAL_BOW_COMBAT;

  const rangerActive = isWayActive('ranger');
  const rank = rangerActive ? wayRank('ranger') : 0;
  const cadence = ctx.cadence ?? null;
  const arrowTpl = Number.isInteger(ctx.arrowTemplate) ? /** @type {number} */ (ctx.arrowTemplate) : STANDARD_ARROW_TEMPLATE;
  const arrowMods = rangerArrowHitMods(arrowTpl, attacker, target, { weapon, rank, isInterrupt: ctx.isInterrupt });
  const qMods = quarryCombatMods(attacker, target, {
    unaware: Boolean(ctx.unaware),
    nowMs: ctx.nowMs,
    basePiercePct: arrowMods.armorPiercePct,
    staminaMode: isLightStaminaOn() ? 'light' : isCombatStaminaActive() ? 'combat' : 'classic',
  });

  const toHitBonus = (cadence?.toHitBonus ?? 0) + (qMods.toHitBonus ?? 0);
  const dmgMult = (cadence?.dmgMult ?? 1.0) * (arrowMods.dmgMult ?? 1.0);
  const armorPiercePct = Math.min(
    QUARRY_ARMOR_PIERCE_MAX,
    (arrowMods.armorPiercePct ?? 0) + (qMods.armorPiercePct ?? 0),
  );

  // Bow Ambush: crouching + unaware target -> 1.5x (Rank I..III) / 2.0x (Rank IV+), combined with Quarry <= 2.25x
  let ambushMult = 1.0;
  const crouching = Boolean(ctx.crouching ?? attacker.isCrouching);
  if (rangerActive && crouching && ctx.unaware) {
    const baseAmbush = rank >= 4 ? 2.0 : 1.5;
    ambushMult = Math.min(QUARRY_AMBUSH_MAX_MULT, baseAmbush * (qMods.ambushDmgMult || 1.0));
  } else if (rangerActive && ctx.unaware && qMods.marked && qMods.ambushDmgMult > 1) {
    ambushMult = Math.min(QUARRY_AMBUSH_MAX_MULT, qMods.ambushDmgMult);
  }

  return {
    active: true,
    toHitBonus,
    dmgMult,
    ambushMult,
    armorPiercePct,
    materialOverride: arrowMods.materialOverride,
    cancelRRHoldPenalty: Boolean(cadence?.cancelRRHoldPenalty || isRangerBowActive()),
    arrowMods,
    quarryMods: qMods,
  };
}

// ── Per-Foe Enhanced AI OFF Exhaustion Fallback & Special Shot Effects ───────

/** @type {WeakMap<object, number>} */
let _classicExhaustReadyAt = new WeakMap();

/**
 * Drains enemy fatigue in raw (`x64`) units.
 * When `Enhanced AI` (`tacticsSwitchOn()`) is ON, routes to canonical `drainFoeFatigue` -> `exhaustionStagger`.
 * When `Enhanced AI` is OFF (`Classic DFU`), falls back to `forceStaggerFoe(ai, entity, 1.0, { source: 'exhaust' })`
 * gated by a 5-second per-foe cooldown so fatigue arrows & pinning shots stay impactful in Classic DFU!
 * @param {any} foe
 * @param {number} rawAmount
 * @param {{ nowS?: number }} [opts]
 */
export function drainFoeFatigueWithClassicFallback(foe, rawAmount, opts = {}) {
  if (!foe?.entity || !(rawAmount > 0)) return false;
  if (tacticsSwitchOn()) {
    return drainFoeFatigue(foe, rawAmount);
  }
  const emptied = drainLeavesEmpty(foe, rawAmount);
  if (!emptied || !foe.ai) return false;
  const nowS = Number.isFinite(opts.nowS) ? /** @type {number} */ (opts.nowS) : tacticsNow();
  const key = foe.entity;
  const readyAt = _classicExhaustReadyAt.get(key) ?? -Infinity;
  if (nowS < readyAt) return false;
  const staggered = forceStaggerFoe(foe.ai, foe.entity, BOW_CADENCE_CONST.classicExhaustStaggerS, { source: 'exhaust' });
  if (staggered) {
    _classicExhaustReadyAt.set(key, nowS + BOW_CADENCE_CONST.classicExhaustCooldownS);
  }
  return staggered;
}

/**
 * Computes the effective Interrupt Shot `K_ARROW` weight BEFORE `dealDamage` runs so
 * `blowK({ kind: 'arrow' })` honors Sweet-Spot (`1.0`) and `#771` Silver-Bodkin (`0.75` / `1.3` interrupt).
 * @param {any} foe
 * @param {any} attacker
 * @param {number} [arrowTemplate]
 * @param {any} [cadence]
 */
export function rangerArrowInterruptK(foe, attacker, arrowTemplate = STANDARD_ARROW_TEMPLATE, cadence = null) {
  if (!foe || !attacker?.isPlayer || !waysMasterOn()) return 0.5;
  const arrowTpl = Number.isInteger(arrowTemplate) ? arrowTemplate : STANDARD_ARROW_TEMPLATE;
  const winding = windupHolds(foe.ai);
  if (winding) {
    if (arrowTpl === 771) return 1.3;
    if (cadence?.isSweetSpot) return 1.0;
  } else if (arrowTpl === 771) {
    return 0.75;
  }
  return 0.5;
}

/**
 * Applies post-hit Ranger special shot effects:
 * - Deterministic Pinning / Hamstring Shot (Rank II+, Sweet-Spot on moving/charging foe)
 * - Interrupt Shot K_ARROW boost (1.0 Sweet-Spot / 1.3 #771 Silver-Bodkin)
 * - Custom arrow stamina drain & slow/bleed/poison/flare hooks
 * @param {{
 *   foe: any,
 *   attacker: any,
 *   damage: number,
 *   arrowTemplate?: number,
 *   cadence?: any,
 *   distanceM?: number,
 *   killed?: boolean,
 *   isOnline?: boolean,
 *   triggerSlowMo?: (durationS?: number, scale?: number) => void,
 *   say?: (msg: string) => void,
 *   nowS?: number,
 * }} ctx
 */
export function resolveRangerArrowHitEffects(ctx) {
  const { foe, attacker, damage } = ctx;
  const out = { pinned: false, interruptK: 0.5, exhaustedStagger: false, slowMoTriggered: false };
  if (!foe || !attacker?.isPlayer || !(damage > 0) || !waysMasterOn()) return out;

  const arrowTpl = Number.isInteger(ctx.arrowTemplate) ? /** @type {number} */ (ctx.arrowTemplate) : STANDARD_ARROW_TEMPLATE;
  const cadence = ctx.cadence ?? null;
  const rangerActive = isWayActive('ranger');
  const rank = rangerActive ? wayRank('ranger') : 0;
  const nowS = Number.isFinite(ctx.nowS) ? /** @type {number} */ (ctx.nowS) : tacticsNow();

  // 1. Interrupt Shot K_ARROW override when foe is winding up
  const winding = windupHolds(foe.ai);
  if (winding) {
    if (arrowTpl === 771) out.interruptK = 1.3;
    else if (cadence?.isSweetSpot) out.interruptK = 1.0;
  } else if (arrowTpl === 771) {
    out.interruptK = 0.75;
  }

  // 2. Deterministic Pinning / Hamstring Shot (Rank II+, Sweet-Spot on moving or charging foe)
  const foeMovingOrCharging = Boolean(foe.ai?.moving || foe.ai?._tac?.state === 'dash');
  if (rangerActive && rank >= 2 && cadence?.isSweetSpot && foeMovingOrCharging && foe.ai) {
    const prevSlow = foe.ai.slowUntil > nowS ? (Number(foe.ai.slowMult) || 1) : 1;
    foe.ai.slowUntil = Math.max(Number(foe.ai.slowUntil) || 0, nowS + BOW_CADENCE_CONST.pinningSlowS);
    foe.ai.slowMult = Math.min(prevSlow, BOW_CADENCE_CONST.pinningSlowMult);
    out.pinned = true;
    const stag = drainFoeFatigueWithClassicFallback(foe, BOW_CADENCE_CONST.pinningFatigueFp * FATIGUE_MULTIPLIER, { nowS });
    if (stag) out.exhaustedStagger = true;
    ctx.say?.(t('ways.bow.pinningShot', 'Hamstring shot slows {target}!', { target: foe.entity?.name ?? 'target' }));
  }

  // 3. Arrow-specific fatigue drain (#772 Venom-Barbed / #774 Hoarfrost) + Hoarfrost slow
  const aMods = rangerArrowHitMods(arrowTpl, attacker, foe.entity, { rank, isInterrupt: winding });
  if (aMods.frostAoe && foe.ai) {
    const prevSlow = foe.ai.slowUntil > nowS ? (Number(foe.ai.slowMult) || 1) : 1;
    foe.ai.slowUntil = Math.max(Number(foe.ai.slowUntil) || 0, nowS + aMods.frostAoe.slowS);
    foe.ai.slowMult = Math.min(prevSlow, aMods.frostAoe.slowMult);
  }
  if (aMods.staminaDrainFp > 0) {
    const stag = drainFoeFatigueWithClassicFallback(foe, aMods.staminaDrainFp * FATIGUE_MULTIPLIER, { nowS });
    if (stag) out.exhaustedStagger = true;
  }

  // 4. Long-range lethal crit micro slow-mo (>18m, 5s CD, !online)
  if (
    ctx.killed &&
    !ctx.isOnline &&
    cadence?.isSweetSpot &&
    Number.isFinite(ctx.distanceM) &&
    /** @type {number} */ (ctx.distanceM) >= BOW_CADENCE_CONST.slowMoMinRangeM &&
    _cadence.clockS >= _cadence.slowMoReadyAtS
  ) {
    _cadence.slowMoReadyAtS = _cadence.clockS + BOW_CADENCE_CONST.slowMoCooldownS;
    ctx.triggerSlowMo?.(0.28, 0.35);
    out.slowMoTriggered = true;
  }

  return out;
}

// ── 4-Mode Combat Stamina Registration ───────────────────────────────────────

registerRangerBowCombatHook(rangerBowCombatMods);

registerWayStaminaMod('ways:rangerBow', (entity, ctx) => {
  if (!entity?.isPlayer || entity.peer || !waysMasterOn() || !isWayActive('ranger')) return null;
  if (ctx?.kind === 'swing') {
    const tpl = ctx.weapon?.templateIndex ?? -1;
    if (tpl === WEAPONS.Short_Bow || tpl === WEAPONS.Long_Bow) {
      // Subtle Ranger bow swing efficiency: -3%/rank (up to -15% at V)
      const rank = wayRank('ranger');
      return { swingMult: Math.max(0.85, 1 - rank * 0.03) };
    }
  }
  return null;
});

registerWaysCleanupHandler('rangerBow:transient', (scope) => {
  if (scope === 'all' || scope === 'scene' || scope === 'restore' || scope === 'ranger') {
    resetBowCadence();
    _classicExhaustReadyAt = new WeakMap();
  }
});
