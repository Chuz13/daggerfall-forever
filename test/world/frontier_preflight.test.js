// @ts-check
// Wave 1 Frontier Pre-Flight Gate (<3s):
// - Blacklist & model-leak gate (blocks + models + registerFrontierStrongholds guard)
// - Honest-3D geometry & ground-seating gate against real ARENA2 ARCH3D.BSA (when present)
// - Peaceful roadside population & Travel Options non-interrupt gate (real foeHostile)
// - Tiered density & boot-latch override gate
// - QuickLoad reset gate (createFrontierHost().reset() + in-flight spawn cancellation)
// - Settings contract gate for feat:dff-roadside-posts

import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import zlib from 'node:zlib';

import {
  FRONTIER_BLACKLIST_BLOCKS,
  FRONTIER_BLACKLIST_MODELS,
  FRONTIER_BLACKLIST_PREFIXES,
  FRONTIER_PREFAB_DESCRIPTORS,
  FRONTIER_STRONGHOLD_DESCRIPTORS,
  isBlacklistedFrontierBlock,
  isBlacklistedFrontierModel,
  registerFrontierStrongholds,
} from '../../src/world/frontier/frontierRegistry.js';
import {
  FRONTIER_ROADSIDE_ROSTERS,
  buildPeacefulRoster,
} from '../../src/world/frontier/frontierPopulation.js';
import {
  FRONTIER_DENSITY_ROADSIDE,
  FRONTIER_DENSITY_WILD,
  FRONTIER_STRONGHOLD_CHANCE,
  pickFrontierSite,
  roadsidePostsMode,
} from '../../src/world/frontier/frontierPicker.js';
import {
  buildExpandedPrefab,
  registerExpandedStockPrefabText,
  EXPANDED_STOCK_PREFABS,
  KIT_PREFABS,
} from '../../src/world/worldOfDaggerfall/wodExpandedPrefabs.js';
import {
  createFrontierHost,
  frontierPeacefulLabel,
  isFrontierTraveler,
} from '../../src/scenes/frontierHost.js';
import { foeHostile } from '../../src/systems/encounters.js';
import { getTargets, PLAYER_TARGET } from '../../src/characters/enemy/enemyTargets.js';
import { canParleyInteract } from '../../src/systems/parley/parleyCore.js';
import { MOBILE_TYPES } from '../../src/characters/mobile/mobileTypes.js';
import { FEATURES, checkFeature } from '../../src/systems/features.js';
import { whereIs } from '../../src/ui/settings/settingsMap.js';
import { getPref, setPref } from '../../src/systems/uiPrefs.js';
import { Arch3dFile } from '../../src/formats/arch3dFile.js';
import { BlocksFile } from '../../src/formats/blocksFile.js';
import { TextureFile, texName } from '../../src/formats/textureFile.js';
import { DOOR_TYPE, GLOBAL_SCALE, dfMeshToModel } from '../../src/world/meshReader.js';
import {
  FRONTIER_LAYER1_RANGED_SET,
  FRONTIER_RMB_MAX_LIGHTS,
  FRONTIER_RMB_MAX_SPAN_M,
  FRONTIER_STRONGHOLD_CATALOG,
  buildFrontierInteriorBlueprint,
  buildFrontierInteriorRoster,
  buildFrontierRmbData,
  buildStrongholdGarrison,
  ensureFrontierStrongholdsRegistered,
} from '../../src/world/frontier/frontierRmb.js';
import {
  FRONTIER_CENTERPIECE_CATALOG,
  FRONTIER_CENTERPIECE_MAX_SPAN_M,
  FRONTIER_CENTERPIECE_SIGN_MODELS,
  buildCenterpieceGarrison,
  buildFrontierCenterpieceData,
  buildUnifiedFrontierInteriorBlueprint,
  buildUnifiedFrontierInteriorRoster,
  ensureFrontierCenterpiecesRegistered,
} from '../../src/world/frontier/frontierCenterpiece.js';
import { auditModelHonest3D, clearFrontierSpawnLayoutCache } from '../../src/world/frontier/frontierSpawnLayout.js';
import { openWorldDataPack } from '../../src/formats/worldData/worldDataPack.js';
import {
  installWorldDataReplacement,
  latchWorldDataDoor,
  registerWorldDataPack,
} from '../../src/formats/worldData/worldDataReplacement.js';
import { setWorldDataDoor } from '../../src/formats/worldData/worldDataDoor.js';
import { latchModLoaded } from '../../src/systems/modSettings.js';
import { installTownStandIns } from '../../src/world/townStandIns.js';
import { customModelBuilt } from '../../src/world/customModels.js';
import { validateMiniDungeonBlueprint } from '../../src/world/miniDungeons/miniDungeonBlueprint.js';
import { extraNodeCompassPoints } from '../../src/ui/nodeMarks.js';

const VENDOR_PREFAB_DIR = path.join(process.cwd(), 'vendor', 'world-of-daggerfall', 'LocationPrefab');
for (const name of EXPANDED_STOCK_PREFABS) {
  const xml = fs.readFileSync(path.join(VENDOR_PREFAB_DIR, `${name}.txt`), 'utf8');
  registerExpandedStockPrefabText(name, xml);
}

const DEFAULT_ARENA2 = process.env.ARENA2_PATH || 'D:\\Games\\DFO\\DaggerfallGameFiles\\arena2';

function resolveArch3dPath() {
  for (const name of ['ARCH3D.BSA', 'arch3d.bsa']) {
    const p = path.join(DEFAULT_ARENA2, name);
    if (fs.existsSync(p)) return p;
  }
  return null;
}

function resolveArenaFile(upperName) {
  for (const name of [upperName, upperName.toLowerCase()]) {
    const p = path.join(DEFAULT_ARENA2, name);
    if (fs.existsSync(p)) return p;
  }
  return null;
}

test('Frontier Pre-Flight: blacklist rejects all story aliases, broken castles/ruins, dev garbage, and banned models', () => {
  for (const prefix of ['CUST', 'SENT', 'WYRS', 'WITC', 'SHIP', 'DFBL', 'BLOC', 'ZLND']) {
    assert.equal(FRONTIER_BLACKLIST_PREFIXES.includes(prefix), true, `missing prefix ${prefix}`);
    assert.equal(isBlacklistedFrontierBlock(`${prefix}AA00.RMB`), true, `prefix ${prefix} must be rejected`);
  }

  const mustBlockBlocks = [
    // Story aliases
    'DIR.RMB', 'LLU.RMB', 'LYSAN.RMB', 'ORS.RMB', 'SCO.RMB', 'SHE.RMB', 'WOODB.RMB', 'WOODG.RMB',
    'WAY0.RMB', 'WAY1.RMB', 'WAY2.RMB', 'WAY3.RMB', 'WAY4.RMB', 'WAY5.RMB', 'WAY6.RMB', 'WAY7.RMB', 'WAY8.RMB',
    'SENT0.RMB', 'SENT1.RMB', 'SENT2.RMB', 'SENT3.RMB', 'SENT4.RMB', 'SENT5.RMB', 'SENT6.RMB', 'SENT7.RMB',
    'SENTNL29.RMB', 'BACKUP.RMB',
    // Broken castles / palaces / ruins / manors
    'CASTAA00.RMB', 'CASTAA01.RMB', 'CASTAA02.RMB', 'CASTAA03.RMB', 'CASTAA04.RMB',
    'CASTAA05.RMB', 'CASTAA06.RMB', 'CASTAA07.RMB', 'CASTAA08.RMB', 'CASTAA09.RMB',
    'PALAGA04.RMB', 'RUINAA04.RMB', 'RUINAA12.RMB', 'MANRGM00#10', 'MANRBM00#10',
    // Wildcards & prefixes
    'CUSTAA00.RMB', 'WITCAA00.RMB', 'SHIPAA00.RMB',
  ];
  for (const b of mustBlockBlocks) {
    assert.equal(isBlacklistedFrontierBlock(b), true, `block ${b} must be blacklisted`);
    assert.equal(isBlacklistedFrontierBlock(b.toLowerCase()), true, `lowercase ${b} must be blacklisted`);
  }

  const mustBlockModels = [
    500, 457, 454, 455, 456, 452, 453, 730, 726, 727, 728, 729, 716,
    43000, 43002, 41214, 41409, 41227, 62112, 42514, 41005, 21107, 41325,
  ];
  for (const mid of mustBlockModels) {
    assert.equal(FRONTIER_BLACKLIST_MODELS.has(mid), true, `model #${mid} missing from FRONTIER_BLACKLIST_MODELS`);
    assert.equal(isBlacklistedFrontierModel(mid), true, `model #${mid} must be blacklisted`);
    assert.equal(isBlacklistedFrontierModel(String(mid)), true, `string model #${mid} must be blacklisted`);
  }
  assert.ok(FRONTIER_BLACKLIST_BLOCKS.size >= 40, 'blacklist block set should carry full story/dev block table');

  // Every descriptor in FRONTIER_PREFAB_DESCRIPTORS + FRONTIER_STRONGHOLD_DESCRIPTORS must have 0 leaks
  assert.equal(FRONTIER_PREFAB_DESCRIPTORS.length, Object.keys(KIT_PREFABS).length + EXPANDED_STOCK_PREFABS.length);
  for (const desc of [...FRONTIER_PREFAB_DESCRIPTORS, ...FRONTIER_STRONGHOLD_DESCRIPTORS]) {
    if (desc.block) {
      assert.equal(isBlacklistedFrontierBlock(desc.block), false, `${desc.id} leaked blacklisted block ${desc.block}`);
    }
    if (Array.isArray(desc.modelIds)) {
      for (const mid of desc.modelIds) {
        assert.equal(isBlacklistedFrontierModel(mid), false, `${desc.id} leaked blacklisted model #${mid}`);
      }
    }
    if (desc.backend === 'prefab') {
      const built = buildExpandedPrefab(desc.id, 42);
      assert.ok(built, `descriptor ${desc.id} failed to build`);
      for (const o of built.obj) {
        if (o.type === 0) {
          assert.equal(isBlacklistedFrontierModel(o.name), false, `${desc.id} emitted blacklisted model #${o.name}`);
        }
      }
    }
  }

  // Stronghold registration must reject blacklisted blocks/models at registration time
  const prevStrongholds = [...FRONTIER_STRONGHOLD_DESCRIPTORS];
  try {
    assert.throws(() => registerFrontierStrongholds([{
      id: 'BAD_BLOCK',
      backend: 'rmb',
      role: 'wild',
      tier: 'stronghold',
      compact: false,
      hostile: true,
      maxSlopeTan: 0.2,
      skirtTiles: 3,
      block: 'CASTAA00.RMB',
    }]), /blacklisted block/i);
    assert.throws(() => registerFrontierStrongholds([{
      id: 'BAD_MODEL',
      backend: 'rmb',
      role: 'wild',
      tier: 'stronghold',
      compact: false,
      hostile: true,
      maxSlopeTan: 0.2,
      skirtTiles: 3,
      modelIds: [43000],
    }]), /blacklisted model/i);
  } finally {
    registerFrontierStrongholds(prevStrongholds);
  }
});

test('Frontier Pre-Flight: ARENA2 ARCH3D honest-3D geometry & ground-seating gate for all kit models', (t) => {
  const arch3dPath = resolveArch3dPath();
  if (!arch3dPath) {
    t.skip(`ARENA2 ARCH3D.BSA not found at ${DEFAULT_ARENA2}`);
    return;
  }

  const arch3d = new Arch3dFile();
  const ok = arch3d.load(new Uint8Array(fs.readFileSync(arch3dPath)));
  assert.equal(ok, true, 'ARCH3D.BSA must load cleanly');

  /** @type {Map<number, { minX: number, maxX: number, minY: number, maxY: number, minZ: number, maxZ: number, verts: number }>} */
  const boundsCache = new Map();

  for (const [kitId, kit] of Object.entries(KIT_PREFABS)) {
    for (const o of kit.obj) {
      if (o.type !== 0) continue;
      const modelId = Number(o.name);
      assert.equal(Number.isInteger(modelId) && modelId > 0, true, `${kitId} has invalid model id ${o.name}`);
      assert.equal(isBlacklistedFrontierModel(modelId), false, `${kitId} uses blacklisted model #${modelId}`);

      let b = boundsCache.get(modelId);
      if (!b) {
        const recIdx = arch3d.getRecordIndex(modelId);
        assert.ok(recIdx >= 0, `${kitId} model #${modelId} missing from ARCH3D.BSA`);
        const mesh = arch3d.getMesh(recIdx);
        assert.ok(mesh.totalVertices > 0, `${kitId} model #${modelId} has 0 vertices`);
        assert.ok(Array.isArray(mesh.subMeshes) && mesh.subMeshes.length > 0, `${kitId} model #${modelId} has 0 subMeshes`);

        let minX = Infinity, maxX = -Infinity;
        let minY = Infinity, maxY = -Infinity;
        let minZ = Infinity, maxZ = -Infinity;
        let verts = 0;

        for (const sm of mesh.subMeshes) {
          for (const pl of sm.planes) {
            for (const pt of pl.points) {
              const x = pt.x * GLOBAL_SCALE;
              const y = -pt.y * GLOBAL_SCALE;
              const z = pt.z * GLOBAL_SCALE;
              assert.equal(Number.isFinite(x) && Number.isFinite(y) && Number.isFinite(z), true, `${kitId} #${modelId} has NaN vertex`);
              if (x < minX) minX = x;
              if (x > maxX) maxX = x;
              if (y < minY) minY = y;
              if (y > maxY) maxY = y;
              if (z < minZ) minZ = z;
              if (z > maxZ) maxZ = z;
              verts++;
            }
          }
        }
        assert.ok(verts > 0, `${kitId} #${modelId} produced 0 plane points`);
        assert.equal(
          Number.isFinite(minX) && Number.isFinite(maxX) &&
          Number.isFinite(minY) && Number.isFinite(maxY) &&
          Number.isFinite(minZ) && Number.isFinite(maxZ),
          true,
          `${kitId} #${modelId} has non-finite bounds`,
        );
        b = { minX, maxX, minY, maxY, minZ, maxZ, verts };
        boundsCache.set(modelId, b);
      }

      const worldMinY = o.pos.y + b.minY * o.scale.y;
      const worldMaxY = o.pos.y + b.maxY * o.scale.y;
      assert.equal(Number.isFinite(worldMinY) && Number.isFinite(worldMaxY), true, `${kitId} #${modelId} world Y must be finite`);
      assert.ok(worldMinY <= 0.35, `${kitId} #${modelId} floats above ground (worldMinY=${worldMinY.toFixed(3)}m)`);
      assert.ok(worldMinY >= -6.0, `${kitId} #${modelId} sinks excessively (worldMinY=${worldMinY.toFixed(3)}m)`);
      assert.ok(worldMaxY > 0.25, `${kitId} #${modelId} is buried underground (worldMaxY=${worldMaxY.toFixed(3)}m)`);
    }
  }
  assert.ok(boundsCache.size >= 8, `expected >=8 distinct kit models audited in ARCH3D.BSA, saw ${boundsCache.size}`);
});

