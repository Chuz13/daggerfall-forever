// @ts-check
import test from 'node:test';
import assert from 'node:assert/strict';

import {
  setForestSuppression,
  clearForestSuppression,
  syncForestSuppression,
  isTreeSuppressed,
  standTrees,
} from '../../src/scenes/treeHost.js';
import { grassGroundReads } from '../../src/render/grassGround.js';
import { FELLED } from '../../src/ai/cover.js';
import { createMiniDungeonsHost } from '../../src/scenes/miniDungeons/miniDungeonHost.js';
import { getMiniLocationBlueprint } from '../../src/systems/miniDungeons/miniDungeonCatalog.js';
import { generatePixelTerrain } from '../../src/world/terrain/terrainGen.js';

test('treeHost suppressedByOwner unions with Logging loggingSunk and restores cleanly', () => {
  const c0 = [10, 0, 10];
  const c1 = [20, 0, 20];
  const c2 = [30, 0, 30];
  let moves = 0;
  const renderer = {
    moveBillboardBatch(_batch, _centers) {
      moves++;
      return true;
    },
  };
  const forest = {
    groups: new Map([
      ['504_1', { batch: {}, centers: [c0, c1, c2], size: { w: 4, h: 6 }, sunkN: 0 }],
    ]),
    trees: [
      { id: 0, group: '504_1', i: 0, x: 10, y: 0, z: 10, wood: 1 },
      { id: 1, group: '504_1', i: 1, x: 20, y: 0, z: 20, wood: 1 },
      { id: 2, group: '504_1', i: 2, x: 30, y: 0, z: 30, wood: 1 },
    ],
  };

  setForestSuppression(forest, 'md:site1', new Set(['504_1#0']), renderer);
  assert.equal(FELLED.has(c0), true, 'suppressed tree marked FELLED');
  assert.equal(FELLED.has(c1), false, 'unsuppressed tree untouched');
  assert.equal(isTreeSuppressed(forest, forest.trees[0]), true);
  assert.equal(isTreeSuppressed(forest, forest.trees[1]), false);

  // Logging midnight reset (empty loggingSunk) must NOT regrow Mini-Dungeon trees
  forest.loggingSunk = new Set();
  syncForestSuppression(forest, renderer);
  assert.equal(FELLED.has(c0), true, 'Logging reset keeps suppressed tree FELLED');

  // standTrees skips suppressed flats
  const stood = standTrees({ px: 100, py: 100, day: 1, climate: 300, forest, rocks: [] });
  assert.equal(stood.some((t) => t.flat?.id === 0), false, 'standTrees skips suppressed flat');

  // Logging fells tree 1 while md:site1 holds tree 0
  forest.loggingSunk = new Set(['504_1#1']);
  syncForestSuppression(forest, renderer);
  assert.equal(FELLED.has(c0), true);
  assert.equal(FELLED.has(c1), true);

  // Clearing md:site1 restores tree 0 but keeps Logging's tree 1 felled
  clearForestSuppression(forest, 'md:site1', renderer);
  assert.equal(FELLED.has(c0), false, 'cleared Mini-Dungeon tree regrows');
  assert.equal(FELLED.has(c1), true, 'Logging tree stays felled');
  assert.equal(isTreeSuppressed(forest, forest.trees[0]), false);
  assert.ok(moves >= 3);
  FELLED.delete(c1);
});

test('grassGroundReads extraClearings removes blades strictly inside tight discs', () => {
  const dim = 128;
  const tilemapBytes = new Uint8Array(dim * dim);
  // record 2 shifted left by 2
  tilemapBytes.fill(2 << 2);
  const samples = new Float32Array(129 * 129);
  samples.fill(0.05);
  const p = { px: 10, py: 10, groundArchive: 302, tilemapBytes, samples, paths: null, wodSite: null };
  const tables = {
    grassRecords: new Map([[302, new Set([2])]]),
    groundPuddles: new Map(),
    groundMeanColour: new Map(),
  };
  const reads = grassGroundReads({
    pieces: [{ p, t: [0, 0, 0], grass: new Set([2]) }],
    size: 819.2,
    tables,
    sea: 0,
    clearing: null,
    extraClearings: [{ x: 100, z: 100, r: 6 }],
  });
  assert.equal(reads.keep(100, 100), null, 'inside extraClearing is suppressed');
  assert.equal(reads.keep(105, 100), null, 'within disc radius is suppressed');
  assert.notEqual(reads.keep(107, 100), null, 'outside disc radius grows normally');
});

