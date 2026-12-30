// @ts-check
// ═══════════════════════════════════════════════════════════════════════════════
// REGIONAL RISK HOTSPOTS — CORE ENGINE (Wave 4C)
//
// Layered atop DFF's 4-tier Regional Risk Zones across all 71 regions:
//  - 30 permanent lore hotspots across Iliac Bay & Outer Tamriel
//  - Lazy local-sector (~40x40 map pixels) dynamic hotspots for the player's
//    current region ONLY (3x3 neighborhood clipped strictly to currentRegion
//    to eliminate sector-seam pop-in with zero spawns outside the active region)
//  - Hybrid peacetime rotating spots (3 / 7 / 14 / 30 / 90 in-game days) +
//    Living Tamriel crisis epicenters
//  - Water/ocean/town-buffer resolver compatible with Wave 3 carved rivers/lakes
//  - `hotspotHallFoes` preserving high-tier Morrowind Bestiary (300..328) & DEX
//    (256..290) monsters inside Elite Hotspot Halls
//  - Save persistence + dynamic-ID pruning (strictly < 1 KB save footprint)
// ═══════════════════════════════════════════════════════════════════════════════

import { getPref } from './uiPrefs.js';
import { t, getLocalizedRegionName } from './textManager.js';
import { REGION_NAMES, CLIMATES, regionOfTheatre } from '../formats/mapsTables.js';
import { inBay, pictureToBay } from '../world/tamriel/tamrielFrame.js';
import { theatreAt } from '../world/worldWide/worldGrid.js';
import { tamrielClimateAt } from '../world/tamriel/tamrielGround.js';
import { waterAt } from '../world/tamriel/tamrielWaters.js';
import { regionRiskProfile } from './regionRisk.js';
import { getActiveCrises, CRISIS_TYPE } from './living/regionState.js';
import { mwBestiaryOn, MW_BESTIARY_BY_ID } from './mwBestiary/mwBestiaryData.js';
import { ENEMY_BASICS, isClassEnemyId } from '../characters/enemy/enemyBasics.js';
import { wildHallFoes, wildHallKeeps } from './wild/wildDungeons.js';
import { npcKnowsAboutItem, CHANCE_TO_REVEAL_LOCATION_ON_MAP } from './talk/talkTopics.js';
import {
  HOTSPOT_SECTOR_PX,
  HOTSPOT_ROTATION_OPTIONS,
  HOTSPOT_COLOSSUS_RESPAWN_MIN,
  HOTSPOT_DYNAMIC_SPACING_PX,
  HOTSPOT_TOWN_BUFFER_PX,
  HOTSPOT_MAX_SAVED_DYNAMIC,
  HOTSPOT_STRENGTH_TABLE,
  HOTSPOT_DENSITY_TABLE,
  HOTSPOT_HALL_MIN_LEVEL,
  BIOME_COLOSSUS_TABLE,
  PERMANENT_HOTSPOTS,
} from './riskHotspotsData.js';

export const HOTSPOT_SAVE_VENDOR = 'dff.riskHotspots';
export const HOTSPOT_PREF_MODE = 'dffRiskHotspots';
export const HOTSPOT_PREF_STRENGTH = 'dffHotspotStrength';
export const HOTSPOT_PREF_DENSITY = 'dffHotspotDensity';
export const HOTSPOT_PREF_ROTATION = 'dffHotspotRotation';

/**
 * @typedef {'off' | 'immersive' | 'always'} HotspotMode
 * @typedef {'mild' | 'standard' | 'brutal'} HotspotStrength
 * @typedef {'sparse' | 'balanced' | 'dense'} HotspotDensity
 * @typedef {Object} ActiveHotspot
 * @property {string} id
 * @property {string} slug
 * @property {number} x
 * @property {number} y
 * @property {number} regionIndex
 * @property {number} radiusPx
 * @property {number} baseTier
 * @property {number} tierBonus
 * @property {number} effectiveTier
 * @property {boolean} isDynamic
 * @property {boolean} isCrisis
 * @property {string | null} crisisType
 * @property {boolean} hasHall
 * @property {boolean} hasColossus
 * @property {keyof typeof BIOME_COLOSSUS_TABLE} biomeHint
 * @property {string} name
 * @property {string} hallName
 * @property {number} seed
 * @property {boolean} discovered
 * @property {boolean} cleared
 */

/** @returns {HotspotMode} */
export function riskHotspotsMode() {
  const raw = String(getPref(HOTSPOT_PREF_MODE) ?? 'immersive').toLowerCase();
  if (raw === 'off' || raw === 'always') return raw;
  return 'immersive';
}

/** @returns {HotspotStrength} */
export function hotspotStrengthMode() {
  const raw = String(getPref(HOTSPOT_PREF_STRENGTH) ?? 'standard').toLowerCase();
  if (raw === 'mild' || raw === 'brutal') return raw;
  return 'standard';
}

/** @returns {HotspotDensity} */
export function hotspotDensityMode() {
  const raw = String(getPref(HOTSPOT_PREF_DENSITY) ?? 'balanced').toLowerCase();
  if (raw === 'sparse' || raw === 'dense') return raw;
  return 'balanced';
}

