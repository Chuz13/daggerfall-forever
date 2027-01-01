// @ts-check
// ═══════════════════════════════════════════════════════════════════
// WAYS OF TAMRIEL — WAY OF THE DRUID: 3P-ONLY WILD FORMS & PRIMAL RESONANCE (W3)
//
// Strictly 3P-only Wild Forms (Wolf, Bear, Giant Bat, Thorn Spriggan):
// - Zero writes to `entity.racialOverride`, `entity.racialOverridePending`,
//   `entity.isInBeastForm`, or `entity.apotheosis`.
// - Full compatibility with Lycanthropy (full-moon auto-reverts Druid form;
//   Druid forms locked while `liveLycanthropy?.isTransformed`), Vampirism
//   (Spriggan regens in moonlight without bypassing burnAmounts.js; harmony <= 0),
//   Lichdom (-15% Spriggan heal, harmony <= 0, consecration requires
//   necroTaint < DEFILER or Mortal Disguise), and Ascended God (Rule 26: stacks).
// - Bat native flight via `shared.js` `isDruidFlying(entity) && !levitateWarded()`,
//   upkeep via `combat`/`light` FP (`triggerWinded: false` -> `flySink()`) or
//   `classic`/`classicPlus` `1 MP / 3s` -> `flySink()`, plus unconditional
//   `4.0s` Feather-Fall grace on ANY mid-air revert, toggle-OFF, KO, or QuickLoad.
// - Primal Resonance (Lv. 1-40) scales AR, claw skill, WEAPON_MATERIALS pen,
//   and 40% main-hand weapon enchant resonance while keeping worn armor/ring
//   enchantments active and skipping armor hit-XP & armor regen penalty in
//   Wolf/Bear/Bat.
// - Registers cycle-free hooks in renderer.js (Night Vision), combatStamina.js,
//   formulas.js (dual-core stock + PCAAO), shared.js, motor.js, weaponRig.js,
//   builtinArmorSkills.js, and lycanthropy.js.
// ═══════════════════════════════════════════════════════════════════

import { getPref, addPrefListener } from '../uiPrefs.js';
import { t } from '../textManager.js';
import { SKILLS, skillValue } from '../skills.js';
import { WEAPON_MATERIALS } from '../../characters/weapons.js';
import { RACES } from '../races.js';
import { EQUIP_SLOTS, equipTableOf, slotForBodyPart } from '../equip.js';
import { NUMBER_BODY_PARTS, itemArmorValue } from '../armorMaterials.js';
import { computeEntityMods } from '../entityMods.js';
import { FATIGUE_MULTIPLIER, maxFatigue } from '../statMods.js';
import { dateFromClassicMinutes, isFullMoonFromMinutes, seasonValue } from '../gameDate.js';
import { liveLycanthropy, registerBeforeLycanTransformHook } from '../lycanthropy.js';
import { liveVampirism } from '../vampirism.js';
import { isAnyLich, isPlayerDisguised } from '../necromancy/lichdomStatus.js';
import { getTaintTier, TAINT_TIERS } from '../necromancy/necroTaint.js';
import { registerNightVisionSource } from '../../render/renderer.js';
import { registerPlayerMeleeReachMod } from '../../combat/playerWeapon.js';
import {
  registerWayStaminaMod,
  fatigueModeNow,
  isCombatStaminaActive,
  isLightStaminaOn,
} from '../../combat/combatStamina.js';
import {
  registerDruidCombatHook,
  registerDruidIncomingHook,
  registerPlayerStruckListener,
} from '../../combat/formulas.js';
import { registerSpellCostMod } from '../spellcost.js';
import { registerCastSpeedMod } from '../castSpeed.js';
import {
  registerFlySink,
  registerSwimSpeedMod,
  registerRunSpeedMod,
  registerFlySpeedMod,
  registerFootSpeedMod,
} from '../../player/motor.js';
import { registerArmorXpSkipPredicate } from '../skills/builtinArmorSkills.js';
import {
  waysMasterOn,
  wayFeatureOn,
  getWayData,
  registerWaysCleanupHandler,
  notifyWaysChanged,
} from './waysStore.js';
import {
  isWayActive,
  wayRank,
  hasWayBoon,
  registerWayHudChipProvider,
} from './waysCore.js';
import { quarryCombatMods } from './rangerTracking.js';

/** Canonical list of the 4 strictly 3P-only Druid Wild Forms. */
export const DRUID_FORM_IDS = Object.freeze(['wolf', 'bear', 'bat', 'spriggan']);

export const DRUID_FEATHER_GRACE_S = 4.0;
export const DRUID_SONAR_COOLDOWN_S = 10.0;
export const DRUID_HOWL_COOLDOWN_S = 25.0;
export const DRUID_ROAR_COOLDOWN_S = 20.0;
export const DRUID_COMMUNE_COOLDOWN_MIN = 60;
export const DRUID_WEATHER_HARMONY_COOLDOWN_MIN = 1440;
export const DRUID_TOWN_WARN_S = 10.0;
export const DRUID_BAT_SINK_RATE = 0.65;

/** Innate Hotbar spell tags (0 new ACTIONS keybinds). */
export const DRUID_INNATE_TAGS = Object.freeze({
  wolf: 'way_druid_form_wolf',
  bear: 'way_druid_form_bear',
  bat: 'way_druid_form_bat',
  spriggan: 'way_druid_form_spriggan',
  ability: 'way_druid_form_ability',
  commune: 'way_druid_commune',
  weather: 'way_druid_weather',
});

/**
 * Canonical definitions for the 4 Druid 3P-only Wild Forms.
 * Archives verified against `src/characters/enemy/enemyBasics.js`:
 *   Spriggan = 257 (mobileType 2), Giant Bat = 258 (mobileType 3),
 *   Bear = 259 (mobileType 4), Wolf = DEX 1612 (fallback 260, mobileType 5).
 */
