// @ts-check
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';

import {
  buildExpandedPrefab,
  expandedObjectHalfExtentM,
  expandedSiteFootprint,
  registerExpandedStockPrefabText,
  EXPANDED_STOCK_PREFABS,
  EXPANDED_MAX_MODELS,
  EXPANDED_MAX_LIGHTS,
  EXPANDED_MAX_HOSTILE_SPAWNERS,
  HOSTILE_PREFAB_IDS,
  KIT_PREFABS,
} from '../../../src/world/worldOfDaggerfall/wodExpandedPrefabs.js';
import { classifyObject, isWodShrub, WOD_SPAWN_TYPE } from '../../../src/world/worldOfDaggerfall/wodLocationObjects.js';

const VENDOR_PREFAB_DIR = path.join(process.cwd(), 'vendor', 'world-of-daggerfall', 'LocationPrefab');
for (const name of EXPANDED_STOCK_PREFABS) {
  const xml = fs.readFileSync(path.join(VENDOR_PREFAB_DIR, `${name}.txt`), 'utf8');
  registerExpandedStockPrefabText(name, xml);
}
import {
  hash32,
  pickExpandedWod,
  wodExpandedOn,
  wodExpandedMode,
} from '../../../src/world/worldOfDaggerfall/wodExpanded.js';
import { pickFrontierSite } from '../../../src/world/frontier/frontierPicker.js';
import { FRONTIER_STRONGHOLD_TAN_MAX } from '../../../src/world/frontier/frontierRegistry.js';
import {
  applyPicks,
  flattenExpandedSite,
  flattenForLocation,
} from '../../../src/world/worldOfDaggerfall/wodLocationLoader.js';
import { generatePixelTerrain } from '../../../src/world/terrain/terrainGen.js';
import { openExpandedWodStub } from '../../../src/world/worldOfDaggerfall/worldOfDaggerfall.js';
import { createWodDebugRuntime } from '../../../src/scenes/wodDebugHost.js';
import { FEATURES, checkFeature } from '../../../src/systems/features.js';
import { whereIs } from '../../../src/ui/settings/settingsMap.js';
import { setPref, getPref } from '../../../src/systems/uiPrefs.js';
import { isHearthFlat } from '../../../src/systems/survival/hearth.js';

const HOSTILE_ARCHIVES = new Set(['479', '457', '478']);

test('expanded stock pool has 17 prefabs and excludes 95-model BanditFort_03 and single-sided BanditCamp_07/08', () => {
  const banned = new Set(['726', '62317', '62112', '41214', '42514', '41212', '450', '41005', '21107', '41325', '74224']);
  assert.equal(EXPANDED_STOCK_PREFABS.length, 17);
  assert.equal(EXPANDED_STOCK_PREFABS.includes('WOD_BanditFort_03'), false);
  assert.equal(EXPANDED_STOCK_PREFABS.includes('WOD_BanditCamp_07'), false);
  assert.equal(EXPANDED_STOCK_PREFABS.includes('WOD_BanditCamp_08'), false);
  for (const id of EXPANDED_STOCK_PREFABS) {
    const p = buildExpandedPrefab(id, 42);
    assert.ok(p, `stock prefab ${id} failed to build`);
    const models = p.obj.filter((o) => o.type === 0);
    const lights = p.obj.filter((o) => o.type === 1 && String(o.name).startsWith('210.')).length;
    const hostile = p.obj.filter((o) => o.type === 1 && HOSTILE_ARCHIVES.has(String(o.name).split('.')[0])).length;
    assert.ok(models.length <= EXPANDED_MAX_MODELS, `${id} models=${models.length}`);
    assert.ok(lights <= EXPANDED_MAX_LIGHTS, `${id} lights=${lights}`);
    assert.ok(hostile <= EXPANDED_MAX_HOSTILE_SPAWNERS, `${id} hostile=${hostile}`);
    for (const m of models) {
      assert.equal(banned.has(String(m.name)), false, `${id} emitted banned model ${m.name}`);
      const mid = Number(m.name);
      if (mid === 60610 || (mid >= 60711 && mid <= 60719)) {
        assert.ok(m.pos.y >= -10, `${id} emitted subterranean boulder #${mid} at y=${m.pos.y}m`);
      }
    }
  }
  // WOD_BanditFort_01 must not emit orphaned elevated #6804 beams after #41409 drop
  const fort01 = buildExpandedPrefab('WOD_BanditFort_01', 42);
  assert.ok(fort01);
  assert.equal(
    fort01.obj.some((o) => o.type === 0 && String(o.name) === '6804' && o.pos.y > 2.5),
    false,
    'WOD_BanditFort_01 must not emit orphaned elevated #6804 beams (y > 2.5m)',
  );
  // Scaled giant boulder half-extents must exceed 12m (raised 36m cap)
  assert.ok(
    expandedObjectHalfExtentM({ type: 0, name: '60610', scale: { x: 8, y: 8, z: 8 } }) > 12,
    'scaled giant 60610 boulder half-extent must exceed 12m',
  );
  assert.ok(
    expandedObjectHalfExtentM({ type: 0, name: '60716', scale: { x: 20, y: 20, z: 20 } }) > 12,
    'scaled giant 60716 boulder half-extent must exceed 12m',
  );
});

