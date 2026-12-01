// @ts-check
// Cached, time-sliced Deep Waters location rects builder for offline boot.
// Preserves byte-for-byte output of `deepWatersLocationRects` and `etherPlaceRects`
// while moving the multi-second work off the blocking boot path and caching in IndexedDB.

import { classifyPixel, PIXEL_LAND, PIXEL_MIXED } from './deepWatersBake.js';
import { BAKE_GENERATOR_VERSION } from './deepWatersBakeCache.js';
import { locationRectReader } from '../terrain/terrainTiles.js';
import { CLIMATES } from '../../formats/mapsFile.js';
import { bytesStamp, textStamp, derivedValueStore, keepAnswer, fnv1a, firstVisitPin } from '../../systems/firstVisit/firstVisitStore.js';

export const DW_RECTS_CACHE_VERSION = 1;
export const DW_RECTS_SCOPE = 'dw-rects:';

const defaultYield = () => new Promise((resolve) => setTimeout(resolve, 0));

/**
 * Computes the cache key for Deep Waters location rects.
 * @param {{ woodsBytes: Uint8Array|null, blocksBytes: Uint8Array|null, serving: string, expectEther: boolean, locationCount: number, pin?: string }} o
 * @returns {string|null}
 */
export function dwRectsCacheKey({ woodsBytes, blocksBytes, serving, expectEther, locationCount, pin = firstVisitPin('dwRects') }) {
  if (!woodsBytes?.length || !blocksBytes?.length) return null;
  const woodsHash = fnv1a(woodsBytes).toString(36);
  const bStamp = bytesStamp(blocksBytes);
  if (!bStamp) return null;
  const sStamp = textStamp(serving, expectEther ? 'ether1' : 'ether0', String(locationCount | 0));
  return `${DW_RECTS_SCOPE}v${DW_RECTS_CACHE_VERSION}:p${pin}:b${BAKE_GENERATOR_VERSION}:${woodsHash}:${bStamp}:${sStamp}`;
}

/**
 * Returns true if the save starts in/on water, on a coastal pixel, on a CSA boat, or in active Ocean Holes,
 * so a cold `dw-rects` cache miss should build immediately rather than waiting for `_bootSettled`.
 * @param {any} snap
 * @param {{ woods?: any, maps?: any }} [ctx]
 * @returns {boolean}
 */
export function saveNeedsImmediateDeepWaters(snap, { woods = null, maps = null } = {}) {
  if (!snap || typeof snap !== 'object') return false;
  if (snap.interior?.sailingCabin) return true;
  const csa = snap.modData?.['come-sail-away'];
  if (
    (Number.isInteger(csa?.currentBoat) && csa.currentBoat >= 0) ||
    csa?.TemporaryShip ||
    csa?.IsSailing ||
    csa?.PlayerOnBoat
  ) {
    return true;
  }
  if (snap.modData?.['ocean-holes']?.Active) return true;
  if (snap.locationKey === 'world' && snap.world?.pixel && !snap.interior) {
    const px = Number(snap.world.pixel.x);
    const py = Number(snap.world.pixel.y);
    if (Number.isFinite(px) && Number.isFinite(py)) {
      if (maps?.getClimateIndex && maps.getClimateIndex(px, py) === CLIMATES.Ocean) return true;
      if (woods && classifyPixel(woods, px, py) !== PIXEL_LAND) return true;
    }
  }
  return false;
}

/**
 * Validates a cached rects payload.
 * @param {any} v
 * @param {boolean} expectEther
 * @returns {boolean}
 */
export function isValidCachedRects(v, expectEther) {
  if (!v || !Array.isArray(v.rects)) return false;
  if (expectEther) {
    return !!(
      v.ether &&
      Array.isArray(v.ether.towns) &&
      Array.isArray(v.ether.havens) &&
      Array.isArray(v.ether.ruins) &&
      Array.isArray(v.ether.bases)
    );
  }
  return v.ether == null;
}

/**
 * Time-sliced equivalent of `deepWatersLocationRects` in `deepWatersClient.js`.
 * @param {any} woods
 * @param {Iterable<[number, number, any]>} locations
 * @param {any} maps
 * @param {any} blocks
 * @param {(loc: any) => boolean} [meets]
 * @param {{ sliceMs?: number, isDisposed?: () => boolean, yieldSlice?: () => Promise<void> }} [opts]
 * @returns {Promise<any[]|null>}
 */
export async function buildDeepWatersLocationRectsSliced(
  woods,
  locations,
  maps,
  blocks,
  meets = () => false,
  { sliceMs = 5, isDisposed = () => false, yieldSlice = defaultYield } = {},
) {
  const rows = [];
  const rectOf = locationRectReader(maps, blocks);
  const nearWater = (px, py) => {
    for (let dy = -1; dy <= 1; dy++) {
      for (let dx = -1; dx <= 1; dx++) {
        if (classifyPixel(woods, px + dx, py + dy) !== PIXEL_LAND) return true;
      }
    }
    return false;
  };
  let sliceStart = globalThis.performance?.now?.() ?? Date.now();
  for (const [px, py, loc] of locations) {
    if (isDisposed()) return null;
    if (!loc || loc.spawned) continue;
    const met = meets(loc);
    if (classifyPixel(woods, px, py) !== PIXEL_MIXED && !(met && nearWater(px, py))) continue;
    /** @type {any} */
    const r = rectOf(loc);
    rows.push([
      // BAY-OWN: classic WOODS.WLD 1000x500 Bay bake key (matched by rectsLookup in deepWatersBakeCache.js; rest of Tamriel uses TamrielWatersBake)
      py * 1000 + px,
      r.xMin,
      r.xMax,
      r.yMin,
      r.yMax,
      ...(r.shape ? [r.shape, ...(met ? [1] : [])] : []),
    ]);
    const now = globalThis.performance?.now?.() ?? Date.now();
    if (now - sliceStart >= sliceMs) {
      await yieldSlice();
      if (isDisposed()) return null;
      sliceStart = globalThis.performance?.now?.() ?? Date.now();
    }
  }
  return rows;
}

