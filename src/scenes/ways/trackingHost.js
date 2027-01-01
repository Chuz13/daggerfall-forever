// @ts-check
// ═══════════════════════════════════════════════════════════════════
// WAYS OF TAMRIEL — 3D EXTERIOR & DUNGEON TRACKING HOST (W2)
//
// Performance & Architectural Contracts:
// - Lazy `createDecalBatch(96)` exterior / `32` dungeon (+1 draw call,
//   0 new shaders, 0 GPU allocations until the first track is drawn).
// - Strictly uses `collider.surfaceHit(origin, DOWN, drop)` (NEVER
//   `raycastHit`), `basisAlong`/`writeDecalQuad` from `bloodDecals.js`,
//   vertical lift `SURFACE_LIFT + (renderer._snowRise || 0)`, skips
//   cliffs `normal[1] < 0.75` and moving surfaces (`bucketPose`), and
//   shifts every live quad on `offsetAll(offset)`.
// - ONE shared lazy `waySenseGlow = createNodeGlowPass(renderer)`
//   (<= 8 LOS cards, 0 draws when idle, `SENSE_FORM`, reduced-motion
//   safe) — shared with Way of the Druid in W3!
// - Zero shadow state: Quarry state lives in `rangerTracking.js`,
//   Blaze notes live in `automap.js` `rec.notes`.
// ═══════════════════════════════════════════════════════════════════

import {
  basisAlong,
  writeDecalQuad,
  clearDecalQuad,
  DECAL_FLOATS,
  SURFACE_LIFT,
} from '../../combat/blood/bloodDecals.js';
import { createNodeGlowPass, NODE_GLOW_MAX } from '../../render/nodeGlow.js';
import { nodeMarkRgb } from '../../ui/nodeMarks.js';
import { SENSE_FORM } from '../../systems/dungeon/dungeonSense.js';
import { wanderTrail } from '../../systems/travel/travelBands.js';
import { t } from '../../systems/textManager.js';
import {
  waysMasterOn,
  wayFeatureOn,
  ways3dTracksMode,
  getWayData,
} from '../../systems/ways/waysStore.js';
import {
  isWayActive,
  wayRank,
  recordWayDeed,
} from '../../systems/ways/waysCore.js';
import {
  TRACK_ATLAS_ARCHIVE,
  trackAtlasCellUv,
  trackArchetypeMeta,
  uploadTrackAtlas,
  archetypeForMobileType,
} from '../../systems/ways/trackAtlas.js';
import {
  RANGER_TRACK_W2_CONST,
  BLAZE_TRAIL_MAX_PER_DUNGEON,
  setActiveQuarry,
  getActiveQuarry,
  clearActiveQuarry,
  listenAtDoorFoes,
  detectColdDraftSecrets,
  recordBlazeAutomapNote,
  isInsidePeacefulFrontierPost,
  describeTrackSpoor,
} from '../../systems/ways/rangerTracking.js';

export const EXTERIOR_TRACK_CAP = 96;
export const DUNGEON_TRACK_CAP = 32;
export const MIN_TRACK_SLOPE_NY = 0.75;
export const WANDER_TRAIL_PROJ_M = 65;
export const CAMP_FORAGE_MIN_M = 35;
export const CAMP_FORAGE_MAX_M = 75;
export const WOUNDED_BLOOD_HP_RATIO = 0.60;
export const WOUNDED_BLOOD_INTERVAL_MS = 1200;

const DOWN = Object.freeze([0, -1, 0]);
const SONAR_HOLD_MS = 6000;
const BLOOD_MARK_HOLD_MS = 18000;
const WHISPER_COOLDOWN_MS = 6500;
const COLD_DRAFT_COOLDOWN_MS = 12000;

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
 * Creates a ring-buffered decal pool with strictly lazy GPU batch & atlas upload.
 * @param {number} capacity
 */
