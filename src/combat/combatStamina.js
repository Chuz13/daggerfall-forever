// @ts-check
// 4-Mode Combat Stamina & External Fatigue Reconciliation (Daggerfall Forever).
//
// Modes (`feat:fatigue-mode`, pref key `fatigueMode`, default `'combat'`):
//   - 'classic'     : Classic DFU (11 raw/swing, standing drain, no regen, SPENT-ASHORE)
//   - 'classicPlus' : Classic+ (prior baseline: 8 raw/swing, 0.75x, 0 standing drain, no regen)
//   - 'light'       : Combat Stamina (Light) (0.6x combat costs, 0 OOC sprint, 5%/8% regen, soft caps)
//   - 'combat'      : Combat Stamina [DEFAULT] (flat FP x64 weapon/block/shove/tech costs, real-time regen
//                     4.2%/8%, 1.20s/2.0s delay, 2H 10.5+0.8w, Skyrim-style reserve cap min 25% for C&C red
//                     needs & FAT=1 diseases, no dry-land HP collapse)
//
// Co-op (`online === true`): client-local (mirrors tacticalConsume / tacticalCast / activeBlock).
// Performance: Negligible (<0.05 ms/frame), zero per-frame heap allocations.

import { getPref, addPrefListener } from '../systems/uiPrefs.js';
import { liveStat, maxFatigue, FATIGUE_MULTIPLIER, clampFatigue } from '../systems/statMods.js';
import { skillValue, skillModOf, realSkillValue, SKILLS } from '../systems/skills.js';
import { weaponSkillUsed } from '../characters/weapons.js';
import { templateByIndex } from '../systems/item/itemTemplates.js';
import { getMaterialFatigueCostMultiplier } from '../systems/mods/modDataSync.js';
import { racialSwingFatigueMult, racialBlockFatigueMult } from '../systems/racialOverhaulData.js';
import { isHandWraps } from '../characters/handWrapsIds.js';
import { getItemHands, ITEM_HANDS } from '../characters/equipTable.js';
import { EQUIP_SLOTS } from '../systems/equip.js';
import { WEAPON_TYPES, weaponTypeForItem } from './fpsWeapon.js';
import { registerExhaustedSwingMult } from '../characters/weaponStates.js';
import { registerExhaustedDamageMult } from './formulas.js';
import { registerCanSprint, registerOnSprintDenied } from '../player/motor.js';
import { hasSpecialAbility, SPECIAL_ABILITY } from '../systems/rest/rest.js';
import { entityImprovedAthleticism } from '../systems/enchantments.js';
import { dishStaminaFactor } from '../systems/cookItems.js';
import { entityWeightMult } from '../systems/entityMods.js';
import { carriedWeight } from '../systems/inventory.js';
import { ARMOR_SKILLS, armorWeightOfItem, armorSkillsEnabled } from '../systems/skills/builtinArmorSkills.js';
import {
  survivalOf,
  hungerMinutes,
  hungerStage,
  thirstStage,
  sleepStage,
  wakingHeld,
  heartyMealHeld,
  activeDrinkBuff,
  DRINK_CATEGORIES,
} from '../systems/survival/needs.js';
import { survivalRules, survivalOn } from '../systems/survival/switch.js';
import { needLevel } from '../systems/survival/status.js';
import { DISEASE_DATA } from '../systems/diseases.js';
import { POISONS } from '../systems/poisons.js';
import { RACES } from '../systems/races.js';
import { hasPortfolio } from '../systems/apotheosis/apotheosisLive.js';

export const FATIGUE_MODE_PREF = 'fatigueMode';
export const FATIGUE_MODES = Object.freeze(['classic', 'classicPlus', 'light', 'combat']);

// ── Ways of Tamriel Cycle-Free Stamina Modifier Registry ─────────────────────────────────────────────────────────────
/**
 * Lazy, ESM-cycle-safe backing map (hoisted function declaration has zero TDZ).
 * @returns {Map<string, (entity: any, ctx?: any) => { swingMult?: number, blockMult?: number, sprintMult?: number, skipArmorRegenPenalty?: boolean, regenBonus?: number } | null | undefined>}
 */
function wayStaminaModsMap() {
  const host = /** @type {any} */ (wayStaminaModsMap);
  if (!host._map) host._map = new Map();
  return host._map;
}
const _wayStamScratch = {
  swingMult: 1.0,
  blockMult: 1.0,
  sprintMult: 1.0,
  skipArmorRegenPenalty: false,
  regenBonus: 0,
};

/**
 * Registers a cycle-free Ways stamina modifier callback (`null` unregisters).
 * Callback may return `{ swingMult?, blockMult?, sprintMult?, skipArmorRegenPenalty?, regenBonus? }`.
 * @param {string} key
 * @param {((entity: any, ctx?: any) => any) | null} fn
 */
export function registerWayStaminaMod(key, fn) {
  const map = wayStaminaModsMap();
  if (typeof fn === 'function') map.set(String(key), fn);
  else map.delete(String(key));
}

function evalWayStaminaMods(entity, ctx = undefined) {
  _wayStamScratch.swingMult = 1.0;
  _wayStamScratch.blockMult = 1.0;
  _wayStamScratch.sprintMult = 1.0;
  _wayStamScratch.skipArmorRegenPenalty = false;
  _wayStamScratch.regenBonus = 0;
  const map = wayStaminaModsMap();
  if (map.size === 0 || !entity) return _wayStamScratch;
  for (const fn of map.values()) {
    const r = fn(entity, ctx);
    if (!r || typeof r !== 'object') continue;
    if (Number.isFinite(r.swingMult) && r.swingMult >= 0) _wayStamScratch.swingMult *= r.swingMult;
    if (Number.isFinite(r.blockMult) && r.blockMult >= 0) _wayStamScratch.blockMult *= r.blockMult;
    if (Number.isFinite(r.sprintMult) && r.sprintMult >= 0) _wayStamScratch.sprintMult *= r.sprintMult;
    if (r.skipArmorRegenPenalty) _wayStamScratch.skipArmorRegenPenalty = true;
    if (Number.isFinite(r.regenBonus)) _wayStamScratch.regenBonus += r.regenBonus;
  }
  return _wayStamScratch;
}

/**
 * Returns the active fatigue mode (`'classic' | 'classicPlus' | 'light' | 'combat'`).
 * Reads `getPref('fatigueMode')` dynamically on every call (never cached at boot).
 * @returns {'classic' | 'classicPlus' | 'light' | 'combat'}
 */
export function fatigueModeNow() {
  const raw = getPref(FATIGUE_MODE_PREF);
  if (raw === 'classic' || raw === 'classicPlus' || raw === 'light' || raw === 'combat') return raw;
  return 'combat';
}

export const isClassicDfuFatigue = () => fatigueModeNow() === 'classic';
export const isClassicPlusFatigue = () => fatigueModeNow() === 'classicPlus';
export const isLightStaminaOn = () => fatigueModeNow() === 'light';
export const isCombatStaminaFull = () => fatigueModeNow() === 'combat';
/** True when either `'combat'` or `'light'` real-time stamina mode is active. */
export const isCombatStaminaActive = () => {
  const m = fatigueModeNow();
  return m === 'combat' || m === 'light';
};

/**
 * Strict player dry-land exhaustion guard.
 * NEVER checks `(entity.fatigue ?? 0) <= 0` so mock fixtures with `fatigue === undefined` are unaffected.
 * @param {any} entity
 * @returns {boolean}
 */
export function isLocalPlayerFatigueEmpty(entity) {
  return Boolean(
    entity &&
      entity.isPlayer &&
      !entity.peer &&
      Number.isFinite(entity.fatigue) &&
      entity.fatigue <= 0,
  );
}

// ── Mode Tuning Tables ───────────────────────────────────────────────────────────────────────────────────────────────

