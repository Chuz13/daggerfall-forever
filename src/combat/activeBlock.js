// @ts-check
// Stage 3: Vermintide-inspired Active Block, Timed Parry, Shove, and Stamina Shield Pips.
import { getPref } from '../systems/uiPrefs.js';
import { registerModernMouseReader } from '../ui/input.js';
import { WEAPON_TYPES, isGunType, weaponTypeForItem } from './fpsWeapon.js';
import { getItemHands, EQUIP_SLOTS } from '../systems/equip.js';
import { ITEM_HANDS } from '../characters/equipTable.js';
import { isShieldTemplate } from '../systems/armorMaterials.js';
import { registerActiveBlockDoor } from './formulas.js';
import { kickFx } from './technique/techniqueFx.js';
import { forceStaggerFoe } from '../ai/tactics.js';
import { applyPlayerStagger, playerStaggerLocked } from '../systems/blowEffects.js';
import { SOUND } from '../systems/soundClips.js';
import { showWord } from '../ui/hitNumbers.js';
import { t } from '../systems/textManager.js';
import { triggerHitstop, triggerSlowMo } from './combatFeel.js';
import { maxFatigue } from '../systems/statMods.js';
import { racialBlockFatigueMult } from '../systems/racialOverhaulData.js';
import {
  isCombatStaminaActive,
  isStaminaWinded,
  noteLockedActionAttempt,
  noteStaminaSpend,
  clearStaminaDelay,
  resetCombatStamina,
  effectiveMaxFatigue,
  combatBlockHitCost,
  combatShoveCost,
  combatParryRestore,
} from './combatStamina.js';
import { isTacticalConsuming } from './tacticalConsume.js';
import { crosshairCentreY } from '../ui/hud/hudCrosshair.js';
import { multiply } from '../world/mat4.js';
import { projectToScreen } from '../player/tapRay.js';
import { isLocalPlayerTarget } from '../characters/enemy/enemyTargets.js';

registerModernMouseReader(() => getPref('modernMouseCombat') === true);

export const activeBlockOn = () => getPref('activeBlock') !== false;

var _parryListeners;
function parryListenersMap() {
  return (_parryListeners ??= new Map());
}
export function registerBlockParryListener(name, fn) {
  if (typeof fn === 'function') parryListenersMap().set(name, fn);
  else parryListenersMap().delete(name);
}
export function combatParryGlintMode() {
  const v = getPref('combatParryGlint');
  if (v === 'icon') return 'icon';
  if (v === 'outline' || v === true) return 'outline';
  return 'off';
}
export const combatParryGlintOn = () => combatParryGlintMode() !== 'off';

const PARRY_CLIP_FIRST = 428; // SOUND.Parry1 .. SOUND.Parry9 (428..436)
const SHOVE_COOLDOWN_S = 0.65;
const GUARD_RISE_RATE = 8.5;
const GUARD_DROP_RATE = 10.0;
const HUD_FADE_S = 0.85;
const RIPOSTE_WINDOW_S = 1.35;

/** Equipment-driven block & parry profiles (parryWindow in seconds, reduction 0..1, fatigueCostShare per hit). */
export const BLOCK_PROFILES = Object.freeze({
  buckler: Object.freeze({
    kind: 'buckler',
    pips: 3,
    parryWindow: 0.28,
    reduction: 0.65,
    fatigueScale: 0.14,
    shoveShare: 0.08,
    shoveArcDeg: 55,
    shoveRange: 2.35,
    shoveSpeed: 4.8,
    shoveStagger: 0.95,
  }),
  round: Object.freeze({
    kind: 'round',
    pips: 4,
    parryWindow: 0.24,
    reduction: 0.75,
    fatigueScale: 0.11,
    shoveShare: 0.07,
    shoveArcDeg: 65,
    shoveRange: 2.5,
    shoveSpeed: 5.4,
    shoveStagger: 1.05,
  }),
  heavyShield: Object.freeze({
    kind: 'heavyShield',
    pips: 5,
    parryWindow: 0.20,
    reduction: 0.85,
    fatigueScale: 0.08,
    shoveShare: 0.07,
    shoveArcDeg: 75,
    shoveRange: 2.65,
    shoveSpeed: 6.2,
    shoveStagger: 1.15,
  }),
  twoHanded: Object.freeze({
    kind: 'twoHanded',
    pips: 3,
    parryWindow: 0.22,
    reduction: 0.60,
    fatigueScale: 0.16,
    shoveShare: 0.10,
    shoveArcDeg: 65,
    shoveRange: 2.55,
    shoveSpeed: 5.2,
    shoveStagger: 1.0,
  }),
  oneHanded: Object.freeze({
    kind: 'oneHanded',
    pips: 2,
    parryWindow: 0.20,
    reduction: 0.45,
    fatigueScale: 0.20,
    shoveShare: 0.11,
    shoveArcDeg: 55,
    shoveRange: 2.25,
    shoveSpeed: 4.4,
    shoveStagger: 0.85,
  }),
});

