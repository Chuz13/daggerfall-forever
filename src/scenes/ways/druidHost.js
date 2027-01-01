// @ts-check
// ═══════════════════════════════════════════════════════════════════
// WAYS OF TAMRIEL — DRUID WILD FORMS & RITUALS SCENE HOST (W3)
//
// Responsibilities:
// - Drives 3P-only Wild Forms respecting player 3D/2D settings:
//   * 3D MW ON + Bloodmoon (Wolf/Bear/Spriggan): cached `fpArm.setThirdCreature`
//     (swaps ONLY thirdBuilt/thirdMesh, 0ms revert).
//   * 3D OFF / missing Bloodmoon / Giant Bat: `MobileUnit` 8-angle animated 2D
//     mob billboard (`257`/`258`/`259`/`1612` w/ `260` fallback) via existing
//     characterSprite/billboard seam with strict `Number.isFinite()` guards.
// - Active form voices (0 new keybinds):
//   * Bat Echolocation (`SOUND 125`, `FX_SHAPE.ring`, `35m` LOS `waySenseGlow`,
//     `_druidSensePool`, `trackingHost.onAerialSonarPulse`).
//   * Wolf Pack Howl (`SOUND 143`, heals bonded beasts `15-25%`, `45m` sense).
//   * Bear Roar (`SOUND 128`, `8m` AoE stagger).
// - Seasonal/lunar/weather attunement, Weather Harmony (`1/day`, Rank III+),
//   Commune with the Land (`2s` OOC, `1/h`), town `10s` guard warning
//   (exempting Kynareth, Covens, City Defense), and clean auto-revert on
//   town fast-travel / friendly Talk / KO / QuickLoad / toggle-OFF.
//
// HOST-SPLIT TDZ SAFETY: Never invoke any `deps` getter synchronously inside
// `createDruidHost(deps)`.
// ═══════════════════════════════════════════════════════════════════

import { t } from '../../systems/textManager.js';
import { registerPlayerSwingListener } from '../../combat/playerWeapon.js';
import { activeSacredGrovePos } from '../../systems/ways/druidWildcraft.js';
import { playerTp3dOn } from '../../characters/npcBodies.js';
import { stateAnims, FLY_ANIM_SPEED } from '../../characters/mobile/mobileUnit.js';
import { mobileBillboardSize } from '../../world/rmbFlats.js';
import { FX_SHAPE } from '../../render/spellImpactFx.js';
import { SENSE_FORM } from '../../systems/dungeon/dungeonSense.js';
import { NODE_GLOW_MAX } from '../../render/nodeGlow.js';
import { druidSenseCompassPoints, nodeMarkRgb } from '../../ui/nodeMarks.js';
import { forceStaggerFoe } from '../../ai/tactics.js';
import { levitateWarded } from '../../characters/playerEntity.js';
import { waysMasterOn } from '../../systems/ways/waysStore.js';
import { isWayActive, wayRank, activeSynergyDef, recordWayDeed, shiftWayHarmony, hasWayBoon } from '../../systems/ways/waysCore.js';
import {
  DRUID_FORMS,
  DRUID_SONAR_COOLDOWN_S,
  DRUID_HOWL_COOLDOWN_S,
  DRUID_ROAR_COOLDOWN_S,
  DRUID_COMMUNE_COOLDOWN_MIN,
  DRUID_WEATHER_HARMONY_COOLDOWN_MIN,
  DRUID_TOWN_WARN_S,
  activeDruidFormId,
  druidFormDef,
  shiftDruidForm,
  revertDruidForm,
  armAirborneLoadFeatherSafety,
  stepDruidBatFlight,
  stepDruidSprigganRegen,
  druidSeasonalAttunement,
} from '../../systems/ways/druidForms.js';

export const DRUID_SONAR_RANGE_M = 35;
export const DRUID_HOWL_RANGE_M = 45;
export const DRUID_ROAR_RANGE_M = 8;
export const DRUID_COMMUNE_CHANNEL_S = 2.0;

const SOUND_BAT_SONAR = 125;
const SOUND_WOLF_HOWL = 143;
const SOUND_BEAR_ROAR = 128;

const SONAR_RING_LOOK = Object.freeze({
  hot: [0.85, 0.98, 1.0],
  main: [0.48, 0.83, 0.91],
  end: [0.16, 0.42, 0.54],
});

const ROAR_RING_LOOK = Object.freeze({
  hot: [1.0, 0.92, 0.72],
  main: [0.92, 0.64, 0.28],
  end: [0.42, 0.22, 0.08],
});

const WEATHER_SOFTEN_MAP = Object.freeze({
  thunder: 'rain',
  rain: 'cloudy',
  snow: 'cloudy',
  fog: 'cloudy',
  sandstorm: 'cloudy',
  ashfall: 'cloudy',
  overcast: 'sunny',
  cloudy: 'sunny',
  sunny: 'sunny',
});

function isFiniteVec3(p) {
  return Boolean(
    p &&
      typeof p.length === 'number' &&
      p.length >= 3 &&
      Number.isFinite(p[0]) &&
      Number.isFinite(p[1]) &&
      Number.isFinite(p[2]),
  );
}

/**
 * Computes classic 8-orientation index (`0..7`, south/front..SE) of a player
 * wild-form billboard facing `yaw` as viewed from camera `eye`.
 * Pure & NaN-safe.
 */
export function druidBillboardOrientation(yaw, feet, eye) {
  if (!Number.isFinite(yaw) || !isFiniteVec3(feet) || !isFiniteVec3(eye)) return 0;
  const dx = eye[0] - feet[0];
  const dz = eye[2] - feet[2];
  if (Math.hypot(dx, dz) < 1e-4) return 0;
  const camAngle = Math.atan2(dx, dz);
  let rel = (camAngle - yaw) % (Math.PI * 2);
  if (rel < 0) rel += Math.PI * 2;
  return Math.floor(((rel + Math.PI / 8) % (Math.PI * 2)) / (Math.PI / 4)) & 7;
}

/**
 * Creates the Way of the Druid scene host (`src/scenes/ways/druidHost.js`).
 * Matches `#88` contract verbatim. Never invokes any `deps` getter synchronously.
 *
 * @param {{
 *   renderer?: () => any,
 *   player?: () => any,
 *   playerEntity?: () => any,
 *   playerPos?: () => ArrayLike<number>|null,
 *   playerYaw?: () => number,
 *   cameraPos?: () => ArrayLike<number>|null,
 *   isAirborne?: () => boolean,
 *   isNight?: () => boolean,
 *   isOutdoors?: () => boolean,
 *   isSunlit?: () => boolean,
 *   weatherKind?: () => string|number|null,
 *   setWeatherKind?: (kind: string) => void,
 *   nowMinutes?: () => number,
 *   inTown?: () => boolean,
 *   inKynarethOrCoven?: () => boolean,
 *   inCityDefense?: () => boolean,
 *   foes?: () => Iterable<any>,
 *   herbs?: () => Iterable<any>,
 *   natureDisturbances?: () => Iterable<any>,
 *   waterSummary?: () => { rivers?: any[], lakes?: any[] }|null,
 *   trackingHost?: () => any,
 *   impactFx?: () => any,
 *   playSound?: (clip: number, opts?: any) => void,
 *   say?: (msg: string, seconds?: number) => void,
 *   onTownAlarm?: (info: { formId: string, pos: number[]|null }) => void,
 *   onHowlHealBeasts?: (info: { pct: number, pos: number[]|null, radiusM: number }) => number|void,
 *   onRoarStagger?: (info: { pos: number[]|null, yaw: number, radiusM: number, durationS: number, foes: any[] }) => void,
 *   surfacePlayer?: () => void,
 *   isOnline?: () => boolean,
 *   fpArm?: () => any,
 *   unsheatheWeapon?: () => void,
 *   use3dCreature?: () => boolean,
 *   getTexture?: (archive: number) => Promise<any>,
 *   uploadRecordFrame?: (archive: number, record: number, frame: number) => void,
 *   getGpuMesh?: (id: number) => Promise<any>|any,
 * }} [deps]
 */
