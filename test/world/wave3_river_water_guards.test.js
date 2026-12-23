import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createMiniDungeonsHost } from '../../src/scenes/miniDungeons/miniDungeonHost.js';
import { findSafeSiteCenter } from '../../src/systems/living/livingWorldSpawner.js';
import { standMineNodes } from '../../src/scenes/mineHost.js';
import { createGatherHost } from '../../src/scenes/gatherHost.js';
import { exteriorSurfaces, downProbe, ON_EXTERIOR_WATER } from '../../src/player/exteriorSurface.js';
import { CAPSULE_RADIUS, SWIM_HEIGHT } from '../../src/player/motor.js';

const read = (p) => readFileSync(new URL(`../../${p}`, import.meta.url), 'utf8');

test('Fix 1: miniDungeonHost chooseSiteSpot rejects wet fallback spots when spotOk returns false', async () => {
  const host = createMiniDungeonsHost({
    built: () => new Map([['1817,685', { px: 1817, py: 685, samples: new Float32Array(129 * 129), tilemap: new Uint8Array(128 * 128), batches: [] }]]),
    collider: () => ({ heightAt: () => 100 }),
    pixelTranslation: () => [0, 0, 0],
    currentPixel: () => ({ x: 1817, y: 685 }),
    climateBaseAtPixel: () => 231,
    playerPos: () => [400, 100, 400],
    spotOk: () => false, // entire pixel is water
    worldMinutes: () => 1000,
    playerLevel: () => 5,
    playerGender: () => 'male',
    renderer: {},
    pipeline: {},
    getTexture: async () => null,
    loadModel: async () => null,
    spawnFoe: () => null,
    removeFoe: () => {},
  });
  const spawned = host.forceSpawnHere('bandit_camp');
  assert.equal(spawned?.lx ?? null, null, 'land mini-dungeon must not place lx when spotOk refuses all candidates');
  assert.equal(spawned?.lz ?? null, null, 'land mini-dungeon must not place lz when spotOk refuses all candidates');
});

test('Fix 2: livingWorldSpawner findSafeSiteCenter skips wet angles and picks a dry spot', () => {
  const feet = [100, 50, 100];
  // Block angle 0 (positive Z) with water; allow east (positive X)
  const isWaterAt = (x, z) => z > 105 && Math.abs(x - 100) < 10;
  const spot = findSafeSiteCenter({
    heightAt: () => 50,
    isWaterAt,
  }, feet, 16, 0, 4);
  assert.equal(spot.suitable, true);
  assert.equal(isWaterAt(spot.x, spot.z), false, 'selected living site center must be dry');

  // If inner ring is all water, wider ring finds dry ground
  const ringWater = (x, z) => Math.hypot(x - 100, z - 100) < 22;
  const wide = findSafeSiteCenter({
    heightAt: () => 50,
    isWaterAt: ringWater,
  }, feet, 16, 0, 4);
  assert.equal(wide.suitable, true);
  assert.equal(ringWater(wide.x, wide.z), false, 'wider ring must find dry ground outside flooded inner ring');

  // If everything is water, fallback reports inWater: true instead of silently dropping into water
  const allWater = findSafeSiteCenter({
    heightAt: () => 50,
    isWaterAt: () => true,
  }, feet, 16, 0, 4);
  assert.equal(allWater.suitable, false);
  assert.equal(allWater.inWater, true);
});