/** @returns {number} */
export function hotspotRotationDays() {
  const n = Number(getPref(HOTSPOT_PREF_ROTATION));
  if (HOTSPOT_ROTATION_OPTIONS.includes(n)) return n;
  return 14;
}

/** Deterministic PRNG helper (mulberry32). */
function hash32(a, b = 0, c = 0, d = 0) {
  let h = (a ^ 0x9e3779b1) >>> 0;
  h = Math.imul(h ^ (b + 0x7f4a7c15), 0x85ebca6b) >>> 0;
  h = Math.imul(h ^ (c + 0x2c1b3c6d), 0xc2b2ae35) >>> 0;
  h = Math.imul(h ^ (d + 0x297a2d39), 0x27d4eb2f) >>> 0;
  return (h ^ (h >>> 15)) >>> 0;
}

function makeRng(seed) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let z = a;
    z = Math.imul(z ^ (z >>> 15), z | 1);
    z ^= z + Math.imul(z ^ (z >>> 7), z | 61);
    return ((z ^ (z >>> 14)) >>> 0) / 4294967296;
  };
}

/** Sector coordinate for a map pixel. */
export const sectorOfPixel = (px, py) => ({
  sx: Math.floor(px / HOTSPOT_SECTOR_PX),
  sy: Math.floor(py / HOTSPOT_SECTOR_PX),
});

/** Dynamic hotspot cycle index from game day & live rotation preference. */
export function hotspotCycleOf(gameDay) {
  const days = hotspotRotationDays();
  const safeDay = Number.isFinite(gameDay) ? Math.max(0, Math.floor(gameDay)) : 0;
  return Math.floor(safeDay / days);
}

/**
 * Default world query helpers when caller does not supply overrides.
 * Safely guards against missing loaded map data in unit tests.
 */
function defaultClimateAt(x, y) {
  try {
    return inBay(x, y) ? CLIMATES.Woodlands : tamrielClimateAt(x, y);
  } catch {
    return CLIMATES.Woodlands;
  }
}

function defaultRegionAt(x, y) {
  try {
    return inBay(x, y) ? -1 : regionOfTheatre(theatreAt(x, y));
  } catch {
    return -1;
  }
}

function defaultWaterAt(x, y) {
  try {
    return !inBay(x, y) && Boolean(waterAt(x, y));
  } catch {
    return false;
  }
}

/**
 * Resolves a raw hotspot coordinate to dry, non-ocean, non-water land with
 * at least `HOTSPOT_TOWN_BUFFER_PX` (3 px) clearance from any town/place.
 *
 * @param {number} rawX
 * @param {number} rawY
 * @param {number} regionIndex
 * @param {any} [ctx]
 * @returns {{ x: number, y: number } | null}
 */
export function resolveHotspotPixel(rawX, rawY, regionIndex, ctx = null) {
  const baseX = Math.round(rawX);
  const baseY = Math.round(rawY);
  const climateAt = ctx?.climateAt ?? defaultClimateAt;
  const regionAt = ctx?.regionAt ?? defaultRegionAt;
  const isWater = ctx?.isWater ?? defaultWaterAt;
  const isDry = ctx?.isDry ?? null;
  const isNearTown = ctx?.isNearTown ?? null;
  const strictRegion = Boolean(ctx?.strictRegion);

  const ok = (x, y) => {
    const r = regionAt(x, y);
    if (r >= 0 && r !== regionIndex && (strictRegion || !inBay(x, y))) return false;
    if (climateAt(x, y) === CLIMATES.Ocean) return false;
    if (isWater(x, y)) return false;
    if (isDry && !isDry(x, y)) return false;
    if (isNearTown && isNearTown(x, y, HOTSPOT_TOWN_BUFFER_PX)) return false;
    return true;
  };

  if (ok(baseX, baseY)) return { x: baseX, y: baseY };
  const maxR = Number.isInteger(ctx?.maxSearchRadius) ? ctx.maxSearchRadius : 16;
  for (let r = 1; r <= maxR; r++) {
    for (let dx = -r; dx <= r; dx++) {
      for (const dy of [-r, r]) {
        if (ok(baseX + dx, baseY + dy)) return { x: baseX + dx, y: baseY + dy };
      }
    }
    for (let dy = -r + 1; dy <= r - 1; dy++) {
      for (const dx of [-r, r]) {
        if (ok(baseX + dx, baseY + dy)) return { x: baseX + dx, y: baseY + dy };
      }
    }
  }
  return null;
}

/** Converts a permanent hotspot definition to Bay-frame floating coordinates. */
export function permanentRawCoords(def) {
  if (def.coordSpace === 'picture') {
    const [bx, by] = pictureToBay(def.x, def.y);
    return { x: bx, y: by };
  }
  return { x: def.x, y: def.y };
}

/** Maps a Daggerfall climate index to a hotspot biome hint. */
export function biomeFromClimate(climateIndex) {
  switch (climateIndex) {
    case CLIMATES.Mountain: return 'mountain';
    case CLIMATES.Desert:
    case CLIMATES.Desert2: return 'desert';
    case CLIMATES.Swamp: return 'swamp';
    case CLIMATES.HauntedWoodlands: return 'undead';
    case CLIMATES.Woodlands:
    case CLIMATES.MountainWoods:
    case CLIMATES.Rainforest:
    case CLIMATES.Subtropical: return 'woodland';
    default: return 'ruin';
  }
}