export function createDruidHost(deps = {}) {
  // Cooldowns & timers (transient, never saved)
  let _lastSonarMs = -Infinity;
  let _lastHowlMs = -Infinity;
  let _lastRoarMs = -Infinity;
  let _lastCommuneMin = -Infinity;
  let _lastWeatherHarmonyMin = -Infinity;

  // Commune 2s OOC channel state
  let _communeRemainingS = 0;
  /** @type {number[] | null} */
  let _communeOrigin = null;

  // Town 10s guard warning state
  let _townWarnS = 0;
  let _townWarned = false;
  let _townAlarmed = false;

  // Bat flight feedback latches (prevent chat spam)
  let _wasSinking = false;
  let _wasWarded = false;

  // 2D MobileUnit billboard runtime cache (zero-GC per frame)
  let _animClockS = 0;
  let _attackStartClockS = 0;
  let _attackAnimUntilS = 0;
  let _hurtAnimUntilS = 0;
  let _wasAttacking = false;
  const _swingListenerKey = `ways:druid2dAttack:${Math.random().toString(36).slice(2, 8)}`;

  function noteAttack(durationS = 0.45) {
    _attackStartClockS = _animClockS;
    _attackAnimUntilS = Math.max(_attackAnimUntilS, _animClockS + durationS);
  }
  registerPlayerSwingListener(_swingListenerKey, () => {
    if (activeDruidFormId(deps.playerEntity?.() ?? null)) noteAttack(0.45);
  });

  // Sacred Grove (#762) 3D pedestal + Kynareth shrine flat cache (lazy, 0 draws when no grove)
  const GROVE_PEDESTAL_MODEL_ID = 74082;
  const GROVE_SHRINE_ARCHIVE = 97;
  const GROVE_SHRINE_RECORD = 13;
  let _grovePedestalGpu = null;
  let _grovePedestalLoading = false;
  let _groveShrineTex = null;
  let _groveShrineLoading = false;
  let _groveShrineBatch = null;
  const _groveMat = new Float32Array([1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1]);
  const _groveCamRight = new Float32Array(3);
  const _groveCamUp = new Float32Array([0, 1, 0]);
  /** @type {Map<number, { tex: any, archive: number } | { failed: true }>} */
  const _texCache = new Map();
  /** @type {Set<number>} */
  const _texLoading = new Set();
  /** @type {any} */
  let _billboardBatch = null;
  let _billboardArchive = -1;
  /** @type {{ archive: number, record: number, frame: number, flip: boolean, orientation: number, state: string, scale: number } | null} */
  let _last2dPose = null;
  const _bbCamRight = new Float32Array(3);
  const _bbCamUp = new Float32Array([0, 1, 0]);

  // Isolated Druid sense marks (merged into `_druidSensePool` via `druidSenseCompassPoints`)
  /** @type {Array<{ key: string, mark: string, at: number[], reach: number, expiresAtMs: number }>} */
  const _internalSenseMarks = [];
  /** @type {Map<string, Array<{ mark?: string, profession?: string, at: number[], d?: number, reach?: number, expiresAtMs?: number }>>} */
  const _externalSenseMarks = new Map();
  /** @type {Array<{ mark: string, at: number[], d: number, reach: number }>} */
  const _senseScratch = [];

  function resolveFpArm() {
    return typeof deps.fpArm === 'function' ? deps.fpArm() : deps.fpArm ?? null;
  }

  function resolveTrackingHost() {
    return typeof deps.trackingHost === 'function' ? deps.trackingHost() : deps.trackingHost ?? null;
  }

  function resolveImpactFx() {
    return typeof deps.impactFx === 'function' ? deps.impactFx() : deps.impactFx ?? null;
  }

  function pushInternalSenseMark(entry) {
    if (!entry || !isFiniteVec3(entry.at)) return;
    const idx = _internalSenseMarks.findIndex((m) => m.key === entry.key);
    if (idx >= 0) _internalSenseMarks[idx] = entry;
    else _internalSenseMarks.push(entry);
    if (_internalSenseMarks.length > 16) _internalSenseMarks.shift();
  }

  function spawnAcousticRing(pos, look, r1 = 16, life = 0.8) {
    const fx = resolveImpactFx();
    if (!fx || !isFiniteVec3(pos)) return false;
    const at = [pos[0], pos[1] + 0.25, pos[2]];
    if (typeof fx._decal === 'function') {
      fx._decal(look, at, {
        shape: FX_SHAPE.ring,
        r0: 0.6,
        r1,
        band: 0.14,
        life,
        fadeIn: 0.05,
        I: 1.05,
        hot: true,
      });
      return true;
    }
    if (typeof fx.spawnRing === 'function') {
      fx.spawnRing(at, { r0: 0.6, r1, life, shape: FX_SHAPE.ring });
      return true;
    }
    if (typeof fx.burst === 'function') {
      fx.burst('magic', at, { area: Math.min(12, r1 * 0.5), power: 0.65 });
      return true;
    }
    return false;
  }

  function is3dCreatureEnabled() {
    return typeof deps.use3dCreature === 'function' ? Boolean(deps.use3dCreature()) : playerTp3dOn();
  }

  function sync3dCreatureBody(def) {
    const arm = resolveFpArm();
    if (!arm || typeof arm.setThirdCreature !== 'function') return;
    if (!def || !def.mwIds || !is3dCreatureEnabled()) {
      void arm.setThirdCreature(null);
      return;
    }
    // Cached swap of ONLY thirdBuilt/thirdMesh; gracefully falls back to 2D MobileUnit if Bloodmoon is missing.
    void Promise.resolve(arm.setThirdCreature(def.mwIds, def.scale)).catch(() => {
      /* fallback to 2D MobileUnit billboard */
    });
  }

  function ensure2dTextureLoaded(def) {
    if (!def) return null;
    const primary = def.tex2d;
    const fallback = def.tex2dFallback ?? primary;
    const hitPrimary = _texCache.get(primary);
    if (hitPrimary && 'tex' in hitPrimary) return hitPrimary;
    const hitFallback = fallback !== primary ? _texCache.get(fallback) : null;
    if (hitPrimary && 'failed' in hitPrimary && hitFallback && 'tex' in hitFallback) return hitFallback;

    const getTex = deps.getTexture;
    if (typeof getTex !== 'function') return null;

    if (!hitPrimary && !_texLoading.has(primary)) {
      _texLoading.add(primary);
      Promise.resolve(getTex(primary)).then(
        (tex) => {
          _texLoading.delete(primary);
          if (tex && typeof tex.getFrameCount === 'function') {
            _texCache.set(primary, { tex, archive: primary });
          } else {
            _texCache.set(primary, { failed: true });
          }
        },
        () => {
          _texLoading.delete(primary);
          _texCache.set(primary, { failed: true });
        },
      );
    } else if (hitPrimary && 'failed' in hitPrimary && fallback !== primary && !hitFallback && !_texLoading.has(fallback)) {
      _texLoading.add(fallback);
      Promise.resolve(getTex(fallback)).then(
        (tex) => {
          _texLoading.delete(fallback);
          if (tex && typeof tex.getFrameCount === 'function') {
            _texCache.set(fallback, { tex, archive: fallback });
          } else {
            _texCache.set(fallback, { failed: true });
          }
        },
        () => {
          _texLoading.delete(fallback);
          _texCache.set(fallback, { failed: true });
        },
      );
    }
    return null;
  }

  // ── Public Lifecycle & Shift API ─────────────────────────────────────────

  /**
   * Shifts the player into `formId` (or reverts when already in `formId` unless `opts.noToggle`).
   * @param {string} formId
   * @param {{ airborne?: boolean, nowMs?: number, noToggle?: boolean, silent?: boolean, bypassRank?: boolean }} [opts]
   */
  function shiftForm(formId, opts = {}) {
    const ent = deps.playerEntity?.() ?? null;
    const online = Boolean(deps.isOnline?.());
    const airborne = opts.airborne ?? Boolean(deps.isAirborne?.());
    const nowMs = Number.isFinite(opts.nowMs) ? Number(opts.nowMs) : Date.now();
    const res = shiftDruidForm(ent, formId, {
      online,
      airborne,
      nowMs,
      noToggle: opts.noToggle,
      silent: opts.silent,
      bypassRank: opts.bypassRank,
    });
    if (!res.ok) {
      if (res.message && !opts.silent) deps.say?.(res.message, 4);
      return res;
    }

    _townWarnS = 0;
    _townWarned = false;
    _townAlarmed = false;
    _wasSinking = false;
    _wasWarded = false;

    if (res.reverted) {
      sync3dCreatureBody(null);
      if (res.featherGrace && !opts.silent) {
        deps.say?.(t('ways.druid.bat.featherGrace', 'A draft of forest wind cushions your descent.'), 4);
      } else if (res.message && !opts.silent) {
        deps.say?.(res.message, 4);
      }
    } else if (res.def) {
      sync3dCreatureBody(res.def);
      deps.unsheatheWeapon?.();
      if (!opts.silent && Number.isFinite(res.def.sounds?.bark)) {
        deps.playSound?.(res.def.sounds.bark);
      }
      if (res.message && !opts.silent) deps.say?.(res.message, 4);
      if (!opts.silent && res.def.id === 'bat') {
        deps.say?.(t('ways.druid.bat.hint', 'Giant Bat: fly freely, click to bite, or cast Echolocation (Hotbar/Spellbook) to reveal foes & secrets.'), 5);
      }
    }
    deps.surfacePlayer?.();
    return res;
  }

  /**
   * Reverts cleanly from any active Druid wild form (`0ms` cached 3D revert + `4.0s` Feather-Fall if airborne/Bat).
   * @param {{ airborne?: boolean, nowMs?: number, silent?: boolean, reason?: string, clearFeather?: boolean }} [opts]
   */
  function revertForm(opts = {}) {
    const ent = deps.playerEntity?.() ?? null;
    const airborne = opts.airborne ?? Boolean(deps.isAirborne?.());
    const nowMs = Number.isFinite(opts.nowMs) ? Number(opts.nowMs) : Date.now();
    const res = revertDruidForm(ent, {
      airborne,
      nowMs,
      silent: opts.silent,
      reason: opts.reason,
      clearFeather: opts.clearFeather,
    });
    sync3dCreatureBody(null);
    _townWarnS = 0;
    _townWarned = false;
    _townAlarmed = false;
    _wasSinking = false;
    _wasWarded = false;
    _last2dPose = null;

    if (!opts.silent && res.wasForm) {
      if (res.featherGrace) {
        deps.say?.(t('ways.druid.bat.featherGrace', 'A draft of forest wind cushions your descent.'), 4);
      } else if (res.message) {
        deps.say?.(res.message, 4);
      }
    }
    deps.surfacePlayer?.();
    return res;
  }

  /**
   * Handles automatic revert triggers (`fast_travel_town`, `friendly_talk`, `ko`, `quickload`, `toggle_off`, `online`, `lycanthropy`).
   * @param {string} reason
   */
  function onAutoRevertEvent(reason) {
    const ent = deps.playerEntity?.() ?? null;
    const curForm = activeDruidFormId(ent);
    if (!curForm) {
      if (reason === 'quickload') revertForm({ silent: true, clearFeather: true, reason });
      return { ok: true, wasForm: null, featherGrace: false, reason };
    }
    const isSilent = reason === 'quickload' || reason === 'toggle_off' || reason === 'lycanthropy';
    const clearFeather = reason === 'quickload';
    const airborne = Boolean(deps.isAirborne?.()) || curForm === 'bat';
    return {
      ...revertForm({ airborne, silent: isSilent, clearFeather, reason }),
      reason,
    };
  }

  // ── Active Form Voices: Sonar / Pack Howl / Bear Roar ────────────────────

  /**
   * Giant Bat Echolocation (`SOUND 125`, `FX_SHAPE.ring`, `35m` LOS `waySenseGlow`,
   * `_druidSensePool`, and `trackingHost.onAerialSonarPulse`). Cooldown `10s`.
   * @param {{ nowMs?: number, pos?: ArrayLike<number>, foes?: Iterable<any> }} [opts]
   */
  function triggerSonar(opts = {}) {
    const ent = deps.playerEntity?.() ?? null;
    const formId = activeDruidFormId(ent);
    if (formId !== 'bat') {
      const message = t('ways.druid.ability.needForm', 'Take a wild form before calling upon its voice.');
      deps.say?.(message, 3);
      return { ok: false, reason: 'need_form', detected: 0, message };
    }
    const nowMs = Number.isFinite(opts.nowMs) ? Number(opts.nowMs) : Date.now();
    const elapsedS = (nowMs - _lastSonarMs) / 1000;
    if (elapsedS < DRUID_SONAR_COOLDOWN_S) {
      const secs = Math.max(1, Math.ceil(DRUID_SONAR_COOLDOWN_S - elapsedS));
      const ability = t('ways.druid.ability.sonar.name', 'Echolocation');
      const message = t(
        'ways.druid.ability.cooldown',
        '{ability} needs {secs}s before it can be called again.',
        { ability, secs },
      );
      deps.say?.(message, 3);
      return { ok: false, reason: 'cooldown', secsLeft: secs, detected: 0, message };
    }

    const pos = opts.pos ?? deps.playerPos?.();
    if (!isFiniteVec3(pos)) return { ok: false, reason: 'no_pos', detected: 0 };

    _lastSonarMs = nowMs;
    deps.playSound?.(SOUND_BAT_SONAR);

    const isWyrdWarden = activeSynergyDef()?.id === 'wyrd_warden';
    const effRange = DRUID_SONAR_RANGE_M * (isWyrdWarden ? 1.35 : 1.0);
    spawnAcousticRing(pos, SONAR_RING_LOOK, Math.min(24, effRange * 0.55), 0.85);

    const foes = opts.foes ?? deps.foes?.() ?? [];
    const tracking = resolveTrackingHost();
    let sonarRes = null;
    if (tracking && typeof tracking.onAerialSonarPulse === 'function') {
      sonarRes = tracking.onAerialSonarPulse(pos, DRUID_SONAR_RANGE_M, {
        isWyrdWarden,
        foes,
        nowMs,
      });
    }

    const expiresAtMs = nowMs + 6000;
    let detected = 0;
    const hits = [];
    for (const f of foes) {
      if (!f || f.dead || f._gone || f.allied || f.companion != null) continue;
      const fp = f.ai?.feet ?? f.pos ?? f.feet;
      if (!isFiniteVec3(fp)) continue;
      const d = Math.hypot(fp[0] - pos[0], fp[1] - pos[1], fp[2] - pos[2]);
      if (d > effRange) continue;
      hits.push({ f, fp, d });
    }
    hits.sort((a, b) => a.d - b.d);
    detected = Math.max(hits.length, Number(sonarRes?.detected) || 0);

    for (let i = 0; i < Math.min(hits.length, NODE_GLOW_MAX); i++) {
      const h = hits[i];
      pushInternalSenseMark({
        key: `druid:sonar:${h.f.id ?? h.f.entity?.uid ?? i}`,
        mark: 'way_sonar',
        at: [h.fp[0], h.fp[1], h.fp[2]],
        reach: effRange,
        expiresAtMs,
      });
    }

    if (detected > 0 && isWayActive('druid')) {
      recordWayDeed('druid', { bucket: 'field', amount: 3, entity: ent });
    }
    const message = t(
      'ways.druid.ability.sonar.cast',
      'A sharp cry echoes back from {count} forms in the dark.',
      { count: detected },
    );
    deps.say?.(message, 4);
    return {
      ok: true,
      detected,
      rangeM: effRange,
      quarryLocked: Boolean(sonarRes?.quarryLocked),
      isWyrdWarden,
      message,
    };
  }

  /**
   * Timber Wolf Pack Howl (`SOUND 143`, heals bonded wild beasts `15–25%`, pings
   * living beasts/herbs/disturbances within `45m` into `_druidSensePool`). Cooldown `25s`.
   * @param {{ nowMs?: number, pos?: ArrayLike<number> }} [opts]
   */
  function triggerPackHowl(opts = {}) {
    const ent = deps.playerEntity?.() ?? null;
    const formId = activeDruidFormId(ent);
    if (formId !== 'wolf') {
      const message = t('ways.druid.ability.needForm', 'Take a wild form before calling upon its voice.');
      deps.say?.(message, 3);
      return { ok: false, reason: 'need_form', count: 0, message };
    }
    const nowMs = Number.isFinite(opts.nowMs) ? Number(opts.nowMs) : Date.now();
    const elapsedS = (nowMs - _lastHowlMs) / 1000;
    if (elapsedS < DRUID_HOWL_COOLDOWN_S) {
      const secs = Math.max(1, Math.ceil(DRUID_HOWL_COOLDOWN_S - elapsedS));
      const ability = t('ways.druid.ability.howl.name', 'Pack Howl');
      const message = t(
        'ways.druid.ability.cooldown',
        '{ability} needs {secs}s before it can be called again.',
        { ability, secs },
      );
      deps.say?.(message, 3);
      return { ok: false, reason: 'cooldown', secsLeft: secs, count: 0, message };
    }

    const pos = opts.pos ?? deps.playerPos?.();
    const safePos = isFiniteVec3(pos) ? [pos[0], pos[1], pos[2]] : null;
    _lastHowlMs = nowMs;
    deps.playSound?.(SOUND_WOLF_HOWL);

    const rank = Math.max(1, wayRank('druid'));
    const healPct = Math.min(0.35, 0.15 + (rank - 1) * 0.025 + (hasWayBoon('druid', 'wild_kin') ? 0.10 : 0));
    const healedBeasts = deps.onHowlHealBeasts?.({ pct: healPct, pos: safePos, radiusM: DRUID_HOWL_RANGE_M }) ?? 0;

    const expiresAtMs = nowMs + 8000;
    const cards = [];
    const rgb = nodeMarkRgb('way_druid');
    let count = 0;

    if (safePos) {
      const scanList = (iter, prefix) => {
        if (!iter) return;
        let idx = 0;
        for (const item of iter) {
          if (!item || item.dead || item._gone) continue;
          const ip = item.ai?.feet ?? item.pos ?? item.feet ?? item.at;
          if (!isFiniteVec3(ip)) continue;
          const d = Math.hypot(ip[0] - safePos[0], ip[2] - safePos[2]);
          if (d > DRUID_HOWL_RANGE_M) continue;
          count++;
          if (cards.length < NODE_GLOW_MAX) {
            const key = `druid:howl:${prefix}:${item.id ?? item.entity?.uid ?? idx}`;
            pushInternalSenseMark({
              key,
              mark: 'way_druid',
              at: [ip[0], ip[1], ip[2]],
              reach: DRUID_HOWL_RANGE_M,
              expiresAtMs,
            });
            cards.push({
              key,
              at: [ip[0], ip[1], ip[2]],
              w: 1.0,
              h: 1.5,
              rgb,
              gain: 0.9,
              form: SENSE_FORM.secret,
              expiresAtMs,
            });
          }
          idx++;
        }
      };
      scanList(deps.foes?.(), 'foe');
      scanList(deps.herbs?.(), 'herb');
      scanList(deps.natureDisturbances?.(), 'dist');
    }

    const tracking = resolveTrackingHost();
    if (cards.length > 0) tracking?.setSenseCards?.('ways:howl', cards);

    if (isWayActive('druid')) {
      recordWayDeed('druid', { bucket: 'field', amount: 3, entity: ent });
    }
    const message = t(
      'ways.druid.ability.howl.cast',
      'Your howl rolls across the wilds, answering kin and scenting {count} living presences.',
      { count },
    );
    deps.say?.(message, 4);
    return { ok: true, count, healPct, healedBeasts: Number(healedBeasts) || 0, message };
  }

  /**
   * Great Bear Roar (`SOUND 128`, `8m` AoE stagger). Cooldown `20s`.
   * @param {{ nowMs?: number, pos?: ArrayLike<number>, yaw?: number, foes?: Iterable<any> }} [opts]
   */
  function triggerBearRoar(opts = {}) {
    const ent = deps.playerEntity?.() ?? null;
    const formId = activeDruidFormId(ent);
    if (formId !== 'bear') {
      const message = t('ways.druid.ability.needForm', 'Take a wild form before calling upon its voice.');
      deps.say?.(message, 3);
      return { ok: false, reason: 'need_form', staggered: 0, message };
    }
    const nowMs = Number.isFinite(opts.nowMs) ? Number(opts.nowMs) : Date.now();
    const elapsedS = (nowMs - _lastRoarMs) / 1000;
    if (elapsedS < DRUID_ROAR_COOLDOWN_S) {
      const secs = Math.max(1, Math.ceil(DRUID_ROAR_COOLDOWN_S - elapsedS));
      const ability = t('ways.druid.ability.roar.name', 'Bear Roar');
      const message = t(
        'ways.druid.ability.cooldown',
        '{ability} needs {secs}s before it can be called again.',
        { ability, secs },
      );
      deps.say?.(message, 3);
      return { ok: false, reason: 'cooldown', secsLeft: secs, staggered: 0, message };
    }

    const pos = opts.pos ?? deps.playerPos?.();
    const safePos = isFiniteVec3(pos) ? [pos[0], pos[1], pos[2]] : null;
    const yaw = Number.isFinite(opts.yaw) ? Number(opts.yaw) : (Number(deps.playerYaw?.()) || 0);

    _lastRoarMs = nowMs;
    deps.playSound?.(SOUND_BEAR_ROAR);
    if (safePos) spawnAcousticRing(safePos, ROAR_RING_LOOK, DRUID_ROAR_RANGE_M, 0.55);

    const foes = opts.foes ?? deps.foes?.() ?? [];
    const hitFoes = [];
    if (safePos) {
      for (const f of foes) {
        if (!f || f.dead || f._gone || f.allied || f.companion != null) continue;
        const fp = f.ai?.feet ?? f.pos ?? f.feet;
        if (!isFiniteVec3(fp)) continue;
        const d = Math.hypot(fp[0] - safePos[0], fp[2] - safePos[2]);
        if (d <= DRUID_ROAR_RANGE_M) hitFoes.push(f);
      }
    }

    const durationS = 1.4;
    if (typeof deps.onRoarStagger === 'function') {
      deps.onRoarStagger({ pos: safePos, yaw, radiusM: DRUID_ROAR_RANGE_M, durationS, foes: hitFoes });
    } else {
      for (const f of hitFoes) {
        if (f.ai && f.entity) {
          forceStaggerFoe(f.ai, f.entity, durationS, { source: 'druid_roar' });
        }
      }
    }

    if (hitFoes.length > 0 && isWayActive('druid')) {
      recordWayDeed('druid', { bucket: 'field', amount: 4, entity: ent });
    }
    const message = t('ways.druid.ability.roar.cast', 'A thunderous roar shakes the ground before you.');
    deps.say?.(message, 4);
    return { ok: true, staggered: hitFoes.length, radiusM: DRUID_ROAR_RANGE_M, message };
  }

  /**
   * Dispatches the active Wild Form's signature voice (`wolf -> Pack Howl`, `bear -> Bear Roar`, `bat -> Echolocation`).
   * @param {any} [opts]
   */
  function triggerFormAbility(opts = {}) {
    const formId = activeDruidFormId(deps.playerEntity?.() ?? null);
    if (formId === 'bat') return triggerSonar(opts);
    if (formId === 'wolf') return triggerPackHowl(opts);
    if (formId === 'bear') return triggerBearRoar(opts);
    if (formId === 'spriggan') {
      // Spriggan gentle nature pulse into _druidSensePool
      const pos = opts.pos ?? deps.playerPos?.();
      const nowMs = Number.isFinite(opts.nowMs) ? Number(opts.nowMs) : Date.now();
      let count = 0;
      if (isFiniteVec3(pos)) {
        const expiresAtMs = nowMs + 8000;
        for (const iter of [deps.herbs?.(), deps.natureDisturbances?.()]) {
          if (!iter) continue;
          let idx = 0;
          for (const item of iter) {
            const ip = item?.world ?? item?.pos ?? item?.at ?? item?.feet;
            if (!isFiniteVec3(ip)) continue;
            if (Math.hypot(ip[0] - pos[0], ip[2] - pos[2]) > 35) continue;
            count++;
            pushInternalSenseMark({
              key: `druid:spriggan:${count}:${idx++}`,
              mark: 'way_druid',
              at: [ip[0], ip[1], ip[2]],
              reach: 35,
              expiresAtMs,
            });
          }
        }
      }
      return { ok: true, formId: 'spriggan', count };
    }
    const message = t('ways.druid.ability.needForm', 'Take a wild form before calling upon its voice.');
    deps.say?.(message, 3);
    return { ok: false, reason: 'need_form', message };
  }

  // ── Rituals: Commune with the Land & Weather Harmony ─────────────────────

  function completeCommune(nowMin, nowMs) {
    _communeRemainingS = 0;
    _communeOrigin = null;
    _lastCommuneMin = nowMin;

    const ent = deps.playerEntity?.() ?? null;
    const pos = deps.playerPos?.();
    const att = druidSeasonalAttunement(nowMin, deps.weatherKind?.() ?? null);
    const water = deps.waterSummary?.() ?? null;
    const hasWater = Boolean((water?.rivers?.length ?? 0) > 0 || (water?.lakes?.length ?? 0) > 0);

    let herbCount = 0;
    let distCount = 0;
    const expiresAtMs = nowMs + 20_000;
    if (isFiniteVec3(pos)) {
      let i = 0;
      for (const h of deps.herbs?.() ?? []) {
        const hp = h?.world ?? h?.pos ?? h?.at;
        if (!isFiniteVec3(hp)) continue;
        if (Math.hypot(hp[0] - pos[0], hp[2] - pos[2]) <= 60) {
          herbCount++;
          if (herbCount <= 4) {
            pushInternalSenseMark({
              key: `druid:commune:herb:${i++}`,
              mark: 'way_druid',
              at: [hp[0], hp[1], hp[2]],
              reach: 60,
              expiresAtMs,
            });
          }
        }
      }
      let j = 0;
      for (const d of deps.natureDisturbances?.() ?? []) {
        const dp = d?.pos ?? d?.at;
        if (!isFiniteVec3(dp)) continue;
        distCount++;
        pushInternalSenseMark({
          key: `druid:commune:dist:${j++}`,
          mark: 'way_druid',
          at: [dp[0], dp[1], dp[2]],
          reach: 120,
          expiresAtMs,
        });
      }
    }

    const parts = [];
    if (att.fullMoon) parts.push(t('ways.druid.commune.fullMoon', 'full moon boosts wild forms'));
    else if (att.rainy) parts.push(t('ways.druid.commune.rainy', 'rain enriches nearby herbs'));
    else parts.push(t('ways.druid.commune.clear', 'calm skies'));
    parts.push(hasWater
      ? t('ways.druid.commune.waterYes', 'fresh water nearby')
      : t('ways.druid.commune.waterNo', 'no river or lake nearby'));
    parts.push(herbCount > 0
      ? t('ways.druid.commune.herbsSome', '{count} herbs marked on compass (20s)', { count: herbCount })
      : t('ways.druid.commune.herbsNone', 'no herbs within 45m'));
    parts.push(distCount > 0
      ? t('ways.druid.commune.distSome', '{count} nature disturbances nearby', { count: distCount })
      : t('ways.druid.commune.distNone', 'no nature disturbances'));
    const summary = parts.join('; ');

    if (isWayActive('druid')) {
      recordWayDeed('druid', { bucket: 'field', amount: 4, entity: ent });
      shiftWayHarmony('druid', 3, { entity: ent });
    }
    deps.playSound?.(125);
    const message = t('ways.druid.commune.result', 'The land answers: {summary}', { summary });
    deps.say?.(message, 5);
    return {
      ok: true,
      completed: true,
      attunement: att,
      hasWater,
      herbCount,
      disturbanceCount: distCount,
      summary,
      message,
    };
  }

  /**
   * *Commune with the Land* (`2s` OOC channel, `1/hour`).
   * Reads seasonal/lunar/weather attunement, herbs, Wave 3 `{ rivers, lakes }`, and nature disturbances.
   * @param {{ inCombat?: boolean, nowMinutes?: number, nowMs?: number, instant?: boolean }} [opts]
   */
  function communeWithLand(opts = {}) {
    if (deps.isOutdoors && !deps.isOutdoors()) {
      const message = t('ways.druid.commune.indoors', 'Commune with the Land requires open sky and wild ground.');
      deps.say?.(message, 3);
      return { ok: false, reason: 'indoors', message };
    }
    if (opts.inCombat) {
      const message = t('ways.druid.commune.combat', 'You cannot commune with the land while blades are drawn.');
      deps.say?.(message, 3);
      return { ok: false, reason: 'combat', message };
    }
    const nowMin = Number.isFinite(opts.nowMinutes) ? Number(opts.nowMinutes) : (Number(deps.nowMinutes?.()) || 0);
    const nowMs = Number.isFinite(opts.nowMs) ? Number(opts.nowMs) : Date.now();
    if (nowMin - _lastCommuneMin < DRUID_COMMUNE_COOLDOWN_MIN) {
      const message = t('ways.druid.commune.cooldown', 'The land has spoken recently; wait before communing again.');
      deps.say?.(message, 3);
      return { ok: false, reason: 'cooldown', message };
    }
    if (opts.instant) {
      return completeCommune(nowMin, nowMs);
    }
    _communeRemainingS = DRUID_COMMUNE_CHANNEL_S;
    const p = deps.playerPos?.();
    _communeOrigin = isFiniteVec3(p) ? [p[0], p[1], p[2]] : null;
    const message = t('ways.druid.commune.start', 'You kneel and listen to root, wind, and stone...');
    deps.say?.(message, 3);
    return { ok: true, channeling: true, durationS: DRUID_COMMUNE_CHANNEL_S, message };
  }

  /**
   * *Weather Harmony* (`1/day`, Rank III+ Druid). Softens harsh skies via `setWeatherKind`.
   * @param {{ nowMinutes?: number }} [opts]
   */
  function weatherHarmony(opts = {}) {
    if (!isWayActive('druid') || wayRank('druid') < 3) {
      const message = t('ways.druid.weather.lockedRank', 'Weather Harmony opens at Wyrd-Tender.');
      deps.say?.(message, 4);
      return { ok: false, reason: 'rank_locked', message };
    }
    if (deps.isOutdoors && !deps.isOutdoors()) {
      const message = t('ways.druid.weather.indoors', 'Weather Harmony can only be cast beneath the open sky.');
      deps.say?.(message, 4);
      return { ok: false, reason: 'indoors', message };
    }
    const nowMin = Number.isFinite(opts.nowMinutes) ? Number(opts.nowMinutes) : (Number(deps.nowMinutes?.()) || 0);
    if (nowMin - _lastWeatherHarmonyMin < DRUID_WEATHER_HARMONY_COOLDOWN_MIN) {
      const message = t('ways.druid.weather.cooldown', 'The skies may only be entreated once each day.');
      deps.say?.(message, 4);
      return { ok: false, reason: 'cooldown', message };
    }

    const curRaw = String(deps.weatherKind?.() ?? 'cloudy').toLowerCase();
    const nextWeather = WEATHER_SOFTEN_MAP[curRaw] ?? 'cloudy';
    _lastWeatherHarmonyMin = nowMin;
    deps.setWeatherKind?.(nextWeather);

    recordWayDeed('druid', { bucket: 'field', amount: 5, entity: deps.playerEntity?.() ?? null });
    shiftWayHarmony('druid', 4, { entity: deps.playerEntity?.() ?? null });
    const message = t('ways.druid.weather.cast', 'You offer a quiet prayer to Kynareth; the skies begin to soften.');
    deps.say?.(message, 4);
    return { ok: true, from: curRaw, to: nextWeather, message };
  }

  // ── Pause-Safe Per-Frame Tick ────────────────────────────────────────────

  /**
   * Pause-safe per-frame Druid host tick:
   * - KO auto-revert (with `4.0s` Feather-Fall if mid-air Bat)
   * - Giant Bat flight upkeep (`combat`/`light` FP or `classic` MP -> `flySink()`)
   * - Thorn Spriggan sunlit (or vampire moonlit) regen
   * - Commune 2s OOC channel progression
   * - Town `10s` guard warning (exempting Kynareth, Covens, City Defense)
   * - Prunes expired internal sense marks
   *
   * @param {number} dt
   * @param {{
   *   paused?: boolean,
   *   nowMs?: number,
   *   nowMinutes?: number,
   *   inCombat?: boolean,
   *   moving?: boolean,
   *   attacking?: boolean,
   *   hurt?: boolean,
   *   airborne?: boolean,
   *   warded?: boolean,
   * }} [frameCtx]
   */
  function tick(dt, frameCtx = {}) {
    if (!waysMasterOn() || frameCtx.paused || !(dt > 0)) return;
    const nowMs = Number.isFinite(frameCtx.nowMs) ? Number(frameCtx.nowMs) : Date.now();
    const nowMin = Number.isFinite(frameCtx.nowMinutes)
      ? Number(frameCtx.nowMinutes)
      : (Number(deps.nowMinutes?.()) || 0);

    _animClockS += dt;
    if (frameCtx.attacking) _attackAnimUntilS = Math.max(_attackAnimUntilS, _animClockS + 0.45);
    if (frameCtx.hurt) _hurtAnimUntilS = Math.max(_hurtAnimUntilS, _animClockS + 0.35);

    const ent = deps.playerEntity?.() ?? null;
    const formId = activeDruidFormId(ent);

    // 1. KO auto-revert (grants 4.0s Feather-Fall if airborne / Bat)
    if (formId && ent && Number.isFinite(ent.health) && ent.health <= 0) {
      onAutoRevertEvent('ko');
      return;
    }

    // 2. Giant Bat flight upkeep & feedback
    if (formId === 'bat') {
      const airborne = frameCtx.airborne ?? Boolean(deps.isAirborne?.());
      const warded = frameCtx.warded ?? Boolean(levitateWarded());
      const fl = stepDruidBatFlight(ent, dt, { paused: false, airborne, warded });
      if (warded && !_wasWarded) {
        deps.say?.(t('ways.druid.bat.warded', 'An arcane ward presses your wings down.'), 4);
      }
      _wasWarded = warded;
      if (fl.sinking && !warded && !_wasSinking) {
        deps.say?.(t('ways.druid.bat.winded', 'Your wings tire and lose lift—seek a perch!'), 4);
      }
      _wasSinking = Boolean(fl.sinking && !warded);
    } else {
      _wasSinking = false;
      _wasWarded = false;
    }

    // 3. Thorn Spriggan sunlit (or Vampire moonlit) regen
    if (formId === 'spriggan') {
      stepDruidSprigganRegen(ent, dt, {
        paused: false,
        isSunlit: Boolean(deps.isSunlit?.()),
        isNight: Boolean(deps.isNight?.()),
        isOutdoors: deps.isOutdoors ? Boolean(deps.isOutdoors()) : true,
      });
    }

    // 4. Commune with the Land 2s OOC channel
    if (_communeRemainingS > 0) {
      if (frameCtx.inCombat) {
        _communeRemainingS = 0;
        _communeOrigin = null;
        deps.say?.(t('ways.druid.commune.combat', 'You cannot commune with the land while blades are drawn.'), 3);
      } else {
        const curPos = deps.playerPos?.();
        if (_communeOrigin && isFiniteVec3(curPos)) {
          const moved = Math.hypot(curPos[0] - _communeOrigin[0], curPos[2] - _communeOrigin[2]);
          if (moved > 1.2) {
            _communeRemainingS = 0;
            _communeOrigin = null;
          }
        }
        if (_communeRemainingS > 0) {
          _communeRemainingS -= dt;
          if (_communeRemainingS <= 0) {
            completeCommune(nowMin, nowMs);
          }
        }
      }
    }

    // 5. Town 10s guard warning (exempts Kynareth temples, Covens, and active City Defense)
    const inRestrictedTown = Boolean(
      formId &&
        !deps.isOnline?.() &&
        deps.inTown?.() &&
        !deps.inKynarethOrCoven?.() &&
        !deps.inCityDefense?.(),
    );
    if (inRestrictedTown) {
      if (!_townWarned) {
        _townWarned = true;
        _townWarnS = 0;
        deps.say?.(
          t('ways.druid.town.warn', 'Townsfolk recoil from your wild shape—revert before the watch intervenes.'),
          5,
        );
      }
      _townWarnS += dt;
      if (_townWarnS >= DRUID_TOWN_WARN_S && !_townAlarmed) {
        _townAlarmed = true;
        deps.say?.(
          t('ways.druid.town.guard', 'The town watch moves to drive the wild beast from the streets!'),
          5,
        );
        const p = deps.playerPos?.();
        shiftWayHarmony('druid', -6, { entity: deps.playerEntity?.() ?? null });
        deps.onTownAlarm?.({ formId, pos: isFiniteVec3(p) ? [p[0], p[1], p[2]] : null });
      }
    } else {
      _townWarnS = 0;
      _townWarned = false;
      _townAlarmed = false;
    }

    // 6. Prune expired internal sense marks
    for (let i = _internalSenseMarks.length - 1; i >= 0; i--) {
      if (nowMs >= _internalSenseMarks[i].expiresAtMs) _internalSenseMarks.splice(i, 1);
    }
  }

  // ── 2D MobileUnit Animated Billboard Seam ────────────────────────────────

  /**
   * Renders the 8-angle animated 2D mob billboard (`257`/`258`/`259`/`1612`) when
   * 3D MW is OFF, Bloodmoon is absent, or in Giant Bat form.
   * Uses strict `Number.isFinite()` WebGL anti-NaN guards.
   *
   * @param {any} [rendererArg]
   * @param {{ feet?: ArrayLike<number>, yaw?: number, eye?: ArrayLike<number>, camRight?: ArrayLike<number>, camUp?: ArrayLike<number>, moving?: boolean, attacking?: boolean, hurt?: boolean }} [ctx]
   * @returns {boolean}
   */
  function draw2dBody(rendererArg = null, ctx = {}) {
    const ent = deps.playerEntity?.() ?? null;
    const formId = activeDruidFormId(ent);
    const def = druidFormDef(formId);
    if (!def) {
      _last2dPose = null;
      return false;
    }
    // If 3D MW creature body is actively drawable and 3P MW is ON, mwViewDrawBody owns the draw.
    const arm = resolveFpArm();
    const creature3dReady = typeof arm?.thirdCreatureDrawable === 'function'
      ? arm.thirdCreatureDrawable()
      : Boolean(arm?.thirdCreatureActive?.());
    if (def.mwIds && is3dCreatureEnabled() && creature3dReady) {
      _last2dPose = null;
      return false;
    }

    const renderer = rendererArg ?? deps.renderer?.() ?? null;
    const feet = ctx?.feet ?? deps.playerPos?.();
    const eye = ctx?.eye ?? deps.cameraPos?.() ?? feet;
    const yaw = Number.isFinite(ctx?.yaw) ? Number(ctx.yaw) : Number(deps.playerYaw?.() ?? 0);
    if (!isFiniteVec3(feet) || !isFiniteVec3(eye) || !Number.isFinite(yaw)) return false;

    if (ctx?.attacking && !_wasAttacking) {
      noteAttack(0.45);
    }
    _wasAttacking = Boolean(ctx?.attacking);

    const state =
      ctx?.attacking || _animClockS < _attackAnimUntilS
        ? 'attack'
        : ctx?.hurt || _animClockS < _hurtAnimUntilS
          ? 'hurt'
          : ctx?.moving || def.canFly
            ? 'move'
            : 'idle';

    const loaded = ensure2dTextureLoaded(def);
    const hasIdle = def.id !== 'bat' && (Number(loaded?.tex?.getRecordCount?.() ?? 20) >= 20);
    const anims = stateAnims(state, def.mobileType, hasIdle) ?? stateAnims('move', def.mobileType, hasIdle);
    const orientation = druidBillboardOrientation(yaw, feet, eye);
    const row = anims?.[orientation] ?? { record: 0, fps: def.flyAnimSpeed, flip: false };
    const fps = def.canFly && (state === 'move' || state === 'idle') ? FLY_ANIM_SPEED : (row.fps || 6);

    const archive = loaded?.archive ?? def.tex2d;
    const frameCount = Math.max(1, Number(loaded?.tex?.getFrameCount?.(row.record)) || 4);
    let frame = Math.floor(_animClockS * fps) % frameCount;
    let scale = Number.isFinite(def.scale) && def.scale > 0 ? def.scale : 1;
    if (state === 'attack') {
      const atkElapsed = Math.max(0, _animClockS - _attackStartClockS);
      frame = Math.min(frameCount - 1, Math.floor(atkElapsed * (row.fps || 10)));
      scale *= 1 + 0.14 * Math.sin(Math.min(1, atkElapsed / 0.42) * Math.PI);
    }

    _last2dPose = {
      archive,
      record: row.record,
      frame,
      flip: Boolean(row.flip),
      orientation,
      state,
      scale,
    };

    if (!renderer) return false;

    // 1. Canonical WebGL2 billboard batch seam (mirrors sigilBrokerPool.js / exteriorFoes.js).
    // NEVER hijack renderer.queueCharacterSprite on the real WebGL2 renderer: queueCharacterSprite
    // is exclusively for 3D Morrowind offscreen-rendered character sprites ({ mesh, model, pw, ph, quad }).
    if (loaded?.tex && typeof renderer.createBillboardBatch === 'function') {
      const rkey = `${row.record}#${frame}`;
      const texKey = `${archive}_${rkey}`;
      if (!renderer.textures?.has?.(texKey)) {
        deps.uploadRecordFrame?.(archive, row.record, frame);
      }
      const sz = mobileBillboardSize(loaded.tex, row.record);
      const w = Number.isFinite(sz?.w) && sz.w > 0 ? sz.w * scale : 1.2;
      const h = Number.isFinite(sz?.h) && sz.h > 0 ? sz.h * scale : 1.4;
      if (!_billboardBatch || _billboardArchive !== archive) {
        _billboardBatch = renderer.createBillboardBatch(archive, rkey, { w, h }, [[0, 0, 0]]);
        _billboardArchive = archive;
        if (_billboardBatch) {
          _billboardBatch.origin = [0, 0, 0];
          _billboardBatch.size = { w, h };
        }
      }
      if (_billboardBatch) {
        _billboardBatch.record = rkey;
        _billboardBatch.castOnly = false;
        _billboardBatch.size.w = row.flip ? -w : w;
        _billboardBatch.size.h = h;
        if (_billboardBatch.bounds) _billboardBatch.bounds[3] = Math.hypot(w, h) * 0.5;
        _billboardBatch.origin[0] = feet[0];
        _billboardBatch.origin[1] = feet[1];
        _billboardBatch.origin[2] = feet[2];
        if (typeof renderer.drawBillboards === 'function') {
          let rx = Math.cos(yaw);
          let rz = -Math.sin(yaw);
          if (isFiniteVec3(ctx?.camRight)) {
            rx = ctx.camRight[0];
            rz = ctx.camRight[2];
          } else {
            const dx = feet[0] - eye[0];
            const dz = feet[2] - eye[2];
            const len = Math.hypot(dx, dz);
            if (len > 1e-4) {
              rx = dz / len;
              rz = -dx / len;
            }
          }
          _bbCamRight[0] = Number.isFinite(rx) ? rx : 1;
          _bbCamRight[1] = 0;
          _bbCamRight[2] = Number.isFinite(rz) ? rz : 0;
          if (isFiniteVec3(ctx?.camUp)) {
            _bbCamUp[0] = ctx.camUp[0];
            _bbCamUp[1] = ctx.camUp[1];
            _bbCamUp[2] = ctx.camUp[2];
          } else {
            _bbCamUp[0] = 0;
            _bbCamUp[1] = 1;
            _bbCamUp[2] = 0;
          }
          renderer.drawBillboards([_billboardBatch], _bbCamRight, _bbCamUp);
        }
        return true;
      }
    }

    // 2. Fallback ONLY for headless mock renderers that omit createBillboardBatch
    if (typeof renderer.createBillboardBatch !== 'function' && typeof renderer.queueCharacterSprite === 'function') {
      const sz = loaded?.tex ? mobileBillboardSize(loaded.tex, row.record) : { w: 1.2 * scale, h: 1.4 * scale };
      const w = Number.isFinite(sz?.w) && sz.w > 0 ? sz.w * scale : 1.2;
      const h = Number.isFinite(sz?.h) && sz.h > 0 ? sz.h * scale : 1.4;
      renderer.queueCharacterSprite({
        archive,
        record: row.record,
        frame,
        flip: Boolean(row.flip),
        pos: [feet[0], feet[1], feet[2]],
        w: row.flip ? -w : w,
        h,
        yaw,
      });
      return true;
    }

    return false;
  }

  // ── Compass Sense Pool (`_druidSensePool`) & Floating-Origin / Reset ─────

  /**
   * Registers/clears external sense marks (e.g. `herbHost` Botanical Sight or
   * `druidNatureHost` disturbance beacons) routed into isolated `_druidSensePool`.
   * @param {string} sourceKey
   * @param {ReadonlyArray<any> | null | undefined} marks
   */
  function setExternalSenseMarks(sourceKey, marks) {
    const key = String(sourceKey ?? '');
    if (!key) return;
    if (!Array.isArray(marks) || marks.length === 0) {
      _externalSenseMarks.delete(key);
      return;
    }
    const clean = [];
    for (let i = 0; i < marks.length; i++) {
      const m = marks[i];
      if (!m || !isFiniteVec3(m.at)) continue;
      clean.push({
        mark: m.mark ?? m.profession ?? 'way_druid',
        at: [m.at[0], m.at[1], m.at[2]],
        reach: Number.isFinite(m.reach) && m.reach > 0 ? m.reach : 45,
        expiresAtMs: Number.isFinite(m.expiresAtMs) ? m.expiresAtMs : Infinity,
      });
    }
    if (clean.length > 0) _externalSenseMarks.set(key, clean);
    else _externalSenseMarks.delete(key);
  }

  /**
   * Returns zero-GC compass points for the isolated `_druidSensePool` (cap `6`).
   * @param {ArrayLike<number> | null} [feet]
   */
  function compassSensePoints(feet = deps.playerPos?.(), nowMs = Date.now()) {
    _senseScratch.length = 0;
    if (!waysMasterOn() || !isFiniteVec3(feet)) return null;

    for (let i = 0; i < _internalSenseMarks.length; i++) {
      const m = _internalSenseMarks[i];
      if (nowMs >= m.expiresAtMs || !isFiniteVec3(m.at)) continue;
      const d = Math.hypot(m.at[0] - feet[0], m.at[2] - feet[2]);
      _senseScratch.push({ mark: m.mark, at: m.at, d, reach: m.reach });
    }
    for (const list of _externalSenseMarks.values()) {
      for (let i = 0; i < list.length; i++) {
        const m = list[i];
        if ((m.expiresAtMs != null && nowMs >= m.expiresAtMs) || !isFiniteVec3(m.at)) continue;
        const d = Math.hypot(m.at[0] - feet[0], m.at[2] - feet[2]);
        _senseScratch.push({ mark: m.mark ?? 'way_druid', at: m.at, d, reach: m.reach ?? 45 });
      }
    }
    if (_senseScratch.length === 0) return null;
    _senseScratch.sort((a, b) => a.d - b.d);
    return druidSenseCompassPoints(_senseScratch);
  }

  /** Shifts all live Druid sense positions & commune origin on floating-origin recenter. */
  function offsetAll(offset) {
    if (!isFiniteVec3(offset)) return 0;
    let moved = 0;
    for (const m of _internalSenseMarks) {
      m.at[0] += offset[0];
      m.at[1] += offset[1];
      m.at[2] += offset[2];
      moved++;
    }
    for (const list of _externalSenseMarks.values()) {
      for (const m of list) {
        m.at[0] += offset[0];
        m.at[1] += offset[1];
        m.at[2] += offset[2];
        moved++;
      }
    }
    if (_communeOrigin) {
      _communeOrigin[0] += offset[0];
      _communeOrigin[1] += offset[1];
      _communeOrigin[2] += offset[2];
    }
    return moved;
  }

  /**
   * #10a: Checks whether a freshly loaded player starts airborne (`!grounded && heightAboveGround > 1.5m`)
   * and arms `4.0s` Feather-Fall grace so mid-air Bat save-loads never drop the player to fall death.
   */
  function checkAirborneLoadSafety(ctx = {}) {
    const armed = armAirborneLoadFeatherSafety(ctx);
    if (armed && !ctx.silent) {
      deps.say?.(t('ways.druid.bat.featherGrace', 'A draft of forest wind cushions your descent.'), 4);
    }
    return armed;
  }

  /** Clears all transient form/channel/sense state on QuickLoad or scene transition. */
  function onSceneReset(opts = {}) {
    const ent = deps.playerEntity?.() ?? null;
    const curForm = activeDruidFormId(ent);
    if (curForm) {
      revertDruidForm(ent, {
        airborne: curForm === 'bat',
        silent: true,
        clearFeather: opts.clearFeather === true || (curForm !== 'bat' && opts.preserveFeather !== true),
        reason: 'scene_reset',
      });
    }
    sync3dCreatureBody(null);
    _communeRemainingS = 0;
    _communeOrigin = null;
    _townWarnS = 0;
    _townWarned = false;
    _townAlarmed = false;
    _wasSinking = false;
    _wasWarded = false;
    _internalSenseMarks.length = 0;
    _externalSenseMarks.clear();
    _senseScratch.length = 0;
    _last2dPose = null;
  }

  function drawSacredGrove(rendererArg = null, ctx = {}) {
    const pos = activeSacredGrovePos();
    if (!pos || !isFiniteVec3(pos)) return false;
    if (deps.isOutdoors && !deps.isOutdoors()) return false;
    const renderer = rendererArg ?? deps.renderer?.() ?? null;
    if (!renderer) return false;
    const eye = ctx?.eye ?? deps.cameraPos?.() ?? deps.playerPos?.();
    if (isFiniteVec3(eye) && Math.hypot(pos[0] - eye[0], pos[2] - eye[2]) > 120) return false;

    let drew = false;
    // 1. Stone shrine pedestal (classic model 74082)
    if (!_grovePedestalGpu && !_grovePedestalLoading && typeof deps.getGpuMesh === 'function') {
      _grovePedestalLoading = true;
      Promise.resolve(deps.getGpuMesh(GROVE_PEDESTAL_MODEL_ID)).then((g) => {
        if (g) _grovePedestalGpu = g;
      }, () => {});
    }
    if (_grovePedestalGpu && typeof renderer.drawMesh === 'function') {
      _groveMat[12] = pos[0];
      _groveMat[13] = pos[1];
      _groveMat[14] = pos[2];
      renderer.drawMesh(_grovePedestalGpu, _groveMat);
      drew = true;
    }

    // 2. Kynareth Nature Shrine flat (TEXTURE.097 rec 13) perched atop pedestal
    if (!_groveShrineTex && !_groveShrineLoading && typeof deps.getTexture === 'function') {
      _groveShrineLoading = true;
      Promise.resolve(deps.getTexture(GROVE_SHRINE_ARCHIVE)).then((tex) => {
        if (tex) _groveShrineTex = tex;
      }, () => {});
    }
    if (_groveShrineTex && typeof renderer.createBillboardBatch === 'function' && typeof renderer.drawBillboards === 'function') {
      const rkey = `${GROVE_SHRINE_RECORD}#0`;
      const texKey = `${GROVE_SHRINE_ARCHIVE}_${rkey}`;
      if (!renderer.textures?.has?.(texKey)) {
        deps.uploadRecordFrame?.(GROVE_SHRINE_ARCHIVE, GROVE_SHRINE_RECORD, 0);
      }
      if (!_groveShrineBatch) {
        _groveShrineBatch = renderer.createBillboardBatch(GROVE_SHRINE_ARCHIVE, rkey, { w: 1.4, h: 2.2 }, [[0, 0, 0]]);
        if (_groveShrineBatch) {
          _groveShrineBatch.origin = [0, 0, 0];
          _groveShrineBatch.size = { w: 1.4, h: 2.2 };
        }
      }
      if (_groveShrineBatch) {
        _groveShrineBatch.record = rkey;
        _groveShrineBatch.castOnly = false;
        _groveShrineBatch.origin[0] = pos[0];
        _groveShrineBatch.origin[1] = pos[1] + 0.85;
        _groveShrineBatch.origin[2] = pos[2];
        if (isFiniteVec3(eye)) {
          const dx = pos[0] - eye[0];
          const dz = pos[2] - eye[2];
          const len = Math.hypot(dx, dz);
          if (len > 1e-4) {
            _groveCamRight[0] = dz / len;
            _groveCamRight[2] = -dx / len;
          } else {
            _groveCamRight[0] = 1;
            _groveCamRight[2] = 0;
          }
        } else {
          _groveCamRight[0] = 1;
          _groveCamRight[2] = 0;
        }
        renderer.drawBillboards([_groveShrineBatch], _groveCamRight, _groveCamUp);
        drew = true;
      }
    }
    return drew;
  }

  function dispose() {
    registerPlayerSwingListener(_swingListenerKey, null);
    onSceneReset();
    _billboardBatch = null;
    _billboardArchive = -1;
    _groveShrineBatch = null;
    _grovePedestalGpu = null;
    _groveShrineTex = null;
    _grovePedestalLoading = false;
    _groveShrineLoading = false;
    _texCache.clear();
    _texLoading.clear();
  }

  return {
    shiftForm,
    revertForm,
    triggerSonar,
    triggerPackHowl,
    triggerBearRoar,
    triggerFormAbility,
    communeWithLand,
    weatherHarmony,
    onAutoRevertEvent,
    checkAirborneLoadSafety,
    noteAttack,
    tick,
    draw2dBody,
    drawSacredGrove,
    compassSensePoints,
    setExternalSenseMarks,
    offsetAll,
    onSceneReset,
    dispose,
    get last2dPose() {
      return _last2dPose;
    },
    get isCommuning() {
      return _communeRemainingS > 0;
    },
    get townWarnSeconds() {
      return _townWarnS;
    },
  };
}
