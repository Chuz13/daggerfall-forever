// @ts-check
// Wave 2: 29 audited compact (<= 58m) honest-3D .RMB Frontier strongholds (14 CAST, 11 RUIN, 4 PALA),
// RMB geometry/flat/light/door extractor, T2/T3 garrison builder, and enterable interior blueprints.

import { RMB_DIMENSION } from '../../formats/blocksFile.js';
import { MOBILE_TYPES } from '../../characters/mobile/mobileTypes.js';
import { DOOR_TYPE, GLOBAL_SCALE } from '../meshReader.js';
import { isBulletinBoard, layoutRmbBlock } from '../rmbLayout.js';
import { BLOCK_FLATS_OFFSET_Y, collectMiscFlats, EDITOR_FLATS_ARCHIVE, LIGHTS_ARCHIVE } from '../rmbFlats.js';
import {
  FRONTIER_STRONGHOLD_DESCRIPTORS,
  FRONTIER_STRONGHOLD_TAN_MAX,
  isBlacklistedFrontierModel,
  registerFrontierStrongholds,
} from './frontierRegistry.js';
import { extractFrontierSpawnLayout } from './frontierSpawnLayout.js';

export const FRONTIER_RMB_MAX_LIGHTS = 4;
export const FRONTIER_RMB_SKIRT_TILES = 5;
export const FRONTIER_RMB_MAX_SPAN_M = 58;

/** Strictly ranged mobile types allowed on Layer 1 elevated battlement perches. */
export const FRONTIER_LAYER1_RANGED_TYPES = Object.freeze([
  MOBILE_TYPES.Archer,
  MOBILE_TYPES.Mage,
  MOBILE_TYPES.Battlemage,
  MOBILE_TYPES.Spellsword,
]);

export const FRONTIER_LAYER1_RANGED_SET = Object.freeze(new Set(FRONTIER_LAYER1_RANGED_TYPES));

const CAST_MELEE_TYPES = Object.freeze([
  MOBILE_TYPES.Warrior,
  MOBILE_TYPES.Knight,
  MOBILE_TYPES.Barbarian,
  MOBILE_TYPES.Rogue,
  MOBILE_TYPES.Spellsword,
]);
const CAST_COMMANDER_TYPES = Object.freeze([
  MOBILE_TYPES.Knight,
  MOBILE_TYPES.Battlemage,
  MOBILE_TYPES.Warrior,
]);

const PALA_MELEE_TYPES = Object.freeze([
  MOBILE_TYPES.Warrior,
  MOBILE_TYPES.Knight,
  MOBILE_TYPES.Spellsword,
  MOBILE_TYPES.Assassin,
  MOBILE_TYPES.Rogue,
]);
const PALA_COMMANDER_TYPES = Object.freeze([
  MOBILE_TYPES.Battlemage,
  MOBILE_TYPES.Knight,
  MOBILE_TYPES.Sorcerer,
]);

const RUIN_THEMES = Object.freeze([
  Object.freeze({
    id: 'undead',
    melee: Object.freeze([MOBILE_TYPES.SkeletalWarrior, MOBILE_TYPES.Zombie, MOBILE_TYPES.Ghost, MOBILE_TYPES.Wraith]),
    commander: Object.freeze([MOBILE_TYPES.Wraith, MOBILE_TYPES.Mummy, MOBILE_TYPES.SkeletalWarrior]),
  }),
  Object.freeze({
    id: 'cult',
    melee: Object.freeze([MOBILE_TYPES.Nightblade, MOBILE_TYPES.Sorcerer, MOBILE_TYPES.Mage, MOBILE_TYPES.Spellsword]),
    commander: Object.freeze([MOBILE_TYPES.Sorcerer, MOBILE_TYPES.Battlemage, MOBILE_TYPES.Nightblade]),
  }),
  Object.freeze({
    id: 'raiders',
    melee: Object.freeze([MOBILE_TYPES.Rogue, MOBILE_TYPES.Warrior, MOBILE_TYPES.Barbarian, MOBILE_TYPES.Thief]),
    commander: Object.freeze([MOBILE_TYPES.Barbarian, MOBILE_TYPES.Warrior, MOBILE_TYPES.Nightblade]),
  }),
]);

/** NPC billboard archives never spawned outdoors at Frontier strongholds. */
const SKIP_FLAT_ARCHIVES = Object.freeze(new Set([
  EDITOR_FLATS_ARCHIVE,
  214, // urban shop signs
  334,
  346,
  357,
]));

function isNpcOrUrbanFlat(flat) {
  const arch = Number(flat?.archive ?? flat?.textureArchive ?? 0);
  if ((flat?.factionID ?? 0) > 0) return true;
  if (SKIP_FLAT_ARCHIVES.has(arch)) return true;
  if (arch >= 175 && arch <= 198) return true;
  return false;
}

function isUrbanSignModel(modelIdNum) {
  if (isBulletinBoard(modelIdNum)) return true;
  // Classic town/shop hanging signs (41500..41549)
  if (modelIdNum >= 41500 && modelIdNum <= 41549) return true;
  return false;
}

function mix32(n) {
  let h = (n | 0) >>> 0;
  h = Math.imul(h ^ (h >>> 16), 0x85ebca6b) >>> 0;
  h = Math.imul(h ^ (h >>> 13), 0xc2b2ae35) >>> 0;
  return (h ^ (h >>> 16)) >>> 0;
}