test('Frontier Pre-Flight: peaceful roadside population, zero 483.0 rogues, real foeHostile non-interrupt, and empty/off modes', async () => {
  const safePosts = ['DFF_WOD_Watchtower_01', 'DFF_WOD_TimberOutpost_01', 'DFF_WOD_Waystation_01'];
  const rect = { x: 40, y: 40, width: 4, height: 4 };

  for (const id of safePosts) {
    // No 483.0 Rogue/Thief flat spawners in kit geometry
    const kit = /** @type {Record<string, any>} */ (KIT_PREFABS)[id];
    assert.ok(kit, `missing kit ${id}`);
    for (const o of kit.obj) {
      if (o.type === 1) {
        assert.notEqual(String(o.name), '483.0', `${id} must never emit 483.0 Rogues/Thieves`);
      }
    }

    // Populated roster emits declarative allied/non-hostile/crimeOnAssault/wantedRangeM=25
    const roster = buildPeacefulRoster(id, rect, 0.4, 1337, { roadsideMode: 'populated' });
    assert.ok(roster.length >= 1, `${id} should emit >=1 peaceful NPC`);
    for (const entry of roster) {
      assert.equal(entry.allied, true, `${id} NPC must be allied`);
      assert.equal(entry.hostile, false, `${id} NPC must not be hostile`);
      assert.equal(entry.crimeOnAssault, true, `${id} NPC must carry crimeOnAssault`);
      assert.equal(entry.wantedRangeM, 25, `${id} NPC must carry wantedRangeM=25`);
      assert.notEqual(entry.mobileType, MOBILE_TYPES.Rogue, `${id} must never spawn Rogue`);
      assert.notEqual(entry.mobileType, MOBILE_TYPES.Thief, `${id} must never spawn Thief`);
      assert.equal(Number.isFinite(entry.localX) && Number.isFinite(entry.localZ), true);
    }

    // Empty mode yields 0 NPCs
    const emptyRoster = buildPeacefulRoster(id, rect, 0.4, 1337, { roadsideMode: 'empty' });
    assert.equal(emptyRoster.length, 0, `${id} roadsideMode='empty' must yield 0 NPCs`);
  }
  assert.ok(FRONTIER_ROADSIDE_ROSTERS.DFF_WOD_Waystation_01.slots.some((s) => s.isTraveler), 'Waystation must include a traveler slot');

  // Verify real foeHostile(mockWatchman) === false for law-abiding player, and flips true only when wanted <= 25m
  const roster = buildPeacefulRoster('DFF_WOD_Watchtower_01', rect, 0, 42, { roadsideMode: 'populated' });
  const spawned = [];
  const notices = [];
  let wanted = false;
  const built = new Map([
    ['1200,800', {
      px: 1200,
      py: 800,
      centerHeight: 10,
      frontierSite: { key: '1200,800:DFF_WOD_Watchtower_01', name: 'DFF_WOD_Watchtower_01', rect },
      frontierPopulation: roster,
    }],
  ]);
  const host = createFrontierHost({
    built: () => built,
    pixelTranslation: () => [0, 0, 0],
    heightAt: () => 10,
    isPlayerWantedInRegion: () => wanted,
    say: (msg) => notices.push(msg),
    spawnFoe: async (mobileType, pos, opts) => {
      const f = {
        mobileType,
        dead: false,
        allied: !!opts.allied,
        entity: { team: opts.allied ? 'PlayerAlly' : 'Criminals', mobileTeam: opts.allied ? 'PlayerAlly' : 'Criminals' },
        ai: { isHostile: true, feet: new Float32Array(pos) },
      };
      spawned.push(f);
      return f;
    },
  });

  // Player rides within 90m of the watchtower (center ~268.8, 268.8)
  const siteCx = (rect.x + rect.width * 0.5) * 6.4;
  const siteCz = (rect.y + rect.height * 0.5) * 6.4;
  host.tick(new Float32Array([siteCx, 10, siteCz + 40]), false);
  await Promise.resolve();
  await Promise.resolve();

  assert.equal(spawned.length, roster.length);
  const mockWatchman = spawned[0];
  assert.equal(foeHostile(mockWatchman), false, 'real foeHostile(mockWatchman) must be false (zero Travel Options interrupt)');

  // Even right next to the watchman (5m away), a law-abiding player triggers zero hostility or notice
  host.tick(new Float32Array([mockWatchman.ai.feet[0] + 5, 10, mockWatchman.ai.feet[2]]), false);
  assert.equal(foeHostile(mockWatchman), false);
  assert.equal(notices.length, 0);

  // Wanted player outside 25m (40m away) still does not trigger
  wanted = true;
  host.tick(new Float32Array([mockWatchman.ai.feet[0] + 40, 10, mockWatchman.ai.feet[2]]), false);
  assert.equal(foeHostile(mockWatchman), false);
  assert.equal(notices.length, 0);

  // Wanted player within 25m (10m away) flips watchman hostile and shows notice once
  host.tick(new Float32Array([mockWatchman.ai.feet[0] + 10, 10, mockWatchman.ai.feet[2]]), false);
  assert.equal(foeHostile(mockWatchman), true);
  assert.equal(notices.length, 1);

  // Verify pickFrontierSite roadsideMode='empty' vs roadsideMode='off' on Bay pixels with a real N-S road
  const bayRoadsArr = new Uint8Array(1000 * 500);
  for (let px = 200; px < 650; px++) bayRoadsArr[200 * 1000 + px] = 128 | 8; // N | S
  const mockRoads = {
    roads: bayRoadsArr,
    tracks: new Uint8Array(1000 * 500),
  };
  let foundPopulatedRoadside = 0;
  let foundEmptyRoadside = 0;
  for (let px = 200; px < 450; px++) {
    const tile = { mapPixelX: px, mapPixelY: 200, hasLocation: false, worldHeight: 20, regionIndex: 17, climateIndex: 231 };
    const popPick = pickFrontierSite(tile, { mode: 'standard', roadsideMode: 'populated', roads: mockRoads, provinceKey: 'HighRock', riskTier: 1 });
    if (popPick.length && safePosts.includes(popPick[0].prefabName)) {
      foundPopulatedRoadside++;
      assert.ok(popPick[0].population.length > 0, `${popPick[0].prefabName} should have population in populated mode`);

      const empPick = pickFrontierSite(tile, { mode: 'standard', roadsideMode: 'empty', roads: mockRoads, provinceKey: 'HighRock', riskTier: 1 });
      assert.equal(empPick.length, 1);
      assert.equal(empPick[0].prefabName, popPick[0].prefabName);
      assert.equal(empPick[0].population.length, 0, 'roadsideMode=empty must emit 0 NPCs');
      foundEmptyRoadside++;
    }

    const offPick = pickFrontierSite(tile, { mode: 'standard', roadsideMode: 'off', roads: mockRoads, provinceKey: 'HighRock', riskTier: 1 });
    if (offPick.length) {
      assert.equal(safePosts.includes(offPick[0].prefabName), false, `roadsideMode=off must never pick roadside safe post ${offPick[0].prefabName}`);
      assert.equal(offPick[0].population.length, 0);
    }
  }
  assert.ok(foundPopulatedRoadside > 0, 'expected at least one roadside safe post hit in populated mode');
  assert.equal(foundEmptyRoadside, foundPopulatedRoadside);
});

test('Frontier Pre-Flight: tiered density calibration and boot-latch override over live getPref', () => {
  // Constants match calibrated Wave 1 spec (~25-35% pre-rejection wild, ~40-50% roadside, Dense capped)
  assert.ok(FRONTIER_DENSITY_WILD.standard >= 0.25 && FRONTIER_DENSITY_WILD.standard <= 0.35);
  assert.ok(FRONTIER_DENSITY_ROADSIDE.standard >= 0.40 && FRONTIER_DENSITY_ROADSIDE.standard <= 0.50);
  assert.ok(FRONTIER_DENSITY_WILD.dense <= 0.40, 'Dense wild pre-rejection must stay capped <= 0.40');
  assert.ok(FRONTIER_DENSITY_ROADSIDE.dense <= 0.55, 'Dense roadside pre-rejection must stay capped <= 0.55');
  assert.ok(FRONTIER_STRONGHOLD_CHANCE.dense <= 0.07, 'Dense stronghold sub-band must stay capped <= 0.07');

  // Empirical wild density over 1000 dry outer-Tamriel pixels
  const N = 1000;
  let stdWildHits = 0;
  let denseWildHits = 0;
  for (let i = 0; i < N; i++) {
    const px = 1100 + (i % 50);
    const py = 700 + Math.floor(i / 50);
    const tile = { mapPixelX: px, mapPixelY: py, hasLocation: false, worldHeight: 20, regionIndex: 62, climateIndex: 231 };
    if (pickFrontierSite(tile, { mode: 'standard', roadsideMode: 'populated', roads: null, provinceKey: 'Imperial', riskTier: 1 }).length) {
      stdWildHits++;
    }
    if (pickFrontierSite(tile, { mode: 'dense', roadsideMode: 'populated', roads: null, provinceKey: 'Imperial', riskTier: 1 }).length) {
      denseWildHits++;
    }
  }
  const stdWildRate = stdWildHits / N;
  const denseWildRate = denseWildHits / N;
  assert.ok(stdWildRate >= 0.25 && stdWildRate <= 0.35, `Standard wild rate=${stdWildRate.toFixed(3)} outside 0.25..0.35`);
  assert.ok(denseWildRate > stdWildRate && denseWildRate <= 0.44, `Dense wild rate=${denseWildRate.toFixed(3)} should exceed Standard and stay capped`);

  // Empirical roadside density over 400 Bay road pixels (N-S road through pixel center)
  const bayRoadsArr = new Uint8Array(1000 * 500);
  for (let px = 200; px < 650; px++) bayRoadsArr[200 * 1000 + px] = 128 | 8; // N | S
  const mockRoads = {
    roads: bayRoadsArr,
    tracks: new Uint8Array(1000 * 500),
  };
  let stdRoadHits = 0;
  const RN = 400;
  for (let i = 0; i < RN; i++) {
    const tile = { mapPixelX: 200 + i, mapPixelY: 200, hasLocation: false, worldHeight: 20, regionIndex: 17, climateIndex: 231 };
    if (pickFrontierSite(tile, { mode: 'standard', roadsideMode: 'populated', roads: mockRoads, provinceKey: 'HighRock', riskTier: 1 }).length) {
      stdRoadHits++;
    }
  }
  const stdRoadRate = stdRoadHits / RN;
  assert.ok(stdRoadRate >= 0.35 && stdRoadRate <= 0.52, `Standard roadside rate=${stdRoadRate.toFixed(3)} outside expected band`);

  // Boot-latch override: explicit mode & roadsideMode must ignore live getPref changes
  const prevMode = getPref('dffWodExpanded');
  const prevRoad = getPref('dffRoadsidePosts');
  try {
    let roadHit = null;
    for (let px = 200; px < 450 && !roadHit; px++) {
      const tile = { mapPixelX: px, mapPixelY: 200, hasLocation: false, worldHeight: 20, regionIndex: 17, climateIndex: 231 };
      const picks = pickFrontierSite(tile, { mode: 'standard', roadsideMode: 'populated', roads: mockRoads, provinceKey: 'HighRock', riskTier: 1 });
      if (picks.length && picks[0].population.length > 0) roadHit = { tile, picks };
    }
    assert.ok(roadHit, 'expected deterministic populated roadside hit');

    setPref('dffWodExpanded', 'off');
    setPref('dffRoadsidePosts', 'off');
    assert.equal(roadsidePostsMode(), 'off');

    const latched = pickFrontierSite(roadHit.tile, { mode: 'standard', roadsideMode: 'populated', roads: mockRoads, provinceKey: 'HighRock', riskTier: 1 });
    assert.equal(latched.length, 1);
    assert.equal(latched[0].prefabName, roadHit.picks[0].prefabName);
    assert.equal(latched[0].population.length, roadHit.picks[0].population.length);

    setPref('dffWodExpanded', 'dense');
    setPref('dffRoadsidePosts', 'populated');
    const latchedOff = pickFrontierSite(roadHit.tile, { mode: 'off', roadsideMode: 'empty', roads: mockRoads, provinceKey: 'HighRock', riskTier: 1 });
    assert.equal(latchedOff.length, 0);
  } finally {
    setPref('dffWodExpanded', prevMode);
    setPref('dffRoadsidePosts', prevRoad);
  }
});

