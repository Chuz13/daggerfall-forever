import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  dwRectsCacheKey,
  isValidCachedRects,
  buildDeepWatersLocationRectsSliced,
  buildEtherPlaceRectsSliced,
  loadOrBuildDeepWatersRects,
  saveNeedsImmediateDeepWaters,
  DW_RECTS_SCOPE,
} from '../../../src/world/deepWater/deepWatersRectsCache.js';
import { CLIMATES } from '../../../src/formats/mapsFile.js';
import { deepWatersLocationRects } from '../../../src/world/deepWater/deepWatersClient.js';
import { etherPlaceRects } from '../../../src/world/etherWatersBake.js';
import { createDeepWatersHost } from '../../../src/scenes/deepWater/deepWatersHost.js';

function makeFakeStore() {
  const map = new Map();
  return {
    map,
    async get(k) {
      return map.get(k) ?? null;
    },
    async set(k, v) {
      map.set(k, v);
      return true;
    },
    async sweep(scope, keep) {
      for (const k of [...map.keys()]) {
        if (k.startsWith(scope) && k !== keep) map.delete(k);
      }
      return true;
    },
  };
}

function makeSyntheticWorld() {
  // Coastal strip: x <= 50 is sea (height 2), x > 50 is land (height 60)
  const woods = {
    getHeightMapValue(x, _y) {
      return x <= 50 ? 2 : 60;
    },
    getLargeHeightMapValuesRange(x0, _y0, dim) {
      const side = dim * 3;
      const out = new Uint8Array(side * side);
      for (let py = 0; py < dim; py++) {
        for (let px = 0; px < dim; px++) {
          const val = x0 + px <= 50 ? 2 : 60;
          for (let iy = 0; iy < 3; iy++) {
            for (let ix = 0; ix < 3; ix++) {
              out[(py * 3 + iy) * side + px * 3 + ix] = val;
            }
          }
        }
      }
      return out;
    },
  };
  const groundTiles = Array.from({ length: 16 }, () =>
    Array.from({ length: 16 }, () => ({ tileBitfield: 1, textureRecord: 1 })),
  );
  const block = {
    name: 'TEST00.RMB',
    rmbBlock: {
      fldHeader: {
        groundData: { groundTiles },
        autoMapData: new Uint8Array(64 * 64),
      },
      misc3dObjectRecords: [],
      miscFlatObjectRecords: [],
    },
  };
  const blocks = {
    checkName: () => true,
    getBlockIndex: () => 0,
    getBlock: () => block,
    getBlockName: () => 'TEST00.RMB',
  };
  const maps = {
    getRmbBlockName: () => 'TEST00.RMB',
  };
  const makeLoc = (px, py, id) => ({
    name: `Loc${id}`,
    regionIndex: 0,
    locationIndex: id,
    spawned: false,
    mapTableData: { mapId: 100 + id, locationType: 0 },
    exterior: {
      exteriorData: {
        width: 1,
        height: 1,
        blockNames: ['TEST00.RMB'],
      },
    },
  });
  const locations = [
    [50, 50, makeLoc(50, 50, 1)],
    [100, 100, makeLoc(100, 100, 2)],
  ];
  return { woods, maps, blocks, locations };
}

test('dwRectsCache: buildDeepWatersLocationRectsSliced matches deepWatersLocationRects', async () => {
  const { woods, maps, blocks, locations } = makeSyntheticWorld();
  const syncRows = deepWatersLocationRects(woods, locations, maps, blocks, () => false);
  let yields = 0;
  const asyncRows = await buildDeepWatersLocationRectsSliced(woods, locations, maps, blocks, () => false, {
    sliceMs: 0,
    yieldSlice: async () => {
      yields++;
    },
  });
  assert.ok(syncRows.length >= 1);
  assert.ok(yields >= 1);
  assert.deepEqual(asyncRows, syncRows);
});

