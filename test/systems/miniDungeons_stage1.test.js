import test from 'node:test';
import assert from 'node:assert/strict';

import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';

import { createSanctuaryInteriorEntry } from '../../src/scenes/apotheosisCultHost.js';
import {
  createMiniDungeonInteriorEntry,
  mapMiniDungeonContainers,
  miniDungeonRestyle,
  spawnMiniDungeonInteriorFoes,
} from '../../src/scenes/miniDungeons/miniDungeonInterior.js';
import {
  createMiniDungeonsHost,
  buildSeaIslandCpuMesh,
  findClearSpotXZ,
  groundModelY,
} from '../../src/scenes/miniDungeons/miniDungeonHost.js';
import { isLockpick, spendLockpick } from '../../src/systems/lockpick/lockpickItem.js';
import { BUILDING_TYPES } from '../../src/world/buildingNames.js';
import { getMiniLocationBlueprint, listMiniLocationBlueprints } from '../../src/systems/miniDungeons/miniDungeonCatalog.js';
import { rollMiniDungeonEncounter } from '../../src/systems/miniDungeons/miniDungeonEncounters.js';
import { generateMiniDungeonContainerLoot } from '../../src/systems/miniDungeons/miniDungeonLoot.js';
import {
  createMiniDungeonDirector,
  isMiniDungeonCleared,
  MINI_DUNGEON_COOLDOWN_MINUTES,
} from '../../src/systems/miniDungeons/miniDungeonDirector.js';
import { FEATURES, checkFeatures } from '../../src/systems/features.js';
import { whereIs } from '../../src/ui/settings/settingsMap.js';
import { getPref, setPref } from '../../src/systems/uiPrefs.js';
import { MW_BESTIARY_PREF, bindBestiaryPrefReader } from '../../src/systems/mwBestiary/mwBestiaryData.js';
import { mwBestiaryMiniDungeonExtras } from '../../src/systems/mwBestiary/mwBestiarySpawns.js';

function makeSeededRng(seed = 12345) {
  let s = seed >>> 0;
  return () => {
    s = (Math.imul(1664525, s) + 1013904223) >>> 0;
    return s / 4294967296;
  };
}

test('Apo undercroft climateBase=230 is sanitized to a valid interior climate base', () => {
  const entry = createSanctuaryInteriorEntry({
    siteKey: 'temple:1:2',
    mapId: 1,
    regionIndex: 0,
    patronGodId: 'azura',
    tier: 1,
  }, {
    climateBase: 230,
  });
  assert.ok(entry);
  assert.ok([0, 100, 300, 400].includes(entry.hit.climateBase));
  assert.ok([0, 100, 300, 400].includes(entry.hit.dfLocation.climate.worldClimate));
});

test('Mini-dungeons settings exist in DFF/miniDungeons and update live prefs', () => {
  const ids = [
    'mini-dungeons-enabled',
    'mini-dungeons-frequency',
    'mini-dungeons-loot-amount',
    'mini-dungeons-loot-quality',
    'mini-dungeons-enemy-chance',
  ];
  assert.deepEqual(checkFeatures(FEATURES).filter((e) => e.startsWith('mini-dungeons-')), []);
  for (const id of ids) {
    const loc = whereIs(`feat:${id}`);
    assert.ok(loc, `whereIs(feat:${id}) should exist`);
    assert.equal(loc.tab.id, 'dff');
    assert.equal(loc.section.id, 'miniDungeons');
  }
  const prevEnabled = getPref('miniDungeonsEnabled');
  const prevFreq = getPref('miniDungeonFrequency');
  try {
    setPref('miniDungeonsEnabled', false);
    assert.equal(getPref('miniDungeonsEnabled'), false);
    setPref('miniDungeonsEnabled', true);
    assert.equal(getPref('miniDungeonsEnabled'), true);
    setPref('miniDungeonFrequency', 2);
    assert.equal(getPref('miniDungeonFrequency'), 2);
  } finally {
    setPref('miniDungeonsEnabled', prevEnabled);
    setPref('miniDungeonFrequency', prevFreq);
  }
});

test('miniDungeonDirector spawns ephemerally, enforces 24h cooldown, prunes far, and snapshots/restores', () => {
  const dir = createMiniDungeonDirector();
  const rng = makeSeededRng(42);

  // Blocked on existing location; ocean pixels roll sea_island blueprints
  const oceanSite = dir.considerPixel({ px: 10, py: 10, climateBase: 300, isOcean: true, nowMinutes: 100, rng: () => 0.01 });
  assert.ok(oceanSite && ['smuggler_reef', 'sunken_atoll_shrine'].includes(oceanSite.typeId));
  assert.equal(dir.considerPixel({ px: 11, py: 10, climateBase: 300, hasLocation: true, nowMinutes: 100, rng }), null);
  dir.clearAll();

  // Force cooldown with miss (rng returning 0.99 >= chance)
  assert.equal(dir.considerPixel({ px: 20, py: 20, climateBase: 300, nowMinutes: 100, rng: () => 0.99 }), null);
  // Same pixel within 24h cooldown does not roll even with rng = 0
  assert.equal(dir.considerPixel({ px: 20, py: 20, climateBase: 300, nowMinutes: 100 + MINI_DUNGEON_COOLDOWN_MINUTES - 1, rng: () => 0 }), null);
  // After 24h cooldown it can spawn
  const spawned = dir.considerPixel({ px: 20, py: 20, climateBase: 300, nowMinutes: 100 + MINI_DUNGEON_COOLDOWN_MINUTES, rng: () => 0.01 });
  assert.ok(spawned);
  assert.ok(listMiniLocationBlueprints().some((b) => b.id === spawned.typeId));

  // Snapshot / restore active instances only
  const snap = dir.snapshotActive();
  assert.equal(snap.length, 1);
  const dir2 = createMiniDungeonDirector();
  dir2.restoreActive(snap);
  assert.equal(dir2.active.size, 1);
  assert.equal(dir2.getSiteByPixel(20, 20)?.id, spawned.id);

  // Prune far unloaded sites (> 280 m)
  const removed = dir2.pruneFar([10000, 0, 10000], new Map(), (px, py) => [px * 819.2, 0, py * 819.2]);
  assert.deepEqual(removed, [spawned.id]);
  assert.equal(dir2.active.size, 0);
});

test('2-stage enemy roll and clear condition (foesAlive === 0 && mainChestOpened)', () => {
  const tower = getMiniLocationBlueprint('ruined_watchtower');
  const cellar = getMiniLocationBlueprint('ruined_cellar');
  const cave = getMiniLocationBlueprint('hillside_beast_cave');
  assert.ok(tower && cellar && cave);
  assert.equal(listMiniLocationBlueprints().length, 33);

  const safeEnc = rollMiniDungeonEncounter(tower, { enemyChance: 0, rng: makeSeededRng(1) });
  assert.equal(safeEnc.hostile, false);
  assert.equal(safeEnc.roster.length, 0);

  const hostileEnc = rollMiniDungeonEncounter(cellar, { enemyChance: 1, playerLevel: 4, rng: makeSeededRng(2) });
  assert.equal(hostileEnc.hostile, true);
  assert.ok(hostileEnc.roster.length >= cellar.encounters.count[0]);
  assert.ok(hostileEnc.roster.length <= cellar.encounters.count[1]);

  const dir = createMiniDungeonDirector();
  const site = dir.forceSpawn({ px: 50, py: 50, typeId: 'ruined_cellar', forcedHostile: true, rng: makeSeededRng(7) });
  assert.ok(site);
  assert.equal(isMiniDungeonCleared(site), false);

  const mainCont = site.containers.find((c) => c.role === 'main');
  assert.ok(mainCont);
  const r1 = dir.markContainerOpened(site.id, mainCont.id);
  assert.equal(r1.justCleared, false);
  assert.equal(site.cleared, false);

  const r2 = dir.setFoesAlive(site.id, 0);
  assert.equal(r2.justCleared, true);
  assert.equal(site.cleared, true);
});