export const DRUID_FORMS = Object.freeze({
  wolf: Object.freeze({
    id: 'wolf',
    minRank: 1,
    nameKey: 'ways.druid.form.wolf',
    nameFallback: 'Timber Wolf',
    mwIds: Object.freeze(['bm_wolf_grey', 'bm_wolf_red']),
    tex2d: 1612,
    tex2dFallback: 260,
    mobileType: 5,
    scale: 0.92,
    sounds: Object.freeze({ move: 130, bark: 131, attack: 132 }),
    baseAR: 6,
    maxAR: Infinity,
    hpMult: 1.0,
    speedMult: 1.30,
    stealthBonus: 25,
    runningBonus: 30,
    jumpingBonus: 30,
    coldDegrees: 0,
    nightVision: 0.22,
    clawFp: 4.0,
    dmgMult: 1.0,
    bleedChance: 0.35,
    poiseMult: 1.0,
    staggerMult: 1.0,
    blockMult: 1.0,
    flankingBonusMult: 1.25,
    arrowVuln: 1.0,
    fireVuln: 1.0,
    poisonResist: 0,
    diseaseResist: 0,
    canCast: false,
    canFly: false,
    flyAnimSpeed: 6,
    skipArmorSystems: true,
    abilityTag: DRUID_INNATE_TAGS.ability,
    abilityNameKey: 'ways.druid.ability.howl.name',
    abilityNameFallback: 'Pack Howl',
  }),
  bear: Object.freeze({
    id: 'bear',
    minRank: 2,
    nameKey: 'ways.druid.form.bear',
    nameFallback: 'Great Bear',
    mwIds: Object.freeze(['bm_bear_black', 'bm_bear_brown', 'bm_bear_snow_unique']),
    tex2d: 259,
    tex2dFallback: 259,
    mobileType: 4,
    scale: 1.05,
    sounds: Object.freeze({ move: 127, bark: 128, attack: 129 }),
    baseAR: 12,
    maxAR: Infinity,
    hpMult: 1.35,
    speedMult: 1.0,
    stealthBonus: 0,
    runningBonus: 0,
    jumpingBonus: 0,
    coldDegrees: 15,
    nightVision: 0,
    clawFp: 7.5,
    dmgMult: 1.10,
    bleedChance: 0.15,
    poiseMult: 1.25,
    staggerMult: 0.50,
    blockMult: 0.80,
    flankingBonusMult: 1.0,
    arrowVuln: 1.0,
    fireVuln: 1.0,
    poisonResist: 0,
    diseaseResist: 0,
    canCast: false,
    canFly: false,
    flyAnimSpeed: 6,
    skipArmorSystems: true,
    abilityTag: DRUID_INNATE_TAGS.ability,
    abilityNameKey: 'ways.druid.ability.roar.name',
    abilityNameFallback: 'Bear Roar',
  }),
  bat: Object.freeze({
    id: 'bat',
    minRank: 3,
    nameKey: 'ways.druid.form.bat',
    nameFallback: 'Giant Bat',
    mwIds: null, // ALWAYS 2D animated MobileUnit TEXTURE.258
    tex2d: 258,
    tex2dFallback: 258,
    mobileType: 3,
    scale: 0.90,
    sounds: Object.freeze({ move: 124, bark: 125, attack: 126 }),
    baseAR: 4,
    maxAR: 6,
    hpMult: 0.65,
    speedMult: 1.10,
    stealthBonus: 15,
    runningBonus: 0,
    jumpingBonus: 0,
    coldDegrees: 0,
    nightVision: 0.22,
    clawFp: 3.0,
    dmgMult: 0.35, // Feral Nip anti-cheese
    bleedChance: 0,
    poiseMult: 0.50,
    staggerMult: 1.25,
    blockMult: 1.0,
    flankingBonusMult: 1.0,
    arrowVuln: 1.50,
    fireVuln: 1.50,
    poisonResist: 0,
    diseaseResist: 0,
    canCast: false,
    canFly: true,
    flyAnimSpeed: 10, // FLY_ANIM_SPEED = 10
    skipArmorSystems: true,
    abilityTag: DRUID_INNATE_TAGS.ability,
    abilityNameKey: 'ways.druid.ability.sonar.name',
    abilityNameFallback: 'Echolocation',
  }),
  spriggan: Object.freeze({
    id: 'spriggan',
    minRank: 4,
    nameKey: 'ways.druid.form.spriggan',
    nameFallback: 'Thorn Spriggan',
    mwIds: Object.freeze(['bm_spriggan']),
    tex2d: 257,
    tex2dFallback: 257,
    mobileType: 2,
    scale: 1.0,
    sounds: Object.freeze({ move: 121, bark: 122, attack: 123 }),
    baseAR: 9,
    maxAR: Infinity,
    hpMult: 1.0,
    speedMult: 1.05,
    stealthBonus: 0,
    runningBonus: 0,
    jumpingBonus: 0,
    coldDegrees: 0,
    nightVision: 0,
    clawFp: 4.5,
    dmgMult: 0.90,
    bleedChance: 0,
    poiseMult: 1.0,
    staggerMult: 1.0,
    blockMult: 1.0,
    flankingBonusMult: 1.0,
    arrowVuln: 1.0,
    fireVuln: 1.25,
    poisonResist: 50,
    diseaseResist: 50,
    canCast: true, // ONLY casting wild form (-25% MP, +20% cast speed)
    canFly: false,
    flyAnimSpeed: 6,
    skipArmorSystems: false,
    abilityTag: DRUID_INNATE_TAGS.ability,
    abilityNameKey: 'ways.druid.form.spriggan',
    abilityNameFallback: 'Thorn Spriggan',
  }),
});

// ── Transient Runtime State (Never Saved; Cleared on Load/Reset/Toggle-OFF) ──

let _activeForm = null;
/** @type {any} */
let _shiftedEntity = null;
let _savedBaseMaxHp = null;
let _featherGraceUntilMs = 0;
let _flyCarryRaw = 0;
let _flyMpCarry = 0;
let _flySinking = false;
let _regenHpCarry = 0;
let _regenMpCarry = 0;
/** @type {((target: any) => boolean) | null} */
let _wildBondTargetChecker = null;
/** @type {((on: boolean) => void) | null} */
let _druidThirdHoldHandler = null;

/**
 * Registers the camera-layer handler (`mwView.js` `mwViewHoldDruidThird`) without
 * creating a systems -> player/mwView upward import cycle.
 * @param {((on: boolean) => void) | null} fn
 */
export function registerDruidThirdHoldHandler(fn) {
  _druidThirdHoldHandler = typeof fn === 'function' ? fn : null;
}

/**
 * Registers an optional dependency-free predicate `(target) => boolean` supplied by
 * `wildBond.js` so Timber Wolf receives its `+25%` flanking bonus against a bonded
 * companion's current target.
 * @param {((target: any) => boolean) | null} fn
 */
export function setWildBondTargetChecker(fn) {
  _wildBondTargetChecker = typeof fn === 'function' ? fn : null;
}

// ── Live Pref & Eligibility Gates ────────────────────────────────────────────

/** Whether Druid Wild Shapes are currently enabled in live settings. */
export function druidShapeshiftOn() {
  return waysMasterOn() && wayFeatureOn('druid') && getPref('dffWayDruidShapeshift') !== false;
}

/** Returns frozen definition for `formId`, or `null`. */
export function druidFormDef(formId) {
  if (typeof formId !== 'string') return null;
  return DRUID_FORMS[formId] ?? null;
}

/**
 * Returns the currently active Druid wild form ID (`'wolf'|'bear'|'bat'|'spriggan'`),
 * or `null` when in human form, disabled, or blocked by Lycanthropy transformation.
 * @param {any} [entity]
 */
export function activeDruidFormId(entity = null) {
  if (!_activeForm) return null;
  if (!druidShapeshiftOn() || !isWayActive('druid')) return null;
  const ent = entity ?? _shiftedEntity;
  if (ent && (!ent.isPlayer || ent.peer)) return null;
  if (ent && liveLycanthropy(ent)?.isTransformed) return null;
  return _activeForm;
}

/** Whether the player is currently in any Druid Wild Form. */
export function isDruidWildForm(entity = null) {
  return activeDruidFormId(entity) !== null;
}

/** Whether the player is in a beast-claw form (Wolf, Bear, or Bat — skips armor XP & armor regen penalty). */
export function isDruidBeastClawForm(entity = null) {
  const f = activeDruidFormId(entity);
  return f === 'wolf' || f === 'bear' || f === 'bat';
}

