// @ts-check
// ═══════════════════════════════════════════════════════════════════
// WAYS OF TAMRIEL — UNIFIED WORLD HOST FACADE (W1 + W2)
//
// Single facade wired into src/scenes/world.js via thin hooks:
//   1. Lazy createWaysHost(deps) — ZERO eager boot-getter TDZ reads!
//   2. waysHost.tick(dt, frameCtx) — pause-safe tracking, traps & flares
//   3. waysHost.filterOverworldMarks(marks) + waysHost.isBandRevealed(distM, chasing)
//   4. waysHost.drawDecals() (strictly BEFORE setFlatWind) + waysHost.drawSenseGlow()
//   5. waysHost.offsetAll(offset) + waysHost.onSceneReset()
//
// Co-op readiness classification (online === true):
//   - client-local: progression, folds, UI Growth -> Ways, HUD chips, primers, arrows
//   - Co-op Ready (0 traffic): deterministic wanderTrail & Overworld Tracks & Fog
//   - disabled in co-op (!online) until Co-op v0.1 relay sync: W2 3D traps &
//     unalerted stalked band spawns; W3 shapeshift, wildBondAshore, Nature Defense.
// ═══════════════════════════════════════════════════════════════════

import { wanderTrail } from '../../systems/travel/travelBands.js';
import { computeEntityMods } from '../../systems/entityMods.js';
import { registerPlayerRestoreHook } from '../../systems/save/save.js';
import { t } from '../../systems/textManager.js';
import { trackCompassPoints } from '../../ui/nodeMarks.js';
import {
  waysMasterOn,
  handleWaysOffCleanup,
  initWaysStore,
  addWaysChangeListener,
} from '../../systems/ways/waysStore.js';
import {
  setWaysLogSink,
  setWaysRefreshSink,
  registerWayHudChipProvider,
  recordWayDeed,
} from '../../systems/ways/waysCore.js';
import '../../systems/ways/waysFolds.js';
import '../../systems/ways/wayPrimers.js';
import {
  filterOverworldMarks as filterOwMarks,
  isBandSpriteRevealed,
  getActiveQuarry,
  ensureRangerInnateAbilities,
} from '../../systems/ways/rangerTracking.js';
import {
  cycleSelectedArrow,
  tickAetherFlares,
  offsetAetherFlares,
  clearAetherFlares,
  ensureWaysItemArchiveTextures,
} from '../../systems/ways/rangerArrows.js';
import { resetBowCadence } from '../../systems/ways/rangerBow.js';
import {
  stepTrapArming,
  cancelTrapArming,
  isTrapArming,
} from '../../systems/ways/rangerTraps.js';
import { createTrackingHost } from './trackingHost.js';
import { createRangerTrapHost } from './rangerTrapHost.js';

let _restoreHookRegistered = false;

/**
 * Creates the unified Ways of Tamriel world host facade.
 * IMPORTANT: Never read any `deps` getter synchronously here (avoids HOST-SPLIT TDZ!).
 * @param {{
 *   renderer?: () => any,
 *   collider?: () => any,
 *   mode?: () => string,
 *   playerEntity?: () => any,
 *   playerPos?: () => ArrayLike<number>|null,
 *   playerEye?: () => ArrayLike<number>|null,
 *   playerFwd?: () => ArrayLike<number>|null,
 *   isNight?: () => boolean,
 *   isCrouching?: () => boolean,
 *   isInfoMode?: () => boolean,
 *   foes?: () => Iterable<any>,
 *   bandOk?: (x: number, z: number) => boolean,
 *   bandNowMs?: () => number,
 *   travelViewBands?: () => Iterable<any>,
 *   tvScenePos?: (band: any, x: number, z: number, lift?: number) => number[]|null,
 *   bandMake?: (band: any) => any,
 *   alertedCampKeys?: () => Set<string>|null,
 *   builtPixels?: () => Map<string, any>|null,
 *   pixelTranslation?: (px: number, py: number, out?: number[]) => ArrayLike<number>,
 *   hitEffects?: () => any,
 *   impactFx?: () => any,
 *   isShotMode?: () => boolean,
 *   inTown?: () => boolean,
 *   witnesses?: () => Iterable<any>,
 *   automapRec?: () => any,
 *   onBandStalked?: (band: any, pos: number[]) => boolean,
 *   dealDamage?: (foe: any, dmg: number, opts?: any) => void,
 *   onTrapCrime?: (victim: any, trap: any) => void,
 *   removeLight?: (lightObj: any) => void,
 *   say?: (msg: string, seconds?: number) => void,
 *   surfacePlayer?: () => void,
 *   isOnline?: () => boolean,
 * }} [deps]
 */