function createTrackLayer(capacity) {
  const cap = Math.max(1, capacity | 0);
  /** @type {Array<any>} */
  const slots = new Array(cap).fill(null);
  const mirror = new Float32Array(cap * DECAL_FLOATS);
  /** @type {number[]} */
  const dirty = [];
  let next = 0;
  let count = 0;
  let touched = 0;
  let batch = null;
  let lastSnowRise = 0;

  function markDirty(slot) {
    dirty.push(slot);
  }

  function writeSlotToMirror(d, snowRise) {
    const lift = SURFACE_LIFT + (Number.isFinite(snowRise) ? Math.max(0, snowRise) : 0);
    const liftedPos = [
      d.basePos[0] + d.normal[0] * lift,
      d.basePos[1] + d.normal[1] * lift,
      d.basePos[2] + d.normal[2] * lift,
    ];
    writeDecalQuad(
      mirror,
      d.slot * DECAL_FLOATS,
      {
        pos: liftedPos,
        right: d.right,
        up: d.up,
        size: d.size,
        stretch: d.stretch ?? 1,
        tint: d.tint,
        wet: d.wet ?? 0,
      },
      d.uv,
    );
    markDirty(d.slot);
  }

  function place(point, normal, along, opts = {}, snowRise = 0) {
    if (!isFiniteVec3(point) || !isFiniteVec3(normal)) return null;
    if (normal[1] < MIN_TRACK_SLOPE_NY) return null; // skip cliffs & steep walls
    const archetype = opts.archetype ?? 'boot';
    const meta = trackArchetypeMeta(archetype);
    const basis = basisAlong(normal, along ?? [0, 0, 1], 0);
    if (!basis) return null;

    let slot = next;
    if (Number.isInteger(opts.reuseSlot) && opts.reuseSlot >= 0 && opts.reuseSlot < cap) {
      slot = opts.reuseSlot;
    } else {
      next = (next + 1) % cap;
    }

    const alphaScale = Number.isFinite(opts.alphaScale) ? opts.alphaScale : 1;
    const baseTint = opts.tint ?? meta.tint;
    const tint = [
      baseTint[0],
      baseTint[1],
      baseTint[2],
      Math.max(0, Math.min(1, (baseTint[3] ?? 1) * alphaScale)),
    ];

    const record = {
      slot,
      archetype,
      basePos: [point[0], point[1], point[2]],
      normal: [basis.normal[0], basis.normal[1], basis.normal[2]],
      right: [basis.right[0], basis.right[1], basis.right[2]],
      up: [basis.up[0], basis.up[1], basis.up[2]],
      size: Number.isFinite(opts.size) ? opts.size : meta.size,
      stretch: Number.isFinite(opts.stretch) ? opts.stretch : 1,
      tint,
      wet: archetype === 'blood_spoor' ? 0.8 : 0,
      uv: trackAtlasCellUv(archetype),
      heading: Number.isFinite(opts.heading) ? opts.heading : 0,
      clusterId: opts.clusterId ?? null,
      label: opts.label ?? null,
      name: typeof opts.name === 'string' && opts.name ? opts.name : null,
      count: Number.isFinite(opts.count) && opts.count > 0 ? Math.trunc(opts.count) : 0,
      bandId: opts.bandId ?? null,
      foeRef: opts.foeRef ?? null,
      bornMs: Number.isFinite(opts.nowMs) ? opts.nowMs : Date.now(),
    };

    if (!slots[slot]) count++;
    slots[slot] = record;
    if (slot + 1 > touched) touched = slot + 1;
    writeSlotToMirror(record, snowRise);
    return record;
  }

  function shift(offset, snowRise = lastSnowRise) {
    if (!isFiniteVec3(offset) || count === 0) return 0;
    let moved = 0;
    for (let i = 0; i < touched; i++) {
      const d = slots[i];
      if (!d) continue;
      d.basePos[0] += offset[0];
      d.basePos[1] += offset[1];
      d.basePos[2] += offset[2];
      writeSlotToMirror(d, snowRise);
      moved++;
    }
    return moved;
  }

  function syncSnowRise(snowRise) {
    const sr = Number.isFinite(snowRise) ? Math.max(0, snowRise) : 0;
    if (Math.abs(sr - lastSnowRise) < 0.004) return;
    lastSnowRise = sr;
    for (let i = 0; i < touched; i++) {
      const d = slots[i];
      if (d) writeSlotToMirror(d, sr);
    }
  }

  function draw(renderer) {
    if (count === 0 || !renderer) return 0;
    syncSnowRise(renderer._snowRise || 0);

    // Strictly lazy GPU batch + procedural atlas allocation on first actual draw!
    if (!batch && typeof renderer.createDecalBatch === 'function') {
      batch = renderer.createDecalBatch(cap);
      if (batch) {
        for (let i = 0; i < touched; i++) {
          if (slots[i]) dirty.push(i);
          else clearDecalQuad(mirror, i * DECAL_FLOATS);
        }
      }
    }
    if (!batch) return 0;
    const tex = uploadTrackAtlas(renderer);
    if (!tex) return 0;

    if (dirty.length > 0 && typeof renderer.writeDecalSlot === 'function') {
      dirty.sort((a, b) => a - b);
      for (let i = 0; i < dirty.length;) {
        const lo = dirty[i];
        let hi = lo + 1;
        while (i + 1 < dirty.length && dirty[i + 1] <= hi) {
          i++;
          if (dirty[i] === hi) hi++;
        }
        renderer.writeDecalSlot(batch, lo, mirror.subarray(lo * DECAL_FLOATS, hi * DECAL_FLOATS));
        i++;
      }
      dirty.length = 0;
    }

    const ranges = touched < cap ? [[0, touched]] : [[0, cap]];
    const prevPic = renderer._decalPicture;
    renderer._decalPicture = true;
    try {
      if (typeof renderer.drawDecals === 'function') {
        renderer.drawDecals(batch, tex, ranges);
      } else if (typeof renderer.drawDecalPicture === 'function') {
        renderer.drawDecalPicture(batch, tex);
      }
    } finally {
      renderer._decalPicture = prevPic;
    }
    return count;
  }

  function clear() {
    for (let i = 0; i < touched; i++) {
      slots[i] = null;
      clearDecalQuad(mirror, i * DECAL_FLOATS);
      if (batch) dirty.push(i);
    }
    next = 0;
    count = 0;
    touched = 0;
  }

  function dispose(renderer) {
    clear();
    if (batch && typeof renderer?.destroyDecalBatch === 'function') {
      renderer.destroyDecalBatch(batch);
    }
    batch = null;
    dirty.length = 0;
  }

  return {
    capacity: cap,
    slots,
    place,
    shift,
    draw,
    clear,
    dispose,
    get count() {
      return count;
    },
    get touched() {
      return touched;
    },
    get hasBatch() {
      return batch !== null;
    },
  };
}

/**
 * Creates the unified 3D Exterior & Dungeon Tracking Host (and shared `waySenseGlow` pass).
 * IMPORTANT: Never read any `deps` getter synchronously inside `createTrackingHost` (HOST-SPLIT TDZ safe!).
 *
 * @param {{
 *   renderer?: () => any,
 *   collider?: () => any,
 *   mode?: () => string,
 *   playerEntity?: () => any,
 *   playerPos?: () => ArrayLike<number>|null,
 *   playerEye?: () => ArrayLike<number>|null,
 *   playerFwd?: () => ArrayLike<number>|null,
 *   isCrouching?: () => boolean,
 *   isInfoMode?: () => boolean,
 *   isNight?: () => boolean,
 *   weatherKind?: () => string|number|null,
 *   foes?: () => Iterable<any>,
 *   travelViewBands?: () => Iterable<any>,
 *   bandOk?: (x: number, z: number) => boolean,
 *   bandNowMs?: () => number,
 *   tvScenePos?: (band: any, x: number, z: number, lift?: number) => number[]|null,
 *   bandMake?: (band: any) => any,
 *   standingCamps?: () => Iterable<any>,
 *   alertedCampKeys?: () => Set<string>|null,
 *   spoorTargets?: () => Iterable<{ key: string, kind?: string, pos: ArrayLike<number>, mobileType?: number, label?: string }>,
 *   builtPixels?: () => Map<string, any>|null,
 *   pixelTranslation?: (px: number, py: number, out?: number[]) => ArrayLike<number>,
 *   automapRec?: () => any,
 *   say?: (msg: string, seconds?: number) => void,
 *   onBandStalked?: (band: any, pos: number[]) => boolean,
 * }} [deps]
 */