function biomeForCrisis(crisisType, fallback) {
  switch (crisisType) {
    case CRISIS_TYPE.PLAGUE: return 'swamp';
    case CRISIS_TYPE.WAR: return 'undead';
    case CRISIS_TYPE.FAMINE: return 'desert';
    case CRISIS_TYPE.CIVIL_STRIFE: return 'ruin';
    default: return fallback;
  }
}

function dynamicNameFor(biome, isCrisis, crisisType, regionName, seed) {
  if (isCrisis) {
    if (crisisType === CRISIS_TYPE.WAR) {
      return t('hotspots.dyn.war', '{region} War-Front', { region: regionName });
    }
    if (crisisType === CRISIS_TYPE.PLAGUE) {
      return t('hotspots.dyn.plague', '{region} Plague Ground', { region: regionName });
    }
    if (crisisType === CRISIS_TYPE.FAMINE) {
      return t('hotspots.dyn.famine', '{region} Scourge Wastes', { region: regionName });
    }
    if (crisisType === CRISIS_TYPE.CIVIL_STRIFE) {
      return t('hotspots.dyn.strife', '{region} Rebel Stronghold', { region: regionName });
    }
  }
  const labels = [
    ['hotspots.dyn.lair', '{region} Wilds Lair'],
    ['hotspots.dyn.hollow', '{region} Shadow Hollow'],
    ['hotspots.dyn.barrows', '{region} Cursed Barrows'],
    ['hotspots.dyn.crag', '{region} Beast Crag'],
  ];
  const [k, fb] = labels[seed % labels.length];
  return t(k, fb, { region: regionName });
}

// ── Persistent State & Save Pruning ──────────────────────────────────────────

/** @type {{ v: number, discovered: Record<string, { at: number, via: string }>, cleared: Record<string, number>, colossusDown: Record<string, number> }} */
let _state = {
  v: 1,
  discovered: {},
  cleared: {},
  colossusDown: {},
};

/** @type {ActiveHotspot | null} */
let _activeHudHotspot = null;

/** LRU cache for sector hotspot generation (`<= 32` entries). */
/** @type {Map<string, ActiveHotspot[]>} */
const _sectorCache = new Map();

/** Permanent hotspot resolved coordinate cache (keyed by placesGen). */
let _permCacheGen = -1;
/** @type {Map<string, { x: number, y: number }>} */
const _permResolvedCache = new Map();

export function clearHotspotCaches() {
  _sectorCache.clear();
  _permResolvedCache.clear();
  _permCacheGen = -1;
}

export function resetHotspotState() {
  _state = { v: 1, discovered: {}, cleared: {}, colossusDown: {} };
  _activeHudHotspot = null;
  clearHotspotCaches();
}

export function clearRuntimeHotspotRefs() {
  _activeHudHotspot = null;
}

export function getHotspotSaveData() {
  return {
    v: 1,
    discovered: { ..._state.discovered },
    cleared: { ..._state.cleared },
    colossusDown: { ..._state.colossusDown },
  };
}

export function restoreHotspotSaveData(raw) {
  if (!raw || typeof raw !== 'object') {
    resetHotspotState();
    return;
  }
  _state = {
    v: 1,
    discovered: raw.discovered && typeof raw.discovered === 'object' ? { ...raw.discovered } : {},
    cleared: raw.cleared && typeof raw.cleared === 'object' ? { ...raw.cleared } : {},
    colossusDown: raw.colossusDown && typeof raw.colossusDown === 'object' ? { ...raw.colossusDown } : {},
  };
  _activeHudHotspot = null;
  clearHotspotCaches();
}

/**
 * Checks whether a hotspot should be visible on the map / UI.
 * @param {string} id
 */
export function isHotspotDiscovered(id) {
  if (!id) return false;
  if (riskHotspotsMode() === 'always') return true;
  return Boolean(_state.discovered[id]);
}

/**
 * Marks a hotspot discovered. Returns `true` if newly discovered.
 * @param {ActiveHotspot | { id: string }} hs
 * @param {'enter' | 'tavern' | 'board' | 'roadIntel' | 'track' | 'console' | string} [via='enter']
 * @param {number} [nowMinutes=0]
 */
export function discoverHotspot(hs, via = 'enter', nowMinutes = 0) {
  if (!hs?.id) return false;
  if (_state.discovered[hs.id]) return false;
  const safeVia = typeof via === 'string' && via.length > 0 ? via : 'enter';
  _state.discovered[hs.id] = { at: Math.floor(Number(nowMinutes) || 0), via: safeVia };
  return true;
}

/**
 * Marks a hotspot's Elite Hall cleared. Returns `true` on first clear.
 * @param {string} id
 * @param {number} [nowMinutes=0]
 */
export function markHotspotHallCleared(id, nowMinutes = 0) {
  if (!id) return false;
  if (_state.cleared[id] != null) return false;
  _state.cleared[id] = Math.floor(Number(nowMinutes) || 0);
  return true;
}