function isShieldItem(shield) {
  if (!shield) return false;
  return Boolean(shield.isShield || isShieldTemplate(shield.templateIndex));
}

function isTwoHandedMelee(weapon) {
  if (!weapon) return false;
  if ((weapon.hands ?? 0) === ITEM_HANDS.Both || weapon.twoHanded) return true;
  try {
    if (getItemHands(weapon) === ITEM_HANDS.Both) return true;
  } catch { /* minimal mock item */ }
  const wt = weaponTypeForItem(weapon);
  return (
    wt === WEAPON_TYPES.Battleaxe
    || wt === WEAPON_TYPES.Battleaxe_Magic
    || wt === WEAPON_TYPES.Warhammer
    || wt === WEAPON_TYPES.Warhammer_Magic
    || wt === WEAPON_TYPES.Staff
    || wt === WEAPON_TYPES.Staff_Magic
  );
}

/** Determine active block profile for the player's current stance & equipment, or null if unable to block. */
export function blockProfileFor(entity = null, weapon = null, shield = null, {
  sheathed = false,
  casting = false,
  climbing = false,
  paralyzed = false,
  staggerLocked = false,
} = {}) {
  if (sheathed || casting || climbing || paralyzed || staggerLocked || playerStaggerLocked() || isTacticalConsuming()) return null;
  if (entity?.isInBeastForm) return null;
  if (isShieldItem(shield)) {
    const idx = Number(shield.templateIndex) | 0;
    if (idx === 109) return BLOCK_PROFILES.buckler;
    if (idx === 110) return BLOCK_PROFILES.round;
    return BLOCK_PROFILES.heavyShield;
  }
  if (!weapon) return null;
  const wt = weaponTypeForItem(weapon);
  if (wt === WEAPON_TYPES.Bow || isGunType(wt)) return null;
  if (isTwoHandedMelee(weapon)) return BLOCK_PROFILES.twoHanded;
  return BLOCK_PROFILES.oneHanded;
}

const _state = {
  active: false,
  guardBlend: 0,
  blockElapsed: 0,
  parryRemaining: 0,
  riposteRemaining: 0,
  recoil: 0,
  shovePulse: 0,
  shoveCooldown: 0,
  hudFade: 0,
  flashTimer: 0, // >0: golden parry flash, <0: red guardbreak flash
  prevInputHeld: false,
  prevAttackHeld: false,
  windedBlockFlash: 0,
  shieldEquipped: false,
  parryRearmCooldown: 0,
  parriedThisBlock: false,
  /** @type {any} */
  profile: BLOCK_PROFILES.oneHanded,
};

const _stepOut = {
  blocking: false,
  guardBlend: 0,
  parryActive: false,
  shoveTriggered: false,
  profile: /** @type {any} */ (null),
};

const _visOut = {
  guard: 0,
  recoil: 0,
  shove: 0,
  parryGlow: 0,
  hasShield: false,
};

function entityMaxFatigue(entity) {
  if (!entity) return 6400;
  try {
    const computed = maxFatigue(entity);
    if (Number.isFinite(computed) && computed > 0) return computed;
  } catch { /* fallback below */ }
  const mf = Number(entity.maxFatigue);
  if (Number.isFinite(mf) && mf > 0) return mf;
  return 6400;
}

function isDualWielding(entity) {
  const slots = entity?.equip?.slots;
  if (!slots) return false;
  const r = slots[EQUIP_SLOTS.RightHand];
  const l = slots[EQUIP_SLOTS.LeftHand];
  return Boolean(r && l && r.group === 'Weapons' && l.group === 'Weapons');
}