/** Whether spellcasting is permitted for the player right now (human form or Thorn Spriggan). */
export function isDruidCastingForm(entity = null) {
  const f = activeDruidFormId(entity);
  return f === null || f === 'spriggan';
}

/** Whether Giant Bat native flight is active (consumed by `shared.js` with `!levitateWarded()`). */
export function isDruidFlying(entity = null) {
  return activeDruidFormId(entity) === 'bat';
}

/** Whether the `4.0s` Feather-Fall safety grace is active after a mid-air Bat/form exit. */
export function isDruidFeatherGrace(_entity = null, nowMs = Date.now()) {
  return _featherGraceUntilMs > 0 && nowMs < _featherGraceUntilMs;
}

/**
 * Arms `DRUID_FEATHER_GRACE_S` (`4.0s`) Feather-Fall safety (`player.slowFalling`).
 * Used on mid-air Bat/form revert AND mid-air save/QuickLoad restore (`#10a`).
 * @param {number} [nowMs]
 * @param {number} [durationS]
 */
export function armDruidFeatherGrace(nowMs = Date.now(), durationS = DRUID_FEATHER_GRACE_S) {
  const now = Number.isFinite(nowMs) ? Number(nowMs) : Date.now();
  const dur = Number.isFinite(durationS) && durationS > 0 ? Number(durationS) : DRUID_FEATHER_GRACE_S;
  _featherGraceUntilMs = Math.max(_featherGraceUntilMs, now + dur * 1000);
  return true;
}

/**
 * Mid-air QuickLoad / Save-Load safety (`#10a`): if the loaded player starts airborne
 * (`!grounded && !inWater && heightAboveGround > 1.5m`, e.g. saved mid-flight in transient
 * Giant Bat form), arms `4.0s` Feather-Fall grace so loading never drops them to fall death.
 * @param {{ grounded?: boolean, heightAboveGround?: number, inWater?: boolean, nowMs?: number }} [ctx]
 */
export function armAirborneLoadFeatherSafety(ctx = {}) {
  const { grounded = true, heightAboveGround = 0, inWater = false, nowMs = Date.now() } = ctx ?? {};
  if (!grounded && !inWater && Number.isFinite(heightAboveGround) && heightAboveGround > 1.5) {
    return armDruidFeatherGrace(nowMs, DRUID_FEATHER_GRACE_S);
  }
  return false;
}

/** Whether Giant Bat is currently out of flight stamina/magicka and smoothly gliding down via `flySink()`. */
export function isDruidFlySinking() {
  return _activeForm === 'bat' && _flySinking;
}

/** Tide-Skin passive: Rank IV Druid, or Rank III for Argonian players (water breathing + +60% swim). */
export function hasTideSkin(entity = null) {
  if (!waysMasterOn() || !isWayActive('druid')) return false;
  const rank = wayRank('druid');
  const ent = entity ?? _shiftedEntity;
  const reqRank = ent?.raceId === RACES.Argonian ? 3 : 4;
  return rank >= reqRank;
}

/** Primal Evolution passive: Rank V active Druid. */
export function hasPrimalEvolution(_entity = null) {
  return waysMasterOn() && isWayActive('druid') && wayRank('druid') >= 5;
}

/** Peaceful passage among ordinary beasts while in Thorn Spriggan form. */
export function isPeacefulToBeasts(entity = null) {
  return activeDruidFormId(entity) === 'spriggan';
}

/**
 * Lich soft-tension check for consecrating living groves:
 * Requires `necroTaint < TAINT_TIERS.DEFILER` OR active `Mortal Disguise` (`isPlayerDisguised`).
 * Never blocks shifting into forms!
 * @param {any} entity
 */
export function canConsecrateGrove(entity) {
  if (!entity) return { ok: true };
  if (isPlayerDisguised(entity)) return { ok: true, disguised: true };
  const tier = getTaintTier(entity);
  if (tier === TAINT_TIERS.DEFILER || tier === TAINT_TIERS.ABOMINATION) {
    return {
      ok: false,
      reason: 'necro_taint',
      message: t(
        'ways.druid.lich.taintConsecrate',
        'The lingering taint of undeath recoils from the living grove; mask your nature or cleanse the taint first.',
      ),
    };
  }
  return { ok: true };
}

/**
 * Validates whether `entity` can shift into `formId` right now.
 * @param {any} entity
 * @param {string} formId
 * @param {{ online?: boolean, bypassRank?: boolean }} [opts]
 */
export function canShiftIntoForm(entity, formId, opts = {}) {
  const def = druidFormDef(formId);
  if (!def) return { ok: false, reason: 'unknown_form' };
  if (!druidShapeshiftOn()) {
    return {
      ok: false,
      reason: 'disabled',
      message: t('ways.druid.shift.lockedDisabled', 'Druidic shapeshifting is currently quieted in your settings.'),
    };
  }
  if (opts.online) {
    return {
      ok: false,
      reason: 'online',
      message: t('ways.druid.shift.lockedOnline', 'Wild shapes cannot be woven while walking beside other travellers.'),
    };
  }
  if (entity && liveLycanthropy(entity)?.isTransformed) {
    return {
      ok: false,
      reason: 'lycanthropy',
      message: t(
        'ways.druid.shift.lockedLycan',
        "Hircine's blood holds sway; no druidic shape can answer while the beast rules you.",
      ),
    };
  }
  if (!opts.bypassRank) {
    if (!isWayActive('druid') || wayRank('druid') < def.minRank) {
      return {
        ok: false,
        reason: 'rank_locked',
        message: t(
          'ways.druid.shift.lockedRank',
          'The Way of the Druid is not yet deep enough to take the shape of the {form}.',
          { form: t(def.nameKey, def.nameFallback) },
        ),
      };
    }
  }
  return { ok: true, def };
}

// ── HP keepFraction Scaling (Never Mutates racialOverride / apotheosis) ──────

function applyFormMaxHp(entity, targetMult) {
  if (!entity || typeof entity !== 'object') return;
  const curMax = Number(entity.maxHealth);
  if (!Number.isFinite(curMax) || curMax <= 0) return;

  if (_savedBaseMaxHp == null) {
    _savedBaseMaxHp = curMax;
  }
  const curHp = Number.isFinite(entity.health) ? entity.health : curMax;
  const frac = Math.max(0, Math.min(1, curHp / Math.max(1, curMax)));

  const nextMax = Math.max(1, Math.round(_savedBaseMaxHp * targetMult));
  // Handle entities with writable maxHealth (or rawMaxHealth accessor)
  const desc = Object.getOwnPropertyDescriptor(entity, 'maxHealth');
  if (!desc || desc.writable || typeof desc.set === 'function') {
    entity.maxHealth = nextMax;
  } else if (Number.isFinite(entity.rawMaxHealth)) {
    const rawBase = entity._druidSavedRawMaxHp ?? entity.rawMaxHealth;
    entity._druidSavedRawMaxHp = rawBase;
    entity.rawMaxHealth = Math.max(1, Math.round(rawBase * targetMult));
  }
  const effectiveMax = Number.isFinite(entity.maxHealth) ? entity.maxHealth : nextMax;
  if (curHp > 0) {
    entity.health = Math.max(1, Math.min(effectiveMax, Math.round(effectiveMax * frac)));
  }
}

