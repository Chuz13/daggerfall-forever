// @ts-check
// Wave 3: 31 audited single-building honest-3D centerpiece extracts from MAGE*, DARK*,
// Knight Order (K*), and Haunted Manor (MANR*) .RMB sub-records, plus unified interior
// blueprint & roster builders covering all 7 Wave 2 + Wave 3 interior types.

import { RMB_DIMENSION, ROTATION_DIVISOR } from '../../formats/blocksFile.js';
import { MOBILE_TYPES } from '../../characters/mobile/mobileTypes.js';
import { DOOR_TYPE, GLOBAL_SCALE } from '../meshReader.js';
import { trs } from '../mat4.js';
import { isBulletinBoard, modelScaleVector } from '../rmbLayout.js';
import { BLOCK_FLATS_OFFSET_Y, collectMiscFlats, EDITOR_FLATS_ARCHIVE, LIGHTS_ARCHIVE } from '../rmbFlats.js';
import {
  appendFrontierStrongholds,
  FRONTIER_STRONGHOLD_TAN_MAX,
  isBlacklistedFrontierModel,
} from './frontierRegistry.js';
import { extractFrontierSpawnLayout } from './frontierSpawnLayout.js';
import {
  buildFrontierInteriorBlueprint as buildRmbInteriorBlueprint,
  buildFrontierInteriorRoster as buildRmbInteriorRoster,
  ensureFrontierStrongholdsRegistered,
  FRONTIER_LAYER1_RANGED_TYPES,
  FRONTIER_RMB_MAX_LIGHTS,
} from './frontierRmb.js';

export const FRONTIER_CENTERPIECE_MAX_SPAN_M = 40;
export const FRONTIER_CENTERPIECE_SKIRT_TILES = 5;

/** Urban wall-sign plaque model IDs stripped from single-building centerpieces. */
export const FRONTIER_CENTERPIECE_SIGN_MODELS = Object.freeze(new Set([
  41901,
  41902,
]));

const SKIP_FLAT_ARCHIVES = Object.freeze(new Set([
  EDITOR_FLATS_ARCHIVE,
  214, // urban shop signs
  334,
  346,
  357,
]));

/**
 * Returns true if a model ID must be stripped when extracting a Frontier centerpiece
 * (blacklisted models, #41901/#41902 wall signs, bulletin boards, and 41500..41549 shop signs).
 * @param {number} modelIdNum
 * @returns {boolean}
 */
export function isCenterpieceSkippedModel(modelIdNum) {
  if (!Number.isFinite(modelIdNum)) return true;
  if (isBlacklistedFrontierModel(modelIdNum)) return true;
  if (FRONTIER_CENTERPIECE_SIGN_MODELS.has(modelIdNum)) return true;
  if (isBulletinBoard(modelIdNum)) return true;
  if (modelIdNum >= 41500 && modelIdNum <= 41549) return true;
  return false;
}

function isNpcOrUrbanFlat(flat) {
  const arch = Number(flat?.archive ?? flat?.textureArchive ?? 0);
  if ((flat?.factionID ?? 0) > 0) return true;
  if (SKIP_FLAT_ARCHIVES.has(arch)) return true;
  if (arch >= 175 && arch <= 198) return true;
  return false;
}