test('generateMiniDungeonContainerLoot emits canonical items with uid, value, weightInKg, currentCondition', () => {
  const tower = getMiniLocationBlueprint('ruined_watchtower');
  const rng = makeSeededRng(99);
  for (const cont of tower.containers) {
    const items = generateMiniDungeonContainerLoot(cont, { playerLevel: 5, lootAmountMult: 1.5, lootQualityMult: 1.5, rng });
    assert.ok(items.length >= 1);
    for (const it of items) {
      assert.ok(it.uid, 'item must have uid');
      assert.ok(Number.isFinite(Number(it.value)), 'item must have numeric value');
      assert.ok(Number.isFinite(Number(it.weightInKg)), 'item must have numeric weightInKg');
      assert.ok(Number(it.currentCondition) > 0, 'item must have positive currentCondition');
    }
  }
});

test('createMiniDungeonInteriorEntry builds windowless ruined_cellar with sanitized climate and Enter marker', () => {
  const dir = createMiniDungeonDirector();
  const cellarBp = getMiniLocationBlueprint('ruined_cellar');
  const site = dir.forceSpawn({ px: 30, py: 40, typeId: 'ruined_cellar', climateBase: 230, forcedHostile: false, rng: makeSeededRng(5) });
  const entry = createMiniDungeonInteriorEntry(site, cellarBp, { hatchWorldPos: [10, 2, 15], hatchYaw: 1.2 });
  assert.ok(entry);
  assert.ok([0, 100, 300, 400].includes(entry.hit.climateBase));
  assert.equal(entry.hit.miniDungeonSite.id, site.id);
  assert.equal(typeof entry.hit.restyle, 'function');
  const flats = entry.hit.dfBlock.rmbBlock?.subRecords?.[0]?.interior?.blockFlatObjectRecords ?? [];
  assert.ok(flats.some((f) => Number(f.textureArchive) === 199 && Number(f.textureRecord) === 8), 'must have Enter marker');
  const objs = entry.hit.dfBlock.rmbBlock?.subRecords?.[0]?.interior?.block3dObjectRecords ?? [];
  assert.ok(objs.some((o) => o.modelIdNum === 41811 && o.objectType === 3), 'main_chest must use PROP_MODEL_TYPE=3');
  assert.ok(objs.some((o) => o.modelIdNum === 41818 && o.objectType === 3), 'cellar_crate must use PROP_MODEL_TYPE=3');
});

test('createMiniDungeonInteriorEntry builds hillside_beast_cave with Caves restyleSet=47 and 2 pile containers', () => {
  const dir = createMiniDungeonDirector();
  const caveBp = getMiniLocationBlueprint('hillside_beast_cave');
  const site = dir.forceSpawn({ px: 31, py: 41, typeId: 'hillside_beast_cave', climateBase: 100, forcedHostile: true, rng: makeSeededRng(8) });
  const entry = createMiniDungeonInteriorEntry(site, caveBp, { hatchWorldPos: [10, 2, 15], hatchYaw: 0.5 });
  assert.ok(entry);
  assert.equal(entry.hit.miniDungeonContainersMeta.length, 2);
  assert.ok(entry.hit.miniDungeonContainersMeta.every((m) => m.visual === 'pile'));
  const objs = entry.hit.dfBlock.rmbBlock?.subRecords?.[0]?.interior?.block3dObjectRecords ?? [];
  assert.equal(objs.some((o) => o.modelIdNum === 41812 || o.modelIdNum === 41818), false, 'natural cave must not spawn wooden chests/crates');
});

test('mapMiniDungeonContainers maps only main_chest and cellar_crate while ignoring decorative crate props', () => {
  const cellarBp = getMiniLocationBlueprint('ruined_cellar');
  const dir = createMiniDungeonDirector();
  const site = dir.forceSpawn({ px: 12, py: 34, typeId: 'ruined_cellar', forcedHostile: false, rng: makeSeededRng(11) });
  const entry = createMiniDungeonInteriorEntry(site, cellarBp, { hatchWorldPos: [100, 0, 200], hatchYaw: 0 });
  const dm = entry.hit.door.matrix;

  // Simulate interiorCtx.containers containing decorative 41834, 41822 + actual 41811, 41818
  const makeMat = (x, y, z) => new Float32Array([1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, x, y, z, 1]);
  const [mMain, mSide] = entry.hit.miniDungeonContainersMeta;
  const tx = (m) => [
    dm[0] * m.x + dm[4] * m.y + dm[8] * m.z + dm[12],
    dm[1] * m.x + dm[5] * m.y + dm[9] * m.z + dm[13],
    dm[2] * m.x + dm[6] * m.y + dm[10] * m.z + dm[14],
  ];
  const pMain = tx(mMain);
  const pSide = tx(mSide);

  const ctxContainers = [
    { modelIdNum: 41834, matrix: makeMat(0, 0, 0) }, // decorative prop
    { modelIdNum: 41822, matrix: makeMat(1, 0, 1) }, // decorative prop
    { modelIdNum: 41811, matrix: makeMat(pMain[0], pMain[1], pMain[2]) },
    { modelIdNum: 41818, matrix: makeMat(pSide[0], pSide[1], pSide[2]) },
  ];

  const map = mapMiniDungeonContainers(ctxContainers, entry.hit.miniDungeonContainersMeta, dm);
  assert.equal(map.size, 2);
  assert.equal(map.has(0), false);
  assert.equal(map.has(1), false);
  assert.equal(map.get(2), mMain.id);
  assert.equal(map.get(3), mSide.id);
});

test('miniDungeonRestyle wraps out-of-range records onto target archive recordCount', async () => {
  const restyle = miniDungeonRestyle(22, 300);
  const texRemap = new Map();
  const uploaded = [];
  await restyle(
    texRemap,
    [[{ textureArchive: 116, textureRecord: 19 }]],
    {
      getTexture: async () => ({ recordCount: 8 }),
      uploadRecord: (a, r) => uploaded.push([a, r]),
    },
  );
  assert.equal(texRemap.get('116_19'), '322_3');
  assert.deepEqual(uploaded, [[322, 3]]);
});