function restoreBaseMaxHp(entity) {
  if (!entity || typeof entity !== 'object') {
    _savedBaseMaxHp = null;
    return;
  }
  if (_savedBaseMaxHp != null) {
    const curMax = Math.max(1, Number(entity.maxHealth) || _savedBaseMaxHp);
    const curHp = Number.isFinite(entity.health) ? entity.health : curMax;
    const frac = Math.max(0, Math.min(1, curHp / curMax));
    const desc = Object.getOwnPropertyDescriptor(entity, 'maxHealth');
    if (!desc || desc.writable || typeof desc.set === 'function') {
      entity.maxHealth = _savedBaseMaxHp;
    } else if (entity._druidSavedRawMaxHp != null) {
      entity.rawMaxHealth = entity._druidSavedRawMaxHp;
    }
    delete entity._druidSavedRawMaxHp;
    const restoredMax = Number.isFinite(entity.maxHealth) ? entity.maxHealth : _savedBaseMaxHp;
    if (curHp > 0) {
      entity.health = Math.max(1, Math.min(restoredMax, Math.round(restoredMax * frac)));
    }
  }
  _savedBaseMaxHp = null;
}

// ── Shift / Revert / Reset Lifecycle ─────────────────────────────────────────

/**
 * Shifts `entity` into `formId` (or reverts if already in `formId` unless `opts.noToggle`).
 * Always enters independent `druidForcedThird` 3P camera; NEVER touches `racialOverride`,
 * `isInBeastForm`, or `apotheosis`.
 *
 * @param {any} entity
 * @param {string} formId
 * @param {{ online?: boolean, bypassRank?: boolean, airborne?: boolean, nowMs?: number, noToggle?: boolean, silent?: boolean }} [opts]
 */
export function shiftDruidForm(entity, formId, opts = {}) {
  if (!entity) return { ok: false, formId: null, reason: 'no_entity' };

  // Toggle back to mortal form if already in the requested form
  if (_activeForm === formId && !opts.noToggle) {
    const rev = revertDruidForm(entity, {
      airborne: opts.airborne,
      nowMs: opts.nowMs,
      silent: opts.silent,
      reason: 'toggle',
    });
    return {
      ok: true,
      formId: null,
      reverted: true,
      featherGrace: rev.featherGrace,
      message: t('ways.druid.shift.revert', 'The wild shape ebbs away and you stand in mortal form once more.'),
    };
  }

  const gate = canShiftIntoForm(entity, formId, opts);
  if (!gate.ok || !gate.def) {
    return { ok: false, formId: _activeForm, reason: gate.reason, message: gate.message };
  }

  const prevForm = _activeForm;
  const nowMs = Number.isFinite(opts.nowMs) ? Number(opts.nowMs) : Date.now();
  // Shifting out of Bat mid-air into another form still grants 4.0s Feather-Fall safety!
  if (prevForm === 'bat' && opts.airborne) {
    _featherGraceUntilMs = nowMs + DRUID_FEATHER_GRACE_S * 1000;
  }

  _activeForm = gate.def.id;
  _shiftedEntity = entity;
  _flyCarryRaw = 0;
  _flyMpCarry = 0;
  _flySinking = false;
  _regenHpCarry = 0;
  _regenMpCarry = 0;

  applyFormMaxHp(entity, gate.def.hpMult);

  const dd = getWayData('druid');
  if (dd) dd.activeForm = gate.def.id;

  _druidThirdHoldHandler?.(true);
  ensureDruidEngineHooks();
  ensureDruidInnateAbilities(entity);
  computeEntityMods(entity);
  notifyWaysChanged();

  return {
    ok: true,
    formId: gate.def.id,
    reverted: false,
    def: gate.def,
    message: t(
      'ways.druid.shift.enter',
      'Your bones yield to the wild—you take the shape of the {form}.',
      { form: t(gate.def.nameKey, gate.def.nameFallback) },
    ),
  };
}

/**
 * Cleanly reverts from any active Druid Wild Form back to mortal shape.
 * Guarantees `4.0s` Feather-Fall grace whenever reverting from Giant Bat or while airborne
 * (including toggle-OFF, KO, QuickLoad, fast-travel, Lycanthropy full-moon, or scene reset).
 *
 * @param {any} [entity]
 * @param {{ airborne?: boolean, nowMs?: number, silent?: boolean, reason?: string, clearFeather?: boolean }} [opts]
 */
export function revertDruidForm(entity = null, opts = {}) {
  const ent = entity ?? _shiftedEntity;
  const wasForm = _activeForm;
  const nowMs = Number.isFinite(opts.nowMs) ? Number(opts.nowMs) : Date.now();

  let featherGrace = false;
  if (
    !opts.clearFeather &&
    wasForm &&
    (wasForm === 'bat' || opts.airborne)
  ) {
    _featherGraceUntilMs = nowMs + DRUID_FEATHER_GRACE_S * 1000;
    featherGrace = true;
  }

  _activeForm = null;
  _flyCarryRaw = 0;
  _flyMpCarry = 0;
  _flySinking = false;
  _regenHpCarry = 0;
  _regenMpCarry = 0;

  if (ent) restoreBaseMaxHp(ent);
  else _savedBaseMaxHp = null;
  _shiftedEntity = null;

  const dd = getWayData('druid');
  if (dd) dd.activeForm = null;

  _druidThirdHoldHandler?.(false);
  if (ent) {
    ensureDruidInnateAbilities(ent);
    computeEntityMods(ent);
  }
  notifyWaysChanged();

  return {
    ok: true,
    wasForm,
    featherGrace,
    message: wasForm
      ? t('ways.druid.shift.revert', 'The wild shape ebbs away and you stand in mortal form once more.')
      : '',
  };
}

/** Clears all transient Druid form state (used on new game, restore, or test reset). */
export function resetDruidRuntime({ preserveFeather = false } = {}) {
  const ent = _shiftedEntity;
  const wasBat = _activeForm === 'bat';
  if (preserveFeather && wasBat) {
    _featherGraceUntilMs = Date.now() + DRUID_FEATHER_GRACE_S * 1000;
  } else if (!preserveFeather) {
    _featherGraceUntilMs = 0;
  }
  _activeForm = null;
  _flyCarryRaw = 0;
  _flyMpCarry = 0;
  _flySinking = false;
  _regenHpCarry = 0;
  _regenMpCarry = 0;
  if (ent) restoreBaseMaxHp(ent);
  else _savedBaseMaxHp = null;
  _shiftedEntity = null;
  const dd = getWayData('druid');
  if (dd) dd.activeForm = null;
  _druidThirdHoldHandler?.(false);
}

// ── Primal Resonance (Lv. 1–40 Scaling) ──────────────────────────────────────