/**
 * Time-sliced equivalent of `etherPlaceRects` in `etherWatersBake.js`.
 * @param {{ towns?: any[], havens?: any[], ruins?: any[] } | null} templates
 * @param {(template: any) => { xMin: number, xMax: number, yMin: number, yMax: number, shape?: any }} rectOf
 * @param {{ sliceMs?: number, isDisposed?: () => boolean, yieldSlice?: () => Promise<void> }} [opts]
 * @returns {Promise<{ towns: any[], havens: any[], ruins: any[], bases: any[] }|null>}
 */
export async function buildEtherPlaceRectsSliced(
  templates,
  rectOf,
  { sliceMs = 5, isDisposed = () => false, yieldSlice = defaultYield } = {},
) {
  /** @type {any[]} */
  const bases = [];
  const seen = new Map();
  /** @param {ArrayLike<number>} a */
  const pack = (a) => {
    const bits = new Uint8Array((a.length + 7) >> 3);
    for (let i = 0; i < a.length; i++) if (a[i]) bits[i >> 3] |= 1 << (i & 7);
    return bits;
  };
  /** @param {any} b */
  const basisIndex = (b) => {
    if (!b) return -1;
    const bits = pack(b.padded);
    const stamp = pack(b.stamp);
    const fields = b.fields ? pack(b.fields) : null;
    const key = `${b.PW},${b.PH},${b.walled ? 1 : 0},${b.x0},${b.y0},${b.clear}:${bits.join(',')}:${stamp.join(',')}:${fields?.join(',') ?? ''}`;
    let k = seen.get(key);
    if (k === undefined) {
      k = bases.length;
      seen.set(key, k);
      bases.push({ PW: b.PW, PH: b.PH, walled: b.walled, x0: b.x0, y0: b.y0, clear: b.clear, bits, stamp, fields });
    }
    return k;
  };
  let sliceStart = globalThis.performance?.now?.() ?? Date.now();
  /** @param {any[]|undefined} list */
  const rows = async (list) => {
    const out = [];
    for (const t of list ?? []) {
      if (isDisposed()) return null;
      const r = rectOf(t);
      out.push([r.xMin, r.xMax, r.yMin, r.yMax, basisIndex(r.shape?.basis ?? null)]);
      const now = globalThis.performance?.now?.() ?? Date.now();
      if (now - sliceStart >= sliceMs) {
        await yieldSlice();
        if (isDisposed()) return null;
        sliceStart = globalThis.performance?.now?.() ?? Date.now();
      }
    }
    return out;
  };
  const towns = await rows(templates?.towns);
  if (!towns || isDisposed()) return null;
  const havens = await rows(templates?.havens);
  if (!havens || isDisposed()) return null;
  const ruins = await rows(templates?.ruins);
  if (!ruins || isDisposed()) return null;
  return { towns, havens, ruins, bases };
}

/**
 * Loads cached Deep Waters rects or builds them asynchronously after `waitBeforeBuild`.
 * @param {{
 *   key: string|null,
 *   store?: { get(k: string): Promise<any>, set(k: string, v: any): Promise<any>, sweep?(scope: string, keep: string): Promise<any> } | null,
 *   waitBeforeBuild?: (() => Promise<any>) | null,
 *   buildBay: () => Promise<any[]|null>,
 *   buildEther?: (() => Promise<any|null>) | null,
 *   expectEther?: boolean,
 *   isDisposed?: () => boolean
 * }} o
 * @returns {Promise<{ rects: any[], ether: any, cached: boolean }|null>}
 */
export async function loadOrBuildDeepWatersRects({
  key,
  store = derivedValueStore(),
  waitBeforeBuild = null,
  buildBay,
  buildEther = null,
  expectEther = false,
  isDisposed = () => false,
}) {
  if (key && store) {
    const hit = await store.get(key);
    if (isDisposed()) return null;
    if (isValidCachedRects(hit, expectEther)) {
      return { rects: hit.rects, ether: expectEther ? hit.ether : null, cached: true };
    }
  }
  if (waitBeforeBuild) {
    await waitBeforeBuild();
    if (isDisposed()) return null;
  }
  const rects = await buildBay();
  if (!rects || isDisposed()) return null;
  const ether = expectEther && buildEther ? await buildEther() : null;
  if ((expectEther && !ether) || isDisposed()) return null;
  if (key && store) {
    await keepAnswer(store, key, { rects, ether }, DW_RECTS_SCOPE).catch(() => false);
  }
  return { rects, ether, cached: false };
}