/**
 * Audited ARENA2 compact (<= 58m) honest-3D .RMB stronghold catalog.
 * Pre-measured from BLOCKS.BSA + ARCH3D.BSA so pickFrontierSite runs synchronously in terrain workers.
 *
 * Dropped from raw 35 candidates during ARENA2 pre-flight audit:
 * - PALABA04.RMB: empty (0 models) after stripping blacklisted story model #730.
 * - PALABA03.RMB, PALAGA03.RMB: #409 has no ground-level door (only upper door at y=4.40m >= 3.5m).
 * - PALABA00.RMB, PALAGA00.RMB: exact single-model #507 geometry duplicates of PALAAA00.RMB.
 * - PALAGA02.RMB: exact geometry duplicate of PALABA02.RMB (#408).
 * - RUINAA05.RMB: after stripping blacklisted #41214, only a 1.6m hatch + small boulders remain (virtually invisible).
 */
const RAW_STRONGHOLDS = Object.freeze([
  // 6 intact CAST* keeps (restyleSet 22 / 24)
  { id: 'CASTAA21', family: 'CAST', name: 'Towered Hold', restyleSet: 24, spanX: 49.96, spanZ: 39.14, width: 9, height: 8, centerOffset: [63.54, -0.02, 45.74] },
  { id: 'CASTAA23', family: 'CAST', name: 'Crag Keep', restyleSet: 22, spanX: 41.16, spanZ: 49.44, width: 8, height: 9, centerOffset: [58.41, -0.02, 52.31] },
  { id: 'CASTAA27', family: 'CAST', name: 'Spire Keep', restyleSet: 24, spanX: 36.94, spanZ: 31.06, width: 7, height: 6, centerOffset: [48.02, -0.02, 49.05] },
  { id: 'CASTAA29', family: 'CAST', name: 'Ridge Citadel', restyleSet: 22, spanX: 43.25, spanZ: 37.77, width: 8, height: 7, centerOffset: [79.22, -0.02, 63.06] },
  { id: 'CASTAA30', family: 'CAST', name: 'Garrison Keep', restyleSet: 24, spanX: 45.72, spanZ: 46.53, width: 9, height: 9, centerOffset: [51.7, -0.02, 67.56] },
  { id: 'CASTAA33', family: 'CAST', name: 'Rampart Stronghold', restyleSet: 24, spanX: 53.66, spanZ: 39.04, width: 10, height: 8, centerOffset: [42.83, -0.02, 24.73] },
  // 18 RUIN* strongholds (10 RUINAA* + 8 ruined-wall CASTAA*, restyleSet 23 / 25; RUINAA05 dropped — empty/sparse low hatch after #41214 strip)
  { id: 'CASTAA10', family: 'RUIN', name: 'Border Keep', restyleSet: 23, spanX: 31.44, spanZ: 31.75, width: 6, height: 6, centerOffset: [48.84, -0.02, 32.68] },
  { id: 'CASTAA12', family: 'RUIN', name: 'Stone Bastion', restyleSet: 25, spanX: 53.79, spanZ: 31.44, width: 10, height: 6, centerOffset: [56.15, -0.02, 50.29] },
  { id: 'CASTAA13', family: 'RUIN', name: 'Watch Keep', restyleSet: 23, spanX: 44.96, spanZ: 31.08, width: 9, height: 6, centerOffset: [56.39, -0.02, 52.91] },
  { id: 'CASTAA14', family: 'RUIN', name: 'Highland Hold', restyleSet: 25, spanX: 53.62, spanZ: 42.19, width: 10, height: 8, centerOffset: [42.91, -0.02, 78.0] },
  { id: 'CASTAA17', family: 'RUIN', name: 'Marcher Fort', restyleSet: 23, spanX: 49.48, spanZ: 30.73, width: 9, height: 6, centerOffset: [64.81, -0.02, 68.99] },
  { id: 'CASTAA18', family: 'RUIN', name: 'Iron Redoubt', restyleSet: 25, spanX: 37.9, spanZ: 26.17, width: 7, height: 6, centerOffset: [57.64, -0.02, 44.99] },
  { id: 'CASTAA19', family: 'RUIN', name: 'Greywall Keep', restyleSet: 23, spanX: 48.7, spanZ: 39.37, width: 9, height: 8, centerOffset: [33.08, -0.02, 35.44] },
  { id: 'CASTAA31', family: 'RUIN', name: 'Frontier Fortress', restyleSet: 23, spanX: 41.81, spanZ: 54.77, width: 8, height: 10, centerOffset: [52.54, -0.02, 63.38] },
  { id: 'RUINAA00', family: 'RUIN', name: 'Shattered Hold', restyleSet: 23, spanX: 43.27, spanZ: 47.39, width: 8, height: 9, centerOffset: [53.94, -0.02, 47.97] },
  { id: 'RUINAA07', family: 'RUIN', name: 'Broken Watch', restyleSet: 23, spanX: 48.64, spanZ: 27.37, width: 9, height: 6, centerOffset: [59.42, -0.02, 71.46] },
  { id: 'RUINAA14', family: 'RUIN', name: 'Crumbling Keep', restyleSet: 25, spanX: 22.67, spanZ: 40.17, width: 5, height: 8, centerOffset: [17.39, -0.02, 35.01] },
  { id: 'RUINAA15', family: 'RUIN', name: 'Barrow Ruin', restyleSet: 23, spanX: 25.08, spanZ: 41.89, width: 5, height: 8, centerOffset: [73.84, -0.02, 44.36] },
  { id: 'RUINAA16', family: 'RUIN', name: 'Old Redoubt', restyleSet: 25, spanX: 19.63, spanZ: 41.3, width: 5, height: 8, centerOffset: [46.47, -0.02, 28.09] },
  { id: 'RUINAA17', family: 'RUIN', name: 'Sunken Vault', restyleSet: 23, spanX: 34.01, spanZ: 27.2, width: 7, height: 6, centerOffset: [30.91, -0.02, 43.93] },
  { id: 'RUINAA19', family: 'RUIN', name: 'Mossbound Ruin', restyleSet: 25, spanX: 35.38, spanZ: 41.08, width: 7, height: 8, centerOffset: [47.84, -0.02, 49.47] },
  { id: 'RUINAA20', family: 'RUIN', name: 'Ashen Courtyard', restyleSet: 23, spanX: 38.77, spanZ: 32.11, width: 8, height: 7, centerOffset: [59.93, -0.02, 66.64] },
  { id: 'RUINAA25', family: 'RUIN', name: 'Wasted Bastion', restyleSet: 25, spanX: 49.81, spanZ: 39.68, width: 9, height: 8, centerOffset: [70.67, -0.02, 79.96] },
  { id: 'RUINAA28', family: 'RUIN', name: 'Ancient Stronghold', restyleSet: 23, spanX: 44.87, spanZ: 38.32, width: 9, height: 7, centerOffset: [47.8, -0.02, 55.07] },
  // 4 unique PALA* citadels (restyleSet 40 / 22)
  { id: 'PALAAA00', family: 'PALA', name: 'Desert Citadel', restyleSet: 40, spanX: 25.6, spanZ: 25.6, width: 5, height: 5, centerOffset: [52.8, 0, 54.4] },
  { id: 'PALAAA01', family: 'PALA', name: 'Sunstone Keep', restyleSet: 22, spanX: 25.6, spanZ: 25.6, width: 5, height: 5, centerOffset: [51.2, 0, 73.6] },
  { id: 'PALAAA02', family: 'PALA', name: 'Grand Kasbah', restyleSet: 40, spanX: 38.4, spanZ: 25.6, width: 7, height: 5, centerOffset: [51.2, 0, 76.8] },
  { id: 'PALABA02', family: 'PALA', name: 'Sandstone Palace', restyleSet: 22, spanX: 32.0, spanZ: 25.6, width: 6, height: 5, centerOffset: [54.4, 0, 54.4] },
]);