export function isHotspotHallCleared(id) {
  return Boolean(id && _state.cleared[id] != null);
}

/**
 * Records a Biome Colossus defeat (7-day respawn cooldown).
 * @param {string} id
 * @param {number} [nowMinutes=0]
 */
export function markColossusDefeated(id, nowMinutes = 0) {
  if (!id) return;
  _state.colossusDown[id] = Math.floor(Number(nowMinutes) || 0) + HOTSPOT_COLOSSUS_RESPAWN_MIN;
}

export function isColossusOnCooldown(id, nowMinutes = 0) {
  if (!id) return false;
  const until = Number(_state.colossusDown[id]);
  if (!Number.isFinite(until) || until <= 0) return false;
  return (Number(nowMinutes) || 0) < until;
}

/**
 * Prunes expired `dyn:*` entries across rotation changes while preserving ALL
 * `perm:*` entries and any currently locked hall ID. Caps dynamic keys at
 * `HOTSPOT_MAX_SAVED_DYNAMIC` so save JSON stays strictly `< 1 KB`.
 *
 * @param {Set<string> | string[]} activeDynamicIds
 * @param {string | null} [lockedHallId=null]
 * @param {number} [nowMinutes=0]
 */
export function pruneHotspotState(activeDynamicIds, lockedHallId = null, nowMinutes = 0) {
  const active = activeDynamicIds instanceof Set ? activeDynamicIds : new Set(activeDynamicIds ?? []);
  const now = Number(nowMinutes) || 0;

  const pruneRecord = (rec) => {
    const dynKeys = [];
    for (const k of Object.keys(rec)) {
      if (!k.startsWith('dyn:')) continue;
      if (k === lockedHallId || active.has(k)) {
        dynKeys.push(k);
        continue;
      }
      delete rec[k];
    }
    if (dynKeys.length > HOTSPOT_MAX_SAVED_DYNAMIC) {
      dynKeys.sort((a, b) => (a === lockedHallId ? 1 : b === lockedHallId ? -1 : a.localeCompare(b)));
      const dropCount = dynKeys.length - HOTSPOT_MAX_SAVED_DYNAMIC;
      for (let i = 0; i < dropCount; i++) {
        if (dynKeys[i] !== lockedHallId) delete rec[dynKeys[i]];
      }
    }
  };

  pruneRecord(_state.discovered);
  pruneRecord(_state.cleared);

  for (const k of Object.keys(_state.colossusDown)) {
    const until = Number(_state.colossusDown[k]);
    if (!Number.isFinite(until) || until <= now || (k.startsWith('dyn:') && k !== lockedHallId && !active.has(k))) {
      delete _state.colossusDown[k];
    }
  }
}

// ── Building & Querying Hotspots ─────────────────────────────────────────────

/**
 * Builds the resolved permanent hotspot record.
 * @param {typeof PERMANENT_HOTSPOTS[number]} def
 * @param {any} [ctx]
 * @returns {ActiveHotspot | null}
 */
function materializePermanent(def, ctx = null) {
  const placesGen = ctx?.placesGen ?? 0;
  if (_permCacheGen !== placesGen) {
    _permResolvedCache.clear();
    _permCacheGen = placesGen;
  }
  let resolved = _permResolvedCache.get(def.id) ?? null;
  if (!resolved) {
    const raw = permanentRawCoords(def);
    resolved = resolveHotspotPixel(raw.x, raw.y, def.regionIndex, ctx);
    if (!resolved) return null;
    _permResolvedCache.set(def.id, resolved);
  }
  const strength = HOTSPOT_STRENGTH_TABLE[hotspotStrengthMode()];
  const baseTier = regionRiskProfile(def.regionIndex).tier;
  const effectiveTier = Math.min(4, Math.max(1, Math.round(baseTier + def.tierBonus + (strength.tierAdd - 1))));
  const name = t(def.nameKey, def.fallbackName);
  return {
    id: def.id,
    slug: def.slug,
    x: resolved.x,
    y: resolved.y,
    regionIndex: def.regionIndex,
    radiusPx: def.radiusPx,
    baseTier,
    tierBonus: def.tierBonus,
    effectiveTier,
    isDynamic: false,
    isCrisis: false,
    crisisType: null,
    hasHall: def.hasHall,
    hasColossus: def.hasColossus,
    biomeHint: def.biomeHint,
    name,
    hallName: t('hotspots.hall.immersiveName', 'Deep Sanctum of {name}', { name }),
    seed: hash32(def.x | 0, def.y | 0, def.regionIndex, 42),
    discovered: isHotspotDiscovered(def.id),
    cleared: isHotspotHallCleared(def.id),
  };
}

/**
 * Lazily builds active hotspots for the player's current region and local
 * `3×3` sector neighborhood (`~40×40` map pixels per sector), strictly
 * clipped to `regionIndex` so there is zero seam pop-in and zero spawns
 * outside the active region.
 *
 * @param {number} px
 * @param {number} py
 * @param {number} regionIndex
 * @param {any} [ctx]
 * @returns {ActiveHotspot[]}
 */