test('miniDungeonHost respects hasLocationAtPixel and updates targets/lights across floating-origin recenter', async () => {
  let originX = 0;
  let originZ = 0;
  const built = new Map();
  built.set('5,5', { px: 5, py: 5, texRemap: new Map() });
  built.set('6,6', { px: 6, py: 6, texRemap: new Map() });

  const addMeshCalls = [];
  const host = createMiniDungeonsHost({
    built: () => built,
    renderer: { createBillboardBatch: () => ({ draw: () => {} }) },
    pipeline: { holdPlace: () => ({ getGpuMesh: async () => ({}), release: () => {} }) },
    collider: () => ({
      heightAt: () => 2,
      addMesh: (bucket, pos, idx, mat, trFn) => addMeshCalls.push({ bucket, pos, idx, mat, trFn }),
      removeBucket: () => {},
    }),
    pixelTranslation: (px, py) => [px * 819.2 - originX, 0, py * 819.2 - originZ],
    pixelBuilt: (px, py) => built.get(`${px},${py}`) ?? null,
    getGpuMesh: async () => ({}),
    cpuModel: () => ({ positions: new Float32Array([-1, 0, -1, 1, 2, 1]), indices: new Uint16Array([0, 1, 1]) }),
    getTexture: async () => ({ recordCount: 10, getSize: () => ({ width: 32, height: 32 }), getScale: () => [0, 0] }),
    uploadRecord: () => {},
    worldMinutes: () => 100,
    playerLevel: () => 2,
    playerPos: () => [5 * 819.2 + 409.6 - originX, 2, 5 * 819.2 + 409.6 - originZ],
    currentPixel: () => ({ x: 5, y: 5 }),
    hasLocationAtPixel: (px, py) => px === 6 && py === 6,
    climateBaseAtPixel: () => 300,
    isOceanPixel: () => false,
  });

  // Pixel 6,6 has a location, so frame() must never spawn there; forceSpawnHere on 5,5 builds a stand
  const site = host.forceSpawnHere('ruined_watchtower', false);
  assert.ok(site);
  assert.equal(host.director.getSiteByPixel(6, 6), null);

  // Wait a microtask tick for async buildStand to resolve
  await new Promise((r) => setTimeout(r, 20));
  const tBefore = host.targets();
  assert.ok(tBefore.length > 0);
  assert.ok(addMeshCalls.length > 0, 'exterior props and containers must register colliders');
  assert.equal(typeof addMeshCalls[0].bucket, 'string');
  assert.equal(typeof addMeshCalls[0].trFn, 'function');
  const minXBefore = tBefore[0].aabb.min[0];

  // Simulate floating-origin recenter by 819.2 m
  originX = 819.2;
  const tAfter = host.targets();
  assert.ok(Math.abs((tAfter[0].aabb.min[0] - minXBefore) + 819.2) < 0.01);
  host.destroyAll();
});

test('spawnMiniDungeonInteriorFoes waits for async spawns and stop() cancels polling', async () => {
  const dir = createMiniDungeonDirector();
  const site = dir.forceSpawn({ px: 1, py: 1, typeId: 'ruined_cellar', forcedHostile: true, rng: makeSeededRng(3) });
  const updates = [];
  const interiorFoes = {
    foes: [],
    spawnFoe: () => new Promise((resolve) => {
      setTimeout(() => {
        const rec = { ai: {}, entity: { health: 10 }, dead: false };
        interiorFoes.foes.push(rec);
        resolve(rec);
      }, 15);
    }),
  };
  const handle = spawnMiniDungeonInteriorFoes(site, interiorFoes, { spawnPoints: [[0, 0, 0]] }, {
    onFoesUpdated: (n) => updates.push(n),
  });
  // Cancel immediately before async resolves
  handle.stop();
  await new Promise((r) => setTimeout(r, 40));
  assert.deepEqual(updates, []);
});

test('interior blueprints use PROP_MODEL_TYPE=3 for props/containers and hillside_beast_cave builds Caves interior', () => {
  const cellarBp = getMiniLocationBlueprint('ruined_cellar');
  const caveBp = getMiniLocationBlueprint('hillside_beast_cave');
  const dir = createMiniDungeonDirector();

  const cellarSite = dir.forceSpawn({ px: 40, py: 40, typeId: 'ruined_cellar', forcedHostile: false, rng: makeSeededRng(21) });
  const cellarEntry = createMiniDungeonInteriorEntry(cellarSite, cellarBp, { hatchWorldPos: [0, 0, 0], hatchYaw: 0 });
  const cellarObjs = cellarEntry.hit.dfBlock.rmbBlock.subRecords[0].interior.block3dObjectRecords;
  const chestObj = cellarObjs.find((o) => o.modelIdNum === 41811);
  assert.ok(chestObj, 'main chest 41811 must exist');
  assert.equal(chestObj.objectType, 3, 'interior chest must use PROP_MODEL_TYPE=3');

  const caveSite = dir.forceSpawn({ px: 41, py: 40, typeId: 'hillside_beast_cave', forcedHostile: true, rng: makeSeededRng(22) });
  const caveEntry = createMiniDungeonInteriorEntry(caveSite, caveBp, { hatchWorldPos: [0, 0, 0], hatchYaw: 0 });
  assert.equal(caveBp.placement.mode, 'slope');
  assert.equal(caveBp.natural, true);
  assert.equal(caveBp.interior.restyleSet, 47);
  assert.equal(caveBp.exterior.entrance.modelId, 43602);
  const caveFlats = caveEntry.hit.dfBlock.rmbBlock.subRecords[0].interior.blockFlatObjectRecords;
  assert.ok(caveFlats.some((f) => Number(f.textureArchive) === 199 && Number(f.textureRecord) === 8));
  assert.equal(caveFlats.some((f) => Number(f.textureArchive) === 210 && Number(f.textureRecord) === 1), false, 'cave must not have campfire');
  assert.equal(caveEntry.hit.miniDungeonContainersMeta.every((m) => m.visual === 'pile' && m.archive === 216), true);
});

test('pipeline compliance: all registered blueprints pass schema/natural/locale checks', async () => {
  const { validateMiniDungeonBlueprint } = await import('../../src/world/miniDungeons/miniDungeonBlueprint.js');
  const enCsv = readFileSync(join(process.cwd(), 'locales', 'en', 'Port_Strings.csv'), 'utf8');
  const ruCsv = readFileSync(join(process.cwd(), 'locales', 'ru', 'Port_Strings.csv'), 'utf8');
  for (const key of ['miniDungeons.exitDoor', 'miniDungeons.pileMain', 'miniDungeons.pileSide']) {
    assert.ok(enCsv.includes(`${key},`), `en locale missing ${key}`);
    assert.ok(ruCsv.includes(`${key},`), `ru locale missing ${key}`);
  }
  for (const bp of listMiniLocationBlueprints()) {
    const res = validateMiniDungeonBlueprint(bp);
    assert.equal(res.ok, true, `${bp.id} failed pipeline validation: ${res.errors.join('; ')}`);
    assert.equal(res.warnings.length, 0, `${bp.id} has pipeline warnings: ${res.warnings.join('; ')}`);
    if (bp.nameKey) {
      assert.ok(enCsv.includes(`${bp.nameKey},`), `en locale missing ${bp.nameKey}`);
      assert.ok(ruCsv.includes(`${bp.nameKey},`), `ru locale missing ${bp.nameKey}`);
    }
  }
});

