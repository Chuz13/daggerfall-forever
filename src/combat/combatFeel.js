// @ts-check
// COMBAT-FEEL (Stages 1 & 2): Vermintide-inspired melee impact feel, hitstop, micro slow-mo,
// directional damage arcs, rear-attack audio cues, procedural sparks, and peripheral enemy blood.
// Purely presentation & timing (zero changes to DFU combat math/rolls); gated behind prefs
// `combatFeel` ('off' | 'subtle' | 'modern') and `combatHitstop` ('off' | 'hitstop' | 'full').

import { getPref } from '../systems/uiPrefs.js';
import { prefersReducedMotion, markFoeCritFlash } from '../systems/hitFlash.js';
import { kickFx } from './technique/techniqueFx.js';
import { betterAmbience } from '../systems/betterAmbience.js';
import { SOUND } from '../systems/soundClips.js';
import { PARRY_CLIP_FIRST, PARRY_CLIP_COUNT } from './shieldWidget.js';
import { BLOODLESS_INDEX } from './blood/bloodDecals.js';
import { bloodScreenOn } from './blood/bloodSwitch.js';
import { playerBloodScreen } from '../ui/bloodScreen.js';
import { registerAttackResolutionListener } from './formulas.js';
import { WEAPONS } from '../characters/weapons.js';
import { getItemHands, ITEM_HANDS } from '../characters/equipTable.js';
import { isGunType, isPistoletType, weaponTypeForItem } from './fpsWeapon.js';
import { modSettingsOf } from '../systems/modSettings.js';
import { withDiverseWeaponsPreset } from './diverseWeapons/diverseWeapons.js';
import { timeScale } from '../systems/timeScale.js';
import { restoresSoFar } from '../systems/save/save.js';
import { crosshairCentreY } from '../ui/hud/hudCrosshair.js';
import { wrapAngle } from '../world/mat4.js';
import { showWord } from '../ui/hitNumbers.js';
import { consumeRiposteWindow, triggerActiveBlockDemo } from './activeBlock.js';

const DEG = Math.PI / 180;

export const COMBAT_FEEL_TIERS = Object.freeze({ off: 0, subtle: 0.55, modern: 1 });
export const HITSTOP_MAX_S = 0.065;
export const HITSTOP_SCALE = 0.05;
export const SLOWMO_MAX_S = 0.38;
export const SLOWMO_COOLDOWN_S = 5.0;
export const SLOWMO_MIN_SCALE = 0.28;
export const BACKSTAB_WHOOSH_DEG = 105;
export const BACKSTAB_WHOOSH_MAX_DIST = 4.0;
export const BACKSTAB_WHOOSH_COOLDOWN_S = 0.55;

const HEAVY_WEAPONS = new Set([
  WEAPONS.Warhammer,
  WEAPONS.Battle_Axe,
  WEAPONS.Claymore,
  WEAPONS.Dai_Katana,
  WEAPONS.Flail,
]);
const LIGHT_WEAPONS = new Set([
  WEAPONS.Dagger,
  WEAPONS.Tanto,
  WEAPONS.Shortsword,
  WEAPONS.Wakazashi,
]);

// ── Live settings & compatibility readers ───────────────────────────────────────────────

export function combatFeelTier() {
  const v = getPref('combatFeel');
  return v === 'off' || v === 'subtle' || v === 'modern' ? v : 'modern';
}

export function combatFeelScale() {
  return COMBAT_FEEL_TIERS[combatFeelTier()] ?? 1;
}

export function combatHitstopTier() {
  const v = getPref('combatHitstop');
  return v === 'off' || v === 'hitstop' || v === 'full' ? v : 'full';
}

export function combatBloodLensTier() {
  const v = getPref('combatBloodLens');
  return v === 'off' || v === 'subtle' || v === 'vermintide' ? v : 'vermintide';
}

export const combatSparksOn = () => getPref('combatSparks') !== false;
export const combatHitmarkerOn = () => getPref('combatHitmarker') !== false;
export const combatAudioOn = () => getPref('combatAudio') !== false;
export const combatDamageArcsOn = () => getPref('combatDamageArcs') !== false;
export const combatBackstabWhooshOn = () => getPref('combatBackstabWhoosh') !== false;
export const combatLowHpPulseOn = () => getPref('combatLowHpPulse') !== false;
export const combatKillstreakOn = () => getPref('combatKillstreak') !== false;

/** Detect Weapon Widget Recoil & Diverse Weapons preset env-miss audio so we avoid double bounce / double clang. */
export function weaponWidgetRecoilState() {
  try {
    const raw = modSettingsOf('weapon-widget');
    if (!raw || raw.Enabled === false) return { recoilOn: false, envMissAudioOn: false };
    const merged = withDiverseWeaponsPreset(raw);
    const recoilOn = !!merged['Modules.Recoil'];
    const envMissAudioOn = recoilOn && !!merged['Recoil.DetectEnvironment'] && !!merged['Recoil.PlayEnvironmentMissEffects'];
    return { recoilOn, envMissAudioOn };
  } catch {
    return { recoilOn: false, envMissAudioOn: false };
  }
}