/** @type {readonly import('./frontierRegistry.js').FrontierDescriptor[]} */
export const FRONTIER_STRONGHOLD_CATALOG = Object.freeze(
  RAW_STRONGHOLDS.map((r) => {
    const blockName = `${r.id}.RMB`;
    const isRuin = r.family === 'RUIN';
    const isPala = r.family === 'PALA';
    return Object.freeze({
      id: r.id,
      block: blockName,
      blockName,
      family: r.family,
      name: r.name,
      backend: /** @type {'rmb'} */ ('rmb'),
      role: /** @type {'wild'} */ ('wild'),
      tier: /** @type {'stronghold'} */ ('stronghold'),
      tierRank: isRuin ? 2 : 3,
      compact: false,
      hostile: true,
      maxSlopeTan: FRONTIER_STRONGHOLD_TAN_MAX,
      skirtTiles: FRONTIER_RMB_SKIRT_TILES,
      width: r.width,
      height: r.height,
      spanX: r.spanX,
      spanZ: r.spanZ,
      centerOffset: Object.freeze(/** @type {[number, number, number]} */ ([r.centerOffset[0], r.centerOffset[1], r.centerOffset[2]])),
      restyleSet: r.restyleSet,
      interiorType: isRuin ? 'ruin_crypt' : isPala ? 'pala_citadel' : 'cast_keep',
      provinces: isPala
        ? Object.freeze(['Hammerfell', 'Elsweyr'])
        : isRuin
          ? Object.freeze([])
          : Object.freeze(['HighRock', 'Imperial', 'Skyrim']),
    });
  }),
);

/**
 * Ensures the audited Wave 2 strongholds are registered in FRONTIER_STRONGHOLD_DESCRIPTORS.
 * Safe to call repeatedly; restores defaults if the registry is empty.
 */
export function ensureFrontierStrongholdsRegistered() {
  if (FRONTIER_STRONGHOLD_DESCRIPTORS.length === 0) {
    registerFrontierStrongholds(FRONTIER_STRONGHOLD_CATALOG);
  }
  return FRONTIER_STRONGHOLD_DESCRIPTORS;
}

// Auto-register on import so frontierPicker & preflight tests see all audited strongholds immediately
ensureFrontierStrongholdsRegistered();

/**
 * Greedy farthest-point selection capping dynamic point lights at <= cap.
 * @template {{ pos: [number, number, number] }} T
 * @param {T[]} lights
 * @param {number} cap
 * @returns {T[]}
 */