test('hillside_beast_cave slope placement chooses a sloped site and orients downhill', async () => {
  const built = new Map();
  built.set('7,7', { px: 7, py: 7, texRemap: new Map() });
  // Terrain slopes down toward +X (west is higher than east)
  const heightAt = (wx) => 20 - (wx - 7 * 819.2) * 0.35;

  const host = createMiniDungeonsHost({
    built: () => built,
    renderer: { createBillboardBatch: () => ({ draw: () => {} }) },
    pipeline: { holdPlace: () => ({ getGpuMesh: async () => ({}), release: () => {} }) },
    collider: () => ({ heightAt, addMesh: () => {}, removeBucket: () => {} }),
    pixelTranslation: (px, py) => [px * 819.2, 0, py * 819.2],
    pixelBuilt: (px, py) => built.get(`${px},${py}`) ?? null,
    getGpuMesh: async () => ({}),
    cpuModel: () => ({ positions: new Float32Array([-1, -1.5, -1, 1, 1.5, 1]), indices: new Uint16Array([0, 1, 1]) }),
    getTexture: async () => ({ recordCount: 10, getSize: () => ({ width: 32, height: 32 }), getScale: () => [0, 0] }),
    uploadRecord: () => {},
    worldMinutes: () => 200,
    playerLevel: () => 3,
    playerPos: () => [7 * 819.2 + 409.6, 5, 7 * 819.2 + 409.6],
    currentPixel: () => ({ x: 7, y: 7 }),
    climateBaseAtPixel: () => 300,
    isOceanPixel: () => false,
  });

  const site = host.forceSpawnHere('hillside_beast_cave', false);
  assert.ok(site);
  assert.ok(Number.isFinite(site.lx) && Number.isFinite(site.lz));
  // Downhill is +X, so atan2(downX > 0, 0) ~ Math.PI / 2
  assert.ok(Math.abs(site.yaw - Math.PI / 2) < 0.2, `expected downhill yaw ~PI/2, got ${site.yaw}`);
  host.destroyAll();
});

test('nearbyTravelInterrupt scans 250m, skips ignored/cleared/unplaced sites, computes 10m approachPos, and compass reaches 260m', () => {
  const built = new Map();
  built.set('8,8', { px: 8, py: 8, texRemap: new Map() });
  const host = createMiniDungeonsHost({
    built: () => built,
    renderer: { createBillboardBatch: () => ({ draw: () => {} }) },
    pipeline: { holdPlace: () => ({ getGpuMesh: async () => ({}), release: () => {} }) },
    collider: () => ({ heightAt: () => 4, addMesh: () => {}, removeBucket: () => {} }),
    pixelTranslation: (px, py) => [px * 819.2, 0, py * 819.2],
    pixelBuilt: (px, py) => built.get(`${px},${py}`) ?? null,
    getGpuMesh: async () => ({}),
    cpuModel: () => ({ positions: new Float32Array([-1, 0, -1, 1, 2, 1]), indices: new Uint16Array([0, 1, 1]) }),
    getTexture: async () => ({ recordCount: 10, getSize: () => ({ width: 32, height: 32 }), getScale: () => [0, 0] }),
    uploadRecord: () => {},
    worldMinutes: () => 300,
    playerLevel: () => 2,
    playerPos: () => [8 * 819.2 + 409.6, 4, 8 * 819.2 + 409.6],
    currentPixel: () => ({ x: 8, y: 8 }),
    climateBaseAtPixel: () => 300,
    isOceanPixel: () => false,
  });

  const site = host.forceSpawnHere('ruined_watchtower', false);
  assert.ok(site);
  const [cx, , cz] = host.siteCenterWorld(site);

  // > 250m away -> null; compassMarks only reveals spotted/discovered sites within 200m
  assert.equal(host.nearbyTravelInterrupt([cx, 4, cz - 260], 250), null);
  assert.equal(host.compassMarks([cx, 4, cz - 255]).length, 0);
  assert.equal(host.compassMarks([cx, 4, cz - 195]).length, 0);
  host.director.markSpottedHud(site.id);
  assert.equal(host.compassMarks([cx, 4, cz - 195]).length, 1);

  // Within 250m -> returns hit with radius-scaled approach point toward player
  const hit = host.nearbyTravelInterrupt([cx, 4, cz - 200], 250);
  assert.ok(hit);
  assert.equal(hit.siteId, site.id);
  assert.equal(hit.dist10, 200);
  assert.equal(hit.dirWord, 'north');
  const expectedStandoff = Math.max(12, (Number(getMiniLocationBlueprint('ruined_watchtower')?.placement?.radius) || 10) + 4);
  assert.ok(Math.abs(hit.approachPos[0] - cx) < 0.01);
  assert.ok(Math.abs(hit.approachPos[2] - (cz - expectedStandoff)) < 0.01);

  // Ignored set skips it
  assert.equal(host.nearbyTravelInterrupt([cx, 4, cz - 200], 250, new Set([site.id])), null);

  // Cleared site skips it
  site.cleared = true;
  assert.equal(host.nearbyTravelInterrupt([cx, 4, cz - 200], 250), null);

  // Unplaced site (no lx/lz) skips it
  site.cleared = false;
  site.lx = undefined;
  assert.equal(host.nearbyTravelInterrupt([cx, 4, cz - 200], 250), null);
  host.destroyAll();
});

test('all 26 locales define miniDungeons.dir.* and miniDungeons.travelInterrupt.* keys', () => {
  const localesDir = join(process.cwd(), 'locales');
  const langs = readdirSync(localesDir);
  assert.equal(langs.length, 26);
  const requiredKeys = [
    'miniDungeons.spotted',
    'miniDungeons.lockedTag',
    'miniDungeons.dir.north',
    'miniDungeons.dir.northEast',
    'miniDungeons.dir.east',
    'miniDungeons.dir.southEast',
    'miniDungeons.dir.south',
    'miniDungeons.dir.southWest',
    'miniDungeons.dir.west',
    'miniDungeons.dir.northWest',
    'miniDungeons.travelInterrupt.ask',
    'miniDungeons.travelInterrupt.continue',
    'miniDungeons.travelInterrupt.stop',
    'miniDungeons.travelInterrupt.go',
    'miniDungeons.travelInterrupt.destName',
  ];
  for (const lang of langs) {
    const csv = readFileSync(join(localesDir, lang, 'Port_Strings.csv'), 'utf8');
    for (const key of requiredKeys) {
      assert.ok(csv.includes(`${key},`), `${lang} missing ${key}`);
    }
    for (const bp of listMiniLocationBlueprints()) {
      if (bp.nameKey) assert.ok(csv.includes(`${bp.nameKey},`), `${lang} missing ${bp.nameKey}`);
    }
  }
});