// ── Attack resolution metadata capture (WeakMap keyed by target entity) ─────────────────

const _hitMeta = new WeakMap();
let _metaSeq = 0;

registerAttackResolutionListener('combatFeel', (r) => {
  if (!r?.target || typeof r.target !== 'object') return;
  _hitMeta.set(r.target, {
    critical: !!r.critical,
    backstab: !!r.backstab,
    riposte: !!r.riposte,
    ineffective: !!r.ineffective,
    hit: !!r.hit,
    damage: Number(r.damage) || 0,
    seq: ++_metaSeq,
  });
});

export function takePlayerHitMeta(entity) {
  if (!entity || typeof entity !== 'object') return null;
  const m = _hitMeta.get(entity) ?? null;
  if (m) _hitMeta.delete(entity);
  return m;
}

// ── Time dilation (hitstop + micro slow-mo) & HUD state (zero-GC preallocated) ──────────

let _online = false;
let _lastRestores = null;
let _hitstopLeft = 0;
let _slowLeft = 0;
let _slowDur = 0;
let _slowScale = 1;
let _slowCooldown = 0;
let _slowFovDeg = 0;
let _whooshCooldown = 0;
let _lastAudioClangAt = -1;
let _lastAudioThumpAt = -1;
let _lastAudioKillAt = -1;
let _lastEnvSparkAt = -1;
let _killStreak = 0;
let _killStreakLeft = 0;
let _lowHpPulseT = 0;
let _demoLowHpLeft = 0;

// Preallocated hitmarker state
const _hm = { kind: 'hit', age: 0, life: 0.16, active: false };

// Preallocated 4-slot directional damage arc ring
const _arcs = Array.from({ length: 4 }, () => ({ active: false, rel: 0, alpha: 0, age: 0, life: 0.65 }));
let _arcCursor = 0;

export function setCombatFeelOnline(on) {
  _online = !!on;
  if (_online) {
    _hitstopLeft = 0;
    _slowLeft = 0;
    _slowFovDeg = 0;
  }
}

export function resetCombatFeel() {
  _hitstopLeft = 0;
  _slowLeft = 0;
  _slowDur = 0;
  _slowScale = 1;
  _slowCooldown = 0;
  _slowFovDeg = 0;
  _whooshCooldown = 0;
  _killStreak = 0;
  _killStreakLeft = 0;
  _lowHpPulseT = 0;
  _demoLowHpLeft = 0;
  _hm.active = false;
  _hm.age = 0;
  for (let i = 0; i < _arcs.length; i++) _arcs[i].active = false;
}

/** Current simulation time multiplier (never touches Travel Options timeScale.js). */
export function combatSimScale() {
  if (_online || combatHitstopTier() === 'off' || timeScale() !== 1) return 1;
  if (_hitstopLeft > 0) return HITSTOP_SCALE;
  if (_slowLeft > 0 && _slowDur > 0) {
    const elapsed = _slowDur - _slowLeft;
    const progress = Math.max(0, Math.min(1, elapsed / _slowDur));
    if (progress <= 0.6) return _slowScale;
    const u = (progress - 0.6) / 0.4;
    const ease = 1 - Math.pow(1 - u, 3);
    return _slowScale + (1 - _slowScale) * ease;
  }
  return 1;
}

export function combatSlowFovDeg() {
  return _slowFovDeg;
}

export function stepCombatTime(rawDt, { paused = false } = {}) {
  const rest = restoresSoFar();
  if (_lastRestores !== null && _lastRestores !== rest) resetCombatFeel();
  _lastRestores = rest;

  const dt = Math.min(Math.max(Number(rawDt) || 0, 0), 0.1);
  if (!paused) {
    if (_whooshCooldown > 0) _whooshCooldown = Math.max(0, _whooshCooldown - dt);
    if (_killStreakLeft > 0) {
      _killStreakLeft = Math.max(0, _killStreakLeft - dt);
      if (_killStreakLeft <= 0) _killStreak = 0;
    }
    if (_demoLowHpLeft > 0) _demoLowHpLeft = Math.max(0, _demoLowHpLeft - dt);
    _lowHpPulseT = (_lowHpPulseT + dt) % 62.83185;
  }
  if (paused || _online || combatHitstopTier() === 'off' || timeScale() !== 1) {
    _hitstopLeft = 0;
    _slowLeft = 0;
    _slowFovDeg = 0;
  } else {
    if (_hitstopLeft > 0) _hitstopLeft = Math.max(0, _hitstopLeft - dt);
    else if (_slowLeft > 0) _slowLeft = Math.max(0, _slowLeft - dt);
    if (_slowCooldown > 0) _slowCooldown = Math.max(0, _slowCooldown - dt);
    const targetFov = _slowLeft > 0 && !prefersReducedMotion() ? -2.4 : 0;
    const k = Math.min(1, dt * 14);
    _slowFovDeg += (targetFov - _slowFovDeg) * k;
    if (Math.abs(_slowFovDeg) < 0.01 && targetFov === 0) _slowFovDeg = 0;
  }

  if (_hm.active) {
    _hm.age += dt;
    if (_hm.age >= _hm.life) _hm.active = false;
  }
  for (let i = 0; i < _arcs.length; i++) {
    const a = _arcs[i];
    if (!a.active) continue;
    a.age += dt;
    if (a.age >= a.life) a.active = false;
  }
}