function selectSpreadLights(lights, cap) {
  if (lights.length <= cap) return lights.slice();
  const chosen = [lights[0]];
  const used = new Uint8Array(lights.length);
  used[0] = 1;
  while (chosen.length < cap) {
    let bestIdx = -1;
    let bestMinDist = -1;
    for (let i = 0; i < lights.length; i++) {
      if (used[i]) continue;
      const p = lights[i].pos;
      let minD = Infinity;
      for (const c of chosen) {
        const d = Math.hypot(p[0] - c.pos[0], p[1] - c.pos[1], p[2] - c.pos[2]);
        if (d < minD) minD = d;
      }
      if (minD > bestMinDist) {
        bestMinDist = minD;
        bestIdx = i;
      }
    }
    if (bestIdx < 0) break;
    used[bestIdx] = 1;
    chosen.push(lights[bestIdx]);
  }
  return chosen;
}

/**
 * Generates the deterministic T2/T3 exterior garrison roster for a stronghold.
 * HARD INVARIANT: Layer 1 perches ONLY receive ranged types (`Archer`, `Mage`, `Battlemage`, `Spellsword`)
 * and NEVER receive melee-only foes or the Commander.
 *
 * @param {any} descriptor
 * @param {import('./frontierSpawnLayout.js').FrontierSpawnLayout} layout
 * @param {number} seed
 * @param {{ riskTier?: number }} [_opts]
 * @returns {Array<{ id: string, x: number, y: number, z: number, yaw: number, layer: 0|1, stage: 'outer'|'inner', mobileType: number, isCommander: boolean, role: string }>}
 */
export function buildStrongholdGarrison(descriptor, layout, seed, _opts = {}) {
  const family = String(descriptor?.family ?? 'CAST').toUpperCase();
  const isRuin = family === 'RUIN';
  const isPala = family === 'PALA';
  const s0 = (Number(seed) | 0) >>> 0;

  const ground = layout?.groundSpots ?? [];
  const perches = layout?.perches ?? [];
  if (ground.length === 0) return [];

  const targetTotal = isRuin
    ? 6 + (mix32(s0 ^ 0x11111111) % 4) // 6..9
    : 10 + (mix32(s0 ^ 0x22222222) % 5); // 10..14

  let layer1Count = 0;
  if (perches.length > 0) {
    layer1Count = isRuin
      ? Math.min(perches.length, mix32(s0 ^ 0x33333333) % 3) // 0..2
      : Math.min(perches.length, 1 + (mix32(s0 ^ 0x33333333) % 3)); // 1..3
  }
  const layer0Count = Math.min(ground.length, Math.max(1, targetTotal - layer1Count));

  const ruinTheme = RUIN_THEMES[mix32(s0 ^ 0x44444444) % RUIN_THEMES.length];
  const meleePool = isRuin ? ruinTheme.melee : isPala ? PALA_MELEE_TYPES : CAST_MELEE_TYPES;
  const commanderPool = isRuin ? ruinTheme.commander : isPala ? PALA_COMMANDER_TYPES : CAST_COMMANDER_TYPES;

  /** @type {Array<{ id: string, x: number, y: number, z: number, yaw: number, layer: 0|1, stage: 'outer'|'inner', mobileType: number, isCommander: boolean, role: string }>} */
  const out = [];
  const blockTag = String(descriptor?.id ?? descriptor?.blockName ?? 'SH');

  // 1. Layer 1 ranged-ONLY battlement snipers (ALWAYS stage: 'outer', NEVER Commander)
  for (let i = 0; i < layer1Count; i++) {
    const p = perches[i];
    const h = mix32(s0 ^ Math.imul(i + 1, 0x517cc1b7));
    const mobileType = FRONTIER_LAYER1_RANGED_TYPES[h % FRONTIER_LAYER1_RANGED_TYPES.length];
    out.push({
      id: `${blockTag}:L1:${i}`,
      x: p.x,
      y: p.y,
      z: p.z,
      yaw: p.yaw,
      layer: 1,
      stage: 'outer',
      mobileType,
      isCommander: false,
      role: 'sniper',
    });
  }

  // 2. Partition Layer 0 ground spots: inner first for Commander, then balanced outer + inner guards
  const innerSpots = ground.filter((g) => g.stage === 'inner');
  const outerSpots = ground.filter((g) => g.stage === 'outer');
  const orderedGround = [];
  const commanderSpot = innerSpots[0] ?? ground[0];

  // Commander ALWAYS on Layer 0, stage: 'inner'
  const cmdHash = mix32(s0 ^ 0x7f4a7c15);
  out.push({
    id: `${blockTag}:L0:cmd`,
    x: commanderSpot.x,
    y: commanderSpot.y,
    z: commanderSpot.z,
    yaw: commanderSpot.yaw,
    layer: 0,
    stage: 'inner',
    mobileType: commanderPool[cmdHash % commanderPool.length],
    isCommander: true,
    role: 'commander',
  });

  // Interleave outer and remaining inner spots so both stages are well populated
  let oi = 0;
  let ii = innerSpots[0] === commanderSpot ? 1 : 0;
  while (orderedGround.length < layer0Count - 1 && (oi < outerSpots.length || ii < innerSpots.length)) {
    if (oi < outerSpots.length) orderedGround.push(outerSpots[oi++]);
    if (orderedGround.length < layer0Count - 1 && ii < innerSpots.length) {
      orderedGround.push(innerSpots[ii++]);
    }
  }
  // Fallback if commanderSpot came from outerSpots[0]
  for (const g of ground) {
    if (orderedGround.length >= layer0Count - 1) break;
    if (g === commanderSpot || orderedGround.includes(g)) continue;
    orderedGround.push(g);
  }

  for (let i = 0; i < orderedGround.length; i++) {
    const g = orderedGround[i];
    const h = mix32(s0 ^ Math.imul(i + 17, 0x9e3779b1));
    const mobileType = meleePool[h % meleePool.length];
    out.push({
      id: `${blockTag}:L0:${i}`,
      x: g.x,
      y: g.y,
      z: g.z,
      yaw: g.yaw,
      layer: 0,
      stage: g.stage,
      mobileType,
      isCommander: false,
      role: g.stage === 'inner' ? 'guard' : 'patrol',
    });
  }

  return out;
}