test('Stage 2 cohesive encounterGroups never mix factions and scale by level and climate', () => {
  bindBestiaryPrefReader(getPref);
  const prevMw = getPref(MW_BESTIARY_PREF);
  const cellar = getMiniLocationBlueprint('ruined_cellar');
  try {
    setPref(MW_BESTIARY_PREF, false);
    for (let seed = 1; seed <= 20; seed++) {
      const enc = rollMiniDungeonEncounter(cellar, { enemyChance: 1, playerLevel: 3, forcedHostile: true, rng: makeSeededRng(seed) });
      assert.ok(enc.groupId);
      const grp = cellar.encounters.groups.find((g) => g.id === enc.groupId);
      assert.ok(grp);
      const allowed = new Set(grp.pool.map((e) => e.mobile));
      for (const r of enc.roster) {
        assert.ok(allowed.has(r.name), `mob ${r.name} must belong to group ${enc.groupId}`);
      }
    }

    // Level 12 vermin in ruined_cellar drops maxLevel:4 Rat in favor of GiantScorpion
    const highVermin = rollMiniDungeonEncounter(cellar, {
      enemyChance: 1,
      playerLevel: 12,
      forcedHostile: true,
      forcedGroupId: 'vermin',
      rng: makeSeededRng(42),
    });
    assert.equal(highVermin.groupId, 'vermin');
    assert.ok(highVermin.roster.every((r) => r.name === 'GiantScorpion'));

    // Level 1 hillside_beast_cave does not roll minLevel:3 GrizzlyBear or minLevel:7 Werewolf
    const cave = getMiniLocationBlueprint('hillside_beast_cave');
    for (let seed = 1; seed <= 15; seed++) {
      const lowCave = rollMiniDungeonEncounter(cave, { enemyChance: 1, playerLevel: 1, climateBase: 300, forcedHostile: true, rng: makeSeededRng(seed) });
      assert.ok(lowCave.roster.every((r) => r.name !== 'GrizzlyBear' && r.name !== 'Werewolf'));
    }

    // forcedGroupId persists through director.forceSpawn + snapshot/restore
    const dir = createMiniDungeonDirector();
    const site = dir.forceSpawn({ px: 15, py: 25, typeId: 'ruined_watchtower', climateBase: 100, playerLevel: 6, forcedHostile: true, forcedGroupId: 'orc_warband', rng: makeSeededRng(9) });
    assert.equal(site.encounterGroupId, 'orc_warband');
    assert.ok(site.roster.every((r) => r.name.startsWith('Orc')));
    const dir2 = createMiniDungeonDirector();
    dir2.restoreActive(dir.snapshotActive());
    assert.equal(dir2.getSite(site.id).encounterGroupId, 'orc_warband');

    // With Morrowind Bestiary enabled, extras merge cohesively per group without cross-faction mixing
    setPref(MW_BESTIARY_PREF, true);
    for (let seed = 1; seed <= 20; seed++) {
      const enc = rollMiniDungeonEncounter(cellar, { enemyChance: 1, playerLevel: 3, forcedHostile: true, rng: makeSeededRng(seed) });
      const grp = cellar.encounters.groups.find((g) => g.id === enc.groupId);
      assert.ok(grp);
      const extras = mwBestiaryMiniDungeonExtras(enc.groupId, 'Temperate', 3);
      const allowed = new Set([...grp.pool.map((e) => e.mobile), ...extras.map((e) => e.name)]);
      for (const r of enc.roster) {
        assert.ok(allowed.has(r.name), `mob ${r.name} must belong to group ${enc.groupId} (with MW Bestiary)`);
      }
    }
  } finally {
    setPref(MW_BESTIARY_PREF, prevMw);
  }
});

test('Stage 2 climate picks and natural swamp_witch_circle piles + 4 new underground interiors', () => {
  const swampCircle = getMiniLocationBlueprint('swamp_witch_circle');
  assert.equal(swampCircle.natural, true);
  assert.ok(swampCircle.containers.every((c) => c.visual === 'pile'));

  const dir = createMiniDungeonDirector();
  for (const id of ['ancient_crypt', 'abandoned_mine', 'smugglers_stash', 'hidden_sanctum', 'desert_tomb', 'arcane_vault', 'farmstead_cellar', 'flooded_catacomb']) {
    const bp = getMiniLocationBlueprint(id);
    assert.ok(bp, `${id} should be registered`);
    const site = dir.forceSpawn({ px: 60, py: 60, typeId: id, climateBase: 230, forcedHostile: true, rng: makeSeededRng(33) });
    const entry = createMiniDungeonInteriorEntry(site, bp, { hatchWorldPos: [0, 0, 0], hatchYaw: 0 });
    assert.ok(entry);
    assert.ok([0, 100, 300, 400].includes(entry.hit.climateBase));
    assert.ok(entry.hit.miniDungeonContainersMeta.length >= 2);
  }
});

test('Leader minibosses spawn at appropriate levels and persist across snapshot/restore', () => {
  bindBestiaryPrefReader(getPref);
  const prevMw = getPref(MW_BESTIARY_PREF);
  const stronghold = getMiniLocationBlueprint('orc_stronghold');
  const stones = getMiniLocationBlueprint('standing_stones');
  assert.equal(stones.natural, true);
  assert.ok(stones.containers.every((c) => c.visual === 'pile'));

  try {
    setPref(MW_BESTIARY_PREF, false);
    // Low rng() triggers leader spawn at playerLevel >= leader.minLevel
    const enc = rollMiniDungeonEncounter(stronghold, {
      enemyChance: 1,
      playerLevel: 10,
      climateBase: 100,
      forcedHostile: true,
      forcedGroupId: 'orc_warband',
      rng: () => 0.01,
    });
    assert.equal(enc.hasLeader, true);
    assert.equal(enc.leaderName, 'OrcWarlord');
    assert.ok(enc.roster.some((r) => r.isLeader && r.name === 'OrcWarlord'));

    const dir = createMiniDungeonDirector();
    const site = dir.forceSpawn({
      px: 70,
      py: 70,
      typeId: 'orc_stronghold',
      climateBase: 100,
      playerLevel: 10,
      forcedHostile: true,
      forcedGroupId: 'orc_warband',
      rng: () => 0.01,
    });
    assert.equal(site.hasLeader, true);
    assert.equal(site.leaderName, 'OrcWarlord');
    const dir2 = createMiniDungeonDirector();
    dir2.restoreActive(dir.snapshotActive());
    const restored = dir2.getSite(site.id);
    assert.equal(restored.hasLeader, true);
    assert.equal(restored.leaderName, 'OrcWarlord');

    // With Morrowind Bestiary enabled, elite leaders from mwBestiaryMiniDungeonExtras may also lead and persist
    setPref(MW_BESTIARY_PREF, true);
    const allowedLeaders = new Set([
      'OrcWarlord',
      ...mwBestiaryMiniDungeonExtras('orc_warband', 'Mountain', 10)
        .filter((e) => e.isLeader)
        .map((e) => e.name),
    ]);
    const dirMw = createMiniDungeonDirector();
    const siteMw = dirMw.forceSpawn({
      px: 71,
      py: 71,
      typeId: 'orc_stronghold',
      climateBase: 100,
      playerLevel: 10,
      forcedHostile: true,
      forcedGroupId: 'orc_warband',
      rng: () => 0.01,
    });
    assert.equal(siteMw.hasLeader, true);
    assert.ok(allowedLeaders.has(siteMw.leaderName), `unexpected leader ${siteMw.leaderName}`);
    const dirMw2 = createMiniDungeonDirector();
    dirMw2.restoreActive(dirMw.snapshotActive());
    const restoredMw = dirMw2.getSite(siteMw.id);
    assert.equal(restoredMw.hasLeader, true);
    assert.equal(restoredMw.leaderName, siteMw.leaderName);
  } finally {
    setPref(MW_BESTIARY_PREF, prevMw);
  }
});