export function getActiveHotspotsFor(px, py, regionIndex, ctx = null) {
  if (ctx?.online || riskHotspotsMode() === 'off') return [];
  if (!Number.isInteger(regionIndex) || regionIndex < 0 || regionIndex >= REGION_NAMES.length) return [];

  const { sx, sy } = sectorOfPixel(px, py);
  const gameDay = Number.isFinite(ctx?.gameDay) ? ctx.gameDay : 0;
  const cycle = hotspotCycleOf(gameDay);
  const strengthKey = hotspotStrengthMode();
  const densityKey = hotspotDensityMode();
  const placesGen = ctx?.placesGen ?? 0;

  /** @type {string[]} */
  let crises = [];
  try {
    const rawCrises = ctx?.activeCrises ?? getActiveCrises(regionIndex);
    if (Array.isArray(rawCrises)) {
      crises = rawCrises.filter((c) => c && c !== CRISIS_TYPE.PEACE);
    }
  } catch {
    crises = [];
  }
  const crisisSig = crises.join(',');
  const cacheKey = `${regionIndex}|${sx}|${sy}|${cycle}|${strengthKey}|${densityKey}|${crisisSig}|${placesGen}`;

  let list = _sectorCache.get(cacheKey);
  if (!list) {
    list = [];
    const strength = HOTSPOT_STRENGTH_TABLE[strengthKey];
    const density = HOTSPOT_DENSITY_TABLE[densityKey];
    const baseTier = regionRiskProfile(regionIndex).tier;
    const regionName = getLocalizedRegionName(regionIndex, () => REGION_NAMES[regionIndex] ?? 'Tamriel');
    const climateAt = ctx?.climateAt ?? defaultClimateAt;
    const regionAt = ctx?.regionAt ?? defaultRegionAt;

    // Include permanent hotspots belonging to this region
    const perms = [];
    for (const def of PERMANENT_HOTSPOTS) {
      if (def.regionIndex !== regionIndex) continue;
      const mat = materializePermanent(def, ctx);
      if (mat) {
        perms.push(mat);
        list.push(mat);
      }
    }

    // Evaluate 3x3 local sectors strictly clipped to `regionIndex`
    for (let dy = -1; dy <= 1; dy++) {
      for (let dx = -1; dx <= 1; dx++) {
        const nsx = sx + dx;
        const nsy = sy + dy;
        const rng = makeRng(hash32(regionIndex, nsx, nsy, cycle + 17));
        const count = density.min + Math.floor(rng() * (density.max - density.min + 1));
        const originX = nsx * HOTSPOT_SECTOR_PX;
        const originY = nsy * HOTSPOT_SECTOR_PX;
        const isCenter = dx === 0 && dy === 0;

        for (let slot = 0; slot < count; slot++) {
          const rx = originX + 3 + Math.floor(rng() * (HOTSPOT_SECTOR_PX - 6));
          const ry = originY + 3 + Math.floor(rng() * (HOTSPOT_SECTOR_PX - 6));
          const regHere = regionAt(rx, ry);
          if (regHere >= 0 && regHere !== regionIndex) continue;

          const resolved = resolveHotspotPixel(rx, ry, regionIndex, { ...ctx, strictRegion: true, maxSearchRadius: 10 });
          if (!resolved) continue;
          const resReg = regionAt(resolved.x, resolved.y);
          if (resReg >= 0 && resReg !== regionIndex) continue;

          const isCrisis = isCenter && crises.length > 0 && slot === 0;
          const candidateRadius = isCrisis ? 9 : 7;

          // Keep non-overlapping spacing from existing hotspots (both perm and dyn)
          let tooClose = false;
          for (const existing of list) {
            const minSpacing = Math.max(HOTSPOT_DYNAMIC_SPACING_PX, (existing.radiusPx || 8) + candidateRadius + 4);
            if (Math.hypot(existing.x - resolved.x, existing.y - resolved.y) < minSpacing) {
              tooClose = true;
              break;
            }
          }
          if (tooClose) continue;

          const id = `dyn:${regionIndex}:${nsx}_${nsy}:${cycle}:${slot}`;
          const seed = hash32(regionIndex, nsx * 97 + slot, nsy * 131 + cycle, 7);
          const crisisType = isCrisis ? crises[0] : null;
          const baseBiome = biomeFromClimate(climateAt(resolved.x, resolved.y));
          const biomeHint = /** @type {keyof typeof BIOME_COLOSSUS_TABLE} */ (
            isCrisis && crisisType ? biomeForCrisis(crisisType, baseBiome) : baseBiome
          );
          const tierBonus = isCrisis ? 2 : 1;
          const effectiveTier = Math.min(4, Math.max(1, Math.round(baseTier + tierBonus + (strength.tierAdd - 1))));
          const hasHall = isCrisis || (rng() < 0.55);
          const hasColossus = isCrisis || (rng() < 0.45);
          const name = dynamicNameFor(biomeHint, isCrisis, crisisType, regionName, seed);

          list.push({
            id,
            slug: id,
            x: resolved.x,
            y: resolved.y,
            regionIndex,
            radiusPx: isCrisis ? 9 : 7,
            baseTier,
            tierBonus,
            effectiveTier,
            isDynamic: true,
            isCrisis,
            crisisType,
            hasHall,
            hasColossus,
            biomeHint,
            name,
            hallName: t('hotspots.hall.immersiveName', 'Deep Sanctum of {name}', { name }),
            seed,
            discovered: false,
            cleared: false,
          });
        }
      }
    }

    _sectorCache.set(cacheKey, list);
    if (_sectorCache.size > 32) {
      const oldest = _sectorCache.keys().next().value;
      if (oldest !== undefined) _sectorCache.delete(oldest);
    }
  }

  // Always return live discovered/cleared flags
  return list.map((h) => ({
    ...h,
    discovered: isHotspotDiscovered(h.id),
    cleared: isHotspotHallCleared(h.id),
  }));
}

