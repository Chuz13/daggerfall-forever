// @ts-check
// Stage 1: Mini-Dungeon Exterior Scene Host (placement, colliders, lights, loot, foes, compass, Overworld).

import { t } from '../../systems/textManager.js';
import { hudText } from '../../systems/notify.js';
import { timeScale } from '../../systems/timeScale.js';
import { sceneCompassWord } from '../../systems/compassWords.js';
import { adoptLight } from '../../render/lightId.js';
import { onFloatingFrame } from '../../player/collider.js';
import { RAY_DISTANCE, STATIC_NPC_ACTIVATION_DISTANCE, TREASURE_ACTIVATION_DISTANCE, worldAabb } from '../../player/activate.js';
import { billboardSize } from '../../world/rmbFlats.js';
import { trs, multiply } from '../../world/mat4.js';
import { checkCampFootprintSlope, snapPropToGround } from '../../systems/living/campInjector.js';
import { getMiniLocationBlueprint } from '../../systems/miniDungeons/miniDungeonCatalog.js';
import { createMiniDungeonDirector } from '../../systems/miniDungeons/miniDungeonDirector.js';
import { getPref } from '../../systems/uiPrefs.js';
import { hotspotAtPixel } from '../../systems/riskHotspots.js';
import {
  dungeonModelSet,
  grownModelMatrix,
  modelFoot,
  owDungeonDrawn,
  owDungeonGrow,
  startDungeonLoads,
} from '../../systems/travel/travelDungeonModels.js';
import { transformedAabb } from '../../render/frustum.js';
import { setForestSuppression, clearForestSuppression } from '../treeHost.js';
import { isHearthFlat } from '../../systems/survival/hearth.js';
import { DECOR_SKIP } from '../decor/decorRoom.js';
import { LAND_PROP_FLOATS, LAND_KIND_LAW } from '../../world/lands/landProps.js';
import { LAND_KINDS } from '../../world/lands/landPropMesh.js';
import { GRAHT_TREE_FLOATS } from '../../world/jungle/grahtOaks.js';
import { fireClearing } from '../ghostfenceBuild.js';

const DEG2RAD = Math.PI / 180;
const PIXEL_SIDE = 819.2;
const SPOT_BAND = [0.22, 0.78];
const SPOT_TRIES = 16;
const SPOTTED_HUD_M = 200;
const DISCOVER_M = 90;
const FOE_SPAWN_M = 80;
const COMPASS_REACH_M = 200;
export const MINI_DUNGEON_TRAVEL_INTERRUPT_M = 250;
const OVERWORLD_ICON_M = 15;
const BUCKET_PREFIX = 'minidungeon:';

const DIR_KEY_MAP = Object.freeze({
  north: 'miniDungeons.dir.north',
  'north-east': 'miniDungeons.dir.northEast',
  east: 'miniDungeons.dir.east',
  'south-east': 'miniDungeons.dir.southEast',
  south: 'miniDungeons.dir.south',
  'south-west': 'miniDungeons.dir.southWest',
  west: 'miniDungeons.dir.west',
  'north-west': 'miniDungeons.dir.northWest',
});

/**
 * Returns a localized compass direction string for a scene XZ delta.
 * @param {number} dx
 * @param {number} dz
 * @returns {string}
 */
export function localizedCompassDirection(dx, dz) {
  const word = sceneCompassWord(dx, dz);
  const key = DIR_KEY_MAP[word];
  return key ? t(key, word) : word;
}

const isFoeAlive = (f) => Boolean(f && !f.dead && !(f.entity ? f.entity.health <= 0 : (f.health ?? 1) <= 0));

function meshBottomY(positions) {
  if (!positions?.length) return 0;
  let minY = Infinity;
  for (let i = 1; i < positions.length; i += 3) {
    if (positions[i] < minY) minY = positions[i];
  }
  return Number.isFinite(minY) ? minY : 0;
}