test('miniDungeonHost re-applies vegetation clearing after reskinPixelNow and swap.publish, and covers large sites with tight grassDiscs', async () => {
  const c0 = [409.6, 0, 409.6];
  const c1 = [409.6 + 10.5, 0, 409.6 + 2.0];
  const makeForest = (gk, centers) => ({
    groups: new Map([[gk, { batch: {}, centers, size: { w: 4, h: 6 }, sunkN: 0 }]]),
    trees: centers.map((c, i) => ({ id: i, group: gk, i, x: c[0], y: c[1], z: c[2], wood: 1 })),
  });
  const pixel1 = { px: 15, py: 15, texRemap: new Map(), forest: makeForest('504_1', [c0, c1]) };
  const built = new Map([['15,15', pixel1]]);
  const renderer = {
    moveBillboardBatch: () => true,
    createBillboardBatch: () => ({ draw: () => {} }),
  };
  const mockCol = { heightAt: () => 5, addMesh: () => {}, removeBucket: () => {}, insideSolid: () => false, sphereOverlaps: () => false };
  const host = createMiniDungeonsHost({
    built: () => built,
    renderer,
    pipeline: { holdPlace: () => ({ getGpuMesh: async () => ({ subMeshes: [] }), release: () => {} }) },
    collider: () => mockCol,
    pixelTranslation: (px, py, out) => {
      const r = out ?? [0, 0, 0];
      r[0] = px * 819.2; r[1] = 0; r[2] = py * 819.2;
      return r;
    },
    pixelBuilt: (px, py) => built.get(`${px},${py}`) ?? null,
    getGpuMesh: async () => ({ subMeshes: [] }),
    cpuModel: () => ({ positions: new Float32Array([-2, 0, -2, 2, 4, 2]), indices: new Uint16Array([0, 1, 1]) }),
    getTexture: async () => ({ recordCount: 40, getSize: () => ({ width: 32, height: 32 }), getScale: () => [0, 0] }),
    uploadRecord: () => {},
    worldMinutes: () => 100,
    playerLevel: () => 5,
    playerPos: () => [15 * 819.2 + 409.6, 5, 15 * 819.2 + 409.6 + 30],
    currentPixel: () => ({ x: 15, y: 15 }),
    climateBaseAtPixel: () => 300,
    isOceanPixel: () => false,
  });

  const site = host.forceSpawnHere('ruined_gatehouse', false);
  assert.ok(site);
  // Wait for async buildStand to finish at the chosen site coordinates
  await new Promise((r) => setTimeout(r, 40));

  // Expanded grassDiscs covers outer flanking walls (> 10m from center) with <= 8 tight discs
  const discs = host.grassClearings();
  assert.ok(Array.isArray(discs) && discs.length >= 2 && discs.length <= 8, `expected 2..8 tight discs, got ${discs?.length}`);
  const tX = 15 * 819.2, tZ = 15 * 819.2;
  const bp = getMiniLocationBlueprint('ruined_gatehouse');
  const outerModel = bp.exterior.models.reduce((best, m) => (Math.hypot(m.dx, m.dz) > Math.hypot(best.dx, best.dz) ? m : best), bp.exterior.models[0]);
  const cosY = Math.cos(site.yaw), sinY = Math.sin(site.yaw);
  const omWx = tX + site.lx + outerModel.dx * cosY + outerModel.dz * sinY;
  const omWz = tZ + site.lz - outerModel.dx * sinY + outerModel.dz * cosY;
  const coversOuterModel = discs.some((d) => Math.hypot(omWx - d.x, omWz - d.z) <= d.r);
  assert.equal(coversOuterModel, true, 'outermost flanking wall/model is covered by tight grassDiscs');

  // 1. Simulate reskinPixelNow replacing pixel1.forest with fresh winter forest object
  const m0 = bp.exterior.models[0];
  const w0 = [site.lx + m0.dx * cosY + m0.dz * sinY, 0, site.lz - m0.dx * sinY + m0.dz * cosY];
  const w1 = [site.lx + outerModel.dx * cosY + outerModel.dz * sinY, 0, site.lz - outerModel.dx * sinY + outerModel.dz * cosY];
  pixel1.forest = makeForest('505_1', [w0, w1]);
  host.frame();
  assert.equal(FELLED.has(w0), true, 'winter reskin forest tree inside clearing is re-suppressed');
  assert.equal(FELLED.has(w1), true, 'outer wall winter tree is re-suppressed');

  // 2. Simulate atomic swap.publish replacing built entry with brand-new pixel object
  const s0 = [site.lx + m0.dx * cosY + m0.dz * sinY, 0, site.lz - m0.dx * sinY + m0.dz * cosY];
  const pixel2 = { px: 15, py: 15, texRemap: new Map(), forest: makeForest('504_1', [s0]) };
  built.set('15,15', pixel2);
  host.frame();
  assert.equal(FELLED.has(s0), true, 'swap.publish rebuilt pixel forest is re-suppressed');

  host.destroyAll();
  FELLED.delete(c0); FELLED.delete(c1); FELLED.delete(w0); FELLED.delete(w1); FELLED.delete(s0);
});

test('terrainGen rejects expandedFlatten WoD picks overlapping sea/water tiles without mutating samples', () => {
  const flatSeaWoods = {
    getHeightMapValue: () => 0,
    getHeightMapValuesRange1Dim: () => new Uint8Array(25),
    getLargeHeightMapValuesRange: () => new Uint8Array(25),
  };
  const control = generatePixelTerrain({
    woods: flatSeaWoods,
    px: 200,
    py: 200,
    tilemap: new Uint8Array(128 * 128),
    hasLocation: false,
    climateType: 300,
  });
  const res = generatePixelTerrain({
    woods: flatSeaWoods,
    px: 200,
    py: 200,
    tilemap: new Uint8Array(128 * 128),
    hasLocation: false,
    climateType: 300,
    wod: {
      picks: [{
        flatten: true,
        expandedFlatten: true,
        maxSlopeTan: 0.25,
        rect: { x: 40, y: 40, width: 4, height: 4 },
        hide: true,
      }],
    },
  });
  assert.equal(Number.isNaN(res.wodAverages?.[0]), true, 'coastal/sea expanded WoD pick must be rejected with NaN');
  assert.equal(res.samples[42 * 129 + 42], control.samples[42 * 129 + 42], 'samples remain completely untouched when rejected');
});
