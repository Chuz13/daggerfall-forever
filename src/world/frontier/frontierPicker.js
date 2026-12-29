// @ts-check
// Dedicated Frontier site picker: stateless deterministic Tamriel-wide watchtowers,
// waystations, timber outposts, ruins, camps, sanctuaries, and reserved stronghold slots.
// Pure hash32(px, py) + live Tamriel 2.0 masks => 0 bytes saved, 0 vendor edits, !online gated.

import { getPref } from '../../systems/uiPrefs.js';
import { inBay } from '../tamriel/tamrielFrame.js';
import { roadRoom } from '../road/roadBand.js';
import { bridgeFrame } from '../road/roadBridges.js';
import { WOD_OCEAN_REGIONS } from '../worldOfDaggerfall/wodLocationLoader.js';
import {
  buildExpandedPrefab,
  expandedObjectHalfExtentM,
  expandedSiteFootprint,
  EXPANDED_STOCK_PREFABS,
  HOSTILE_PREFAB_IDS,
} from '../worldOfDaggerfall/wodExpandedPrefabs.js';
import {
  FRONTIER_ROADSIDE_TAN_MAX,
  FRONTIER_STRONGHOLD_DESCRIPTORS,
  FRONTIER_WILD_TAN_MAX,
  getFrontierDescriptor,
} from './frontierRegistry.js';
import { buildPeacefulRoster } from './frontierPopulation.js';

const TILE_M = 6.4;
const BRIDGE_CLEAR_M = 60;
const ROAD_EDGE_MIN_M = 4.0;
const HOSTILE_ROAD_MIN_M = 115;

/** Pre-rejection wild density per tier (calibrated for ~1 site / 3.3-4 dry px in Standard). */
export const FRONTIER_DENSITY_WILD = Object.freeze({
  off: 0,
  sparse: 0.14,
  standard: 0.30,
  dense: 0.40,
});

/** Pre-rejection roadside density per tier. */
export const FRONTIER_DENSITY_ROADSIDE = Object.freeze({
  off: 0,
  sparse: 0.22,
  standard: 0.44,
  dense: 0.54,
});

/** Stronghold sub-band inside the wild roll once FRONTIER_STRONGHOLD_DESCRIPTORS is populated. */
export const FRONTIER_STRONGHOLD_CHANCE = Object.freeze({
  off: 0,
  sparse: 0.04,
  standard: 0.05,
  dense: 0.07,
});

const DIBELLA_PROVINCES = new Set(['HighRock', 'Imperial', 'Skyrim']);

/**
 * Deterministic 32-bit coordinate hash.
 * @param {number} x
 * @param {number} y
 * @param {number} [salt]
 * @returns {number}
 */
export function hash32(x, y, salt = 0x9e3779b1) {
  let h = (Math.imul(x | 0, 374761393) ^ Math.imul(y | 0, 668265263) ^ salt) >>> 0;
  h = Math.imul(h ^ (h >>> 13), 1274126177) >>> 0;
  return (h ^ (h >>> 16)) >>> 0;
}

const unit = (x, y, salt) => hash32(x, y, salt) / 4294967296;

/**
 * Reads the live Frontier density tier (`'off' | 'sparse' | 'standard' | 'dense'`).
 * @returns {'off'|'sparse'|'standard'|'dense'}
 */
export function frontierMode() {
  const v = String(getPref('dffWodExpanded') ?? 'standard');
  return v === 'off' || v === 'sparse' || v === 'standard' || v === 'dense' ? v : 'standard';
}

/**
 * Returns whether the Frontier channel is active (always disabled online).
 * @param {{ online?: boolean }} [opts]
 * @returns {boolean}
 */
export function frontierOn({ online = false } = {}) {
  if (online) return false;
  return frontierMode() !== 'off';
}

/**
 * Reads the live Roadside Posts preference (`'populated' | 'empty' | 'off'`).
 * @returns {'populated'|'empty'|'off'}
 */
export function roadsidePostsMode() {
  const v = String(getPref('dffRoadsidePosts') ?? 'populated');
  return v === 'populated' || v === 'empty' || v === 'off' ? v : 'populated';
}

