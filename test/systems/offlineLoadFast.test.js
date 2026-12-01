import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  FAST_OFFLINE_BOOT,
  fastOfflineBootOn,
  OFFLINE_BOOT_PIXEL_STUB,
  shouldSkipBootStartBuild,
  needsArenaTraceForSave,
  saveNeedsCsaPreload,
} from '../../src/systems/save/offlineLoadFast.js';
import {
  frameFitBudget,
  BUILD_SLICE_LOADING_MS,
  BUILD_SLICE_MS,
  BUILD_SLICE_FLOOR_MS,
} from '../../src/systems/buildBreather.js';

test('offlineLoadFast: shouldSkipBootStartBuild skips throwaway startPixel only for valid offline world/dungeon saves', () => {
  assert.equal(OFFLINE_BOOT_PIXEL_STUB.centerHeight, 0);
  assert.equal(
    shouldSkipBootStartBuild({
      online: false,
      bootLoadPick: { mostRecent: true },
      snap: { v: 1, locationKey: 'world', world: { pixel: { x: 104, y: 168 } } },
      saveVersion: 1,
    }),
    true,
  );
  assert.equal(
    shouldSkipBootStartBuild({
      online: false,
      bootLoadPick: { key: 0 },
      snap: { v: 1, locationKey: 'dungeon:50050', dungeon: { pixel: { x: 109, y: 158 } } },
      saveVersion: 1,
    }),
    true,
  );
  assert.equal(
    shouldSkipBootStartBuild({
      online: true,
      bootLoadPick: { realm: true },
      snap: { v: 1, locationKey: 'world', world: { pixel: { x: 104, y: 168 } } },
      saveVersion: 1,
    }),
    false,
    'online boot untouched',
  );
  assert.equal(
    shouldSkipBootStartBuild({
      online: false,
      bootLoadPick: { mostRecent: true },
      snap: { v: 99, locationKey: 'world', world: { pixel: { x: 104, y: 168 } } },
      saveVersion: 1,
    }),
    false,
    'version mismatch falls back to building startPixel',
  );
  assert.equal(
    shouldSkipBootStartBuild({
      online: false,
      bootLoadPick: { mostRecent: true },
      snap: { v: 1, locationKey: 'interior' },
      saveVersion: 1,
    }),
    false,
    'unknown locationKey falls back safely',
  );
  assert.equal(shouldSkipBootStartBuild({ online: false, bootLoadPick: null, snap: null }), false);
});

test('offlineLoadFast: needsArenaTraceForSave skips waiting on arenaTraced for offline Iliac Bay saves', () => {
  const onBay = (x, y) => x >= 0 && x < 1000 && y >= 0 && y < 500;
  assert.equal(
    needsArenaTraceForSave({
      online: false,
      snap: { locationKey: 'world', world: { pixel: { x: 104, y: 168 } } },
      onBay,
    }),
    false,
  );
  assert.equal(
    needsArenaTraceForSave({
      online: false,
      snap: { locationKey: 'dungeon:50050', dungeon: { pixel: { x: 109, y: 158 } } },
      onBay,
    }),
    false,
  );
  assert.equal(
    needsArenaTraceForSave({
      online: false,
      snap: { locationKey: 'world', world: { pixel: { x: 1400, y: 700 } } },
      onBay,
    }),
    true,
    'beyond-Bay save still awaits arenaTraced',
  );
  assert.equal(
    needsArenaTraceForSave({
      online: true,
      snap: { locationKey: 'world', world: { pixel: { x: 104, y: 168 } } },
      onBay,
    }),
    true,
    'online untouched',
  );
  assert.equal(needsArenaTraceForSave({ online: false, snap: null, onBay }), true);
});

test('offlineLoadFast: saveNeedsCsaPreload skips await csa.preload() when offline save has no boats', () => {
  assert.equal(saveNeedsCsaPreload({ online: false, extras: { modData: {} } }), false);
  assert.equal(
    saveNeedsCsaPreload({
      online: false,
      extras: { modData: { 'come-sail-away': { placedBoats: [], TemporaryShip: false, currentBoat: -1 } } },
    }),
    false,
  );
  assert.equal(
    saveNeedsCsaPreload({
      online: false,
      extras: { modData: { 'come-sail-away': { placedBoats: [{ Hull: 0 }] } } },
    }),
    true,
  );
  assert.equal(
    saveNeedsCsaPreload({
      online: false,
      extras: { modData: { 'come-sail-away': { TemporaryShip: true } } },
    }),
    true,
  );
  assert.equal(
    saveNeedsCsaPreload({
      online: false,
      extras: { modData: { 'come-sail-away': { currentBoat: 0 } } },
    }),
    true,
  );
  assert.equal(
    saveNeedsCsaPreload({
      online: false,
      extras: { interior: { sailingCabin: { uid: 1 } }, modData: {} },
    }),
    true,
  );
  assert.equal(saveNeedsCsaPreload({ online: true, extras: { modData: {} } }), true, 'online untouched');
});

test('frameFitBudget: loading=true uses BUILD_SLICE_LOADING_MS while loading=false preserves normal budgets', () => {
  assert.equal(
    frameFitBudget({ intervalMs: 16.7, busyMs: 14, awaited: true, loading: true }),
    BUILD_SLICE_LOADING_MS,
  );
  assert.equal(
    frameFitBudget({ intervalMs: 16.7, busyMs: 14, awaited: true, loading: false }),
    BUILD_SLICE_MS,
  );
  assert.equal(
    frameFitBudget({ intervalMs: 16.7, busyMs: 14, awaited: false, loading: false }),
    BUILD_SLICE_FLOOR_MS,
  );
});

test('offlineLoadFast: fastOfflineBootOn kill-switch respects flag, online, URL params, and localStorage', () => {
  assert.equal(FAST_OFFLINE_BOOT, true);
  assert.equal(fastOfflineBootOn({ online: false, params: new URLSearchParams('') }), true);
  assert.equal(fastOfflineBootOn({ online: true, params: new URLSearchParams('') }), false);
  assert.equal(fastOfflineBootOn({ online: false, flag: false }), false);
  for (const val of ['off', '0', 'false']) {
    assert.equal(fastOfflineBootOn({ online: false, params: new URLSearchParams(`fastboot=${val}`) }), false);
    assert.equal(
      fastOfflineBootOn({
        online: false,
        params: new URLSearchParams(''),
        storage: /** @type {any} */ ({ getItem: (k) => (k === 'df_fast_offline_boot' ? val : null) }),
      }),
      false,
    );
  }
  assert.equal(
    shouldSkipBootStartBuild({
      online: false,
      bootLoadPick: { mostRecent: true },
      snap: { v: 1, locationKey: 'world', world: { pixel: { x: 104, y: 168 } } },
      saveVersion: 1,
      enabled: false,
    }),
    false,
  );
  assert.equal(
    needsArenaTraceForSave({
      online: false,
      snap: { locationKey: 'world', world: { pixel: { x: 104, y: 168 } } },
      onBay: () => true,
      enabled: false,
    }),
    true,
  );
  assert.equal(saveNeedsCsaPreload({ online: false, extras: { modData: {} }, enabled: false }), true);
});