function mix32(n) {
  let h = (n | 0) >>> 0;
  h = Math.imul(h ^ (h >>> 16), 0x85ebca6b) >>> 0;
  h = Math.imul(h ^ (h >>> 13), 0xc2b2ae35) >>> 0;
  return (h ^ (h >>> 16)) >>> 0;
}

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
 * Curated ARENA2-audited Wave 3 single-building centerpiece allowlist (32 entries):
 * - 7 MAGE towers & arcane halls (5 tall towers/spires + 2 guild halls, restyleSet 37, verified 4-climate 37/137/337/437)
 * - 3 DARK cult sanctums (restyleSet 40, verified 4-climate 40/140/340/440)
 * - 12 KNIGHT order chapterhouses (9 order halls + 3 towers, restyleSet 63, verified 4-climate 63/163/363/463)
 * - 10 MANR true multi-story (2-3 story) haunted manors (restyleSet 19, verified 4-climate 19/119/319/419; excludes MANRGM00#10 & MANRBM00#10)
 */
const RAW_CENTERPIECES = Object.freeze([
  // 7 MAGE* towers & arcane halls (restyleSet 37; CASTAA22#1 dropped — compact 10 < 12 L0 spots)
  { id: 'MAGEAA00#0', blockName: 'MAGEAA00.RMB', subRecordIndex: 0, family: 'MAGE', name: 'Arcane Spire', restyleSet: 37, interiorType: 'mage_tower', spanX: 19.6, spanZ: 26.0, width: 5, height: 6 },
  { id: 'MAGEAA02#9', blockName: 'MAGEAA02.RMB', subRecordIndex: 9, family: 'MAGE', name: 'Wizard Watchtower', restyleSet: 37, interiorType: 'mage_tower', spanX: 16.0, spanZ: 16.0, width: 4, height: 4 },
  { id: 'MAGEAA14#0', blockName: 'MAGEAA14.RMB', subRecordIndex: 0, family: 'MAGE', name: 'High Wizard Tower', restyleSet: 37, interiorType: 'mage_tower', spanX: 32.8, spanZ: 25.6, width: 7, height: 5 },
  { id: 'CASTAA25#0', blockName: 'CASTAA25.RMB', subRecordIndex: 0, family: 'MAGE', name: 'Stone Arcanum Tower', restyleSet: 37, interiorType: 'mage_tower', spanX: 12.8, spanZ: 12.8, width: 3, height: 3 },
  { id: 'PAWNAL00#14', blockName: 'PAWNAL00.RMB', subRecordIndex: 14, family: 'MAGE', name: 'Spire of Conjuration', restyleSet: 37, interiorType: 'mage_tower', spanX: 13.2, spanZ: 18.0, width: 4, height: 4 },
  { id: 'MAGEAA02#0', blockName: 'MAGEAA02.RMB', subRecordIndex: 0, family: 'MAGE', name: 'Sorcerer Keep', restyleSet: 37, interiorType: 'mage_tower', spanX: 32.8, spanZ: 25.6, width: 7, height: 5 },
  { id: 'MAGEAA01#0', blockName: 'MAGEAA01.RMB', subRecordIndex: 0, family: 'MAGE', name: 'Mage Conclave Hall', restyleSet: 37, interiorType: 'mage_tower', spanX: 38.4, spanZ: 19.2, width: 7, height: 4 },

  // 3 DARK* cult sanctums (restyleSet 40)
  { id: 'DARKAA00#1', blockName: 'DARKAA00.RMB', subRecordIndex: 1, family: 'DARK', name: 'Nightblade Sanctum', restyleSet: 40, interiorType: 'dark_sanctum', spanX: 25.6, spanZ: 16.4, width: 5, height: 4 },
  { id: 'DARKAA02#1', blockName: 'DARKAA02.RMB', subRecordIndex: 1, family: 'DARK', name: 'Shadow Spire', restyleSet: 40, interiorType: 'dark_sanctum', spanX: 23.2, spanZ: 20.0, width: 5, height: 5 },
  { id: 'DARKAA00#0', blockName: 'DARKAA00.RMB', subRecordIndex: 0, family: 'DARK', name: 'Dark Cult Lodge', restyleSet: 40, interiorType: 'dark_sanctum', spanX: 22.4, spanZ: 19.2, width: 5, height: 4 },

  // 12 KNIGHT* order chapterhouses (restyleSet 63; 9 identical K*GL00 halls weighted lower at 0.25)
  { id: 'KDRAGL00#6', blockName: 'KDRAGL00.RMB', subRecordIndex: 6, family: 'KNIGHT', name: 'Dragon Chapterhouse', restyleSet: 63, interiorType: 'knight_hall', spanX: 25.6, spanZ: 16.0, width: 5, height: 4, weight: 0.25 },
  { id: 'KFLAGL00#0', blockName: 'KFLAGL00.RMB', subRecordIndex: 0, family: 'KNIGHT', name: 'Flame Chapterhouse', restyleSet: 63, interiorType: 'knight_hall', spanX: 25.6, spanZ: 16.0, width: 5, height: 4, weight: 0.25 },
  { id: 'KHAWGL00#0', blockName: 'KHAWGL00.RMB', subRecordIndex: 0, family: 'KNIGHT', name: 'Hawk Chapterhouse', restyleSet: 63, interiorType: 'knight_hall', spanX: 25.6, spanZ: 16.0, width: 5, height: 4, weight: 0.25 },
  { id: 'KHORGL00#19', blockName: 'KHORGL00.RMB', subRecordIndex: 19, family: 'KNIGHT', name: 'Horn Chapterhouse', restyleSet: 63, interiorType: 'knight_hall', spanX: 25.6, spanZ: 16.0, width: 5, height: 4, weight: 0.25 },
  { id: 'KOWLGL00#9', blockName: 'KOWLGL00.RMB', subRecordIndex: 9, family: 'KNIGHT', name: 'Owl Chapterhouse', restyleSet: 63, interiorType: 'knight_hall', spanX: 25.6, spanZ: 16.0, width: 5, height: 4, weight: 0.25 },
  { id: 'KRAVGL00#0', blockName: 'KRAVGL00.RMB', subRecordIndex: 0, family: 'KNIGHT', name: 'Raven Chapterhouse', restyleSet: 63, interiorType: 'knight_hall', spanX: 25.6, spanZ: 16.0, width: 5, height: 4, weight: 0.25 },
  { id: 'KROSGL00#11', blockName: 'KROSGL00.RMB', subRecordIndex: 11, family: 'KNIGHT', name: 'Rose Chapterhouse', restyleSet: 63, interiorType: 'knight_hall', spanX: 25.6, spanZ: 16.0, width: 5, height: 4, weight: 0.25 },
  { id: 'KSCAGL00#0', blockName: 'KSCAGL00.RMB', subRecordIndex: 0, family: 'KNIGHT', name: 'Scarab Chapterhouse', restyleSet: 63, interiorType: 'knight_hall', spanX: 25.6, spanZ: 16.0, width: 5, height: 4, weight: 0.25 },
  { id: 'KWHEGL00#15', blockName: 'KWHEGL00.RMB', subRecordIndex: 15, family: 'KNIGHT', name: 'Wheel Chapterhouse', restyleSet: 63, interiorType: 'knight_hall', spanX: 25.6, spanZ: 16.0, width: 5, height: 4, weight: 0.25 },
  { id: 'KSCAAL01#10', blockName: 'KSCAAL01.RMB', subRecordIndex: 10, family: 'KNIGHT', name: 'Scarab High Tower', restyleSet: 63, interiorType: 'knight_hall', spanX: 20.0, spanZ: 13.6, width: 5, height: 4 },
  { id: 'KRAVAL01#18', blockName: 'KRAVAL01.RMB', subRecordIndex: 18, family: 'KNIGHT', name: 'Raven Watch Hall', restyleSet: 63, interiorType: 'knight_hall', spanX: 25.75, spanZ: 19.2, width: 6, height: 4 },
  { id: 'KWHEAL00#1', blockName: 'KWHEAL00.RMB', subRecordIndex: 1, family: 'KNIGHT', name: 'Wheel Garrison Hall', restyleSet: 63, interiorType: 'knight_hall', spanX: 19.2, spanZ: 19.2, width: 4, height: 4 },

  // 10 MANR* true multi-story (2-3 story) haunted manors (restyleSet 19; excludes MANRGM00#10 & MANRBM00#10)
  { id: 'MANRAM01#12', blockName: 'MANRAM01.RMB', subRecordIndex: 12, family: 'MANR', name: 'Blighted Grand Manor', restyleSet: 19, interiorType: 'haunted_manor', spanX: 27.6, spanZ: 20.0, width: 6, height: 5 },
  { id: 'MANRAL01#6', blockName: 'MANRAL01.RMB', subRecordIndex: 6, family: 'MANR', name: 'Blackwood Manor', restyleSet: 19, interiorType: 'haunted_manor', spanX: 16.0, spanZ: 16.0, width: 4, height: 4 },
  { id: 'MANRAM02#7', blockName: 'MANRAM02.RMB', subRecordIndex: 7, family: 'MANR', name: 'Shadowmere House', restyleSet: 19, interiorType: 'haunted_manor', spanX: 12.8, spanZ: 16.0, width: 3, height: 4 },
  { id: 'MANRAL02#5', blockName: 'MANRAL02.RMB', subRecordIndex: 5, family: 'MANR', name: 'Ravenhurst Manor', restyleSet: 19, interiorType: 'haunted_manor', spanX: 13.6, spanZ: 13.2, width: 4, height: 4 },
  { id: 'MANRGL00#8', blockName: 'MANRGL00.RMB', subRecordIndex: 8, family: 'MANR', name: 'Gloamhold Palace-Manor', restyleSet: 19, interiorType: 'haunted_manor', spanX: 38.4, spanZ: 25.6, width: 7, height: 5 },
  { id: 'MANRGL00#9', blockName: 'MANRGL00.RMB', subRecordIndex: 9, family: 'MANR', name: 'Forsaken Courtyard Manor', restyleSet: 19, interiorType: 'haunted_manor', spanX: 25.6, spanZ: 25.6, width: 5, height: 5 },
  { id: 'MANRGL00#0', blockName: 'MANRGL00.RMB', subRecordIndex: 0, family: 'MANR', name: 'Duskfall Stone Manor', restyleSet: 19, interiorType: 'haunted_manor', spanX: 19.2, spanZ: 12.8, width: 4, height: 3 },
  { id: 'MANRGL00#5', blockName: 'MANRGL00.RMB', subRecordIndex: 5, family: 'MANR', name: 'Wraithwood Terrace Manor', restyleSet: 19, interiorType: 'haunted_manor', spanX: 19.2, spanZ: 12.8, width: 4, height: 3 },
  { id: 'MANRGL00#11', blockName: 'MANRGL00.RMB', subRecordIndex: 11, family: 'MANR', name: 'Hollowcrest Manor House', restyleSet: 19, interiorType: 'haunted_manor', spanX: 16.0, spanZ: 19.2, width: 4, height: 4 },
  { id: 'MANRGM00#6', blockName: 'MANRGM00.RMB', subRecordIndex: 6, family: 'MANR', name: 'Greystone Keep-Manor', restyleSet: 19, interiorType: 'haunted_manor', spanX: 12.8, spanZ: 12.8, width: 3, height: 3 },
]);

/** @type {readonly import('./frontierRegistry.js').FrontierDescriptor[]} */
export const FRONTIER_CENTERPIECE_CATALOG = Object.freeze(
  RAW_CENTERPIECES.map((r) => {
    const spanM = Math.max(r.spanX, r.spanZ);
    return Object.freeze({
      id: r.id,
      block: r.blockName,
      blockName: r.blockName,
      subRecordIndex: r.subRecordIndex,
      family: r.family,
      name: r.name,
      backend: /** @type {'centerpiece'} */ ('centerpiece'),
      role: /** @type {'wild'} */ ('wild'),
      tier: /** @type {'stronghold'} */ ('stronghold'),
      tierRank: 3,
      compact: true,
      hostile: true,
      maxSlopeTan: FRONTIER_STRONGHOLD_TAN_MAX,
      skirtTiles: FRONTIER_CENTERPIECE_SKIRT_TILES,
      width: r.width,
      height: r.height,
      spanX: r.spanX,
      spanZ: r.spanZ,
      spanM,
      restyleSet: r.restyleSet,
      interiorType: r.interiorType,
      weight: /** @type {any} */ (r).weight ?? 1.0,
    });
  }),
);

/**
 * Ensures Wave 2 strongholds + Wave 3 centerpieces are registered in FRONTIER_STRONGHOLD_DESCRIPTORS.
 */
export function ensureFrontierCenterpiecesRegistered() {
  ensureFrontierStrongholdsRegistered();
  return appendFrontierStrongholds(FRONTIER_CENTERPIECE_CATALOG);
}

// Auto-register on import alongside Wave 2 strongholds
ensureFrontierCenterpiecesRegistered();

const FAMILY_GARRISON_POOLS = Object.freeze({
  MAGE: Object.freeze({
    melee: Object.freeze([
      MOBILE_TYPES.Mage,
      MOBILE_TYPES.Battlemage,
      MOBILE_TYPES.Spellsword,
      MOBILE_TYPES.FireAtronach,
      MOBILE_TYPES.IronAtronach,
      MOBILE_TYPES.FleshAtronach,
      MOBILE_TYPES.IceAtronach,
      MOBILE_TYPES.Daedroth,
    ]),
    commander: Object.freeze([MOBILE_TYPES.Battlemage, MOBILE_TYPES.Sorcerer, MOBILE_TYPES.Mage]),
  }),
  DARK: Object.freeze({
    melee: Object.freeze([
      MOBILE_TYPES.Assassin,
      MOBILE_TYPES.Nightblade,
      MOBILE_TYPES.Sorcerer,
      MOBILE_TYPES.SkeletalWarrior,
      MOBILE_TYPES.Wraith,
      MOBILE_TYPES.Rogue,
    ]),
    commander: Object.freeze([MOBILE_TYPES.Assassin, MOBILE_TYPES.Nightblade, MOBILE_TYPES.Sorcerer]),
  }),
  KNIGHT: Object.freeze({
    melee: Object.freeze([
      MOBILE_TYPES.Knight,
      MOBILE_TYPES.Warrior,
      MOBILE_TYPES.Archer,
      MOBILE_TYPES.Spellsword,
      MOBILE_TYPES.Battlemage,
    ]),
    commander: Object.freeze([MOBILE_TYPES.Knight, MOBILE_TYPES.Warrior, MOBILE_TYPES.Battlemage]),
  }),
  MANR: Object.freeze({
    melee: Object.freeze([
      MOBILE_TYPES.SkeletalWarrior,
      MOBILE_TYPES.Ghost,
      MOBILE_TYPES.Wraith,
      MOBILE_TYPES.Vampire,
      MOBILE_TYPES.Zombie,
      MOBILE_TYPES.Sorcerer,
      MOBILE_TYPES.Nightblade,
    ]),
    commander: Object.freeze([MOBILE_TYPES.Vampire, MOBILE_TYPES.Wraith, MOBILE_TYPES.Sorcerer]),
  }),
});

/**
 * Generates deterministic T3 exterior garrison (`8-12` foes) for a Wave 3 centerpiece.
 * HARD INVARIANT: Layer 1 perches ONLY receive ranged types (`Archer`, `Mage`, `Battlemage`, `Spellsword`)
 * and NEVER receive melee-only foes or the Commander.
 *
 * @param {any} descriptor
 * @param {import('./frontierSpawnLayout.js').FrontierSpawnLayout} layout
 * @param {number} seed
 * @param {{ riskTier?: number }} [_opts]
 * @returns {Array<{ id: string, x: number, y: number, z: number, yaw: number, layer: 0|1, stage: 'outer'|'inner', mobileType: number, isCommander: boolean, role: string }>}
 */
export function buildCenterpieceGarrison(descriptor, layout, seed, _opts = {}) {
  const family = String(descriptor?.family ?? 'MAGE').toUpperCase();
  const poolSpec = /** @type {Record<string, any>} */ (FAMILY_GARRISON_POOLS)[family] ?? FAMILY_GARRISON_POOLS.MAGE;
  const s0 = (Number(seed) | 0) >>> 0;
  const ground = layout?.groundSpots ?? [];
  const perches = layout?.perches ?? [];
  if (ground.length === 0) return [];

  const targetTotal = 8 + (mix32(s0 ^ 0x2468ace1) % 5); // 8..12
  const layer1Count = perches.length > 0
    ? Math.min(perches.length, 1 + (mix32(s0 ^ 0x13579bdf) % 3)) // 1..3
    : 0;
  const layer0Count = Math.min(ground.length, Math.max(1, targetTotal - layer1Count));

  /** @type {Array<{ id: string, x: number, y: number, z: number, yaw: number, layer: 0|1, stage: 'outer'|'inner', mobileType: number, isCommander: boolean, role: string }>} */
  const out = [];
  const tag = String(descriptor?.id ?? descriptor?.blockName ?? 'CP');

  // 1. Layer 1 ranged-ONLY snipers (ALWAYS stage: 'outer', NEVER Commander)
  for (let i = 0; i < layer1Count; i++) {
    const p = perches[i];
    const h = mix32(s0 ^ Math.imul(i + 1, 0x517cc1b7));
    out.push({
      id: `${tag}:L1:${i}`,
      x: p.x,
      y: p.y,
      z: p.z,
      yaw: p.yaw,
      layer: 1,
      stage: 'outer',
      mobileType: FRONTIER_LAYER1_RANGED_TYPES[h % FRONTIER_LAYER1_RANGED_TYPES.length],
      isCommander: false,
      role: 'sniper',
    });
  }

  // 2. Layer 0 Commander (ALWAYS stage: 'inner') + balanced outer/inner guards
  const innerSpots = ground.filter((g) => g.stage === 'inner');
  const outerSpots = ground.filter((g) => g.stage === 'outer');
  const commanderSpot = innerSpots[0] ?? ground[0];
  const cmdHash = mix32(s0 ^ 0x7f4a7c15);
  out.push({
    id: `${tag}:L0:cmd`,
    x: commanderSpot.x,
    y: commanderSpot.y,
    z: commanderSpot.z,
    yaw: commanderSpot.yaw,
    layer: 0,
    stage: 'inner',
    mobileType: poolSpec.commander[cmdHash % poolSpec.commander.length],
    isCommander: true,
    role: 'commander',
  });

  const ordered = [];
  let oi = 0;
  let ii = innerSpots[0] === commanderSpot ? 1 : 0;
  while (ordered.length < layer0Count - 1 && (oi < outerSpots.length || ii < innerSpots.length)) {
    if (oi < outerSpots.length) ordered.push(outerSpots[oi++]);
    if (ordered.length < layer0Count - 1 && ii < innerSpots.length) ordered.push(innerSpots[ii++]);
  }
  for (const g of ground) {
    if (ordered.length >= layer0Count - 1) break;
    if (g === commanderSpot || ordered.includes(g)) continue;
    ordered.push(g);
  }

  for (let i = 0; i < ordered.length; i++) {
    const g = ordered[i];
    const h = mix32(s0 ^ Math.imul(i + 17, 0x9e3779b1));
    out.push({
      id: `${tag}:L0:${i}`,
      x: g.x,
      y: g.y,
      z: g.z,
      yaw: g.yaw,
      layer: 0,
      stage: g.stage,
      mobileType: poolSpec.melee[h % poolSpec.melee.length],
      isCommander: false,
      role: g.stage === 'inner' ? 'guard' : 'patrol',
    });
  }

  return out;
}

/**
 * Extracts ONLY `dfBlock.rmbBlock.subRecords[descriptor.subRecordIndex]` as a standalone
 * centered centerpiece structure (stripping #41901/#41902 wall signs, blacklisted models,
 * urban shop signs, and NPC/editor flats), returning the exact same data contract as
 * `buildFrontierRmbData` so pixelBuild and frontierHost mount both backends identically.
 *
 * @param {any} dfBlock
 * @param {(modelId: number) => any} getCpuMesh
 * @param {number} seed
 * @param {any} descriptor
 */
export function buildFrontierCenterpieceData(dfBlock, getCpuMesh, seed, descriptor) {
  const subIdx = Number(descriptor?.subRecordIndex);
  const subRecord = Number.isInteger(subIdx) ? dfBlock?.rmbBlock?.subRecords?.[subIdx] : null;
  if (!subRecord) return null;

  const blockName = String(descriptor?.blockName ?? descriptor?.block ?? dfBlock?.name ?? 'CENTERPIECE.RMB');
  const siteId = String(descriptor?.id ?? `${blockName}#${subIdx}`);

  /** @type {Array<{ modelId: string, modelIdNum: number, matrix: Float32Array, cpu: any }>} */
  const rawModels = [];
  let minX = Infinity;
  let maxX = -Infinity;
  let minY = Infinity;
  let maxY = -Infinity;
  let minZ = Infinity;
  let maxZ = -Infinity;

  for (const obj of subRecord.exterior?.block3dObjectRecords ?? []) {
    const idNum = Number(obj.modelIdNum);
    if (isCenterpieceSkippedModel(idNum)) continue;
    const cpu = getCpuMesh?.(idNum) ?? null;
    if (!cpu || !cpu.positions?.length) continue;
    const M = trs(
      obj.xPos * GLOBAL_SCALE,
      -obj.yPos * GLOBAL_SCALE,
      obj.zPos * GLOBAL_SCALE,
      -obj.xRotation / ROTATION_DIVISOR,
      -obj.yRotation / ROTATION_DIVISOR,
      -obj.zRotation / ROTATION_DIVISOR,
      ...modelScaleVector(obj),
    );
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

  if (rawModels.length === 0) return null;

  const centerX = (minX + maxX) * 0.5;
  // In Daggerfall .RMB space y = 0 is ground level; WorldDataReplacement mods (e.g. Beautiful Cities)
  // place lower chimney/foundation segments at y < 0 so they hide below terrain. Never hoist the building
  // up to lift underground sub-models onto y = 0; only drop models if the entire sub-record sits above y = 0.
  const baseY = Math.max(0, minY);
  const centerZ = (minZ + maxZ) * 0.5;

  for (const pm of rawModels) {
    pm.matrix[12] -= centerX;
    pm.matrix[13] -= baseY;
    pm.matrix[14] -= centerZ;
  }

  // Extract exterior flats belonging to this sub-record, plus any nearby block 210.* lights in its tight pad
  /** @type {Array<{ archive: number, record: number, pos: [number, number, number] }>} */
  const flats = [];
  /** @type {Array<{ archive: number, record: number, pos: [number, number, number] }>} */
  const allLights = [];

  for (const obj of subRecord.exterior?.blockFlatObjectRecords ?? []) {
    const arch = Number(obj.textureArchive);
    const rec = Number(obj.textureRecord);
    if (isNpcOrUrbanFlat({ archive: arch, factionID: obj.factionID })) continue;
    const fx = obj.xPos * GLOBAL_SCALE - centerX;
    const fy = Math.max(0, (-obj.yPos + BLOCK_FLATS_OFFSET_Y) * GLOBAL_SCALE - baseY);
    const fz = obj.zPos * GLOBAL_SCALE - centerZ;
    /** @type {[number, number, number]} */
    const pos = [fx, fy, fz];
    flats.push({ archive: arch, record: rec, pos });
    if (arch === LIGHTS_ARCHIVE) {
      allLights.push({ archive: arch, record: rec, pos: [fx, fy + 1.1, fz] });
    }
  }

  // Pull up to <= 4 archive-210 misc lights that stand immediately adjacent (within 3m) to this sub-record's footprint
  const subX = (subRecord.xPos ?? 0) * GLOBAL_SCALE;
  const subZ = (RMB_DIMENSION - (subRecord.zPos ?? 0)) * GLOBAL_SCALE;
  const subRotRad = (-(subRecord.yRotation ?? 0) / ROTATION_DIVISOR) * (Math.PI / 180);
  const cosInv = Math.cos(-subRotRad);
  const sinInv = Math.sin(-subRotRad);
  const halfX = (maxX - minX) * 0.5 + 3.0;
  const halfZ = (maxZ - minZ) * 0.5 + 3.0;

  for (const f of collectMiscFlats(dfBlock)) {
    if (f.archive !== LIGHTS_ARCHIVE || isNpcOrUrbanFlat(f)) continue;
    const rx = f.x - subX;
    const rz = f.z - subZ;
    // Transform block-space misc light into subRecord local frame
    const lx = rx * cosInv + rz * sinInv - centerX;
    const lz = -rx * sinInv + rz * cosInv - centerZ;
    if (Math.abs(lx) <= halfX && Math.abs(lz) <= halfZ) {
      const ly = Math.max(0, f.y - baseY);
      /** @type {[number, number, number]} */
      const pos = [lx, ly, lz];
      flats.push({ archive: f.archive, record: f.record, pos });
      allLights.push({ archive: f.archive, record: f.record, pos: [lx, ly + 1.1, lz] });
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

  const layout = extractFrontierSpawnLayout(siteId, rawModels, extractedDoors, lights);
  const garrison = buildCenterpieceGarrison(descriptor, layout, seed);

  const sb = layout.strongboxSpot;
  const strongbox = {
    pos: /** @type {[number, number, number]} */ ([sb.x, sb.y, sb.z]),
    yaw: sb.yaw,
    aabb: {
      min: /** @type {[number, number, number]} */ ([sb.x - 0.65, sb.y, sb.z - 0.65]),
      max: /** @type {[number, number, number]} */ ([sb.x + 0.65, sb.y + 1.1, sb.z + 0.65]),
    },
    seed: mix32((Number(seed) | 0) ^ 0x5a5a5a5a),
    lockValue: 14,
  };

  return {
    id: siteId,
    blockName,
    subRecordIndex: subIdx,
    family: descriptor?.family ?? 'MAGE',
    name: descriptor?.name ?? siteId,
    restyleSet: descriptor?.restyleSet ?? 37,
    interiorType: descriptor?.interiorType ?? 'mage_tower',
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
 * Unified Mini-Dungeon Blueprint v1 interior builder supporting ALL 7 Frontier interior types:
 * Wave 2 (`cast_keep`, `ruin_crypt`, `pala_citadel`) and Wave 3 (`mage_tower`, `dark_sanctum`,
 * `knight_hall`, `haunted_manor`).
 *
 * @param {{ id?: string, blockName?: string, family?: string, name?: string, restyleSet?: number, interiorType?: string }} sh
 */
export function buildUnifiedFrontierInteriorBlueprint(sh) {
  const iType = String(sh?.interiorType ?? '').toLowerCase();
  const fam = String(sh?.family ?? '').toUpperCase();

  if (iType === 'cast_keep' || iType === 'ruin_crypt' || iType === 'pala_citadel' ||
      (!iType && (fam === 'CAST' || fam === 'RUIN' || fam === 'PALA'))) {
    return buildRmbInteriorBlueprint(sh);
  }

  const rawTag = String(sh?.id ?? sh?.blockName ?? 'centerpiece').replace(/\.rmb$/i, '').toLowerCase();
  const safeId = `frontier_${rawTag.replace(/[^a-z0-9_-]/g, '_')}`;

  if (iType === 'mage_tower' || fam === 'MAGE') {
    const restyleSet = Number.isInteger(sh?.restyleSet) ? sh.restyleSet : 37;
    return {
      schemaVersion: 1,
      id: safeId,
      kind: 'underground',
      name: `${sh?.name ?? 'Arcane Spire'} Sanctum`,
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
          [-1, 2], [1, 2], [-1, 3], [0, 3], [1, 3],
          [-2, 3], [2, 3],
          [-1, 4], [0, 4], [1, 4],
          [0, 5], [-1, 6], [0, 6], [1, 6],
        ],
        props: [
          { modelId: 74082, cell: [0, 3], dx: 0, dz: 0, yawDeg: 0 },
          { modelId: 62328, cell: [-2, 3], dx: -0.4, dz: 0, yawDeg: 0 },
          { modelId: 62328, cell: [2, 3], dx: 0.4, dz: 0, yawDeg: 180 },
          { modelId: 74091, cell: [0, 6], dx: 0, dz: 0.1, yawDeg: 0 },
        ],
        flats: [
          { archive: 210, record: 0, cell: [0, 1], dx: -0.85, dy: 0, dz: 0.2 },
          { archive: 210, record: 0, cell: [-1, 3], dx: -0.7, dy: 0, dz: 0.4 },
          { archive: 210, record: 0, cell: [1, 3], dx: 0.7, dy: 0, dz: 0.4 },
          { archive: 210, record: 0, cell: [0, 5], dx: 0.85, dy: 0, dz: 0.2 },
        ],
        spawnPoints: [
          { cell: [-1, 2], dx: 0, dz: 0 },
          { cell: [1, 2], dx: 0, dz: 0 },
          { cell: [-2, 3], dx: 0.3, dz: 0 },
          { cell: [2, 3], dx: -0.3, dz: 0 },
          { cell: [-1, 4], dx: 0, dz: 0 },
          { cell: [1, 4], dx: 0, dz: 0 },
          { cell: [0, 5], dx: 0, dz: 0.2 },
        ],
      },
      containers: [
        { id: 'stronghold_hoard', role: 'main', where: 'interior', modelId: 41811, cell: [0, 6], dx: 0, dy: 0, dz: 0.8, yawDeg: 180, lootBias: 1.9 },
        { id: 'stronghold_side', role: 'side', where: 'interior', modelId: 41813, cell: [-1, 6], dx: -0.4, dy: 0, dz: 0.6, yawDeg: 90, lootBias: 1.2 },
      ],
      encounters: {
        count: [5, 7],
        groups: [
          {
            id: 'mage_conclave',
            weight: 5,
            leader: { mobile: 'Battlemage', minLevel: 5, chance: 1.0 },
            pool: [
              { mobile: 'Mage', weight: 4 },
              { mobile: 'Spellsword', weight: 3 },
              { mobile: 'Battlemage', weight: 2 },
              { mobile: 'FireAtronach', weight: 2 },
              { mobile: 'IronAtronach', weight: 1 },
              { mobile: 'Daedroth', weight: 1 },
            ],
          },
        ],
      },
    };
  }

  if (iType === 'dark_sanctum' || fam === 'DARK') {
    const restyleSet = Number.isInteger(sh?.restyleSet) ? sh.restyleSet : 40;
    return {
      schemaVersion: 1,
      id: safeId,
      kind: 'underground',
      name: `${sh?.name ?? 'Dark Sanctum'} Inner Vault`,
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
          [-1, 2], [-2, 2], [-2, 3], [-2, 4],
          [1, 2], [2, 2], [2, 3], [2, 4],
          [-1, 4], [0, 4], [1, 4],
          [0, 5], [0, 6],
        ],
        props: [
          { modelId: 74229, cell: [-2, 3], dx: -0.4, dz: 0.2, yawDeg: 90 },
          { modelId: 74229, cell: [2, 3], dx: 0.4, dz: 0.2, yawDeg: 270 },
          { modelId: 74091, cell: [0, 6], dx: 0, dz: 0.1, yawDeg: 0 },
        ],
        flats: [
          { archive: 210, record: 0, cell: [0, 1], dx: -0.85, dy: 0, dz: 0.2 },
          { archive: 210, record: 0, cell: [-2, 4], dx: -0.5, dy: 0, dz: 0.4 },
          { archive: 210, record: 0, cell: [2, 4], dx: 0.5, dy: 0, dz: 0.4 },
          { archive: 210, record: 0, cell: [0, 6], dx: 0.8, dy: 0, dz: 0.3 },
        ],
        spawnPoints: [
          { cell: [-1, 2], dx: 0, dz: 0 },
          { cell: [1, 2], dx: 0, dz: 0 },
          { cell: [-2, 3], dx: 0.3, dz: 0 },
          { cell: [2, 3], dx: -0.3, dz: 0 },
          { cell: [-1, 4], dx: 0, dz: 0 },
          { cell: [1, 4], dx: 0, dz: 0 },
          { cell: [0, 5], dx: 0, dz: 0.2 },
        ],
      },
      containers: [
        { id: 'stronghold_hoard', role: 'main', where: 'interior', modelId: 41811, cell: [0, 6], dx: 0, dy: 0, dz: 0.8, yawDeg: 180, lootBias: 1.9 },
        { id: 'stronghold_side', role: 'side', where: 'interior', modelId: 41813, cell: [-2, 4], dx: -0.3, dy: 0, dz: 0.5, yawDeg: 0, lootBias: 1.2 },
      ],
      encounters: {
        count: [5, 7],
        groups: [
          {
            id: 'dark_cult',
            weight: 5,
            leader: { mobile: 'Assassin', minLevel: 5, chance: 1.0 },
            pool: [
              { mobile: 'Assassin', weight: 3 },
              { mobile: 'Nightblade', weight: 4 },
              { mobile: 'Sorcerer', weight: 2 },
              { mobile: 'SkeletalWarrior', weight: 2 },
              { mobile: 'Wraith', weight: 2 },
            ],
          },
        ],
      },
    };
  }

  if (iType === 'haunted_manor' || fam === 'MANR') {
    const restyleSet = Number.isInteger(sh?.restyleSet) ? sh.restyleSet : 19;
    return {
      schemaVersion: 1,
      id: safeId,
      kind: 'underground',
      name: `${sh?.name ?? 'Haunted Manor'} Halls`,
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
          [0, 5], [0, 6],
        ],
        props: [
          { modelId: 74069, cell: [-2, 3], dx: -0.4, dz: 0.2, yawDeg: 90 },
          { modelId: 74071, cell: [2, 3], dx: 0.4, dz: 0.2, yawDeg: 270 },
          { modelId: 41731, cell: [-1, 4], dx: -0.5, dz: 0.2, yawDeg: 0 },
          { modelId: 41731, cell: [1, 4], dx: 0.5, dz: 0.2, yawDeg: 180 },
        ],
        flats: [
          { archive: 210, record: 0, cell: [0, 1], dx: -0.85, dy: 0, dz: 0.2 },
          { archive: 210, record: 0, cell: [-1, 3], dx: -0.7, dy: 0, dz: 0.3 },
          { archive: 210, record: 0, cell: [1, 3], dx: 0.7, dy: 0, dz: 0.3 },
          { archive: 210, record: 0, cell: [0, 6], dx: 0.8, dy: 0, dz: 0.3 },
        ],
        spawnPoints: [
          { cell: [-1, 2], dx: 0, dz: 0 },
          { cell: [1, 2], dx: 0, dz: 0 },
          { cell: [-2, 3], dx: 0.2, dz: 0 },
          { cell: [2, 3], dx: -0.2, dz: 0 },
          { cell: [0, 3], dx: 0, dz: 0.2 },
          { cell: [-1, 4], dx: 0.2, dz: 0 },
          { cell: [0, 5], dx: 0, dz: 0.2 },
        ],
      },
      containers: [
        { id: 'stronghold_hoard', role: 'main', where: 'interior', modelId: 41811, cell: [0, 6], dx: 0, dy: 0, dz: 0.8, yawDeg: 180, lootBias: 1.85 },
        { id: 'stronghold_side', role: 'side', where: 'interior', modelId: 41813, cell: [-2, 3], dx: -0.2, dy: 0, dz: -0.5, yawDeg: 0, lootBias: 1.15 },
      ],
      encounters: {
        count: [5, 7],
        groups: [
          {
            id: 'haunted_manor_undead',
            weight: 5,
            leader: { mobile: 'Vampire', minLevel: 6, chance: 1.0 },
            pool: [
              { mobile: 'SkeletalWarrior', weight: 3 },
              { mobile: 'Ghost', weight: 3 },
              { mobile: 'Wraith', weight: 3 },
              { mobile: 'Vampire', weight: 2 },
              { mobile: 'Sorcerer', weight: 2 },
            ],
          },
        ],
      },
    };
  }

  // knight_hall (restyleSet 63)
  const restyleSet = Number.isInteger(sh?.restyleSet) ? sh.restyleSet : 63;
  return {
    schemaVersion: 1,
    id: safeId,
    kind: 'underground',
    name: `${sh?.name ?? 'Chapterhouse'} Great Hall`,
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
        { modelId: 41834, cell: [-2, 2], dx: -0.5, dz: -0.4, yawDeg: 15 },
        { modelId: 41818, cell: [2, 2], dx: 0.5, dz: -0.4, yawDeg: 45 },
        { modelId: 62323, cell: [0, 6], dx: 0, dz: 0.1, yawDeg: 180 },
      ],
      flats: [
        { archive: 210, record: 0, cell: [0, 1], dx: -0.85, dy: 0, dz: 0.2 },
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
      ],
    },
    containers: [
      { id: 'stronghold_hoard', role: 'main', where: 'interior', modelId: 41811, cell: [0, 6], dx: 0, dy: 0, dz: 0.8, yawDeg: 180, lootBias: 1.9 },
      { id: 'stronghold_side', role: 'side', where: 'interior', modelId: 41813, cell: [-1, 6], dx: -0.4, dy: 0, dz: 0.6, yawDeg: 90, lootBias: 1.15 },
    ],
    encounters: {
      count: [5, 7],
      groups: [
        {
          id: 'deserter_knights',
          weight: 5,
          leader: { mobile: 'Knight', minLevel: 5, chance: 1.0 },
          pool: [
            { mobile: 'Knight', weight: 4 },
            { mobile: 'Warrior', weight: 4 },
            { mobile: 'Archer', weight: 2 },
            { mobile: 'Spellsword', weight: 2 },
            { mobile: 'Battlemage', weight: 2 },
          ],
        },
      ],
    },
  };
}