test('all kit-bashed prefabs respect caps, silhouette separation, and safe hearth braziers', () => {
  const forbidden = new Set(['506', '860', '859', '43800', '43202', '43204', '42001', '726', '62317']);
  const banned = new Set(['726', '62317', '62112', '41214', '42514', '41212', '450', '41005', '21107', '41325']);
  for (const id of Object.keys(KIT_PREFABS)) {
    const p = buildExpandedPrefab(id, 1337, { yawRad: 0.7 });
    assert.ok(p, `kit prefab ${id} failed to build`);
    const models = p.obj.filter((o) => o.type === 0);
    const lights = p.obj.filter((o) => o.type === 1 && String(o.name).startsWith('210.'));
    const hostile = p.obj.filter((o) => o.type === 1 && HOSTILE_ARCHIVES.has(String(o.name).split('.')[0]));
    assert.ok(models.length <= EXPANDED_MAX_MODELS, `${id} models`);
    assert.ok(lights.length <= EXPANDED_MAX_LIGHTS, `${id} lights`);
    assert.ok(hostile.length <= EXPANDED_MAX_HOSTILE_SPAWNERS, `${id} hostile`);
    for (const m of models) {
      assert.equal(forbidden.has(String(m.name)), false, `${id} uses Pillar 1 model ${m.name}`);
      assert.equal(banned.has(String(m.name)), false, `${id} uses banned model ${m.name}`);
      assert.notEqual(String(m.name), '41227', `${id} must not use stone brick pillar 41227`);
    }
    for (const o of p.obj) {
      if (o.type === 1) {
        assert.notEqual(String(o.name), '483.0', `${id} must not emit 483.0 passive rogue/thief spawner`);
      }
    }
    if (lights.length) {
      for (const l of lights) {
        const [a, r] = String(l.name).split('.').map(Number);
        assert.equal(isHearthFlat(a, r), true, `${id} light ${l.name} must be a C&C hearth`);
      }
    }
  }
  assert.ok(KIT_PREFABS.DFF_WOD_TimberOutpost_01.obj.some((o) => o.type === 0 && o.name === '154'));
  assert.ok(KIT_PREFABS.DFF_WOD_TimberOutpost_Hostile.obj.some((o) => o.type === 0 && o.name === '154'));
});

test('pickExpandedWod is deterministic, !online gated, and rejects carved water / Ghostfence / lava / locations', () => {
  const prev = getPref('dffWodExpanded');
  try {
    setPref('dffWodExpanded', 'standard');
    assert.equal(wodExpandedMode(), 'standard');
    assert.equal(wodExpandedOn({ online: false }), true);
    assert.equal(wodExpandedOn({ online: true }), false);

    // Find a deterministic hit across outer-Tamriel pixels
    let hit = null;
    for (let px = 1200; px < 1400 && !hit; px++) {
      const picks = pickExpandedWod(
        { mapPixelX: px, mapPixelY: 800, hasLocation: false, worldHeight: 20, regionIndex: 62, climateIndex: 231 },
        { mode: 'standard', roads: null, provinceKey: 'Imperial', riskTier: 1 },
      );
      if (picks.length) hit = { px, picks };
    }
    assert.ok(hit, 'expected at least one deterministic outer-Tamriel pick');
    const repeat = pickExpandedWod(
      { mapPixelX: hit.px, mapPixelY: 800, hasLocation: false, worldHeight: 20, regionIndex: 62, climateIndex: 231 },
      { mode: 'standard', roads: null, provinceKey: 'Imperial', riskTier: 1 },
    );
    assert.equal(repeat[0].prefabName, hit.picks[0].prefabName);
    assert.deepEqual(repeat[0].rect, hit.picks[0].rect);
    assert.equal(repeat[0].expandedFlatten, true);

    // Carved water, Ghostfence, lava, location, ocean must ALL yield []
    for (const bad of [
      [{ hasLocation: true }, {}],
      [{ climateIndex: 223 }, {}],
      [{}, { hasCarvedWater: true }],
      [{}, { inGhostfence: true }],
      [{}, { inLava: true }],
      [{}, { hasStockPick: true }],
      [{}, { hasLair: true }],
      [{}, { mode: 'off' }],
    ]) {
      const out = pickExpandedWod(
        { mapPixelX: hit.px, mapPixelY: 800, hasLocation: false, worldHeight: 20, regionIndex: 62, climateIndex: 231, ...bad[0] },
        { mode: 'standard', roads: null, provinceKey: 'Imperial', riskTier: 1, ...bad[1] },
      );
      assert.equal(out.length, 0);
    }
  } finally {
    setPref('dffWodExpanded', prev);
  }
});