export function triggerHitstop(durS) {
  if (_online || combatHitstopTier() === 'off' || timeScale() !== 1) return false;
  const d = Math.max(0, Math.min(HITSTOP_MAX_S, Number(durS) || 0));
  if (!(d > 0)) return false;
  _hitstopLeft = Math.max(_hitstopLeft, d);
  return true;
}

export function triggerSlowMo({ durationS = 0.3, scale = SLOWMO_MIN_SCALE, force = false } = {}) {
  if (_online || combatHitstopTier() !== 'full' || timeScale() !== 1) return false;
  if (!force && _slowCooldown > 0) return false;
  const d = Math.max(0.08, Math.min(SLOWMO_MAX_S, Number(durationS) || 0.3));
  const s = Math.max(0.2, Math.min(0.85, Number(scale) || SLOWMO_MIN_SCALE));
  _slowDur = d;
  _slowLeft = d;
  _slowScale = s;
  _slowCooldown = SLOWMO_COOLDOWN_S;
  return true;
}

// ── Weapon & hit helpers ────────────────────────────────────────────────────────────────

export function weaponFeelWeight(weapon) {
  if (!weapon) return 0.72;
  const t = weapon.templateIndex;
  if (HEAVY_WEAPONS.has(t) || getItemHands(weapon) === ITEM_HANDS.Both) return 1.35;
  if (LIGHT_WEAPONS.has(t)) return 0.72;
  return 1.0;
}

export function swingRollDeg(swingState, weight = 1) {
  let base = 0;
  if (swingState === 'StrikeLeft' || swingState === 'StrikeDownLeft') base = -1.35;
  else if (swingState === 'StrikeRight' || swingState === 'StrikeDownRight') base = 1.35;
  else if (swingState === 'StrikeDown') base = 0.55;
  else if (swingState === 'StrikeUp') base = -0.45;
  const clamped = Math.max(-2.2, Math.min(2.2, base * (0.8 + 0.2 * weight)));
  return clamped;
}

function nowMs() {
  return typeof performance !== 'undefined' && performance.now ? performance.now() : Date.now();
}

function playLayer(audio, clip, vol, pitch, channel) {
  if (!audio?.playOneShot || !(vol > 0)) return false;
  const t = nowMs();
  if (channel === 'clang') {
    if (t - _lastAudioClangAt < 65) return false;
    _lastAudioClangAt = t;
  } else if (channel === 'thump') {
    if (t - _lastAudioThumpAt < 65) return false;
    _lastAudioThumpAt = t;
  } else if (channel === 'kill') {
    if (t - _lastAudioKillAt < 65) return false;
    _lastAudioKillAt = t;
  }
  audio.playOneShot(clip, vol, pitch);
  return true;
}

export function triggerHitmarker(kind = 'hit') {
  _hm.kind = kind === 'kill' || kind === 'crit' || kind === 'armor' ? kind : 'hit';
  _hm.age = 0;
  _hm.life = _hm.kind === 'kill' ? 0.2 : _hm.kind === 'crit' ? 0.18 : 0.14;
  _hm.active = true;
}

function isEliteOrSpecial(foe) {
  const e = foe?.entity;
  return !!(e && (e.eliteFoe || e.elite || e.champion || e.revenant || foe.boss));
}

function hasArmoredMitigation(foe) {
  const e = foe?.entity;
  if (!e) return false;
  const ar = Number(e.armorValue);
  return Number.isFinite(ar) && ar < 0; // DFU negative armor values = plated armor
}

// ── Stage 1 & 2: Aggregated player melee swing resolution ───────────────────────────────