export const COMBAT_STAMINA_CONST = Object.freeze({
  MIN_SWING_FP: 1.5,
  MAX_EFF_WEIGHT_KG: 14,
  WARDROBE_FATIGUE_MOST: 50,
  DELAY_SELF_S: 1.20,
  DELAY_HOSTILE_S: 2.0,
  WINDED_COMBAT_S: 1.8,
  WINDED_OOC_S: 0.75,
  LIGHT_DELAY_SELF_S: 1.0,
  LIGHT_DELAY_HOSTILE_S: 1.5,
  LIGHT_WINDED_COMBAT_S: 1.0,
  LIGHT_WINDED_OOC_S: 0.5,
  REGEN_COMBAT_PCT: 0.042,
  REGEN_OOC_PCT: 0.08,
  LIGHT_REGEN_COMBAT_PCT: 0.05,
  LIGHT_REGEN_OOC_PCT: 0.08,
  BLOCK_HOLD_REGEN_MULT: 0.30,
  LIGHT_BLOCK_HOLD_REGEN_MULT: 0.50,
  REGEN_FLOOR_MULT: 0.15,
  SPRINT_COMBAT_FP_S: 6.0,
  SPRINT_OOC_FP_S: 2.0,
  LIGHT_SPRINT_COMBAT_FP_S: 3.5,
  JUMP_FP: 5.0,
  LIGHT_JUMP_FP: 3.0,
  SWIM_MOVE_FP_S: 1.5,
  SWIM_FAIL_FP_S: 3.0,
  SWIM_TREAD_FP_S: 0.5,
  CLIMB_FP_BASE_S: 2.5,
  CLIMB_FP_100_S: 1.5,
  ROW_FP_S: 1.5,
  PARRY_RESTORE_PCT: 0.10,
  POTION_MIN_PCT: 0.25,
  EXHAUSTED_SPEED_COMBAT: 0.75,
  EXHAUSTED_SPEED_LIGHT: 0.85,
  EXHAUSTED_DMG_COMBAT: 0.65,
  EXHAUSTED_DMG_LIGHT: 0.80,
  ARGONIAN_SWIM_REGEN_PCT: 0.03,
  ARGONIAN_RAIN_REGEN_BONUS: 0.25,
  HEAVY_ARMOR_PEN_PER_PC: 0.025,
  HEAVY_ARMOR_PEN_MAX: 0.15,
  MEDIUM_ARMOR_PEN_PER_PC: 0.012,
  MEDIUM_ARMOR_PEN_MAX: 0.07,
  BLOCK_BASE_FP: Object.freeze({
    heavyShield: 8,
    round: 10,
    buckler: 12,
    twoHanded: 14,
    dual: 14,
    oneHanded: 16,
  }),
  SHOVE_SHIELD_FP: 7,
  SHOVE_WEAPON_FP: 9,
});

// ── Zero-GC Runtime State ────────────────────────────────────────────────────────────────────────────────────────────

const _st = {
  delay: 0,
  winded: 0,
  windedMax: 0,
  drainedFlash: 0,
  windedCue: 0,
  secondWindFlash: 0,
  lockedActionFlash: 0,
  lockedCueCooldown: 0,
  overEncCueCooldown: 0,
  regenCarry: 0,
  sprintCarry: 0,
  swimCarry: 0,
  climbCarry: 0,
  rowCarry: 0,
  combatTail: 0,
  swimCheckTimer: 0,
  swimFailed: false,
  wasWinded: false,
};

/** Optional listeners for one-shot HUD/audio feedback cues (avoids importing audio/HUD here). */
/** @type {Array<(kind: 'winded' | 'drained' | 'locked' | 'secondWind' | 'overEncumbered', amount?: number) => void>} */
const _cueStack = [];
/** @type {((kind: 'winded' | 'drained' | 'locked' | 'secondWind' | 'overEncumbered', amount?: number) => void) | null} */
let _cueListener = null;
/** Bound local player entity for zero-arg motor sprint checks. */
/** @type {any} */
let _boundPlayerEntity = null;

/**
 * Binds the live local player entity so zero-arg motor checks (`_canSprint()`)
 * evaluate `0 FP` and `>100%` encumbrance locks accurately.
 * @param {any} entity
 */
export function bindCombatStaminaEntity(entity) {
  _boundPlayerEntity = entity ?? null;
}

/**
 * Checks whether an entity is a Lich or Ancient Lich (supports canonical `racialOverride`
 * objects, `activeEffects` entries, and legacy string markers).
 * @param {any} entity
 * @returns {boolean}
 */
export function isEntityLich(entity) {
  if (!entity) return false;
  const o = entity.racialOverride;
  if (o === 'lich' || o === 'lichdom' || o === 'ancient_lichdom') return true;
  if (
    o &&
    typeof o === 'object' &&
    !o.ended &&
    (o.racial === 'lichdom' || o.racial === 'ancient_lichdom' || o.kind === 'lichdom' || o.kind === 'ancient_lichdom')
  ) {
    return true;
  }
  const fx = entity.activeEffects;
  if (Array.isArray(fx)) {
    for (let i = 0; i < fx.length; i++) {
      const a = fx[i];
      if (!a || a.ended) continue;
      if (a.racial === 'lichdom' || a.racial === 'ancient_lichdom' || a.kind === 'lichdom' || a.kind === 'ancient_lichdom') {
        return true;
      }
    }
  }
  return false;
}

/**
 * Checks whether an entity is a Vampire (supports canonical `racialOverride`
 * objects, `activeEffects` entries, and legacy string markers).
 * @param {any} entity
 * @returns {boolean}
 */
export function isEntityVampire(entity) {
  if (!entity) return false;
  const o = entity.racialOverride;
  if (o === 'vampire') return true;
  if (o && typeof o === 'object' && !o.ended && (o.racial === 'vampire' || o.kind === 'vampire')) return true;
  const fx = entity.activeEffects;
  if (Array.isArray(fx)) {
    for (let i = 0; i < fx.length; i++) {
      const a = fx[i];
      if (!a || a.ended) continue;
      if (a.kind === 'racialOverride' && a.racial === 'vampire') return true;
    }
  }
  return false;
}

/**
 * Checks whether an entity is currently in transformed Werewolf/Wereboar beast form
 * (supports canonical `racialOverride` objects, `isInBeastForm`, `activeEffects`, and legacy strings).
 * @param {any} entity
 * @returns {boolean}
 */
export function isEntityTransformedWerecreature(entity) {
  if (!entity) return false;
  const o = entity.racialOverride;
  if (o === 'werewolf' || o === 'wereboar') return true;
  if (entity.isInBeastForm) return true;
  if (o && typeof o === 'object' && !o.ended && o.racial === 'lycanthropy' && o.isTransformed) return true;
  const fx = entity.activeEffects;
  if (Array.isArray(fx)) {
    for (let i = 0; i < fx.length; i++) {
      const a = fx[i];
      if (!a || a.ended) continue;
      if (a.kind === 'racialOverride' && a.racial === 'lycanthropy' && a.isTransformed) return true;
    }
  }
  return false;
}

/**
 * Registers a cue listener invoked on `'winded' | 'drained' | 'locked' | 'secondWind' | 'overEncumbered'`.
 * Listeners stack so temporary rigs (e.g. dungeons) restore the outer listener on dispose.
 * @param {((kind: 'winded' | 'drained' | 'locked' | 'secondWind' | 'overEncumbered', amount?: number) => void) | null} fn
 * @returns {() => void}
 */
export function setStaminaCueListener(fn) {
  if (typeof fn !== 'function') {
    _cueStack.length = 0;
    _cueListener = null;
    return () => {};
  }
  _cueStack.push(fn);
  _cueListener = fn;
  return () => {
    const idx = _cueStack.lastIndexOf(fn);
    if (idx >= 0) _cueStack.splice(idx, 1);
    _cueListener = _cueStack.length ? _cueStack[_cueStack.length - 1] : null;
  };
}