function chooseRoadsidePool(px, py, provinceKey, riskTier) {
  const isBay = inBay(px, py);
  const canDibella = isBay || DIBELLA_PROVINCES.has(provinceKey ?? '');
  if (riskTier >= 3) {
    // Wilds / Perilous: unoccupied ruins & shrines only near roads (zero unwanted aggro)
    return [
      { id: 'DFF_WOD_SignalRuin_Empty', compact: false },
      { id: 'DFF_WOD_Waystation_Empty', compact: false },
      { id: 'DFF_WOD_Monolith_01', compact: true },
      { id: 'DFF_WOD_Sanctuary_01', compact: true },
    ];
  }
  const pool = [
    { id: 'DFF_WOD_Watchtower_01', compact: false },
    { id: 'DFF_WOD_Waystation_01', compact: false },
    { id: 'DFF_WOD_Sanctuary_01', compact: true },
  ];
  if (provinceKey === 'Skyrim' || provinceKey === 'Valenwood' || isBay) {
    pool.push({ id: 'DFF_WOD_TimberOutpost_01', compact: true });
    pool.push({ id: 'DFF_WOD_TimberOutpost_01', compact: true });
  } else if (provinceKey === 'HighRock' || provinceKey === 'Imperial') {
    pool.push({ id: 'DFF_WOD_Watchtower_01', compact: false });
    pool.push({ id: 'DFF_WOD_Waystation_01', compact: false });
    pool.push({ id: 'DFF_WOD_TimberOutpost_01', compact: true });
  } else {
    pool.push({ id: 'DFF_WOD_Sanctuary_01', compact: true });
    pool.push({ id: 'DFF_WOD_Monolith_01', compact: true });
  }
  if (canDibella) pool.push({ id: 'WOD_Shrine_Dibella_01', compact: false });
  return pool;
}

function chooseWildPool(px, py, provinceKey) {
  const isBay = inBay(px, py);
  const canDibella = isBay || DIBELLA_PROVINCES.has(provinceKey ?? '');
  const pool = EXPANDED_STOCK_PREFABS.filter((id) => id !== 'WOD_Shrine_Dibella_01' || canDibella);
  pool.push('DFF_WOD_SignalRuin_01', 'DFF_WOD_TimberOutpost_Hostile', 'DFF_WOD_Monolith_01', 'DFF_WOD_Sanctuary_01');
  if (provinceKey === 'Morrowind' || provinceKey === 'BlackMarsh' || provinceKey === 'Hammerfell') {
    pool.push('DFF_WOD_Monolith_01', 'WOD_Ruins_01', 'WOD_Ruins_03');
  }
  return pool;
}

function roadFacingYaw(roads, px, py, cx, cz, seed) {
  const eps = 2.5;
  const rxp = roadRoom(roads, px, py, cx + eps, cz, 80);
  const rxn = roadRoom(roads, px, py, cx - eps, cz, 80);
  const rzp = roadRoom(roads, px, py, cx, cz + eps, 80);
  const rzn = roadRoom(roads, px, py, cx, cz - eps, 80);
  // Front (+Z) points down the gradient (toward the nearest road)
  const gx = rxn - rxp;
  const gz = rzn - rzp;
  if (Math.hypot(gx, gz) < 1e-4) return ((seed & 7) * Math.PI) / 4;
  const baseYaw = Math.atan2(gx, gz);
  const jitter = (((seed >>> 8) & 0xff) / 255 - 0.5) * ((30 * Math.PI) / 180);
  return baseYaw + jitter;
}

function nearBridge(bridges, px, py, cx, cz) {
  if (!bridges?.length) return false;
  for (const b of bridges) {
    const f = Number.isFinite(b?.x) && Number.isFinite(b?.y) ? bridgeFrame(b, px, py) : null;
    const bx = f ? f.cx : (Number.isFinite(b?.cx) ? b.cx : NaN);
    const bz = f ? f.cz : (Number.isFinite(b?.cz) ? b.cz : NaN);
    if (Number.isFinite(bx) && Number.isFinite(bz) && Math.hypot(cx - bx, cz - bz) < BRIDGE_CLEAR_M) return true;
  }
  return false;
}