export function onPlayerMeleeSwing({
  hits = [],
  weapon = null,
  swingState = 'StrikeDown',
  isThirdPerson = false,
  lastNearbyFoeKilled = false,
  door = null,
  audio = null,
  bloodAtlas = null,
  nowSec = null,
} = {}) {
  if (!Array.isArray(hits) || !hits.length) return false;
  const feelScale = combatFeelScale();
  const hitstopTier = combatHitstopTier();
  const sparksOn = combatSparksOn();
  const hitmarkerOn = combatHitmarkerOn();
  const audioOn = combatAudioOn();
  const bloodTier = combatBloodLensTier();
  const killstreakOn = combatKillstreakOn();
  if (feelScale <= 0 && hitstopTier === 'off' && !sparksOn && !hitmarkerOn && !audioOn && bloodTier === 'off' && !killstreakOn) {
    return false;
  }
  const fxScale = feelScale > 0 ? feelScale : 1;

  const wType = weapon ? weaponTypeForItem(weapon) : 0;
  const isFirearm = isGunType(wType) || isPistoletType(wType);
  const weight = weaponFeelWeight(weapon);
  const reduced = prefersReducedMotion();
  const ww = weaponWidgetRecoilState();
  const tSec = Number.isFinite(nowSec) ? nowSec : nowMs() / 1000;

  let anyDamage = false;
  let anyCrit = false;
  let anyBackstab = false;
  let anyKill = false;
  let anyEliteKill = false;
  let anyStagger = false;
  let anyClang = false;
  let bloodIntensity = 0;
  let sparkCount = 0;

  for (let i = 0; i < hits.length; i++) {
    const h = hits[i];
    if (!h) continue;
    const dmg = Number(h.damage) || 0;
    const crit = !!h.critical;
    const backstab = !!h.backstab;
    const kill = !!h.kill;
    const ineffective = !!h.ineffective;
    const staggered = !!h.staggered;
    const bloodless = h.bloodIndex === BLOODLESS_INDEX;
    const clang = dmg <= 0 || ineffective || bloodless || hasArmoredMitigation(h.foe);

    if (dmg > 0) anyDamage = true;
    if (crit) anyCrit = true;
    if (backstab) anyBackstab = true;
    if (kill) {
      anyKill = true;
      if (isEliteOrSpecial(h.foe)) anyEliteKill = true;
    }
    if (staggered) anyStagger = true;
    if (clang) anyClang = true;

    if (sparksOn) {
      if ((crit || backstab || kill) && h.foe) markFoeCritFlash(h.foe, tSec);

      if (door?.fx && h.hitPos && sparkCount < 4) {
        const recipe = crit || backstab || staggered ? 'critFlash' : clang ? 'armorClang' : 'meleeSpark';
        if (door.fx(recipe, h.hitPos)) sparkCount++;
      }
    }

    if (bloodTier !== 'off' && dmg > 0 && !bloodless && bloodScreenOn() && (h.dist ?? 99) <= 2.6 && (kill || crit || backstab || weight >= 1.25)) {
      const b = kill ? 0.85 : crit || backstab ? 0.65 : 0.35;
      if (b > bloodIntensity) bloodIntensity = b;
    }
  }

  const anyRiposte = hits.some((h) => h.riposte && (Number(h.damage) || 0) > 0);
  const anyMeleeDamage = hits.some((h) => (Number(h.damage) || 0) > 0 && h.kind !== 'arrow' && h.kind !== 'ranged');
  const riposte = anyRiposte || (anyMeleeDamage && consumeRiposteWindow());
  if (riposte) {
    anyCrit = true;
    const first = hits[0];
    if (sparksOn) {
      if (first?.foe) markFoeCritFlash(first.foe);
      if (door?.fx && first?.hitPos) door.fx('parryBurst', first.hitPos);
    }
    if (audioOn) playLayer(audio, SOUND.Parry6, 0.85 * fxScale, 1.28, 'clang');
    showWord('Riposte', 'perfect');
    if (hitstopTier !== 'off') triggerHitstop(0.048);
  }

  // Hitmarker priority: kill > crit/backstab/riposte > hit > armor/ineffective
  if (hitmarkerOn) {
    triggerHitmarker(anyKill ? 'kill' : anyCrit || anyBackstab ? 'crit' : anyDamage ? 'hit' : 'armor');
  }

  if (bloodIntensity > 0 && bloodTier !== 'off') {
    const allowSubtle = bloodTier === 'vermintide' || anyCrit || anyBackstab || anyKill;
    if (allowSubtle) {
      const tierMult = bloodTier === 'subtle' ? 0.55 : 1.0;
      const side = hits.length >= 2 || anyKill
        ? 'edge'
        : swingState === 'StrikeLeft' || swingState === 'StrikeDownLeft'
          ? 'left'
          : swingState === 'StrikeRight' || swingState === 'StrikeDownRight'
            ? 'right'
            : 'bottom';
      playerBloodScreen.spatterFromArc(side, bloodIntensity * fxScale * tierMult, bloodAtlas);
    }
  }

  if (killstreakOn) {
    let killsInSwing = 0;
    for (let i = 0; i < hits.length; i++) if (hits[i]?.kill) killsInSwing++;
    if (killsInSwing > 0) {
      _killStreak += killsInSwing;
      _killStreakLeft = 4.5;
    }
  }

  if (feelScale > 0 && !isFirearm) {
    const cleaveMult = hits.length >= 2 ? Math.min(1.35, 1 + 0.16 * (hits.length - 1)) : 1;
    const punch = (anyCrit || anyBackstab || anyKill ? 1.35 : anyDamage ? 1.0 : 0.65) * weight * cleaveMult * feelScale;
    const roll = reduced ? 0 : swingRollDeg(swingState, weight) * feelScale * (anyDamage ? 1 : 0.6);
    const pitch = reduced ? 0 : -0.75 * punch;
    const eye = reduced ? 0 : -0.016 * punch;
    const fov = !reduced && (anyCrit || anyBackstab || anyKill || hits.length >= 2) ? 1.9 * feelScale : 0;
    const dipMult = isThirdPerson ? 0 : ww.recoilOn ? 0.55 : 1.0;
    const handsY = reduced ? 0 : 0.026 * punch * dipMult;
    kickFx({ pitch, roll, eye, fov }, { y: handsY }, 1);

    const shakeBase = anyKill || anyBackstab ? 1.15 : anyCrit ? 0.95 : anyDamage ? 0.48 : 0.35;
    betterAmbience.weaponKick?.(shakeBase * weight * cleaveMult * feelScale * (isThirdPerson ? 0.6 : 1));
  }

  // Audio layers (0 new WAVs)
  if (audioOn) {
    if (anyClang) {
      const clip = PARRY_CLIP_FIRST + Math.floor(Math.random() * PARRY_CLIP_COUNT);
      playLayer(audio, clip, (anyDamage ? 0.65 : 0.82) * fxScale, 0.95 + Math.random() * 0.22, 'clang');
    }
    if (anyCrit || anyBackstab || anyKill || hits.length >= 2) {
      playLayer(audio, SOUND.FallHard, (anyKill ? 0.78 : 0.68) * fxScale, 0.68 + Math.random() * 0.1, 'thump');
      if (anyCrit || anyBackstab) {
        playLayer(audio, SOUND.Parry6, 0.58 * fxScale, 1.32, 'clang');
      }
    }
    if (anyKill) {
      const streakPitch = killstreakOn ? Math.min(1.75, 1.45 + Math.max(0, _killStreak - 1) * 0.1) : 1.45;
      playLayer(audio, SOUND.Parry6, 0.55 * fxScale, streakPitch, 'kill');
    }
  }
  if (anyKill && killstreakOn && _killStreak >= 2) {
    const label = _killStreak === 2 ? 'Double Kill' : _killStreak === 3 ? 'Triple Kill' : 'Rampage!';
    showWord(label, 'perfect');
    if (bloodTier === 'vermintide' && bloodIntensity > 0) {
      playerBloodScreen.spatterFromArc('edge', 0.45 * fxScale, bloodAtlas);
    }
  }

  // Stage 2: Hitstop & Micro Slow-Mo
  if (hitstopTier !== 'off') {
    const extraCleave = hits.length >= 2 ? 0.008 * (hits.length - 1) : 0;
    if (anyKill || anyBackstab || anyStagger) triggerHitstop(0.05 + extraCleave);
    else if (anyCrit || weight >= 1.25 || hits.length >= 2) triggerHitstop(0.036 + extraCleave);

    if (hitstopTier === 'full' && (lastNearbyFoeKilled || anyEliteKill || (anyBackstab && anyDamage))) {
      triggerSlowMo({ durationS: anyEliteKill || lastNearbyFoeKilled ? 0.32 : 0.26, scale: SLOWMO_MIN_SCALE });
    }
  }

  return true;
}