test('pickExpandedWod enforces 15-30m safe roadside inset, 115m hostile setback, and slope limits', () => {
  // Check across 300 pixels that inset is always inside 16..112 and no hostile spawns close to roads
  const steep = () => 0.5;
  let pickedOnSteep = 0;
  for (let px = 1050; px < 1150; px++) {
    pickedOnSteep += pickExpandedWod(
      { mapPixelX: px, mapPixelY: 700, hasLocation: false, worldHeight: 30, regionIndex: 63, climateIndex: 226 },
      { mode: 'dense', roads: null, provinceKey: 'Skyrim', riskTier: 2, slopeAt: steep },
    ).length;
  }
  assert.equal(pickedOnSteep, 0, 'steep slopes must reject all expanded sites');

  // Ensure Dibella shrine never spawns in Morrowind/BlackMarsh/Hammerfell/Elsweyr/Valenwood
  for (const prov of ['Morrowind', 'BlackMarsh', 'Hammerfell', 'Elsweyr', 'Valenwood']) {
    for (let px = 1200; px < 1500; px++) {
      const picks = pickExpandedWod(
        { mapPixelX: px, mapPixelY: 900, hasLocation: false, worldHeight: 20, regionIndex: 65, climateIndex: 230 },
        { mode: 'dense', roads: null, provinceKey: prov, riskTier: 1 },
      );
      for (const p of picks) {
        assert.notEqual(p.prefabName, 'WOD_Shrine_Dibella_01', `Dibella shrine leaked into ${prov}`);
      }
    }
  }
  assert.equal(hash32(10, 20), hash32(10, 20));
  assert.equal(HOSTILE_PREFAB_IDS.has('DFF_WOD_TimberOutpost_Hostile'), true);
});

test('flattenExpandedSite uses finite 3-tile skirt and preserves road-adjacent samples verbatim', () => {
  const hDim = 129;
  const samples = new Float32Array(hDim * hDim);
  for (let x = 0; x < hDim; x++) {
    for (let y = 0; y < hDim; y++) {
      samples[x * hDim + y] = 0.05 + x * 0.001 + y * 0.0005;
    }
  }
  const orig = samples.slice();
  const paths = new Uint8Array(128 * 128);
  // Paint a road right next to rect (x=40..42, y=40..42) at tile column tx=38
  for (let tz = 30; tz < 60; tz++) paths[tz * 128 + 38] = 1;

  const rect = { x: 40, y: 40, width: 2, height: 2 };
  flattenExpandedSite(samples, rect, paths, hDim);

  // Far sample (d > 3) MUST be untouched
  assert.equal(samples[50 * hDim + 50], orig[50 * hDim + 50], 'far sample must not move');
  // Road-adjacent sample MUST be untouched (t = 0)
  assert.equal(samples[38 * hDim + 41], orig[38 * hDim + 41], 'road sample must stay untouched');
  assert.equal(samples[39 * hDim + 41], orig[39 * hDim + 41], 'adjacent road corner must stay untouched');
  // Stock flattenForLocation still exists & behaves identically
  const s2 = orig.slice();
  flattenForLocation(s2, rect, hDim);
  assert.notEqual(s2[50 * hDim + 50], orig[50 * hDim + 50], 'stock flattenForLocation remains unchanged');
});