/** Per-frame update called from weaponRig.frame(). Zero heap allocations. */
export function stepActiveBlock(dt, {
  inputHeld = false,
  attackHeld = false,
  entity = null,
  weapon = null,
  shield = null,
  sheathed = false,
  casting = false,
  climbing = false,
  paralyzed = false,
  attacking = false,
  paused = false,
} = {}) {
  const stepDt = Number.isFinite(dt) && dt > 0 ? Math.min(dt, 0.1) : 0;

  if (!paused) {
    if (_state.recoil > 0) _state.recoil = Math.max(0, _state.recoil - stepDt * 4.8);
    if (_state.shovePulse > 0) _state.shovePulse = Math.max(0, _state.shovePulse - stepDt * 4.5);
    if (_state.shoveCooldown > 0) _state.shoveCooldown = Math.max(0, _state.shoveCooldown - stepDt);
    if (_state.riposteRemaining > 0) _state.riposteRemaining = Math.max(0, _state.riposteRemaining - stepDt);
    if (_state.parryRearmCooldown > 0) _state.parryRearmCooldown = Math.max(0, _state.parryRearmCooldown - stepDt);
    if (_state.flashTimer > 0) _state.flashTimer = Math.max(0, _state.flashTimer - stepDt);
    else if (_state.flashTimer < 0) _state.flashTimer = Math.min(0, _state.flashTimer + stepDt);
    if ((_state.windedBlockFlash ?? 0) > 0) _state.windedBlockFlash = Math.max(0, _state.windedBlockFlash - stepDt);
  }

  const enabled = activeBlockOn();
  const profile = enabled
    ? blockProfileFor(entity, weapon, shield, { sheathed, casting, climbing, paralyzed })
    : null;

  _state.profile = profile;
  _state.shieldEquipped = isShieldItem(shield);

  const freshPress = !!inputHeld && !_state.prevInputHeld;
  const freshAttack = !!attackHeld && !_state.prevAttackHeld;
  _state.prevInputHeld = !!inputHeld;
  _state.prevAttackHeld = !!attackHeld;

  let shoveTriggered = false;

  if (!enabled || paused || !profile) {
    if (_state.active && !_state.parriedThisBlock) _state.parryRearmCooldown = 0.5;
    _state.active = false;
    _state.parryRemaining = 0;
    _state.parriedThisBlock = false;
  } else {
    const cs = isCombatStaminaActive();
    const winded = cs && isStaminaWinded();
    const fat = Number(entity?.fatigue ?? 1);
    const canRaise = !(attacking && !_state.active) && fat > 0 && !winded;
    if (inputHeld && !canRaise && winded) {
      if (freshPress) noteLockedActionAttempt();
      _state.windedBlockFlash = 0.45;
      _state.hudFade = HUD_FADE_S;
    }
    if (inputHeld && canRaise) {
      if (!_state.active && (freshPress || !attacking)) {
        _state.active = true;
        _state.blockElapsed = 0;
        _state.parriedThisBlock = false;
        _state.parryRemaining = _state.parryRearmCooldown <= 0 ? profile.parryWindow : 0;
        if (!cs && entity && typeof entity.fatigue === 'number') {
          const raiseCost = Math.max(1, Math.round(entityMaxFatigue(entity) * 0.02));
          entity.fatigue = Math.max(0, entity.fatigue - raiseCost);
        }
      }
      if (_state.active) {
        _state.blockElapsed += stepDt;
        if (_state.parryRemaining > 0) _state.parryRemaining = Math.max(0, _state.parryRemaining - stepDt);
        _state.hudFade = HUD_FADE_S;

        if (freshAttack && _state.shoveCooldown <= 0 && entity) {
          const cost = cs
            ? combatShoveCost(profile, entity)
            : Math.max(1, Math.round(entityMaxFatigue(entity) * profile.shoveShare * racialBlockFatigueMult(entity)));
          if ((Number(entity.fatigue) || 0) >= cost * 0.5) {
            entity.fatigue = Math.max(0, (Number(entity.fatigue) || 0) - cost);
            if (cs) noteStaminaSpend(entity, cost, { inCombat: true, triggerWinded: true });
            _state.shoveCooldown = SHOVE_COOLDOWN_S;
            _state.shovePulse = 1;
            _state.parryRemaining = 0;
            shoveTriggered = true;
            kickFx({ pitch: -0.45, roll: 0.35 }, { y: -0.01 }, 1);
          } else if (cs) {
            noteLockedActionAttempt();
          }
        }
      }
    } else {
      if (_state.active && !_state.parriedThisBlock) _state.parryRearmCooldown = 0.5;
      _state.active = false;
      _state.parryRemaining = 0;
      _state.parriedThisBlock = false;
    }
  }

  if (_state.active) {
    _state.guardBlend = Math.min(1, _state.guardBlend + stepDt * GUARD_RISE_RATE);
    _state.hudFade = HUD_FADE_S;
  } else {
    _state.guardBlend = Math.max(0, _state.guardBlend - stepDt * GUARD_DROP_RATE);
    if (_state.hudFade > 0) _state.hudFade = Math.max(0, _state.hudFade - stepDt);
  }

  _stepOut.blocking = _state.active;
  _stepOut.guardBlend = _state.guardBlend;
  _stepOut.parryActive = _state.active && _state.parryRemaining > 0;
  _stepOut.shoveTriggered = shoveTriggered;
  _stepOut.profile = _state.profile;
  return _stepOut;
}

export const isPlayerBlocking = () => activeBlockOn() && _state.active;
export const isRiposteReady = () => activeBlockOn() && _state.riposteRemaining > 0;

export function consumeRiposteWindow() {
  if (!activeBlockOn() || !(_state.riposteRemaining > 0)) return false;
  _state.riposteRemaining = 0;
  return true;
}

registerActiveBlockDoor({
  isBlocking: isPlayerBlocking,
  isRiposteReady,
  consumeRiposte: consumeRiposteWindow,
});

const _classicGlint = [1.0, 0.80, 0.34, 0];

function isTargetingLocalPlayer(foe) {
  const ai = foe?.ai;
  if (!ai) return true;
  if (ai._armedTargeting) return isLocalPlayerTarget(ai.target);
  if (ai.target != null) return isLocalPlayerTarget(ai.target);
  return ai.isHostile !== false;
}