test('Frontier Pre-Flight: createFrontierHost().reset() clears spawned/alerted/in-flight tracking cleanly on QuickLoad', async () => {
  const rect = { x: 40, y: 40, width: 4, height: 4 };
  const roster = buildPeacefulRoster('DFF_WOD_Watchtower_01', rect, 0, 7, { roadsideMode: 'populated' });
  const siteCx = (rect.x + rect.width * 0.5) * 6.4;
  const siteCz = (rect.y + rect.height * 0.5) * 6.4;

  let spawnCount = 0;
  let removedCount = 0;
  /** @type {Array<(f: any) => void>} */
  const deferredResolvers = [];
  let deferSpawns = false;

  const built = new Map([
    ['1210,810', {
      px: 1210,
      py: 810,
      centerHeight: 10,
      frontierSite: { key: '1210,810:DFF_WOD_Watchtower_01', name: 'DFF_WOD_Watchtower_01', rect },
      frontierPopulation: roster,
    }],
  ]);

  const host = createFrontierHost({
    built: () => built,
    pixelTranslation: () => [0, 0, 0],
    heightAt: () => 10,
    isPlayerWantedInRegion: () => true,
    removeFoe: () => { removedCount++; },
    spawnFoe: (mobileType, pos, opts) => {
      spawnCount++;
      const f = {
        mobileType,
        dead: false,
        allied: !!opts.allied,
        entity: { team: 'PlayerAlly', mobileTeam: 'PlayerAlly' },
        ai: { isHostile: false, feet: new Float32Array(pos) },
      };
      if (deferSpawns) {
        return new Promise((resolve) => deferredResolvers.push(() => resolve(f)));
      }
      return Promise.resolve(f);
    },
  });

  // Initial spawn + wanted alert
  host.tick([siteCx, 10, siteCz + 10], false);
  await Promise.resolve();
  await Promise.resolve();
  host.tick([siteCx, 10, siteCz + 10], false);
  assert.equal(host.stats().spawnedSites, 1);
  assert.equal(host.stats().livePeaceful, roster.length);
  assert.equal(host.stats().alertedPosts, 1);

  // QuickLoad reset clears all tracking
  host.reset();
  assert.deepEqual(host.stats(), { spawnedSites: 0, alertedPosts: 0, livePeaceful: 0 });

  // Stale in-flight spawn resolving across a reset must be discarded via removeFoe
  deferSpawns = true;
  host.tick([siteCx, 10, siteCz + 10], false);
  assert.equal(host.stats().spawnedSites, 1);
  host.reset();
  assert.deepEqual(host.stats(), { spawnedSites: 0, alertedPosts: 0, livePeaceful: 0 });
  for (const resolve of deferredResolvers.splice(0)) resolve();
  await Promise.resolve();
  await Promise.resolve();
  assert.equal(removedCount, roster.length, 'stale in-flight spawns must be cleaned up via removeFoe after reset()');
  assert.equal(host.stats().livePeaceful, 0);

  // Post-reset tick cleanly spawns the site again once
  deferSpawns = false;
  const before = spawnCount;
  host.tick([siteCx, 10, siteCz + 10], false);
  await Promise.resolve();
  await Promise.resolve();
  assert.equal(spawnCount - before, roster.length);
  assert.equal(host.stats().spawnedSites, 1);
});

test('Frontier Pre-Flight: feat:dff-roadside-posts satisfies settings contract under world > encounters', () => {
  const entry = FEATURES.find((f) => f.id === 'dff-roadside-posts');
  assert.ok(entry, 'feat:dff-roadside-posts must be registered in FEATURES');
  assert.deepEqual(checkFeature(entry), []);
  assert.equal(entry.control.store, 'prefs');
  assert.equal(entry.control.key, 'dffRoadsidePosts');
  assert.equal(entry.control.classic, 'off');
  assert.equal(entry.control.initial, 'populated');

  const loc = whereIs('feat:dff-roadside-posts');
  assert.equal(loc?.tab?.id, 'world');
  assert.equal(loc?.section?.id, 'encounters');
});