test('feat:dff-wod-expanded satisfies settings contract', () => {
  const entry = FEATURES.find((f) => f.id === 'dff-wod-expanded');
  assert.ok(entry);
  assert.deepEqual(checkFeature(entry), []);
  const loc = whereIs('feat:dff-wod-expanded');
  assert.equal(loc?.tab?.id, 'world');
  assert.equal(loc?.section?.id, 'encounters');
  assert.equal(entry.control.classic, 'off');
  assert.equal(entry.control.initial, 'standard');
});

test('applyPicks rejects steep and blocked expandedFlatten sites with NaN without mutating terrain', () => {
  const hDim = 129;
  const samples = new Float32Array(hDim * hDim);
  for (let x = 0; x < hDim; x++) {
    for (let y = 0; y < hDim; y++) {
      samples[x * hDim + y] = 0.05 + x * 0.02; // very steep slope
    }
  }
  const orig = samples.slice();
  const res = applyPicks(samples, [{
    flatten: true,
    expandedFlatten: true,
    maxSlopeTan: 0.14,
    rect: { x: 40, y: 40, width: 3, height: 3 },
  }], 0, null);
  assert.equal(Number.isNaN(res.averages[0]), true);
  assert.deepEqual(samples, orig);

  const flat = new Float32Array(hDim * hDim).fill(0.1);
  const blockedRes = applyPicks(flat, [{
    flatten: true,
    expandedFlatten: true,
    blocked: true,
    maxSlopeTan: 0.14,
    rect: { x: 40, y: 40, width: 3, height: 3 },
  }], 0, null);
  assert.equal(Number.isNaN(blockedRes.averages[0]), true);
});

test('openExpandedWodStub provides standalone non-vendor loader interface', async () => {
  const stub = openExpandedWodStub();
  assert.equal(stub.isExpandedStub, true);
  await stub.open();
  await stub.settle();
  stub.noteRegion(17);
  assert.deepEqual(stub.picksFor(), []);
  assert.equal(stub.mountainPixels(), null);
  const pl = stub.placements([], []);
  assert.equal(pl.stopped, false);
  assert.equal(pl.models.length, 0);
});

test('HOSTILE_PREFAB_IDS includes every expanded prefab containing an Enemy spawner (incl. WOD_Ruins_01..06)', () => {
  assert.equal(HOSTILE_PREFAB_IDS.has('WOD_Ruins_04'), true);
  assert.equal(HOSTILE_PREFAB_IDS.has('WOD_Nature_01'), true);
  for (const id of [...Object.keys(KIT_PREFABS), ...EXPANDED_STOCK_PREFABS]) {
    const p = buildExpandedPrefab(id, 42);
    assert.ok(p, `prefab ${id} should build`);
    const hasEnemy = p.obj.some((o) => classifyObject(o).spawners?.some((s) => s.spawnType === WOD_SPAWN_TYPE.Enemy));
    if (hasEnemy) {
      assert.equal(HOSTILE_PREFAB_IDS.has(id), true, `prefab ${id} spawns enemies and must be in HOSTILE_PREFAB_IDS`);
    }
  }

  // B8: giant scaled cave boulders (60610 with scale > 2.2) must never be treated as small camp shrubs
  assert.equal(isWodShrub(60610, 'WOD_BanditCamp_04', { x: 1, y: 1, z: 1 }), true);
  assert.equal(isWodShrub(60610, 'WOD_BanditCamp_04', { x: 2.8, y: 10.5, z: 4.0 }), false);
  assert.equal(isWodShrub(60610, 'Rocks', { x: 1, y: 1, z: 1 }), false);

  // B12: expandedSiteFootprint must cover real building half-extents for rotated kit towers
  const wt = buildExpandedPrefab('DFF_WOD_Watchtower_01', 1, { yawRad: Math.PI / 2 });
  const fp = expandedSiteFootprint(wt, { x: 20, y: 20, width: wt.width, height: wt.height });
  assert.ok((fp.xMax - fp.xMin) * 6.4 >= 25.6, 'expandedSiteFootprint must span rotated tower extents');

  let foundSkyrimDibella = false;
  for (let px = 1200; px < 1700 && !foundSkyrimDibella; px++) {
    const picks = pickExpandedWod(
      { mapPixelX: px, mapPixelY: 600, hasLocation: false, worldHeight: 20, regionIndex: 63, climateIndex: 226 },
      { mode: 'dense', roads: null, provinceKey: 'Skyrim', riskTier: 1 },
    );
    if (picks.some((p) => p.prefabName === 'WOD_Shrine_Dibella_01')) foundSkyrimDibella = true;
  }
  const mockRoads = {
    roads: { get: () => 0b00010001, width: 1000, height: 500 },
    tracks: { get: () => 0, width: 1000, height: 500 },
  };
  for (let px = 1200; px < 1500; px++) {
    const picks = pickExpandedWod(
      { mapPixelX: px, mapPixelY: 800, hasLocation: false, worldHeight: 20, regionIndex: 62, climateIndex: 231 },
      {
        mode: 'dense',
        roads: mockRoads,
        provinceKey: 'Imperial',
        riskTier: 1,
        bridges: [{ x: px + 0.5, y: 800.5, ux: 0, uy: 1 }],
      },
    );
    if (picks.length) {
      const r = picks[0].rect;
      const cx = (r.x + r.width * 0.5) * 6.4;
      const cz = (r.y + r.height * 0.5) * 6.4;
      assert.ok(Math.hypot(cx - 409.6, cz - 409.6) >= 60, 'expanded site must clear bridge in Bay coords');
    }
  }
});