test('Sea islands spawn on seaY with deck foes, and locked main chests require unlock before loot', async () => {
  const built = new Map();
  built.set('12,12', { px: 12, py: 12, texRemap: new Map() });
  const spawnedFoePos = [];
  const unlockCalls = [];
  const openedLootCalls = [];
  const placedFeet = [];

  const host = createMiniDungeonsHost({
    built: () => built,
    renderer: { createBillboardBatch: () => ({ draw: () => {} }) },
    pipeline: { holdPlace: () => ({ getGpuMesh: async () => ({}), release: () => {} }) },
    collider: () => ({ heightAt: () => -25, addMesh: () => {}, removeBucket: () => {} }),
    pixelTranslation: (px, py) => [px * 819.2, 0, py * 819.2],
    pixelBuilt: (px, py) => built.get(`${px},${py}`) ?? null,
    getGpuMesh: async () => ({}),
    cpuModel: () => ({ positions: new Float32Array([-1, 0, -1, 1, 1, 1]), indices: new Uint16Array([0, 1, 1]) }),
    getTexture: async () => ({ recordCount: 30, getSize: () => ({ width: 32, height: 32 }), getScale: () => [0, 0] }),
    uploadRecord: () => {},
    worldMinutes: () => 500,
    playerLevel: () => 6,
    playerPos: () => [12 * 819.2 + 409.6, 0, 12 * 819.2 + 409.6],
    currentPixel: () => ({ x: 12, y: 12 }),
    climateBaseAtPixel: () => 300,
    isOceanPixel: () => true,
    seaY: () => 1.5,
    spawnExteriorFoe: (_mob, pos) => {
      spawnedFoePos.push(pos);
      return Promise.resolve({ ai: {}, entity: { health: 20 }, dead: false });
    },
    unlockContainer: (arg) => unlockCalls.push(arg),
    openLootList: (items, opts) => openedLootCalls.push({ items, opts }),
    placeFeet: (pos, yaw) => placedFeet.push({ pos, yaw }),
  });

  const reef = host.forceSpawnHere('smuggler_reef', true);
  assert.ok(reef);
  assert.equal(reef.ly, 1.5);
  await new Promise((r) => setTimeout(r, 25));

  // Teleport places feet on deck (seaY + deckY + 0.35), not seabed (-25)
  host.teleportToActive('smuggler_reef');
  assert.ok(placedFeet.length === 1);
  assert.ok(placedFeet[0].pos[1] > 2.0, `expected deck landing above seaY=1.5, got ${placedFeet[0].pos[1]}`);

  // Frame near sea island spawns foes on deckY + 0.35 (1.5 + 1.5 + 0.35 = 3.35)
  host.frame();
  await new Promise((r) => setTimeout(r, 20));
  assert.ok(spawnedFoePos.length > 0);
  assert.ok(Math.abs(spawnedFoePos[0][1] - 3.35) < 0.05);

  // Force a locked main chest and test hoverName + activate -> unlockContainer -> openLootList
  const mainCont = reef.containers.find((c) => c.role === 'main');
  mainCont.lockValue = 8;
  mainCont.unlocked = false;
  const key = `md:cont:${reef.id}:${mainCont.id}`;
  const hover = host.hoverName(key);
  assert.ok(hover.subs.includes('Locked'));

  host.activate(key);
  assert.equal(unlockCalls.length, 1);
  assert.equal(openedLootCalls.length, 0);
  unlockCalls[0].onUnlocked();
  assert.equal(mainCont.unlocked, true);
  assert.equal(openedLootCalls.length, 1);

  // Natural sea island (sunken_atoll_shrine) never locks piles
  const dir = createMiniDungeonDirector();
  const atoll = dir.forceSpawn({ px: 13, py: 13, typeId: 'sunken_atoll_shrine', playerLevel: 10, rng: () => 0.01 });
  assert.ok(atoll.containers.every((c) => c.lockValue === 0 && c.unlocked === true));
  host.destroyAll();
});

test('isLockpick and spendLockpick accept both UselessItems2 and MiscItems lockpicks', () => {
  const miscLockpick = { templateIndex: 584, group: 'MiscItems', stackCount: 2 };
  const uselessLockpick = { templateIndex: 584, group: 'UselessItems2', stackCount: 1 };
  assert.equal(isLockpick(miscLockpick), true);
  assert.equal(isLockpick(uselessLockpick), true);
  const actor = { items: [{ ...miscLockpick }] };
  assert.equal(spendLockpick(actor), true);
  assert.equal(actor.items[0].stackCount, 1);
  assert.equal(spendLockpick(actor), true);
  assert.equal(actor.items.length, 0);
});

test('buildSeaIslandCpuMesh builds solid CW-wound island with underwater base and elevated deck', () => {
  const mesh = buildSeaIslandCpuMesh(42, { plateauRadius: 9, skirtRadius: 17, deckY: 1.35, baseY: -4.5, segments: 24 });
  assert.ok(mesh.positions instanceof Float32Array && mesh.positions.length > 0);
  assert.ok(mesh.indices instanceof Uint32Array && mesh.indices.length === 24 * 6 * 3);
  assert.deepEqual(Array.from(mesh.indices.slice(0, 3)), [0, 2, 1]);
  assert.equal(mesh.subMeshes.length, 1);
  assert.ok(Math.abs(mesh.positions[1] - 1.35) < 1e-5);
  let minY = Infinity;
  for (let i = 1; i < mesh.positions.length; i += 3) {
    if (mesh.positions[i] < minY) minY = mesh.positions[i];
  }
  assert.equal(minY, -4.5);
});

test('all underground mini-dungeon blueprints have >=15 connected cells and valid cell refs', () => {
  const underground = listMiniLocationBlueprints().filter((bp) => bp.kind === 'underground');
  assert.equal(underground.length, 17);
  for (const bp of underground) {
    const cells = bp.interior?.cells ?? [];
    assert.ok(cells.length >= 15, `${bp.id} has only ${cells.length} cells`);
    const cellSet = new Set(cells.map(([x, z]) => `${x},${z}`));
    assert.ok(cellSet.has('0,0'), `${bp.id} missing [0,0]`);
    const visited = new Set(['0,0']);
    const queue = [[0, 0]];
    while (queue.length > 0) {
      const [cx, cz] = queue.shift();
      for (const [nx, nz] of [[cx + 1, cz], [cx - 1, cz], [cx, cz + 1], [cx, cz - 1]]) {
        const k = `${nx},${nz}`;
        if (cellSet.has(k) && !visited.has(k)) {
          visited.add(k);
          queue.push([nx, nz]);
        }
      }
    }
    assert.equal(visited.size, cellSet.size, `${bp.id} has disconnected cells`);
    for (const p of bp.interior?.props ?? []) {
      assert.ok(cellSet.has(`${p.cell[0]},${p.cell[1]}`), `${bp.id} prop cell invalid`);
    }
    for (const f of bp.interior?.flats ?? []) {
      assert.ok(cellSet.has(`${f.cell[0]},${f.cell[1]}`), `${bp.id} flat cell invalid`);
    }
    for (const sp of bp.encounters?.spawnPoints ?? []) {
      assert.ok(cellSet.has(`${sp.cell[0]},${sp.cell[1]}`), `${bp.id} spawnPoint cell invalid`);
    }
    for (const c of bp.containers ?? []) {
      if (c.where === 'interior') {
        assert.ok(cellSet.has(`${c.cell[0]},${c.cell[1]}`), `${bp.id} container cell invalid`);
      }
    }
    if (bp.id === 'flooded_catacomb') {
      assert.ok(!cellSet.has('0,2') && !cellSet.has('0,3'), 'flooded_catacomb should omit [0,2]/[0,3] for loop');
    }
  }
});

