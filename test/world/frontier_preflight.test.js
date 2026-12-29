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
import { createFrontierHost } from '../../src/scenes/frontierHost.js';
import { foeHostile } from '../../src/systems/encounters.js';
import { MOBILE_TYPES } from '../../src/characters/mobile/mobileTypes.js';
import { FEATURES, checkFeature } from '../../src/systems/features.js';
import { whereIs } from '../../src/ui/settings/settingsMap.js';
import { getPref, setPref } from '../../src/systems/uiPrefs.js';
import { Arch3dFile } from '../../src/formats/arch3dFile.js';
import { GLOBAL_SCALE } from '../../src/world/meshReader.js';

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