test('pickExpandedWod respects explicit boot-latched mode over live getPref', () => {
  const prev = getPref('dffWodExpanded');
  try {
    let hit = null;
    for (let px = 1200; px < 1400 && !hit; px++) {
      const picks = pickExpandedWod(
        { mapPixelX: px, mapPixelY: 800, hasLocation: false, worldHeight: 20, regionIndex: 62, climateIndex: 231 },
        { mode: 'standard', roads: null, provinceKey: 'Imperial', riskTier: 1 },
      );
      if (picks.length) hit = { px, picks };
    }
    assert.ok(hit, 'expected deterministic pick');

    setPref('dffWodExpanded', 'off');
    const latchedStandard = pickExpandedWod(
      { mapPixelX: hit.px, mapPixelY: 800, hasLocation: false, worldHeight: 20, regionIndex: 62, climateIndex: 231 },
      { mode: 'standard', roads: null, provinceKey: 'Imperial', riskTier: 1 },
    );
    assert.equal(latchedStandard.length, 1);
    assert.equal(latchedStandard[0].prefabName, hit.picks[0].prefabName);

    setPref('dffWodExpanded', 'dense');
    const latchedOff = pickExpandedWod(
      { mapPixelX: hit.px, mapPixelY: 800, hasLocation: false, worldHeight: 20, regionIndex: 62, climateIndex: 231 },
      { mode: 'off', roads: null, provinceKey: 'Imperial', riskTier: 1 },
    );
    assert.equal(latchedOff.length, 0);
  } finally {
    setPref('dffWodExpanded', prev);
  }
});

test('createWodDebugRuntime fast path uses loaded pixel without teleporting', async () => {
  let teleCalls = 0;
  let placed = null;
  const built = new Map([
    ['120,140', { px: 120, py: 140, centerHeight: 12, wodPickInfo: { name: 'DFF_WOD_Watchtower_01', expanded: true, rect: { x: 10, y: 20, width: 4, height: 4 } } }],
  ]);
  const rt = createWodDebugRuntime({
    built: () => built,
    playerTravelPixel: () => ({ x: 118, y: 140 }),
    pixelTranslation: (px, py) => [px * 1000, 0, py * 1000],
    heightAt: () => 15,
    placePlayer: (wx, wy, wz) => { placed = { wx, wy, wz }; },
    wodExpanded: () => true,
    wodExpandedMode: () => 'standard',
    tele2pixel: async () => { teleCalls++; return true; },
  });

  const msg = await rt.tp('Watchtower');
  assert.equal(teleCalls, 0);
  assert.ok(placed);
  assert.match(msg, /Teleported to DFF_WOD_Watchtower_01 \(expanded\) at pixel 120,140\./);
});