test('findClearSpotXZ relocates blocked points outside obstacle geometry', () => {
  const mockCol = {
    sphereOverlaps: ([x, , z], r) => Math.hypot(x - 10, z - 20) < (1.2 + r),
  };
  const res = findClearSpotXZ(mockCol, 10, 20, () => 5, { radius: 0.9 });
  assert.equal(res.moved, true);
  assert.ok(Math.hypot(res.wx - 10, res.wz - 20) >= 2.1);
});

test('groundModelY lowers wide models on slopes but caps sink at 35% of height', () => {
  const positions = new Float32Array([-3, 0, -2, 3, 4, 2]);
  const heightAt = (x) => (x < 10 ? 7.0 : 10.0);
  const wy = groundModelY(heightAt, 10, 10, positions, 0, 0, 0.2, 10);
  // center=10, minCorner=7 -> raw drop=3, capped at 4*0.35=1.4 -> 10 - 1.4 - 0.2 = 8.4
  assert.ok(Math.abs(wy - 8.4) < 1e-4, `expected ~8.4, got ${wy}`);
});

test('computeSafeExitLanding clears entrance collider box and faces outward', () => {
  const built = new Map();
  built.set('9,9', { px: 9, py: 9, texRemap: new Map() });
  const mockCol = {
    heightAt: () => 5,
    addMesh: () => {},
    removeBucket: () => {},
    insideSolid: ([x, , z]) => Math.hypot(x - (9 * 819.2 + 409.6), z - (9 * 819.2 + 409.6)) < 4.5,
    sphereOverlaps: ([x, , z], r) => Math.hypot(x - (9 * 819.2 + 409.6), z - (9 * 819.2 + 409.6)) < (4.5 + r),
  };
  const host = createMiniDungeonsHost({
    built: () => built,
    renderer: { createBillboardBatch: () => ({ draw: () => {} }) },
    pipeline: { holdPlace: () => ({ getGpuMesh: async () => ({}), release: () => {} }) },
    collider: () => mockCol,
    pixelTranslation: (px, py) => [px * 819.2, 0, py * 819.2],
    pixelBuilt: (px, py) => built.get(`${px},${py}`) ?? null,
    getGpuMesh: async () => ({}),
    cpuModel: () => ({ positions: new Float32Array([-1, 0, -1, 1, 2, 1]), indices: new Uint16Array([0, 1, 1]) }),
    getTexture: async () => ({ recordCount: 10, getSize: () => ({ width: 32, height: 32 }), getScale: () => [0, 0] }),
    uploadRecord: () => {},
    worldMinutes: () => 400,
    playerLevel: () => 5,
    playerPos: () => [9 * 819.2 + 409.6, 5, 9 * 819.2 + 409.6],
    currentPixel: () => ({ x: 9, y: 9 }),
    climateBaseAtPixel: () => 300,
    isOceanPixel: () => false,
  });
  const site = host.forceSpawnHere('flooded_catacomb', false);
  const safe = host.computeSafeExitLanding(site.id, mockCol);
  assert.ok(safe);
  assert.equal(mockCol.sphereOverlaps([safe.pos[0], 5.65, safe.pos[2]], 0.48), false);
  host.destroyAll();
});

test('blueprint visual fixes: abandoned_watch_fort avoids flat 62112 and ancient_crypt uses 43603', () => {
  const fort = getMiniLocationBlueprint('abandoned_watch_fort');
  assert.ok(fort.exterior.models.every((m) => m.modelId !== 62112));
  const crypt = getMiniLocationBlueprint('ancient_crypt');
  assert.equal(crypt.exterior.entrance.modelId, 43603);
});

test('computeSafeExitLanding clears persisted entrance and prop footprints after standDown', async () => {
  const built = new Map();
  built.set('10,10', { px: 10, py: 10, texRemap: new Map() });
  const mockCol = {
    heightAt: () => 5,
    addMesh: () => {},
    removeBucket: () => {},
  };
  const host = createMiniDungeonsHost({
    built: () => built,
    renderer: { createBillboardBatch: () => ({ draw: () => {} }) },
    pipeline: { holdPlace: () => ({ getGpuMesh: async () => ({}), release: () => {} }) },
    collider: () => mockCol,
    pixelTranslation: (px, py) => [px * 819.2, 0, py * 819.2],
    pixelBuilt: (px, py) => built.get(`${px},${py}`) ?? null,
    getGpuMesh: async () => ({}),
    cpuModel: () => ({ positions: new Float32Array([-3.5, 0, -3.5, 3.5, 4, 3.5]), indices: new Uint16Array([0, 1, 1]) }),
    getTexture: async () => ({ recordCount: 10, getSize: () => ({ width: 32, height: 32 }), getScale: () => [0, 0] }),
    uploadRecord: () => {},
    worldMinutes: () => 400,
    playerLevel: () => 5,
    playerPos: () => [10 * 819.2 + 409.6, 5, 10 * 819.2 + 409.6],
    currentPixel: () => ({ x: 10, y: 10 }),
    climateBaseAtPixel: () => 300,
    isOceanPixel: () => false,
  });
  const site = host.forceSpawnHere('ancient_crypt', false);
  await new Promise((r) => setTimeout(r, 30));
  host.standDown();
  const safe = host.computeSafeExitLanding(site.id, mockCol);
  assert.ok(safe);
  assert.ok(site._entranceBoxHalf);
  assert.ok(Array.isArray(site._propFootprints) && site._propFootprints.length > 0);
  const tVec = [10 * 819.2, 0, 10 * 819.2];
  const lx = safe.pos[0] - tVec[0];
  const lz = safe.pos[2] - tVec[2];
  for (const fp of site._propFootprints) {
    assert.ok(Math.hypot(lx - fp.lx, lz - fp.lz) >= fp.r + 0.64);
  }
  host.destroyAll();
});

test('sea islands use non-aquatic mobs and smuggler_reef boat sits on plateau (dy >= 0)', () => {
  const aquatic = new Set(['Dreugh', 'Lamia', 'Slaughterfish']);
  for (const id of ['smuggler_reef', 'sunken_atoll_shrine']) {
    const bp = getMiniLocationBlueprint(id);
    for (const g of bp.encounters.groups) {
      if (g.leader) assert.ok(!aquatic.has(g.leader.mobile), `${id} leader ${g.leader.mobile} is aquatic`);
      for (const p of g.pool) {
        assert.ok(!aquatic.has(p.mobile), `${id} pool ${p.mobile} is aquatic`);
      }
    }
  }
  const reef = getMiniLocationBlueprint('smuggler_reef');
  const boat = reef.exterior.models.find((m) => m.modelId === 41504);
  assert.ok(boat && boat.dy >= 0);
});