/**
 * Extracts centered 3D models, atmospheric flats, <= 4 dynamic lights, primary/barred doors,
 * cached 2-layer spawn layout, garrison roster, and exterior strongbox from a loaded DFBlock.
 *
 * @param {any} dfBlock
 * @param {(modelId: number) => any} getCpuMesh
 * @param {number} seed
 * @param {any} descriptor
 */
export function buildFrontierRmbData(dfBlock, getCpuMesh, seed, descriptor) {
  const laid = layoutRmbBlock(dfBlock);
  const blockName = String(descriptor?.blockName ?? descriptor?.block ?? dfBlock?.name ?? 'STRONGHOLD.RMB');

  /** @type {Array<{ modelId: string, modelIdNum: number, matrix: Float32Array, cpu: any }>} */
  const rawModels = [];
  let minX = Infinity;
  let maxX = -Infinity;
  let minY = Infinity;
  let maxY = -Infinity;
  let minZ = Infinity;
  let maxZ = -Infinity;

  for (const pm of laid.models) {
    const idNum = Number(pm.modelIdNum);
    if (!Number.isFinite(idNum)) continue;
    if (isBlacklistedFrontierModel(idNum) || isUrbanSignModel(idNum)) continue;
    const cpu = getCpuMesh?.(idNum) ?? null;
    if (!cpu || !cpu.positions?.length) continue;
    const M = pm.matrix;
    const pos = cpu.positions;
    for (let i = 0; i < pos.length; i += 3) {
      const lx = pos[i];
      const ly = pos[i + 1];
      const lz = pos[i + 2];
      const wx = M[0] * lx + M[4] * ly + M[8] * lz + M[12];
      const wy = M[1] * lx + M[5] * ly + M[9] * lz + M[13];
      const wz = M[2] * lx + M[6] * ly + M[10] * lz + M[14];
      if (wx < minX) minX = wx;
      if (wx > maxX) maxX = wx;
      if (wy < minY) minY = wy;
      if (wy > maxY) maxY = wy;
      if (wz < minZ) minZ = wz;
      if (wz > maxZ) maxZ = wz;
    }
    rawModels.push({
      modelId: String(idNum),
      modelIdNum: idNum,
      matrix: new Float32Array(M),
      cpu,
    });
  }

  const centerX = Number.isFinite(minX) ? (minX + maxX) * 0.5 : (descriptor?.centerOffset?.[0] ?? 51.2);
  // Keep y = 0 as RMB ground level so WorldDataReplacement sunken chimneys/foundations (y < 0)
  // stay underground instead of hoisting the entire stronghold into the air.
  const baseY = Number.isFinite(minY) ? Math.max(0, minY) : (descriptor?.centerOffset?.[1] ?? 0);
  const centerZ = Number.isFinite(minZ) ? (minZ + maxZ) * 0.5 : (descriptor?.centerOffset?.[2] ?? 51.2);

  // Center around (0, 0, 0) with ground base aligned to y = 0
  for (const pm of rawModels) {
    pm.matrix[12] -= centerX;
    pm.matrix[13] -= baseY;
    pm.matrix[14] -= centerZ;
  }

  // Extract non-NPC atmospheric flats & archive-210 light positions
  /** @type {Array<{ archive: number, record: number, pos: [number, number, number] }>} */
  const flats = [];
  /** @type {Array<{ archive: number, record: number, pos: [number, number, number] }>} */
  const allLights = [];

  for (const f of collectMiscFlats(dfBlock)) {
    if (isNpcOrUrbanFlat(f)) continue;
    /** @type {[number, number, number]} */
    const pos = [f.x - centerX, Math.max(0, f.y - baseY), f.z - centerZ];
    flats.push({ archive: f.archive, record: f.record, pos });
    if (f.archive === LIGHTS_ARCHIVE) {
      allLights.push({ archive: f.archive, record: f.record, pos: [pos[0], pos[1] + 1.1, pos[2]] });
    }
  }
  for (const sub of dfBlock?.rmbBlock?.subRecords ?? []) {
    const sx = (sub.xPos ?? 0) * GLOBAL_SCALE;
    const sz = -(sub.zPos ?? 0) * GLOBAL_SCALE;
    for (const obj of sub.exterior?.blockFlatObjectRecords ?? []) {
      const arch = Number(obj.textureArchive);
      const rec = Number(obj.textureRecord);
      if (isNpcOrUrbanFlat({ archive: arch, factionID: obj.factionID })) continue;
      const fx = sx + obj.xPos * GLOBAL_SCALE - centerX;
      const fy = Math.max(0, (-obj.yPos + BLOCK_FLATS_OFFSET_Y) * GLOBAL_SCALE - baseY);
      const fz = sz + (obj.zPos + RMB_DIMENSION) * GLOBAL_SCALE - centerZ;
      /** @type {[number, number, number]} */
      const pos = [fx, fy, fz];
      flats.push({ archive: arch, record: rec, pos });
      if (arch === LIGHTS_ARCHIVE) {
        allLights.push({ archive: arch, record: rec, pos: [fx, fy + 1.1, fz] });
      }
    }
  }

  const lights = selectSpreadLights(allLights, FRONTIER_RMB_MAX_LIGHTS);

  // Extract doors from placed model meshes
  /** @type {Array<{ pos: [number, number, number], normal: [number, number, number], size: [number, number, number], yaw: number, doorType: number, isPrimary: boolean, aabb: { min: [number, number, number], max: [number, number, number] } }>} */
  const extractedDoors = [];
  for (const pm of rawModels) {
    const M = pm.matrix;
    for (const d of pm.cpu.doors ?? []) {
      if (d.type !== DOOR_TYPE.BUILDING && d.type !== DOOR_TYPE.DUNGEON_ENTRANCE) continue;
      const xformPt = (p) => [
        M[0] * p.x + M[4] * p.y + M[8] * p.z + M[12],
        M[1] * p.x + M[5] * p.y + M[9] * p.z + M[13],
        M[2] * p.x + M[6] * p.y + M[10] * p.z + M[14],
      ];
      const v0 = xformPt(d.vert0);
      const v1 = xformPt(d.vert1);
      const v2 = xformPt(d.vert2);
      const cx = (v0[0] + v2[0]) * 0.5;
      const cy = (v0[1] + v2[1]) * 0.5;
      const cz = (v0[2] + v2[2]) * 0.5;
      let nx = M[0] * d.normal.x + M[4] * d.normal.y + M[8] * d.normal.z;
      let ny = M[1] * d.normal.x + M[5] * d.normal.y + M[9] * d.normal.z;
      let nz = M[2] * d.normal.x + M[6] * d.normal.y + M[10] * d.normal.z;
      const nLen = Math.hypot(nx, ny, nz) || 1;
      nx /= nLen;
      ny /= nLen;
      nz /= nLen;
      const dx = Math.max(Math.abs(v2[0] - v0[0]), Math.abs(v1[0] - v0[0]), 0.8);
      const dy = Math.max(Math.abs(v2[1] - v0[1]), Math.abs(v1[1] - v0[1]), 1.6);
      const dz = Math.max(Math.abs(v2[2] - v0[2]), Math.abs(v1[2] - v0[2]), 0.8);
      const hx = Math.max(dx * 0.5, 0.75);
      const hy = Math.max(dy * 0.5, 1.1);
      const hz = Math.max(dz * 0.5, 0.75);
      extractedDoors.push({
        pos: [+cx.toFixed(3), +cy.toFixed(3), +cz.toFixed(3)],
        normal: [+nx.toFixed(4), +ny.toFixed(4), +nz.toFixed(4)],
        size: [+dx.toFixed(2), +dy.toFixed(2), +dz.toFixed(2)],
        yaw: Math.atan2(nx, nz),
        doorType: d.type,
        isPrimary: false,
        aabb: {
          min: [+(cx - hx).toFixed(3), +(cy - hy).toFixed(3), +(cz - hz).toFixed(3)],
          max: [+(cx + hx).toFixed(3), +(cy + hy).toFixed(3), +(cz + hz).toFixed(3)],
        },
      });
    }
  }

  // Pick 1 primary enterable ground door (y < 3.5m): prefer DUNGEON_ENTRANCE, then lowest outward BUILDING door
  let primaryIdx = -1;
  let bestDoorScore = -Infinity;
  for (let i = 0; i < extractedDoors.length; i++) {
    const d = extractedDoors[i];
    if (d.pos[1] >= 3.5) continue;
    const isDung = d.doorType === DOOR_TYPE.DUNGEON_ENTRANCE ? 100 : 0;
    const outward = (d.pos[0] * d.normal[0] + d.pos[2] * d.normal[2]) / (Math.hypot(d.pos[0], d.pos[2]) || 1);
    const score = isDung - d.pos[1] * 4 + outward * 5;
    if (score > bestDoorScore) {
      bestDoorScore = score;
      primaryIdx = i;
    }
  }

  let primaryDoor = null;
  const barredDoors = [];
  for (let i = 0; i < extractedDoors.length; i++) {
    if (i === primaryIdx) {
      extractedDoors[i].isPrimary = true;
      primaryDoor = extractedDoors[i];
    } else {
      barredDoors.push(extractedDoors[i]);
    }
  }

  const layout = extractFrontierSpawnLayout(blockName, rawModels, extractedDoors, lights);
  const garrison = buildStrongholdGarrison(descriptor, layout, seed);

  const sb = layout.strongboxSpot;
  const strongbox = {
    pos: /** @type {[number, number, number]} */ ([sb.x, sb.y, sb.z]),
    yaw: sb.yaw,
    aabb: {
      min: /** @type {[number, number, number]} */ ([sb.x - 0.65, sb.y, sb.z - 0.65]),
      max: /** @type {[number, number, number]} */ ([sb.x + 0.65, sb.y + 1.1, sb.z + 0.65]),
    },
    seed: mix32((Number(seed) | 0) ^ 0x5a5a5a5a),
    lockValue: descriptor?.family === 'RUIN' ? 8 : 14,
  };

  return {
    blockName,
    family: descriptor?.family ?? 'CAST',
    name: descriptor?.name ?? blockName,
    restyleSet: descriptor?.restyleSet ?? 22,
    interiorType: descriptor?.interiorType ?? 'cast_keep',
    bounds: layout.bounds,
    models: rawModels,
    flats,
    lights,
    primaryDoor,
    barredDoors,
    layout,
    garrison,
    strongbox,
  };
}