/** Average base armor rating of the player's currently equipped armor pieces across 7 body parts. */
export function wornAverageArmorRating(entity) {
  const table = entity ? equipTableOf(entity) : null;
  if (!table) return 0;
  let sum = 0;
  for (let part = 0; part < NUMBER_BODY_PARTS; part++) {
    const slot = slotForBodyPart(part);
    const item = slot ? table[slot] : null;
    if (item && item.group === 'Armor') {
      sum += Math.max(0, Number(itemArmorValue(item)) || 0);
    }
  }
  return sum / NUMBER_BODY_PARTS;
}

/**
 * Primal Resonance Armor Rating:
 * `AR = max(round(wornAvgAR * 0.75), baseAR + floor(Lv * 0.6) + floor(Alt / 10))`
 * Hard-capped at `AR <= 6` in Giant Bat form.
 * @param {any} entity
 * @param {string | null} [formId]
 */
export function druidArmorRating(entity, formId = null) {
  const fId = formId ?? activeDruidFormId(entity);
  const def = druidFormDef(fId);
  if (!def || !entity) return 0;

  const wornAvg = wornAverageArmorRating(entity);
  const lv = Math.max(1, Math.min(40, Math.trunc(Number(entity.level) || 1)));
  const alt = Math.max(0, Number(skillValue(entity, SKILLS.Alteration)) || 0);
  const evoBonus = hasPrimalEvolution(entity) ? 3 : 0;

  const naturalAR = def.baseAR + evoBonus + Math.floor(lv * 0.6) + Math.floor(alt / 10);
  const resonanceAR = Math.round(wornAvg * 0.75);
  const raw = Math.max(resonanceAR, naturalAR);
  return Number.isFinite(def.maxAR) ? Math.min(def.maxAR, raw) : raw;
}

/**
 * Primal Resonance Claw Skill:
 * `max(H2H, round(Alt * 0.85), round(Rest * 0.75))`
 * @param {any} entity
 */
export function druidClawSkill(entity) {
  if (!entity) return 0;
  const h2h = Math.max(0, Number(skillValue(entity, SKILLS.HandToHand)) || 0);
  const alt = Math.max(0, Number(skillValue(entity, SKILLS.Alteration)) || 0);
  const rest = Math.max(0, Number(skillValue(entity, SKILLS.Restoration)) || 0);
  return Math.max(h2h, Math.round(alt * 0.85), Math.round(rest * 0.75));
}

/**
 * Primal Resonance Claw Material Penetration (`WEAPON_MATERIALS`: Iron=0 -> Daedric=9).
 * Scales by Druid rank & character level so wild forms never bounce off Daedra/Golems at high level.
 * @param {any} entity
 */
export function druidClawMaterial(entity) {
  const rank = isWayActive('druid') ? wayRank('druid') : 1;
  const lv = Math.max(1, Math.trunc(Number(entity?.level) || 1));
  if (rank >= 5 || lv >= 24) return WEAPON_MATERIALS.Daedric;
  if (rank >= 4) return lv >= 18 ? WEAPON_MATERIALS.Ebony : WEAPON_MATERIALS.Adamantium;
  if (rank >= 3) return lv >= 12 ? WEAPON_MATERIALS.Mithril : WEAPON_MATERIALS.Dwarven;
  if (rank >= 2) return lv >= 8 ? WEAPON_MATERIALS.Elven : WEAPON_MATERIALS.Silver;
  return lv >= 5 ? WEAPON_MATERIALS.Steel : WEAPON_MATERIALS.Iron;
}

/**
 * 40% main-hand weapon enchantment resonance while shifted.
 * Reads the equipped RightHand weapon without unequipping it.
 * @param {any} entity
 */
export function druidMainHandEnchantResonance(entity) {
  const table = entity ? equipTableOf(entity) : null;
  const wpn = table?.[EQUIP_SLOTS.RightHand] ?? null;
  const enchs = Array.isArray(wpn?.enchantments) ? wpn.enchantments : [];
  const hasEnchant = enchs.length > 0;
  // Flat bonus damage proxy from weapon enchantment count/material at 40% resonance
  const bonusDamage = hasEnchant ? Math.max(1, Math.round((2 + enchs.length * 2 + Math.max(0, wpn.material ?? 0)) * 0.40)) : 0;
  return {
    factor: 0.40,
    weapon: wpn,
    hasEnchant,
    enchantments: enchs,
    bonusDamage,
  };
}

const NEUTRAL_CLAW_PROFILE = Object.freeze({
  active: false,
  formId: null,
  skill: 0,
  material: WEAPON_MATERIALS.Iron,
  dmgMult: 1.0,
  flankingMult: 1.0,
  bleedChance: 0,
  poiseMult: 1.0,
  enchantResonance: 0,
  enchantBonus: 0,
  toHitBonus: 0,
});

/**
 * Unified Dual-Core (`formulas.js` + `pcaao.js`) Druid Claw Combat Profile.
 * - Wolf: `+25%` flanking vs Wild-Bond companion target OR Ranger Quarry (`quarryCombatMods`) + bleed
 * - Bear: `1.25x` poise/stagger + heavy claws
 * - Bat: `0.35x` Feral Nip (anti-cheese)
 * - Primal Evolution (Rank V): `+10%` claw damage & Daedric pen
 * - Lunar attunement: Full Moon gives Wolf/Bat `+5` to-hit
 *
 * @param {any} attacker
 * @param {any} target
 * @param {{ nowMinutes?: number, nowMs?: number, wildBondTarget?: boolean }} [ctx]
 */
export function druidClawCombatProfile(attacker, target, ctx = {}) {
  const formId = activeDruidFormId(attacker);
  const def = druidFormDef(formId);
  if (!def || !attacker?.isPlayer || attacker.peer) return NEUTRAL_CLAW_PROFILE;

  const skill = druidClawSkill(attacker);
  const material = druidClawMaterial(attacker);
  const evoMult = hasPrimalEvolution(attacker) ? 1.10 : 1.0;
  const dmgMult = def.dmgMult * evoMult;

  let flankingMult = 1.0;
  if (formId === 'wolf' && target) {
    const isQuarry = Boolean(quarryCombatMods(attacker, target, { nowMs: ctx.nowMs }).marked);
    const isBondTarget = Boolean(ctx.wildBondTarget || _wildBondTargetChecker?.(target));
    if (isQuarry || isBondTarget) {
      flankingMult = def.flankingBonusMult; // 1.25x (+25% flanking)
    }
  }

  const ench = druidMainHandEnchantResonance(attacker);
  const lunar = ctx.nowMinutes != null ? druidSeasonalAttunement(ctx.nowMinutes) : null;
  const druidRank = isWayActive('druid') ? wayRank('druid') : 1;
  // Natural predator instinct bonus so wild-form claws/bites connect reliably even on non-H2H characters
  const instinctBonus = 12 + druidRank * 2;
  const toHitBonus = instinctBonus + (lunar && (formId === 'wolf' || formId === 'bat') && lunar.fullMoon ? 5 : 0);

  return {
    active: true,
    formId: def.id,
    skill,
    material,
    dmgMult,
    flankingMult,
    bleedChance: def.bleedChance,
    poiseMult: def.poiseMult,
    enchantResonance: ench.hasEnchant ? ench.factor : 0,
    enchantBonus: ench.bonusDamage,
    toHitBonus,
  };
}