/**
 * Returns all 30 permanent lore hotspots (for continent-wide Held Map display)
 * plus lazy dynamic hotspots for the player's current region/local 3x3 sectors.
 */
export function getAllMapHotspots(px, py, regionIndex, ctx = null) {
  if (ctx?.online || riskHotspotsMode() === 'off') return [];
  const out = [];
  const seen = new Set();
  const local = getActiveHotspotsFor(px, py, regionIndex, ctx);
  for (const h of local) {
    out.push(h);
    seen.add(h.id);
  }
  for (const def of PERMANENT_HOTSPOTS) {
    if (seen.has(def.id)) continue;
    const mat = materializePermanent(def, ctx);
    if (mat) out.push(mat);
  }
  return out;
}

/**
 * Finds the active hotspot whose radius contains map pixel `(px, py)`.
 * Prefers crisis > permanent > nearest center.
 */
export function hotspotAtPixel(px, py, regionIndex, ctx = null) {
  const list = getActiveHotspotsFor(px, py, regionIndex, ctx);
  let best = null;
  let bestScore = Infinity;
  for (const h of list) {
    const dist = Math.hypot(h.x - px, h.y - py);
    if (dist > h.radiusPx) continue;
    const score = dist - (h.isCrisis ? 100 : 0) - (!h.isDynamic ? 50 : 0);
    if (score < bestScore) {
      best = h;
      bestScore = score;
    }
  }
  return best;
}

/** Picks the nearest undiscovered hotspot in the player's current region/sector. */
export function pickUndiscoveredHotspot(px, py, regionIndex, ctx = null) {
  const list = getActiveHotspotsFor(px, py, regionIndex, ctx);
  let best = null;
  let bestDist = Infinity;
  for (const h of list) {
    if (_state.discovered[h.id]) continue;
    const d = Math.hypot(h.x - px, h.y - py);
    if (d < bestDist) {
      best = h;
      bestDist = d;
    }
  }
  return best;
}

/** Cardinal direction string from `(fx, fy)` to `(tx, ty)` (y increases south). */
export function cardinalDirection(fx, fy, tx, ty) {
  const dx = tx - fx;
  const dy = ty - fy;
  const angle = Math.atan2(dy, dx); // -PI..PI, 0=E, PI/2=S
  const octant = Math.round(angle / (Math.PI / 4));
  switch (octant) {
    case 0: return t('hotspots.dir.east', 'east');
    case 1: return t('hotspots.dir.southeast', 'southeast');
    case 2: return t('hotspots.dir.south', 'south');
    case 3: return t('hotspots.dir.southwest', 'southwest');
    case -1: return t('hotspots.dir.northeast', 'northeast');
    case -2: return t('hotspots.dir.north', 'north');
    case -3: return t('hotspots.dir.northwest', 'northwest');
    default: return t('hotspots.dir.west', 'west');
  }
}

// ── Combat & Hall Scaling ────────────────────────────────────────────────────

/**
 * Applies hotspot scaling strictly to hostile non-quest enemies.
 * Idempotent (`entity._hotspotScaled`). Never touches allies, guards,
 * townsfolk, companions, summons, or quest actors.
 *
 * @param {any} entity
 * @param {ActiveHotspot | { id: string, effectiveTier?: number, tier?: number } | null} hotspot
 * @param {{ online?: boolean }} [opts]
 * @returns {boolean}
 */
export function applyHotspotRiskToFoe(entity, hotspot, { online = false } = {}) {
  if (!entity || !hotspot || online || riskHotspotsMode() === 'off') return false;
  if (entity._hotspotScaled) return false;
  if (
    entity.allied ||
    entity.team === 'PlayerAlly' ||
    entity.isGuard ||
    entity.isCityGuard ||
    entity.isTownsfolk ||
    entity.questBehaviour ||
    entity.isCompanion ||
    entity.isSummon
  ) {
    return false;
  }

  const strength = HOTSPOT_STRENGTH_TABLE[hotspotStrengthMode()];
  const tier = Number(hotspot.effectiveTier ?? /** @type {any} */ (hotspot).tier ?? 1);
  const hpMult = strength.hpMult;
  const damageMult = strength.damageMult;

  entity.maxHealth = Math.max(1, Math.round((entity.maxHealth || 1) * hpMult));
  entity.health = entity.maxHealth;
  entity.healthMult = (entity.healthMult ?? 1) * hpMult;
  entity.damageScale =
    (Number.isFinite(entity.damageScale) && entity.damageScale > 0 ? entity.damageScale : 1) * damageMult;
  entity.hotspotId = hotspot.id;
  entity.hotspotTier = tier;
  entity._hotspotScaled = true;
  return true;
}