test('Fix 2 (source): world.js bandOk rejects carved river/lake water past the Bay', () => {
  const w = read('src/scenes/world.js');
  assert.match(
    w,
    /const bandOk = \(x, z\) => \{[\s\S]{0,200}if \(tamrielLand && !inBay\(px, py\) && waterAt\(x \/ 32768, 499 - z \/ 32768\)\) return false;/,
  );
  assert.match(w, /isWaterAt:\s*\(x, z, r = 0\) => _inExteriorWater\(x, z, r\)/);
});

test('Fix 3: mineHost standMineNodes does not claim a rock foot standing on a water tile', () => {
  const samples = new Float32Array(129 * 129).fill(0.5);
  const tilemap = new Uint8Array(128 * 128).fill(3); // stone everywhere
  // Flood a 20x20 tile patch around (64, 64) with raw water tile 0
  for (let ty = 54; ty < 74; ty++) {
    for (let tx = 54; tx < 74; tx++) {
      tilemap[ty * 128 + tx] = 0;
    }
  }
  const tileM = 819.2 / 128;
  const wetRock = [60 * tileM, 0, 60 * tileM, 66 * tileM, 2, 66 * tileM];
  const nodes = standMineNodes({
    px: 1817,
    py: 685,
    day: 1,
    climate: 231,
    samples,
    tilemap,
    rocks: [wetRock],
    fields: true,
  });
  for (const n of nodes) {
    const tx = Math.min(127, Math.max(0, Math.floor(n.local[0] / tileM)));
    const ty = Math.min(127, Math.max(0, Math.floor(n.local[2] / tileM)));
    assert.notEqual(tilemap[ty * 128 + tx] & 0x3f, 0, `node ${n.key} must not stand on water tile (${tx}, ${ty})`);
  }
});

test('Fix 3: gatherHost filters ground nodes on water tiles while preserving dry nodes and fishing schools', async () => {
  const tileM = 819.2 / 128;
  const tilemap = new Uint8Array(128 * 128).fill(2); // grass
  tilemap[10 * 128 + 10] = 0; // water tile at (10, 10)
  const entry = {
    px: 1817,
    py: 685,
    samples: new Float32Array(129 * 129).fill(0.5),
    tilemap,
    batches: [],
  };
  const built = new Map([['1817,685', entry]]);
  const placed = [];
  const makeKind = (id, where, nodes) => ({
    id,
    professions: [id],
    where,
    gone: () => false,
    nodesOf: () => nodes,
    flatsOf: () => [],
    stood: (_e, kept) => placed.push({ id, keys: kept.map((n) => n.key) }),
  });
  const host = createGatherHost({
    book: { state: { open: true }, pixel: () => null, isGone: () => false, isCounting: () => false },
    hud: { showPrompt() {}, hidePrompt() {}, showAct() {}, hideAct() {} },
    kinds: [
      makeKind('herb', 'wild', [
        { key: 'wet-herb', local: [10.5 * tileM, 10, 10.5 * tileM] },
        { key: 'dry-herb', local: [20.5 * tileM, 10, 20.5 * tileM] },
      ]),
      makeKind('haul', null, [
        { key: 'wet-school', local: [10.5 * tileM, 10, 10.5 * tileM] },
      ]),
    ],
    built: () => built,
    nowMs: () => 0,
    pixelInfo: () => ({ climate: 231, region: 65, jungle: false }),
    pixelTranslation: () => [0, 0, 0],
    renderer: {},
    getTexture: async () => null,
    uploadRecord: () => {},
    billboardSize: () => ({ w: 1, h: 1 }),
    flatBatchAabb: () => [0, 0, 0, 1, 1, 1],
    entity: () => ({}),
    eye: () => [0, 0, 0],
    dir: () => [0, 0, 1],
    active: () => false,
  });
  await host.onBuilt(entry);
  const herbEntry = placed.find((p) => p.id === 'herb');
  const haulEntry = placed.find((p) => p.id === 'haul');
  assert.deepEqual(herbEntry?.keys, ['dry-herb'], 'wet herb must be filtered out while dry herb remains');
  assert.deepEqual(haulEntry?.keys, ['wet-school'], 'fishing schools must never be filtered out by dry-land check');
});

test('Fix 4: exteriorSurfaces stays Swimming when sunk on sloped riverbed with clamped sphere centre', () => {
  const feetY = 100.0;
  const slopedTerrainY = 100.20; // 0.20m above feetY (still below clamped sphere centre feetY + 0.35)
  const rawWaterTile = 0;

  // Old cy = feetY + SWIM_HEIGHT / 2 = 100.15 < 100.20 -> downProbe missed and unsank swimmer!
  const oldCy = feetY + SWIM_HEIGHT / 2;
  const oldSurf = exteriorSurfaces({
    inside: false,
    rawTile: rawWaterTile,
    feet: [0.5, 0.5],
    waterWalking: false,
    probe: downProbe({ centreY: oldCy, terrainY: slopedTerrainY, meshDist: Infinity, rayDistance: 1.0 }),
  });
  assert.equal(oldSurf.water, ON_EXTERIOR_WATER.None);

  // Fixed cy = feetY + Math.max(CAPSULE_RADIUS, SWIM_HEIGHT / 2) = 100.35 >= 100.20 -> stays Swimming!
  const fixedCy = feetY + Math.max(CAPSULE_RADIUS, SWIM_HEIGHT / 2);
  const fixedSurf = exteriorSurfaces({
    inside: false,
    rawTile: rawWaterTile,
    feet: [0.5, 0.5],
    waterWalking: false,
    probe: downProbe({ centreY: fixedCy, terrainY: slopedTerrainY, meshDist: Infinity, rayDistance: 1.0 }),
  });
  assert.equal(fixedSurf.water, ON_EXTERIOR_WATER.Swimming);
});