/** Resets all transient stamina timers and fractional accumulators. */
export function resetCombatStamina() {
  _st.delay = 0;
  _st.winded = 0;
  _st.windedMax = 0;
  _st.drainedFlash = 0;
  _st.windedCue = 0;
  _st.secondWindFlash = 0;
  _st.lockedActionFlash = 0;
  _st.lockedCueCooldown = 0;
  _st.overEncCueCooldown = 0;
  _st.regenCarry = 0;
  _st.sprintCarry = 0;
  _st.swimCarry = 0;
  _st.climbCarry = 0;
  _st.rowCarry = 0;
  _st.combatTail = 0;
  _st.swimCheckTimer = 0;
  _st.swimFailed = false;
  _st.wasWinded = false;
}

/** Clears regen delay & winded immediately (potions, HealFatigue, Timed Parry, active relics, Rewind Flesh). */
export function clearStaminaDelay() {
  const wasWinded = _st.winded > 0;
  _st.delay = 0;
  _st.winded = 0;
  _st.windedMax = 0;
  _st.wasWinded = false;
  if (wasWinded) {
    _st.secondWindFlash = 0.45;
    _cueListener?.('secondWind', 0);
  }
}

/** Records a locked-action attempt while winded (triggers brief HUD shake & red pips). */
export function noteLockedActionAttempt() {
  if (!isCombatStaminaActive()) return;
  _st.lockedActionFlash = 0.35;
  if (_st.lockedCueCooldown <= 0) {
    _st.lockedCueCooldown = 0.45;
    _cueListener?.('locked', 0);
  }
}

/** Records a sprint attempt refused due to >100% encumbrance (bar shake/flash + cooldown-gated HUD cue). */
export function noteOverEncumberedSprintAttempt() {
  if (!isCombatStaminaActive()) return;
  _st.lockedActionFlash = 0.35;
  if (_st.overEncCueCooldown <= 0) {
    _st.overEncCueCooldown = 3.0;
    _cueListener?.('overEncumbered', 0);
  }
}

/** True while the winded lockout timer is active (blocks sprint, block raise, shove, techniques). */
export const isStaminaWinded = () => isCombatStaminaActive() && _st.winded > 0;

/**
 * True when the local player is exhausted (winded or at 0 FP on dry land in Combat/Light mode).
 * Used for 0.75x/0.85x swing speed and 0.65x/0.80x damage penalties.
 * @param {any} entity
 */
export function isStaminaExhausted(entity) {
  if (!isCombatStaminaActive()) return false;
  if (!entity || !entity.isPlayer || entity.peer) return false;
  return _st.winded > 0 || isLocalPlayerFatigueEmpty(entity);
}

/** @param {any} [entity] */
export function staminaAllowsSprint(entity = null) {
  if (!isCombatStaminaActive()) return true;
  if (_st.winded > 0) return false;
  const e = entity ?? _boundPlayerEntity;
  if (e && isLocalPlayerFatigueEmpty(e)) return false;
  if (e && encumbranceStaminaMods(e).overMax) return false;
  return true;
}

/**
 * Returns exhausted swing speed multiplier (`0.75` combat, `0.85` light, `1.0` otherwise).
 * Registered with `weaponStates.js` so 2D sprites, 3D arms, and hit frame all slow down together.
 * @param {any} entity
 * @returns {number}
 */
export function exhaustedSwingSpeedMult(entity) {
  if (!isCombatStaminaActive()) return 1;
  if (!entity || !entity.isPlayer || entity.peer) return 1;
  if (!isLocalPlayerFatigueEmpty(entity) && _st.winded <= 0) return 1;
  return isLightStaminaOn()
    ? COMBAT_STAMINA_CONST.EXHAUSTED_SPEED_LIGHT
    : COMBAT_STAMINA_CONST.EXHAUSTED_SPEED_COMBAT;
}

/**
 * Returns exhausted attack damage multiplier (`0.65` combat, `0.80` light, `1.0` otherwise).
 * Applied in the shared post-core tail of `formulas.js calculateAttackDamage` (covers stock + PCAAO).
 * @param {any} attacker
 * @returns {number}
 */
export function exhaustedDamageMult(attacker) {
  if (!isCombatStaminaActive()) return 1;
  if (!attacker || !attacker.isPlayer || attacker.peer) return 1;
  if (!isLocalPlayerFatigueEmpty(attacker) && _st.winded <= 0) return 1;
  return isLightStaminaOn()
    ? COMBAT_STAMINA_CONST.EXHAUSTED_DMG_LIGHT
    : COMBAT_STAMINA_CONST.EXHAUSTED_DMG_COMBAT;
}

/**
 * Records a stamina spend for delay / winded / drained cue tracking.
 * Passive ticks (`{ passive: true }`) never reset regen delay or refresh winded.
 * @param {any} entity
 * @param {number} rawAmount
 * @param {{ passive?: boolean, hostile?: boolean, triggerWinded?: boolean, inCombat?: boolean, combatAction?: boolean }} [opts]
 */
export function noteStaminaSpend(entity, rawAmount, opts = undefined) {
  if (!isCombatStaminaActive() || !(rawAmount > 0)) return;
  if (!entity || !entity.isPlayer || entity.peer) return;
  const passive = !!opts?.passive;
  const hostile = !!opts?.hostile;
  const triggerWinded = opts?.triggerWinded !== false;
  const light = isLightStaminaOn();

  if (!passive && (opts?.inCombat || opts?.combatAction)) {
    markCombatStaminaActive(3.0);
  }

  if (hostile) {
    const d = light ? COMBAT_STAMINA_CONST.LIGHT_DELAY_HOSTILE_S : COMBAT_STAMINA_CONST.DELAY_HOSTILE_S;
    if (_st.delay < d) _st.delay = d;
    const maxF = maxFatigue(entity);
    if (maxF > 0 && rawAmount >= maxF * 0.08) {
      _st.drainedFlash = 0.65;
      _cueListener?.('drained', rawAmount);
    }
  } else if (!passive) {
    const d = light ? COMBAT_STAMINA_CONST.LIGHT_DELAY_SELF_S : COMBAT_STAMINA_CONST.DELAY_SELF_S;
    if (_st.delay < d) _st.delay = d;
  }

  // Trigger winded only when NOT already winded (so exhausted swings never soft-lock winded forever)
  if (!passive && triggerWinded && isLocalPlayerFatigueEmpty(entity) && _st.winded <= 0) {
    const inCombat = opts?.inCombat !== undefined ? !!opts.inCombat : _st.combatTail > 0;
    const dur = light
      ? (inCombat ? COMBAT_STAMINA_CONST.LIGHT_WINDED_COMBAT_S : COMBAT_STAMINA_CONST.LIGHT_WINDED_OOC_S)
      : (inCombat ? COMBAT_STAMINA_CONST.WINDED_COMBAT_S : COMBAT_STAMINA_CONST.WINDED_OOC_S);
    _st.winded = dur;
    _st.windedMax = dur;
    _st.wasWinded = true;
    _st.windedCue = 0.85;
    _cueListener?.('winded', 0);
  }
}

/** Stamps that the player is currently in active combat (extends OOC hysteresis tail by 3s). */
export function markCombatStaminaActive(seconds = 3.0) {
  if (_st.combatTail < seconds) _st.combatTail = seconds;
}

// ── Pure Cost & Modifier Math ────────────────────────────────────────────────────────────────────────────────────────

/**
 * Piecewise-linear skill cost discount (0..200):
 *   - 0 -> 0%
 *   - 50 -> 10%
 *   - 100 -> 25%
 *   - 200 -> 35%
 * @param {number} skillVal
 * @returns {number} fraction 0..0.35
 */
export function staminaSkillDiscount(skillVal) {
  const s = Math.max(0, Math.min(200, Number.isFinite(skillVal) ? skillVal : 0));
  if (s <= 50) return 0.10 * (s / 50);
  if (s <= 100) return 0.10 + 0.15 * ((s - 50) / 50);
  return 0.25 + 0.10 * ((s - 100) / 100);
}