/** Subtle warm parry-timing flash on classic 2D foes mid-swing when targeting the local player. */
export function classicAttackGlint(foe, reduced = false) {
  if (combatParryGlintMode() === 'off' || !foe || foe.dead) return null;
  if (foe.mobile?.state !== 'attack' || foe.mobile?._struck !== false) return null;
  if (!isTargetingLocalPlayer(foe)) return null;
  _classicGlint[3] = reduced ? 0.32 : 0.58;
  return _classicGlint;
}

const MAX_PARRY_ICONS = 32;
const _parryIcons = Array.from({ length: MAX_PARRY_ICONS }, () => ({ x: 0, y: 0, z: 0, at: 0 }));
let _parryIconCount = 0;
const _demoParryIcon = { x: 0, y: 0, z: 0, until: 0 };
const _iconPv = new Float32Array(16);
const _iconPt = [0, 0, 0];
const _iconRect = { x: 0, y: 0, w: 0, h: 0 };
const _iconTint = [1, 1, 1, 0.94];
const _iconFallbackCol = [0.75, 0.77, 0.80, 0.92];
let _parryCircleTexData = /** @type {{ width: number, height: number, colors: Uint32Array } | null} */ (null);

function nowMs() {
  return typeof performance !== 'undefined' && performance?.now ? performance.now() : Date.now();
}

function parryCircleData() {
  if (_parryCircleTexData) return _parryCircleTexData;
  const size = 32;
  const colors = new Uint32Array(size * size);
  const u8 = new Uint8Array(colors.buffer);
  const c = (size - 1) * 0.5;
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const d = Math.hypot(x - c, y - c);
      let r = 192;
      let g = 196;
      let b = 202;
      let a = 0;
      if (d <= 10.2) {
        a = 232;
      } else if (d <= 13.4) {
        // Subtle dark charcoal outer rim for crisp contrast against sky or stone
        r = 34; g = 36; b = 40;
        const edge = d <= 12.2 ? 1 : Math.max(0, 1 - (d - 12.2) / 1.2);
        a = Math.round(224 * edge);
      }
      const idx = (y * size + x) * 4;
      u8[idx] = r;
      u8[idx + 1] = g;
      u8[idx + 2] = b;
      u8[idx + 3] = a;
    }
  }
  _parryCircleTexData = { width: size, height: size, colors };
  return _parryCircleTexData;
}

/** Queue a world-space point for the overhead grey circle telegraph icon (drawn on HUD pass). */
export function queueParryIcon(x, y, z) {
  if (!Number.isFinite(x) || !Number.isFinite(y) || !Number.isFinite(z)) return;
  if (_parryIconCount >= MAX_PARRY_ICONS) return;
  const slot = _parryIcons[_parryIconCount++];
  slot.x = x;
  slot.y = y;
  slot.z = z;
  slot.at = nowMs();
}

/**
 * Uniform enemy attack telegraph resolver across Enhanced AI & classic 2D enemies.
 * Enhanced AI special telegraphed attacks (`aiGlint`) are left untouched as before.
 * `combatParryGlintMode()` ('off' | 'outline' | 'icon') controls only classic/ordinary melee
 * wind-ups of enemies targeting the local player.
 */
export function resolveFoeTelegraphGlint(foe, aiGlint, lastStand, reduced, worldOrigin, spriteHeight) {
  if (aiGlint) return aiGlint;
  const mode = combatParryGlintMode();
  if (mode === 'off') return lastStand ?? null;
  const classic = classicAttackGlint(foe, reduced);
  if (mode === 'outline') return lastStand ?? classic;
  // mode === 'icon': show overhead grey dot on classic wind-up aimed at local player
  if (classic && worldOrigin && worldOrigin.length >= 3) {
    const h = Number.isFinite(spriteHeight) && spriteHeight > 0.15 ? spriteHeight : 1.7;
    queueParryIcon(worldOrigin[0], worldOrigin[1] + h + 0.22, worldOrigin[2]);
  }
  return lastStand ?? null;
}