/**
 * Unified Dual-Core incoming damage & stagger modifiers for a shifted Druid:
 * - Bat: `+50%` Arrow & Fire vulnerability (`1.50x`)
 * - Spriggan: `+25%` Fire vulnerability (`1.25x`)
 * - Bear: `-50%` stagger (`staggerMult: 0.50`)
 *
 * @param {any} target
 * @param {{ isArrow?: boolean, isFire?: boolean }} [info]
 */
export function druidIncomingDamageMult(target, info = {}) {
  const formId = activeDruidFormId(target);
  const def = druidFormDef(formId);
  if (!def) return { dmgMult: 1.0, staggerMult: 1.0, formId: null };

  let dmgMult = 1.0;
  if (info?.isArrow && def.arrowVuln !== 1.0) dmgMult *= def.arrowVuln;
  if (info?.isFire && def.fireVuln !== 1.0) dmgMult *= def.fireVuln;
  return {
    dmgMult,
    staggerMult: def.staggerMult,
    formId: def.id,
  };
}

/**
 * Thorn Spriggan spellcasting modifiers (`-25%` MP cost, `+20%` cast speed).
 * Returns `{ active: false, canCast: false }` in Wolf/Bear/Bat so offensive casting is blocked.
 * @param {any} entity
 */
export function druidSprigganCastMods(entity) {
  const formId = activeDruidFormId(entity);
  if (formId === null) {
    return { active: false, canCast: true, costMult: 1.0, castSpeedMult: 1.0 };
  }
  if (formId === 'spriggan') {
    return { active: true, canCast: true, costMult: 0.75, castSpeedMult: 1.20 };
  }
  return {
    active: false,
    canCast: false,
    costMult: 1.0,
    castSpeedMult: 1.0,
    message: t('ways.druid.shift.noCast', 'Only the Thorn Spriggan may weave spells while in wild form.'),
  };
}

// ── Giant Bat Flight Upkeep & Spriggan Sun/Moon Regen + Briar Thorns ─────────

/**
 * Ticks Giant Bat flight resource upkeep (pause-safe):
 * - `combat` (`2.0 FP/s`) / `light` (`1.2 FP/s`): drains `entity.fatigue` (`x64` raw) with
 *   `triggerWinded: false`; reaching `0 FP` raises `_flySinking = true` (`flySink()`).
 * - `classic` / `classicPlus`: drains `1 MP / 3s`; reaching `0 MP` raises `_flySinking = true`.
 *
 * @param {any} entity
 * @param {number} dt
 * @param {{ paused?: boolean, airborne?: boolean, warded?: boolean }} [ctx]
 */
export function stepDruidBatFlight(entity, dt, ctx = {}) {
  if (activeDruidFormId(entity) !== 'bat' || ctx.paused || !(dt > 0)) {
    if (_activeForm !== 'bat') _flySinking = false;
    return { airborne: false, sinking: false, drained: 0 };
  }
  const airborne = Boolean(ctx.airborne);
  if (ctx.warded) {
    _flySinking = true;
    return { airborne, sinking: true, drained: 0, warded: true };
  }
  if (!airborne) {
    _flySinking = false;
    _flyCarryRaw = 0;
    _flyMpCarry = 0;
    return { airborne: false, sinking: false, drained: 0 };
  }

  let drained = 0;
  if (isCombatStaminaActive()) {
    const fpPerSec = isLightStaminaOn() ? 1.2 : 2.0;
    _flyCarryRaw += fpPerSec * FATIGUE_MULTIPLIER * dt;
    const whole = Math.floor(_flyCarryRaw);
    if (whole > 0) {
      _flyCarryRaw -= whole;
      const cur = Number.isFinite(entity.fatigue) ? entity.fatigue : maxFatigue(entity);
      const next = Math.max(0, cur - whole);
      entity.fatigue = next;
      drained = cur - next;
    }
    _flySinking = (entity.fatigue ?? 0) <= 0;
  } else {
    // Classic / Classic+: 1 MP every 3 seconds
    _flyMpCarry += dt / 3.0;
    const whole = Math.floor(_flyMpCarry);
    if (whole > 0) {
      _flyMpCarry -= whole;
      const curMp = Number.isFinite(entity.spellPoints) ? entity.spellPoints : 0;
      const nextMp = Math.max(0, curMp - whole);
      entity.spellPoints = nextMp;
      drained = curMp - nextMp;
    }
    _flySinking = (entity.spellPoints ?? 0) <= 0;
  }

  return { airborne: true, sinking: _flySinking, drained, mode: fatigueModeNow() };
}

/**
 * Ticks Thorn Spriggan sunlight regeneration (`2%` HP/s, `3%` MP/s).
 * - Vampires shift regen to moonlight (`!isSunlit && isNight && isOutdoors`) without ever bypassing `burnAmounts.js`.
 * - Liches suffer soft tension: `-15%` Spriggan heal (`0.85x`).
 *
 * @param {any} entity
 * @param {number} dt
 * @param {{ paused?: boolean, isSunlit?: boolean, isNight?: boolean, isOutdoors?: boolean }} [ctx]
 */
export function stepDruidSprigganRegen(entity, dt, ctx = {}) {
  if (activeDruidFormId(entity) !== 'spriggan' || ctx.paused || !(dt > 0) || (entity?.health ?? 0) <= 0) {
    return { active: false, healedHp: 0, restoredMp: 0 };
  }
  const isVamp = Boolean(liveVampirism(entity));
  const lit = isVamp
    ? Boolean(ctx.isOutdoors && ctx.isNight && !ctx.isSunlit)
    : Boolean(ctx.isOutdoors !== false && ctx.isSunlit);
  if (!lit) return { active: false, healedHp: 0, restoredMp: 0 };

  const lichMult = isAnyLich(entity) ? 0.85 : 1.0;
  const maxHp = Math.max(1, Number(entity.maxHealth) || 1);
  const maxMp = Math.max(0, Number(entity.maxSpellPoints) || 0);

  _regenHpCarry += maxHp * 0.02 * lichMult * dt;
  let healedHp = 0;
  const wholeHp = Math.floor(_regenHpCarry);
  if (wholeHp > 0 && Number.isFinite(entity.health)) {
    _regenHpCarry -= wholeHp;
    const nextHp = Math.min(maxHp, entity.health + wholeHp);
    healedHp = Math.max(0, nextHp - entity.health);
    entity.health = nextHp;
  }

  let restoredMp = 0;
  if (maxMp > 0) {
    _regenMpCarry += maxMp * 0.03 * dt;
    const wholeMp = Math.floor(_regenMpCarry);
    if (wholeMp > 0 && Number.isFinite(entity.spellPoints)) {
      _regenMpCarry -= wholeMp;
      const nextMp = Math.min(maxMp, entity.spellPoints + wholeMp);
      restoredMp = Math.max(0, nextMp - entity.spellPoints);
      entity.spellPoints = nextMp;
    }
  }

  return { active: true, healedHp, restoredMp, moonlight: isVamp, lichMult };
}

/**
 * Non-lethal Briar Thorns reflection for Thorn Spriggan (`foeThorns.js` pattern):
 * Reflects `18%` of melee damage back to the attacker, ALWAYS leaving the attacker at `>= 1` HP!
 * @param {any} attacker
 * @param {any} target
 * @param {number} damage
 */