test('Frontier Wave 2+3 Pre-Flight: ARENA2 full 3D integrity, 2-layer battlement BFS, primary doors & 4-climate restyleSet audit across all 60 structures (28 RMB + 32 centerpieces)', (t) => {
  ensureFrontierStrongholdsRegistered();
  ensureFrontierCenterpiecesRegistered();
  assert.equal(FRONTIER_STRONGHOLD_CATALOG.length, 28, 'expected 28 audited Wave 2 RMB strongholds (RUINAA05 removed)');
  assert.equal(FRONTIER_CENTERPIECE_CATALOG.length, 32, 'expected 32 audited Wave 3 centerpieces');
  assert.equal(FRONTIER_STRONGHOLD_DESCRIPTORS.length, 60, 'expected 60 combined Wave 2+3 structures');
  assert.equal(FRONTIER_STRONGHOLD_CATALOG.some((d) => d.id === 'RUINAA05'), false, 'RUINAA05 must be excluded (sparse low hatch after #41214 strip)');

  const byFamily = { CAST: 0, RUIN: 0, PALA: 0, MAGE: 0, DARK: 0, KNIGHT: 0, MANR: 0 };
  for (const d of FRONTIER_STRONGHOLD_DESCRIPTORS) {
    assert.ok(d.backend === 'rmb' || d.backend === 'centerpiece', `${d.id} unexpected backend ${d.backend}`);
    assert.equal(isBlacklistedFrontierBlock(d.blockName), false, `${d.id} has blacklisted block ${d.blockName}`);
    assert.equal(isBlacklistedFrontierBlock(d.id), false, `${d.id} has blacklisted sub-record id ${d.id}`);
    assert.equal(String(d.blockName).startsWith('CARN'), false, `${d.id} must not use CARN* duplicate block`);
    assert.notEqual(d.id, 'MANRGM00#10');
    assert.notEqual(d.id, 'MANRBM00#10');
    assert.ok(d.family && d.family in byFamily, `unexpected family ${d.family}`);
    byFamily[d.family]++;

    // Unified Blueprint v1 & interior roster sanity across all 7 interior types (runs even without ARENA2)
    const bp = buildUnifiedFrontierInteriorBlueprint(d);
    const val = validateMiniDungeonBlueprint(bp);
    assert.equal(val.ok, true, `${d.id} interior blueprint invalid: ${val.errors?.join('; ')}`);
    const roster = buildUnifiedFrontierInteriorRoster(d, 42);
    const minFoes = d.family === 'RUIN' ? 4 : 5;
    const maxFoes = d.backend === 'centerpiece' ? 7 : d.family === 'RUIN' ? 6 : 8;
    assert.ok(roster.length >= minFoes && roster.length <= maxFoes, `${d.id} interior roster ${roster.length} outside ${minFoes}..${maxFoes}`);
    if (d.backend === 'rmb') {
      assert.equal(validateMiniDungeonBlueprint(buildFrontierInteriorBlueprint(d)).ok, true);
      assert.ok(buildFrontierInteriorRoster(d, 42).length >= minFoes);
    }
  }
  assert.deepEqual(byFamily, { CAST: 6, RUIN: 18, PALA: 4, MAGE: 7, DARK: 3, KNIGHT: 12, MANR: 10 });

  const arch3dPath = resolveArenaFile('ARCH3D.BSA');
  const blocksPath = resolveArenaFile('BLOCKS.BSA');
  if (!arch3dPath || !blocksPath) {
    t.skip(`ARENA2 ARCH3D.BSA / BLOCKS.BSA not found at ${DEFAULT_ARENA2}`);
    return;
  }

  const arch3d = new Arch3dFile();
  assert.equal(arch3d.load(new Uint8Array(fs.readFileSync(arch3dPath))), true, 'ARCH3D.BSA must load');
  const blocks = new BlocksFile();
  assert.equal(blocks.load(new Uint8Array(fs.readFileSync(blocksPath))), true, 'BLOCKS.BSA must load');

  // 1. 4-climate restyleSet texture archive verification (0 / 100 / 300 / 400) for ALL Wave 2 + Wave 3 sets
  const restyleSets = new Set(FRONTIER_STRONGHOLD_DESCRIPTORS.map((d) => d.restyleSet));
  for (const rs of [19, 22, 23, 24, 25, 37, 40, 63]) {
    assert.equal(restyleSets.has(rs), true, `expected restyleSet ${rs} in combined stronghold+centerpiece catalog`);
  }
  for (const rs of restyleSets) {
    for (const climateOffset of [0, 100, 300, 400]) {
      const archNum = climateOffset + /** @type {number} */ (rs);
      const fname = texName(archNum);
      const fpath = resolveArenaFile(fname);
      assert.ok(fpath, `missing ARENA2 texture archive ${fname} for restyleSet ${rs}`);
      const tf = new TextureFile();
      assert.equal(tf.load(new Uint8Array(fs.readFileSync(fpath)), fname), true, `failed to parse ${fname}`);
      assert.ok(tf.recordCount > 0, `${fname} has 0 texture records`);
    }
  }

  // 2. Full per-model honest-3D audit + combined geometry-hash dedup + 2-layer BFS + ground doors across ALL 60 structures
  const cpuCache = new Map();
  const honestCache = new Map();
  const dummyTexSize = () => ({ width: 64, height: 64 });
  const getCpuMesh = (modelId) => {
    if (cpuCache.has(modelId)) return cpuCache.get(modelId);
    const rec = arch3d.getRecordIndex(modelId);
    if (rec < 0) {
      cpuCache.set(modelId, null);
      return null;
    }
    const mesh = arch3d.getMesh(rec);
    const cpu = mesh.totalVertices > 0 ? dfMeshToModel(mesh, dummyTexSize) : null;
    cpuCache.set(modelId, cpu);
    return cpu;
  };

  /** @type {Map<string, string>} */
  const geomHashes = new Map();
  const multiElevExpected = new Set(['CASTAA33', 'CASTAA27', 'PALAAA00', 'PALAAA01', 'PALAAA02']);
  let tallMageTowers = 0;

  for (const desc of FRONTIER_STRONGHOLD_DESCRIPTORS) {
    const dfBlock = blocks.getBlockByName(desc.blockName);
    assert.ok(dfBlock, `${desc.blockName} missing from BLOCKS.BSA`);
    const isCp = desc.backend === 'centerpiece';
    if (isCp) {
      const subIdx = /** @type {number} */ (desc.subRecordIndex);
      assert.ok(
        Number.isInteger(subIdx) && subIdx >= 0 && subIdx < (dfBlock.rmbBlock?.subRecords?.length ?? 0),
        `${desc.id} subRecordIndex=${subIdx} out of bounds for ${desc.blockName}`,
      );
    }

    const data = isCp
      ? buildFrontierCenterpieceData(dfBlock, getCpuMesh, 1337, desc)
      : buildFrontierRmbData(dfBlock, getCpuMesh, 1337, desc);
    assert.ok(data.models.length > 0, `${desc.id} emitted 0 models`);
    assert.ok(data.lights.length <= FRONTIER_RMB_MAX_LIGHTS, `${desc.id} lights=${data.lights.length} > ${FRONTIER_RMB_MAX_LIGHTS}`);

    // Curated silhouette checks: tall MAGE towers & true multi-story MANR manors
    const heightM = data.bounds.maxY - data.bounds.minY;
    if (desc.family === 'MAGE' && heightM >= 12.5) tallMageTowers++;
    if (desc.family === 'MANR') {
      const spanX = data.bounds.maxX - data.bounds.minX;
      const spanZ = data.bounds.maxZ - data.bounds.minZ;
      let hiMinX = Infinity, hiMaxX = -Infinity, hiMinZ = Infinity, hiMaxZ = -Infinity;
      for (const m of data.models) {
        const p = m.cpu.positions;
        const M = m.matrix;
        for (let k = 0; k < p.length; k += 3) {
          const x = M[0] * p[k] + M[4] * p[k + 1] + M[8] * p[k + 2] + M[12];
          const y = M[1] * p[k] + M[5] * p[k + 1] + M[9] * p[k + 2] + M[13];
          const z = M[2] * p[k] + M[6] * p[k + 1] + M[10] * p[k + 2] + M[14];
          if (y >= 5.5 && y <= 7.0) {
            if (x < hiMinX) hiMinX = x;
            if (x > hiMaxX) hiMaxX = x;
            if (z < hiMinZ) hiMinZ = z;
            if (z > hiMaxZ) hiMaxZ = z;
          }
        }
      }
      assert.ok(
        Number.isFinite(hiMinX) && (hiMaxX - hiMinX) >= spanX * 0.55 && (hiMaxZ - hiMinZ) >= spanZ * 0.55,
        `${desc.id} MANR centerpiece must be true multi-story (full footprint at y=5.5..7.0m)`,
      );
    }

    // Combined Wave 2 + Wave 3 geometry-hash duplicate detection (catches CARN vs CAST & duplicate buildings)
    const sig = data.models
      .map((m) => `${m.modelIdNum}@${m.matrix[12].toFixed(1)},${m.matrix[13].toFixed(1)},${m.matrix[14].toFixed(1)}`)
      .sort()
      .join('|');
    assert.equal(geomHashes.has(sig), false, `${desc.id} duplicates geometry of ${geomHashes.get(sig)}`);
    geomHashes.set(sig, desc.id);

    // Every non-blacklisted model passes full per-face honest-3D audit, and centerpieces emit 0 #41901/#41902 wall signs
    for (const m of data.models) {
      assert.equal(isBlacklistedFrontierModel(m.modelIdNum), false, `${desc.id} emitted blacklisted model #${m.modelIdNum}`);
      if (isCp) {
        assert.equal(FRONTIER_CENTERPIECE_SIGN_MODELS.has(m.modelIdNum), false, `${desc.id} leaked wall sign #${m.modelIdNum}`);
      }
      let audit = honestCache.get(m.modelIdNum);
      if (!audit) {
        audit = auditModelHonest3D(m.cpu.positions, m.cpu.indices);
        honestCache.set(m.modelIdNum, audit);
      }
      assert.equal(audit.unbackedPct, 0, `${desc.id} model #${m.modelIdNum} unbackedPct=${audit.unbackedPct}`);
      assert.equal(audit.openVertEdges, 0, `${desc.id} model #${m.modelIdNum} openVertEdges=${audit.openVertEdges}`);
    }

    // Compact footprint span (<= 58m RMB, <= 40m centerpiece) and descriptor tile width/height covers geometry
    const maxSpan = isCp ? FRONTIER_CENTERPIECE_MAX_SPAN_M : FRONTIER_RMB_MAX_SPAN_M;
    const spanX = data.bounds.maxX - data.bounds.minX;
    const spanZ = data.bounds.maxZ - data.bounds.minZ;
    assert.ok(spanX <= maxSpan + 0.05, `${desc.id} spanX=${spanX.toFixed(2)}m > ${maxSpan}m`);
    assert.ok(spanZ <= maxSpan + 0.05, `${desc.id} spanZ=${spanZ.toFixed(2)}m > ${maxSpan}m`);
    assert.ok((desc.width ?? 0) * 6.4 >= spanX, `${desc.id} width=${desc.width} tiles does not cover spanX=${spanX.toFixed(2)}m`);
    assert.ok((desc.height ?? 0) * 6.4 >= spanZ, `${desc.id} height=${desc.height} tiles does not cover spanZ=${spanZ.toFixed(2)}m`);

    // Valid ground-level primary door (y < 3.5m) + outward clearance at +2.4m (no wall-trap normal inversion)
    assert.ok(data.primaryDoor, `${desc.id} missing ground-level primary door`);
    assert.ok(data.primaryDoor.pos[1] < 3.5, `${desc.id} primaryDoor y=${data.primaryDoor.pos[1]} >= 3.5m`);

    // Build transformed world triangles once per structure to verify door outward parity, strongbox wall clearance, and Layer 1 perches
    const worldTris = [];
    for (const m of data.models) {
      const p = m.cpu.positions;
      const ind = m.cpu.indices;
      const M = m.matrix;
      const vCount = (p.length / 3) | 0;
      const wx = new Float32Array(vCount);
      const wy = new Float32Array(vCount);
      const wz = new Float32Array(vCount);
      for (let v = 0; v < vCount; v++) {
        const lx = p[v * 3], ly = p[v * 3 + 1], lz = p[v * 3 + 2];
        wx[v] = M[0] * lx + M[4] * ly + M[8] * lz + M[12];
        wy[v] = M[1] * lx + M[5] * ly + M[9] * lz + M[13];
        wz[v] = M[2] * lx + M[6] * ly + M[10] * lz + M[14];
      }
      const triCount = (ind.length / 3) | 0;
      for (let t = 0; t < triCount; t++) {
        const i0 = ind[t * 3], i1 = ind[t * 3 + 1], i2 = ind[t * 3 + 2];
        const ax = wx[i0], ay = wy[i0], az = wz[i0];
        const bx = wx[i1], by = wy[i1], bz = wz[i1];
        const cx = wx[i2], cy = wy[i2], cz = wz[i2];
        const ux = bx - ax, uy = by - ay, uz = bz - az;
        const vx = cx - ax, vy = cy - ay, vz = cz - az;
        const nx = uy * vz - uz * vy, nyRaw = uz * vx - ux * vz, nz = ux * vy - uy * vx;
        const len = Math.hypot(nx, nyRaw, nz);
        if (len < 1e-6) continue;
        worldTris.push({
          ax, ay, az, bx, by, bz, cx, cy, cz,
          x0: Math.min(ax, bx, cx), x1: Math.max(ax, bx, cx),
          y0: Math.min(ay, by, cy), y1: Math.max(ay, by, cy),
          z0: Math.min(az, bz, cz), z1: Math.max(az, bz, cz),
          ny: nyRaw / len,
        });
      }
    }

    const rayHitTri = (ox, oy, oz, dx, dz, tr, maxT) => {
      if (tr.y1 < oy || tr.y0 > oy) return -1;
      const e1x = tr.bx - tr.ax, e1y = tr.by - tr.ay, e1z = tr.bz - tr.az;
      const e2x = tr.cx - tr.ax, e2y = tr.cy - tr.ay, e2z = tr.cz - tr.az;
      const hx = -dz * e2y, hy = dz * e2x - dx * e2z, hz = dx * e2y;
      const det = e1x * hx + e1y * hy + e1z * hz;
      if (Math.abs(det) < 1e-7) return -1;
      const inv = 1 / det;
      const sx = ox - tr.ax, sy = oy - tr.ay, sz = oz - tr.az;
      const u = inv * (sx * hx + sy * hy + sz * hz);
      if (u < -1e-3 || u > 1 + 1e-3) return -1;
      const qx = sy * e1z - sz * e1y, qy = sz * e1x - sx * e1z, qz = sx * e1y - sy * e1x;
      const v = inv * (dx * qx + dz * qz);
      if (v < -1e-3 || u + v > 1 + 1e-3) return -1;
      const tHit = inv * (e2x * qx + e2y * qy + e2z * qz);
      return tHit > 0.015 && tHit <= maxT ? tHit : -1;
    };

    const distSqSeg2D = (px, pz, ax, az, bx, bz) => {
      const dx = bx - ax, dz = bz - az;
      const l2 = dx * dx + dz * dz;
      if (l2 < 1e-8) return (px - ax) * (px - ax) + (pz - az) * (pz - az);
      let s = ((px - ax) * dx + (pz - az) * dz) / l2;
      if (s < 0) s = 0;
      else if (s > 1) s = 1;
      const qx = ax + s * dx, qz = az + s * dz;
      return (px - qx) * (px - qx) + (pz - qz) * (pz - qz);
    };

    const ptInTriXZ = (px, pz, tr) => {
      const d1 = (px - tr.bx) * (tr.az - tr.bz) - (tr.ax - tr.bx) * (pz - tr.bz);
      const d2 = (px - tr.cx) * (tr.bz - tr.cz) - (tr.bx - tr.cx) * (pz - tr.cz);
      const d3 = (px - tr.ax) * (tr.cz - tr.az) - (tr.cx - tr.ax) * (pz - tr.az);
      return !((d1 < 0 || d2 < 0 || d3 < 0) && (d1 > 0 || d2 > 0 || d3 > 0));
    };

    // (a) Primary door outward-clear check: stepping +2.4m along primaryDoor.normal must not be trapped inside solid masonry (even ray-parity) or cross a wall right behind the door
    {
      const pd = data.primaryDoor;
      const nLen = Math.hypot(pd.normal[0], pd.normal[2]) || 1;
      const dnx = pd.normal[0] / nLen;
      const dnz = pd.normal[2] / nLen;
      const ex = pd.pos[0] + dnx * 2.4;
      const ez = pd.pos[2] + dnz * 2.4;
      const ey = Math.max(0.9, pd.pos[1]);
      // Cast 3 slightly jittered horizontal rays to infinity; majority must have even intersection count (outside closed shell)
      const probeDirs = [[0.9701425, 0.2425356], [-0.4472136, 0.8944272], [-0.624695, -0.7808688]];
      let outsideVotes = 0;
      for (const [rdx, rdz] of probeDirs) {
        /** @type {number[]} */
        const hits = [];
        for (let i = 0; i < worldTris.length; i++) {
          const th = rayHitTri(ex, ey, ez, rdx, rdz, worldTris[i], 200);
          if (th > 0 && !hits.some((h) => Math.abs(h - th) < 0.03)) hits.push(th);
        }
        if ((hits.length & 1) === 0) outsideVotes++;
      }
      assert.ok(outsideVotes >= 2, `${desc.id} primaryDoor +2.4m exit (${ex.toFixed(2)},${ey.toFixed(2)},${ez.toFixed(2)}) is trapped inside masonry (outsideVotes=${outsideVotes}/3)`);
    }

    // (b) Strongbox wall clearance >= 0.85m across all 60/60 structures
    {
      const sb = data.layout.strongboxSpot;
      assert.ok(sb, `${desc.id} missing strongboxSpot`);
      let minWallD2 = Infinity;
      for (let i = 0; i < worldTris.length; i++) {
        const tr = worldTris[i];
        if (tr.y1 < 0.15 || tr.y0 > 1.3) continue;
        if (Math.abs(tr.ny) > 0.85 && tr.y1 < 0.45) continue;
        if (sb.x < tr.x0 - 1.0 || sb.x > tr.x1 + 1.0 || sb.z < tr.z0 - 1.0 || sb.z > tr.z1 + 1.0) continue;
        if (ptInTriXZ(sb.x, sb.z, tr)) { minWallD2 = 0; break; }
        const d2 = Math.min(
          distSqSeg2D(sb.x, sb.z, tr.ax, tr.az, tr.bx, tr.bz),
          distSqSeg2D(sb.x, sb.z, tr.bx, tr.bz, tr.cx, tr.cz),
          distSqSeg2D(sb.x, sb.z, tr.cx, tr.cz, tr.ax, tr.az),
        );
        if (d2 < minWallD2) minWallD2 = d2;
      }
      const minWallDist = Math.sqrt(minWallD2);
      assert.ok(minWallDist >= 0.85 - 1e-6, `${desc.id} strongbox wall clearance=${minWallDist.toFixed(3)}m < 0.85m`);
    }

    // Layer 0 ground BFS covers max Layer 0 garrison with finite coordinates
    const maxL0 = isCp ? 12 : desc.family === 'RUIN' ? 9 : 14;
    assert.ok(
      data.layout.groundSpots.length >= maxL0,
      `${desc.id} groundSpots=${data.layout.groundSpots.length} < maxL0=${maxL0}`,
    );
    for (const spot of data.layout.groundSpots) {
      assert.equal(Number.isFinite(spot.x) && Number.isFinite(spot.y) && Number.isFinite(spot.z), true);
    }

    // Layer 1 battlement perches in [2.0, 13.0] on multi-elevation strongholds + zero walled-pit traps & >= 0.50m masonry clearance
    if (multiElevExpected.has(desc.id)) {
      assert.ok(data.layout.perches.length > 0, `${desc.id} expected Layer 1 battlement perches`);
    }
    const S2 = Math.SQRT1_2;
    const perchDirs = [[1, 0], [S2, S2], [0, 1], [-S2, S2], [-1, 0], [-S2, -S2], [0, -1], [S2, -S2]];
    for (const perch of data.layout.perches) {
      assert.ok(perch.y >= 2.0 && perch.y <= 13.0, `${desc.id} perch y=${perch.y} outside [2.0, 13.0]`);
      // (c1) Zero masonry embedding within 0.50m in torso band [perch.y + 0.3, perch.y + 2.0]
      for (let i = 0; i < worldTris.length; i++) {
        const tr = worldTris[i];
        if (tr.y1 < perch.y + 0.3 || tr.y0 > perch.y + 2.0) continue;
        if (Math.abs(tr.ny) >= 0.3) continue;
        if (perch.x < tr.x0 - 0.5 || perch.x > tr.x1 + 0.5 || perch.z < tr.z0 - 0.5 || perch.z > tr.z1 + 0.5) continue;
        const dSq = Math.min(
          distSqSeg2D(perch.x, perch.z, tr.ax, tr.az, tr.bx, tr.bz),
          distSqSeg2D(perch.x, perch.z, tr.bx, tr.bz, tr.cx, tr.cz),
          distSqSeg2D(perch.x, perch.z, tr.cx, tr.cz, tr.ax, tr.az),
        );
        assert.ok(dSq >= 0.25 - 1e-6, `${desc.id} perch (${perch.x},${perch.y},${perch.z}) embedded ${Math.sqrt(dSq).toFixed(3)}m < 0.50m from wall`);
      }
      // (c2) Zero walled parapet pit traps: >= 2 of 8 eye-height (+1.4m) horizontal rays clear to 12.0m
      const ey = perch.y + 1.4;
      let clearRays = 0;
      for (const [rdx, rdz] of perchDirs) {
        let blockedRay = false;
        for (let i = 0; i < worldTris.length; i++) {
          if (rayHitTri(perch.x, ey, perch.z, rdx, rdz, worldTris[i], 12.0) > 0) {
            blockedRay = true;
            break;
          }
        }
        if (!blockedRay) clearRays++;
      }
      assert.ok(clearRays >= 2, `${desc.id} perch (${perch.x},${perch.y},${perch.z}) trapped in parapet pit (clearRays=${clearRays}/8)`);
    }

    // Garrison invariants across 3 seeds: 0 melee/Commander on Layer 1; Commander strictly Layer 0 inner
    for (const seed of [101, 202, 303]) {
      const garrison = isCp
        ? buildCenterpieceGarrison(desc, data.layout, seed)
        : buildStrongholdGarrison(desc, data.layout, seed);
      const minG = isCp ? 8 : desc.family === 'RUIN' ? 6 : 10;
      const maxG = isCp ? 12 : desc.family === 'RUIN' ? 9 : 14;
      assert.ok(garrison.length >= minG && garrison.length <= maxG, `${desc.id} garrison=${garrison.length}`);
      let commanders = 0;
      for (const g of garrison) {
        if (g.layer === 1) {
          assert.equal(FRONTIER_LAYER1_RANGED_SET.has(g.mobileType), true, `${desc.id} Layer 1 non-ranged type ${g.mobileType}`);
          assert.equal(g.isCommander, false, `${desc.id} Commander must never be on Layer 1`);
          assert.equal(g.stage, 'outer', `${desc.id} Layer 1 sniper must wake in outer stage`);
        }
        if (g.isCommander) {
          commanders++;
          assert.equal(g.layer, 0, `${desc.id} Commander must be on Layer 0`);
          assert.equal(g.stage, 'inner', `${desc.id} Commander must wake in inner stage`);
        }
      }
      assert.equal(commanders, 1, `${desc.id} must have exactly 1 Commander`);
    }
  }
  assert.ok(tallMageTowers >= 4, `expected >= 4 tall MAGE towers (H >= 12.5m), got ${tallMageTowers}`);
});