/** Draw queued overhead grey circle telegraph icons in screen space. */
export function drawParryIcons(renderer, canvas, { cursorActive = false, scale = 1 } = {}) {
  const count = _parryIconCount;
  _parryIconCount = 0;
  const tNow = nowMs();
  const demoActive = _demoParryIcon.until > tNow;
  if (cursorActive || !renderer?.drawScreenQuad || !canvas) return;
  if (count === 0 && !demoActive) return;
  const proj = renderer._proj;
  const view = renderer._view;
  if (!proj || !view) return;

  const w = Number(canvas.width) || 320;
  const h = Number(canvas.height) || 200;
  const rect = renderer.worldViewportRect ?? null;
  const s = Math.max(0.75, Number(scale) || 1);
  multiply(proj, view, _iconPv);

  const tex = renderer.uploadTexture
    ? renderer.uploadTexture('combat', 'parry-circle', parryCircleData(), { smooth: true })
    : null;
  const col = tex ? _iconTint : _iconFallbackCol;

  for (let i = 0; i < count; i++) {
    const p = _parryIcons[i];
    if (tNow - p.at > 200) continue;
    _iconPt[0] = p.x; _iconPt[1] = p.y; _iconPt[2] = p.z;
    const at = projectToScreen(_iconPt, w, h, proj, view, rect, false, _iconPv);
    if (!at.front || at.depth > 28 || at.x < -32 || at.x > w + 32 || at.y < -32 || at.y > h + 32) continue;
    const diam = Math.round(Math.max(10, Math.min(26, (72 / Math.max(1.5, at.depth)) * s)));
    _iconRect.x = Math.round(at.x - diam * 0.5);
    _iconRect.y = Math.round(at.y - diam * 0.5);
    _iconRect.w = diam;
    _iconRect.h = diam;
    renderer.drawScreenQuad(tex, _iconRect, undefined, col, _pipBlend);
  }

  if (demoActive) {
    _iconPt[0] = _demoParryIcon.x; _iconPt[1] = _demoParryIcon.y; _iconPt[2] = _demoParryIcon.z;
    const at = projectToScreen(_iconPt, w, h, proj, view, rect, false, _iconPv);
    if (at.front && at.depth <= 28) {
      const diam = Math.round(Math.max(12, Math.min(28, (72 / Math.max(1.5, at.depth)) * s)));
      _iconRect.x = Math.round(at.x - diam * 0.5);
      _iconRect.y = Math.round(at.y - diam * 0.5);
      _iconRect.w = diam;
      _iconRect.h = diam;
      renderer.drawScreenQuad(tex, _iconRect, undefined, col, _pipBlend);
    }
  }
}

export function blockVisualState() {
  _visOut.guard = _state.guardBlend;
  _visOut.recoil = _state.recoil;
  _visOut.shove = _state.shovePulse;
  _visOut.parryGlow = _state.active && _state.parryRemaining > 0 ? 1 : 0;
  _visOut.hasShield = _state.shieldEquipped;
  return _visOut;
}

function isRearAttack(attackerPos, playerPos, playerYaw) {
  if (!attackerPos || !playerPos || !Number.isFinite(playerYaw)) return false;
  const dx = attackerPos[0] - playerPos[0];
  const dz = attackerPos[2] - playerPos[2];
  const len = Math.hypot(dx, dz);
  if (!(len > 1e-4)) return false;
  const fwdX = Math.sin(playerYaw);
  const fwdZ = Math.cos(playerYaw);
  const dot = (dx * fwdX + dz * fwdZ) / len;
  return dot < -0.15;
}

/**
 * Predicate: would a melee strike from `attackerPos` trigger a Timed Parry right now?
 * @param {{ attackerPos?: any, playerPos?: any, playerYaw?: number, playerEntity?: any }} [opts]
 */
export function willParryIncoming({ attackerPos, playerPos, playerYaw, playerEntity } = {}) {
  if (!activeBlockOn() || !_state.active || !_state.profile || _state.parryRemaining <= 0) return false;
  if (!playerEntity || (Number(playerEntity.fatigue) || 0) <= 0) return false;
  return !isRearAttack(attackerPos, playerPos, playerYaw);
}

/**
 * Intercepts an incoming melee blow against the player when Active Block is raised.
 * Returns `{ handled, damage, outcome, staggered, guardBroken }`.
 */
