// @ts-check
// ═══════════════════════════════════════════════════════════════════
// WAYS OF TAMRIEL — UNIFIED WORLD HOST FACADE (W1)
//
// Single facade wired into src/scenes/world.js via 5 thin hooks (~25 LOC):
//   1. Lazy createWaysHost(deps) — ZERO eager boot-getter TDZ reads!
//   2. waysHost.tick(dt, frameCtx) — pause-safe runtime updates
//   3. waysHost.filterOverworldMarks(marks) + waysHost.isBandRevealed(distM, chasing)
//   4. waysHost.drawDecals() (W2-ready stub, before setFlatWind)
//   5. waysHost.offsetAll(offset) + waysHost.onSceneReset()
//
// Co-op readiness classification (online === true):
//   - client-local: progression, folds, UI Growth -> Ways, HUD chips, primers
//   - Co-op Ready (0 traffic): deterministic wanderTrail & Overworld Tracks & Fog
//   - disabled in co-op (!online) until Co-op v0.1 relay sync: W2/W3 3D traps,
//     shapeshift forms, wildBondAshore, and Nature Defense encounters.
// ═══════════════════════════════════════════════════════════════════

import { wanderTrail } from '../../systems/travel/travelBands.js';
import { computeEntityMods } from '../../systems/entityMods.js';
import { registerPlayerRestoreHook } from '../../systems/save/save.js';
import { t } from '../../systems/textManager.js';
import {
  waysMasterOn,
  handleWaysOffCleanup,
  initWaysStore,
} from '../../systems/ways/waysStore.js';
import {
  setWaysLogSink,
  setWaysRefreshSink,
  registerWayHudChipProvider,
} from '../../systems/ways/waysCore.js';
import '../../systems/ways/waysFolds.js';
import '../../systems/ways/wayPrimers.js';
import {
  filterOverworldMarks as filterOwMarks,
  isBandSpriteRevealed,
  getActiveQuarry,
} from '../../systems/ways/rangerTracking.js';

/**
 * Creates the unified Ways of Tamriel world host facade.
 * IMPORTANT: Never read any `deps` getter synchronously here (avoids HOST-SPLIT TDZ!).
 * @param {{
 *   playerEntity?: () => any,
 *   playerPos?: () => ArrayLike<number>|null,
 *   isNight?: () => boolean,
 *   bandOk?: (x: number, z: number) => boolean,
 *   bandNowMs?: () => number,
 *   travelViewBands?: () => Iterable<any>,
 *   tvScenePos?: (band: any, x: number, z: number, lift?: number) => number[]|null,
 *   alertedCampKeys?: () => Set<string>|null,
 *   say?: (msg: string) => void,
 *   surfacePlayer?: () => void,
 *   isOnline?: () => boolean,
 * }} [deps]
 */
let _restoreHookRegistered = false;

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

  // Hook Chronicle/HUD log sink and entity mod refresh sink lazily
  setWaysLogSink((msg) => {
    if (msg) deps.say?.(msg);
  });
  setWaysRefreshSink((entity) => {
    const ent = entity ?? deps.playerEntity?.();
    if (ent) computeEntityMods(ent);
    deps.surfacePlayer?.();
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

  /**
   * Pause-safe per-frame tick.
   * @param {number} dt
   * @param {{ paused?: boolean }} [frameCtx]
   */
  function tick(dt, frameCtx = {}) {
    if (!waysMasterOn() || frameCtx.paused || !(dt > 0)) return;
    // Touch getActiveQuarry() lazily to expire stale quarry marks on clock tick
    getActiveQuarry();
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

  /**
   * Reveal gate for Overworld 3D band sprites (`tvBandSpritesStep`).
   * @param {number} distM
   * @param {boolean} [chasing]
   */
  function isBandRevealed(distM, chasing = false) {
    return isBandSpriteRevealed(distM, {
      chasing,
      night: Boolean(deps.isNight?.()),
    });
  }

  /** W2-ready decal draw hook (called beside `bloodMarks.draw()` strictly BEFORE `setFlatWind()`). */
  function drawDecals() {
    // W2 attaches 3D ground track decals & dungeon trail blazes here
  }

  /** W2-ready floating-origin offset hook (called beside `bloodMarks.shift(r.offset)`). */
  function offsetAll(offset) {
    if (!offset) return;
    _sceneTrailCache.clear();
    _cachedTrailMsBucket = -1;
  }

  /** Clears transient Ways runtime state on scene change / QuickLoad / teleport (Frontier v2 safe). */
  function onSceneReset() {
    _sceneTrailCache.clear();
    _bandById.clear();
    _cachedTrailMsBucket = -1;
    handleWaysOffCleanup('scene');
  }

  function dispose() {
    onSceneReset();
    registerWayHudChipProvider('ways:quarry', null);
    setWaysLogSink(null);
    setWaysRefreshSink(null);
  }

  return {
    tick,
    filterOverworldMarks,
    isBandRevealed,
    drawDecals,
    offsetAll,
    onSceneReset,
    dispose,
  };
}