export function createTrackingHost(deps = {}) {
  const exteriorLayer = createTrackLayer(EXTERIOR_TRACK_CAP);
  const dungeonLayer = createTrackLayer(DUNGEON_TRACK_CAP);

  // ONE shared lazy NodeGlowPass ready to be shared with Way of the Druid in W3!
  /** @type {ReturnType<typeof createNodeGlowPass> | null} */
  let _waySenseGlow = null;
  /** @type {Map<string, Array<{ key: string, at: number[], w: number, h: number, rgb: readonly number[], gain?: number, form?: readonly number[], expiresAtMs?: number }>>} */
  const _senseCardSources = new Map();
  /** @type {Array<any>} */
  const _mergedSenseCards = [];

  // Tracking projection & anti-spam state (all transient — never saved)
  /** @type {Array<{ x: number, z: number, heading: number, age01: number }>} */
  const _trailBuf = [];
  const _projectedBandKeys = new Set();
  const _projectedCampKeys = new Set();
  /** @type {Map<string, [number, number]>} */
  const _projectedApproachKeys = new Map();
  /** @type {WeakMap<object, number>} */
  let _lastBloodDropByFoe = new WeakMap();
  /** @type {Array<{ key: string, mark: string, at: [number, number, number], d: number, reach: number, expiresAtMs: number }>} */
  const _ephemeralMarks = [];
  /** @type {Array<number>} */
  const _blazeSlots = [];
  const _compassOut = [];

  let _lastProjectMs = -Infinity;
  let _lastWhisperMs = -Infinity;
  let _lastWhisperCluster = null;
  let _lastColdDraftMs = -Infinity;
  const _examinedClusters = new Set();

  function activeMode() {
    return deps.mode?.() ?? 'exterior';
  }

  function activeLayer() {
    return activeMode() === 'dungeon' ? dungeonLayer : exteriorLayer;
  }

  /** Lazily initializes and returns the single shared `waySenseGlow` pass (W2 Ranger + W3 Druid). */
  function getWaySenseGlow() {
    if (_waySenseGlow) return _waySenseGlow;
    const renderer = deps.renderer?.();
    if (!renderer) return null;
    _waySenseGlow = createNodeGlowPass(renderer);
    return _waySenseGlow;
  }

  /**
   * Registers/updates LOS glow cards from a named source (`'ranger:sonar'`, `'ranger:draft'`, `'druid:howl'`, etc.).
   * Passing `null` or `[]` clears that source.
   * @param {string} sourceKey
   * @param {Array<any>|null} cards
   */
  function setSenseCards(sourceKey, cards) {
    if (!sourceKey) return;
    if (!Array.isArray(cards) || cards.length === 0) {
      _senseCardSources.delete(sourceKey);
      return;
    }
    _senseCardSources.set(sourceKey, cards.slice(0, NODE_GLOW_MAX));
  }

  function clearSenseCards(sourceKey) {
    if (sourceKey) _senseCardSources.delete(sourceKey);
    else _senseCardSources.clear();
  }

  /**
   * Ground-snaps a track point strictly via `collider.surfaceHit()` (NEVER `raycastHit`!).
   * Rejects cliffs (`normal[1] < 0.75`) and moving surfaces (`bucketPose`).
   */
  function stampTrackAt(layer, pos, heading, opts = {}) {
    if (!isFiniteVec3(pos)) return null;
    const mode3d = ways3dTracksMode();
    if (mode3d === 'off' && opts.archetype !== 'blaze') return null;

    const collider = opts.collider ?? deps.collider?.();
    if (!collider || typeof collider.surfaceHit !== 'function') return null;

    const probeY = pos[1] + (Number.isFinite(opts.probeAbove) ? opts.probeAbove : 2.5);
    const maxDrop = Number.isFinite(opts.maxDrop) ? opts.maxDrop : 6.0;
    const hit = collider.surfaceHit([pos[0], probeY, pos[2]], DOWN, maxDrop);
    const pt = isFiniteVec3(hit?.point)
      ? hit.point
      : (hit && Number.isFinite(hit.dist) && hit.dist >= 0 && hit.dist <= maxDrop
          ? [pos[0], probeY - hit.dist, pos[2]]
          : null);
    if (!pt || !isFiniteVec3(hit?.normal)) return null;
    if (hit.normal[1] < MIN_TRACK_SLOPE_NY) return null;
    if (hit.key != null && typeof collider.bucketPose === 'function' && collider.bucketPose(hit.key)) {
      return null; // Never stamp onto moving platforms/ships
    }

    const h = Number.isFinite(heading) ? heading : 0;
    const along = [Math.sin(h), 0, Math.cos(h)];
    const subtleMult = mode3d === 'subtle' && opts.archetype !== 'blaze' ? 0.60 : 1.0;
    const renderer = deps.renderer?.();
    return layer.place(
      pt,
      hit.normal,
      along,
      {
        ...opts,
        heading: h,
        alphaScale: (opts.alphaScale ?? 1) * subtleMult,
      },
      renderer?._snowRise || 0,
    );
  }

  /**
   * Projects deterministic `wanderTrail` breadcrumbs within `65m` into 3D ground decals
   * and optionally triggers unalerted `bandStandStalked` when player closes to `65-85m`
   * (strictly outside peaceful Frontier v2 roadside posts!).
   */
  function projectExteriorBandTrails(nowMs) {
    if (activeMode() !== 'exterior' || ways3dTracksMode() === 'off') return 0;
    const pPos = deps.playerPos?.();
    const bands = deps.travelViewBands?.();
    const bandOk = deps.bandOk;
    const tvScenePos = deps.tvScenePos;
    if (!isFiniteVec3(pPos) || !bands || typeof bandOk !== 'function' || typeof tvScenePos !== 'function') {
      return 0;
    }

    const bms = deps.bandNowMs?.() ?? nowMs;
    const built = deps.builtPixels?.();
    const pxTrans = deps.pixelTranslation ?? null;
    let stamped = 0;

    for (const band of bands) {
      if (!band?.id) continue;
      wanderTrail(band, bms, bandOk, _trailBuf, 300_000);
      if (_trailBuf.length === 0) continue;

      const tip = _trailBuf[_trailBuf.length - 1];
      const tipScene = tvScenePos(band, tip.x, tip.z, 0);
      if (!isFiniteVec3(tipScene)) continue;
      const distTip = Math.hypot(tipScene[0] - pPos[0], tipScene[2] - pPos[2]);

      // Optional unalerted stalked band spawn at 65-85m (NEVER inside peaceful Frontier post!)
      if (
        distTip >= 65 &&
        distTip <= 85 &&
        typeof deps.onBandStalked === 'function' &&
        !isInsidePeacefulFrontierPost(tipScene, built, pxTrans)
      ) {
        deps.onBandStalked(band, tipScene);
      }

      if (distTip > WANDER_TRAIL_PROJ_M + 20) continue;
      const mk = deps.bandMake?.(band);
      const arch = archetypeForMobileType(mk?.mobileTypes?.[0]);
      const clusterId = `band:${band.id}`;

      for (let i = 0; i < _trailBuf.length; i++) {
        const step = _trailBuf[i];
        const pt = tvScenePos(band, step.x, step.z, 0);
        if (!isFiniteVec3(pt)) continue;
        if (Math.hypot(pt[0] - pPos[0], pt[2] - pPos[2]) > WANDER_TRAIL_PROJ_M) continue;
        if (isInsidePeacefulFrontierPost(pt, built, pxTrans)) continue;

        const key = `${band.id}:${Math.round(pt[0] / 3)}:${Math.round(pt[2] / 3)}`;
        if (_projectedBandKeys.has(key)) continue;
        _projectedBandKeys.add(key);

        const rec = stampTrackAt(exteriorLayer, pt, step.heading, {
          archetype: arch,
          alphaScale: 0.45 + 0.55 * (step.age01 ?? 1),
          clusterId,
          bandId: band.id,
          label: mk?.label ?? mk?.name ?? t('ways.track.wildTrail', 'Fresh trail'),
          name: mk?.name ?? '',
          count: mk?.mobileTypes?.length ?? 0,
          nowMs,
        });
        if (rec) stamped++;
      }
    }
    return stamped;
  }

  /**
   * Projects 2 curved forage track arcs (`35-75m`) outside unaware standing wilderness camps
   * (safely beyond `60m` camp aggro and never inside peaceful Frontier v2 roadside posts).
   * @param {string} campKey
   * @param {ArrayLike<number>} campPos
   * @param {{ mobileType?: number, label?: string, name?: string, count?: number, nowMs?: number }} [opts]
   */
  function projectCampForageArcs(campKey, campPos, opts = {}) {
    if (!campKey || !isFiniteVec3(campPos) || ways3dTracksMode() === 'off') return 0;
    if (_projectedCampKeys.has(campKey)) return 0;
    const built = deps.builtPixels?.();
    const pxTrans = deps.pixelTranslation ?? null;
    if (isInsidePeacefulFrontierPost(campPos, built, pxTrans)) return 0;

    _projectedCampKeys.add(campKey);
    const arch = archetypeForMobileType(opts.mobileType);
    const nowMs = Number.isFinite(opts.nowMs) ? opts.nowMs : Date.now();
    let stamped = 0;

    // 2 deterministic arcs (0° and 180° offset) curving from 38m out to 70m
    for (let arc = 0; arc < 2; arc++) {
      const baseAngle = arc * Math.PI + (campKey.length % 5) * 0.45;
      for (let step = 0; step < 3; step++) {
        const radius = CAMP_FORAGE_MIN_M + 4 + step * 14; // 39m, 53m, 67m (inside 35-75m)
        const ang = baseAngle + step * 0.16;
        const pt = [
          campPos[0] + Math.sin(ang) * radius,
          campPos[1],
          campPos[2] + Math.cos(ang) * radius,
        ];
        if (isInsidePeacefulFrontierPost(pt, built, pxTrans)) continue;
        // Heading points back toward camp so following the forage trail leads to the camp
        const heading = Math.atan2(campPos[0] - pt[0], campPos[2] - pt[2]);
        const rec = stampTrackAt(exteriorLayer, pt, heading, {
          archetype: arch,
          alphaScale: 0.65 + step * 0.10,
          clusterId: `camp:${campKey}`,
          label: opts.label ?? t('ways.track.campTrail', 'Foraging tracks'),
          name: opts.name ?? '',
          count: Number(opts.count) || 0,
          nowMs,
        });
        if (rec) stamped++;
      }
    }
    return stamped;
  }

  /**
   * Projects 3 sequential ground spoor clusters (2-3 staggered prints each) leading toward
   * nearby bounties, discovered hotspots, active mini-dungeons, or Elusive Prey (`12-320m`).
   * Deduplicated per site key; re-projects after moving >110m from the prior anchor.
   * Respects `dffWays3dTracks === 'off'` and Frontier v2 posts.
   * @param {number} [nowMs]
   */
  function projectDirectionalApproachTrails(nowMs = Date.now()) {
    if (activeMode() !== 'exterior' || ways3dTracksMode() === 'off') return 0;
    const pPos = deps.playerPos?.();
    const targets = deps.spoorTargets?.();
    if (!isFiniteVec3(pPos) || !targets) return 0;

    const built = deps.builtPixels?.();
    const pxTrans = deps.pixelTranslation ?? null;
    let stamped = 0;

    for (const target of targets) {
      if (!target || !target.key || !isFiniteVec3(target.pos)) continue;
      const tKey = String(target.key);
      const prev = _projectedApproachKeys.get(tKey);
      if (prev && Math.hypot(pPos[0] - prev[0], pPos[2] - prev[1]) <= 110) continue;
      const dx = target.pos[0] - pPos[0];
      const dz = target.pos[2] - pPos[2];
      const d = Math.hypot(dx, dz);
      if (d < 12 || d > 320) continue;

      _projectedApproachKeys.set(tKey, [pPos[0], pPos[2]]);
      if (_projectedApproachKeys.size > 64) {
        const first = _projectedApproachKeys.keys().next().value;
        if (first !== undefined) _projectedApproachKeys.delete(first);
      }

      const ux = dx / d;
      const uz = dz / d;
      const px = -uz;
      const pz = ux;
      const heading = Math.atan2(ux, uz);
      const arch = archetypeForMobileType(target.mobileType);
      const label = target.label || t('ways.track.wildTrail', 'Fresh trail');
      const distances = d < 45
        ? [d * 0.22, d * 0.50, d * 0.78]
        : [Math.min(25, d * 0.22), Math.min(65, d * 0.52), Math.min(110, d * 0.80)];

      for (let c = 0; c < 3; c++) {
        const baseD = distances[c];
        const count = c === 1 ? 3 : 2;
        for (let s = 0; s < count; s++) {
          const lat = (s - (count - 1) * 0.5) * 0.85;
          const fwd = (s % 2 === 0 ? -0.65 : 0.7) * 1.35;
          const pt = [
            pPos[0] + ux * (baseD + fwd) + px * lat,
            pPos[1],
            pPos[2] + uz * (baseD + fwd) + pz * lat,
          ];
          if (isInsidePeacefulFrontierPost(pt, built, pxTrans)) continue;
          const rec = stampTrackAt(exteriorLayer, pt, heading, {
            archetype: arch,
            alphaScale: 0.78 + c * 0.08,
            size: 0.72,
            clusterId: `approach:${tKey}`,
            label,
            nowMs,
          });
          if (rec) stamped++;
        }
      }
    }
    return stamped;
  }

  /**
   * Stamps live wounded blood spoor behind moving injured foes (`< 60%` HP)
   * and pushes fresh `'way_blood'` pips into the compass mark queue.
   */
  function tickWoundedBloodSpoor(nowMs) {
    if (ways3dTracksMode() === 'off') return 0;
    const foes = deps.foes?.();
    const pPos = deps.playerPos?.();
    if (!foes || !isFiniteVec3(pPos)) return 0;

    const layer = activeLayer();
    let stamped = 0;
    for (const f of foes) {
      if (!f || f.dead || f._gone || f.allied || f.companion != null) continue;
      const ent = f.entity;
      const maxHp = Number(ent?.maxHealth ?? 0);
      const hp = Number(ent?.health ?? 0);
      if (!(maxHp > 0) || !(hp > 0) || hp / maxHp >= WOUNDED_BLOOD_HP_RATIO) continue;

      const fp = f.ai?.feet ?? f.pos ?? f.feet;
      if (!isFiniteVec3(fp)) continue;
      const dist = Math.hypot(fp[0] - pPos[0], fp[2] - pPos[2]);
      if (dist > 65) continue;

      const lastDrop = _lastBloodDropByFoe.get(f) ?? -Infinity;
      if (nowMs - lastDrop < WOUNDED_BLOOD_INTERVAL_MS) continue;
      if (f.ai && f.ai.moving === false && nowMs - lastDrop < WOUNDED_BLOOD_INTERVAL_MS * 3) continue;

      _lastBloodDropByFoe.set(f, nowMs);
      const heading = Number.isFinite(f.ai?.yaw) ? f.ai.yaw : 0;
      const rec = stampTrackAt(layer, fp, heading, {
        archetype: 'blood_spoor',
        clusterId: `blood:${f.id ?? ent?.uid ?? stamped}`,
        foeRef: f,
        label: ent?.name ?? t('ways.track.woundedPrey', 'Wounded prey'),
        nowMs,
      });
      if (rec) {
        stamped++;
        pushEphemeralMark({
          key: `blood:${f.id ?? ent?.uid ?? Math.round(fp[0])}`,
          mark: 'way_blood',
          at: [rec.basePos[0], rec.basePos[1], rec.basePos[2]],
          d: dist,
          reach: 55,
          expiresAtMs: nowMs + BLOOD_MARK_HOLD_MS,
        });
      }
    }
    return stamped;
  }

  function pushEphemeralMark(mark) {
    const idx = _ephemeralMarks.findIndex((m) => m.key === mark.key);
    if (idx >= 0) {
      _ephemeralMarks[idx] = mark;
    } else {
      _ephemeralMarks.push(mark);
      if (_ephemeralMarks.length > 24) _ephemeralMarks.shift();
    }
  }

  /** Finds nearest track decal within `4.5m` and inside the `35°` look cone. */
  function findLookedTrack(eye, fwd, maxDist = RANGER_TRACK_W2_CONST.HOVER_WHISPER_M) {
    if (!isFiniteVec3(eye) || !isFiniteVec3(fwd)) return null;
    const fLen = Math.hypot(fwd[0], fwd[1], fwd[2]);
    if (!(fLen > 1e-4)) return null;
    const fx = fwd[0] / fLen;
    const fy = fwd[1] / fLen;
    const fz = fwd[2] / fLen;

    const layer = activeLayer();
    let best = null;
    let bestDist = Number(maxDist);
    for (let i = 0; i < layer.touched; i++) {
      const d = layer.slots[i];
      if (!d || d.archetype === 'blaze') continue;
      const dx = d.basePos[0] - eye[0];
      const dy = d.basePos[1] - eye[1];
      const dz = d.basePos[2] - eye[2];
      const dist = Math.hypot(dx, dy, dz);
      if (!(dist > 0.05) || dist > bestDist) continue;
      const cos = (dx * fx + dy * fy + dz * fz) / dist;
      if (cos < RANGER_TRACK_W2_CONST.HOVER_WHISPER_COS) continue;
      best = d;
      bestDist = dist;
    }
    return best;
  }

  /**
   * Zero-friction `4.5m / 35°` passive hover whisper when glancing down at fresh tracks.
   */
  function evaluateHoverWhisper(eye, fwd, nowMs) {
    if (!waysMasterOn() || ways3dTracksMode() === 'off') return null;
    if (nowMs - _lastWhisperMs < WHISPER_COOLDOWN_MS) return null;
    const hit = findLookedTrack(eye, fwd);
    if (!hit) return null;
    if (hit.clusterId && hit.clusterId === _lastWhisperCluster && nowMs - _lastWhisperMs < WHISPER_COOLDOWN_MS * 3) {
      return null;
    }
    _lastWhisperMs = nowMs;
    _lastWhisperCluster = hit.clusterId;
    let msg = '';
    if (hit.archetype !== 'blood_spoor' && (hit.name || hit.label)) {
      const wk = String(deps.weatherKind?.() ?? '');
      const dyn = describeTrackSpoor({
        surface: 'ground_3d',
        archetype: hit.archetype,
        name: hit.name || hit.label,
        count: hit.count || 0,
        entity: deps.playerEntity?.() ?? null,
        night: Boolean(deps.isNight?.()),
        storm: wk === 'rain' || wk === 'thunder' || wk === 'snow',
      });
      if (dyn.label) msg = dyn.label;
    }
    if (!msg) {
      msg =
        hit.archetype === 'blood_spoor'
          ? t('ways.track.whisperBlood', 'Fresh crimson droplets mark a wounded trail ahead.')
          : hit.archetype === 'paw'
            ? t('ways.track.whisperPaw', 'Deep pawprints press into the earth—predators passed not long ago.')
            : hit.archetype === 'claw'
              ? t('ways.track.whisperClaw', 'Raked claw marks score the ground ahead.')
              : hit.archetype === 'hoof'
                ? t('ways.track.whisperHoof', 'Heavy hoofprints cut across the trail.')
                : hit.archetype === 'drag'
                  ? t('ways.track.whisperDrag', 'Slow, heavy drag furrows scar the dirt.')
                  : t('ways.track.whisperBoot', 'Fresh bootprints lead along the ground—bandits or scouts nearby.');
    }
    deps.say?.(msg, 4);
    return msg;
  }

  /**
   * 1-tap `E` / `F6` Quarry Lock:
   * 1. Examines a ground track under crosshair within `4.5m` (zero modals) -> locks matching/nearest foe as Quarry.
   * 2. Rank II+ direct sight `F6` Quarry Lock (`45m` ext / `35m` dun) on a visible foe under crosshair!
   */
  function examineOrLock({
    eye = deps.playerEye?.() ?? deps.playerPos?.(),
    fwd = deps.playerFwd?.(),
    foes = deps.foes?.(),
    nowMs = Date.now(),
    inDungeon = activeMode() === 'dungeon',
    allowDirectSight = true,
  } = {}) {
    if (!waysMasterOn() || !isFiniteVec3(eye) || !isFiniteVec3(fwd)) {
      return { locked: false, via: null, quarry: null };
    }
    const fLen = Math.hypot(fwd[0], fwd[1], fwd[2]);
    if (!(fLen > 1e-4)) return { locked: false, via: null, quarry: null };
    const fx = fwd[0] / fLen;
    const fy = fwd[1] / fLen;
    const fz = fwd[2] / fLen;

    const foeList = foes ? [...foes].filter((f) => f && !f.dead && !f._gone && !f.allied && f.companion == null) : [];
    const rank = isWayActive('ranger') ? wayRank('ranger') : 0;

    // 1. Track-cluster examine lock (4.5m, 1-tap)
    const track = findLookedTrack(eye, fwd);
    if (track) {
      let target = track.foeRef && !track.foeRef.dead ? track.foeRef : null;
      if (!target && foeList.length > 0) {
        let bestD = 90;
        for (const f of foeList) {
          const fp = f.ai?.feet ?? f.pos ?? f.feet;
          if (!isFiniteVec3(fp)) continue;
          const d = Math.hypot(fp[0] - track.basePos[0], fp[2] - track.basePos[2]);
          if (d < bestD) {
            bestD = d;
            target = f;
          }
        }
      }
      const quarry = setActiveQuarry(
        target ?? {
          id: track.clusterId ?? `track:${track.slot}`,
          name: track.label ?? t('ways.hud.quarry', 'Quarry'),
          pos: [...track.basePos],
        },
        { nowMs, label: target?.entity?.name ?? track.label },
      );
      if (track.clusterId && !_examinedClusters.has(track.clusterId)) {
        _examinedClusters.add(track.clusterId);
        if (isWayActive('ranger')) {
          recordWayDeed('ranger', { bucket: 'field', amount: 5, entity: deps.playerEntity?.() });
          const rd = getWayData('ranger');
          if (rd) rd.quarriesTracked = (rd.quarriesTracked || 0) + 1;
        }
      }
      deps.say?.(
        t('ways.track.quarryLocked', 'Quarry marked: {name}.', { name: quarry?.label ?? t('ways.hud.quarry', 'Quarry') }),
        4,
      );
      return { locked: true, via: 'track', quarry };
    }

    // 2. Rank II+ Direct Sight Quarry Lock (45m ext / 35m dun)
    if (allowDirectSight && rank >= 2 && foeList.length > 0) {
      const maxRange = inDungeon
        ? RANGER_TRACK_W2_CONST.DIRECT_LOCK_DUN_M
        : RANGER_TRACK_W2_CONST.DIRECT_LOCK_EXT_M;
      let bestFoe = null;
      let bestCos = Math.cos((16 * Math.PI) / 180);
      for (const f of foeList) {
        const fp = f.ai?.feet ?? f.pos ?? f.feet;
        if (!isFiniteVec3(fp)) continue;
        const dx = fp[0] - eye[0];
        const dy = fp[1] + 1.0 - eye[1];
        const dz = fp[2] - eye[2];
        const d = Math.hypot(dx, dy, dz);
        if (!(d > 0.5) || d > maxRange) continue;
        const cos = (dx * fx + dy * fy + dz * fz) / d;
        if (cos > bestCos) {
          bestCos = cos;
          bestFoe = f;
        }
      }
      if (bestFoe) {
        const quarry = setActiveQuarry(bestFoe, { nowMs });
        const qKey = `sight:${quarry?.targetKey ?? bestFoe.entity?.name ?? 'foe'}`;
        if (!_examinedClusters.has(qKey)) {
          _examinedClusters.add(qKey);
          recordWayDeed('ranger', { bucket: 'field', amount: 4, entity: deps.playerEntity?.() });
        }
        deps.say?.(
          t('ways.track.quarryLocked', 'Quarry marked: {name}.', { name: quarry?.label ?? t('ways.hud.quarry', 'Quarry') }),
          4,
        );
        return { locked: true, via: 'sight', quarry };
      }
    }

    return { locked: false, via: null, quarry: null };
  }

  /**
   * Shared W2->W3 aerial echolocation seam (`onAerialSonarPulse`) invoked by W3 Druid Giant Bat!
   * Populates shared `waySenseGlow` LOS cards (`<= 8`) and `_trackPool` sonar pips.
   * When `isWyrdWarden` is true (Druid + Ranger synergy), expands sonar radius by `+35%`
   * and auto-locks the nearest wounded/hidden prey as Quarry.
   *
   * @param {ArrayLike<number>} pos
   * @param {number} [rangeM=35]
   * @param {{ isWyrdWarden?: boolean, foes?: Iterable<any>, nowMs?: number }} [opts]
   */
  function onAerialSonarPulse(pos, rangeM = 35, opts = {}) {
    if (!waysMasterOn() || !isFiniteVec3(pos)) return { detected: 0, quarryLocked: false };
    const isWyrdWarden = Boolean(opts.isWyrdWarden);
    const effRange = (Number.isFinite(rangeM) && rangeM > 0 ? rangeM : 35) * (isWyrdWarden ? 1.35 : 1.0);
    const nowMs = Number.isFinite(opts.nowMs) ? opts.nowMs : Date.now();
    const foes = opts.foes ?? deps.foes?.() ?? [];
    const rgb = nodeMarkRgb('way_sonar');
    const expiresAtMs = nowMs + SONAR_HOLD_MS;

    const hits = [];
    for (const f of foes) {
      if (!f || f.dead || f._gone || f.allied || f.companion != null) continue;
      const fp = f.ai?.feet ?? f.pos ?? f.feet;
      if (!isFiniteVec3(fp)) continue;
      const d = Math.hypot(fp[0] - pos[0], fp[1] - pos[1], fp[2] - pos[2]);
      if (d > effRange) continue;
      hits.push({ foe: f, fp, d });
    }
    hits.sort((a, b) => a.d - b.d);

    const cards = [];
    let quarryLocked = false;
    for (let i = 0; i < Math.min(hits.length, NODE_GLOW_MAX); i++) {
      const { foe, fp, d } = hits[i];
      const key = `sonar:${foe.id ?? foe.entity?.uid ?? i}`;
      cards.push({
        key,
        at: [fp[0], fp[1], fp[2]],
        w: 1.1,
        h: 1.8,
        rgb,
        gain: 1,
        form: SENSE_FORM.secret,
        expiresAtMs,
      });
      pushEphemeralMark({
        key,
        mark: 'way_sonar',
        at: [fp[0], fp[1], fp[2]],
        d,
        reach: effRange,
        expiresAtMs,
      });
      if (isWyrdWarden && !quarryLocked && !getActiveQuarry(nowMs)) {
        setActiveQuarry(foe, { nowMs });
        quarryLocked = true;
      }
    }

    setSenseCards('ways:sonar', cards);
    return { detected: hits.length, cards: cards.length, rangeM: effRange, quarryLocked };
  }

  /**
   * Dungeon **Listen at Doors** (`3m` crouch or `Info` mode → `8s` `_trackPool` pips).
   */
  function listenAtDoor(ctx = {}) {
    if (!waysMasterOn() || !wayFeatureOn('ranger') || !isWayActive('ranger')) {
      return { ok: false, handled: false, marks: [] };
    }
    const marks = listenAtDoorFoes({
      playerPos: ctx.playerPos ?? deps.playerPos?.(),
      doorPos: ctx.doorPos,
      doorNormal: ctx.doorNormal,
      foes: ctx.foes ?? deps.foes?.(),
      crouching: ctx.crouching ?? deps.isCrouching?.(),
      infoMode: ctx.infoMode ?? deps.isInfoMode?.(),
      rangerRank: ctx.rangerRank,
      nowMs: ctx.nowMs ?? Date.now(),
    });
    for (const m of marks) pushEphemeralMark(m);
    if (marks.length > 0) {
      deps.say?.(
        t('ways.track.listenHeard', 'Footsteps stir beyond the door ({count}).', { count: marks.length }),
        4,
      );
    }
    return { ok: marks.length > 0, handled: marks.length > 0, marks };
  }

  /**
   * Dungeon **Cold-Draft** secret sense (`6m`, Rank II+, `isSecretMover`).
   */
  function checkColdDraft(ctx = {}) {
    const nowMs = Number.isFinite(ctx.nowMs) ? ctx.nowMs : Date.now();
    const secrets = detectColdDraftSecrets({
      eye: ctx.eye ?? deps.playerEye?.() ?? deps.playerPos?.(),
      objects: ctx.objects,
      chainTargets: ctx.chainTargets,
      boxOf: ctx.boxOf,
      rangerRank: ctx.rangerRank,
    });
    if (secrets.length === 0) {
      clearSenseCards('ranger:coldDraft');
      return [];
    }
    const rgb = nodeMarkRgb('way_sonar');
    setSenseCards(
      'ranger:coldDraft',
      secrets.map((s) => ({
        key: s.key,
        at: s.at,
        w: s.w,
        h: s.h,
        rgb,
        gain: 0.85,
        form: SENSE_FORM.secret,
        expiresAtMs: nowMs + 6000,
      })),
    );
    if (nowMs - _lastColdDraftMs >= COLD_DRAFT_COOLDOWN_MS) {
      _lastColdDraftMs = nowMs;
      deps.say?.(
        t('ways.track.coldDraft', 'A faint, cold draft whispers from the stone nearby.'),
        4,
      );
    }
    return secrets;
  }

  /**
   * Dungeon **`Blaze Trail`** Hotbar innate ability (`tag: 'way_ranger_blaze'`, 0 new keybinds):
   * - Stamps a chalk `'blaze'` decal from `TRACK_ATLAS_ARCHIVE = 38394` (cap `12`/dungeon, oldest recycled)
   * - Writes a 1-tap note in `automap.js` `rec.notes`!
   */
  function blazeTrail({
    playerPos = deps.playerPos?.(),
    fwd = deps.playerFwd?.(),
    collider = deps.collider?.(),
    automapRec = deps.automapRec?.(),
    label = '',
    nowMs = Date.now(),
  } = {}) {
    if (!waysMasterOn() || !isFiniteVec3(playerPos)) {
      return { ok: false, reason: 'unavailable', decal: null, note: null };
    }
    const inDungeon = activeMode() === 'dungeon';
    const layer = inDungeon ? dungeonLayer : exteriorLayer;
    const heading = isFiniteVec3(fwd) ? Math.atan2(fwd[0], fwd[2]) : 0;

    let reuseSlot = undefined;
    if (_blazeSlots.length >= BLAZE_TRAIL_MAX_PER_DUNGEON) {
      reuseSlot = _blazeSlots.shift();
    }

    const hLen = isFiniteVec3(fwd) ? Math.hypot(fwd[0], fwd[2]) : 0;
    const aheadPos = hLen > 1e-4
      ? [playerPos[0] + (fwd[0] / hLen) * 0.85, playerPos[1], playerPos[2] + (fwd[2] / hLen) * 0.85]
      : playerPos;
    const blazeOpts = {
      archetype: 'blaze',
      collider,
      reuseSlot,
      size: 0.85,
      tint: [1.0, 0.90, 0.58, 0.96],
      label: label || t('ways.ranger.blaze.name', 'Blaze Trail'),
      nowMs,
    };
    const decal = stampTrackAt(layer, aheadPos, heading, blazeOpts)
      ?? (aheadPos !== playerPos ? stampTrackAt(layer, playerPos, heading, blazeOpts) : null);
    if (decal) {
      _blazeSlots.push(decal.slot);
    }

    const note = automapRec
      ? recordBlazeAutomapNote(automapRec, decal?.basePos ?? playerPos, label)
      : { ok: false, id: null, note: '' };

    if (decal && note.ok) {
      deps.say?.(
        t('ways.ranger.blaze.marked', 'You score a chalk blaze upon the floor and mark your map.'),
        4,
      );
    } else if (decal) {
      deps.say?.(
        t('ways.ranger.blaze.markedGround', 'You score a chalk blaze upon the ground ahead ({count}/{max}).', {
          count: _blazeSlots.length,
          max: BLAZE_TRAIL_MAX_PER_DUNGEON,
        }),
        4,
      );
    } else if (note.ok) {
      deps.say?.(
        t('ways.ranger.blaze.markedMapOnly', 'You mark this spot on your dungeon automap.'),
        4,
      );
    } else {
      deps.say?.(
        t('ways.ranger.blaze.noSurface', 'No solid ground found here to score a chalk blaze.'),
        3,
      );
    }
    return {
      ok: Boolean(decal || note.ok),
      decal,
      note,
      blazeCount: _blazeSlots.length,
    };
  }

  /**
   * Pause-safe per-frame tracking tick.
   * @param {number} dt
   * @param {{ paused?: boolean, nowMs?: number }} [frameCtx]
   */
  function tick(dt, frameCtx = {}) {
    if (!waysMasterOn() || frameCtx.paused || !(dt > 0)) return;
    const nowMs = Number.isFinite(frameCtx.nowMs) ? frameCtx.nowMs : Date.now();

    // Prune expired ephemeral compass pips
    for (let i = _ephemeralMarks.length - 1; i >= 0; i--) {
      if (nowMs >= _ephemeralMarks[i].expiresAtMs) _ephemeralMarks.splice(i, 1);
    }

    // Throttled 3D wanderTrail & standing camp forage arc projection (every ~1.5s, capped <= 4 camps/tick)
    if (nowMs - _lastProjectMs >= 1500) {
      _lastProjectMs = nowMs;
      projectExteriorBandTrails(nowMs);
      projectDirectionalApproachTrails(nowMs);
      if (activeMode() === 'exterior' && ways3dTracksMode() !== 'off') {
        const camps = deps.standingCamps?.();
        const pPos = deps.playerPos?.();
        const alerted = deps.alertedCampKeys?.();
        if (camps && isFiniteVec3(pPos)) {
          let stampedCamps = 0;
          for (const c of camps) {
            if (stampedCamps >= 4) break;
            const cKey = String(c?.camp ?? c?.key ?? '');
            const cPos = c?.pos ?? c?.at ?? null;
            if (!cKey || !isFiniteVec3(cPos) || alerted?.has(cKey)) continue;
            if (Math.hypot(cPos[0] - pPos[0], cPos[2] - pPos[2]) > 120) continue;
            const cleanName = String(c.label || '').replace(/^!\s*/, '').replace(/\s+(camp|pack|band),\s*\d+$/i, '').trim();
            const n = projectCampForageArcs(cKey, cPos, {
              mobileType: c.type ?? c.mobileType,
              label: c.label,
              name: cleanName,
              count: Number(c.n) || 0,
              nowMs,
            });
            if (n > 0) stampedCamps++;
          }
        }
      }
    }

    // Live wounded blood spoor (<60% HP)
    tickWoundedBloodSpoor(nowMs);

    // Passive 4.5m / 35° hover whisper
    const eye = deps.playerEye?.() ?? deps.playerPos?.();
    const fwd = deps.playerFwd?.();
    if (eye && fwd) evaluateHoverWhisper(eye, fwd, nowMs);
  }

  /**
   * Zero-GC compass marks array for `trackCompassPoints(...)` (Quarry + blood + listen + sonar).
   */
  function compassMarks(playerFeet = deps.playerPos?.(), nowMs = Date.now()) {
    _compassOut.length = 0;
    if (!waysMasterOn() || !isFiniteVec3(playerFeet)) return null;

    const q = getActiveQuarry(nowMs);
    if (q) {
      const qp = q.targetRef?.ai?.feet ?? q.targetRef?.pos ?? q.targetRef?.feet ?? null;
      if (isFiniteVec3(qp)) {
        const d = Math.hypot(qp[0] - playerFeet[0], qp[2] - playerFeet[2]);
        _compassOut.push({
          mark: 'way_quarry',
          at: [qp[0], qp[1], qp[2]],
          d,
          reach: 90,
        });
      }
    }

    for (let i = 0; i < _ephemeralMarks.length && _compassOut.length < 6; i++) {
      const m = _ephemeralMarks[i];
      if (nowMs >= m.expiresAtMs) continue;
      const d = Math.hypot(m.at[0] - playerFeet[0], m.at[2] - playerFeet[2]);
      _compassOut.push({
        mark: m.mark,
        at: m.at,
        d,
        reach: m.reach,
      });
    }
    return _compassOut.length ? _compassOut : null;
  }

  /** Draws active scene's 3D track decals (+1 draw call, strictly BEFORE `setFlatWind()`). */
  function drawDecals() {
    if (!waysMasterOn()) return 0;
    const renderer = deps.renderer?.();
    if (!renderer) return 0;
    return activeLayer().draw(renderer);
  }

  /** Draws the single shared lazy `waySenseGlow` pass (`0` draws when idle). */
  function drawSenseGlow(nowMs = Date.now()) {
    if (!waysMasterOn() || _senseCardSources.size === 0) return 0;
    _mergedSenseCards.length = 0;
    for (const [srcKey, list] of _senseCardSources) {
      let alive = 0;
      for (let i = 0; i < list.length && _mergedSenseCards.length < NODE_GLOW_MAX; i++) {
        const c = list[i];
        if (c.expiresAtMs != null && nowMs >= c.expiresAtMs) continue;
        alive++;
        _mergedSenseCards.push(c);
      }
      if (alive === 0) _senseCardSources.delete(srcKey);
    }
    if (_mergedSenseCards.length === 0) return 0;
    const pass = getWaySenseGlow();
    return pass ? pass.draw(_mergedSenseCards) : 0;
  }

  /** Floating-origin shift (called beside `bloodMarks.shift(r.offset)` in `world.js`). */
  function offsetAll(offset) {
    if (!isFiniteVec3(offset)) return 0;
    const renderer = deps.renderer?.();
    const moved = exteriorLayer.shift(offset, renderer?._snowRise || 0);
    for (const m of _ephemeralMarks) {
      m.at[0] += offset[0];
      m.at[1] += offset[1];
      m.at[2] += offset[2];
    }
    for (const list of _senseCardSources.values()) {
      for (const c of list) {
        if (isFiniteVec3(c.at)) {
          c.at[0] += offset[0];
          c.at[1] += offset[1];
          c.at[2] += offset[2];
        }
      }
    }
    _projectedBandKeys.clear();
    _projectedCampKeys.clear();
    for (const anchor of _projectedApproachKeys.values()) {
      anchor[0] += offset[0];
      anchor[1] += offset[2];
    }
    return moved;
  }

  /** Resets all transient tracking decals, blazes, sonar pips, and caches on scene change / QuickLoad. */
  function onSceneReset() {
    exteriorLayer.clear();
    dungeonLayer.clear();
    _projectedBandKeys.clear();
    _projectedCampKeys.clear();
    _projectedApproachKeys.clear();
    _ephemeralMarks.length = 0;
    _blazeSlots.length = 0;
    _senseCardSources.clear();
    _mergedSenseCards.length = 0;
    _examinedClusters.clear();
    _lastBloodDropByFoe = new WeakMap();
    _lastProjectMs = -Infinity;
    _lastWhisperMs = -Infinity;
    _lastWhisperCluster = null;
    _lastColdDraftMs = -Infinity;
    clearActiveQuarry();
  }

  function dispose() {
    const renderer = deps.renderer?.();
    onSceneReset();
    exteriorLayer.dispose(renderer);
    dungeonLayer.dispose(renderer);
    _waySenseGlow?.dispose?.();
    _waySenseGlow = null;
  }

  return {
    TRACK_ATLAS_ARCHIVE,
    stampExteriorTrack: (pos, heading, opts) => stampTrackAt(exteriorLayer, pos, heading, opts),
    stampDungeonTrack: (pos, heading, opts) => stampTrackAt(dungeonLayer, pos, heading, opts),
    projectExteriorBandTrails,
    projectCampForageArcs,
    projectDirectionalApproachTrails,
    tickWoundedBloodSpoor,
    evaluateHoverWhisper,
    examineOrLock,
    onAerialSonarPulse,
    listenAtDoor,
    checkColdDraft,
    blazeTrail,
    tick,
    compassMarks,
    drawDecals,
    drawSenseGlow,
    getWaySenseGlow,
    setSenseCards,
    clearSenseCards,
    offsetAll,
    onSceneReset,
    dispose,
    get exteriorCount() {
      return exteriorLayer.count;
    },
    get dungeonCount() {
      return dungeonLayer.count;
    },
    get blazeCount() {
      return _blazeSlots.length;
    },
    get hasExteriorBatch() {
      return exteriorLayer.hasBatch;
    },
    get hasDungeonBatch() {
      return dungeonLayer.hasBatch;
    },
  };
}