/**
 * Elite Hotspot Hall foe filter: swaps low-tier fodder (rats, bats, imps, etc.)
 * via `wildHallFoes`, while strictly PRESERVING human classes, vanilla high-tier
 * foes, AND any Morrowind Bestiary (300..328) / DEX (256..290) monster whose
 * `ENEMY_BASICS[id]?.level >= minLevel`.
 *
 * @param {any[]} enemies
 * @param {number} tier
 * @param {number} seed
 */
export function hotspotHallFoes(enemies, tier, seed) {
  const clampedTier = Math.max(1, Math.min(4, Math.round(tier || 1)));
  const minLevel = HOTSPOT_HALL_MIN_LEVEL[clampedTier] ?? 8;
  return (enemies ?? []).map((e, i) => {
    if (!e) return e;
    const id = e.mobileType;
    if (isClassEnemyId(id) || wildHallKeeps(id)) return e;
    const basicLevel = Number(ENEMY_BASICS[id]?.level ?? MW_BESTIARY_BY_ID.get(id)?.basics?.level ?? 0);
    if (basicLevel >= minLevel) return e;
    return wildHallFoes([e], clampedTier, (seed ^ (i * 2654435761)) >>> 0)[0];
  });
}

/**
 * Resolves the Biome Colossus monster ID, scale, and title for a hotspot.
 * Automatically falls back to vanilla classic monsters when Morrowind Bestiary is off.
 *
 * @param {ActiveHotspot | null} hotspot
 * @param {number | null} [climateIndex=null]
 */
export function pickBiomeColossus(hotspot, climateIndex = null) {
  const biome = hotspot?.biomeHint ?? biomeFromClimate(climateIndex ?? CLIMATES.Mountain);
  const entry = BIOME_COLOSSUS_TABLE[biome] ?? BIOME_COLOSSUS_TABLE.mountain;
  const useMw = mwBestiaryOn();
  return {
    mobileType: useMw ? entry.mwId : entry.vanillaId,
    sizeScale: entry.sizeScale,
    biome,
    title: t(entry.titleKey, entry.titleFallback),
  };
}

// ── In-World Immersive Copy & Classic NPC Knowledge Roll ─────────────────────

/**
 * In-world atmospheric description of a hotspot's danger (never MMO tier labels).
 * @param {number} effectiveTier
 * @param {boolean} [isCrisis=false]
 */
export function immersiveThreatPhrase(effectiveTier, isCrisis = false) {
  if (isCrisis) {
    return t('hotspots.threat.crisis', 'the whole countryside lies under a dark shadow there');
  }
  const lvl = Math.max(1, Math.min(4, Math.round(effectiveTier || 1)));
  if (lvl === 1) return t('hotspots.threat.1', 'word is the roads there are rougher than most hereabouts');
  if (lvl === 2) return t('hotspots.threat.2', 'even armed caravans think twice before crossing that ground');
  if (lvl === 3) return t('hotspots.threat.3', 'few travelers return from those parts without scars to tell of');
  return t('hotspots.threat.4', 'it is the deadliest stretch of ground I have ever heard tell of');
}

/**
 * Atmospheric notification line spoken when crossing into a hotspot.
 * @param {ActiveHotspot} hs
 */
export function immersiveEntryLine(hs) {
  if (hs.isCrisis) {
    return t('hotspots.enter.crisis', 'A heavy dread hangs over {name}. Trouble grips these lands.', { name: hs.name });
  }
  const lvl = Math.max(1, Math.min(4, Math.round(hs.effectiveTier || 1)));
  if (lvl === 1) return t('hotspots.enter.1', 'The air grows tense near {name}. Keep a hand near your steel.', { name: hs.name });
  if (lvl === 2) return t('hotspots.enter.2', 'You enter {name}. Tales warn that worse things than bandits walk here.', { name: hs.name });
  if (lvl === 3) return t('hotspots.enter.3', 'A chill settles over {name}. Only the bold or the desperate linger long.', { name: hs.name });
  return t('hotspots.enter.4', 'You tread the cursed ground of {name}. Death watches from every shadow.', { name: hs.name });
}

/**
 * Deterministic classic-style NPC conversation resolver for `"Dangerous Lands"`.
 * Mirrors `whereIsAnswer` / `npcKnowsAboutItem` / `CHANCE_TO_REVEAL_LOCATION_ON_MAP`:
 *  - Each NPC is deterministically bound to a single hotspot (spamming never farms the region).
 *  - If `!knows`: refuses in-world by reaction tier (0=rude, 1=neutral, 2=polite).
 *  - If `knows`: rolls against reveal chance (innkeepers/polite NPCs higher);
 *    either marks the player's map OR gives a direction-only rumor.
 *
 * @param {{
 *   npcSeed: number,
 *   socialGroup?: number,
 *   reactionTier?: number,
 *   isInnkeeper?: boolean,
 *   px: number,
 *   py: number,
 *   regionIndex: number,
 *   ctx?: any,
 *   nowMinutes?: number,
 * }} args
 */