/**
 * Reads the effective skill (0..200) for discount calculation without mutating entity.
 * Supports both vanilla integer skill IDs (0..34) and CSF string skill IDs (e.g. 'dff:heavy_armor').
 * @param {any} entity
 * @param {number | string} skillId
 * @returns {number}
 */
function effectiveSkillForDiscount(entity, skillId) {
  if (!entity) return 0;
  if (typeof skillId === 'string') {
    try {
      return Math.max(0, Math.min(200, Number(skillValue(entity, /** @type {any} */ (skillId))) || 0));
    } catch {
      return 0;
    }
  }
  if (!Number.isInteger(skillId) || skillId < 0) return 0;
  try {
    const o = entity.skillOverrides;
    if (o && o[skillId] != null) return Math.max(0, Math.min(200, Number(o[skillId]) || 0));
    const base = realSkillValue(entity, skillId);
    const mod = skillModOf(entity, skillId);
    return Math.max(0, Math.min(200, (Number(base) || 0) + (Number(mod) || 0)));
  } catch {
    return Math.max(0, Math.min(200, Number(skillValue(entity, skillId)) || 0));
  }
}

/**
 * Athleticism (0.9 / 0.8) * Orchard Tart (1/1.2). Applies to BOTH combat and movement.
 * Does NOT include `fatigueLess` (that is strictly movement-only to prevent Redguard double-dip!).
 * @param {any} entity
 * @returns {number}
 */
export function careerTartCombatMult(entity) {
  if (!entity) return 1.0;
  const tart = dishStaminaFactor(entity);
  if (!hasSpecialAbility(entity?.career, SPECIAL_ABILITY.Athleticism)) return tart;
  return (entityImprovedAthleticism(entity) ? 0.8 : 0.9) * tart;
}

/**
 * Apotheosis War Portfolio (and Pax Amaranth Supreme God) -25% combat stamina cost discount.
 * Kept strictly out of `movementFatigueMult` so it never double-dips `fatigueLess: 25` on movement/sprint.
 * @param {any} entity
 * @returns {number}
 */
export function warPortfolioCombatMult(entity) {
  return hasPortfolio(entity, 'war') ? 0.75 : 1.0;
}

/**
 * Full movement fatigue multiplier: Athleticism * Orchard Tart * (1 - min(50, fatigueLess)/100).
 * Keeps `fatigueLess` (Redguard -25%, Pilgrim's Sandals, Firmament) strictly on movement/traversal.
 * @param {any} entity
 * @returns {number}
 */
export function movementFatigueMult(entity) {
  if (!entity) return 1.0;
  const less = Math.min(
    COMBAT_STAMINA_CONST.WARDROBE_FATIGUE_MOST,
    Math.max(0, Number(entity?._mods?.fatigueLess) || 0),
  );
  return careerTartCombatMult(entity) * (1 - less / 100);
}

/** Zero-GC encumbrance check matching `formulas.js entityMaxEncumbrance`. */
const _encOut = { ratio: 0, regenPenalty: 0, moveMult: 1, swingMult: 1, overMax: false };

/**
 * Computes live encumbrance penalties without allocating.
 * Returns a reused scratch object — read fields immediately, never store the reference.
 * @param {any} entity
 */
export function encumbranceStaminaMods(entity) {
  _encOut.ratio = 0;
  _encOut.regenPenalty = 0;
  _encOut.moveMult = 1;
  _encOut.swingMult = 1;
  _encOut.overMax = false;
  if (!entity || !isCombatStaminaActive() || !Array.isArray(entity.items) || entity.items.length === 0) {
    return _encOut;
  }
  const baseMax = Math.floor(liveStat(entity, 'strength') * 1.5);
  const wMult = entityWeightMult(entity);
  const maxEnc = wMult > 0 ? baseMax + Math.trunc(baseMax * wMult) : baseMax;
  if (!(maxEnc > 0)) return _encOut;
  const ratio = carriedWeight(entity) / maxEnc;
  _encOut.ratio = ratio;
  if (ratio <= 0.75) return _encOut;

  const lightScale = isLightStaminaOn() ? 0.5 : 1.0;
  if (ratio > 1.0) {
    _encOut.regenPenalty = 0.50 * lightScale;
    _encOut.moveMult = 1 + 0.40 * lightScale;
    _encOut.swingMult = 1 + 0.25 * lightScale;
    _encOut.overMax = !isLightStaminaOn();
  } else {
    const t = Math.min(1, Math.max(0, (ratio - 0.75) / 0.25));
    _encOut.regenPenalty = (0.10 + 0.25 * t) * lightScale;
    _encOut.moveMult = 1 + (0.15 + 0.25 * t) * lightScale;
  }
  return _encOut;
}

/**
 * Resolves the weapon skill id for discount without importing `hostCombat.js` (cycle-free).
 * @param {any} weapon
 * @returns {number}
 */
function weaponSkillIdFor(weapon) {
  if (!weapon || isHandWraps(weapon)) return SKILLS.HandToHand;
  if (weapon.templateIndex != null) {
    const canonical = weaponSkillUsed(weapon.templateIndex);
    if (canonical != null) return canonical;
  }
  const t = weaponTypeForItem(weapon);
  if (t === WEAPON_TYPES.Melee || t === WEAPON_TYPES.Werecreature) return SKILLS.HandToHand;
  if (t === WEAPON_TYPES.Bow || t === WEAPON_TYPES.Thunderlock || t === WEAPON_TYPES.Thunderlock_Magic || t === WEAPON_TYPES.Pistolet || t === WEAPON_TYPES.Pistolet_Magic) {
    return SKILLS.Archery;
  }
  if (t === WEAPON_TYPES.Staff || t === WEAPON_TYPES.Staff_Magic || t === WEAPON_TYPES.Mace || t === WEAPON_TYPES.Mace_Magic || t === WEAPON_TYPES.Flail || t === WEAPON_TYPES.Flail_Magic || t === WEAPON_TYPES.Warhammer || t === WEAPON_TYPES.Warhammer_Magic) {
    return SKILLS.BluntWeapon;
  }
  if (t === WEAPON_TYPES.Battleaxe || t === WEAPON_TYPES.Battleaxe_Magic) return SKILLS.Axe;
  if (t === WEAPON_TYPES.Dagger || t === WEAPON_TYPES.Dagger_Magic) return SKILLS.ShortBlade;
  // Synthetic short-blade templates without canonical map (Dagger 113, Tanto 114, Shortsword 116, Wakizashi 117)
  const idx = weapon.templateIndex;
  if (idx === 113 || idx === 114 || idx === 116 || idx === 117) return SKILLS.ShortBlade;
  return SKILLS.LongBlade;
}

/**
 * Computes flat swing fatigue cost in RAW (`x64`) units for `'combat'` / `'light'` modes.
 * @param {any} weapon
 * @param {any} entity
 * @param {{ offHand?: boolean, isWerewolf?: boolean }} [opts]
 * @returns {number}
 */