export function druidSprigganThornsDamage(attacker, target, damage) {
  if (activeDruidFormId(target) !== 'spriggan' || !(damage > 0) || !attacker) return 0;
  const atkHp = Number(attacker.health ?? attacker.entity?.health ?? 0);
  if (!(atkHp > 1)) return 0; // strictly non-lethal
  const raw = Math.max(1, Math.round(damage * 0.18));
  return Math.min(raw, atkHp - 1);
}

/**
 * Seasonal, lunar & weather attunement for Way of the Druid (`gameDate.js`, `weatherSim.js`).
 * @param {number} [nowMinutes=0]
 * @param {string|number|null} [weatherKind=null]
 */
export function druidSeasonalAttunement(nowMinutes = 0, weatherKind = null) {
  const mins = Number.isFinite(nowMinutes) ? nowMinutes : 0;
  const fullMoon = isFullMoonFromMinutes(mins);
  const season = seasonValue(dateFromClassicMinutes(mins)); // 0=Fall, 1=Spring, 2=Summer, 3=Winter
  const w = String(weatherKind ?? '').toLowerCase();
  const rainy = w.includes('rain') || w.includes('storm') || w.includes('thunder');
  return {
    fullMoon,
    season,
    rainy,
    wolfBatBonusPct: fullMoon ? 10 : 0,
    herbYieldBonus: rainy ? 1 : 0,
    sprigganSunBonusPct: season === 1 || season === 2 ? 15 : 0,
  };
}

// ── Hotbar Innate Abilities (0 New Keybinds) & Active-Only HUD Chips ─────────

export const DRUID_FORM_REACH = Object.freeze({
  wolf: 3.5,
  bear: 4.0,
  spriggan: 3.7,
  bat: 4.0,
});

/** Effective melee reach (m) for an entity in Druid Wild Form (null/2.5 when mortal). */
export function druidWildFormReach(entity = null) {
  const formId = activeDruidFormId(entity);
  return formId ? (DRUID_FORM_REACH[formId] ?? 3.5) : 2.5;
}

export const DRUID_INNATE_INDICES = Object.freeze({
  wolf: -760,
  bear: -761,
  bat: -762,
  spriggan: -763,
  ability: -764,
  commune: -765,
  weather: -766,
});

const DRUID_INNATE_ICONS = Object.freeze({
  wolf: 32,
  bear: 28,
  bat: 37,
  spriggan: 24,
  ability: 33,
  commune: 34,
  weather: 35,
});

function formVoiceLabel(formId) {
  if (formId === 'bat') return t('ways.druid.ability.sonar.name', 'Echolocation');
  if (formId === 'bear') return t('ways.druid.ability.roar.name', 'Bear Roar');
  if (formId === 'spriggan') return t('ways.druid.ability.natureSense.name', 'Nature Sense');
  if (formId === 'wolf') return t('ways.druid.ability.howl.name', 'Pack Howl');
  return t('ways.druid.ability.voice.name', 'Wild Form Voice');
}

function makeDruidInnate(tag, index, nameKey, nameFallback, iconIndex) {
  return {
    index,
    name: t(nameKey, nameFallback),
    tag,
    custom: true,
    minimumCastingCost: true,
    noSpellPointCost: true,
    rangeType: 0,
    element: 4, // Magic (never Fire=0)
    icon: iconIndex,
    iconIndex,
    effects: [],
  };
}

/** Ensures `entity.spells` holds unlocked Druid Wild Form & ritual innate powers (upgrading legacy saves with index/icon/element). */
export function ensureDruidInnateAbilities(entity) {
  if (!entity) return false;
  if (!waysMasterOn() || !isWayActive('druid')) {
    return stripDruidInnateAbilities(entity);
  }
  if (!Array.isArray(entity.spells)) entity.spells = [];
  const rank = wayRank('druid');
  const allowShift = druidShapeshiftOn();
  const activeForm = activeDruidFormId(entity);
  const desired = [];

  if (allowShift) {
    for (const fId of DRUID_FORM_IDS) {
      const def = DRUID_FORMS[fId];
      if (rank >= def.minRank) {
        desired.push(makeDruidInnate(DRUID_INNATE_TAGS[fId], DRUID_INNATE_INDICES[fId], def.nameKey, def.nameFallback, DRUID_INNATE_ICONS[fId]));
      }
    }
    const voiceSp = makeDruidInnate(DRUID_INNATE_TAGS.ability, DRUID_INNATE_INDICES.ability, 'ways.druid.ability.voice.name', 'Wild Form Voice', DRUID_INNATE_ICONS.ability);
    voiceSp.name = formVoiceLabel(activeForm);
    desired.push(voiceSp);
  }
  desired.push(makeDruidInnate(DRUID_INNATE_TAGS.commune, DRUID_INNATE_INDICES.commune, 'ways.druid.commune.name', 'Commune with the Land', DRUID_INNATE_ICONS.commune));
  if (rank >= 3) {
    desired.push(makeDruidInnate(DRUID_INNATE_TAGS.weather, DRUID_INNATE_INDICES.weather, 'ways.druid.weather.name', 'Weather Harmony', DRUID_INNATE_ICONS.weather));
  }

  const wantedTags = new Set(desired.map((s) => s.tag));
  const allDruidTags = new Set(Object.values(DRUID_INNATE_TAGS));
  entity.spells = entity.spells.filter((s) => !allDruidTags.has(s?.tag) || wantedTags.has(s?.tag));
  for (const sp of desired) {
    const existing = entity.spells.find((s) => s?.tag === sp.tag);
    if (existing) {
      if (!Number.isFinite(existing.index)) existing.index = sp.index;
      if (!Number.isInteger(existing.icon) || (existing.icon === 32 && sp.icon !== 32)) existing.icon = sp.icon;
      if (!Number.isInteger(existing.iconIndex) || (existing.iconIndex === 32 && sp.iconIndex !== 32)) existing.iconIndex = sp.iconIndex;
      existing.element = 4;
      existing.name = sp.name;
    } else {
      entity.spells.push(sp);
    }
  }
  return true;
}

/** Cleanly removes all Druid innate Hotbar spells when Druid is off or released. */
export function stripDruidInnateAbilities(entity) {
  if (!entity || !Array.isArray(entity.spells)) return false;
  const allDruidTags = new Set(Object.values(DRUID_INNATE_TAGS));
  const before = entity.spells.length;
  entity.spells = entity.spells.filter((s) => !allDruidTags.has(s?.tag));
  return entity.spells.length !== before;
}