test('dwRectsCache: buildEtherPlaceRectsSliced matches etherPlaceRects', async () => {
  const templates = {
    towns: [{ id: 1 }, { id: 2 }],
    havens: [{ id: 3 }],
    ruins: [{ id: 4 }, { id: 5 }],
  };
  const basisA = {
    PW: 2,
    PH: 2,
    walled: false,
    x0: 10,
    y0: 10,
    clear: 2,
    padded: new Uint8Array([1, 0, 0, 1]),
    stamp: new Uint8Array([1, 1, 0, 0]),
    fields: null,
  };
  const rectOf = (t) => ({
    xMin: t.id,
    xMax: t.id + 10,
    yMin: t.id * 2,
    yMax: t.id * 2 + 10,
    shape: t.id % 2 === 0 ? { basis: basisA } : null,
  });
  const syncEther = etherPlaceRects(templates, rectOf);
  let yields = 0;
  const asyncEther = await buildEtherPlaceRectsSliced(templates, rectOf, {
    sliceMs: 0,
    yieldSlice: async () => {
      yields++;
    },
  });
  assert.ok(yields >= 1);
  assert.deepEqual(asyncEther, syncEther);
});

test('dwRectsCache: loadOrBuildDeepWatersRects handles miss, hit, sweep, and dispose', async () => {
  const store = makeFakeStore();
  const woodsBytes = new Uint8Array([1, 2, 3, 4, 5]);
  const blocksBytes = new Uint8Array(128).fill(7);
  const key1 = dwRectsCacheKey({ woodsBytes, blocksBytes, serving: 'v1', expectEther: true, locationCount: 15000 });
  assert.ok(key1 && key1.startsWith(DW_RECTS_SCOPE));

  let waited = 0;
  let builtBay = 0;
  let builtEther = 0;
  const miss = await loadOrBuildDeepWatersRects({
    key: key1,
    store,
    expectEther: true,
    waitBeforeBuild: async () => {
      waited++;
    },
    buildBay: async () => {
      builtBay++;
      return [[1, 2, 3, 4, 5]];
    },
    buildEther: async () => {
      builtEther++;
      return { towns: [[1, 2, 3, 4, -1]], havens: [], ruins: [], bases: [] };
    },
  });
  assert.equal(miss?.cached, false);
  assert.equal(waited, 1);
  assert.equal(builtBay, 1);
  assert.equal(builtEther, 1);
  assert.equal(store.map.size, 1);

  // Cache hit: skips waitBeforeBuild and builders
  const hit = await loadOrBuildDeepWatersRects({
    key: key1,
    store,
    expectEther: true,
    waitBeforeBuild: async () => {
      waited++;
    },
    buildBay: async () => {
      builtBay++;
      return [];
    },
    buildEther: async () => {
      builtEther++;
      return null;
    },
  });
  assert.equal(hit?.cached, true);
  assert.equal(waited, 1);
  assert.equal(builtBay, 1);
  assert.equal(builtEther, 1);
  assert.deepEqual(hit?.rects, [[1, 2, 3, 4, 5]]);

  // New serving key sweeps old key
  const key2 = dwRectsCacheKey({ woodsBytes, blocksBytes, serving: 'v2', expectEther: false, locationCount: 15000 });
  assert.notEqual(key2, key1);
  const miss2 = await loadOrBuildDeepWatersRects({
    key: key2,
    store,
    expectEther: false,
    buildBay: async () => [[9, 8, 7, 6, 5]],
  });
  assert.equal(miss2?.cached, false);
  assert.equal(store.map.size, 1);
  assert.ok(store.map.has(/** @type {string} */ (key2)));
  assert.ok(!store.map.has(key1));

  // Disposed before build completes returns null
  let disposed = false;
  const cancelled = await loadOrBuildDeepWatersRects({
    key: 'dw-rects:cancelled',
    store,
    isDisposed: () => disposed,
    waitBeforeBuild: async () => {
      disposed = true;
    },
    buildBay: async () => [[1, 2, 3, 4, 5]],
  });
  assert.equal(cancelled, null);
  assert.equal(isValidCachedRects({ rects: [], ether: null }, false), true);
  assert.equal(isValidCachedRects({ rects: [], ether: null }, true), false);
});

test('dwRectsCache: createDeepWatersHost with asyncOpen starts non-blocking and disposes cleanly', async () => {
  let resolveOpen;
  const built = new Map();
  const host = createDeepWatersHost({
    woods: { getHeightMapValue: () => 60 },
    built,
    climateAt: () => 0,
    currentPixel: () => ({ x: 100, y: 100 }),
    asyncOpen: () =>
      new Promise((r) => {
        resolveOpen = r;
      }),
  });
  assert.equal(host.bake, null);
  assert.equal(host.promoteNear({ px: 100, py: 100, samples: new Float32Array(1), tilemap: new Uint8Array(1), tilemapBytes: new Uint8Array(1) }), null);
  host.dispose();
  resolveOpen?.({ rects: [], ether: null });
  const ready = await host.ready;
  assert.equal(ready, null);
});