function footprintCornersClearOfRoad(roads, px, py, prefab, rect, minEdgeM) {
  if (!roads) return true;
  const fp = expandedSiteFootprint(prefab, rect, 2.0, TILE_M);
  const x0 = fp.xMin * TILE_M;
  const x1 = fp.xMax * TILE_M;
  const z0 = fp.yMin * TILE_M;
  const z1 = fp.yMax * TILE_M;
  const xm = (x0 + x1) * 0.5;
  const zm = (z0 + z1) * 0.5;
  const probes = [
    [xm, zm],
    [x0, z0], [x1, z0], [x0, z1], [x1, z1],
    [xm, z0], [xm, z1], [x0, zm], [x1, zm],
  ];
  for (const [x, z] of probes) {
    if (roadRoom(roads, px, py, x, z, minEdgeM + 4) < minEdgeM) return false;
  }
  const baseX = rect.x * TILE_M;
  const baseZ = rect.y * TILE_M;
  for (const o of prefab?.obj ?? []) {
    const ox = baseX + o.pos.x;
    const oz = baseZ + o.pos.z;
    const req = o.type === 0
      ? Math.max(minEdgeM, Math.max(8.0, expandedObjectHalfExtentM(o) + ROAD_EDGE_MIN_M))
      : Math.max(minEdgeM, 2.5);
    if (roadRoom(roads, px, py, ox, oz, req + 4) < req) return false;
  }
  return true;
}

/**
 * Deterministically picks at most one Frontier site for map pixel `(px, py)`.
 *
 * @param {{ mapPixelX: number, mapPixelY: number, hasLocation?: boolean, worldHeight?: number, regionIndex?: number, climateIndex?: number }} tile
 * @param {{
 *   mode?: string,
 *   roadsideMode?: string,
 *   roads?: any,
 *   provinceKey?: string|null,
 *   riskTier?: number,
 *   slopeAt?: ((rect: { x: number, y: number, width: number, height: number }) => number)|null,
 *   hasCarvedWater?: boolean,
 *   bridges?: any[]|null,
 *   inGhostfence?: boolean,
 *   inLava?: boolean,
 *   hasStockPick?: boolean,
 *   hasLair?: boolean,
 * }} [ctx]
 * @returns {Array<{
 *   index: number,
 *   locationID: number,
 *   name: string,
 *   prefabName: string,
 *   prefab: any,
 *   backend: 'prefab'|'rmb',
 *   role: string,
 *   tier: string,
 *   flatten: boolean,
 *   expanded: boolean,
 *   expandedFlatten: boolean,
 *   skirtTiles: number,
 *   maxSlopeTan: number,
 *   rect: { x: number, y: number, width: number, height: number },
 *   population: import('./frontierPopulation.js').FrontierPopulationEntry[],
 * }>}
 */