/** Active-only HUD chips (`0` chips when in human form and no Feather-Fall grace). */
export function druidFormHudChips(entity = null, nowMs = Date.now()) {
  const chips = [];
  const formId = activeDruidFormId(entity);
  if (formId) {
    const def = DRUID_FORMS[formId];
    const name = t(def.nameKey, def.nameFallback);
    chips.push({
      key: `ways:druid:${formId}`,
      id: `ways:druid:${formId}`,
      kind: 'buff',
      name: t('ways.druid.hud.formChip', '{form}', { form: name }),
      glyph: formId === 'bat' ? 'way_sonar' : 'way_druid',
      foot: formId === 'bat' && _flySinking ? 'SINK' : null,
      blink: formId === 'bat' && _flySinking,
      meta: name,
      lines: [name],
    });
  }
  if (isDruidFeatherGrace(entity, nowMs)) {
    const left = Math.max(1, Math.ceil((_featherGraceUntilMs - nowMs) / 1000));
    chips.push({
      key: 'ways:druid:feather',
      id: 'ways:druid:feather',
      kind: 'buff',
      name: t('ways.druid.hud.featherChip', 'Wind-Grace'),
      glyph: 'way_sonar',
      foot: `${left}s`,
      blink: left <= 1,
      meta: t('ways.druid.hud.featherChip', 'Wind-Grace'),
      lines: [t('ways.druid.bat.featherGrace', 'A draft of forest wind cushions your descent.')],
    });
  }
  return chips;
}

// ── Cycle-Free Engine Seam Registrations ─────────────────────────────────────
// Guarded with an idempotent installer + microtask fallback so circular ESM
// imports (e.g. combatStamina -> fpsWeapon -> ... -> consoleCommands -> druidForms)
// never hit TDZ while still guaranteeing synchronous registration before any shift.

const _hooksInstalled = new Set();

function installHook(id, fn) {
  if (_hooksInstalled.has(id)) return true;
  try {
    fn();
    _hooksInstalled.add(id);
    return true;
  } catch {
    return false;
  }
}

function ensureDruidEngineHooks() {
  // 1. Multi-source Night Vision (Wolf & Bat: 0.22, +0.06 with Nightwing Sight boon)
  installHook('nightVision', () => {
    registerNightVisionSource('ways', () => {
      const f = activeDruidFormId();
      if (!f) return 0;
      const base = DRUID_FORMS[f].nightVision;
      return base > 0 ? base + (hasWayBoon('druid', 'sky_echo') ? 0.06 : 0) : 0;
    });
  });

  // 2. 4-Mode Combat Stamina (Wolf 0 OOC / 0.65x combat sprint, flat claw costs, skip armor regen pen in Wolf/Bear/Bat)
  installHook('stamina', () => {
    registerWayStaminaMod('ways:druid', (entity, ctx) => {
      const f = activeDruidFormId(entity);
      if (!f) return null;
      const def = DRUID_FORMS[f];
      const out = {
        skipArmorRegenPenalty: def.skipArmorSystems,
        swingMult: 1.0,
        blockMult: def.blockMult,
        sprintMult: 1.0,
      };
      if (ctx?.kind === 'swing' && !ctx.weapon) {
        // Bare baseline in combatSwingCost is 4.5 FP -> exact 4.0 / 7.5 / 3.0 / 4.5 FP per form!
        out.swingMult = def.clawFp / 4.5;
      }
      if (ctx?.kind === 'sprint' && f === 'wolf') {
        out.sprintMult = ctx.inCombat ? 0.65 : 0;
      }
      return out;
    });
  });

  // 3. Dual-Core Combat Hooks (formulas.js + pcaao.js) + Thorn Spriggan Briar Thorns & Casting Mods
  installHook('combat', () => {
    registerDruidCombatHook((attacker, target, ctx) => druidClawCombatProfile(attacker, target, ctx));
    registerDruidIncomingHook((target, info) => druidIncomingDamageMult(target, info));
    registerPlayerMeleeReachMod((entity) => druidWildFormReach(entity));
    registerPlayerStruckListener('ways:druidSprigganThorns', (attacker, target, damage) => {
      if (!attacker || attacker.isPlayer || !target?.isPlayer || !(damage > 0)) return;
      const reflect = druidSprigganThornsDamage(attacker, target, damage);
      if (reflect > 0 && Number.isFinite(attacker.health) && attacker.health > 1) {
        attacker.health = Math.max(1, attacker.health - reflect);
      }
    });
  });

  installHook('sprigganCast', () => {
    registerSpellCostMod('ways:druidSpriggan', (entity, sp) => {
      if (activeDruidFormId(entity) !== 'spriggan' || !Number.isFinite(sp)) return sp;
      return Math.max(1, Math.round(sp * 0.75));
    });
    registerCastSpeedMod('ways:druidSpriggan', (entity) => (activeDruidFormId(entity) === 'spriggan' ? 20 : 0));
  });

  // 4. Flight Sink, Movement Speeds & Tide-Skin Swim Speed (shared.js reads isDruidFlying/isDruidFeatherGrace directly)
  installHook('motor', () => {
    registerFlySink('ways:druidBat', () => (isDruidFlySinking() ? DRUID_BAT_SINK_RATE : 0));
    registerSwimSpeedMod('ways:tideSkin', () => (hasTideSkin() ? 1.60 : 1.0));
    registerRunSpeedMod('ways:druidWolf', () => (activeDruidFormId() === 'wolf' ? DRUID_FORMS.wolf.speedMult : 1.0));
    registerFlySpeedMod('ways:druidBat', () => (activeDruidFormId() === 'bat' ? DRUID_FORMS.bat.speedMult : 1.0));
    registerFootSpeedMod('ways:druidSpriggan', () => (activeDruidFormId() === 'spriggan' ? DRUID_FORMS.spriggan.speedMult : 1.0));
  });

  // 5. Armor Skill Hit-XP Skip (weaponRig.js reads isDruidWildForm directly without reverse import)
  installHook('armorXp', () => {
    registerArmorXpSkipPredicate((entity) => isDruidBeastClawForm(entity));
  });

  // 6. Lycanthropy Full-Moon Auto-Revert Hook
  installHook('lycan', () => {
    registerBeforeLycanTransformHook('ways:druid', (entity) => {
      if (_activeForm) revertDruidForm(entity, { silent: true, reason: 'lycanthropy' });
    });
  });

  // 7. HUD Chips & Ways Cleanup Lifecycle (toggle-OFF, oath-limit demotion, QuickLoad, scene reset)
  installHook('lifecycle', () => {
    registerWayHudChipProvider('ways:druidForm', (entity) => druidFormHudChips(entity));
    addPrefListener((key, value) => {
      if (key === 'dffWayDruidShapeshift' && value === false && _activeForm) {
        revertDruidForm(_shiftedEntity, {
          airborne: _activeForm === 'bat',
          silent: true,
          reason: 'shapeshift_off',
        });
      }
    });
    registerWaysCleanupHandler('ways:druidForms', (scope) => {
      if (scope === 'all' || scope === 'druid' || scope === 'restore' || scope === 'scene') {
        if (_activeForm) {
          const wasBat = _activeForm === 'bat';
          revertDruidForm(_shiftedEntity, {
            airborne: wasBat,
            silent: true,
            reason: scope,
            // #10a: preserve 4.0s Feather-Fall on restore when exiting Bat form; non-airborne loads clear safely
            clearFeather: scope === 'restore' && !wasBat,
          });
        } else if (scope === 'all') {
          _featherGraceUntilMs = 0;
        }
      }
    });
  });
}

ensureDruidEngineHooks();
if (_hooksInstalled.size < 8) {
  Promise.resolve().then(ensureDruidEngineHooks);
}