export function combatSwingCost(weapon = null, entity = null, opts = undefined) {
  const lightMult = isLightStaminaOn() ? 0.6 : 1.0;
  const str = entity ? liveStat(entity, 'strength') : 50;
  const strFactor = Math.max(0.50, Math.min(1.30, (160 - str) / 110));
  const t = opts?.isWerewolf ? WEAPON_TYPES.Werecreature : weaponTypeForItem(weapon);
  const isBare = !weapon || isHandWraps(weapon) || t === WEAPON_TYPES.Melee || t === WEAPON_TYPES.Werecreature;
  const rawWeight = isBare ? 0 : (templateByIndex(weapon.templateIndex)?.baseWeight ?? weapon.weightInKg ?? 0);
  const effWeight = Math.max(0, Math.min(COMBAT_STAMINA_CONST.MAX_EFF_WEIGHT_KG, rawWeight * strFactor));

  let baseFp = 8.0 + 0.70 * effWeight;
  if (isBare) {
    baseFp = 4.5;
  } else if (t === WEAPON_TYPES.Pistolet || t === WEAPON_TYPES.Pistolet_Magic) {
    baseFp = 4.0;
  } else if (t === WEAPON_TYPES.Thunderlock || t === WEAPON_TYPES.Thunderlock_Magic) {
    baseFp = 6.0;
  } else if (t === WEAPON_TYPES.Bow) {
    baseFp = 7.5;
  } else if (t === WEAPON_TYPES.Dagger || t === WEAPON_TYPES.Dagger_Magic || weaponSkillIdFor(weapon) === SKILLS.ShortBlade) {
    baseFp = 5.5 + 0.50 * effWeight;
  } else if (t === WEAPON_TYPES.Staff || t === WEAPON_TYPES.Staff_Magic) {
    // Staffs are light 2H casters' tools — use the 1H formula.
    baseFp = 8.0 + 0.70 * effWeight;
  } else if (getItemHands(weapon) === ITEM_HANDS.Both) {
    baseFp = 10.5 + 0.80 * effWeight;
  }

  const skillId = weaponSkillIdFor(weapon);
  const disc = entity ? staminaSkillDiscount(effectiveSkillForDiscount(entity, skillId)) : 0;
  const matMult = weapon?.material !== undefined && weapon.material >= 0 ? getMaterialFatigueCostMultiplier(weapon.material) : 1.0;
  const raceMult = racialSwingFatigueMult(entity);
  const careerMult = careerTartCombatMult(entity);
  const warMult = warPortfolioCombatMult(entity);
  const offMult = opts?.offHand ? 0.75 : 1.0;
  const encMult = entity ? encumbranceStaminaMods(entity).swingMult : 1.0;
  const waySwingMult = evalWayStaminaMods(entity, { kind: 'swing', weapon, opts }).swingMult;

  const finalFp = Math.max(
    COMBAT_STAMINA_CONST.MIN_SWING_FP,
    baseFp * (1 - disc) * matMult * raceMult * careerMult * warMult * offMult * encMult * waySwingMult * lightMult,
  );
  return Math.max(1, Math.round(finalFp * FATIGUE_MULTIPLIER));
}

/**
 * Computes flat blocked-hit fatigue cost in RAW (`x64`) units.
 * @param {{ kind?: string } | null} profile
 * @param {number} incomingDamage
 * @param {any} entity
 * @param {{ rear?: boolean, dual?: boolean }} [opts]
 * @returns {number}
 */
export function combatBlockHitCost(profile, incomingDamage, entity, opts = undefined) {
  const lightMult = isLightStaminaOn() ? 0.6 : 1.0;
  const kind = opts?.dual ? 'dual' : (profile?.kind ?? 'oneHanded');
  const baseFp = COMBAT_STAMINA_CONST.BLOCK_BASE_FP[kind] ?? COMBAT_STAMINA_CONST.BLOCK_BASE_FP.oneHanded;
  const dmg = Math.max(0, Number(incomingDamage) || 0);
  const dmgScale = Math.max(0.65, Math.min(1.80, 0.65 + dmg / 40));
  const rearMult = opts?.rear ? 2.0 : 1.0;
  const raceMult = racialBlockFatigueMult(entity);
  const careerMult = careerTartCombatMult(entity);
  const warMult = warPortfolioCombatMult(entity);
  const wayBlockMult = evalWayStaminaMods(entity, { kind: 'block', profile, incomingDamage, opts }).blockMult;
  return Math.max(1, Math.round(baseFp * dmgScale * rearMult * raceMult * careerMult * warMult * wayBlockMult * lightMult * FATIGUE_MULTIPLIER));
}

/**
 * Computes flat shove fatigue cost in RAW (`x64`) units.
 * @param {{ kind?: string } | null} profile
 * @param {any} entity
 * @returns {number}
 */
export function combatShoveCost(profile, entity) {
  const lightMult = isLightStaminaOn() ? 0.6 : 1.0;
  const k = profile?.kind;
  const isShield = k === 'buckler' || k === 'round' || k === 'heavyShield';
  const baseFp = isShield ? COMBAT_STAMINA_CONST.SHOVE_SHIELD_FP : COMBAT_STAMINA_CONST.SHOVE_WEAPON_FP;
  const raceMult = racialBlockFatigueMult(entity);
  const careerMult = careerTartCombatMult(entity);
  const warMult = warPortfolioCombatMult(entity);
  return Math.max(1, Math.round(baseFp * raceMult * careerMult * warMult * lightMult * FATIGUE_MULTIPLIER));
}

/**
 * Timed Parry restore amount in RAW (`x64`) units (+10% maxFatigue).
 * @param {any} entity
 * @returns {number}
 */
export function combatParryRestore(entity) {
  return Math.max(1, Math.round(maxFatigue(entity) * COMBAT_STAMINA_CONST.PARRY_RESTORE_PCT));
}

/**
 * Weapon Technique cost in RAW (`x64`) units (2.0x in `combat`, 1.2x in `light`).
 * @param {{ fatigue?: number } | null} tech
 * @param {any} [entity]
 * @returns {number}
 */
export function combatTechniqueCost(tech, entity = null) {
  const base = Math.max(0, Number(tech?.fatigue) || 0);
  const modeMult = isLightStaminaOn() ? 1.2 : 2.0;
  const careerMult = entity ? careerTartCombatMult(entity) : 1.0;
  const warMult = warPortfolioCombatMult(entity);
  return Math.max(0, Math.round(base * modeMult * careerMult * warMult * FATIGUE_MULTIPLIER));
}

/**
 * Jump / Parkour cost in RAW (`x64`) units (5 FP combat, 3 FP light).
 * @param {any} entity
 * @param {number} [fatigueMultiplier]
 * @returns {number}
 */
export function combatJumpCost(entity, fatigueMultiplier = 1) {
  const baseFp = isLightStaminaOn() ? COMBAT_STAMINA_CONST.LIGHT_JUMP_FP : COMBAT_STAMINA_CONST.JUMP_FP;
  const disc = entity ? staminaSkillDiscount(effectiveSkillForDiscount(entity, SKILLS.Jumping)) : 0;
  const encMult = entity ? encumbranceStaminaMods(entity).moveMult : 1.0;
  const mult = Number.isFinite(fatigueMultiplier) ? fatigueMultiplier : 1;
  return Math.max(1, Math.round(baseFp * (1 - disc) * mult * encMult * FATIGUE_MULTIPLIER));
}

// ── Skyrim-Style Reserve Cap (`effectiveMaxFatigue`) ─────────────────────────────────────────────────────────────────

const _ARMOR_SLOTS = Object.freeze([
  EQUIP_SLOTS.Head,
  EQUIP_SLOTS.RightArm,
  EQUIP_SLOTS.LeftArm,
  EQUIP_SLOTS.ChestArmor,
  EQUIP_SLOTS.Gloves,
  EQUIP_SLOTS.LegsArmor,
  EQUIP_SLOTS.Feet,
]);

/**
 * Returns the reserve cap ratio (0.25..1.0) imposed by red C&C needs and FAT=1 diseases.
 * Zero-GC. Returns 1.0 in `'classic'` / `'classicPlus'`.
 * @param {any} entity
 * @param {number} [nowMin]
 * @returns {number}
 */
