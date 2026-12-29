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
import { GLOBAL_SCALE, dfMeshToModel } from '../../src/world/meshReader.js';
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
import { auditModelHonest3D } from '../../src/world/frontier/frontierSpawnLayout.js';
import { validateMiniDungeonBlueprint } from '../../src/world/miniDungeons/miniDungeonBlueprint.js';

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
  assert.deepEqual(byFamily, { CAST: 14, RUIN: 10, PALA: 4, MAGE: 7, DARK: 3, KNIGHT: 12, MANR: 10 });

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

    // Valid ground-level primary door (y < 3.5m)
    assert.ok(data.primaryDoor, `${desc.id} missing ground-level primary door`);
    assert.ok(data.primaryDoor.pos[1] < 3.5, `${desc.id} primaryDoor y=${data.primaryDoor.pos[1]} >= 3.5m`);

    // Layer 0 ground BFS covers max Layer 0 garrison with finite coordinates
    const maxL0 = isCp ? 12 : desc.family === 'RUIN' ? 9 : 14;
    assert.ok(
      data.layout.groundSpots.length >= maxL0,
      `${desc.id} groundSpots=${data.layout.groundSpots.length} < maxL0=${maxL0}`,
    );
    for (const spot of data.layout.groundSpots) {
      assert.equal(Number.isFinite(spot.x) && Number.isFinite(spot.y) && Number.isFinite(spot.z), true);
    }

    // Layer 1 battlement perches in [2.0, 13.0] on multi-elevation strongholds
    if (multiElevExpected.has(desc.id)) {
      assert.ok(data.layout.perches.length > 0, `${desc.id} expected Layer 1 battlement perches`);
    }
    for (const perch of data.layout.perches) {
      assert.ok(perch.y >= 2.0 && perch.y <= 13.0, `${desc.id} perch y=${perch.y} outside [2.0, 13.0]`);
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