// ── Environment hit (walls / doors) ─────────────────────────────────────────────────────

export function onPlayerEnvHit({ hitPos = null, dir = null, weapon = null, door = null, audio = null } = {}) {
  const scale = combatFeelScale();
  const sparksOn = combatSparksOn();
  const audioOn = combatAudioOn();
  if (scale <= 0 && !sparksOn && !audioOn) return false;
  const t = nowMs();
  if (t - _lastEnvSparkAt < 50) return false;
  _lastEnvSparkAt = t;

  if (sparksOn && door?.fx && hitPos) door.fx('wallSpark', hitPos, dir ? { dir } : null);

  const ww = weaponWidgetRecoilState();
  const weight = weaponFeelWeight(weapon);
  if (scale > 0) {
    if (!prefersReducedMotion()) {
      kickFx({ pitch: -0.35 * scale }, { y: (ww.recoilOn ? 0.008 : 0.015) * scale }, 1);
    }
    betterAmbience.weaponKick?.(0.22 * weight * scale);
  }

  if (audioOn && !ww.envMissAudioOn) {
    const clip = PARRY_CLIP_FIRST + Math.floor(Math.random() * PARRY_CLIP_COUNT);
    playLayer(audio, clip, 0.26 * (scale > 0 ? scale : 1), 1.05 + Math.random() * 0.22, 'clang');
  }
  return true;
}

// ── Stage 2: Directional damage arcs & Vermintide Backstab Whoosh ───────────────────────

export function onPlayerDamagedFrom({ attackerPos = null, playerPos = null, playerYaw = 0, damage = 0, maxHealth = 100 } = {}) {
  if (!combatDamageArcsOn() || !(damage > 0) || !attackerPos || !playerPos) return false;
  const dx = attackerPos[0] - playerPos[0];
  const dz = attackerPos[2] - playerPos[2];
  if (!(dx * dx + dz * dz > 1e-4)) return false;
  const targetYaw = Math.atan2(dx, dz);
  const rel = wrapAngle(targetYaw - (Number(playerYaw) || 0));
  const share = Math.max(0.25, Math.min(1, damage / Math.max(1, maxHealth * 0.2)));
  const slot = _arcs[_arcCursor];
  _arcCursor = (_arcCursor + 1) % _arcs.length;
  slot.active = true;
  slot.rel = rel;
  slot.alpha = 0.55 * share;
  slot.age = 0;
  slot.life = 0.65;
  return true;
}