export function createWaysHost(deps = {}) {
  initWaysStore();
  if (!_restoreHookRegistered) {
    _restoreHookRegistered = true;
    registerPlayerRestoreHook(() => {
      handleWaysOffCleanup('restore');
    });
  }

  // Zero-GC scratch pools for Overworld wanderTrail projection
  /** @type {Array<{ x: number, z: number, heading: number, age01: number }>} */
  const _nativeTrailBuf = [];
  /** @type {Map<string, Array<{ at: number[], age01: number, heading: number }>>} */
  const _sceneTrailCache = new Map();
  let _cachedTrailMsBucket = -1;
  /** @type {Map<string, any>} */
  const _bandById = new Map();

  // Sub-hosts (strictly lazy — zero synchronous deps getter reads at creation!)
  const trackingHost = createTrackingHost({
    renderer: deps.renderer,
    collider: deps.collider,
    mode: deps.mode,
    playerEntity: deps.playerEntity,
    playerPos: deps.playerPos,
    playerEye: deps.playerEye,
    playerFwd: deps.playerFwd,
    isCrouching: deps.isCrouching,
    isInfoMode: deps.isInfoMode,
    foes: deps.foes,
    travelViewBands: deps.travelViewBands,
    bandOk: deps.bandOk,
    bandNowMs: deps.bandNowMs,
    tvScenePos: deps.tvScenePos,
    bandMake: deps.bandMake,
    builtPixels: deps.builtPixels,
    pixelTranslation: deps.pixelTranslation,
    automapRec: deps.automapRec,
    say: deps.say,
    onBandStalked: (band, pos) => {
      if (deps.isOnline?.()) return false;
      return Boolean(deps.onBandStalked?.(band, pos));
    },
  });

  const trapHost = createRangerTrapHost({
    hitEffects: deps.hitEffects,
    impactFx: deps.impactFx,
    playerEntity: deps.playerEntity,
    playerPos: deps.playerPos,
    isOnline: deps.isOnline,
    isShotMode: deps.isShotMode,
    inTown: deps.inTown,
    witnesses: deps.witnesses,
    say: deps.say,
    dealDamage: deps.dealDamage,
    onTrapCrime: deps.onTrapCrime,
    onDeed: (bucket, amount) => {
      recordWayDeed('ranger', { bucket, amount, entity: deps.playerEntity?.() });
    },
  });

  // Hook Chronicle/HUD log sink and entity mod refresh sink lazily
  setWaysLogSink((msg) => {
    if (msg) deps.say?.(msg);
  });
  setWaysRefreshSink((entity) => {
    const ent = entity ?? deps.playerEntity?.();
    if (ent) {
      ensureRangerInnateAbilities(ent);
      computeEntityMods(ent);
    }
    deps.surfacePlayer?.();
  });

  const _unsubStore = addWaysChangeListener(() => {
    const ent = deps.playerEntity?.();
    if (ent) ensureRangerInnateAbilities(ent);
  });

  // Register active-only Quarry HUD chip (returns [] when no quarry is active -> 0 idle chips)
  registerWayHudChipProvider('ways:quarry', (_entity, _nowMin) => {
    const q = getActiveQuarry();
    if (!q) return [];
    const secsLeft = Math.max(0, Math.ceil((q.expiresAtMs - Date.now()) / 1000));
    return [
      {
        key: 'ways:quarry',
        id: 'ways:quarry',
        kind: 'buff',
        name: q.label || t('ways.hud.quarry', 'Quarry'),
        glyph: 'way_quarry',
        foot: secsLeft > 0 ? `${secsLeft}s` : null,
        blink: secsLeft > 0 && secsLeft <= 10,
        meta: t('ways.hud.quarry', 'Quarry'),
        lines: [q.label || t('ways.hud.quarry', 'Quarry')],
      },
    ];
  });

  /**
   * Projects deterministic `wanderTrail` breadcrumbs for a roaming band into scene space.
   * Re-evaluated at ~2s buckets so Overworld frames stay zero-GC.
   * @param {string} bandId
   */
  function bandTrailPoints(bandId) {
    const band = _bandById.get(bandId);
    if (!band || typeof deps.bandOk !== 'function' || typeof deps.tvScenePos !== 'function') {
      return null;
    }
    const nowMs = deps.bandNowMs?.() ?? Date.now();
    const bucket = Math.floor(nowMs / 2000);
    if (bucket !== _cachedTrailMsBucket) {
      _sceneTrailCache.clear();
      _cachedTrailMsBucket = bucket;
    }
    if (_sceneTrailCache.has(bandId)) {
      return _sceneTrailCache.get(bandId) ?? null;
    }

    wanderTrail(band, nowMs, deps.bandOk, _nativeTrailBuf, 300_000);
    if (_nativeTrailBuf.length === 0) {
      _sceneTrailCache.set(bandId, []);
      return null;
    }
    const pts = [];
    for (let i = 0; i < _nativeTrailBuf.length; i++) {
      const s = _nativeTrailBuf[i];
      const at = deps.tvScenePos(band, s.x, s.z, 2);
      if (at && Number.isFinite(at[0]) && Number.isFinite(at[2])) {
        pts.push({ at: [at[0], at[1], at[2]], age01: s.age01, heading: s.heading });
      }
    }
    _sceneTrailCache.set(bandId, pts);
    return pts;
  }

  /** Cycles active carried arrow type (`CycleArrow` action / HUD arrow click). */
  function cycleArrow(dir = 1) {
    const ent = deps.playerEntity?.();
    if (!ent) return null;
    ensureWaysItemArchiveTextures();
    const res = cycleSelectedArrow(ent, dir);
    if (res?.message) deps.say?.(res.message, 4);
    deps.surfacePlayer?.();
    return res;
  }

  /** Tries reclaiming an owned trap under crosshair, or 1-tap examining/locking a track/quarry. */
  function tryReclaimOrExamine(eye = deps.playerEye?.() ?? deps.playerPos?.(), fwd = deps.playerFwd?.(), opts = {}) {
    if (!waysMasterOn() || !eye || !fwd) return false;
    const ent = deps.playerEntity?.();
    const trap = trapHost.nearestOwnedTrap(eye, fwd);
    if (trap && ent) {
      const reclaimed = trapHost.reclaimTrap(trap, ent);
      if (reclaimed) {
        deps.surfacePlayer?.();
        return true;
      }
    }
    const lock = trackingHost.examineOrLock({
      eye,
      fwd,
      allowDirectSight: opts.allowDirectSight ?? Boolean(deps.isInfoMode?.()),
    });
    return Boolean(lock?.locked);
  }

  /** Pause-safe per-frame tick (tracking, field traps, arming progress, and aether flares). */
  function tick(dt, frameCtx = {}) {
    if (!waysMasterOn() || frameCtx.paused || !(dt > 0)) return;
    getActiveQuarry();
    const foes = deps.foes?.() ?? [];
    const pPos = deps.playerPos?.() ?? null;

    trackingHost.tick(dt, frameCtx);

    if (isTrapArming()) {
      const armRes = stepTrapArming(dt, {
        paused: Boolean(frameCtx.paused),
        staggered: Boolean(frameCtx.interrupted),
        say: deps.say,
      });
      if (armRes?.completed && armRes.def && pPos) {
        trapHost.deployTrap(armRes.def, [pPos[0], pPos[1], pPos[2]], {
          entity: deps.playerEntity?.(),
          item: armRes.trapItem,
        });
        deps.surfacePlayer?.();
      }
    }

    trapHost.tick(dt, { foes, playerPos: pPos, paused: frameCtx.paused });
    tickAetherFlares(dt, { foes, removeLight: deps.removeLight });
  }

  /**
   * Wraps `travelViewMarks()` output for Overworld Tracks & Fog.
   * Preserves Frontier v2 peaceful roadside posts & spotted strongholds unconditionally.
   * @param {Array<any>} marks
   */
  function filterOverworldMarks(marks) {
    if (!Array.isArray(marks) || marks.length === 0) return marks;
    _bandById.clear();
    const bands = deps.travelViewBands?.();
    if (bands) {
      for (const b of bands) {
        if (b?.id) _bandById.set(b.id, b);
      }
    }
    return filterOwMarks(marks, {
      playerPos: deps.playerPos?.() ?? null,
      night: Boolean(deps.isNight?.()),
      bandTrailPoints,
      alertedCamps: deps.alertedCampKeys?.() ?? null,
    });
  }

  /** Reveal gate for Overworld 3D band sprites (`tvBandSpritesStep`). */
  function isBandRevealed(distM, chasing = false) {
    return isBandSpriteRevealed(distM, {
      chasing,
      night: Boolean(deps.isNight?.()),
    });
  }

  /** Zero-GC Ranger tracking compass points (`trackCompassPoints`, cap 6). */
  function compassTrackPoints(feet = deps.playerPos?.()) {
    return trackCompassPoints(trackingHost.compassMarks(feet));
  }

  /** Draws 3D track & blaze decals (strictly BEFORE `setFlatWind()` — WIND3 pin!). */
  function drawDecals() {
    return trackingHost.drawDecals();
  }

  /** Draws the single shared lazy `waySenseGlow` pass (W2 Ranger + W3 Druid; `0` draws when idle). */
  function drawSenseGlow() {
    return trackingHost.drawSenseGlow();
  }

  /** Floating-origin shift (called beside `bloodMarks.shift(r.offset)` in `world.js`). */
  function offsetAll(offset) {
    if (!offset) return;
    _sceneTrailCache.clear();
    _cachedTrailMsBucket = -1;
    trackingHost.offsetAll(offset);
    trapHost.offsetAll(offset);
    offsetAetherFlares(offset);
  }

  /** Clears transient Ways runtime state on scene change / QuickLoad / teleport (Frontier v2 safe). */
  function onSceneReset() {
    _sceneTrailCache.clear();
    _bandById.clear();
    _cachedTrailMsBucket = -1;
    trackingHost.onSceneReset();
    trapHost.clear();
    clearAetherFlares();
    resetBowCadence();
    cancelTrapArming();
    handleWaysOffCleanup('scene');
  }

  function dispose() {
    onSceneReset();
    _unsubStore();
    trackingHost.dispose();
    trapHost.dispose();
    registerWayHudChipProvider('ways:quarry', null);
    setWaysLogSink(null);
    setWaysRefreshSink(null);
  }

  return {
    trackingHost,
    trapHost,
    tick,
    cycleArrow,
    tryReclaimOrExamine,
    blazeTrail: (opts) => trackingHost.blazeTrail(opts),
    examineOrLock: (opts) => trackingHost.examineOrLock(opts),
    listenAtDoor: (opts) => trackingHost.listenAtDoor(opts),
    checkColdDraft: (opts) => trackingHost.checkColdDraft(opts),
    onAerialSonarPulse: (pos, rangeM, opts) => trackingHost.onAerialSonarPulse(pos, rangeM, opts),
    checkArrowHitsTrap: (a, b, opts) => trapHost.checkArrowHitsTrap(a, b, opts),
    getWaySenseGlow: () => trackingHost.getWaySenseGlow(),
    setSenseCards: (k, c) => trackingHost.setSenseCards(k, c),
    clearSenseCards: (k) => trackingHost.clearSenseCards(k),
    filterOverworldMarks,
    isBandRevealed,
    compassTrackPoints,
    drawDecals,
    drawSenseGlow,
    offsetAll,
    onSceneReset,
    dispose,
  };
}