export function resolveIncomingBlock({
  damage = 0,
  attackerPos = null,
  playerPos = null,
  playerYaw = 0,
  foeAi = null,
  foeEntity = null,
  playerEntity = null,
  playerMotor = null,
  weapon = null,
  shield = null,
  audio = null,
  spawnMeleeFx = null,
  hitPos = null,
  say = null,
  shake = null,
} = {}) {
  if (!activeBlockOn() || !_state.active || !(damage > 0) || !playerEntity) {
    return { handled: false, damage, outcome: 'none', staggered: false, guardBroken: false };
  }

  const profile = _state.profile ?? blockProfileFor(playerEntity, weapon, shield);
  if (!profile) {
    return { handled: false, damage, outcome: 'none', staggered: false, guardBroken: false };
  }

  const rear = isRearAttack(attackerPos, playerPos, playerYaw);
  const fxAt = hitPos ?? attackerPos ?? playerPos;

  // Timed Parry (frontal arc only, inside parry window)
  if (!rear && _state.parryRemaining > 0) {
    _state.parryRemaining = 0;
    _state.parriedThisBlock = true;
    _state.parryRearmCooldown = 0;
    _state.riposteRemaining = RIPOSTE_WINDOW_S;
    _state.recoil = 0.85;
    _state.flashTimer = 0.35;
    _state.hudFade = HUD_FADE_S;

    forceStaggerFoe(foeAi, foeEntity, 1.35, { source: 'parry' });
    if (foeAi && attackerPos && playerPos) {
      const dx = attackerPos[0] - playerPos[0];
      const dz = attackerPos[2] - playerPos[2];
      const l = Math.hypot(dx, dz);
      if (l > 1e-4) {
        foeAi.knockbackSpeed = Math.max(Number(foeAi.knockbackSpeed) || 0, 3.2);
        foeAi.knockbackDir = [dx / l, 0, dz / l];
      }
    }

    const cs = isCombatStaminaActive();
    const maxF = cs ? effectiveMaxFatigue(playerEntity) : entityMaxFatigue(playerEntity);
    const restore = cs ? combatParryRestore(playerEntity) : Math.round(maxF * 0.06);
    playerEntity.fatigue = Math.min(maxF, (Number(playerEntity.fatigue) || 0) + restore);
    if (cs) clearStaminaDelay();

    if (fxAt) spawnMeleeFx?.('parryBurst', fxAt);
    audio?.playOneShot?.(SOUND.Parry6, 1.0, 1.22);
    showWord('Parry', 'perfect');
    triggerHitstop(0.055);
    triggerSlowMo({ durationS: 0.18, scale: 0.45 });
    kickFx({ pitch: -1.1, roll: 0.85 }, { y: 0.014 }, 1);

    for (const fn of parryListenersMap().values()) {
      try {
        fn({ playerEntity, foeEntity, foeAi, damage, hitPos: fxAt });
      } catch {
        /* a parry listener must not break combat */
      }
    }

    return { handled: true, damage: 0, outcome: 'parry', staggered: true, guardBroken: false };
  }

  // Standard Block / Guard Break
  const effReduction = rear ? profile.reduction * 0.5 : profile.reduction;
  const mitigated = Math.max(0, Math.round(damage * effReduction));
  const remainingDamage = Math.max(0, damage - mitigated);

  const cs = isCombatStaminaActive();
  const maxF = entityMaxFatigue(playerEntity);
  const maxHp = Math.max(15, Number(playerEntity.maxHealth) || 60);
  const dmgRatio = Math.min(1.5, Math.max(0.12, damage / maxHp));
  const fatigueCost = cs
    ? combatBlockHitCost(profile, damage, playerEntity, { rear, dual: isDualWielding(playerEntity) })
    : Math.max(1, Math.round(maxF * profile.fatigueScale * (0.65 + dmgRatio) * (rear ? 2 : 1) * racialBlockFatigueMult(playerEntity)));
  const currentFat = Number(playerEntity.fatigue) || 0;

  if (currentFat <= fatigueCost) {
    // Guard Break!
    playerEntity.fatigue = 0;
    if (cs) noteStaminaSpend(playerEntity, fatigueCost, { inCombat: true, triggerWinded: true });
    _state.active = false;
    _state.guardBlend = 0;
    _state.parryRemaining = 0;
    _state.recoil = 1.0;
    _state.flashTimer = -0.55;
    _state.hudFade = HUD_FADE_S;

    const brokenDamage = Math.max(remainingDamage, Math.round(damage * 0.65));
    applyPlayerStagger({ motor: playerMotor, entity: playerEntity, shake, bypassGuard: true, lockSeconds: 1.25 });
    audio?.playOneShot?.(SOUND.FallHard, 0.98, 0.65);
    audio?.playOneShot?.(PARRY_CLIP_FIRST + 2, 0.88, 0.62);
    say?.(t('combat.guardBroken', 'Guard broken!'));
    showWord('Guard Break', 'word');
    shake?.(0.42);
    kickFx({ pitch: 1.5, roll: -1.1 }, { y: 0.025 }, 1);

    return { handled: true, damage: brokenDamage, outcome: 'guardbreak', staggered: false, guardBroken: true };
  }

  // Solid Block
  playerEntity.fatigue = Math.max(0, currentFat - fatigueCost);
  if (cs) noteStaminaSpend(playerEntity, fatigueCost, { inCombat: true, triggerWinded: true });
  _state.recoil = 0.65;
  _state.hudFade = HUD_FADE_S;

  const clip = PARRY_CLIP_FIRST + (Math.random() < 0.5 ? 0 : 4);
  audio?.playOneShot?.(SOUND.PlayerDoorBash, 0.68, 1.15);
  audio?.playOneShot?.(clip, 0.78, 0.94 + Math.random() * 0.14);
  if (fxAt) spawnMeleeFx?.('armorClang', fxAt);
  showWord('Blocked', 'word');
  kickFx({ pitch: -0.6, roll: 0.45 }, { y: 0.012 }, 1);

  return { handled: true, damage: remainingDamage, outcome: 'block', staggered: false, guardBroken: false };
}