export function onFoeBackstabSwing({ attackerPos = null, playerPos = null, playerYaw = 0, audio = null, dist = null } = {}) {
  if (!combatBackstabWhooshOn() || !attackerPos || !playerPos || _whooshCooldown > 0) return false;
  const dx = attackerPos[0] - playerPos[0];
  const dz = attackerPos[2] - playerPos[2];
  const d = Number.isFinite(dist) ? dist : Math.hypot(dx, dz);
  if (!(d > 0.1) || d > BACKSTAB_WHOOSH_MAX_DIST) return false;
  const rel = Math.abs(wrapAngle(Math.atan2(dx, dz) - (Number(playerYaw) || 0)));
  if (rel <= BACKSTAB_WHOOSH_DEG * DEG) return false;
  _whooshCooldown = BACKSTAB_WHOOSH_COOLDOWN_S;
  audio?.play3d?.(SOUND.SwingHighPitch, attackerPos, 0.95, { maxDistance: 10, pitch: 1.38 });
  return true;
}

// ── HUD Drawing (zero-GC WebGL2 quads) ──────────────────────────────────────────────────

const HM_COLORS = Object.freeze({
  hit: Object.freeze([0.96, 0.96, 0.96]),
  crit: Object.freeze([1.0, 0.84, 0.22]),
  kill: Object.freeze([0.96, 0.18, 0.14]),
  armor: Object.freeze([0.62, 0.65, 0.7]),
});
const D45 = Math.PI / 4;
const HM_DIRS = Object.freeze([
  Object.freeze([-1, -1, D45]),
  Object.freeze([1, -1, -D45]),
  Object.freeze([-1, 1, -D45]),
  Object.freeze([1, 1, D45]),
]);
const _hmCol = [0, 0, 0, 0];
const _hmRect = { x: 0, y: 0, w: 0, h: 0 };
const _hmRot = { rad: 0, px: 0, py: 0 };
const _hmOpts = { blend: true, rotate: _hmRot };
const _arcCol = [0.92, 0.08, 0.06, 0];
const _arcRect = { x: 0, y: 0, w: 0, h: 0 };
const _blendOpts = { blend: true };
const _vhCol = [0.68, 0.04, 0.04, 0];
const _vhRect = { x: 0, y: 0, w: 0, h: 0 };

/** Subtle pulsing crimson outer-edge vignette when health is below 28% (or during lowhp demo). Zero-GC. */
export function drawLowHealthVignette(renderer, canvas, { vitals = null, cursorActive = false } = {}) {
  if (!combatLowHpPulseOn() || cursorActive || !renderer?.drawScreenQuad || !canvas) return 0;
  const tier = combatBloodLensTier();
  const maxHp = Number(vitals?.maxHealth) || 0;
  const curHp = Number(vitals?.health ?? vitals?.currentHealth) || 0;
  const ratio = maxHp > 0 ? curHp / maxHp : 1;
  const demo = _demoLowHpLeft > 0;
  if (!demo && !(ratio > 0 && ratio < 0.28)) return 0;

  const severity = demo ? 0.85 : Math.max(0.15, Math.min(1, (0.28 - ratio) / 0.22));
  const reduced = prefersReducedMotion();
  const pulse = reduced ? 0.5 : 0.5 + 0.5 * Math.sin(_lowHpPulseT * 5.2);
  const tierMult = tier === 'subtle' ? 0.5 : 1.0;
  const alpha = Math.min(0.3, severity * (0.14 + 0.12 * pulse) * tierMult);
  if (!(alpha > 0.01)) return 0;

  const W = canvas.width;
  const H = canvas.height;
  const thick = Math.max(12, Math.round(Math.min(W, H) * 0.038));
  _vhCol[3] = alpha;

  _vhRect.x = 0; _vhRect.y = 0; _vhRect.w = W; _vhRect.h = thick;
  renderer.drawScreenQuad(null, _vhRect, undefined, _vhCol, _blendOpts);
  _vhRect.x = 0; _vhRect.y = H - thick; _vhRect.w = W; _vhRect.h = thick;
  renderer.drawScreenQuad(null, _vhRect, undefined, _vhCol, _blendOpts);
  _vhRect.x = 0; _vhRect.y = thick; _vhRect.w = thick; _vhRect.h = Math.max(0, H - thick * 2);
  renderer.drawScreenQuad(null, _vhRect, undefined, _vhCol, _blendOpts);
  _vhRect.x = W - thick; _vhRect.y = thick; _vhRect.w = thick; _vhRect.h = Math.max(0, H - thick * 2);
  renderer.drawScreenQuad(null, _vhRect, undefined, _vhCol, _blendOpts);
  return 4;
}

