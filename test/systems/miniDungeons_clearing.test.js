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