/**
 * Builds a Mini-Dungeon-compatible subterranean interior blueprint (Blueprint v1)
 * for a Frontier stronghold's primary enterable door.
 * Uses verified 4-climate restyleSets (22/24 for CAST, 23/25 for RUIN, 40/22 for PALA).
 *
 * @param {{ id?: string, blockName?: string, family?: string, name?: string, restyleSet?: number }} sh
 */
export function buildFrontierInteriorBlueprint(sh) {
  const family = String(sh?.family ?? 'CAST').toUpperCase();
  const isRuin = family === 'RUIN';
  const isPala = family === 'PALA';
  const rawTag = String(sh?.blockName ?? sh?.id ?? 'keep').replace(/\.rmb$/i, '').toLowerCase();
  const safeId = `frontier_${rawTag.replace(/[^a-z0-9_-]/g, '_')}`;
  const restyleSet = Number.isInteger(sh?.restyleSet)
    ? sh.restyleSet
    : (isRuin ? 23 : isPala ? 40 : 22);

  if (isRuin) {
    return {
      schemaVersion: 1,
      id: safeId,
      kind: 'underground',
      name: `${sh?.name ?? 'Ruined Keep'} Vault`,
      weight: 1,
      climates: ['Temperate', 'Mountain', 'Desert', 'Swamp'],
      placement: { mode: 'flat', radius: 12 },
      overworldIcon: { modelId: 43509, heightM: 12 },
      interior: {
        wallSet: 6,
        restyleSet,
        storeys: 1,
        cells: [
          [0, 0], [0, 1], [0, 2],
          [-1, 2], [1, 2], [-2, 2], [2, 2],
          [-2, 3], [2, 3], [0, 3],
          [-1, 4], [0, 4], [1, 4],
          [0, 5], [0, 6],
        ],
        props: [
          { modelId: 74069, cell: [-2, 3], dx: -0.4, dz: 0.3, yawDeg: 90 },
          { modelId: 74069, cell: [2, 3], dx: 0.4, dz: 0.3, yawDeg: 270 },
          { modelId: 41731, cell: [-1, 4], dx: -0.5, dz: 0.0, yawDeg: 20 },
          { modelId: 41731, cell: [1, 4], dx: 0.5, dz: 0.0, yawDeg: 180 },
        ],
        flats: [
          { archive: 210, record: 0, cell: [0, 1], dx: -0.9, dy: 0, dz: 0.2 },
          { archive: 210, record: 0, cell: [0, 4], dx: 0.9, dy: 0, dz: 0.2 },
          { archive: 210, record: 0, cell: [0, 6], dx: -0.8, dy: 0, dz: 0.4 },
        ],
        spawnPoints: [
          { cell: [-1, 2], dx: 0, dz: 0 },
          { cell: [1, 2], dx: 0, dz: 0 },
          { cell: [-2, 3], dx: 0.3, dz: -0.2 },
          { cell: [2, 3], dx: -0.3, dz: -0.2 },
          { cell: [0, 4], dx: 0, dz: 0 },
          { cell: [0, 5], dx: 0, dz: 0.2 },
        ],
      },
      containers: [
        { id: 'stronghold_hoard', role: 'main', where: 'interior', modelId: 41811, cell: [0, 6], dx: 0, dy: 0, dz: 0.75, yawDeg: 180, lootBias: 1.6 },
        { id: 'stronghold_side', role: 'side', where: 'interior', modelId: 41813, cell: [-2, 3], dx: -0.2, dy: 0, dz: -0.5, yawDeg: 0, lootBias: 1.0 },
      ],
      encounters: {
        count: [4, 6],
        groups: [
          {
            id: 'ruin_garrison',
            weight: 4,
            leader: { mobile: 'Wraith', minLevel: 4, chance: 0.7 },
            pool: [
              { mobile: 'SkeletalWarrior', weight: 4 },
              { mobile: 'Zombie', weight: 3 },
              { mobile: 'Ghost', weight: 2 },
              { mobile: 'Mage', weight: 2 },
              { mobile: 'Rogue', weight: 2 },
            ],
          },
        ],
      },
    };
  }

  // CAST* & PALA* interior hall (5-8 foes + grand hoard chest + side chest)
  return {
    schemaVersion: 1,
    id: safeId,
    kind: 'underground',
    name: `${sh?.name ?? (isPala ? 'Citadel' : 'Keep')} Interior`,
    weight: 1,
    climates: ['Temperate', 'Mountain', 'Desert', 'Swamp'],
    placement: { mode: 'flat', radius: 12 },
    overworldIcon: { modelId: 43509, heightM: 12 },
    interior: {
      wallSet: 6,
      restyleSet,
      storeys: 1,
      cells: [
        [0, 0], [0, 1], [0, 2],
        [-1, 2], [1, 2], [-2, 2], [2, 2],
        [-2, 3], [-1, 3], [0, 3], [1, 3], [2, 3],
        [-1, 4], [0, 4], [1, 4],
        [0, 5], [-1, 6], [0, 6], [1, 6],
      ],
      props: [
        { modelId: 41834, cell: [-2, 2], dx: -0.6, dz: -0.4, yawDeg: 15 },
        { modelId: 41818, cell: [2, 2], dx: 0.6, dz: -0.4, yawDeg: 45 },
        { modelId: 41731, cell: [-1, 4], dx: -0.6, dz: 0.2, yawDeg: 0 },
        { modelId: 41731, cell: [1, 4], dx: 0.6, dz: 0.2, yawDeg: 180 },
        { modelId: 74091, cell: [0, 6], dx: 0.0, dz: 0.1, yawDeg: 0 },
      ],
      flats: [
        { archive: 210, record: 0, cell: [0, 1], dx: -0.9, dy: 0, dz: 0.2 },
        { archive: 210, record: 0, cell: [-2, 3], dx: -0.7, dy: 0, dz: 0.4 },
        { archive: 210, record: 0, cell: [2, 3], dx: 0.7, dy: 0, dz: 0.4 },
        { archive: 210, record: 0, cell: [0, 5], dx: 0.85, dy: 0, dz: 0.2 },
      ],
      spawnPoints: [
        { cell: [-1, 2], dx: 0, dz: 0 },
        { cell: [1, 2], dx: 0, dz: 0 },
        { cell: [-2, 3], dx: 0.2, dz: 0 },
        { cell: [2, 3], dx: -0.2, dz: 0 },
        { cell: [0, 3], dx: 0, dz: 0.2 },
        { cell: [-1, 4], dx: 0.2, dz: 0 },
        { cell: [1, 4], dx: -0.2, dz: 0 },
        { cell: [0, 6], dx: 0, dz: -0.4 },
      ],
    },
    containers: [
      { id: 'stronghold_hoard', role: 'main', where: 'interior', modelId: 41811, cell: [0, 6], dx: 0, dy: 0, dz: 0.8, yawDeg: 180, lootBias: 1.9 },
      { id: 'stronghold_side', role: 'side', where: 'interior', modelId: 41813, cell: [-1, 6], dx: -0.5, dy: 0, dz: 0.6, yawDeg: 90, lootBias: 1.15 },
    ],
    encounters: {
      count: [5, 8],
      groups: [
        {
          id: isPala ? 'citadel_guard' : 'keep_garrison',
          weight: 5,
          leader: { mobile: isPala ? 'Battlemage' : 'Knight', minLevel: 5, chance: 1.0 },
          pool: isPala
            ? [
                { mobile: 'Warrior', weight: 3 },
                { mobile: 'Spellsword', weight: 3 },
                { mobile: 'Archer', weight: 2 },
                { mobile: 'Mage', weight: 2 },
                { mobile: 'Knight', weight: 2 },
              ]
            : [
                { mobile: 'Warrior', weight: 4 },
                { mobile: 'Knight', weight: 3 },
                { mobile: 'Archer', weight: 2 },
                { mobile: 'Battlemage', weight: 2 },
                { mobile: 'Rogue', weight: 2 },
              ],
        },
      ],
    },
  };
}