/** Vermintide Shove: pushes and staggers enemies in a short frontal cone. */
export function performShove({
  playerPos = null,
  playerYaw = 0,
  foes = null,
  profile = null,
  audio = null,
  spawnMeleeFx = null,
} = {}) {
  const p = profile ?? _state.profile ?? BLOCK_PROFILES.oneHanded;
  audio?.playOneShot?.(SOUND.SwingLowPitch, 0.92, 0.85);

  if (!playerPos || !foes) return { hitCount: 0 };

  const fwdX = Math.sin(playerYaw);
  const fwdZ = Math.cos(playerYaw);
  const minCos = Math.cos((p.shoveArcDeg * 0.5 * Math.PI) / 180);
  let hitCount = 0;

  for (const f of foes) {
    if (!f || f.dead || !f.ai?.feet || !(f.entity?.health > 0)) continue;
    const dx = f.ai.feet[0] - playerPos[0];
    const dy = (f.ai.feet[1] ?? playerPos[1]) - playerPos[1];
    const dz = f.ai.feet[2] - playerPos[2];
    if (Math.abs(dy) > 2.2) continue;
    const dist = Math.hypot(dx, dz);
    if (!(dist <= p.shoveRange)) continue;
    const nx = dist > 1e-4 ? dx / dist : fwdX;
    const nz = dist > 1e-4 ? dz / dist : fwdZ;
    const dot = nx * fwdX + nz * fwdZ;
    if (dot < minCos) continue;

    hitCount++;
    f.ai.knockbackSpeed = Math.max(Number(f.ai.knockbackSpeed) || 0, p.shoveSpeed);
    f.ai.knockbackDir = [nx, 0, nz];
    forceStaggerFoe(f.ai, f.entity, p.shoveStagger, { source: 'shove' });
    spawnMeleeFx?.('armorClang', [f.ai.feet[0], (f.ai.feet[1] ?? 0) + 1.0, f.ai.feet[2]]);
  }

  if (hitCount > 0) {
    audio?.playOneShot?.(SOUND.PlayerDoorBash, 0.82, 1.05);
    triggerHitstop(0.03);
    showWord('Shove', 'word');
  }

  return { hitCount };
}

// Preallocated scratch colors & rect for drawBlockHud (zero per-frame GC)
const _cBg = [0.06, 0.06, 0.08, 0.78];
const _cBorder = [0.76, 0.78, 0.84, 0.92];
const _cParry = [1.0, 0.86, 0.34, 0.98];
const _cBroken = [0.95, 0.22, 0.18, 0.98];
const _cFillFull = [0.36, 0.78, 0.98, 0.96];
const _cFillLow = [0.94, 0.45, 0.24, 0.96];
const _cFillEmpty = [0.16, 0.18, 0.22, 0.58];
const _pipRect = { x: 0, y: 0, w: 0, h: 0 };
const _pipBlend = { blend: true };

/** Draws Vermintide-style stamina shield pips below the crosshair while blocking or fading out. */
export function drawBlockHud(renderer, canvas, {
  entity = null,
  cursorActive = false,
  largeHudHeight = 0,
  scale = 1,
} = {}) {
  if (!activeBlockOn() || cursorActive) return;
  if (!_state.active && _state.hudFade <= 0 && !isRiposteReady() && (_state.windedBlockFlash ?? 0) <= 0) return;
  if (!renderer?.drawScreenQuad || !canvas) return;

  const w = Number(canvas.width) || 320;
  const h = Number(canvas.height) || 200;
  const s = Math.max(0.75, Number(scale) || 1);
  const pips = _state.profile?.pips ?? 3;
  const maxF = entityMaxFatigue(entity);
  const fatRatio = entity ? Math.max(0, Math.min(1, (Number(entity.fatigue) || 0) / maxF)) : 1;

  const alpha = _state.active ? 1 : Math.max(0, Math.min(1, Math.max(_state.hudFade / HUD_FADE_S, (_state.windedBlockFlash ?? 0) / 0.45)));
  const pipW = Math.round(13 * s);
  const pipH = Math.round(14 * s);
  const gap = Math.round(5 * s);
  const totalW = pips * pipW + (pips - 1) * gap;
  const cx = Math.round(w * 0.5);
  const cy = Math.round(crosshairCentreY(h, largeHudHeight) + 26 * s);
  const startX = Math.round(cx - totalW * 0.5);

  const parryHot = (_state.active && _state.parryRemaining > 0) || _state.flashTimer > 0 || isRiposteReady();
  const brokenHot = _state.flashTimer < 0 || (_state.windedBlockFlash ?? 0) > 0;
  const borderCol = brokenHot ? _cBroken : parryHot ? _cParry : _cBorder;
  const fillCol = fatRatio < 0.28 ? _cFillLow : _cFillFull;

  _cBg[3] = 0.78 * alpha;
  borderCol[3] = (parryHot || brokenHot ? 0.98 : 0.90) * alpha;
  fillCol[3] = 0.96 * alpha;
  _cFillEmpty[3] = 0.58 * alpha;

  const filledExact = fatRatio * pips;
  for (let i = 0; i < pips; i++) {
    const px = startX + i * (pipW + gap);
    const py = cy;
    // Outer border shield quad
    _pipRect.x = px - 1; _pipRect.y = py - 1; _pipRect.w = pipW + 2; _pipRect.h = pipH + 2;
    renderer.drawScreenQuad(null, _pipRect, undefined, borderCol, _pipBlend);
    // Dark inner plate
    _pipRect.x = px; _pipRect.y = py; _pipRect.w = pipW; _pipRect.h = pipH;
    renderer.drawScreenQuad(null, _pipRect, undefined, _cBg, _pipBlend);
    // Stamina fill (full, partial, or empty)
    const share = Math.max(0, Math.min(1, filledExact - i));
    if (share > 0.05) {
      const fh = Math.max(2, Math.round((pipH - 2) * share));
      _pipRect.x = px + 1; _pipRect.y = py + pipH - 1 - fh; _pipRect.w = pipW - 2; _pipRect.h = fh;
      renderer.drawScreenQuad(null, _pipRect, undefined, fillCol, _pipBlend);
    } else {
      _pipRect.x = px + 1; _pipRect.y = py + 1; _pipRect.w = pipW - 2; _pipRect.h = pipH - 2;
      renderer.drawScreenQuad(null, _pipRect, undefined, _cFillEmpty, _pipBlend);
    }
    // Small bottom shield tip accent
    _pipRect.x = px + 2; _pipRect.y = py + pipH + 1; _pipRect.w = Math.max(2, pipW - 4); _pipRect.h = 2;
    renderer.drawScreenQuad(null, _pipRect, undefined, borderCol, _pipBlend);
  }
}