/**
 * Unified interior roster builder supporting ALL 7 Frontier interior types:
 * - Wave 2: `CAST`/`PALA` (`5-8`), `RUIN` (`4-6`)
 * - Wave 3: `MAGE`/`DARK`/`KNIGHT`/`MANR` (`5-7`)
 *
 * @param {{ family?: string, interiorType?: string }} sh
 * @param {number} seed
 * @returns {Array<{ mobileType: number, isLeader: boolean }>}
 */
export function buildUnifiedFrontierInteriorRoster(sh, seed) {
  const iType = String(sh?.interiorType ?? '').toLowerCase();
  const fam = String(sh?.family ?? '').toUpperCase();
  if (iType === 'cast_keep' || iType === 'ruin_crypt' || iType === 'pala_citadel' ||
      (!iType && (fam === 'CAST' || fam === 'RUIN' || fam === 'PALA'))) {
    return buildRmbInteriorRoster(sh, seed);
  }
  const poolSpec = /** @type {Record<string, any>} */ (FAMILY_GARRISON_POOLS)[fam] ?? FAMILY_GARRISON_POOLS.MAGE;
  const s0 = (Number(seed) | 0) >>> 0;
  const count = 5 + (mix32(s0 ^ 0x81818181) % 3); // 5..7
  /** @type {Array<{ mobileType: number, isLeader: boolean }>} */
  const roster = [];
  for (let i = 0; i < count; i++) {
    const h = mix32(s0 ^ Math.imul(i + 5, 0x2c1b3c6d));
    if (i === count - 1) {
      roster.push({ mobileType: poolSpec.commander[h % poolSpec.commander.length], isLeader: true });
    } else {
      roster.push({ mobileType: poolSpec.melee[h % poolSpec.melee.length], isLeader: false });
    }
  }
  return roster;
}

export {
  buildUnifiedFrontierInteriorBlueprint as buildFrontierInteriorBlueprint,
  buildUnifiedFrontierInteriorRoster as buildFrontierInteriorRoster,
};