function hashSeedStr(s) {
  let h = 2166136261;
  const str = String(s ?? '');
  for (let i = 0; i < str.length; i++) {
    h ^= str.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return h >>> 0;
}

/**
 * Builds a solid procedural rock/sand island CPU mesh with CW front-face winding.
 * @param {number} seed
 * @param {{ plateauRadius?: number, skirtRadius?: number, deckY?: number, baseY?: number, segments?: number, archive?: number, record?: number }} [opts]
 */
export function buildSeaIslandCpuMesh(seed, opts = {}) {
  const plateauR = Number(opts.plateauRadius) || 9.0;
  const skirtR = Number(opts.skirtRadius) || (plateauR + 7.0);
  const shoreR = plateauR + Math.max(2.5, (skirtR - plateauR) * 0.42);
  const deckY = Number.isFinite(opts.deckY) ? Number(opts.deckY) : 1.35;
  const shoreY = 0.25;
  const baseY = Number.isFinite(opts.baseY) ? Number(opts.baseY) : -4.5;
  const segs = Math.max(12, Math.floor(Number(opts.segments) || 24));
  const archive = Number.isInteger(opts.archive) ? opts.archive : 7;
  const record = Number.isInteger(opts.record) ? opts.record : 3;

  const p1 = ((seed & 0xff) / 255) * Math.PI * 2;
  const p2 = (((seed >>> 8) & 0xff) / 255) * Math.PI * 2;
  const profile = (theta) =>
    1 + 0.14 * Math.sin(3 * theta + p1) + 0.08 * Math.cos(5 * theta + p2);

  // Vertices: 0 = top center, 1..segs = plateau, segs+1..2*segs = shore, 2*segs+1..3*segs = base, 1+3*segs = bottom center
  const botCenter = 1 + segs * 3;
  const vertCount = 2 + segs * 3;
  const positions = new Float32Array(vertCount * 3);
  const normals = new Float32Array(vertCount * 3);
  const uvs = new Float32Array(vertCount * 2);

  positions[0] = 0;
  positions[1] = deckY;
  positions[2] = 0;
  normals[0] = 0;
  normals[1] = 1;
  normals[2] = 0;
  uvs[0] = 0.5;
  uvs[1] = 0.5;

  positions[botCenter * 3] = 0;
  positions[botCenter * 3 + 1] = baseY;
  positions[botCenter * 3 + 2] = 0;
  normals[botCenter * 3] = 0;
  normals[botCenter * 3 + 1] = -1;
  normals[botCenter * 3 + 2] = 0;
  uvs[botCenter * 2] = 0.5;
  uvs[botCenter * 2 + 1] = 0.5;

  for (let i = 0; i < segs; i++) {
    const theta = (i / segs) * Math.PI * 2;
    const c = Math.cos(theta);
    const s = Math.sin(theta);
    const mod = profile(theta);

    const iTop = 1 + i;
    const rxTop = plateauR * mod * c;
    const rzTop = plateauR * mod * s;
    positions[iTop * 3] = rxTop;
    positions[iTop * 3 + 1] = deckY;
    positions[iTop * 3 + 2] = rzTop;
    normals[iTop * 3] = c * 0.18;
    normals[iTop * 3 + 1] = 0.98;
    normals[iTop * 3 + 2] = s * 0.18;
    uvs[iTop * 2] = 0.5 + rxTop * 0.25;
    uvs[iTop * 2 + 1] = 0.5 + rzTop * 0.25;

    const iShore = 1 + segs + i;
    const rxShore = shoreR * mod * c;
    const rzShore = shoreR * mod * s;
    positions[iShore * 3] = rxShore;
    positions[iShore * 3 + 1] = shoreY;
    positions[iShore * 3 + 2] = rzShore;
    normals[iShore * 3] = c * 0.6;
    normals[iShore * 3 + 1] = 0.8;
    normals[iShore * 3 + 2] = s * 0.6;
    uvs[iShore * 2] = (i / segs) * 8;
    uvs[iShore * 2 + 1] = 0.5;

    const iBase = 1 + segs * 2 + i;
    const rxBase = skirtR * mod * c;
    const rzBase = skirtR * mod * s;
    positions[iBase * 3] = rxBase;
    positions[iBase * 3 + 1] = baseY;
    positions[iBase * 3 + 2] = rzBase;
    normals[iBase * 3] = c * 0.78;
    normals[iBase * 3 + 1] = 0.62;
    normals[iBase * 3 + 2] = s * 0.78;
    uvs[iBase * 2] = (i / segs) * 8;
    uvs[iBase * 2 + 1] = 1.5;
  }

  // Left-handed CW winding (+X east, +Y up, +Z north with gl.frontFace(gl.CW)):
  // Top fan: segs tris, two slope bands: segs * 4 tris, bottom cap fan: segs tris -> 6 * segs tris
  const indices = new Uint32Array(segs * 6 * 3);
  let ptr = 0;
  for (let i = 0; i < segs; i++) {
    const next = (i + 1) % segs;
    const t0 = 1 + i;
    const t1 = 1 + next;
    const s0 = 1 + segs + i;
    const s1 = 1 + segs + next;
    const b0 = 1 + segs * 2 + i;
    const b1 = 1 + segs * 2 + next;

    indices[ptr++] = 0;
    indices[ptr++] = t1;
    indices[ptr++] = t0;

    indices[ptr++] = t0;
    indices[ptr++] = t1;
    indices[ptr++] = s1;
    indices[ptr++] = t0;
    indices[ptr++] = s1;
    indices[ptr++] = s0;

    indices[ptr++] = s0;
    indices[ptr++] = s1;
    indices[ptr++] = b1;
    indices[ptr++] = s0;
    indices[ptr++] = b1;
    indices[ptr++] = b0;

    indices[ptr++] = botCenter;
    indices[ptr++] = b0;
    indices[ptr++] = b1;
  }

  return {
    positions,
    normals,
    uvs,
    indices,
    subMeshes: [{
      startIndex: 0,
      primitiveCount: segs * 6,
      textureArchive: archive,
      textureRecord: record,
    }],
  };
}

const CLEAR_RING_RADII = [0.6, 1.1, 1.6, 2.2, 2.9, 3.6, 4.4, 5.4];
const CLEAR_ANGLES_DEG = [0, 30, 60, 90, 120, 150, 180, 210, 240, 270, 300, 330];

/**
 * Finds a nearby XZ position clear of static geometry in `col`.
 * @param {any} col
 * @param {number} origX
 * @param {number} origZ
 * @param {(wx: number, wz: number) => number} groundYAt
 * @param {{ radius?: number, maxGroundDelta?: number, centerX?: number | null, centerZ?: number | null, maxCenterDist?: number }} [opts]
 */
export function findClearSpotXZ(col, origX, origZ, groundYAt, opts = {}) {
  const radius = Number(opts.radius) > 0 ? Number(opts.radius) : 0.75;
  const maxGroundDelta = Number.isFinite(opts.maxGroundDelta) ? Number(opts.maxGroundDelta) : 1.8;
  const centerX = Number.isFinite(opts.centerX) ? Number(opts.centerX) : null;
  const centerZ = Number.isFinite(opts.centerZ) ? Number(opts.centerZ) : null;
  const maxCenterDist = Number.isFinite(opts.maxCenterDist) ? Number(opts.maxCenterDist) : Infinity;

  const isClear = (wx, wz, wy) => {
    if (!Number.isFinite(wy)) return false;
    if (typeof col?.insideSolid === 'function' && col.insideSolid([wx, wy + 0.8, wz])) return false;
    if (typeof col?.sphereOverlaps === 'function') {
      if (col.sphereOverlaps([wx, wy + 0.2 + radius, wz], radius)) return false;
      if (col.sphereOverlaps([wx, wy + 1.25, wz], Math.min(radius, 0.55))) return false;
    }
    return true;
  };

  const origY = groundYAt(origX, origZ);
  if (isClear(origX, origZ, origY)) {
    return { wx: origX, wz: origZ, wy: origY, moved: false };
  }

  for (const r of CLEAR_RING_RADII) {
    for (const deg of CLEAR_ANGLES_DEG) {
      const a = deg * DEG2RAD;
      const candX = origX + Math.sin(a) * r;
      const candZ = origZ + Math.cos(a) * r;
      if (centerX !== null && centerZ !== null && Math.hypot(candX - centerX, candZ - centerZ) > maxCenterDist) {
        continue;
      }
      const candY = groundYAt(candX, candZ);
      if (!Number.isFinite(candY)) continue;
      if (Number.isFinite(origY) && Math.abs(candY - origY) > maxGroundDelta) continue;
      if (isClear(candX, candZ, candY)) {
        return { wx: candX, wz: candZ, wy: candY, moved: true };
      }
    }
  }

  return { wx: origX, wz: origZ, wy: origY, moved: false };
}

/**
 * Grounds a 3D model using multi-corner height sampling on wide footprints,
 * capping slope sink to at most 35% of model height so walls do not float or vanish.
 * @param {(wx: number, wz: number) => number} heightAt
 * @param {number} wx
 * @param {number} wz
 * @param {ArrayLike<number>} positions
 * @param {number} yawRad
 * @param {number} dy
 * @param {number} sinkM
 * @param {number} fallbackY
 */
export function groundModelY(heightAt, wx, wz, positions, yawRad, dy, sinkM, fallbackY) {
  let minX = Infinity;
  let maxX = -Infinity;
  let minY = Infinity;
  let maxY = -Infinity;
  let minZ = Infinity;
  let maxZ = -Infinity;
  for (let i = 0; i < (positions?.length ?? 0); i += 3) {
    const x = positions[i];
    const y = positions[i + 1];
    const z = positions[i + 2];
    if (x < minX) minX = x;
    if (x > maxX) maxX = x;
    if (y < minY) minY = y;
    if (y > maxY) maxY = y;
    if (z < minZ) minZ = z;
    if (z > maxZ) maxZ = z;
  }
  if (!Number.isFinite(minY)) minY = 0;
  if (!Number.isFinite(maxY)) maxY = 1;
  const rawCenter = typeof heightAt === 'function' ? heightAt(wx, wz) : NaN;
  const centerY = Number.isFinite(rawCenter) ? rawCenter : fallbackY;
  const modelH = Math.max(0.1, maxY - minY);

  let minCornerY = centerY;
  if (typeof heightAt === 'function' && (maxX - minX > 2.5 || maxZ - minZ > 2.5)) {
    const c = Math.cos(yawRad);
    const s = Math.sin(yawRad);
    const corners = [
      [minX, minZ],
      [maxX, minZ],
      [minX, maxZ],
      [maxX, maxZ],
    ];
    for (const [lx, lz] of corners) {
      const cx = wx + lx * c + lz * s;
      const cz = wz - lx * s + lz * c;
      const cy = heightAt(cx, cz);
      if (Number.isFinite(cy) && cy < minCornerY) minCornerY = cy;
    }
  }

  const slopeDrop = Math.min(Math.max(0, centerY - minCornerY), modelH * 0.35);
  return (centerY - slopeDrop) + dy - minY - sinkM;
}

function pickCandidateSpot(seed, tryIdx) {
  let h = (seed ^ Math.imul(tryIdx + 1, 0x9e3779b1)) >>> 0;
  h = Math.imul(h ^ (h >>> 16), 0x85ebca6b) >>> 0;
  const a = (h & 0xffff) / 65536;
  const b = ((h >>> 16) & 0xffff) / 65536;
  const span = SPOT_BAND[1] - SPOT_BAND[0];
  return [
    PIXEL_SIDE * (SPOT_BAND[0] + span * a),
    PIXEL_SIDE * (SPOT_BAND[0] + span * b),
  ];
}

function localizedBpName(bp) {
  if (!bp) return 'Unknown';
  return bp.nameKey ? t(bp.nameKey, bp.name || bp.id) : (bp.name || bp.id);
}

const SPOTTED_PROSE_FALLBACK = Object.freeze({
  gatehouse: 'A weathered gatehouse looms about {distance} m to the {direction}.',
  barrow: 'A dark barrow mouth opens about {distance} m to the {direction}.',
  mausoleum: 'Silent stone vaults rise about {distance} m to the {direction}.',
  citadel: 'Sun-scoured ramparts crest the ridge about {distance} m to the {direction}.',
  sanctum: 'Old carved stonework stands about {distance} m to the {direction}.',
  cavern: 'A shadowed hollow splits the slope about {distance} m to the {direction}.',
});

function localizedSpottedLine(bp, dist10, dir) {
  const cat = bp?.category;
  if (cat && SPOTTED_PROSE_FALLBACK[cat]) {
    return t(`miniDungeons.spotted.${cat}`, SPOTTED_PROSE_FALLBACK[cat], {
      distance: String(dist10),
      direction: dir,
    });
  }
  return t('miniDungeons.spotted', 'You see something interesting about {distance} m to the {direction}.', {
    distance: String(dist10),
    direction: dir,
  });
}

function computeStandClearing(bp, site, stand) {
  const isNatural = bp?.natural === true;
  const boxes = [];
  const discs = [];
  let minX = Infinity, minZ = Infinity, maxX = -Infinity, maxZ = -Infinity;
  const growRect = (x0, z0, x1, z1) => {
    if (!Number.isFinite(x0) || !Number.isFinite(z0) || !Number.isFinite(x1) || !Number.isFinite(z1)) return;
    if (x0 < minX) minX = x0;
    if (z0 < minZ) minZ = z0;
    if (x1 > maxX) maxX = x1;
    if (z1 > maxZ) maxZ = z1;
  };
  const addBox = (x0, z0, x1, z1, pad) => {
    const bx0 = x0 - pad, bz0 = z0 - pad, bx1 = x1 + pad, bz1 = z1 + pad;
    boxes.push([bx0, bz0, bx1, bz1]);
    growRect(bx0, bz0, bx1, bz1);
  };
  const addDisc = (lx, lz, r) => {
    if (!Number.isFinite(lx) || !Number.isFinite(lz) || !(r > 0)) return;
    discs.push({ lx, lz, r });
    growRect(lx - r, lz - r, lx + r, lz + r);
  };

  const modelPad = isNatural ? 1.0 : 1.5;
  for (const m of stand.meshes ?? []) {
    const lb = m?.localBox;
    if (!lb?.min || !lb?.max) continue;
    addBox(lb.min[0], lb.min[2], lb.max[0], lb.max[2], modelPad);
  }
  const firePad = isNatural ? 1.8 : 2.0;
  for (const fl of stand.flatSpecs ?? []) {
    if (fl.arch === 210) addDisc(fl.lx, fl.lz, firePad);
  }
  for (const tgt of stand.targetSpecs ?? []) {
    if (tgt.kind === 'container' && tgt.localBox) {
      const cx = (tgt.localBox.min[0] + tgt.localBox.max[0]) * 0.5;
      const cz = (tgt.localBox.min[2] + tgt.localBox.max[2]) * 0.5;
      addDisc(cx, cz, isNatural ? 1.8 : 2.5);
    }
  }
  const siteYaw = Number.isFinite(site?.yaw) ? site.yaw : 0;
  const outYaw = siteYaw + (Number(bp?.exterior?.entrance?.yawDeg) || 0) * DEG2RAD;
  const cosY = Math.cos(outYaw);
  const sinY = Math.sin(outYaw);
  const siteCos = Math.cos(siteYaw);
  const siteSin = Math.sin(siteYaw);
  if (stand.entranceLocalPos) {
    const ex = stand.entranceLocalPos[0];
    const ez = stand.entranceLocalPos[2];
    addDisc(ex + sinY * 2.5, ez + cosY * 2.5, isNatural ? 2.5 : 3.0);
  }
  if (!isNatural && Number.isFinite(site?.lx) && Number.isFinite(site?.lz)) {
    for (const sp of bp?.encounters?.spawnPoints ?? []) {
      const sx = site.lx + (Number(sp.dx) || 0) * siteCos + (Number(sp.dz) || 0) * siteSin;
      const sz = site.lz - (Number(sp.dx) || 0) * siteSin + (Number(sp.dz) || 0) * siteCos;
      addDisc(sx, sz, 1.2);
    }
  }

  if (!Number.isFinite(minX)) return null;

  // Compact grass clearing discs: tight per-structure/cluster discs (up to 8 on large sites), never blanket shaved lawns
  const spanX = maxX - minX;
  const spanZ = maxZ - minZ;
  const grassDiscs = [];
  const pushGrassDisc = (lx, lz, r, maxCount) => {
    if (grassDiscs.length >= maxCount || !Number.isFinite(lx) || !Number.isFinite(lz) || !(r > 0)) return;
    for (let i = 0; i < grassDiscs.length; i++) {
      const g = grassDiscs[i];
      if (Math.hypot(lx - g.lx, lz - g.lz) + r <= g.r + 0.5) return;
    }
    grassDiscs.push({ lx, lz, r });
  };
  if (isNatural) {
    for (let i = 0; i < discs.length && grassDiscs.length < 4; i++) {
      pushGrassDisc(discs[i].lx, discs[i].lz, Math.min(6.0, discs[i].r + 0.5), 4);
    }
  } else if (Math.max(spanX, spanZ) <= 14) {
    const cx = (minX + maxX) * 0.5;
    const cz = (minZ + maxZ) * 0.5;
    const r = Math.min(9.0, Math.max(4.5, Math.hypot(spanX, spanZ) * 0.45));
    pushGrassDisc(cx, cz, r, 4);
    for (const b of boxes) {
      const bx = (b[0] + b[2]) * 0.5;
      const bz = (b[1] + b[3]) * 0.5;
      const br = Math.min(8.5, Math.max(2.5, Math.hypot(b[2] - b[0], b[3] - b[1]) * 0.5));
      pushGrassDisc(bx, bz, br, 4);
    }
  } else {
    const boxDiscs = boxes
      .map((b) => ({
        lx: (b[0] + b[2]) * 0.5,
        lz: (b[1] + b[3]) * 0.5,
        r: Math.min(9.5, Math.max(2.5, Math.hypot(b[2] - b[0], b[3] - b[1]) * 0.5)),
      }))
      .sort((a, b) => b.r - a.r);
    for (const bd of boxDiscs) pushGrassDisc(bd.lx, bd.lz, bd.r, 8);
    if (stand.entranceLocalPos) {
      pushGrassDisc(stand.entranceLocalPos[0] + sinY * 2.5, stand.entranceLocalPos[2] + cosY * 2.5, 3.5, 8);
    }
    for (const d of discs) {
      pushGrassDisc(d.lx, d.lz, Math.min(5.5, d.r + 0.8), 8);
    }
  }

  return { boxes, discs, grassDiscs, aabb: { x0: minX, z0: minZ, x1: maxX, z1: maxZ } };
}

function pointInClearing(clearing, x, z) {
  if (!clearing) return false;
  for (let i = 0; i < clearing.boxes.length; i++) {
    const b = clearing.boxes[i];
    if (x >= b[0] && x <= b[2] && z >= b[1] && z <= b[3]) return true;
  }
  for (let i = 0; i < clearing.discs.length; i++) {
    const d = clearing.discs[i];
    const dx = x - d.lx, dz = z - d.lz;
    if (dx * dx + dz * dz <= d.r * d.r) return true;
  }
  return false;
}

/**
 * Creates the streaming exterior Mini-Dungeons host.
 * @param {Record<string, any>} deps
 */
export function createMiniDungeonsHost(deps) {
  const director = createMiniDungeonDirector();
  /** @type {Map<string, any>} siteId -> live exterior stand */
  const stands = new Map();
  /** @type {Map<string, any>} siteId -> overworld enlarged icon entry */
  const owModels = new Map();
  const _owAt = [0, 0, 0];
  const _hearthTScratch = [0, 0, 0];
  const _grassTScratch = [0, 0, 0];
  const _grassClearingsPool = [];
  const _grassClearingsOut = [];
  const _batchesOut = [];
  const _lightPool = [];
  const _lightsOut = [];
  const _targetPool = [];
  const _targetsOut = [];
  let gen = 0;

  function clearStandVegetation(stand, pixel, tVec) {
    if (!stand?.clearing || !pixel) return;
    stand.pixelRef = pixel;
    const owner = `md:${stand.siteId}`;
    const forest = pixel.forest ?? null;
    stand.suppressedForest = forest;
    if (forest?.groups) {
      const keys = new Set();
      for (const [gk, g] of forest.groups) {
        const centers = g?.centers;
        if (!centers?.length) continue;
        for (let i = 0; i < centers.length; i++) {
          const c = centers[i];
          if (c && pointInClearing(stand.clearing, c[0], c[2])) keys.add(`${gk}#${i}`);
        }
      }
      if (keys.size > 0) {
        setForestSuppression(forest, owner, keys, deps.renderer);
      }
    }
    const lp = pixel.landProps ?? null;
    stand.landPropsRef = lp;
    stand.hiddenLandProps = null;
    if (lp?.props?.length) {
      const pr = lp.props;
      const indices = [];
      for (let i = 0; i < pr.length; i += LAND_PROP_FLOATS) {
        const kindLaw = /** @type {Record<string, { body?: boolean }>} */ (LAND_KIND_LAW)[LAND_KINDS[pr[i + 5]]];
        if (kindLaw?.body) continue;
        if (pointInClearing(stand.clearing, pr[i], pr[i + 2])) {
          const idx = i / LAND_PROP_FLOATS;
          indices.push(idx);
        }
      }
      if (indices.length > 0) {
        if (!lp.hidden) lp.hidden = new Uint8Array(Math.ceil(pr.length / LAND_PROP_FLOATS));
        for (const idx of indices) lp.hidden[idx] = 1;
        stand.hiddenLandProps = { set: lp, indices };
      }
    }
    if (tVec && stand.clearing.aabb) {
      const a = stand.clearing.aabb;
      deps.invalidateGrass?.(tVec[0] + a.x0, tVec[2] + a.z0, tVec[0] + a.x1, tVec[2] + a.z1);
    }
  }

  function restoreStandVegetation(stand) {
    if (!stand) return;
    stand.pixelRef = null;
    stand.landPropsRef = null;
    if (stand.suppressedForest) {
      try {
        clearForestSuppression(stand.suppressedForest, `md:${stand.siteId}`, deps.renderer);
      } catch {
        // Forest already torn down
      }
      stand.suppressedForest = null;
    }
    if (stand.hiddenLandProps) {
      const { set, indices } = stand.hiddenLandProps;
      if (set?.hidden) {
        for (const idx of indices) set.hidden[idx] = 0;
      }
      stand.hiddenLandProps = null;
    }
    if (stand.clearing?.aabb && (stand.builtOrigin || deps.pixelTranslation)) {
      const a = stand.clearing.aabb;
      const t = deps.pixelTranslation?.(stand.px, stand.py) ?? stand.builtOrigin;
      if (t) deps.invalidateGrass?.(t[0] + a.x0, t[2] + a.z0, t[0] + a.x1, t[2] + a.z1);
    }
  }

  function takeDownStand(stand) {
    if (!stand) return;
    stand.ready = false;
    stands.delete(stand.siteId);
    restoreStandVegetation(stand);
    const site = director.getSite(stand.siteId);
    if (site && stand.foes.length > 0) {
      site._liveExteriorFoes = stand.foes.filter(isFoeAlive);
    }
    try {
      deps.collider?.()?.removeBucket?.(`${BUCKET_PREFIX}${stand.siteId}`);
    } catch {
      // Collider already torn down
    }
    for (const m of stand.meshes ?? []) {
      if (m?.ownedGpu && m.gpu) {
        try {
          deps.renderer?.destroyMesh?.(m.gpu);
        } catch {
          // Renderer already torn down
        }
      }
    }
    try {
      stand.hold?.release?.();
    } catch {
      // Hold already released
    }
    stands.delete(stand.siteId);
  }

  function dropOverworldModels() {
    for (const ow of owModels.values()) {
      try { ow.hold?.release?.(); } catch { /* ignore */ }
    }
    owModels.clear();
  }

  function standDown() {
    for (const st of [...stands.values()]) takeDownStand(st);
    dropOverworldModels();
  }

  function destroyAll() {
    for (const s of director.active.values()) delete s._liveExteriorFoes;
    standDown();
    director.clearAll();
  }

  function siteCenterWorld(site) {
    const tVec = deps.pixelTranslation(site.px, site.py);
    const lx = Number.isFinite(site.lx) ? site.lx : 409.6;
    const ly = Number.isFinite(site.ly) ? site.ly : 0;
    const lz = Number.isFinite(site.lz) ? site.lz : 409.6;
    return [tVec[0] + lx, tVec[1] + ly, tVec[2] + lz];
  }

  function chooseSiteSpot(site, { fallbackNearPlayer = false } = {}) {
    const bp = getMiniLocationBlueprint(site?.typeId);
    const col = deps.collider?.();
    if (!site || !bp || !col?.heightAt) return false;
    if (Number.isFinite(site.lx) && Number.isFinite(site.lz)) return true;

    const tVec = deps.pixelTranslation(site.px, site.py);
    const isSea = bp.placement?.mode === 'sea';
    if (isSea) {
      const seaRaw = Number(deps.seaY?.());
      const waterY = Number.isFinite(seaRaw) ? seaRaw : tVec[1];
      if (fallbackNearPlayer) {
        const pPos = deps.playerPos?.() ?? [tVec[0] + 409.6, waterY, tVec[2] + 409.6];
        site.lx = Math.max(32, Math.min(PIXEL_SIDE - 32, (pPos[0] - tVec[0]) + 20));
        site.lz = Math.max(32, Math.min(PIXEL_SIDE - 32, (pPos[2] - tVec[2]) + 20));
      } else {
        const [candX, candZ] = pickCandidateSpot(site.seed, 0);
        site.lx = candX;
        site.lz = candZ;
      }
      site.ly = waterY - tVec[1];
      return true;
    }

    const isSlope = bp.placement?.mode === 'slope';
    const radius = Number(bp.placement?.radius) || 10;
    const maxSlope = Number(bp.placement?.maxSlope) || 1.6;
    const heightAt = (wx, wz) => col.heightAt(wx, wz);
    const pixel = deps.pixelBuilt?.(site.px, site.py) ?? null;
    const fire = fireClearing(site.px, site.py);
    const wodSite = pixel?.wodSite ?? null;
    const lpProps = pixel?.landProps?.props ?? null;
    const grahtTrees = pixel?.grahtOaks?.trees ?? null;

    let bestSpot = null;
    let bestYaw = site.yaw;
    let bestScore = isSlope ? -Infinity : Infinity;

    for (let k = 0; k < SPOT_TRIES; k++) {
      const [candX, candZ] = pickCandidateSpot(site.seed, k);
      if (fire && fire(candX, candZ, radius + 3)) continue;
      if (wodSite) {
        const tx0 = Math.floor((candX - radius) / 6.4), tx1 = Math.floor((candX + radius) / 6.4);
        const tz0 = Math.floor((candZ - radius) / 6.4), tz1 = Math.floor((candZ + radius) / 6.4);
        if (tx1 >= wodSite.xMin && tx0 < wodSite.xMax && tz1 >= wodSite.yMin && tz0 < wodSite.yMax) continue;
      }
      if (lpProps?.length) {
        let hitBody = false;
        const bodyPad = radius + 4;
        const bodyPadSq = bodyPad * bodyPad;
        for (let i = 0; i < lpProps.length; i += LAND_PROP_FLOATS) {
          const kindLaw = /** @type {Record<string, { body?: boolean }>} */ (LAND_KIND_LAW)[LAND_KINDS[lpProps[i + 5]]];
          if (!kindLaw?.body) continue;
          const dx = lpProps[i] - candX, dz = lpProps[i + 2] - candZ;
          if (dx * dx + dz * dz < bodyPadSq) { hitBody = true; break; }
        }
        if (hitBody) continue;
      }
      if (grahtTrees?.length) {
        let hitGraht = false;
        const grahtPad = radius + 6;
        const grahtPadSq = grahtPad * grahtPad;
        for (let i = 0; i < grahtTrees.length; i += GRAHT_TREE_FLOATS) {
          const dx = grahtTrees[i] - candX, dz = grahtTrees[i + 2] - candZ;
          if (dx * dx + dz * dz < grahtPadSq) { hitGraht = true; break; }
        }
        if (hitGraht) continue;
      }
      const wx = tVec[0] + candX;
      const wz = tVec[2] + candZ;
      if (typeof deps.spotOk === 'function' && !deps.spotOk(wx, wz, radius + 3)) continue;

      if (isSlope) {
        const slope = checkCampFootprintSlope(heightAt, wx, wz, radius, 999);
        if (!Number.isFinite(slope.centerHeight) || !Number.isFinite(slope.maxSlopeDelta)) continue;
        // Require a real hillside (1.8m .. 14m rise across footprint)
        if (slope.maxSlopeDelta < 1.8 || slope.maxSlopeDelta > 14) continue;
        const hx0 = heightAt(wx - radius, wz);
        const hx1 = heightAt(wx + radius, wz);
        const hz0 = heightAt(wx, wz - radius);
        const hz1 = heightAt(wx, wz + radius);
        if (![hx0, hx1, hz0, hz1].every(Number.isFinite)) continue;
        const downX = hx0 - hx1;
        const downZ = hz0 - hz1;
        const targetDelta = 4.5;
        const score = -Math.abs(slope.maxSlopeDelta - targetDelta);
        if (score > bestScore) {
          bestScore = score;
          bestSpot = [candX, slope.centerHeight - tVec[1], candZ];
          if (Math.hypot(downX, downZ) > 0.05) {
            bestYaw = Math.atan2(downX, downZ);
          }
        }
      } else {
        const slope = checkCampFootprintSlope(heightAt, wx, wz, radius, maxSlope);
        if (!slope.suitable) continue;
        if (slope.maxSlopeDelta < bestScore) {
          bestScore = slope.maxSlopeDelta;
          bestSpot = [candX, slope.centerHeight - tVec[1], candZ];
        }
      }
    }

    if (!bestSpot && fallbackNearPlayer) {
      const pPos = deps.playerPos?.() ?? [tVec[0] + 409.6, tVec[1], tVec[2] + 409.6];
      const baseX = pPos[0] - tVec[0];
      const baseZ = pPos[2] - tVec[2];
      const angles = [0, Math.PI * 0.25, Math.PI * 0.5, Math.PI * 0.75, Math.PI, -Math.PI * 0.75, -Math.PI * 0.5, -Math.PI * 0.25];
      if (typeof deps.spotOk === 'function') {
        const dists = [14, 24, 40, 64, 96];
        outer: for (const d of dists) {
          for (const ang of angles) {
            const candX = Math.max(32, Math.min(PIXEL_SIDE - 32, baseX + Math.sin(ang) * d));
            const candZ = Math.max(32, Math.min(PIXEL_SIDE - 32, baseZ + Math.cos(ang) * d));
            const wx = tVec[0] + candX;
            const wz = tVec[2] + candZ;
            if (!deps.spotOk(wx, wz, radius + 3)) continue;
            const gy = heightAt(wx, wz);
            if (!Number.isFinite(gy)) continue;
            bestSpot = [candX, gy - tVec[1], candZ];
            break outer;
          }
        }
        // Forced console spawn on a blocked/town pixel: place on the nearest finite non-water ground near the player.
        if (!bestSpot) {
          const seaRaw = Number(deps.seaY?.());
          const forceDists = [18, 28];
          let bestDelta = Infinity;
          for (const d of forceDists) {
            for (const ang of angles) {
              const candX = Math.max(32, Math.min(PIXEL_SIDE - 32, baseX + Math.sin(ang) * d));
              const candZ = Math.max(32, Math.min(PIXEL_SIDE - 32, baseZ + Math.cos(ang) * d));
              const gy = heightAt(tVec[0] + candX, tVec[2] + candZ);
              if (!Number.isFinite(gy)) continue;
              if (Number.isFinite(seaRaw) && gy < seaRaw + 0.5) continue;
              const delta = Math.abs(gy - pPos[1]);
              if (delta < bestDelta) {
                bestDelta = delta;
                bestSpot = [candX, gy - tVec[1], candZ];
              }
            }
          }
        }
      } else {
        const candX = Math.max(32, Math.min(PIXEL_SIDE - 32, baseX + 12));
        const candZ = Math.max(32, Math.min(PIXEL_SIDE - 32, baseZ + 12));
        const gy = heightAt(tVec[0] + candX, tVec[2] + candZ);
        if (Number.isFinite(gy)) bestSpot = [candX, gy - tVec[1], candZ];
      }
    }

    if (!bestSpot) return false;
    site.lx = bestSpot[0];
    site.ly = bestSpot[1];
    site.lz = bestSpot[2];
    site.yaw = bestYaw;
    return true;
  }

  function rebuildStandBatches(stand, tVec) {
    stand.batches.length = 0;
    for (const fl of stand.flatSpecs) {
      const batch = deps.renderer?.createBillboardBatch?.(fl.arch, fl.rec, fl.sz, [[tVec[0] + fl.lx, tVec[1] + fl.ly, tVec[2] + fl.lz]]);
      if (batch) stand.batches.push(batch);
    }
    stand.builtOrigin = [tVec[0], tVec[1], tVec[2]];
  }

  async function buildStand(site) {
    const bp = getMiniLocationBlueprint(site.typeId);
    const pixel = deps.pixelBuilt?.(site.px, site.py);
    const col = deps.collider?.();
    if (!bp || !pixel || !col?.heightAt) return;

    if (!chooseSiteSpot(site)) {
      director.removeSite(site.id);
      return;
    }

    const myGen = ++gen;
    const hold = deps.pipeline.holdPlace('minidungeon', site.id);
    const tVec = deps.pixelTranslation(site.px, site.py);
    const stand = {
      siteId: site.id,
      px: site.px,
      py: site.py,
      gen: myGen,
      hold,
      ready: false,
      failed: false,
      builtOrigin: [tVec[0], tVec[1], tVec[2]],
      meshes: [],
      batches: [],
      flatSpecs: [],
      lightSpecs: [],
      hearthSpecs: [],
      targetSpecs: [],
      foes: [],
      foesPending: 0,
      foesSpawned: false,
      entranceLocalPos: null,
      clearing: null,
      pixelRef: null,
      suppressedForest: null,
      landPropsRef: null,
      hiddenLandProps: null,
    };
    stands.set(site.id, stand);

    const heightAt = (wx, wz) => col.heightAt(wx, wz);

    const baseLocal = trs(site.lx, 0, site.lz, 0, site.yaw * (180 / Math.PI), 0);
    const tr0 = () => deps.pixelTranslation(site.px, site.py);
    const colTr = deps.floatingFrame ? onFloatingFrame(deps.floatingFrame(), tr0) : tr0;
    const bucket = `${BUCKET_PREFIX}${site.id}`;
    const cosY = Math.cos(site.yaw);
    const sinY = Math.sin(site.yaw);
    const toWorldXZ = (dx, dz) => [
      tVec[0] + site.lx + dx * cosY + dz * sinY,
      tVec[2] + site.lz - dx * sinY + dz * cosY,
    ];
    const toLocalXZ = (dx, dz) => [
      site.lx + dx * cosY + dz * sinY,
      site.lz - dx * sinY + dz * cosY,
    ];

    const isSea = bp.placement?.mode === 'sea';
    const seaRaw = isSea ? Number(deps.seaY?.()) : NaN;
    const seaWaterY = Number.isFinite(seaRaw) ? seaRaw : (tVec[1] + site.ly);
    const islandOpts = bp.placement?.island ?? {};
    const seaDeckOffset = Number.isFinite(islandOpts.deckY) ? Number(islandOpts.deckY) : 1.35;
    const seaBaseY = seaWaterY + seaDeckOffset;

    if (isSea) {
      const islandCpu = buildSeaIslandCpuMesh(hashSeedStr(site.id), islandOpts);
      const islArch = islandCpu.subMeshes[0].textureArchive;
      const islRec = islandCpu.subMeshes[0].textureRecord;
      const islTex = await deps.getTexture?.(islArch);
      if (stands.get(site.id) !== stand || stand.gen !== myGen) return;
      if (islTex && islRec < islTex.recordCount) {
        deps.uploadRecord?.(islArch, islRec, { opaque: true });
      }
      const islandGpu = typeof deps.renderer?.createMesh === 'function'
        ? deps.renderer.createMesh(islandCpu)
        : null;
      if (islandGpu && typeof deps.prepare === 'function') {
        await deps.prepare(islandGpu, pixel);
      }
      if (stands.get(site.id) !== stand || stand.gen !== myGen) return;
      const islandLocal = trs(site.lx, seaWaterY - tVec[1], site.lz, 0, site.yaw * (180 / Math.PI), 0);
      if (islandGpu) {
        stand.meshes.push({ gpu: islandGpu, local: islandLocal, matrix: new Float32Array(16), ownedGpu: true });
      }
      col.addMesh?.(bucket, islandCpu.positions, islandCpu.indices, islandLocal, colTr);
    }

    const modelSpecs = [];
    const pileContainers = [];
    const footprints = [];
    if (bp.exterior?.entrance) {
      modelSpecs.push({ ...bp.exterior.entrance, kind: 'entrance' });
    }
    for (const m of bp.exterior?.models ?? []) {
      modelSpecs.push({ ...m, kind: 'prop' });
    }
    for (const c of bp.containers ?? []) {
      if (c.where !== 'exterior') continue;
      if (c.visual === 'pile' || bp.natural === true) {
        pileContainers.push(c);
      } else {
        modelSpecs.push({ ...c, kind: 'container' });
      }
    }

    for (const spec of modelSpecs) {
      let gpu = null;
      try {
        gpu = await hold.getGpuMesh(Number(spec.modelId));
      } catch {
        gpu = null;
      }
      if (stands.get(site.id) !== stand || stand.gen !== myGen) return;
      const cpu = deps.cpuModel?.(Number(spec.modelId));
      if (!gpu || !cpu) continue;

      if (typeof deps.prepare === 'function') {
        await deps.prepare(gpu, pixel);
      }
      if (stands.get(site.id) !== stand || stand.gen !== myGen) return;

      // Replace solid-color 0_50 roof cap on ruined tower (43509) with stone texture 7_3
      if (pixel?.texRemap && !pixel.texRemap.has('0_50') && gpu.subMeshes?.some((sm) => sm.textureArchive === 0 && sm.textureRecord === 50)) {
        const tex7 = await deps.getTexture?.(7);
        if (tex7 && tex7.recordCount > 3) {
          deps.uploadRecord?.(7, 3, { opaque: true });
          pixel.texRemap.set('0_50', pixel.texRemap.get('7_3') ?? '7_3');
        }
      }
      if (stands.get(site.id) !== stand || stand.gen !== myGen) return;

      const curT = deps.pixelTranslation(site.px, site.py);
      const dx = Number(spec.dx) || 0;
      const dz = Number(spec.dz) || 0;
      let wx = curT[0] + site.lx + dx * cosY + dz * sinY;
      let wz = curT[2] + site.lz - dx * sinY + dz * cosY;
      let [lx, lz] = toLocalXZ(dx, dz);
      const bottomY = meshBottomY(cpu.positions);
      const yawRad = site.yaw + (Number(spec.yawDeg) || 0) * DEG2RAD;
      let wy;
      if (spec.kind === 'container') {
        let minX = Infinity;
        let maxX = -Infinity;
        let minZ = Infinity;
        let maxZ = -Infinity;
        for (let i = 0; i < cpu.positions.length; i += 3) {
          if (cpu.positions[i] < minX) minX = cpu.positions[i];
          if (cpu.positions[i] > maxX) maxX = cpu.positions[i];
          if (cpu.positions[i + 2] < minZ) minZ = cpu.positions[i + 2];
          if (cpu.positions[i + 2] > maxZ) maxZ = cpu.positions[i + 2];
        }
        const halfFoot = Number.isFinite(minX) ? Math.max(maxX - minX, maxZ - minZ) * 0.5 : 0.5;
        const groundYAt = (gx, gz) => (isSea
          ? seaBaseY
          : snapPropToGround(heightAt, gx, gz, 0, curT[1] + site.ly));
        const clear = findClearSpotXZ(col, wx, wz, groundYAt, {
          radius: Math.max(0.75, halfFoot + 0.25),
          centerX: isSea ? curT[0] + site.lx : null,
          centerZ: isSea ? curT[2] + site.lz : null,
          maxCenterDist: isSea ? Math.max(3, (Number(islandOpts.plateauRadius) || 9.0) - 1.5) : Infinity,
        });
        wx = clear.wx;
        wz = clear.wz;
        lx = wx - curT[0];
        lz = wz - curT[2];
        const baseG = Number.isFinite(clear.wy) ? clear.wy : (curT[1] + site.ly);
        wy = baseG + (Number(spec.dy) || 0) - bottomY - (Number(spec.sinkM) || 0);
      } else if (isSea) {
        wy = seaBaseY + (Number(spec.dy) || 0) - bottomY - (Number(spec.sinkM) || 0);
      } else {
        wy = groundModelY(
          heightAt,
          wx,
          wz,
          cpu.positions,
          yawRad,
          Number(spec.dy) || 0,
          Number(spec.sinkM) || 0,
          curT[1] + site.ly,
        );
      }
      const ly = wy - curT[1];
      const localMat = trs(lx, ly, lz, 0, yawRad * (180 / Math.PI), 0);

      const localBox = worldAabb(cpu.positions, localMat);
      stand.meshes.push({ gpu, local: localMat, localBox, worldBox: new Float32Array(6), matrix: new Float32Array(16) });
      if (cpu.positions && cpu.indices) {
        col.addMesh?.(bucket, cpu.positions, cpu.indices, localMat, colTr);
      }

      const fpHx = (localBox.max[0] - localBox.min[0]) * 0.5;
      const fpHz = (localBox.max[2] - localBox.min[2]) * 0.5;
      footprints.push({
        lx: (localBox.min[0] + localBox.max[0]) * 0.5,
        lz: (localBox.min[2] + localBox.max[2]) * 0.5,
        r: Math.hypot(fpHx, fpHz),
      });
      if (spec.kind === 'entrance') {
        stand.entranceLocalPos = [lx, ly, lz];
        site._entranceBoxHalf = { hx: fpHx, hz: fpHz };
        stand.targetSpecs.push({
          key: `md:enter:${site.id}`,
          localBox,
          distance: RAY_DISTANCE,
          reach: STATIC_NPC_ACTIVATION_DISTANCE,
          kind: 'entrance',
          siteId: site.id,
        });
      } else if (spec.kind === 'container') {
        stand.targetSpecs.push({
          key: `md:cont:${site.id}:${spec.id}`,
          localBox,
          distance: RAY_DISTANCE,
          reach: TREASURE_ACTIVATION_DISTANCE,
          kind: 'container',
          siteId: site.id,
          containerId: spec.id,
        });
      }
    }

    // Flats & lights
    const flatGroundYAt = (gx, gz) => (isSea
      ? seaBaseY
      : snapPropToGround(heightAt, gx, gz, 0, tVec[1] + site.ly));
    const flatCenterOpts = isSea
      ? {
          centerX: tVec[0] + site.lx,
          centerZ: tVec[2] + site.lz,
          maxCenterDist: Math.max(3, (Number(islandOpts.plateauRadius) || 9.0) - 1.2),
        }
      : {};
    for (const fl of bp.exterior?.flats ?? []) {
      const arch = Number(fl.archive);
      const rec = Number(fl.record) || 0;
      const tex = await deps.getTexture?.(arch);
      if (stands.get(site.id) !== stand || stand.gen !== myGen) return;
      if (!tex || rec >= tex.recordCount) continue;
      deps.uploadRecord?.(arch, rec);
      const sz = billboardSize(tex, rec);
      const curT = deps.pixelTranslation(site.px, site.py);
      const [rawLx, rawLz] = toLocalXZ(Number(fl.dx) || 0, Number(fl.dz) || 0);
      const clear = findClearSpotXZ(col, curT[0] + rawLx, curT[2] + rawLz, flatGroundYAt, {
        radius: Math.max(0.9, (Number(sz?.w) || 0.9) * 0.7),
        ...flatCenterOpts,
      });
      const lx = clear.wx - curT[0];
      const lz = clear.wz - curT[2];
      const wy = (Number.isFinite(clear.wy) ? clear.wy : (curT[1] + site.ly)) + (Number(fl.dy) || 0);
      const ly = wy - curT[1];
      stand.flatSpecs.push({ arch, rec, sz, lx, ly, lz });
      if (isHearthFlat(arch, rec) && Number.isFinite(lx) && Number.isFinite(ly) && Number.isFinite(lz)) {
        const hw = Number(sz?.w) || 1;
        const hh = Number(sz?.h) || 1;
        stand.hearthSpecs.push({ lx, ly: ly + hh * 0.5, lz, footY: ly, w: hw, h: hh });
      }
      if (fl.light && Number.isFinite(lx) && Number.isFinite(ly) && Number.isFinite(lz)) {
        const range = Number(fl.light.range) || 12;
        const color = Array.isArray(fl.light.color) ? fl.light.color : [1.0, 0.72, 0.38];
        stand.lightSpecs.push({ lx, ly: ly + 0.75, lz, range, color });
      }
    }

    for (const c of pileContainers) {
      const arch = Number(c.archive) || 216;
      const rec = Number.isInteger(c.record) ? c.record : (c.role === 'main' ? 0 : 26);
      const tex = await deps.getTexture?.(arch);
      if (stands.get(site.id) !== stand || stand.gen !== myGen) return;
      if (!tex || rec >= tex.recordCount) continue;
      deps.uploadRecord?.(arch, rec);
      const sz = billboardSize(tex, rec);
      const curT = deps.pixelTranslation(site.px, site.py);
      const [rawLx, rawLz] = toLocalXZ(Number(c.dx) || 0, Number(c.dz) || 0);
      const clear = findClearSpotXZ(col, curT[0] + rawLx, curT[2] + rawLz, flatGroundYAt, {
        radius: Math.max(0.8, (Number(sz?.w) || 0.8) * 0.65),
        ...flatCenterOpts,
      });
      const lx = clear.wx - curT[0];
      const lz = clear.wz - curT[2];
      const wy = (Number.isFinite(clear.wy) ? clear.wy : (curT[1] + site.ly)) + (Number(c.dy) || 0);
      const ly = wy - curT[1];
      stand.flatSpecs.push({ arch, rec, sz, lx, ly, lz });
      const hw = Math.max(0.35, (Number(sz?.w) || 0.7) * 0.5);
      const h = Math.max(0.5, Number(sz?.h) || 0.7);
      stand.targetSpecs.push({
        key: `md:cont:${site.id}:${c.id}`,
        localBox: { min: [lx - hw, ly, lz - hw], max: [lx + hw, ly + h, lz + hw] },
        distance: RAY_DISTANCE,
        reach: TREASURE_ACTIVATION_DISTANCE,
        kind: 'container',
        siteId: site.id,
        containerId: c.id,
      });
    }

    site._propFootprints = footprints;
    stand.clearing = computeStandClearing(bp, site, stand);
    const readyT = deps.pixelTranslation(site.px, site.py);
    rebuildStandBatches(stand, readyT);
    if (baseLocal[15] !== 1) return;
    stand.ready = true;
    clearStandVegetation(stand, pixel, readyT);

    const pPos = deps.playerPos?.();
    if (pPos) {
      const curT = deps.pixelTranslation(site.px, site.py);
      const cx = curT[0] + site.lx;
      const cz = curT[2] + site.lz;
      const rescueR = Math.max(14, (Number(bp.placement?.radius) || 10) + 4);
      if (Math.hypot(pPos[0] - cx, pPos[2] - cz) < rescueR) {
        const stuck = (typeof col?.insideSolid === 'function' && col.insideSolid([pPos[0], pPos[1] + 0.9, pPos[2]])) ||
          (typeof col?.sphereOverlaps === 'function' &&
            (col.sphereOverlaps([pPos[0], pPos[1] + 0.65, pPos[2]], 0.45) ||
              col.sphereOverlaps([pPos[0], pPos[1] + 1.35, pPos[2]], 0.45)));
        if (stuck) {
          if (bp.kind === 'underground') {
            const safe = computeSafeExitLanding(site.id, col);
            if (safe) {
              deps.placeFeet?.([safe.pos[0], safe.pos[1] - 0.75, safe.pos[2]], safe.yaw);
            }
          } else {
            const groundYAt = (gx, gz) => (isSea ? seaBaseY : (col?.heightAt?.(gx, gz) ?? (curT[1] + site.ly)));
            const clear = findClearSpotXZ(col, pPos[0], pPos[2], groundYAt, { radius: 0.65 });
            if (clear.moved && Number.isFinite(clear.wy)) {
              deps.placeFeet?.([clear.wx, clear.wy + 0.25, clear.wz], null);
            }
          }
        }
      }
    }
  }

  function spawnExteriorFoesForSite(site, stand) {
    if (stand.foesSpawned || !site.hostile || site.foesAlive <= 0) return;
    stand.foesSpawned = true;
    if (Array.isArray(site._liveExteriorFoes) && site._liveExteriorFoes.length > 0) {
      const alivePrev = site._liveExteriorFoes.filter(isFoeAlive);
      site._liveExteriorFoes = null;
      if (alivePrev.length > 0) {
        stand.foes.push(...alivePrev);
        return;
      }
    }
    const bp = getMiniLocationBlueprint(site.typeId);
    if (!bp || (bp.kind !== 'overworld' && bp.kind !== 'sea_island')) return;

    const tVec = deps.pixelTranslation(site.px, site.py);
    const col = deps.collider?.();
    const cosY = Math.cos(site.yaw);
    const sinY = Math.sin(site.yaw);
    const sps = bp.encounters?.spawnPoints?.length ? bp.encounters.spawnPoints : [{ dx: 0, dz: 2.5 }];
    const count = Math.min(site.foesAlive, site.roster.length || site.foesAlive);
    const isSea = bp.kind === 'sea_island';
    const seaRaw = isSea ? Number(deps.seaY?.()) : NaN;
    const deckOffset = Number.isFinite(bp.placement?.island?.deckY)
      ? Number(bp.placement.island.deckY)
      : (Number(bp.placement?.deckY) || 1.35);
    const deckY = (Number.isFinite(seaRaw) ? seaRaw : (tVec[1] + site.ly)) + deckOffset;

    for (let i = 0; i < count; i++) {
      const sp = sps[i % sps.length];
      const rawX = tVec[0] + site.lx + (Number(sp.dx) || 0) * cosY + (Number(sp.dz) || 0) * sinY;
      const rawZ = tVec[2] + site.lz - (Number(sp.dx) || 0) * sinY + (Number(sp.dz) || 0) * cosY;
      const foeGroundY = (gx, gz) => (isSea ? deckY : (col?.heightAt?.(gx, gz) ?? (tVec[1] + site.ly)));
      const foeClearOpts = isSea
        ? {
            radius: 0.55,
            centerX: tVec[0] + site.lx,
            centerZ: tVec[2] + site.lz,
            maxCenterDist: Math.max(3, (Number(bp.placement?.island?.plateauRadius) || 9.0) - 2.0),
          }
        : { radius: 0.55 };
      const clear = findClearSpotXZ(col, rawX, rawZ, foeGroundY, foeClearOpts);
      const wx = clear.wx;
      const wz = clear.wz;
      const wy = isSea ? deckY + 0.35 : (Number.isFinite(clear.wy) ? clear.wy : (tVec[1] + site.ly));
      const entry = site.roster?.[i];
      const mob = entry?.mobileType ?? 136;
      stand.foesPending += 1;
      Promise.resolve(
        deps.spawnExteriorFoe?.(mob, [wx, wy, wz], {
          yaw: site.yaw + i * 0.7,
          loose: true,
          hostile: true,
          transient: true,
          feetGiven: true,
          ...(entry?.isLeader ? { eliteFoe: true } : {}),
        }),
      )
        .then((rec) => {
          if (rec && rec.ai && rec.entity) {
            rec._miniDungeonId = site.id;
            stand.foes.push(rec);
          }
        })
        .catch(() => {})
        .finally(() => {
          stand.foesPending = Math.max(0, stand.foesPending - 1);
        });
    }
  }

  const _pixelCheckCache = new WeakMap();
  const _drawTrans = new Float32Array([1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1]);

  function frame() {
    const built = deps.built?.();
    if (!built) return;
    const nowMin = Math.floor(deps.worldMinutes?.() ?? 0);
    const playerLevel = deps.playerLevel?.() ?? 1;
    const playerGender = deps.playerGender?.() ?? 'male';
    const pPos = deps.playerPos?.();
    const mdGen = director.gen ?? 0;

    // 1. Consider built wilderness and ocean pixels
    for (const p of built.values()) {
      if (!p || p.homeTown || p.hasLocation || p.wodSite) continue;
      if (typeof deps.hasLocationAtPixel === 'function' && deps.hasLocationAtPixel(p.px, p.py)) continue;
      const cached = _pixelCheckCache.get(p);
      if (
        cached &&
        cached.gen === mdGen &&
        !cached.wasDisabled &&
        nowMin < cached.untilMin &&
        !director.getSiteByPixel(p.px, p.py)
      ) {
        continue;
      }
      const isOcean = Boolean(deps.isOceanPixel?.(p.px, p.py));
      const climateBase = deps.climateBaseAtPixel?.(p.px, p.py) ?? 300;
      const provinceKey = deps.provinceKeyAtPixel?.(p.px, p.py) ?? null;
      const regionIndex = deps.regionIndexAtPixel?.(p.px, p.py) ?? null;
      const inRiskHotspot = !isOcean && Number.isInteger(regionIndex)
        ? Boolean(hotspotAtPixel(p.px, p.py, regionIndex, deps.hotspotCtx?.()))
        : false;
      const site = director.considerPixel({
        px: p.px,
        py: p.py,
        climateBase,
        hasLocation: false,
        isOcean,
        nowMinutes: nowMin,
        playerLevel,
        playerGender,
        provinceKey,
        regionIndex,
        inRiskHotspot,
      });
      if (!site) {
        const until = director.cooldowns.get(`${p.px},${p.py}`);
        _pixelCheckCache.set(p, {
          untilMin: until ?? (nowMin + 1440),
          gen: mdGen,
          wasDisabled: until == null,
        });
      } else {
        _pixelCheckCache.delete(p);
      }
    }

    // 2. Ensure active sites on built pixels have stands, and check distances
    for (const site of director.active.values()) {
      const pixel = built.get(`${site.px},${site.py}`);
      let stand = stands.get(site.id);
      if (pixel && !stand) {
        buildStand(site).catch((err) => console.warn('[miniDungeons] buildStand', err?.message ?? err));
        stand = stands.get(site.id);
      } else if (!pixel && stand) {
        takeDownStand(stand);
        stand = null;
      }

      if (!stand?.ready || !pPos) continue;
      const curT = deps.pixelTranslation(stand.px, stand.py);
      if (
        stand.clearing &&
        (stand.pixelRef !== pixel ||
          stand.suppressedForest !== (pixel.forest ?? null) ||
          stand.landPropsRef !== (pixel.landProps ?? null))
      ) {
        clearStandVegetation(stand, pixel, curT);
      }
      if (
        Math.abs(curT[0] - stand.builtOrigin[0]) > 0.01 ||
        Math.abs(curT[1] - stand.builtOrigin[1]) > 0.01 ||
        Math.abs(curT[2] - stand.builtOrigin[2]) > 0.01
      ) {
        rebuildStandBatches(stand, curT);
      }

      const bp = getMiniLocationBlueprint(site.typeId);
      const [cx, , cz] = siteCenterWorld(site);
      const dx = cx - pPos[0];
      const dz = cz - pPos[2];
      const dist = Math.hypot(dx, dz);

      if (dist <= SPOTTED_HUD_M && director.markSpottedHud(site.id)) {
        const dist10 = Math.max(10, Math.round(dist / 10) * 10);
        const dir = localizedCompassDirection(dx, dz);
        hudText(localizedSpottedLine(bp, dist10, dir), 5 * Math.max(1, timeScale()));
      }
      if (dist <= DISCOVER_M) {
        director.markDiscovered(site.id);
      }
      if (dist <= FOE_SPAWN_M && (bp?.kind === 'overworld' || bp?.kind === 'sea_island') && site.hostile && !stand.foesSpawned) {
        spawnExteriorFoesForSite(site, stand);
      }
      if (stand.foesSpawned && site.foesAlive > 0) {
        const alive = stand.foesPending + stand.foes.filter((f) => isFoeAlive(f)).length;
        if (alive !== site.foesAlive) {
          const res = director.setFoesAlive(site.id, alive);
          if (res.justCleared && bp) {
            hudText(t('miniDungeons.cleared', '{name} cleared!', { name: localizedBpName(bp) }));
          }
        }
      }
    }

    // 3. Prune far unloaded sites
    const removed = director.pruneFar(pPos, built, (px, py) => deps.pixelTranslation(px, py));
    for (const id of removed) {
      const st = stands.get(id);
      if (st) takeDownStand(st);
    }
  }

  function draw(renderer, cull = null) {
    if (!renderer?.drawMesh) return;
    for (const st of stands.values()) {
      if (!st.ready) continue;
      const pixel = deps.pixelBuilt?.(st.px, st.py);
      if (!pixel) continue;
      if (st.baseRemap !== pixel.texRemap) {
        st.baseRemap = pixel.texRemap;
        st.texRemap = new Map(pixel.texRemap ?? []);
        st.texRemap.set('0_50', st.texRemap.get('112_0') ?? '112_0');
      }
      const tVec = deps.pixelTranslation(st.px, st.py);
      _drawTrans[12] = tVec[0]; _drawTrans[13] = tVec[1]; _drawTrans[14] = tVec[2];
      for (const m of st.meshes) {
        if (cull && m.localBox && m.worldBox) {
          const wb = m.worldBox;
          wb[0] = m.localBox.min[0] + tVec[0];
          wb[1] = m.localBox.min[1] + tVec[1];
          wb[2] = m.localBox.min[2] + tVec[2];
          wb[3] = m.localBox.max[0] + tVec[0];
          wb[4] = m.localBox.max[1] + tVec[1];
          wb[5] = m.localBox.max[2] + tVec[2];
          if (cull(wb) === DECOR_SKIP) continue;
        }
        multiply(_drawTrans, m.local, m.matrix);
        renderer.drawMesh(m.gpu, m.matrix, st.texRemap);
      }
    }
  }

  function billboardBatches() {
    let n = 0;
    for (const st of stands.values()) {
      if (!st.ready) continue;
      for (const b of st.batches) _batchesOut[n++] = b;
    }
    _batchesOut.length = n;
    return _batchesOut;
  }

  function lights() {
    let n = 0;
    for (const st of stands.values()) {
      if (!st.ready) continue;
      const tVec = deps.pixelTranslation(st.px, st.py);
      for (const l of st.lightSpecs) {
        const x = tVec[0] + l.lx;
        const y = tVec[1] + l.ly;
        const z = tVec[2] + l.lz;
        if (!Number.isFinite(x) || !Number.isFinite(y) || !Number.isFinite(z)) continue;
        const obj = _lightPool[n] ?? (_lightPool[n] = { x: 0, y: 0, z: 0, range: 12, color: null });
        obj.x = x; obj.y = y; obj.z = z;
        obj.range = l.range; obj.color = l.color;
        _lightsOut[n++] = adoptLight(obj, l);
      }
    }
    _lightsOut.length = n;
    return _lightsOut;
  }

  function targets() {
    let n = 0;
    for (const st of stands.values()) {
      if (!st.ready) continue;
      const tVec = deps.pixelTranslation(st.px, st.py);
      for (const tgt of st.targetSpecs) {
        const b = tgt.localBox;
        let obj = _targetPool[n];
        if (!obj) {
          obj = { key: '', distance: 0, reach: 0, kind: '', siteId: '', containerId: undefined, aabb: { min: [0, 0, 0], max: [0, 0, 0] } };
          _targetPool[n] = obj;
        }
        obj.key = tgt.key;
        obj.distance = tgt.distance;
        obj.reach = tgt.reach;
        obj.kind = tgt.kind;
        obj.siteId = tgt.siteId;
        obj.containerId = tgt.containerId;
        obj.aabb.min[0] = b.min[0] + tVec[0];
        obj.aabb.min[1] = b.min[1] + tVec[1];
        obj.aabb.min[2] = b.min[2] + tVec[2];
        obj.aabb.max[0] = b.max[0] + tVec[0];
        obj.aabb.max[1] = b.max[1] + tVec[1];
        obj.aabb.max[2] = b.max[2] + tVec[2];
        _targetsOut[n++] = obj;
      }
    }
    _targetsOut.length = n;
    return _targetsOut;
  }

  function forEachHearth(cb) {
    if (typeof cb !== 'function') return;
    for (const st of stands.values()) {
      if (!st.ready || !st.hearthSpecs?.length) continue;
      const tVec = deps.pixelTranslation(st.px, st.py, _hearthTScratch);
      for (const h of st.hearthSpecs) {
        cb(tVec[0] + h.lx, tVec[1] + h.ly, tVec[2] + h.lz, tVec[1] + h.footY, h.w, h.h);
      }
    }
  }

  function grassClearings() {
    let n = 0;
    for (const st of stands.values()) {
      if (!st.ready || !st.clearing?.grassDiscs?.length) continue;
      const tVec = deps.pixelTranslation(st.px, st.py, _grassTScratch);
      for (const d of st.clearing.grassDiscs) {
        const obj = _grassClearingsPool[n] ?? (_grassClearingsPool[n] = { x: 0, z: 0, r: 0 });
        obj.x = tVec[0] + d.lx;
        obj.z = tVec[2] + d.lz;
        obj.r = d.r;
        _grassClearingsOut[n++] = obj;
      }
    }
    _grassClearingsOut.length = n;
    return n > 0 ? _grassClearingsOut : null;
  }

  function hoverName(key) {
    if (typeof key !== 'string' || !key.startsWith('md:')) return null;
    const parts = key.split(':');
    const site = director.getSite(parts[2]);
    if (!site) return null;
    const bp = getMiniLocationBlueprint(site.typeId);
    if (parts[1] === 'enter') {
      return {
        title: localizedBpName(bp),
        subs: [t('miniDungeons.enterSub', 'Enter')],
      };
    }
    if (parts[1] === 'cont') {
      const cont = site.containers.find((c) => c.id === parts[3]);
      if (!cont) return null;
      const isPile = bp?.natural === true || cont.visual === 'pile';
      const locked = Number(cont.lockValue) > 0 && !cont.unlocked;
      return {
        title: isPile
          ? (cont.role === 'main' ? t('miniDungeons.pileMain', 'Loot Pile') : t('miniDungeons.pileSide', 'Scattered Belongings'))
          : (cont.role === 'main' ? t('miniDungeons.chestMain', 'Strongbox') : t('miniDungeons.chestSide', 'Supply Crate')),
        subs: locked ? [t('miniDungeons.lockedTag', 'Locked'), localizedBpName(bp)] : [localizedBpName(bp)],
      };
    }
    return null;
  }

  function activate(key) {
    if (typeof key !== 'string' || !key.startsWith('md:')) return false;
    const parts = key.split(':');
    const site = director.getSite(parts[2]);
    if (!site) return false;
    const bp = getMiniLocationBlueprint(site.typeId);
    if (parts[1] === 'enter') {
      const stand = stands.get(site.id);
      const pos = stand?.entranceLocalPos
        ? (() => {
            const tVec = deps.pixelTranslation(stand.px, stand.py);
            return [tVec[0] + stand.entranceLocalPos[0], tVec[1] + stand.entranceLocalPos[1], tVec[2] + stand.entranceLocalPos[2]];
          })()
        : siteCenterWorld(site);
      deps.enterMiniDungeon?.(site, { worldPos: pos, yaw: site.yaw });
      return true;
    }
    if (parts[1] === 'cont') {
      const cont = site.containers.find((c) => c.id === parts[3]);
      if (!cont) return false;
      const openContainerLoot = () => {
        const res = director.markContainerOpened(site.id, cont.id);
        if (res.justCleared && bp) {
          hudText(t('miniDungeons.cleared', '{name} cleared!', { name: localizedBpName(bp) }));
        }
        if (typeof deps.openLootList === 'function') {
          const isPile = bp?.natural === true || cont.visual === 'pile';
          const title = isPile
            ? (cont.role === 'main' ? t('miniDungeons.pileMain', 'Loot Pile') : t('miniDungeons.pileSide', 'Scattered Belongings'))
            : (cont.role === 'main' ? t('miniDungeons.chestMain', 'Strongbox') : t('miniDungeons.chestSide', 'Supply Crate'));
          deps.openLootList(cont.items, {
            items: cont.items,
            title,
            onChanged: () => {},
          });
        }
      };
      if (Number(cont.lockValue) > 0 && !cont.unlocked && typeof deps.unlockContainer === 'function') {
        deps.unlockContainer({
          site,
          cont,
          onUnlocked: () => {
            director.markContainerUnlocked(site.id, cont.id);
            openContainerLoot();
          },
        });
        return true;
      }
      openContainerLoot();
      return true;
    }
    return false;
  }

  function compassMarks(feet) {
    if (!feet) return [];
    const out = [];
    for (const site of director.active.values()) {
      if (!site.spottedHud && !site.discovered) continue;
      const [cx, , cz] = siteCenterWorld(site);
      const d = Math.hypot(cx - feet[0], cz - feet[2]);
      if (d > COMPASS_REACH_M) continue;
      out.push({
        profession: site.cleared ? 'minidungeon_cleared' : 'minidungeon',
        at: [cx, 0, cz],
        d,
        reach: COMPASS_REACH_M,
      });
    }
    return out;
  }

  function overworldMarks() {
    const out = [];
    for (const site of director.active.values()) {
      const bp = getMiniLocationBlueprint(site.typeId);
      const [cx, cy, cz] = siteCenterWorld(site);
      const label = site.discovered ? localizedBpName(bp) : '?';
      out.push({
        key: `md:${site.id}`,
        at: [cx, cy + 2, cz],
        label,
        ...(site.cleared ? { sub: t('miniDungeons.clearedTag', 'Cleared') } : {}),
        kind: site.cleared ? 'lair' : 'place dungeon',
        ...(!site.discovered && !site.cleared && site.hostile && (bp?.kind === 'overworld' || bp?.kind === 'sea_island')
          ? { hostileUndiscoveredCamp: true }
          : {}),
      });
    }
    return out;
  }

  function loadOwModel(site) {
    const bp = getMiniLocationBlueprint(site.typeId);
    const modelId = Number(bp?.overworldIcon?.modelId) || 43509;
    const e = {
      key: site.id,
      px: site.px,
      py: site.py,
      ready: false,
      gpu: null,
      local: null,
      box: null,
      h: 0,
      texRemap: new Map(),
      matrix: new Float32Array(16),
      hold: deps.pipeline.holdPlace('owminidungeon', site.id),
    };
    owModels.set(site.id, e);
    (async () => {
      const gpu = await e.hold.getGpuMesh(modelId);
      const cpu = deps.cpuModel?.(modelId);
      if (!gpu || !cpu || owModels.get(site.id) !== e) return;
      const pixel = deps.pixelBuilt?.(site.px, site.py);
      if (pixel && typeof deps.prepare === 'function') {
        await deps.prepare(gpu, pixel);
      }
      if (owModels.get(site.id) !== e) return;
      const local = trs(site.lx ?? 409.6, 0, site.lz ?? 409.6, 0, site.yaw * (180 / Math.PI), 0);
      const box = transformedAabb(deps.archAabb?.(modelId, cpu.positions) ?? [-2, 0, -2, 2, 4, 2], local);
      const h = Math.max(0.5, box[4] - Math.max(0, box[1]));
      Object.assign(e, { ready: true, gpu, local, box, h, texRemap: pixel?.texRemap ?? e.texRemap });
    })().catch(() => {});
  }

  function drawOverworldModels(eye, up, blend) {
    if (!eye) return;
    const pPos = deps.playerPos?.() ?? [0, 0, 0];
    const candidates = [];
    for (const s of director.active.values()) {
      const [cx, , cz] = siteCenterWorld(s);
      candidates.push({ key: s.id, d: Math.hypot(cx - pPos[0], cz - pPos[2]), site: s });
    }
    const list = dungeonModelSet(candidates, 8);
    const keep = new Set(list.map((g) => g.key));
    startDungeonLoads(list, owModels, up, (g) => loadOwModel(g.site), 1);
    for (const [k, e] of owModels) {
      if (!keep.has(k)) {
        e.hold?.release?.();
        owModels.delete(k);
      }
    }
    for (const e of owModels.values()) {
      if (!e.ready) continue;
      const site = director.getSite(e.key);
      if (!site) continue;
      const tVec = deps.pixelTranslation(site.px, site.py);
      const foot = (e.foot ??= modelFoot(e.box));
      _owAt[0] = tVec[0] + foot[0];
      _owAt[1] = tVec[1] + (site.ly ?? 0);
      _owAt[2] = tVec[2] + foot[2];
      const fullGrow = Math.max(1, Math.min(12, OVERWORLD_ICON_M / e.h));
      const g = 1 + (fullGrow - 1) * (Number.isFinite(blend) ? Math.max(0, Math.min(1, blend)) : 1);
      if (!owDungeonDrawn(g, true)) continue;
      deps.renderer?.drawMesh?.(e.gpu, grownModelMatrix(e.local, e.box, _owAt, g, e.matrix), e.texRemap, { noShadow: true });
    }
  }

  function forceSpawnHere(typeId, forcedHostile = null, forcedGroupId = null) {
    const pxInfo = deps.currentPixel?.();
    if (!pxInfo) return null;
    const old = director.getSiteByPixel(pxInfo.x, pxInfo.y);
    if (old && stands.has(old.id)) takeDownStand(stands.get(old.id));
    const climateBase = deps.climateBaseAtPixel?.(pxInfo.x, pxInfo.y) ?? 300;
    const regionIndex = deps.regionIndexAtPixel?.(pxInfo.x, pxInfo.y) ?? null;
    const inRiskHotspot = Number.isInteger(regionIndex)
      ? Boolean(hotspotAtPixel(pxInfo.x, pxInfo.y, regionIndex, deps.hotspotCtx?.()))
      : false;
    const nowMin = Math.floor(deps.worldMinutes?.() ?? 0);
    const site = director.forceSpawn({
      px: pxInfo.x,
      py: pxInfo.y,
      typeId,
      climateBase,
      nowMinutes: nowMin,
      playerLevel: deps.playerLevel?.() ?? 1,
      playerGender: deps.playerGender?.() ?? 'male',
      regionIndex,
      inRiskHotspot,
      forcedHostile,
      forcedGroupId,
    });
    if (site) {
      const placed = chooseSiteSpot(site, { fallbackNearPlayer: true });
      if (!placed) {
        director.removeSite(site.id);
        return null;
      }
      frame();
    }
    return site;
  }

  function teleportToActive(typeId = null) {
    let target = null;
    if (typeId) {
      const cur = deps.currentPixel?.() ?? null;
      let latest = null;
      for (const s of director.active.values()) {
        if (s.typeId !== typeId) continue;
        if (cur && s.px === cur.x && s.py === cur.y) target = s;
        latest = s;
      }
      if (!target) target = latest;
      if (!target) target = forceSpawnHere(typeId, null);
    } else {
      const pPos = deps.playerPos?.() ?? [0, 0, 0];
      let bestD = Infinity;
      for (const s of director.active.values()) {
        const [cx, , cz] = siteCenterWorld(s);
        const d = Math.hypot(cx - pPos[0], cz - pPos[2]);
        if (d < bestD) {
          bestD = d;
          target = s;
        }
      }
    }
    if (!target) return { ok: false, message: 'No active mini-location found.' };
    const [cx, cy, cz] = siteCenterWorld(target);
    const bp = getMiniLocationBlueprint(target.typeId);
    const col = deps.collider?.();
    if (bp?.kind === 'sea_island') {
      const seaRaw = Number(deps.seaY?.());
      const deckOffset = Number.isFinite(bp.placement?.island?.deckY)
        ? Number(bp.placement.island.deckY)
        : (Number(bp.placement?.deckY) || 1.35);
      const deckY = (Number.isFinite(seaRaw) ? seaRaw : cy) + deckOffset;
      const rawX = cx + Math.sin(target.yaw) * 2.0;
      const rawZ = cz + Math.cos(target.yaw) * 2.0;
      const clear = findClearSpotXZ(col, rawX, rawZ, () => deckY, { radius: 0.55 });
      deps.placeFeet?.([clear.wx, deckY + 0.35, clear.wz], Math.atan2(cx - clear.wx, cz - clear.wz));
    } else if (bp?.kind === 'underground') {
      const stand = stands.get(target.id);
      if (stand?.ready || target._entranceBoxHalf) {
        const safe = computeSafeExitLanding(target.id, col);
        if (safe) {
          deps.placeFeet?.([safe.pos[0], safe.pos[1] - 0.75, safe.pos[2]], Math.atan2(cx - safe.pos[0], cz - safe.pos[2]));
        }
      } else {
        const dist = bp.exterior?.entrance?.modelId === 43600 ? 4.0 : 9.5;
        const rawX = cx + Math.sin(target.yaw) * dist;
        const rawZ = cz + Math.cos(target.yaw) * dist;
        const clear = findClearSpotXZ(col, rawX, rawZ, (gx, gz) => col?.heightAt?.(gx, gz) ?? cy, { radius: 0.55 });
        const wy = Number.isFinite(clear.wy) ? clear.wy : cy;
        deps.placeFeet?.([clear.wx, wy + 0.25, clear.wz], Math.atan2(cx - clear.wx, cz - clear.wz));
      }
    } else {
      const dist = bp?.entranceSite ? 14.5 : 7.0;
      const rawX = cx + Math.sin(target.yaw) * dist;
      const rawZ = cz + Math.cos(target.yaw) * dist;
      const clear = findClearSpotXZ(col, rawX, rawZ, (gx, gz) => col?.heightAt?.(gx, gz) ?? cy, { radius: 0.55 });
      const wy = Number.isFinite(clear.wy) ? clear.wy : cy;
      deps.placeFeet?.([clear.wx, wy + 0.25, clear.wz], Math.atan2(cx - clear.wx, cz - clear.wz));
    }
    const groupLabel = target.encounterGroupId ? ` [${target.encounterGroupId}]` : '';
    return { ok: true, message: `Teleported to ${target.typeId} (${target.hostile ? `${target.foesAlive} foes${groupLabel}` : 'safe'}).` };
  }

  function nearbyTravelInterrupt(pPos, radiusM = MINI_DUNGEON_TRAVEL_INTERRUPT_M, ignoredIds = null) {
    if (!pPos) return null;
    const stopMode = getPref('miniDungeonTravelStop') ?? 'delves';
    if (stopMode === 'off') return null;
    let best = null;
    let bestDist = Infinity;
    for (const site of director.active.values()) {
      if (site.cleared) continue;
      if (ignoredIds?.has?.(site.id)) continue;
      if (!Number.isFinite(site.lx) || !Number.isFinite(site.lz)) continue;
      const [cx, cy, cz] = siteCenterWorld(site);
      const dx = cx - pPos[0];
      const dz = cz - pPos[2];
      const dist = Math.hypot(dx, dz);
      if (dist > radiusM || dist >= bestDist) continue;
      bestDist = dist;
      best = { site, cx, cy, cz, dx, dz, dist };
    }
    if (!best) return null;
    const { site, cx, cy, cz, dx, dz, dist } = best;
    const bp = getMiniLocationBlueprint(site.typeId);
    const shouldPrompt = stopMode === 'all' || (stopMode === 'delves' && bp?.kind === 'underground');
    const promptMode = shouldPrompt ? 'prompt' : 'toast';
    const dist10 = Math.max(10, Math.round(dist / 10) * 10);
    const direction = localizedCompassDirection(dx, dz);
    const stand = stands.get(site.id);
    const col = deps.collider?.();
    let standoff = Math.max(12, (Number(bp?.placement?.radius) || 10) + 4);
    if (stand?.clearing?.aabb) {
      const a = stand.clearing.aabb;
      const tVec = deps.pixelTranslation(site.px, site.py);
      const halfSpan = Math.max(
        Math.abs(tVec[0] + a.x0 - cx),
        Math.abs(tVec[0] + a.x1 - cx),
        Math.abs(tVec[2] + a.z0 - cz),
        Math.abs(tVec[2] + a.z1 - cz),
      );
      if (Number.isFinite(halfSpan)) standoff = Math.max(standoff, halfSpan + 3.5);
    }
    let rawAx;
    let rawAz;
    if (dist > standoff + 2) {
      const ux = -dx / dist;
      const uz = -dz / dist;
      rawAx = cx + ux * standoff;
      rawAz = cz + uz * standoff;
    } else {
      rawAx = cx + Math.sin(site.yaw) * standoff;
      rawAz = cz + Math.cos(site.yaw) * standoff;
    }
    const groundYAt = (gx, gz) => {
      const h = col?.heightAt?.(gx, gz);
      return Number.isFinite(h) ? h : cy;
    };
    const clear = findClearSpotXZ(col, rawAx, rawAz, groundYAt, { radius: 0.75 });
    const ax = clear.wx;
    const az = clear.wz;
    const ay = Number.isFinite(clear.wy) ? clear.wy : cy;
    return {
      siteId: site.id,
      typeId: site.typeId,
      kind: bp?.kind ?? 'overworld',
      promptMode,
      spottedText: localizedSpottedLine(bp, dist10, direction),
      px: site.px,
      py: site.py,
      x: cx,
      y: cy,
      z: cz,
      approachPos: [ax, ay, az],
      dist,
      dist10,
      dirWord: sceneCompassWord(dx, dz),
      direction,
    };
  }

  function computeSafeExitLanding(siteId, colOverride = null) {
    const site = director.getSite(siteId);
    if (!site) return null;
    const stand = stands.get(siteId) ?? null;
    const bp = getMiniLocationBlueprint(site.typeId);
    const tVec = deps.pixelTranslation(site.px, site.py);
    const col = colOverride ?? deps.collider?.();
    const outYaw = Number.isFinite(site.yaw) ? site.yaw : 0;
    const ent = bp?.exterior?.entrance;
    const cosY = Math.cos(outYaw);
    const sinY = Math.sin(outYaw);
    const dx = Number(ent?.dx) || 0;
    const dz = Number(ent?.dz) || 0;
    const ex = tVec[0] + site.lx + dx * cosY + dz * sinY;
    const ez = tVec[2] + site.lz - dx * sinY + dz * cosY;

    const entTarget = stand?.targetSpecs?.find((ts) => ts.kind === 'entrance');
    let boxReach = ent?.modelId === 43600 ? 1.8 : 6.5;
    if (entTarget?.localBox) {
      const hx = (entTarget.localBox.max[0] - entTarget.localBox.min[0]) * 0.5;
      const hz = (entTarget.localBox.max[2] - entTarget.localBox.min[2]) * 0.5;
      boxReach = Math.abs(Math.sin(outYaw)) * hx + Math.abs(Math.cos(outYaw)) * hz;
    } else if (site._entranceBoxHalf) {
      const { hx, hz } = site._entranceBoxHalf;
      boxReach = Math.abs(Math.sin(outYaw)) * hx + Math.abs(Math.cos(outYaw)) * hz;
    }
    const startDist = Math.max(3.0, boxReach + 1.8);
    const dists = [startDist, startDist + 1.2, startDist + 2.4, startDist + 3.8, startDist + 5.2];
    const angleOffsets = [0, 25, -25, 50, -50, 80, -80, 115, -115, 150, -150, 180];
    const footprints = site._propFootprints ?? [];

    for (const d of dists) {
      for (const deg of angleOffsets) {
        const yaw = outYaw + deg * DEG2RAD;
        const wx = ex + Math.sin(yaw) * d;
        const wz = ez + Math.cos(yaw) * d;
        const gy = col?.heightAt?.(wx, wz);
        const wy = Number.isFinite(gy) ? gy : (tVec[1] + (site.ly || 0));
        const lx = wx - tVec[0];
        const lz = wz - tVec[2];
        if (footprints.some((fp) => Math.hypot(lx - fp.lx, lz - fp.lz) < fp.r + 0.65)) continue;
        if (typeof col?.insideSolid === 'function' && col.insideSolid([wx, wy + 0.9, wz])) continue;
        if (typeof col?.sphereOverlaps === 'function') {
          if (col.sphereOverlaps([wx, wy + 0.65, wz], 0.48)) continue;
          if (col.sphereOverlaps([wx, wy + 1.35, wz], 0.48)) continue;
        }
        return {
          pos: [wx, wy + 1.0, wz],
          yaw: Math.atan2(wx - ex, wz - ez),
        };
      }
    }

    const fbDist = startDist + 2.0;
    const fbX = ex + Math.sin(outYaw) * fbDist;
    const fbZ = ez + Math.cos(outYaw) * fbDist;
    const fbGy = col?.heightAt?.(fbX, fbZ);
    const fbWy = Number.isFinite(fbGy) ? fbGy : (tVec[1] + (site.ly || 0));
    return {
      pos: [fbX, fbWy + 1.0, fbZ],
      yaw: outYaw,
    };
  }

  return {
    director,
    frame,
    draw,
    billboardBatches,
    lights,
    targets,
    forEachHearth,
    grassClearings,
    hoverName,
    activate,
    compassMarks,
    overworldMarks,
    drawOverworldModels,
    dropOverworldModels,
    nearbyTravelInterrupt,
    forceSpawnHere,
    teleportToActive,
    computeSafeExitLanding,
    siteCenterWorld,
    pixelTranslation: (px, py, out) => deps.pixelTranslation(px, py, out),
    getActiveSite: (id) => director.getSite(id),
    snapshot: () => director.snapshotActive(),
    restore: (list) => {
      for (const s of director.active.values()) delete s._liveExteriorFoes;
      standDown();
      director.restoreActive(list);
    },
    standDown,
    destroyAll,
  };
}