export function pickFrontierSite(tile, ctx = {}) {
  const modeRaw = ctx.mode ?? frontierMode();
  const mode = modeRaw === 'off' || modeRaw === 'sparse' || modeRaw === 'standard' || modeRaw === 'dense' ? modeRaw : 'standard';
  if (mode === 'off') return [];
  if (tile.hasLocation || ctx.hasStockPick || ctx.hasLair) return [];
  if (ctx.inGhostfence || ctx.inLava || ctx.hasCarvedWater) return [];
  if (tile.climateIndex === 223) return [];
  if (WOD_OCEAN_REGIONS.includes(tile.regionIndex ?? -1) && (tile.worldHeight ?? 99) <= 2) return [];

  const roadsideRaw = ctx.roadsideMode ?? roadsidePostsMode();
  const roadsideMode = roadsideRaw === 'populated' || roadsideRaw === 'empty' || roadsideRaw === 'off' ? roadsideRaw : 'populated';

  const px = tile.mapPixelX;
  const py = tile.mapPixelY;
  const roads = ctx.roads ?? null;
  const seed = hash32(px, py, 0x51a7c3d5);
  const hasRoadNear = roads ? roadRoom(roads, px, py, 409.6, 409.6, 410) < 409 : false;
  const allowRoadside = hasRoadNear && roadsideMode !== 'off';
  const chance = allowRoadside
    ? FRONTIER_DENSITY_ROADSIDE[mode]
    : FRONTIER_DENSITY_WILD[mode];
  const roll = unit(px, py, 0x22f1a9c1);
  if (roll >= chance) return [];

  const provinceKey = ctx.provinceKey ?? null;
  const riskTier = Number(ctx.riskTier) || 1;
  const slopeAt = ctx.slopeAt ?? null;
  const bridges = ctx.bridges ?? null;

  // Roadside safe refuge placement (15-25m compact, 18-30m larger)
  if (allowRoadside && unit(px, py, 0x77b01e23) < 0.72) {
    const pool = chooseRoadsidePool(px, py, provinceKey, riskTier);
    const chosen = pool[hash32(px, py, 0x33aa91b7) % pool.length];
    const basePrefab = buildExpandedPrefab(chosen.id, seed, { yawRad: 0 });
    if (!basePrefab) return [];
    const desc = getFrontierDescriptor(chosen.id);
    const maxSlopeTan = desc?.maxSlopeTan ?? FRONTIER_ROADSIDE_TAN_MAX;
    const skirtTiles = desc?.skirtTiles ?? 3;
    const minR = chosen.compact ? 15 : 18;
    const maxR = chosen.compact ? 25 : 30;
    for (let attempt = 0; attempt < 192; attempt++) {
      const aSeed = hash32(px, py, 0x10101010 + attempt * 97);
      const tx = 18 + (aSeed % 90);
      const tz = 18 + ((aSeed >>> 8) % 90);
      if (tx < 16 || tz < 16 || tx + basePrefab.width > 112 || tz + basePrefab.height > 112) continue;
      const cx = (tx + basePrefab.width * 0.5) * TILE_M;
      const cz = (tz + basePrefab.height * 0.5) * TILE_M;
      const dist = roadRoom(roads, px, py, cx, cz, 40);
      if (dist < minR || dist > maxR) continue;
      if (nearBridge(bridges, px, py, cx, cz)) continue;
      const yawRad = roadFacingYaw(roads, px, py, cx, cz, aSeed);
      const prefab = buildExpandedPrefab(chosen.id, aSeed, { yawRad });
      if (!prefab) continue;
      const rect = { x: tx, y: tz, width: prefab.width, height: prefab.height };
      if (!footprintCornersClearOfRoad(roads, px, py, prefab, rect, ROAD_EDGE_MIN_M)) continue;
      if (slopeAt && slopeAt(rect) > maxSlopeTan) continue;
      const population = roadsideMode === 'populated'
        ? buildPeacefulRoster(chosen.id, rect, yawRad, aSeed, { roadsideMode: 'populated' })
        : [];
      return [{
        index: -1,
        locationID: seed & 0x7fffffff,
        name: chosen.id,
        prefabName: chosen.id,
        prefab,
        backend: 'prefab',
        role: desc?.role ?? 'roadside',
        tier: desc?.tier ?? 'outpost',
        flatten: true,
        expanded: true,
        expandedFlatten: true,
        skirtTiles,
        maxSlopeTan,
        rect,
        population,
      }];
    }
    return [];
  }

  // Reserved stronghold sub-band (Wave 2/3, active only when strongholds are registered with a builder)
  const strongholdCap = FRONTIER_STRONGHOLD_CHANCE[mode];
  if (FRONTIER_STRONGHOLD_DESCRIPTORS.length > 0 && roll < strongholdCap) {
    const sh = FRONTIER_STRONGHOLD_DESCRIPTORS[hash32(px, py, 0x61c88647) % FRONTIER_STRONGHOLD_DESCRIPTORS.length];
    if (sh && typeof sh.build === 'function') {
      const shMaxSlope = sh.maxSlopeTan ?? FRONTIER_WILD_TAN_MAX;
      const shSkirt = sh.skirtTiles ?? 3;
      for (let attempt = 0; attempt < 16; attempt++) {
        const aSeed = hash32(px, py, 0x30303030 + attempt * 149);
        const yawRad = ((aSeed >>> 16) & 3) * (Math.PI * 0.5);
        const built = sh.build(aSeed, { yawRad });
        if (!built) continue;
        const w = Number(built.width ?? sh.width) || 4;
        const h = Number(built.height ?? sh.height) || 4;
        const maxTx = Math.max(18, 112 - w);
        const maxTz = Math.max(18, 112 - h);
        const tx = 18 + (aSeed % Math.max(1, maxTx - 18));
        const tz = 18 + ((aSeed >>> 8) % Math.max(1, maxTz - 18));
        const rect = { x: tx, y: tz, width: w, height: h };
        if (rect.x < 16 || rect.y < 16 || rect.x + rect.width > 112 || rect.y + rect.height > 112) continue;
        const cx = (tx + w * 0.5) * TILE_M;
        const cz = (tz + h * 0.5) * TILE_M;
        if (roads && roadRoom(roads, px, py, cx, cz, HOSTILE_ROAD_MIN_M + 2) < HOSTILE_ROAD_MIN_M) continue;
        if (nearBridge(bridges, px, py, cx, cz)) continue;
        if (slopeAt && slopeAt(rect) > shMaxSlope) continue;
        return [{
          index: -1,
          locationID: seed & 0x7fffffff,
          name: sh.id,
          prefabName: sh.id,
          prefab: built,
          backend: sh.backend ?? 'rmb',
          role: sh.role ?? 'wild',
          tier: sh.tier ?? 'stronghold',
          flatten: true,
          expanded: true,
          expandedFlatten: true,
          skirtTiles: shSkirt,
          maxSlopeTan: shMaxSlope,
          rect,
          population: [],
        }];
      }
    }
  }

  // Wilderness / hostile prefab placement (>= 115m from roads for hostiles or when roadsideMode === 'off')
  const pool = chooseWildPool(px, py, provinceKey);
  const chosenId = pool[hash32(px, py, 0x44bb82c9) % pool.length];
  const basePrefab = buildExpandedPrefab(chosenId, seed, { yawRad: 0 });
  if (!basePrefab) return [];
  const isHostile = HOSTILE_PREFAB_IDS.has(chosenId);
  const desc = getFrontierDescriptor(chosenId);
  const maxSlopeTan = desc?.maxSlopeTan ?? FRONTIER_WILD_TAN_MAX;
  const skirtTiles = desc?.skirtTiles ?? 3;
  const minRoadM = isHostile || roadsideMode === 'off' ? HOSTILE_ROAD_MIN_M : ROAD_EDGE_MIN_M;
  const minCenterM = isHostile || roadsideMode === 'off' ? HOSTILE_ROAD_MIN_M : ROAD_EDGE_MIN_M + 8.0;

  for (let attempt = 0; attempt < 16; attempt++) {
    const aSeed = hash32(px, py, 0x20202020 + attempt * 131);
    const tx = 18 + (aSeed % 84);
    const tz = 18 + ((aSeed >>> 8) % 84);
    if (tx < 16 || tz < 16 || tx + basePrefab.width > 112 || tz + basePrefab.height > 112) continue;
    const cx = (tx + basePrefab.width * 0.5) * TILE_M;
    const cz = (tz + basePrefab.height * 0.5) * TILE_M;
    if (roads && roadRoom(roads, px, py, cx, cz, minCenterM + 2) < minCenterM) continue;
    if (nearBridge(bridges, px, py, cx, cz)) continue;
    const yawRad = ((aSeed >>> 16) & 7) * (Math.PI / 4);
    const prefab = buildExpandedPrefab(chosenId, aSeed, { yawRad });
    if (!prefab) continue;
    const rect = { x: tx, y: tz, width: prefab.width, height: prefab.height };
    if (!footprintCornersClearOfRoad(roads, px, py, prefab, rect, minRoadM)) continue;
    if (slopeAt && slopeAt(rect) > maxSlopeTan) continue;
    return [{
      index: -1,
      locationID: seed & 0x7fffffff,
      name: chosenId,
      prefabName: chosenId,
      prefab,
      backend: 'prefab',
      role: desc?.role ?? 'wild',
      tier: desc?.tier ?? 'camp',
      flatten: true,
      expanded: true,
      expandedFlatten: true,
      skirtTiles,
      maxSlopeTan,
      rect,
      population: [],
    }];
  }
  return [];
}