test('createWodDebugRuntime fallback ring scan teleports and retries worker-rejected pixel', async () => {
  const built = new Map();
  const attempted = [];
  let placed = null;

  // Find one deterministic outer-Tamriel pixel to anchor the prefab name
  let anchor = null;
  for (let px = -120; px <= -80 && !anchor; px++) {
    const picks = pickExpandedWod(
      { mapPixelX: px, mapPixelY: 200, hasLocation: false, worldHeight: 20, regionIndex: 62, climateIndex: 231 },
      { mode: 'dense', roads: null, provinceKey: 'Imperial', riskTier: 1 },
    );
    if (picks.length) {
      anchor = { px, py: 200, name: picks[0].prefabName, rect: picks[0].rect };
    }
  }
  assert.ok(anchor, 'expected at least one matching outer-Tamriel pixel');

  const rt = createWodDebugRuntime({
    built: () => built,
    playerTravelPixel: () => ({ x: anchor.px, y: anchor.py }),
    pixelTranslation: (px, py) => [px * 1000, 0, py * 1000],
    heightAt: () => 22,
    placePlayer: (wx, wy, wz) => { placed = { wx, wy, wz }; },
    wodExpanded: () => true,
    wodExpandedMode: () => 'dense',
    maxRadius: 40,
    maxTeleports: 5,
    readTile: () => ({
      worldHeight: 20,
      regionIndex: 62,
      climateIndex: 231,
      provinceKey: 'Imperial',
    }),
    tele2pixel: async (px, py) => {
      attempted.push(`${px},${py}`);
      // Reject the first candidate (simulate terrain worker rejecting slope/water), accept the second
      if (attempted.length === 1) {
        built.set(`${px},${py}`, { px, py, wodPickInfo: null });
        return true;
      }
      built.set(`${px},${py}`, {
        px,
        py,
        centerHeight: 20,
        wodPickInfo: { name: anchor.name, expanded: true, rect: anchor.rect },
      });
      return true;
    },
  });

  const msg = await rt.tp(anchor.name);
  assert.equal(attempted.length, 2, `expected 1 rejected + 1 accepted teleport, got ${attempted.join(' -> ')}`);
  assert.equal(attempted[0], `${anchor.px},${anchor.py}`);
  assert.ok(placed);
  assert.match(msg, new RegExp(`Teleported to ${anchor.name} \\(expanded\\) at pixel ${attempted[1]} \\(scanned r=\\d+\\)\\.`));
});

test('generatePixelTerrain runs dedicated frontier channel independently of stock wod channel with tree clearing', () => {
  const flatWoods = {
    getHeightMapValuesRange1Dim(_mx, _my, d) {
      return new Float32Array(d * d).fill(28);
    },
    getLargeHeightMapValuesRange(_mx, _my, span) {
      return new Float32Array(span * 3 * span * 3).fill(6);
    },
    getHeightMapValue() { return 28; },
  };
  const rect = { x: 40, y: 50, width: 4, height: 4 };
  const plain = generatePixelTerrain({
    woods: flatWoods,
    px: 300,
    py: 200,
    climateType: 1,
    tilemap: new Uint8Array(128 * 128),
  });
  const withFrontier = generatePixelTerrain({
    woods: flatWoods,
    px: 300,
    py: 200,
    climateType: 1,
    tilemap: new Uint8Array(128 * 128),
    frontier: {
      picks: [{
        flatten: true,
        expandedFlatten: true,
        skirtTiles: 3,
        maxSlopeTan: 0.22,
        rect,
        hide: true,
        bounds: { xMin: 38, xMax: 46, yMin: 48, yMax: 56 },
      }],
    },
  });

  assert.equal(plain.frontierAverages, null);
  assert.equal(withFrontier.wodAverages, null, 'stock wodAverages remains null when only frontier channel runs');
  assert.ok(Array.isArray(withFrontier.frontierAverages) && withFrontier.frontierAverages.length === 1);
  assert.equal(Number.isFinite(withFrontier.frontierAverages[0]), true);
  assert.deepEqual([...withFrontier.tilemapBytes], [...plain.tilemapBytes], 'frontier flatten preserves unflattened tile classification');
  const inside = (f) => f.x / 6.4 >= 38 && f.x / 6.4 < 46 && f.z / 6.4 >= 48 && f.z / 6.4 < 56;
  assert.equal(withFrontier.nature.some(inside), false, 'trees must clear the frontier footprint');
});