test('Frontier Wave 2 Pre-Flight: frontierHost staged wake, Layer 1 surfaceHit seam, doors, canonical strongbox loot & reset', async () => {
  const sh = {
    siteKey: '1220,820:CASTAA33',
    px: 1220,
    py: 820,
    blockName: 'CASTAA33.RMB',
    family: 'CAST',
    name: 'Rampart Stronghold',
    restyleSet: 24,
    interiorType: 'cast_keep',
    center: [300, 10, 300],
    baseY: 10,
    seed: 999,
    climateBase: 231,
    regionIndex: 62,
    primaryDoor: {
      pos: [300, 11.2, 316],
      normal: [0, 0, 1],
      yaw: 0,
      aabb: { min: [299, 10, 315], max: [301, 13, 317] },
    },
    barredDoors: [
      { pos: [316, 11.2, 300], normal: [1, 0, 0], yaw: Math.PI / 2, aabb: { min: [315, 10, 299], max: [317, 13, 301] } },
    ],
    strongbox: {
      pos: [304, 10, 318],
      yaw: 0,
      lockValue: 14,
      seed: 12345,
      aabb: { min: [303.3, 10, 317.3], max: [304.7, 11.1, 318.7] },
    },
    garrison: [
      { id: 'CASTAA33:L1:0', x: 300, y: 16.5, z: 305, yaw: 0, layer: 1, stage: 'outer', mobileType: 131, isCommander: false, role: 'sniper' },
      { id: 'CASTAA33:L0:0', x: 300, y: 10, z: 314, yaw: 0, layer: 0, stage: 'outer', mobileType: 135, isCommander: false, role: 'patrol' },
      { id: 'CASTAA33:L0:cmd', x: 300, y: 10, z: 302, yaw: 0, layer: 0, stage: 'inner', mobileType: 136, isCommander: true, role: 'commander' },
    ],
  };

  const built = new Map([['1220,820', { px: 1220, py: 820, frontierStronghold: sh }]]);
  const spawned = [];
  let heightAtCallsForLayer1 = 0;
  let surfaceHitCallsForLayer1 = 0;
  let entered = null;
  const said = [];
  let barredPlayed = 0;
  let lootOpened = null;

  const host = createFrontierHost({
    built: () => built,
    pixelTranslation: () => [0, 0, 0],
    heightAt: (wx, wz) => {
      if (wx === 300 && wz === 305) heightAtCallsForLayer1++;
      return 10;
    },
    surfaceHit: (origin) => {
      if (origin[0] === 300 && origin[2] === 305 && origin[1] > 16) surfaceHitCallsForLayer1++;
      return { dist: 0.5 };
    },
    enterMiniDungeon: (site, opts) => { entered = { site, opts }; },
    playBarredSound: () => { barredPlayed++; },
    say: (msg) => { said.push(msg); },
    openLootList: (items) => { lootOpened = items; },
    spawnFoe: async (mobileType, pos, opts) => {
      const f = { mobileType, pos, opts, dead: false, ai: { feet: new Float32Array(pos) }, entity: {} };
      spawned.push(f);
      return f;
    },
  });

  // Outer stage wake at 70m: spawns Layer 1 sniper + outer patrol, NOT inner Commander
  host.tick([300, 10, 370], false);
  await Promise.resolve();
  await Promise.resolve();
  assert.equal(spawned.length, 2, 'outer wake should spawn outer + Layer 1 only');
  assert.equal(heightAtCallsForLayer1, 0, 'Layer 1 battlement spawn must NEVER call heightAt');
  assert.equal(surfaceHitCallsForLayer1, 1, 'Layer 1 battlement spawn must use surfaceHit');

  // Inner stage wake at 30m: spawns Commander with eliteFoe: true
  host.tick([300, 10, 330], false);
  await Promise.resolve();
  await Promise.resolve();
  assert.equal(spawned.length, 3);
  assert.equal(spawned[2].opts.eliteFoe, true, 'Stronghold Commander must spawn as eliteFoe');

  // Primary door enters synthetic interior with valid Blueprint v1 AND finite exit coords (no NaN AudioParam crash)
  assert.equal(host.tryActivate('frontierDoor:1220,820:CASTAA33:primary'), true);
  assert.ok(entered?.site && entered?.opts?.bp);
  assert.equal(validateMiniDungeonBlueprint(entered.opts.bp).ok, true);
  assert.equal(entered.site.isFrontier, true);
  assert.equal(Number.isFinite(entered.site.px), true);
  assert.equal(Number.isFinite(entered.site.py), true);
  assert.equal(Number.isFinite(entered.site.lx), true);
  assert.equal(Number.isFinite(entered.site.ly), true);
  assert.equal(Number.isFinite(entered.site.lz), true);
  assert.equal(Number.isFinite(entered.site.yaw), true);
  assert.equal(Array.isArray(entered.site.exitWorldPos) && entered.site.exitWorldPos.length === 3 && entered.site.exitWorldPos.every(Number.isFinite), true);

  // Zero garrison infighting: all spawned stronghold foes share identical campId across mixed teams
  const expectedCamp = 'frontier:1220,820:CASTAA33';
  for (const f of spawned) {
    assert.equal(f.campId, expectedCamp);
    assert.equal(f.entity.campId, expectedCamp);
  }
  const fA = {
    dead: false,
    campId: spawned[0].campId,
    ai: { feet: new Float32Array([300, 10, 314]), isHostile: true, yaw: 0, collider: { raycast: () => null } },
    entity: { campId: spawned[0].entity.campId, team: 'Criminals', mobileTeam: 'Criminals' },
  };
  const fB = {
    dead: false,
    campId: spawned[1].campId,
    ai: { feet: new Float32Array([302, 10, 314]), isHostile: true, yaw: 0, collider: { raycast: () => null } },
    entity: { campId: spawned[1].entity.campId, team: 'Undead', mobileTeam: 'Undead' },
  };
  const pickAB = getTargets(fA, [fB], [320, 10, 314], { infighting: true });
  assert.notEqual(pickAB.target, fB, 'stronghold garrison campmates must never target each other');

  // Barred door plays rattle + shows barred message
  assert.equal(host.tryActivate('frontierDoor:1220,820:CASTAA33:barred:0'), true);
  assert.equal(barredPlayed, 1);
  assert.equal(said.length, 1);

  // Exterior strongbox yields canonical item-factory items
  assert.equal(host.tryActivate('frontierBox:1220,820:CASTAA33'), true);
  assert.ok(Array.isArray(lootOpened) && lootOpened.length > 0);
  for (const item of lootOpened) {
    assert.ok(item.uid != null, 'strongbox item missing canonical uid');
    assert.equal(Number.isFinite(item.value), true);
    assert.equal(Number.isFinite(item.weightInKg), true);
    assert.equal(Number.isFinite(item.currentCondition), true);
  }

  // QuickLoad reset clears all stronghold stages, strongbox, and interior caches
  assert.ok(host.strongholdStats().strongholdStages > 0);
  assert.equal(host.strongholdStats().strongboxes, 1);
  assert.equal(host.strongholdStats().interiors, 1);
  host.reset();
  assert.deepEqual(host.strongholdStats(), { strongholdStages: 0, strongboxes: 0, interiors: 0 });
});

test('Frontier Wave 3 Pre-Flight: Waystation Traveler peddler trade interaction & friendly hover labels', () => {
  assert.equal(frontierPeacefulLabel({ isTraveler: true, role: 'traveler' }), 'Waystation Traveler');
  assert.equal(frontierPeacefulLabel({ role: 'watchman' }), 'Roadside Watchman');
  assert.equal(frontierPeacefulLabel({ role: 'ranger' }), 'Frontier Ranger');
  assert.equal(frontierPeacefulLabel({ role: 'pilgrim' }), 'Shrine Pilgrim');

  let talked = null;
  const host = createFrontierHost({
    built: () => new Map(),
    pixelTranslation: () => [0, 0, 0],
    spawnFoe: async () => null,
    openTravelerTalk: (foe) => {
      talked = foe;
      return true;
    },
  });

  const traveler = {
    dead: false,
    allied: true,
    _frontierMeta: { isTraveler: true, role: 'traveler' },
    ai: { feet: new Float32Array([10, 0, 10]) },
  };
  const watchman = {
    dead: false,
    allied: true,
    _frontierMeta: { isTraveler: false, role: 'watchman' },
    ai: { feet: new Float32Array([10, 0, 10]) },
  };
  const hostileTraveler = { ...traveler, allied: false };

  assert.equal(isFrontierTraveler(traveler), true);
  assert.equal(isFrontierTraveler(watchman), false);
  assert.equal(isFrontierTraveler(hostileTraveler), false);

  // Non-traveler peaceful Frontier post NPCs consume click (never fall through to Parley)
  assert.equal(host.interactPeacefulFoe(watchman, { distance: 2 }), true);
  // Frontier roadside post NPCs are never eligible for Parley as "pacified enemies"
  const fullWatch = {
    dead: false,
    allied: true,
    _frontierMeta: { isTraveler: false, role: 'watchman' },
    ai: { isHostile: false, feet: new Float32Array([10, 0, 10]) },
    entity: { team: 'PlayerAlly', mobileTeam: 'PlayerAlly', pacifyImmune: true },
  };
  const fullTrav = {
    dead: false,
    allied: true,
    _frontierMeta: { isTraveler: true, role: 'traveler' },
    ai: { isHostile: false, feet: new Float32Array([12, 0, 10]) },
    entity: { team: 'PlayerAlly', mobileTeam: 'PlayerAlly', pacifyImmune: true },
  };
  assert.equal(canParleyInteract(fullWatch), false, 'Watchman must not be parley-eligible');
  assert.equal(canParleyInteract(fullTrav), false, 'Traveler must not be parley-eligible');

  let tooFarMsg = null;
  assert.equal(host.interactPeacefulFoe(traveler, { distance: 20, midScreen: (m) => { tooFarMsg = m; } }), true, 'too-far click is consumed cleanly');
  assert.ok(tooFarMsg, 'out-of-range traveler click notifies midScreen');
  assert.equal(talked, null, 'out-of-range click must not open merchant dialog');
  assert.equal(host.interactPeacefulFoe(traveler, { distance: 2 }), true);
  assert.equal(talked, traveler);
});

test('Frontier Roadside Post Wanted Alert: Watchman shares campId with Traveler and immediately targets player', async () => {
  const built = new Map([
    [
      '100,200',
      {
        px: 100,
        py: 200,
        centerHeight: 10,
        frontierSite: { key: '100,200:DFF_WOD_Waystation_01', name: 'DFF_WOD_Waystation_01', rect: { x: 40, y: 40, width: 4, height: 4 } },
        frontierPopulation: [
          { mobileType: 136, localX: 10, localY: 0, localZ: 10, yawRad: 0, gender: 'male', crimeOnAssault: true, wantedRangeM: 25, role: 'watchman', isTraveler: false },
          { mobileType: 129, localX: 12, localY: 0, localZ: 10, yawRad: 0, gender: 'female', crimeOnAssault: true, wantedRangeM: 25, role: 'traveler', isTraveler: true },
        ],
      },
    ],
  ]);
  const spawned = [];
  const host = createFrontierHost({
    built: () => built,
    pixelTranslation: () => [0, 0, 0],
    heightAt: () => 10,
    isPlayerWantedInRegion: () => true,
    spawnFoe: async (mobileType, pos) => {
      const f = {
        mobileType,
        dead: false,
        allied: true,
        ai: {
          feet: new Float32Array(pos),
          isHostile: false,
          target: null,
          detected: false,
          inSight: false,
          yaw: 0,
          collider: { raycast: () => null },
          makeEnemyHostileToAttacker(attacker) {
            this.target = attacker;
            if (attacker?.isPlayer) this.isHostile = true;
          },
        },
        entity: { team: 'PlayerAlly', mobileTeam: 'PlayerAlly' },
      };
      spawned.push(f);
      return f;
    },
  });

  host.tick([266, 10, 266], false);
  await Promise.resolve();
  await Promise.resolve();
  assert.equal(spawned.length, 2);
  const [watch, trav] = spawned;
  assert.equal(watch.campId, 'frontier-post:100,200:DFF_WOD_Waystation_01');
  assert.equal(trav.campId, watch.campId, 'Watchman and Traveler must share post campId');
  assert.equal(watch.entity.pacifyImmune, true);
  assert.equal(trav.entity.pacifyImmune, true);

  // Trigger wanted alert within 25m
  host.tick([266, 10, 268], false);
  assert.equal(watch.allied, false);
  assert.equal(watch.entity.team, 'CityWatch');
  assert.equal(watch.ai.isHostile, true);
  assert.equal(watch.ai.target, PLAYER_TARGET, 'alerted Watchman must immediately target PLAYER_TARGET');
  assert.equal(trav.allied, true, 'Traveler remains peaceful');

  const picked = getTargets(watch, [trav], [266, 10, 268], { infighting: true });
  assert.equal(picked.target, PLAYER_TARGET, 'alerted Watchman must target player, never post Traveler');
});