/** QA console helper: simulate parry / block / guardbreak / shove feedback on demand. */
export function triggerActiveBlockDemo(kind = 'parry', {
  audio = null,
  playerEntity = null,
  shake = null,
  say = null,
  spawnMeleeFx = null,
  hitPos = null,
  foes = null,
  playerPos = null,
  playerYaw = 0,
} = {}) {
  const k = String(kind || 'parry').toLowerCase();
  _state.hudFade = 2.4;
  if (k === 'parry') {
    _state.riposteRemaining = RIPOSTE_WINDOW_S;
    _state.recoil = 0.85;
    _state.flashTimer = 1.6;
    if (hitPos) spawnMeleeFx?.('parryBurst', hitPos);
    audio?.playOneShot?.(SOUND.Parry6, 1.0, 1.22);
    showWord('Parry', 'perfect');
    triggerHitstop(0.055);
    triggerSlowMo({ durationS: 0.18, scale: 0.45, force: true });
    kickFx({ pitch: -1.1, roll: 0.85 }, { y: 0.014 }, 1);
    return 'parry';
  }
  if (k === 'block') {
    _state.recoil = 0.65;
    audio?.playOneShot?.(SOUND.PlayerDoorBash, 0.72, 1.12);
    audio?.playOneShot?.(PARRY_CLIP_FIRST, 0.85, 0.96);
    if (hitPos) spawnMeleeFx?.('armorClang', hitPos);
    showWord('Blocked', 'word');
    kickFx({ pitch: -0.6, roll: 0.45 }, { y: 0.012 }, 1);
    return 'block';
  }
  if (k === 'guardbreak') {
    _state.active = false;
    _state.guardBlend = 0;
    _state.recoil = 1.0;
    _state.flashTimer = -1.8;
    if (playerEntity) playerEntity.fatigue = 0;
    applyPlayerStagger({ entity: playerEntity, shake, bypassGuard: true, lockSeconds: 2.2 });
    audio?.playOneShot?.(SOUND.FallHard, 0.98, 0.65);
    audio?.playOneShot?.(PARRY_CLIP_FIRST + 2, 0.88, 0.62);
    say?.(t('combat.guardBroken', 'Guard broken!'));
    showWord('Guard Break', 'word');
    shake?.(0.42);
    return 'guardbreak';
  }
  if (k === 'shove') {
    _state.shovePulse = 1;
    const res = performShove({ playerPos, playerYaw, foes, audio, spawnMeleeFx });
    kickFx({ pitch: -0.45, roll: 0.35 }, { y: -0.01 }, 1);
    return `shove:${res.hitCount}`;
  }
  if (k === 'parry_icon') {
    const px = playerPos?.[0] ?? 0;
    const py = playerPos?.[1] ?? 1.7;
    const pz = playerPos?.[2] ?? 0;
    const dist = 3.0;
    _demoParryIcon.x = px + Math.sin(playerYaw) * dist;
    _demoParryIcon.y = py + 0.35;
    _demoParryIcon.z = pz + Math.cos(playerYaw) * dist;
    _demoParryIcon.until = nowMs() + 2500;
    return 'parry_icon';
  }
  return 'unknown';
}

export function resetActiveBlock() {
  _state.active = false;
  _state.guardBlend = 0;
  _state.blockElapsed = 0;
  _state.parryRemaining = 0;
  _state.riposteRemaining = 0;
  _state.recoil = 0;
  _state.shovePulse = 0;
  _state.shoveCooldown = 0;
  _state.hudFade = 0;
  _state.flashTimer = 0;
  _state.prevInputHeld = false;
  _state.prevAttackHeld = false;
  _state.parryRearmCooldown = 0;
  _state.parriedThisBlock = false;
  _state.windedBlockFlash = 0;
  _state.shieldEquipped = false;
  _state.profile = BLOCK_PROFILES.oneHanded;
  _parryIconCount = 0;
  _demoParryIcon.until = 0;
  resetCombatStamina();
}