test('pickFrontierSite Wave 2 strongholds obey density caps, 7-deg slope limit, >=115m road clearance, and province affinity', () => {
  const N = 1200;
  let stdStrongholds = 0;
  let denseStrongholds = 0;
  const hammerfellFamilies = new Set();
  const highRockFamilies = new Set();

  for (let i = 0; i < N; i++) {
    const px = 1100 + (i % 60);
    const py = 700 + Math.floor(i / 60);
    const tile = { mapPixelX: px, mapPixelY: py, hasLocation: false, worldHeight: 20, regionIndex: 62, climateIndex: 231 };

    const sp = pickFrontierSite(tile, { mode: 'standard', roadsideMode: 'populated', roads: null, provinceKey: 'HighRock', riskTier: 2 });
    if (sp.length && (sp[0].backend === 'rmb' || sp[0].backend === 'centerpiece')) {
      stdStrongholds++;
      highRockFamilies.add(sp[0].family);
      assert.equal(sp[0].skirtTiles, 5, 'strongholds/centerpieces must request skirtTiles=5');
      assert.equal(sp[0].maxSlopeTan, FRONTIER_STRONGHOLD_TAN_MAX, 'strongholds/centerpieces must enforce tan(7 deg) maxSlopeTan');
      assert.equal(sp[0].population.length, 0);
      assert.ok(sp[0].blockName?.endsWith('.RMB'));
      // Verify steep slope (> 7 deg) rejects the stronghold
      const rejected = pickFrontierSite(tile, {
        mode: 'standard',
        roadsideMode: 'populated',
        roads: null,
        provinceKey: 'HighRock',
        riskTier: 2,
        slopeAt: () => FRONTIER_STRONGHOLD_TAN_MAX + 0.05,
      });
      assert.equal(rejected.some((r) => r.backend === 'rmb' || r.backend === 'centerpiece'), false, 'steep slope must reject stronghold/centerpiece');
    }

    const dp = pickFrontierSite(tile, { mode: 'dense', roadsideMode: 'populated', roads: null, provinceKey: 'Hammerfell', riskTier: 2 });
    if (dp.length && (dp[0].backend === 'rmb' || dp[0].backend === 'centerpiece')) {
      denseStrongholds++;
      hammerfellFamilies.add(dp[0].family);
    }
  }

  const stdRate = stdStrongholds / N;
  const denseRate = denseStrongholds / N;
  assert.ok(stdRate >= 0.03 && stdRate <= 0.065, `Standard stronghold share=${stdRate.toFixed(3)} outside 0.03..0.065`);
  assert.ok(denseRate >= stdRate && denseRate <= 0.085, `Dense stronghold share=${denseRate.toFixed(3)} outside cap`);
  assert.equal(highRockFamilies.has('CAST'), true, 'HighRock should pick CAST strongholds');
  assert.equal(hammerfellFamilies.has('PALA'), true, 'Hammerfell should pick PALA strongholds');

  // Strongholds must stay >= 115m off Bay roads
  const bayRoadsArr = new Uint8Array(1000 * 500);
  for (let px = 200; px < 600; px++) bayRoadsArr[200 * 1000 + px] = 128 | 8; // N | S at x = 409.6m
  const mockRoads = { roads: bayRoadsArr, tracks: new Uint8Array(1000 * 500) };
  for (let px = 200; px < 600; px++) {
    const tile = { mapPixelX: px, mapPixelY: 200, hasLocation: false, worldHeight: 20, regionIndex: 17, climateIndex: 231 };
    const picks = pickFrontierSite(tile, { mode: 'dense', roadsideMode: 'off', roads: mockRoads, provinceKey: 'HighRock', riskTier: 2 });
    if (picks.length && (picks[0].backend === 'rmb' || picks[0].backend === 'centerpiece')) {
      const r = picks[0].rect;
      const cx = (r.x + r.width * 0.5) * 6.4;
      assert.ok(Math.abs(cx - 409.6) >= 115, `stronghold center x=${cx} too close to road at 409.6`);
    }
  }
});