export function drawCombatHitmarker(renderer, canvas, { cursorActive = false, largeHudHeight = 0, scale = 1 } = {}) {
  if (!_hm.active || cursorActive || !combatHitmarkerOn() || !renderer?.drawScreenQuad || !canvas) return false;
  const u = Math.max(0, Math.min(1, _hm.age / _hm.life));
  const alpha = (1 - u) * (1 - u * 0.35);
  if (!(alpha > 0.01)) return false;

  const cx = canvas.width / 2;
  const cy = crosshairCentreY(canvas.height, largeHudHeight);
  const s = Math.max(1, Number(scale) || 1);
  const gap = (4 + u * 6 + (_hm.kind === 'kill' ? 2 : 0)) * s;
  const len = (_hm.kind === 'kill' ? 7 : _hm.kind === 'crit' ? 6.5 : 5) * s;
  const thick = (_hm.kind === 'kill' || _hm.kind === 'crit' ? 2 : 1.5) * s;
  const rgb = HM_COLORS[_hm.kind] ?? HM_COLORS.hit;
  _hmCol[0] = rgb[0];
  _hmCol[1] = rgb[1];
  _hmCol[2] = rgb[2];
  _hmCol[3] = alpha;

  for (let i = 0; i < 4; i++) {
    const dir = HM_DIRS[i];
    const px = cx + dir[0] * (gap + len * 0.35);
    const py = cy + dir[1] * (gap + len * 0.35);
    _hmRect.x = px - len / 2;
    _hmRect.y = py - thick / 2;
    _hmRect.w = len;
    _hmRect.h = thick;
    _hmRot.rad = dir[2];
    _hmRot.px = px;
    _hmRot.py = py;
    renderer.drawScreenQuad(null, _hmRect, undefined, _hmCol, _hmOpts);
  }
  return true;
}

export function drawDirectionalDamage(renderer, canvas) {
  if (!combatDamageArcsOn() || !renderer?.drawScreenQuad || !canvas) return 0;
  const W = canvas.width;
  const H = canvas.height;
  const edgeThick = Math.max(10, Math.round(Math.min(W, H) * 0.025));
  let drawn = 0;
  for (let i = 0; i < _arcs.length; i++) {
    const a = _arcs[i];
    if (!a.active) continue;
    const u = Math.max(0, Math.min(1, a.age / a.life));
    const alpha = a.alpha * (1 - u);
    if (!(alpha > 0.01)) continue;
    _arcCol[3] = alpha;
    const rel = a.rel;
    const absRel = Math.abs(rel);
    if (absRel > (120 * Math.PI) / 180) {
      _arcRect.x = W * 0.25;
      _arcRect.y = H - edgeThick;
      _arcRect.w = W * 0.5;
      _arcRect.h = edgeThick;
    } else if (absRel < (50 * Math.PI) / 180) {
      _arcRect.x = W * 0.3;
      _arcRect.y = 0;
      _arcRect.w = W * 0.4;
      _arcRect.h = edgeThick;
    } else if (rel > 0) {
      _arcRect.x = W - edgeThick;
      _arcRect.y = H * 0.22;
      _arcRect.w = edgeThick;
      _arcRect.h = H * 0.56;
    } else {
      _arcRect.x = 0;
      _arcRect.y = H * 0.22;
      _arcRect.w = edgeThick;
      _arcRect.h = H * 0.56;
    }
    renderer.drawScreenQuad(null, _arcRect, undefined, _arcCol, _blendOpts);
    drawn++;
  }
  return drawn;
}

// ── QA Console Demo Trigger ─────────────────────────────────────────────────────────────