test('dwRectsCache: key embeds computation pin and saveNeedsImmediateDeepWaters detects water/boat saves', () => {
  const woodsBytes = new Uint8Array([1, 2, 3, 4, 5]);
  const blocksBytes = new Uint8Array(128).fill(7);
  const kDefault = dwRectsCacheKey({ woodsBytes, blocksBytes, serving: 's', expectEther: false, locationCount: 100 });
  const kCustom = dwRectsCacheKey({ woodsBytes, blocksBytes, serving: 's', expectEther: false, locationCount: 100, pin: 'deadbeef' });
  assert.ok(kDefault && kDefault.includes(':p'));
  assert.ok(kCustom && kCustom.includes(':pdeadbeef:'));
  assert.notEqual(kDefault, kCustom);

  const { woods } = makeSyntheticWorld();
  const inlandMaps = { getClimateIndex: () => CLIMATES.TemperateWoodland };
  const oceanMaps = { getClimateIndex: () => CLIMATES.Ocean };

  assert.equal(saveNeedsImmediateDeepWaters(null, { woods, maps: inlandMaps }), false);
  assert.equal(saveNeedsImmediateDeepWaters({ locationKey: 'world', world: { pixel: { x: 100, y: 100 } } }, { woods, maps: inlandMaps }), false);
  assert.equal(saveNeedsImmediateDeepWaters({ locationKey: 'dungeon', world: { pixel: { x: 50, y: 50 } } }, { woods, maps: oceanMaps }), false);
  assert.equal(saveNeedsImmediateDeepWaters({ locationKey: 'world', interior: { buildingKey: 1 }, world: { pixel: { x: 50, y: 50 } } }, { woods, maps: oceanMaps }), false);

  assert.equal(saveNeedsImmediateDeepWaters({ locationKey: 'world', world: { pixel: { x: 50, y: 50 } } }, { woods, maps: inlandMaps }), true);
  assert.equal(saveNeedsImmediateDeepWaters({ locationKey: 'world', world: { pixel: { x: 100, y: 100 } } }, { woods, maps: oceanMaps }), true);
  assert.equal(saveNeedsImmediateDeepWaters({ locationKey: 'world', modData: { 'come-sail-away': { IsSailing: true } }, world: { pixel: { x: 100, y: 100 } } }, { woods, maps: inlandMaps }), true);
  assert.equal(saveNeedsImmediateDeepWaters({ locationKey: 'world', modData: { 'come-sail-away': { PlayerOnBoat: true } }, world: { pixel: { x: 100, y: 100 } } }, { woods, maps: inlandMaps }), true);
  assert.equal(saveNeedsImmediateDeepWaters({ locationKey: 'world', modData: { 'come-sail-away': { currentBoat: 0 } }, world: { pixel: { x: 100, y: 100 } } }, { woods, maps: inlandMaps }), true);
  assert.equal(saveNeedsImmediateDeepWaters({ locationKey: 'world', modData: { 'come-sail-away': { TemporaryShip: true } }, world: { pixel: { x: 100, y: 100 } } }, { woods, maps: inlandMaps }), true);
  assert.equal(saveNeedsImmediateDeepWaters({ locationKey: 'world', interior: { sailingCabin: { uid: 1 } }, world: { pixel: { x: 100, y: 100 } } }, { woods, maps: inlandMaps }), true);
  assert.equal(saveNeedsImmediateDeepWaters({ locationKey: 'world', modData: { 'come-sail-away': { placedBoats: [{ Hull: 0 }], currentBoat: -1, TemporaryShip: false } }, world: { pixel: { x: 100, y: 100 } } }, { woods, maps: inlandMaps }), false);
  assert.equal(saveNeedsImmediateDeepWaters({ locationKey: 'world', modData: { 'ocean-holes': { Active: true } }, world: { pixel: { x: 100, y: 100 } } }, { woods, maps: inlandMaps }), true);
});