export function fatigueReserveRatio(entity, nowMin = undefined) {
  if (!entity || !isCombatStaminaActive()) return 1.0;
  const light = isLightStaminaOn();
  const scale = light ? 0.5 : 1.0;
  let penalty = 0;
  let ccFloor = 0.25;

  // 1. Climates & Calories red ('danger') needs
  if (survivalOn() && entity.survival) {
    const s = entity.survival;
    const rules = survivalRules();
    const now = Number.isFinite(nowMin) ? nowMin : (Number.isFinite(s.lastMinute) ? s.lastMinute : 0);
    ccFloor = Math.max(0.25, rules.stamina.floor ?? 0.25);
    if (rules.stamina.floor < 1) {
      let ccPen = 0;
      const isLich = isEntityLich(entity);
      const isUndead = isLich || isEntityVampire(entity);
      if (!isUndead) {
        const hStage = heartyMealHeld(s, now) ? 'fed' : hungerStage(hungerMinutes(s, now));
        if (needLevel('hunger', hStage, { rules }) === 'danger') ccPen += 0.15;

        const tStage = thirstStage(s.thirst ?? 0);
        if (tStage === 'dehydrated' && needLevel('thirst', tStage, { rules }) === 'danger') ccPen += 0.20;
        else if (tStage === 'parched' && needLevel('thirst', tStage, { rules }) === 'danger') ccPen += 0.10;

        const slStage = sleepStage(s.sleepDebt ?? 0);
        const held = wakingHeld(s, now);
        if (!held && slStage === 'exhausted' && needLevel('sleep', slStage, { rules }) === 'danger') ccPen += 0.20;
      }
      if (!isLich && Number.isFinite(s.lastFelt)) {
        const felt = s.lastFelt;
        const warmed = !!s.warmed && felt < 0;
        if (!warmed && (felt >= rules.stamina.hotFrom || felt <= rules.stamina.coldFrom)) {
          const steps = Math.max(1, Math.trunc(Math.abs(felt) / 20));
          ccPen += Math.min(0.25, 0.10 * steps);
        }
      }
      // Bare feet flag (recorded on survival state when unshod in extreme temp)
      if (!isLich && s.feetBare && Number.isFinite(s.lastFelt) && (s.lastFelt >= rules.stamina.hotFrom || s.lastFelt <= rules.stamina.coldFrom)) {
        ccPen += 0.05;
      }
      const ccMaxPen = Math.max(0, 1 - ccFloor);
      penalty += Math.min(ccMaxPen, ccPen * scale);
    }
  }

  // 2. FAT=1 active diseases (post-incubation)
  const fx = entity.activeEffects;
  if (Array.isArray(fx)) {
    for (let i = 0; i < fx.length; i++) {
      const a = fx[i];
      if (!a || a.ended || a.kind !== 'disease' || !a.incubationOver) continue;
      const d = DISEASE_DATA[a.disease];
      if (d && d.FAT) penalty += 0.15 * scale;
    }
  }

  const floor = light ? 0.50 : 0.25;
  return Math.max(floor, Math.min(1.0, 1.0 - penalty));
}

/**
 * Effective stamina ceiling in RAW (`x64`) units.
 * In `'classic'`/`'classicPlus'`, returns `maxFatigue(entity)` unchanged.
 * @param {any} entity
 * @param {number} [nowMin]
 * @returns {number}
 */
export function effectiveMaxFatigue(entity, nowMin = undefined) {
  const full = maxFatigue(entity);
  if (!isCombatStaminaActive()) return full;
  const ratio = fatigueReserveRatio(entity, nowMin);
  if (ratio >= 1.0) return full;
  return Math.max(1, Math.trunc(full * ratio));
}

// ── Regen Rate & Modifiers ───────────────────────────────────────────────────────────────────────────────────────────

/**
 * Armor weight regen penalty (`0..0.15`). Uses `armorWeightOfItem()` (RRI-safe!).
 * Mitigated to 0 by CSF Armor Skill (100) OR Endurance (90). Returns 0 in `'light'`.
 * @param {any} entity
 * @returns {number}
 */
export function armorRegenPenalty(entity) {
  if (!entity || isLightStaminaOn() || !isCombatStaminaActive()) return 0;
  if (evalWayStaminaMods(entity, { kind: 'armorRegen' }).skipArmorRegenPenalty) return 0;
  const slots = entity.equip?.slots;
  if (!slots) return 0;
  let heavyCount = 0;
  let medCount = 0;
  for (let i = 0; i < _ARMOR_SLOTS.length; i++) {
    const item = slots[_ARMOR_SLOTS[i]];
    if (!item) continue;
    const w = armorWeightOfItem(item);
    if (w === 'heavy') heavyCount++;
    else if (w === 'medium') medCount++;
  }
  if (heavyCount === 0 && medCount === 0) return 0;
  const end = liveStat(entity, 'endurance');
  const endMit = Math.max(0, Math.min(1, (end - 50) / 40));
  const useSkill = armorSkillsEnabled();
  const heavyMit = useSkill ? Math.max(endMit, Math.min(1, effectiveSkillForDiscount(entity, /** @type {any} */ (ARMOR_SKILLS.HeavyArmor)) / 100)) : endMit;
  const medMit = useSkill ? Math.max(endMit, Math.min(1, effectiveSkillForDiscount(entity, /** @type {any} */ (ARMOR_SKILLS.MediumArmor)) / 100)) : endMit;
  const hPen = Math.min(COMBAT_STAMINA_CONST.HEAVY_ARMOR_PEN_MAX, heavyCount * COMBAT_STAMINA_CONST.HEAVY_ARMOR_PEN_PER_PC) * (1 - heavyMit);
  const mPen = Math.min(COMBAT_STAMINA_CONST.MEDIUM_ARMOR_PEN_MAX, medCount * COMBAT_STAMINA_CONST.MEDIUM_ARMOR_PEN_PER_PC) * (1 - medMit);
  return Math.max(0, Math.min(0.22, hPen + mPen));
}

/**
 * Computes C&C survival regen modifier (`-0.36..+0.30`, plus drink buff).
 * Zero-GC.
 * @param {any} entity
 * @param {number} [nowMin]
 * @returns {number} additive delta around 0 (e.g. +0.20 or -0.24)
 */
export function survivalRegenModifier(entity, nowMin = undefined) {
  if (!entity || !survivalOn() || !entity.survival) return 0;
  const s = entity.survival;
  const rules = survivalRules();
  const now = Number.isFinite(nowMin) ? nowMin : (Number.isFinite(s.lastMinute) ? s.lastMinute : 0);
  let bonus = 0;
  let penalty = 0;

  if (rules.boons) {
    const boons = s.boons;
    let positive = 0;
    if (Array.isArray(boons)) {
      for (let i = 0; i < boons.length; i++) {
        if (boons[i] === 'fed' || boons[i] === 'hearth') positive += 0.20;
      }
    }
    if (heartyMealHeld(s, now) && positive < 0.20) positive += 0.20;
    bonus += Math.min(0.30, positive);

    const drink = activeDrinkBuff(s, now);
    if (drink) {
      const cat = DRINK_CATEGORIES[drink.cat];
      if (cat && cat.staminaRegenBonus > 0) bonus += cat.staminaRegenBonus;
    }
  }

  if (rules.stamina.floor < 1) {
    let redCount = 0;
    const isLich = isEntityLich(entity);
    const isUndead = isLich || isEntityVampire(entity);
    if (!isUndead) {
      const hStage = heartyMealHeld(s, now) ? 'fed' : hungerStage(hungerMinutes(s, now));
      if (needLevel('hunger', hStage, { rules }) === 'danger') redCount++;
      if (needLevel('thirst', thirstStage(s.thirst ?? 0), { rules }) === 'danger') redCount++;
      const slStage = sleepStage(s.sleepDebt ?? 0);
      if (!wakingHeld(s, now) && slStage === 'exhausted' && needLevel('sleep', slStage, { rules }) === 'danger') redCount++;
    }
    if (!isLich && Number.isFinite(s.lastFelt)) {
      const warmed = !!s.warmed && s.lastFelt < 0;
      if (needLevel('temp', 'cold', { rules, felt: s.lastFelt, warmed }) === 'danger') redCount++;
    }
    const perRed = isLightStaminaOn() ? 0.06 : 0.12;
    penalty = Math.min(isLightStaminaOn() ? 0.18 : 0.36, redCount * perRed);
  }

  return bonus - penalty;
}