export function triggerCombatFeelDemo(kind, ctx = {}) {
  const k = String(kind || 'hit').toLowerCase();
  const { playerPos = [0, 1.7, 0], playerYaw = 0, door = null, audio = null, bloodAtlas = null } = ctx;
  const fwd = [Math.sin(playerYaw), 0, Math.cos(playerYaw)];
  const hitPos = [playerPos[0] + fwd[0] * 1.6, (playerPos[1] ?? 1.7) + 0.9, playerPos[2] + fwd[2] * 1.6];

  switch (k) {
    case 'reset':
      resetCombatFeel();
      return 'Combat feel state reset.';
    case 'hit':
      onPlayerMeleeSwing({
        hits: [{ damage: 12, hitPos, dist: 1.6 }],
        swingState: 'StrikeRight',
        door,
        audio,
        bloodAtlas,
      });
      return 'Triggered demo: normal hit.';
    case 'crit':
      onPlayerMeleeSwing({
        hits: [{ damage: 28, critical: true, hitPos, dist: 1.6 }],
        swingState: 'StrikeLeft',
        door,
        audio,
        bloodAtlas,
      });
      return 'Triggered demo: critical hit.';
    case 'kill':
      onPlayerMeleeSwing({
        hits: [{ damage: 32, kill: true, hitPos, dist: 1.6 }],
        swingState: 'StrikeDown',
        lastNearbyFoeKilled: true,
        door,
        audio,
        bloodAtlas,
      });
      return 'Triggered demo: finishing kill + slow-mo.';
    case 'armor':
      onPlayerMeleeSwing({
        hits: [{ damage: 0, ineffective: true, hitPos, dist: 1.6 }],
        swingState: 'StrikeRight',
        door,
        audio,
        bloodAtlas,
      });
      return 'Triggered demo: armor clang.';
    case 'cleave':
      onPlayerMeleeSwing({
        hits: [
          { damage: 18, hitPos, dist: 1.6 },
          { damage: 22, critical: true, hitPos: [hitPos[0] + 0.5, hitPos[1], hitPos[2] - 0.3], dist: 1.7 },
          { damage: 24, kill: true, hitPos: [hitPos[0] - 0.5, hitPos[1], hitPos[2] + 0.2], dist: 1.8 },
        ],
        swingState: 'StrikeLeft',
        door,
        audio,
        bloodAtlas,
      });
      return 'Triggered demo: 3-target cleave.';
    case 'slowmo':
      triggerSlowMo({ durationS: 0.34, scale: SLOWMO_MIN_SCALE, force: true });
      return 'Triggered demo: micro slow-mo.';
    case 'blood':
      playerBloodScreen.spatterEdge(0.9, bloodAtlas);
      return 'Triggered demo: peripheral enemy blood.';
    case 'blood_left':
      playerBloodScreen.spatterFromArc('left', 0.85, bloodAtlas);
      return 'Triggered demo: directional enemy blood left.';
    case 'blood_right':
      playerBloodScreen.spatterFromArc('right', 0.85, bloodAtlas);
      return 'Triggered demo: directional enemy blood right.';
    case 'gore_kill':
      onPlayerMeleeSwing({
        hits: [{ damage: 34, kill: true, hitPos, dist: 1.4 }],
        swingState: 'StrikeRight',
        lastNearbyFoeKilled: true,
        door,
        audio,
        bloodAtlas,
      });
      return 'Triggered demo: close-range gore kill.';
    case 'lowhp':
      _demoLowHpLeft = 3.5;
      return 'Triggered demo: low-HP crimson edge pulse (3.5s).';
    case 'killstreak':
      onPlayerMeleeSwing({
        hits: [{ damage: 30, kill: true, hitPos, dist: 1.5 }],
        swingState: 'StrikeLeft',
        door,
        audio,
        bloodAtlas,
      });
      onPlayerMeleeSwing({
        hits: [{ damage: 34, kill: true, hitPos, dist: 1.5 }],
        swingState: 'StrikeRight',
        door,
        audio,
        bloodAtlas,
      });
      return `Triggered demo: killstreak (${_killStreak}).`;
    case 'riposte':
      triggerActiveBlockDemo('parry', { audio, spawnMeleeFx: door?.fx, hitPos });
      onPlayerMeleeSwing({
        hits: [{ damage: 28, hitPos, dist: 1.5 }],
        swingState: 'StrikeDown',
        door,
        audio,
        bloodAtlas,
      });
      return 'Triggered demo: Parry -> Riposte counter.';
    case 'damage_left':
      onPlayerDamagedFrom({
        attackerPos: [playerPos[0] - Math.cos(playerYaw) * 2, playerPos[1], playerPos[2] + Math.sin(playerYaw) * 2],
        playerPos,
        playerYaw,
        damage: 25,
        maxHealth: 100,
      });
      return 'Triggered demo: damage arc left.';
    case 'damage_right':
      onPlayerDamagedFrom({
        attackerPos: [playerPos[0] + Math.cos(playerYaw) * 2, playerPos[1], playerPos[2] - Math.sin(playerYaw) * 2],
        playerPos,
        playerYaw,
        damage: 25,
        maxHealth: 100,
      });
      return 'Triggered demo: damage arc right.';
    case 'damage_back':
      onPlayerDamagedFrom({
        attackerPos: [playerPos[0] - fwd[0] * 2, playerPos[1], playerPos[2] - fwd[2] * 2],
        playerPos,
        playerYaw,
        damage: 30,
        maxHealth: 100,
      });
      return 'Triggered demo: damage arc back.';
    case 'whoosh': {
      _whooshCooldown = 0;
      const rear = [playerPos[0] - fwd[0] * 2, playerPos[1], playerPos[2] - fwd[2] * 2];
      onFoeBackstabSwing({ attackerPos: rear, playerPos, playerYaw, audio, dist: 2.0 });
      audio?.playOneShot?.(SOUND.SwingHighPitch, 1.0, 1.38);
      return 'Triggered demo: rear backstab whoosh.';
    }
    default:
      return null;
  }
}

export function _combatFeelDebugState() {
  return {
    feelTier: combatFeelTier(),
    hitstopTier: combatHitstopTier(),
    bloodLensTier: combatBloodLensTier(),
    sparksOn: combatSparksOn(),
    hitmarkerOn: combatHitmarkerOn(),
    audioOn: combatAudioOn(),
    damageArcsOn: combatDamageArcsOn(),
    backstabWhooshOn: combatBackstabWhooshOn(),
    lowHpPulseOn: combatLowHpPulseOn(),
    killstreakOn: combatKillstreakOn(),
    simScale: combatSimScale(),
    hitstopLeft: _hitstopLeft,
    slowLeft: _slowLeft,
    slowCooldown: _slowCooldown,
    slowFovDeg: _slowFovDeg,
    killStreak: _killStreak,
    lowHpDemo: _demoLowHpLeft > 0,
    hitmarker: { ..._hm },
    activeArcs: _arcs.filter((a) => a.active).length,
    weaponWidget: weaponWidgetRecoilState(),
    online: _online,
  };
}