test('Frontier Bug-Hunt Regressions: Sumurset MAGE affinity, frontierHost runtime contracts & worldModes/world.js structural parity', async () => {
  // 1. frontierPicker.js: Sumurset receives MAGE_PROVINCES affinity (> Valenwood baseline)
  ensureFrontierStrongholdsRegistered();
  ensureFrontierCenterpiecesRegistered();
  const countMageShare = (provinceKey) => {
    let strongholds = 0;
    let mages = 0;
    for (let i = 0; i < 3000; i++) {
      const px = 1100 + (i % 100);
      const py = 700 + Math.floor(i / 100);
      const tile = { mapPixelX: px, mapPixelY: py, hasLocation: false, worldHeight: 20, regionIndex: 66, climateIndex: 231 };
      const picks = pickFrontierSite(tile, { mode: 'dense', roadsideMode: 'populated', roads: null, provinceKey, riskTier: 2 });
      if (picks.length && (picks[0].backend === 'rmb' || picks[0].backend === 'centerpiece')) {
        strongholds++;
        if (picks[0].family === 'MAGE') mages++;
      }
    }
    return { strongholds, mages, share: strongholds > 0 ? mages / strongholds : 0 };
  };
  const sumurset = countMageShare('Sumurset');
  const valenwood = countMageShare('Valenwood');
  assert.ok(sumurset.strongholds >= 100 && valenwood.strongholds >= 100, 'expected >= 100 stronghold samples per province');
  assert.ok(
    sumurset.share > valenwood.share * 1.5,
    `Sumurset MAGE share (${(sumurset.share * 100).toFixed(1)}%) must significantly exceed Valenwood (${(valenwood.share * 100).toFixed(1)}%)`,
  );

  // 2. isFrontierTraveler rejects hostile travelers even when allied flag is stale
  assert.equal(isFrontierTraveler({ dead: false, allied: true, ai: { isHostile: true }, _frontierMeta: { isTraveler: true } }), false);
  assert.equal(isFrontierTraveler({ dead: false, allied: true, ai: { isHostile: false }, _frontierMeta: { isTraveler: true } }), true);

  // 3. frontierHost runtime: restoreInteriorSite, onBountyCleared, interactPeacefulFoe barks+reach, hoverContents+empty cue, collectPixel, alertSite normalization+playerFeet
  const sh = {
    siteKey: '1240,840:CASTAA33',
    px: 1240,
    py: 840,
    blockName: 'CASTAA33.RMB',
    family: 'CAST',
    name: 'Rampart Stronghold',
    restyleSet: 24,
    interiorType: 'cast_keep',
    center: [300, 10, 300],
    baseY: 10,
    seed: 777,
    climateBase: 231,
    regionIndex: 62,
    primaryDoor: {
      pos: [300, 11.2, 316],
      normal: [0, 0, 1],
      yaw: 0,
      aabb: { min: [299, 10, 315], max: [301, 13, 317] },
    },
    barredDoors: [],
    strongbox: {
      pos: [304, 10, 318],
      yaw: 0,
      lockValue: 16,
      seed: 54321,
      aabb: { min: [303.3, 10, 317.3], max: [304.7, 11.1, 318.7] },
    },
    garrison: [
      { id: 'CASTAA33:L0:0', x: 300, y: 10, z: 314, yaw: 0, layer: 0, stage: 'outer', mobileType: 135, isCommander: false, role: 'patrol' },
    ],
  };

  const postRect = { x: 40, y: 40, width: 4, height: 4 };
  const built = new Map([
    ['1240,840', {
      px: 1240,
      py: 840,
      centerHeight: 10,
      frontierSite: { key: '1240,840:DFF_WOD_Waystation_01', name: 'DFF_WOD_Waystation_01', rect: postRect },
      frontierPopulation: [
        { mobileType: 136, localX: 8, localY: 0, localZ: 8, yawRad: 0, gender: 'male', crimeOnAssault: true, wantedRangeM: 25, role: 'watchman', isTraveler: false },
        { mobileType: 136, localX: 12, localY: 0, localZ: 8, yawRad: 0, gender: 'male', crimeOnAssault: true, wantedRangeM: 25, role: 'ranger', isTraveler: false },
        { mobileType: 129, localX: 14, localY: 0, localZ: 8, yawRad: 0, gender: 'female', crimeOnAssault: true, wantedRangeM: 25, role: 'pilgrim', isTraveler: false },
      ],
      frontierStronghold: sh,
    }],
  ]);

  const spawned = [];
  const removed = [];
  const said = [];
  let pendingUnlock = null;
  let lastLoot = null;
  let wanted = false;
  const attackerFeetLog = [];

  const host = createFrontierHost({
    built: () => built,
    pixelTranslation: () => [0, 0, 0],
    heightAt: () => 10,
    isPlayerWantedInRegion: () => wanted,
    say: (msg) => said.push(msg),
    removeFoe: (f) => { f._gone = true; removed.push(f); },
    unlockContainer: (req) => { pendingUnlock = req; },
    openLootList: (items) => { lastLoot = items; },
    spawnFoe: async (mobileType, pos, opts) => {
      const f = {
        mobileType,
        dead: false,
        allied: !!opts.allied,
        entity: { team: opts.allied ? 'PlayerAlly' : 'Criminals', mobileTeam: opts.allied ? 'PlayerAlly' : 'Criminals' },
        ai: {
          feet: new Float32Array(pos),
          isHostile: !opts.allied,
          target: null,
          detected: false,
          inSight: false,
          makeEnemyHostileToAttacker(attacker, feet) {
            this.target = attacker;
            if (attacker?.isPlayer) this.isHostile = true;
            attackerFeetLog.push({ foe: f, feet });
          },
        },
      };
      spawned.push(f);
      return f;
    },
  });

  // Spawn peaceful post NPCs (Watchman, Ranger, Pilgrim) + stronghold outer garrison
  const postCx = (postRect.x + postRect.width * 0.5) * 6.4;
  const postCz = (postRect.y + postRect.height * 0.5) * 6.4;
  host.tick([postCx, 10, postCz + 20], false);
  await Promise.resolve();
  await Promise.resolve();
  assert.equal(spawned.length, 4, 'expected 3 peaceful NPCs + 1 outer stronghold foe');
  const [watchman, ranger, pilgrim, garrisonFoe] = spawned;

  // interactPeacefulFoe emits localized barks & enforces reach
  let midMsg = null;
  said.length = 0;
  assert.equal(host.interactPeacefulFoe(watchman, { distance: 25, midScreen: (m) => { midMsg = m; } }), true);
  assert.ok(midMsg, 'out-of-reach peaceful NPC must notify midScreen');
  assert.equal(said.length, 0, 'out-of-reach peaceful NPC must not emit bark');

  assert.equal(host.interactPeacefulFoe(watchman, { distance: 2 }), true);
  assert.equal(host.interactPeacefulFoe(ranger, { distance: 2 }), true);
  assert.equal(host.interactPeacefulFoe(pilgrim, { distance: 2 }), true);
  assert.equal(said.length, 3, 'Watchman, Ranger, and Pilgrim must each emit a bark');
  assert.equal(new Set(said).size, 3, 'each roadside role must have a distinct bark');

  // onBountyCleared calms wanted-alerted watchmen while keeping personally assaulted ones hostile
  wanted = true;
  host.tick([watchman.ai.feet[0] + 5, 10, watchman.ai.feet[2]], false);
  assert.equal(watchman.allied, false);
  assert.equal(ranger.allied, false);
  assert.equal(pilgrim.allied, true, 'Pilgrim must stay peaceful on wanted alert');
  // Simulate player personally assaulting the ranger
  ranger._frontierCrimeReported = true;
  wanted = false;
  host.onBountyCleared();
  assert.equal(watchman.allied, true, 'wanted-alerted Watchman must calm on bounty clear');
  assert.equal(watchman.entity.team, 'PlayerAlly');
  assert.equal(watchman.entity.mobileTeam, 'PlayerAlly');
  assert.equal(watchman.ai.isHostile, false);
  assert.equal(ranger.allied, false, 'personally assaulted Ranger must stay hostile on bounty clear');
  assert.equal(ranger.ai.isHostile, true);

  // alertSite normalizes team=mobileTeam='CityWatch' even on already-unallied members & forwards playerFeet
  ranger.entity.team = 'Criminals';
  ranger.entity.mobileTeam = 'Criminals';
  attackerFeetLog.length = 0;
  const assaultPos = new Float32Array([111, 12, 222]);
  host.alertSite('1240,840:DFF_WOD_Waystation_01', { notifyWanted: false, playerFeet: assaultPos });
  assert.equal(ranger.entity.team, 'CityWatch', 'already-unallied assaulted member team must normalize to CityWatch');
  assert.equal(ranger.entity.mobileTeam, 'CityWatch', 'already-unallied assaulted member mobileTeam must normalize to CityWatch');
  assert.equal(watchman.entity.team, 'CityWatch');
  assert.equal(watchman.entity.mobileTeam, 'CityWatch');
  const rangerLog = attackerFeetLog.find((e) => e.foe === ranger);
  const watchLog = attackerFeetLog.find((e) => e.foe === watchman);
  assert.deepEqual(rangerLog?.feet, [111, 12, 222], 'alertSite must forward playerFeet to already-unallied members');
  assert.deepEqual(watchLog?.feet, [111, 12, 222], 'alertSite must forward playerFeet to newly alerted members');

  // hoverContents(key) exposes items only when unlocked, and empty strongbox returns empty cue
  const boxKey = 'frontierBox:1240,840:CASTAA33';
  assert.equal(host.hoverContents(boxKey), null, 'hoverContents must be null before unlock');
  assert.equal(host.tryActivate(boxKey), true);
  assert.ok(pendingUnlock, 'locked strongbox must invoke unlockContainer');
  assert.equal(host.hoverContents(boxKey), null, 'hoverContents must remain null while locked');
  pendingUnlock.onUnlocked();
  assert.ok(Array.isArray(lastLoot) && lastLoot.length > 0, 'unlocking strongbox must open canonical items');
  assert.equal(host.hoverContents(boxKey), lastLoot, 'hoverContents must expose items once unlocked');
  // Empty the strongbox and verify hover + re-click empty cues
  lastLoot.length = 0;
  const emptyHover = host.hoverName(boxKey);
  assert.ok(emptyHover?.subs?.some((s) => /empty/i.test(s)), `empty strongbox hover must include Empty cue, got ${JSON.stringify(emptyHover)}`);
  said.length = 0;
  assert.equal(host.tryActivate(boxKey), true);
  assert.ok(said.some((s) => /empty/i.test(s)), 're-activating empty strongbox must emit empty cue');

  // restoreInteriorSite(md) reconstructs { site, blueprint } for frontier:* (both fallback & live)
  const fallbackRestored = host.restoreInteriorSite({
    instanceId: 'frontier:1300,900:MAGEAA00#0',
    isFrontier: true,
    siteKey: '1300,900:MAGEAA00#0',
    seed: 901,
    family: 'MAGE',
    name: 'Arcane Spire',
    restyleSet: 25,
    interiorType: 'mage_spire',
    px: 1300,
    py: 900,
    lx: 270,
    ly: 12,
    lz: 280,
    yaw: 1.25,
    exitWorldPos: [1000, 12, 2000],
    cleared: true,
  });
  assert.ok(fallbackRestored?.site && fallbackRestored?.blueprint, 'restoreInteriorSite must synthesize { site, blueprint } when pixel unloaded');
  assert.equal(fallbackRestored.site.isFrontier, true);
  assert.equal(fallbackRestored.site.id, 'frontier:1300,900:MAGEAA00#0');
  assert.deepEqual(fallbackRestored.site.exitWorldPos, [1000, 12, 2000]);
  assert.equal(fallbackRestored.site.cleared, true);
  assert.equal(fallbackRestored.site.foesAlive, 0);
  assert.equal(validateMiniDungeonBlueprint(fallbackRestored.blueprint).ok, true);

  const liveRestored = host.restoreInteriorSite({
    instanceId: 'frontier:1240,840:CASTAA33',
    isFrontier: true,
    siteKey: '1240,840:CASTAA33',
    px: 1240,
    py: 840,
  });
  assert.ok(liveRestored?.site && liveRestored?.blueprint);
  assert.equal(liveRestored.site.name, 'Rampart Stronghold');

  // collectPixel(key) removes live foes & prunes pixel sets
  removed.length = 0;
  host.collectPixel('1240,840');
  assert.equal(removed.includes(watchman), true, 'collectPixel must remove live peaceful watchman');
  assert.equal(removed.includes(ranger), true, 'collectPixel must remove live peaceful ranger');
  assert.equal(removed.includes(pilgrim), true, 'collectPixel must remove live peaceful pilgrim');
  assert.equal(removed.includes(garrisonFoe), true, 'collectPixel must remove live stronghold garrison foe');
  assert.deepEqual(host.stats(), { spawnedSites: 0, alertedPosts: 0, livePeaceful: 0 });
  assert.equal(host.strongholdStats().strongholdStages, 0);

  // 4. Structural parity checks on src/scenes/world.js and src/scenes/worldModes.js
  const worldSrc = fs.readFileSync(path.join(process.cwd(), 'src', 'scenes', 'world.js'), 'utf8');
  const worldModesSrc = fs.readFileSync(path.join(process.cwd(), 'src', 'scenes', 'worldModes.js'), 'utf8');

  const tvcIdx = worldSrc.indexOf('function travelViewCamps');
  assert.ok(tvcIdx >= 0, 'travelViewCamps missing in world.js');
  const tvcSlice = worldSrc.slice(tvcIdx, tvcIdx + 900);
  assert.match(tvcSlice, /f\.allied\s*\|\|\s*!foeHostile\(f\)/, 'travelViewCamps must skip allied/non-hostile foes');

  const idIdx = worldModesSrc.indexOf('function interiorIdentity');
  assert.ok(idIdx >= 0, 'interiorIdentity missing in worldModes.js');
  const idSlice = worldModesSrc.slice(idIdx, idIdx + 2800);
  assert.match(idSlice, /isFrontier:\s*true/, 'interiorIdentity must save isFrontier');
  assert.match(idSlice, /siteKey:/, 'interiorIdentity must save siteKey');
  assert.match(idSlice, /exitWorldPos:/, 'interiorIdentity must save exitWorldPos');

  assert.match(worldModesSrc, /mdCont\.opened\s*=\s*true/, 'worldModes.js must directly mark mdCont.opened = true');
  assert.match(worldModesSrc, /mdCont\.unlocked\s*=\s*true/, 'worldModes.js must directly mark mdCont.unlocked = true');
  assert.match(worldModesSrc, /if\s*\(interiorMiniDungeon\.site\?\.isFrontier\)\s*\{[\s\S]{0,250}s\.foesAlive\s*=\s*Math\.max\(0,\s*aliveCount\)[\s\S]{0,180}s\.cleared\s*=\s*true/, 'worldModes.js must update Frontier site.foesAlive and site.cleared');
});

test('Frontier follow-up regressions: watchman arrest flow, barred hover tag, spotted compass/overworld marks, and catalog balance', async () => {
  ensureFrontierStrongholdsRegistered();
  ensureFrontierCenterpiecesRegistered();

  // 1. Catalog curation: 8 ruined CASTAA* moved to RUIN (6 intact CAST, 18 RUIN, 4 PALA = 28 RMB + 32 centerpieces = 60)
  const movedIds = ['CASTAA10', 'CASTAA12', 'CASTAA13', 'CASTAA14', 'CASTAA17', 'CASTAA18', 'CASTAA19', 'CASTAA31'];
  for (const id of movedIds) {
    const desc = FRONTIER_STRONGHOLD_CATALOG.find((d) => d.id === id);
    assert.ok(desc, `missing ${id}`);
    assert.equal(desc.family, 'RUIN', `${id} must be classified as RUIN`);
    assert.ok(desc.restyleSet === 23 || desc.restyleSet === 25, `${id} should use RUIN restyleSet 23/25`);
  }
  assert.equal(FRONTIER_STRONGHOLD_CATALOG.filter((d) => d.family === 'CAST').length, 6);
  assert.equal(FRONTIER_STRONGHOLD_CATALOG.filter((d) => d.family === 'RUIN').length, 18);
  assert.equal(FRONTIER_STRONGHOLD_CATALOG.filter((d) => d.family === 'PALA').length, 4);
  assert.equal(FRONTIER_STRONGHOLD_CATALOG.length + FRONTIER_CENTERPIECE_CATALOG.length, 60);

  // 2. Nine identical K*GL00#* KNIGHT chapterhouses have weight 0.25 vs 1.0 for distinct halls/towers
  const glIds = [
    'KDRAGL00#6', 'KFLAGL00#0', 'KHAWGL00#0', 'KHORGL00#19', 'KOWLGL00#9',
    'KRAVGL00#0', 'KROSGL00#11', 'KSCAGL00#0', 'KWHEGL00#15',
  ];
  for (const id of glIds) {
    const desc = FRONTIER_CENTERPIECE_CATALOG.find((d) => d.id === id);
    assert.ok(desc, `missing ${id}`);
    assert.equal(desc.weight, 0.25, `${id} must have weight 0.25`);
  }
  for (const id of ['KSCAAL01#10', 'KRAVAL01#18', 'KWHEAL00#1']) {
    const desc = FRONTIER_CENTERPIECE_CATALOG.find((d) => d.id === id);
    assert.ok(desc, `missing ${id}`);
    assert.equal(desc.weight, 1.0, `${id} must keep weight 1.0`);
  }
  const knightCounts = new Map();
  for (let i = 0; i < 6000; i++) {
    const pick = pickFrontierSite(
      { mapPixelX: 200 + (i % 80), mapPixelY: 200 + Math.floor(i / 80), climateIndex: 230 },
      { mode: 'dense', provinceKey: 'HighRock', riskTier: 2, hasLocation: false, hasStockPick: false, hasLair: false },
    )[0];
    if (pick?.backend === 'centerpiece' && pick.family === 'KNIGHT') {
      const id = pick.prefabName;
      knightCounts.set(id, (knightCounts.get(id) ?? 0) + 1);
    }
  }
  const distinctAvg = ['KSCAAL01#10', 'KRAVAL01#18', 'KWHEAL00#1'].reduce((s, id) => s + (knightCounts.get(id) ?? 0), 0) / 3;
  const glAvg = glIds.reduce((s, id) => s + (knightCounts.get(id) ?? 0), 0) / glIds.length;
  assert.ok(distinctAvg > glAvg * 1.5, `distinct KNIGHT halls (${distinctAvg}) should out-pick 0.25-weighted K*GL00 (${glAvg})`);

  // 3. Barred door hover tag vs click sentence, spotted compass/overworld marks, and onWantedHalt
  let wantedHalts = 0;
  const said = [];
  let barredSoundPlayed = 0;
  const watchman = { dead: false, _gone: false, allied: true, entity: { team: 'PlayerAlly', mobileTeam: 'PlayerAlly' }, ai: { feet: [10, 0, 10], yaw: 0, isHostile: false } };
  const sh = {
    siteKey: '1250,850:CASTAA33',
    blockName: 'CASTAA33.RMB',
    family: 'CAST',
    name: 'Rampart Stronghold',
    regionIndex: 1,
    seed: 77,
    restyleSet: 24,
    interiorType: 'cast_keep',
    center: [50, 0, 50],
    primaryDoor: { pos: [50, 0, 50], normal: [0, 0, 1], yaw: 0, aabb: { min: [49, 0, 49], max: [51, 2.5, 51] } },
    barredDoors: [{ pos: [40, 0, 50], normal: [-1, 0, 0], yaw: 0, aabb: { min: [39, 0, 49], max: [41, 2.5, 51] } }],
    garrison: [],
    strongbox: null,
  };
  const built = new Map([
    ['1250,850', {
      px: 1250,
      py: 850,
      frontierSite: { key: 'post:1250,850', name: 'Watchtower', rect: { x: 2, y: 2, width: 4, height: 4 } },
      frontierPopulation: [{ mobileType: 128, dx: 0, dz: 0, role: 'watchman', isTraveler: false, wantedRangeM: 25, crimeOnAssault: true }],
      frontierStronghold: sh,
    }],
  ]);
  const host = createFrontierHost({
    built: () => built,
    pixelTranslation: () => [0, 0, 0],
    spawnFoe: async () => watchman,
    say: (msg) => said.push(msg),
    playBarredSound: () => { barredSoundPlayed++; },
    onWantedHalt: () => { wantedHalts++; },
    isPlayerWantedInRegion: () => false,
    enterMiniDungeon: () => {},
  });

  // Before spotting: no compass or overworld marks
  assert.equal(host.compassMarks([50, 0, 50]).length, 0);
  assert.equal(host.overworldMarks().length, 0);

  // Within 160m of stronghold & 90m of roadside post: spotted on tick -> compass & overworld emit active dungeon marks
  host.tick([26, 0, 40], false);
  await new Promise((r) => setImmediate(r));
  const cMarks = host.compassMarks([50, 0, 120]);
  assert.equal(cMarks.length, 1);
  assert.equal(cMarks[0].profession, 'minidungeon');
  const owMarks = host.overworldMarks();
  assert.equal(owMarks.length, 1);
  assert.equal(owMarks[0].kind, 'place dungeon');
  assert.equal(owMarks[0].label, 'Rampart Stronghold');

  // Barred door hover shows concise "Barred"; click emits full bolt sentence
  const barredHover = host.hoverName('frontierDoor:1250,850:CASTAA33:barred:0');
  assert.deepEqual(barredHover?.subs, ['Barred']);
  said.length = 0;
  assert.equal(host.tryActivate('frontierDoor:1250,850:CASTAA33:barred:0'), true);
  assert.equal(barredSoundPlayed, 1);
  assert.ok(said.some((s) => /heavy bolt/i.test(s)));

  // Cleared stronghold switches compass & overworld marks to cleared variant
  const restored = host.restoreInteriorSite({
    instanceId: `frontier:${sh.siteKey}`,
    isFrontier: true,
    siteKey: sh.siteKey,
    px: 1250,
    py: 850,
    cleared: true,
  });
  assert.equal(restored?.site?.cleared, true);
  assert.equal(host.compassMarks([50, 0, 120])[0].profession, 'minidungeon_cleared');
  assert.equal(host.overworldMarks()[0].kind, 'lair');
  assert.equal(host.overworldMarks()[0].sub, 'Cleared');

  // extraNodeCompassPoints merges both lists without losing either source
  const merged = extraNodeCompassPoints(
    [{ profession: 'minidungeon', at: [10, 0, 20], d: 15, reach: 100 }],
    cMarks,
  );
  assert.equal(merged?.length, 2);
  assert.equal(merged?.[0].mark, 'minidungeon');
  assert.equal(merged?.[1].mark, 'minidungeon_cleared');

  // onWantedHalt fires when notifyWanted flips a Watchman hostile
  assert.equal(host.alertSite('post:1250,850', { notifyWanted: true, playerFeet: [10, 0, 12] }), true);
  assert.equal(wantedHalts, 1);
  assert.equal(watchman.entity.team, 'CityWatch');

  // Structural check: exteriorFoes.js passes striker `f` and world.js routes CityWatch through arrestFlow.onGuardHit
  const extSrc = fs.readFileSync(path.join(process.cwd(), 'src', 'scenes', 'exteriorFoes.js'), 'utf8');
  const worldSrc = fs.readFileSync(path.join(process.cwd(), 'src', 'scenes', 'world.js'), 'utf8');
  assert.match(extSrc, /const landed = onPlayerHurt\?\.\(appliedDmg, wpn, f\)/);
  assert.match(worldSrc, /if \(striker\?\._frontierMeta && striker\.entity\?\.team === 'CityWatch'\)[\s\S]{0,400}arrestFlow\.onGuardHit/);
  assert.match(worldSrc, /onWantedHalt:\s*\(\)\s*=>/);
});

test('Frontier Variant A persistence: active-pixel snapshot/restore prevents double-spawns and collectPixel resets cleanly', async () => {
  let spawnCalls = 0;
  let activeInteriorId = null;
  let pendingUnlock = null;
  let lastLoot = null;
  const shActive = {
    siteKey: '1260,860:CASTAA33',
    blockName: 'CASTAA33.RMB',
    family: 'CAST',
    name: 'Rampart Stronghold',
    regionIndex: 1,
    seed: 101,
    restyleSet: 24,
    interiorType: 'cast_keep',
    center: [50, 0, 50],
    primaryDoor: { pos: [50, 0, 50], normal: [0, 0, 1], yaw: 0, aabb: { min: [49, 0, 49], max: [51, 2.5, 51] } },
    barredDoors: [],
    garrison: [
      { mobileType: 128, x: 52, y: 0, z: 52, yaw: 0, layer: 0, stage: 'outer', isCommander: false, role: 'guard' },
      { mobileType: 129, x: 48, y: 0, z: 48, yaw: 0, layer: 0, stage: 'inner', isCommander: true, role: 'commander' },
    ],
    strongbox: { pos: [54, 0, 54], yaw: 0, aabb: { min: [53, 0, 53], max: [55, 1.1, 55] }, seed: 202, lockValue: 14 },
  };
  const built = new Map([
    ['1260,860', {
      px: 1260,
      py: 860,
      frontierSite: { key: 'post:1260,860', name: 'Watchtower', rect: { x: 2, y: 2, width: 4, height: 4 } },
      frontierPopulation: [{ mobileType: 128, localX: 2, localZ: 2, role: 'watchman', isTraveler: false, wantedRangeM: 25, crimeOnAssault: true }],
      frontierStronghold: shActive,
    }],
  ]);

  const spawnedFoes = [];
  const host = createFrontierHost({
    built: () => built,
    pixelTranslation: () => [0, 0, 0],
    spawnFoe: async (mobileType) => {
      spawnCalls++;
      const f = {
        dead: false,
        _gone: false,
        mobileType,
        allied: true,
        entity: { team: 'PlayerAlly', mobileTeam: 'PlayerAlly' },
        ai: { feet: [30, 0, 30], yaw: 0, isHostile: false },
      };
      spawnedFoes.push(f);
      return f;
    },
    removeFoe: (f) => { f._gone = true; },
    unlockContainer: (arg) => { pendingUnlock = arg; },
    openLootList: (items) => { lastLoot = items; },
    isPlayerWantedInRegion: () => false,
    activeInteriorId: () => activeInteriorId,
    enterMiniDungeon: () => {},
  });

  // Empty world -> snapshotActive returns null (0 bytes overhead)
  assert.equal(host.snapshotActive(), null);

  // Spawn post + both stronghold stages, alert post, unlock & loot strongbox, spot stronghold, modify interior
  host.tick([50, 0, 50], false);
  await new Promise((r) => setImmediate(r));
  assert.equal(spawnCalls, 3, 'expected 1 peaceful watchman + 2 stronghold garrison foes');
  host.alertSite('post:1260,860', { notifyWanted: true, playerFeet: [40, 0, 40] });

  const boxKey = `frontierBox:${shActive.siteKey}`;
  assert.equal(host.tryActivate(boxKey), true);
  pendingUnlock.onUnlocked();
  assert.ok(Array.isArray(lastLoot) && lastLoot.length > 0);
  const takenCount = lastLoot.length;
  lastLoot.length = 0;

  const ent = host.restoreInteriorSite({
    instanceId: `frontier:${shActive.siteKey}`,
    isFrontier: true,
    siteKey: shActive.siteKey,
    px: 1260,
    py: 860,
  });
  ent.site.cleared = true;
  ent.site.foesAlive = 0;
  if (ent.site.containers?.[0]) {
    ent.site.containers[0].unlocked = true;
    ent.site.containers[0].opened = true;
  }

  // Simulate another unloaded pixel in cache; snapshotActive must exclude it
  built.delete('999,999');
  const snap = host.snapshotActive();
  assert.ok(snap && snap.version === 1);
  assert.equal(snap.spawnedSites.length, 1);
  assert.equal(snap.wantedAlertedPosts.length, 1);
  assert.equal(snap.spawnedStrongholdStages.length, 2);
  assert.equal(snap.spottedStrongholds.length, 1);
  assert.equal(snap.strongboxes.length, 1);
  assert.equal(snap.strongboxes[0].unlocked, true);
  assert.equal(snap.strongboxes[0].opened, true);
  assert.equal(snap.interiors.length, 1);
  assert.equal(snap.interiors[0].cleared, true);
  assert.ok(takenCount > 0);

  // Mid-fight reload: reset -> restoreActive -> adoptRestoredFoe -> tick MUST spawn 0 duplicates
  const survivingWatchman = spawnedFoes[0];
  const survivingOuter = spawnedFoes[1];
  spawnCalls = 0;
  host.reset();
  host.restoreActive(snap);
  host.adoptRestoredFoe(survivingWatchman);
  host.adoptRestoredFoe(survivingOuter);
  host.tick([50, 0, 50], false);
  await new Promise((r) => setImmediate(r));
  assert.equal(spawnCalls, 0, 'reload after restoreActive/adoptRestoredFoe must spawn 0 duplicate foes');
  assert.equal(host.compassMarks([50, 0, 50])[0]?.profession, 'minidungeon_cleared');
  assert.equal(host.hoverName(boxKey)?.subs?.[0], 'Empty');
  const restoredEnt = host.restoreInteriorSite({
    instanceId: `frontier:${shActive.siteKey}`,
    isFrontier: true,
    siteKey: shActive.siteKey,
    px: 1260,
    py: 860,
  });
  assert.equal(restoredEnt.site.cleared, true);
  if (restoredEnt.site.containers?.[0]) {
    assert.equal(restoredEnt.site.containers[0].unlocked, true);
    assert.equal(restoredEnt.site.containers[0].opened, true);
  }

  // collectPixel must spare active interior if player is currently inside it
  activeInteriorId = `frontier:${shActive.siteKey}`;
  host.collectPixel('1260,860');
  assert.equal(host.strongholdStats().interiors, 1, 'active interior must survive collectPixel');

  // Leaving pixel when outside resets all stronghold & post state cleanly so returning spawns fresh
  activeInteriorId = null;
  host.collectPixel('1260,860');
  assert.equal(host.stats().spawnedSites, 0);
  assert.equal(host.stats().alertedPosts, 0);
  assert.equal(host.strongholdStats().strongholdStages, 0);
  assert.equal(host.strongholdStats().strongboxes, 0);
  assert.equal(host.strongholdStats().interiors, 0);
  assert.equal(host.compassMarks([50, 0, 50]).length, 0);
  assert.equal(host.snapshotActive(), null);

  // Returning spawns fresh foes
  host.tick([50, 0, 50], false);
  await new Promise((r) => setImmediate(r));
  assert.equal(spawnCalls, 3, 'returning after pixel-leave reset should spawn a fresh post + stronghold');

  // Structural parity across exteriorFoes.js, worldQuickSave.js, and world.js
  const extSrc = fs.readFileSync(path.join(process.cwd(), 'src', 'scenes', 'exteriorFoes.js'), 'utf8');
  const qsSrc = fs.readFileSync(path.join(process.cwd(), 'src', 'scenes', 'worldQuickSave.js'), 'utf8');
  const worldSrc = fs.readFileSync(path.join(process.cwd(), 'src', 'scenes', 'world.js'), 'utf8');
  assert.match(extSrc, /frontierMeta:\s*\{\s*\.\.\.f\._frontierMeta\s*\}/);
  assert.match(extSrc, /frontierStronghold:\s*\{\s*\.\.\.f\._frontierStronghold\s*\}/);
  assert.match(extSrc, /if \(sf\.allied === true\) f\.allied = true;/);
  assert.match(extSrc, /onFrontierFoeRestored\?\.\(f\)/);
  assert.match(qsSrc, /frontier:\s*host\.frontierHost\?\.snapshotActive\?\.\(\)\s*\?\?\s*null/);
  const restoreIdx = worldSrc.indexOf('frontierHost?.restoreActive?.(w.frontier)');
  const restoreIntIdx = worldSrc.indexOf('modes?.restoreInterior?.(extras.interior');
  assert.ok(restoreIdx > 0 && restoreIntIdx > restoreIdx, 'frontierHost.restoreActive must run BEFORE modes.restoreInterior');
  assert.match(worldSrc, /onFrontierFoeRestored:\s*\(f\)\s*=>\s*frontierHost\?\.adoptRestoredFoe\?\.\(f\)/);
});

function makeSyntheticBoxMesh(x0, x1, y0, y1, z0, z1, doors = []) {
  const positions = new Float32Array([
    x0, y0, z0, x1, y0, z0, x1, y1, z0, x0, y1, z0,
    x0, y0, z1, x1, y0, z1, x1, y1, z1, x0, y1, z1,
  ]);
  const indices = new Uint32Array([
    0, 2, 1, 0, 3, 2, // -Z
    4, 5, 6, 4, 6, 7, // +Z
    0, 4, 7, 0, 7, 3, // -X
    1, 2, 6, 1, 6, 5, // +X
    3, 7, 6, 3, 6, 2, // +Y
    0, 1, 5, 0, 5, 4, // -Y
  ]);
  return { positions, indices, doors };
}

test('Frontier Pre-Flight: sunken y < 0 chimneys/foundations never lift centerpieces or RMB strongholds', () => {
  const mainDoor = {
    type: DOOR_TYPE.BUILDING,
    vert0: { x: -1, y: 2.3, z: -4 },
    vert1: { x: 1, y: 0.05, z: -4 },
    vert2: { x: 1, y: 0.05, z: -4 },
    normal: { x: 0, y: 0, z: -1 },
  };
  const meshes = new Map([
    [99001, makeSyntheticBoxMesh(-5, 5, 0, 6, -4, 4, [mainDoor])],
    [45076, makeSyntheticBoxMesh(-0.6, 0.6, 0, 2.85, -0.6, 0.6)],
  ]);
  const getCpu = (id) => meshes.get(id) ?? null;

  try {
    // 1. Centerpiece with sunken chimney at yPos=100 (-2.50m underground)
    const cpBlock = {
      name: 'SYNTH_CP.RMB',
      rmbBlock: {
        subRecords: [{
          xPos: 0,
          zPos: 0,
          yRotation: 0,
          exterior: {
            block3dObjectRecords: [
              { modelIdNum: 99001, xPos: 0, yPos: 0, zPos: 0, xRotation: 0, yRotation: 0, zRotation: 0 },
              { modelIdNum: 45076, xPos: 200, yPos: 100, zPos: 0, xRotation: 0, yRotation: 0, zRotation: 0 },
            ],
            blockFlatObjectRecords: [],
          },
        }],
        misc3dObjectRecords: [],
        miscFlatObjectRecords: [],
      },
    };
    const cpData = buildFrontierCenterpieceData(cpBlock, getCpu, 12345, {
      id: 'SYNTH_CP#0',
      blockName: 'SYNTH_CP.RMB',
      subRecordIndex: 0,
      family: 'DARK',
      name: 'Synthetic Sanctum',
      restyleSet: 40,
      interiorType: 'dark_sanctum',
    });
    assert.ok(cpData, 'synthetic centerpiece data should build');
    const cpMain = cpData.models.find((m) => m.modelIdNum === 99001);
    const cpChimney = cpData.models.find((m) => m.modelIdNum === 45076);
    assert.ok(cpMain && cpChimney, 'both main and chimney models should be present');
    assert.ok(Math.abs(cpMain.matrix[13]) < 1e-4, `main model must stay at y=0, got ${cpMain.matrix[13]}`);
    assert.ok(cpChimney.matrix[13] <= -2.4, `chimney must stay underground, got ${cpChimney.matrix[13]}`);
    assert.ok(cpData.primaryDoor, 'primaryDoor must remain detected at ground level');
    assert.ok(cpData.primaryDoor.aabb.min[1] <= 0.25, `primaryDoor minY must be grounded, got ${cpData.primaryDoor.aabb.min[1]}`);

    // 2. Elevated-only sub-record (yPos=-80 -> +2.0m, no model at y<=0) still drops to y=0
    const elevBlock = {
      name: 'SYNTH_ELEV.RMB',
      rmbBlock: {
        subRecords: [{
          xPos: 0,
          zPos: 0,
          yRotation: 0,
          exterior: {
            block3dObjectRecords: [
              { modelIdNum: 99001, xPos: 0, yPos: -80, zPos: 0, xRotation: 0, yRotation: 0, zRotation: 0 },
            ],
            blockFlatObjectRecords: [],
          },
        }],
        misc3dObjectRecords: [],
        miscFlatObjectRecords: [],
      },
    };
    const elevData = buildFrontierCenterpieceData(elevBlock, getCpu, 12345, {
      id: 'SYNTH_ELEV#0',
      blockName: 'SYNTH_ELEV.RMB',
      subRecordIndex: 0,
      family: 'DARK',
      name: 'Synthetic Elevated',
      restyleSet: 40,
      interiorType: 'dark_sanctum',
    });
    assert.ok(elevData, 'elevated centerpiece data should build');
    assert.ok(Math.abs(elevData.models[0].matrix[13]) < 1e-4, `elevated-only model must drop to y=0, got ${elevData.models[0].matrix[13]}`);

    // 3. RMB stronghold with sunken chimney at yPos=100 (-2.50m underground)
    const groundTiles = Array.from({ length: 16 }, () =>
      Array.from({ length: 16 }, () => ({ textureRecord: 2, isRotated: false, isFlipped: false })),
    );
    const rmbBlock = {
      name: 'SYNTH_RMB.RMB',
      rmbBlock: {
        fldHeader: { groundData: { groundTiles } },
        subRecords: [{
          xPos: 0,
          zPos: 0,
          yRotation: 0,
          exterior: {
            block3dObjectRecords: [
              { modelIdNum: 99001, xPos: 0, yPos: 0, zPos: 0, xRotation: 0, yRotation: 0, zRotation: 0 },
              { modelIdNum: 45076, xPos: 200, yPos: 100, zPos: 0, xRotation: 0, yRotation: 0, zRotation: 0 },
            ],
            blockFlatObjectRecords: [],
          },
        }],
        misc3dObjectRecords: [],
        miscFlatObjectRecords: [],
      },
    };
    const rmbData = buildFrontierRmbData(rmbBlock, getCpu, 12345, {
      id: 'SYNTH_RMB',
      blockName: 'SYNTH_RMB.RMB',
      family: 'CAST',
      name: 'Synthetic Keep',
      restyleSet: 22,
      interiorType: 'cast_keep',
    });
    assert.ok(rmbData, 'synthetic RMB data should build');
    const rmbMain = rmbData.models.find((m) => m.modelIdNum === 99001);
    const rmbChimney = rmbData.models.find((m) => m.modelIdNum === 45076);
    assert.ok(rmbMain && rmbChimney, 'both RMB main and chimney models should be present');
    assert.ok(Math.abs(rmbMain.matrix[13]) < 1e-4, `RMB main model must stay at y=0, got ${rmbMain.matrix[13]}`);
    assert.ok(rmbChimney.matrix[13] <= -2.4, `RMB chimney must stay underground, got ${rmbChimney.matrix[13]}`);
    assert.ok(rmbData.primaryDoor, 'RMB primaryDoor must remain detected');
    assert.ok(rmbData.primaryDoor.aabb.min[1] <= 0.25, `RMB primaryDoor minY must be grounded, got ${rmbData.primaryDoor.aabb.min[1]}`);
  } finally {
    clearFrontierSpawnLayoutCache();
  }
});

test('Frontier Pre-Flight: Beautiful Cities WorldDataPack centerpiece seating and enterable doors (live ARENA2)', async (t) => {
  const archPath = resolveArch3dPath();
  const blocksPath = resolveArenaFile('BLOCKS.BSA');
  const bcPackPath = path.join(process.cwd(), 'vendor', 'beautiful-cities', 'WorldDataPack', 'beautiful-cities.pack.json.gz');
  if (!archPath || !blocksPath || !fs.existsSync(bcPackPath)) {
    t.skip('ARENA2 or Beautiful Cities WorldDataPack not present');
    return;
  }

  ensureFrontierCenterpiecesRegistered();
  installTownStandIns();

  const arch = new Arch3dFile();
  arch.load(new Uint8Array(fs.readFileSync(archPath)));
  const blocks = new BlocksFile();
  blocks.load(new Uint8Array(fs.readFileSync(blocksPath)));

  const bcJson = JSON.parse(zlib.gunzipSync(fs.readFileSync(bcPackPath)).toString('utf8'));
  const bcPack = openWorldDataPack(bcJson, { blocks });

  const prevAssetInj = getPref('feat:asset-injection');
  const cache = new Map();
  const getCpu = async (id) => {
    if (!cache.has(id)) {
      const custom = await customModelBuilt(id, {});
      if (custom) {
        cache.set(id, custom);
        return custom;
      }
      const idx = arch.getRecordIndex(id);
      const m = idx >= 0 ? arch.getMesh(idx) : null;
      cache.set(id, m?.subMeshes ? dfMeshToModel(m, () => ({ width: 64, height: 64 })) : null);
    }
    return cache.get(id);
  };

  try {
    setPref('feat:asset-injection', true);
    latchModLoaded(bcPack.mod, true);
    latchWorldDataDoor();
    installWorldDataReplacement();
    registerWorldDataPack(bcPack, { priority: 100 });
    clearFrontierSpawnLayoutCache();

    let checked = 0;
    for (const d of FRONTIER_STRONGHOLD_DESCRIPTORS) {
      if (d.backend !== 'centerpiece' || !bcPack.has(`${d.blockName}.json`)) continue;
      checked++;
      const dfBlock = blocks.getBlockByName(d.blockName);
      assert.ok(dfBlock, `${d.id} failed to load block ${d.blockName}`);
      const sub = dfBlock.rmbBlock?.subRecords?.[d.subRecordIndex];
      assert.ok(sub, `${d.id} missing subRecord ${d.subRecordIndex}`);
      for (const o of sub.exterior?.block3dObjectRecords ?? []) {
        await getCpu(Number(o.modelIdNum));
      }
      const data = buildFrontierCenterpieceData(dfBlock, (id) => cache.get(id), 12345, d);
      assert.ok(data, `${d.id} failed to build centerpiece data`);
      if (d.id === 'DARKAA00#1') {
        assert.ok(data.models.length >= 2, `expected Beautiful Cities override to add chimney models on ${d.id}`);
      }

      let mainSpan = -1;
      let mainMinY = Infinity;
      for (const pm of data.models) {
        const cpu = cache.get(pm.modelIdNum);
        if (!cpu?.positions) continue;
        const pos = cpu.positions;
        const M = pm.matrix;
        let mnX = Infinity, mxX = -Infinity, mnY = Infinity, mnZ = Infinity, mxZ = -Infinity;
        for (let i = 0; i < pos.length; i += 3) {
          const x = pos[i], y = pos[i + 1], z = pos[i + 2];
          const wx = M[0] * x + M[4] * y + M[8] * z + M[12];
          const wy = M[1] * x + M[5] * y + M[9] * z + M[13];
          const wz = M[2] * x + M[6] * y + M[10] * z + M[14];
          if (wx < mnX) mnX = wx;
          if (wx > mxX) mxX = wx;
          if (wy < mnY) mnY = wy;
          if (wz < mnZ) mnZ = wz;
          if (wz > mxZ) mxZ = wz;
        }
        const span = (mxX - mnX) * (mxZ - mnZ);
        if (span > mainSpan) {
          mainSpan = span;
          mainMinY = mnY;
        }
      }
      assert.ok(
        mainMinY >= -0.2 && mainMinY <= 0.15,
        `${d.id} main building minY out of ground range: ${mainMinY.toFixed(3)}m`,
      );
      assert.ok(data.primaryDoor, `${d.id} must have an enterable primaryDoor`);
      assert.ok(
        data.primaryDoor.aabb.min[1] >= -0.2 && data.primaryDoor.aabb.min[1] <= 0.25,
        `${d.id} primaryDoor minY out of ground range: ${data.primaryDoor.aabb.min[1].toFixed(3)}m`,
      );
      assert.ok(
        data.layout.groundSpots.length >= 12,
        `${d.id} should keep >=12 Layer-0 garrison spots, got ${data.layout.groundSpots.length}`,
      );
    }
    assert.equal(checked, 12, `expected 12 Beautiful Cities-overridden centerpieces, checked ${checked}`);
  } finally {
    setWorldDataDoor(null);
    setPref('feat:asset-injection', prevAssetInj);
    clearFrontierSpawnLayoutCache();
  }
});