test('0.7.1 regressions: exitDoor in 26 locales, Special1/regionIndex, female/magic loot, leader eliteFoe, exterior clear', async () => {
  // 1. miniDungeons.exitDoor present in all 26 locales
  const locDirs = readdirSync('locales');
  assert.equal(locDirs.length, 26);
  for (const d of locDirs) {
    const csv = readFileSync(join('locales', d, 'Port_Strings.csv'), 'utf8');
    assert.ok(csv.includes('miniDungeons.exitDoor,'), `missing miniDungeons.exitDoor in ${d}`);
  }

  // 2. createMiniDungeonInteriorEntry uses BUILDING_TYPES.Special1 and preserves regionIndex
  const cryptBp = getMiniLocationBlueprint('ancient_crypt');
  const entry = createMiniDungeonInteriorEntry({ id: 'md_reg', typeId: 'ancient_crypt', seed: 7, climateBase: 300 }, cryptBp, { regionIndex: 42 });
  assert.equal(entry.building.buildingType, BUILDING_TYPES.Special1);
  assert.equal(entry.building.regionIndex, 42);
  assert.equal(entry.hit.dfLocation.regionIndex, 42);

  // 3. generateMiniDungeonContainerLoot uses WomensClothing for female and rolls magicTemplates on rare
  const femaleItems = generateMiniDungeonContainerLoot(
    { id: 'c1', role: 'side', lootBias: 0.4 },
    { playerLevel: 1, lootAmountMult: 1, lootQualityMult: 0.5, gender: 'female', rng: () => 0.8 },
  );
  assert.ok(femaleItems.some((it) => it.group === 'WomensClothing'));

  const fakeMagic = [{ type: 0, name: 'TestRing', group: 1, groupIndex: 0, enchantments: [], value: 100 }];
  const rareItems = generateMiniDungeonContainerLoot(
    { id: 'c2', role: 'main', lootBias: 1.5 },
    { playerLevel: 10, lootAmountMult: 1, lootQualityMult: 2, gender: 'female', magicTemplates: fakeMagic, rng: () => 0.01 },
  );
  assert.ok(rareItems.some((it) => it.group === 'Jewellery' || it.value > 0));

  // 4. Leader entries pass eliteFoe: true on interior spawn
  const spawnCalls = [];
  const interiorFoes = {
    foes: [],
    spawnFoe: (_mob, _pos, opts) => {
      spawnCalls.push(opts);
      const rec = { ai: {}, entity: { health: 50 }, dead: false };
      interiorFoes.foes.push(rec);
      return rec;
    },
  };
  const spawned = spawnMiniDungeonInteriorFoes(
    {
      id: 'md_ldr',
      hostile: true,
      foesAlive: 2,
      roster: [
        { mobileType: 136, name: 'Rogue' },
        { mobileType: 145, name: 'Warrior', isLeader: true },
      ],
    },
    interiorFoes,
    { spawnPoints: [[0, 0, 0]] },
  );
  assert.equal(spawnCalls[0].eliteFoe, undefined);
  assert.equal(spawnCalls[1].eliteFoe, true);
  spawned.stop();

  // 5. Exterior clear reconciles foesAlive to 0 if all spawnExteriorFoe calls return null
  const mockCol = { heightAt: () => 0, addMesh: () => {}, removeBucket: () => {}, insideSolid: () => false, sphereOverlaps: () => false };
  const built = new Map([[ '12,12', { px: 12, py: 12, texRemap: new Map() } ]]);
  let site = null;
  const host = createMiniDungeonsHost({
    built: () => built,
    renderer: {},
    pipeline: { holdPlace: () => () => {} },
    collider: () => mockCol,
    pixelTranslation: (px, py) => [px * 819.2, 0, py * 819.2],
    pixelBuilt: (px, py) => built.get(`${px},${py}`) ?? null,
    getGpuMesh: async () => null,
    cpuModel: () => null,
    archAabb: () => null,
    getTexture: async () => null,
    uploadRecord: () => {},
    prepare: () => {},
    spotOk: () => true,
    worldMinutes: () => 500,
    playerLevel: () => 5,
    playerPos: () => (site ? host.siteCenterWorld(site) : [12 * 819.2 + 409.6, 0, 12 * 819.2 + 409.6]),
    currentPixel: () => ({ x: 12, y: 12 }),
    climateBaseAtPixel: () => 300,
    isOceanPixel: () => false,
    spawnExteriorFoe: async () => null,
  });
  site = host.forceSpawnHere('ruined_watchtower', true);
  assert.ok(site.foesAlive > 0);
  host.frame();
  await new Promise((r) => setTimeout(r, 30));
  host.frame();
  await new Promise((r) => setTimeout(r, 30));
  host.frame();
  assert.equal(site.foesAlive, 0);
  host.destroyAll();
});

test('director removeSite cleans both active and byPixel, and restoreActive clears cooldowns', () => {
  const dir = createMiniDungeonDirector();
  const s = dir.forceSpawn({ px: 44, py: 55, typeId: 'ruined_watchtower', climateBase: 300, nowMinutes: 1000, rng: () => 0.1 });
  assert.ok(s);
  assert.equal(dir.getSiteByPixel(44, 55), s);
  assert.equal(dir.cooldowns.has('44,55'), true);

  assert.equal(dir.removeSite(s.id), true);
  assert.equal(dir.active.has(s.id), false);
  assert.equal(dir.getSiteByPixel(44, 55), null, 'byPixel entry removed alongside active');

  // Re-add cooldowns then simulate QuickLoad rewind via restoreActive
  dir.forceSpawn({ px: 45, py: 56, typeId: 'ruined_watchtower', climateBase: 300, nowMinutes: 5000, rng: () => 0.1 });
  assert.equal(dir.cooldowns.size >= 1, true);
  dir.restoreActive(null);
  assert.equal(dir.cooldowns.size, 0, 'restoreActive clears stale future cooldowns on QuickLoad');
});

test('nearbyTravelInterrupt scales approachPos standoff by site radius and avoids solid walls', () => {
  setPref('miniDungeonTravelStop', 'all');
  const mockCol = {
    heightAt: () => 4,
    insideSolid: ([x, , z]) => Math.hypot(x - (20 * 819.2 + 409.6), z - (20 * 819.2 + 409.6)) < 15,
    sphereOverlaps: ([x, , z], r) => Math.hypot(x - (20 * 819.2 + 409.6), z - (20 * 819.2 + 409.6)) < (15 + r),
  };
  const built = new Map([['20,20', { px: 20, py: 20, texRemap: new Map() }]]);
  const host = createMiniDungeonsHost({
    built: () => built,
    renderer: {},
    pipeline: { holdPlace: () => ({ getGpuMesh: async () => null, release: () => {} }) },
    collider: () => mockCol,
    pixelTranslation: (px, py) => [px * 819.2, 0, py * 819.2],
    pixelBuilt: (px, py) => built.get(`${px},${py}`) ?? null,
    getGpuMesh: async () => null,
    cpuModel: () => null,
    getTexture: async () => null,
    uploadRecord: () => {},
    worldMinutes: () => 100,
    playerLevel: () => 5,
    playerPos: () => [20 * 819.2 + 409.6, 4, 20 * 819.2 + 409.6 + 80],
    currentPixel: () => ({ x: 20, y: 20 }),
    climateBaseAtPixel: () => 300,
    isOceanPixel: () => false,
  });
  const site = host.forceSpawnHere('imperial_border_bastion', false);
  assert.ok(site);
  site.lx = 409.6;
  site.ly = 4;
  site.lz = 409.6;
  const hit = host.nearbyTravelInterrupt([20 * 819.2 + 409.6, 4, 20 * 819.2 + 409.6 + 80], 250);
  assert.ok(hit);
  const dApproach = Math.hypot(hit.approachPos[0] - hit.x, hit.approachPos[2] - hit.z);
  assert.ok(dApproach >= 20, `expected standoff >= 20m for radius 18 ruin, got ${dApproach.toFixed(2)}`);
  assert.equal(mockCol.insideSolid([hit.approachPos[0], hit.approachPos[1] + 0.8, hit.approachPos[2]]), false);
  host.destroyAll();
  setPref('miniDungeonTravelStop', 'delves');
});