export function resolveNpcHotspotTalk({
  npcSeed,
  socialGroup = 0,
  reactionTier = 1,
  isInnkeeper = false,
  px,
  py,
  regionIndex,
  ctx = null,
  nowMinutes = 0,
}) {
  const list = getActiveHotspotsFor(px, py, regionIndex, ctx);
  if (!list.length) {
    return { knows: false, revealed: false, newlyMarked: false, hotspot: null, reply: t('hotspots.npc.refuse.neutral', "I've heard nothing of note beyond the walls lately.") };
  }
  const undiscovered = list.filter((h) => !_state.discovered[h.id]);
  if (!undiscovered.length) {
    return { knows: false, revealed: false, newlyMarked: false, hotspot: null, reply: t('hotspots.npc.allKnown', 'Sounds like you already know every dark corner of these lands, traveler.') };
  }
  undiscovered.sort((a, b) => Math.hypot(a.x - px, a.y - py) - Math.hypot(b.x - px, b.y - py));
  const nearPool = undiscovered.slice(0, 3);
  const pickIdx = hash32(npcSeed >>> 0, regionIndex, 73, nearPool.length) % nearPool.length;
  const hs = nearPool[pickIdx];

  const knows = isInnkeeper || npcKnowsAboutItem(npcSeed >>> 0, hs.seed >>> 0, socialGroup | 0, 0);
  if (!knows) {
    const rt = Math.max(0, Math.min(2, reactionTier | 0));
    if (rt === 0) return { knows: false, revealed: false, newlyMarked: false, hotspot: hs, reply: t('hotspots.npc.refuse.rude', "Do I look like a scout to you? Watch the roads yourself.") };
    if (rt === 2) return { knows: false, revealed: false, newlyMarked: false, hotspot: hs, reply: t('hotspots.npc.refuse.polite', "I'm afraid I've heard no reliable word of danger in the wilds, friend. Perhaps try an innkeeper.") };
    return { knows: false, revealed: false, newlyMarked: false, hotspot: hs, reply: t('hotspots.npc.refuse.neutral', "I've heard nothing of note beyond the walls lately.") };
  }

  const dir = cardinalDirection(px, py, hs.x, hs.y);
  const threat = immersiveThreatPhrase(hs.effectiveTier, hs.isCrisis);
  const revealChance = isInnkeeper ? 0.85 : reactionTier >= 2 ? 0.65 : Math.max(0.45, CHANCE_TO_REVEAL_LOCATION_ON_MAP);
  const roll = (hash32(npcSeed >>> 0, hs.seed >>> 0, 19, 91) % 1000) / 1000;
  const shouldReveal = roll <= revealChance;

  if (shouldReveal) {
    const newlyMarked = discoverHotspot(hs, 'tavern', nowMinutes);
    return {
      knows: true,
      revealed: true,
      newlyMarked,
      hotspot: hs,
      reply: t('hotspots.npc.mark', 'Folk speak in hushed tones of {name} to the {dir} — {threat}. Here, let me mark it on your map.', {
        name: hs.name,
        dir,
        threat,
      }),
    };
  }
  return {
    knows: true,
    revealed: false,
    newlyMarked: false,
    hotspot: hs,
    reply: t('hotspots.npc.rumor', 'If you ride {dir}, mind yourself near {name} — {threat}. I cannot point to it on parchment, only tell you the road.', {
      name: hs.name,
      dir,
      threat,
    }),
  };
}

// ── HUD Chip Helper ──────────────────────────────────────────────────────────

/** @param {ActiveHotspot | null} hs */
export function setActiveHotspotHud(hs) {
  _activeHudHotspot = hs ?? null;
}

export function getActiveHotspotHud() {
  return _activeHudHotspot;
}

/**
 * Builds a lightweight HUD danger chip while the player stands inside
 * an active hotspot (zero GPU/shader cost, in-world wording only).
 * @param {ActiveHotspot | null} [hs=_activeHudHotspot]
 */
export function buildHotspotHudChip(hs = _activeHudHotspot) {
  if (!hs || riskHotspotsMode() === 'off') return null;
  const name = hs.name;
  const lvl = Math.max(1, Math.min(4, Math.round(hs.effectiveTier || 1)));
  const foot = hs.isCrisis
    ? t('hotspots.hud.crisis', 'Stricken Ground')
    : lvl === 1
      ? t('hotspots.hud.t1', 'Unsettled Wilds')
      : lvl === 2
        ? t('hotspots.hud.t2', 'Perilous Ground')
        : lvl === 3
          ? t('hotspots.hud.t3', 'Dread Territory')
          : t('hotspots.hud.t4', 'Forsaken Ground');
  return {
    active: true,
    id: hs.id,
    name,
    foot,
    blink: Boolean(hs.isCrisis) || lvl >= 4,
    isCrisis: Boolean(hs.isCrisis),
    tier: lvl,
    say: t('hotspots.hud.immersiveAria', '{name} — {label}', { name, label: foot }),
  };
}