/**
 * Generates deterministic interior enemy roster (`5-8` CAST/PALA, `4-6` RUIN) for `spawnMiniDungeonInteriorFoes`.
 * @param {{ family?: string }} sh
 * @param {number} seed
 * @returns {Array<{ mobileType: number, isLeader: boolean }>}
 */
export function buildFrontierInteriorRoster(sh, seed) {
  const family = String(sh?.family ?? 'CAST').toUpperCase();
  const isRuin = family === 'RUIN';
  const isPala = family === 'PALA';
  const s0 = (Number(seed) | 0) >>> 0;
  const count = isRuin ? 4 + (mix32(s0 ^ 0x61616161) % 3) : 5 + (mix32(s0 ^ 0x71717171) % 4);
  const ruinTheme = RUIN_THEMES[mix32(s0 ^ 0x44444444) % RUIN_THEMES.length];
  const pool = isRuin ? ruinTheme.melee : isPala ? PALA_MELEE_TYPES : CAST_MELEE_TYPES;
  const leaders = isRuin ? ruinTheme.commander : isPala ? PALA_COMMANDER_TYPES : CAST_COMMANDER_TYPES;

  /** @type {Array<{ mobileType: number, isLeader: boolean }>} */
  const roster = [];
  for (let i = 0; i < count; i++) {
    const h = mix32(s0 ^ Math.imul(i + 3, 0x2c1b3c6d));
    if (i === count - 1) {
      roster.push({ mobileType: leaders[h % leaders.length], isLeader: true });
    } else {
      roster.push({ mobileType: pool[h % pool.length], isLeader: false });
    }
  }
  return roster;
}