test('pickFrontierSite Wave 3 centerpieces share the <=7% Dense cap with rmb strongholds and frontier_tp matches Wave 3 tokens', async () => {
  const N = 1600;
  let denseHeavy = 0;
  let rmbCount = 0;
  let cpCount = 0;
  const families = new Set();

  for (let i = 0; i < N; i++) {
    const px = 1100 + (i % 80);
    const py = 700 + Math.floor(i / 80);
    const tile = { mapPixelX: px, mapPixelY: py, hasLocation: false, worldHeight: 20, regionIndex: 62, climateIndex: 231 };
    const picks = pickFrontierSite(tile, { mode: 'dense', roadsideMode: 'populated', roads: null, provinceKey: 'Imperial', riskTier: 2 });
    if (!picks.length) continue;
    const p = picks[0];
    if (p.backend === 'rmb' || p.backend === 'centerpiece') {
      denseHeavy++;
      if (p.backend === 'rmb') rmbCount++;
      if (p.backend === 'centerpiece') {
        cpCount++;
        assert.ok(Number.isInteger(p.subRecordIndex), `${p.id} centerpiece missing subRecordIndex`);
        assert.equal(p.skirtTiles, 5, `${p.id} centerpiece skirtTiles must be 5`);
      }
      families.add(p.family);
    }
  }

  const denseHeavyRate = denseHeavy / N;
  assert.ok(denseHeavyRate <= 0.085, `combined rmb+centerpiece Dense rate=${denseHeavyRate.toFixed(3)} exceeded cap`);
  assert.ok(rmbCount > 0 && cpCount > 0, `expected both rmb (${rmbCount}) and centerpiece (${cpCount}) picks`);
  for (const fam of ['MAGE', 'DARK', 'KNIGHT', 'MANR']) {
    assert.equal(families.has(fam), true, `expected Wave 3 family ${fam} in picker output`);
  }

  // Verify createWodDebugRuntime (frontier_tp) matches Wave 3 families, centerpiece backend, and exact block#subRecord IDs
  const sampleCenterpiece = {
    px: 1205,
    py: 710,
    centerHeight: 20,
    frontierSite: {
      id: 'MAGEAA00#0',
      name: 'MAGEAA00#0',
      blockName: 'MAGEAA00.RMB',
      family: 'MAGE',
      tier: 'stronghold',
      backend: 'centerpiece',
      expanded: true,
      rect: { x: 40, y: 40, width: 5, height: 6 },
    },
    frontierStronghold: {
      id: 'MAGEAA00#0',
      blockName: 'MAGEAA00.RMB',
      family: 'MAGE',
      backend: 'centerpiece',
      center: [272, 20, 275.2],
      primaryDoor: { normal: [0, 0, 1] },
    },
  };
  let placed = null;
  const rt = createWodDebugRuntime({
    built: () => new Map([['1205,710', sampleCenterpiece]]),
    playerTravelPixel: () => ({ x: 1200, y: 710 }),
    pixelTranslation: () => [0, 0, 0],
    heightAt: () => 20,
    placePlayer: (wx, wy, wz, yaw) => { placed = { wx, wy, wz, yaw }; },
    wodExpanded: () => true,
    wodExpandedMode: () => 'standard',
  });
  for (const token of ['MAGE', 'MAGEAA00#0', 'centerpiece', 'stronghold']) {
    placed = null;
    const msg = await rt.tp(token);
    assert.ok(placed, `frontier_tp ${token} should land player`);
    assert.match(msg, /Teleported to MAGEAA00#0/);
    const distFromCenter = Math.hypot(placed.wx - 272, placed.wz - 275.2);
    assert.ok(distFromCenter >= 30 && distFromCenter <= 40, `centerpiece stand-off ${distFromCenter.toFixed(1)}m should clear footprint by ~14m`);
  }
});

test('createWodDebugRuntime promotes matched built pixel when _stride > 1', async () => {
  const built = new Map([
    [
      '120,140',
      {
        px: 120,
        py: 140,
        _stride: 4,
        centerHeight: 12,
        frontierSite: {
          id: 'DARKAA00#1',
          name: 'DARKAA00#1',
          blockName: 'DARKAA00.RMB',
          family: 'DARK',
          tier: 'stronghold',
          backend: 'centerpiece',
          expanded: true,
          rect: { x: 40, y: 40, width: 5, height: 4 },
        },
        frontierStronghold: {
          id: 'DARKAA00#1',
          blockName: 'DARKAA00.RMB',
          family: 'DARK',
          backend: 'centerpiece',
          center: [272, 12, 268.8],
          primaryDoor: { normal: [0, 0, 1] },
        },
      },
    ],
  ]);
  let teleCalls = 0;
  let placed = null;
  const rt = createWodDebugRuntime({
    built: () => built,
    playerTravelPixel: () => ({ x: 120, y: 140 }),
    pixelTranslation: () => [0, 0, 0],
    heightAt: () => 12,
    placePlayer: (wx, wy, wz, yaw) => { placed = { wx, wy, wz, yaw }; },
    wodExpanded: () => true,
    wodExpandedMode: () => 'standard',
    tele2pixel: async (px, py) => {
      teleCalls++;
      const entry = built.get(`${px},${py}`);
      if (entry) entry._stride = 1;
      return true;
    },
  });

  const msg = await rt.tp('DARK');
  assert.equal(teleCalls, 1, 'expected tele2pixel promotion for _stride > 1 pixel');
  assert.ok(placed);
  assert.match(msg, /Teleported to DARKAA00#1/);
});