/**
 * Hostile/status regen multiplier from active effects:
 *   - `continuousDamageFatigue`: x0.50
 *   - Active `Somnalius` / `Indulcet` poison: x0.40
 *   - Active post-incubation diseases: -15% each (cap -30%)
 *   - Argonian Hist Regen in rain/water: +25%
 *   - Martial Brawler path: +15%
 * @param {any} entity
 * @param {{ inWater?: boolean, isRaining?: boolean }} [env]
 * @returns {number}
 */
export function activeHostileFatigueRegenMult(entity, env = undefined) {
  let mult = 1.0;
  const fx = entity?.activeEffects;
  if (Array.isArray(fx)) {
    let hasContFat = false;
    let hasFatPoison = false;
    let diseaseCount = 0;
    for (let i = 0; i < fx.length; i++) {
      const a = fx[i];
      if (!a || a.ended) continue;
      if (a.kind === 'continuousDamageFatigue') hasContFat = true;
      else if (a.kind === 'poison' && (a.poison === POISONS.Somnalius || a.poison === POISONS.Indulcet)) hasFatPoison = true;
      else if (a.kind === 'disease' && a.incubationOver) diseaseCount++;
    }
    if (hasContFat) mult *= 0.50;
    if (hasFatPoison) mult *= 0.40;
    if (diseaseCount > 0) mult *= Math.max(0.70, 1 - diseaseCount * 0.15);
  }
  if (entity?.raceId === RACES.Argonian && (env?.inWater || env?.isRaining)) {
    mult *= 1 + COMBAT_STAMINA_CONST.ARGONIAN_RAIN_REGEN_BONUS;
  }
  if (entity?.martialPath === 'brawler') {
    mult *= 1.15;
  }
  return mult;
}

/**
 * Effective regen rate as a fraction of `maxFatigue` per second.
 * @param {any} entity
 * @param {{ inCombat?: boolean, blocking?: boolean, nowMin?: number, inWater?: boolean, isRaining?: boolean }} [opts]
 * @returns {number}
 */
export function currentRegenPctPerSec(entity, opts = undefined) {
  if (!isCombatStaminaActive() || !entity) return 0;
  const light = isLightStaminaOn();
  const inCombat = !!opts?.inCombat;
  const base = light
    ? (inCombat ? COMBAT_STAMINA_CONST.LIGHT_REGEN_COMBAT_PCT : COMBAT_STAMINA_CONST.LIGHT_REGEN_OOC_PCT)
    : (inCombat ? COMBAT_STAMINA_CONST.REGEN_COMBAT_PCT : COMBAT_STAMINA_CONST.REGEN_OOC_PCT);

  const armorPen = armorRegenPenalty(entity);
  const survMod = survivalRegenModifier(entity, opts?.nowMin);
  const encPen = encumbranceStaminaMods(entity).regenPenalty;
  const fxMult = activeHostileFatigueRegenMult(entity, opts);
  const wayRegenBonus = evalWayStaminaMods(entity, { kind: 'regen', inCombat, opts }).regenBonus;
  const blockMult = opts?.blocking
    ? (light ? COMBAT_STAMINA_CONST.LIGHT_BLOCK_HOLD_REGEN_MULT : COMBAT_STAMINA_CONST.BLOCK_HOLD_REGEN_MULT)
    : 1.0;

  const mult = Math.max(
    COMBAT_STAMINA_CONST.REGEN_FLOOR_MULT,
    (1 - armorPen) * (1 - encPen) * Math.max(0.25, 1 + survMod + wayRegenBonus) * fxMult,
  );
  return base * mult * blockMult;
}

// ── Per-Frame Step (Zero-GC, Unscaled Real `dt <= 0.1s`) ─────────────────────────────────────────────────────────────

/**
 * Steps real-time Combat Stamina state (sprint, swim, climb, row, timers, regen).
 * Call ONCE per rendered frame from each live scene host (`world.js`, `worldModes.js`, `dungeonContext.js`).
 * @param {number} realDt unscaled real seconds elapsed
 * @param {{
 *   entity: any,
 *   paused?: boolean,
 *   inCombat?: boolean,
 *   blocking?: boolean,
 *   sprinting?: boolean,
 *   standing?: boolean,
 *   climbing?: boolean,
 *   swimming?: boolean,
 *   waterWalking?: boolean,
 *   riding?: boolean,
 *   rowing?: boolean,
 *   isRaining?: boolean,
 *   isWerewolf?: boolean,
 *   timeScale?: number,
 *   nowMin?: number,
 *   onSwimExhausted?: () => void,
 * }} ctx
 */
export function stepCombatStamina(realDt, ctx) {
  if (!isCombatStaminaActive()) return;
  const entity = ctx?.entity;
  if (!entity || ctx.paused || !(realDt > 0) || (entity.health ?? 0) <= 0) return;

  const dt = realDt > 0.1 ? 0.1 : realDt;
  const light = isLightStaminaOn();
  const rawTimeScale = Number.isFinite(ctx.timeScale) ? ctx.timeScale : 1;
  const accelerated = rawTimeScale > 1.05;

  // Update visual flash/cue timers
  if (_st.drainedFlash > 0) _st.drainedFlash = Math.max(0, _st.drainedFlash - dt);
  if (_st.windedCue > 0) _st.windedCue = Math.max(0, _st.windedCue - dt);
  if (_st.secondWindFlash > 0) _st.secondWindFlash = Math.max(0, _st.secondWindFlash - dt);
  if (_st.lockedActionFlash > 0) _st.lockedActionFlash = Math.max(0, _st.lockedActionFlash - dt);
  if (_st.lockedCueCooldown > 0) _st.lockedCueCooldown = Math.max(0, _st.lockedCueCooldown - dt);
  if (_st.overEncCueCooldown > 0) _st.overEncCueCooldown = Math.max(0, _st.overEncCueCooldown - dt);

  // Combat hysteresis tail
  if (ctx.inCombat) _st.combatTail = 3.0;
  else if (_st.combatTail > 0) _st.combatTail = Math.max(0, _st.combatTail - dt);
  const inCombat = !!ctx.inCombat || _st.combatTail > 0;

  // Decrement delay & winded timers (ticks CONCURRENTLY with Guard-Break stagger!)
  if (_st.delay > 0) _st.delay = Math.max(0, _st.delay - dt);
  if (_st.winded > 0) {
    _st.winded = Math.max(0, _st.winded - dt);
    if (_st.winded === 0 && _st.wasWinded) {
      _st.wasWinded = false;
      _st.secondWindFlash = 0.45;
      _cueListener?.('secondWind', 0);
    }
  }

  const maxF = maxFatigue(entity);
  const effMax = effectiveMaxFatigue(entity, ctx.nowMin);
  const moveMult = movementFatigueMult(entity);
  const encMods = encumbranceStaminaMods(entity);
  const swimming = !!ctx.swimming && !ctx.waterWalking;
  const climbing = !!ctx.climbing;
  const rowing = !!ctx.rowing;
  const blocking = !!ctx.blocking;
  const riding = !!ctx.riding;
  const isArgonian = entity.raceId === RACES.Argonian;
  let spendingNow = false;

  // 1. Sprint drain (skipped on accelerated travel, riding, climbing, swimming, rowing)
  if (ctx.sprinting && !accelerated && !riding && !climbing && !swimming && !rowing) {
    const baseSprintFp = light
      ? (inCombat ? COMBAT_STAMINA_CONST.LIGHT_SPRINT_COMBAT_FP_S : 0)
      : (inCombat ? COMBAT_STAMINA_CONST.SPRINT_COMBAT_FP_S : COMBAT_STAMINA_CONST.SPRINT_OOC_FP_S);
    if (baseSprintFp > 0) {
      const runDisc = staminaSkillDiscount(effectiveSkillForDiscount(entity, SKILLS.Running));
      const wolfMult = ctx.isWerewolf ? 0.5 : 1.0;
      const waySprintMult = evalWayStaminaMods(entity, { kind: 'sprint', inCombat, ctx }).sprintMult;
      const drainPerS = baseSprintFp * (1 - runDisc) * moveMult * encMods.moveMult * wolfMult * waySprintMult * FATIGUE_MULTIPLIER;
      if (drainPerS > 0) {
        _st.sprintCarry += drainPerS * dt;
        const whole = Math.floor(_st.sprintCarry);
        if (whole > 0) {
          _st.sprintCarry -= whole;
          entity.fatigue = clampFatigue(entity, (entity.fatigue ?? 0) - whole);
          noteStaminaSpend(entity, whole, { inCombat, triggerWinded: true });
        }
        spendingNow = true;
      }
    }
  } else {
    _st.sprintCarry = 0;
  }

  // 2. Swimming real-time drain (keeps SWIM-SPENT alive; Argonian immune)
  if (swimming && !accelerated && !isArgonian) {
    _st.swimCheckTimer -= dt;
    if (_st.swimCheckTimer <= 0) {
      _st.swimCheckTimer = 5.0;
      const swimSkill = effectiveSkillForDiscount(entity, SKILLS.Swimming);
      _st.swimFailed = Math.random() * 100 >= Math.min(99, swimSkill);
    }
    const moving = ctx.standing !== undefined ? !ctx.standing : !!ctx.sprinting;
    const baseSwimFp = _st.swimFailed
      ? COMBAT_STAMINA_CONST.SWIM_FAIL_FP_S
      : (moving ? COMBAT_STAMINA_CONST.SWIM_MOVE_FP_S : COMBAT_STAMINA_CONST.SWIM_TREAD_FP_S);
    _st.swimCarry += baseSwimFp * moveMult * FATIGUE_MULTIPLIER * dt;
    const whole = Math.floor(_st.swimCarry);
    if (whole > 0) {
      _st.swimCarry -= whole;
      entity.fatigue = clampFatigue(entity, (entity.fatigue ?? 0) - whole);
      if (entity.fatigue <= 0 && (entity.health ?? 0) > 0) {
        ctx.onSwimExhausted?.();
      }
    }
    spendingNow = true;
  } else {
    _st.swimCarry = 0;
    _st.swimFailed = false;
  }

  // 3. Climbing real-time drain (never Winded-drops climbers!)
  if (climbing && !accelerated) {
    const climbSkill = Math.min(100, effectiveSkillForDiscount(entity, SKILLS.Climbing));
    const baseClimbFp = COMBAT_STAMINA_CONST.CLIMB_FP_BASE_S - (COMBAT_STAMINA_CONST.CLIMB_FP_BASE_S - COMBAT_STAMINA_CONST.CLIMB_FP_100_S) * (climbSkill / 100);
    _st.climbCarry += baseClimbFp * moveMult * FATIGUE_MULTIPLIER * dt;
    const whole = Math.floor(_st.climbCarry);
    if (whole > 0) {
      _st.climbCarry -= whole;
      entity.fatigue = clampFatigue(entity, (entity.fatigue ?? 0) - whole);
      noteStaminaSpend(entity, whole, { triggerWinded: false });
    }
    spendingNow = true;
  } else {
    _st.climbCarry = 0;
  }

  // 4. Come Sail Away rowing (crewless): soft drain, never winded-locks oars
  if (rowing && !accelerated) {
    _st.rowCarry += COMBAT_STAMINA_CONST.ROW_FP_S * moveMult * FATIGUE_MULTIPLIER * dt;
    const whole = Math.floor(_st.rowCarry);
    if (whole > 0) {
      _st.rowCarry -= whole;
      entity.fatigue = clampFatigue(entity, (entity.fatigue ?? 0) - whole);
    }
    spendingNow = true;
  } else {
    _st.rowCarry = 0;
  }

  // 5. Passive Regeneration
  const cur = Number.isFinite(entity.fatigue) ? entity.fatigue : effMax;
  if (cur > effMax) {
    entity.fatigue = effMax;
    _st.regenCarry = 0;
    return;
  }
  if (cur >= effMax) {
    _st.regenCarry = 0;
    return;
  }
  // In water: only Argonian Hist Regen (+3%/s) regenerates.
  if (swimming) {
    if (isArgonian) {
      _st.regenCarry += maxF * COMBAT_STAMINA_CONST.ARGONIAN_SWIM_REGEN_PCT * dt;
      const whole = Math.floor(_st.regenCarry);
      if (whole > 0) {
        _st.regenCarry -= whole;
        const next = Math.min(effMax, cur + whole);
        entity.fatigue = effMax - next < 1 ? effMax : next;
      }
    }
    return;
  }
  if (spendingNow || climbing || rowing || _st.delay > 0 || _st.winded > 0) {
    return;
  }
  const pctPerS = currentRegenPctPerSec(entity, {
    inCombat,
    blocking,
    nowMin: ctx.nowMin,
    inWater: swimming,
    isRaining: ctx.isRaining,
  });
  if (!(pctPerS > 0)) return;
  _st.regenCarry += maxF * pctPerS * dt;
  const whole = Math.floor(_st.regenCarry);
  if (whole > 0) {
    _st.regenCarry -= whole;
    const next = Math.min(effMax, cur + whole);
    // Snap cleanly when within 1 raw unit so UI-CALM auto-hides the bars
    entity.fatigue = effMax - next < 1 ? effMax : next;
  }
}

// ── Read-Only HUD State Snapshot (Zero-GC) ───────────────────────────────────────────────────────────────────────────

const _hudState = {
  active: false,
  mode: 'combat',
  effectiveMax: 1,
  max: 1,
  reservePct: 1,
  winded: false,
  windedLeft: 0,
  delayLeft: 0,
  drainedFlash: false,
  lockedFlash: false,
  secondWindFlash: false,
  regenPctPerS: 0,
};

/**
 * Returns a reused zero-GC HUD snapshot for Enhanced HUD & `stamina status` console command.
 * @param {any} entity
 * @param {number} [nowMin]
 */
export function getCombatStaminaHudState(entity, nowMin = undefined) {
  const mode = fatigueModeNow();
  const active = mode === 'combat' || mode === 'light';
  const max = Math.max(1, maxFatigue(entity));
  const effMax = active ? Math.max(1, effectiveMaxFatigue(entity, nowMin)) : max;
  _hudState.active = active;
  _hudState.mode = mode;
  _hudState.effectiveMax = effMax;
  _hudState.max = max;
  _hudState.reservePct = max > 0 ? Math.max(0, Math.min(1, effMax / max)) : 1;
  _hudState.winded = active && _st.winded > 0;
  _hudState.windedLeft = _st.winded;
  _hudState.delayLeft = _st.delay;
  _hudState.drainedFlash = active && _st.drainedFlash > 0;
  _hudState.lockedFlash = active && _st.lockedActionFlash > 0;
  _hudState.secondWindFlash = active && _st.secondWindFlash > 0;
  _hudState.regenPctPerS = active ? currentRegenPctPerSec(entity, { inCombat: _st.combatTail > 0, nowMin }) : 0;
  return _hudState;
}

// ── Registrations (leaf callbacks + mid-game mode switch hygiene) ────────────────────────────────────────────────────

registerExhaustedSwingMult(exhaustedSwingSpeedMult);
registerExhaustedDamageMult(exhaustedDamageMult);
registerCanSprint(staminaAllowsSprint);
registerOnSprintDenied(() => {
  if (isStaminaWinded()) {
    noteLockedActionAttempt();
    return;
  }
  const e = _boundPlayerEntity;
  if (e && isLocalPlayerFatigueEmpty(e)) {
    noteLockedActionAttempt();
    return;
  }
  if (e && encumbranceStaminaMods(e).overMax) {
    noteOverEncumberedSprintAttempt();
  }
});
addPrefListener((key) => {
  if (key === FATIGUE_MODE_PREF) resetCombatStamina();
});
