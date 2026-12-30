// @ts-check
// Canonical Frontier registry: shared blacklist (blocks + models) and site descriptors
// for prefab sites (Wave 1) and reserved stronghold slots (Wave 2/3).

import { EXPANDED_STOCK_PREFABS, HOSTILE_PREFAB_IDS, KIT_PREFABS } from '../worldOfDaggerfall/wodExpandedPrefabs.js';

export const FRONTIER_ROADSIDE_TAN_MAX = Math.tan((8 * Math.PI) / 180); // <= 8 deg roadside
export const FRONTIER_WILD_TAN_MAX = Math.tan((12 * Math.PI) / 180); // <= 12 deg wilderness
export const FRONTIER_STRONGHOLD_TAN_MAX = Math.tan((7 * Math.PI) / 180); // <= 7 deg .RMB strongholds

/** Block-name prefixes permanently excluded from procedural Frontier strongholds. */
export const FRONTIER_BLACKLIST_PREFIXES = Object.freeze([
  'CUST',
  'SENT',
  'WYRS',
  'WITC',
  'SHIP',
  'DFBL',
  'BLOC',
  'ZLND',
]);

/** Explicit main-story aliases, broken castle/ruin/manor blocks, and Bethesda dev-garbage blocks. */
export const FRONTIER_BLACKLIST_BLOCKS = Object.freeze(new Set([
  // Story aliases
  'DIR.RMB',
  'LLU.RMB',
  'LYSAN.RMB',
  'ORS.RMB',
  'SCO.RMB',
  'SHE.RMB',
  'WOODB.RMB',
  'WOODG.RMB',
  'WAY0.RMB',
  'WAY1.RMB',
  'WAY2.RMB',
  'WAY3.RMB',
  'WAY4.RMB',
  'WAY5.RMB',
  'WAY6.RMB',
  'WAY7.RMB',
  'WAY8.RMB',
  'SENT0.RMB',
  'SENT1.RMB',
  'SENT2.RMB',
  'SENT3.RMB',
  'SENT4.RMB',
  'SENT5.RMB',
  'SENT6.RMB',
  'SENT7.RMB',
  'SENTNL29.RMB',
  'BACKUP.RMB',
  // Story / broken castle, palace, ruin, and manor sub-records
  'CASTAA00.RMB',
  'CASTAA01.RMB',
  'CASTAA02.RMB',
  'CASTAA03.RMB',
  'CASTAA04.RMB',
  'CASTAA05.RMB',
  'CASTAA06.RMB',
  'CASTAA07.RMB',
  'CASTAA08.RMB',
  'CASTAA09.RMB',
  'PALAGA04.RMB',
  'RUINAA04.RMB',
  'RUINAA12.RMB',
  'MANRGM00#10',
  'MANRBM00#10',
  // Bethesda dev-garbage blocks
  'TEST.RMB',
  'TMP.RMB',
  'FOO.RMB',
  'FOOBAR.RMB',
  'FOOBGR.RMB',
  'SHIT.RMB',
  'ZZZZZZZ.RMB',
  'AAANEW.RMB',
  'AVI.RMB',
  'HAL.RMB',
  'BRUCE.RMB',
  'LROTAT.RMB',
  'SI.RMB',
  'NASYLUM.RMB',
  'EPTMPLT.RMB',
  'EPCAS3.RMB',
  'BLOCK5.RMB',
  'TEMP.RMB',
  'TEMPAA00.RMB',
]));

/** Main-story and single-sided / broken 3D model IDs excluded from Frontier geometry. */
export const FRONTIER_BLACKLIST_MODELS = Object.freeze(new Set([
  500,
  457,
  454,
  455,
  456,
  452,
  453,
  730,
  726,
  727,
  728,
  729,
  716,
  43000,
  43002,
  41214,
  41409,
  41227,
  62112,
  42514,
  41005,
  21107,
  41325,
]));

/**
 * Checks whether an RMB block name (or `BLOCK#record` sub-record) is blacklisted for Frontier use.
 * @param {string|null|undefined} blockName
 * @returns {boolean}
 */
export function isBlacklistedFrontierBlock(blockName) {
  if (typeof blockName !== 'string') return false;
  const raw = blockName.trim().toUpperCase();
  if (!raw) return false;
  if (FRONTIER_BLACKLIST_BLOCKS.has(raw)) return true;
  const normalizedSub = raw.replace('.RMB#', '#');
  if (FRONTIER_BLACKLIST_BLOCKS.has(normalizedSub)) return true;
  const base = raw.split('#')[0];
  const baseWithExt = base.endsWith('.RMB') ? base : `${base}.RMB`;
  if (FRONTIER_BLACKLIST_BLOCKS.has(base) || FRONTIER_BLACKLIST_BLOCKS.has(baseWithExt)) return true;
  for (const prefix of FRONTIER_BLACKLIST_PREFIXES) {
    if (base.startsWith(prefix)) return true;
  }
  return false;
}

/**
 * Checks whether an ARCH3D model ID is blacklisted for Frontier use.
 * @param {number|string|null|undefined} modelId
 * @returns {boolean}
 */
export function isBlacklistedFrontierModel(modelId) {
  if (modelId == null || modelId === '') return false;
  const id = typeof modelId === 'number' ? modelId : Number(String(modelId).trim());
  return Number.isFinite(id) && FRONTIER_BLACKLIST_MODELS.has(id);
}

/**
 * @typedef {Object} FrontierDescriptor
 * @property {string} id
 * @property {'prefab'|'rmb'|'centerpiece'} backend
 * @property {'roadside'|'wild'|'both'} role
 * @property {'outpost'|'camp'|'fort'|'ruin'|'shrine'|'landmark'|'stronghold'} tier
 * @property {boolean} compact
 * @property {boolean} hostile
 * @property {number} maxSlopeTan
 * @property {number} skirtTiles
 * @property {string} [block]
 * @property {string} [blockName]
 * @property {number} [subRecordIndex]
 * @property {string} [family]
 * @property {string} [name]
 * @property {number} [tierRank]
 * @property {number} [spanX]
 * @property {number} [spanZ]
 * @property {number} [spanM]
 * @property {readonly [number, number, number]} [centerOffset]
 * @property {number} [restyleSet]
 * @property {string} [interiorType]
 * @property {readonly string[]} [provinces]
 * @property {number[]} [modelIds]
 * @property {number} [width]
 * @property {number} [height]
 * @property {number} [weight]
 * @property {((seed: number, opts?: { yawRad?: number }) => any)} [build]
 */

/** @type {Record<string, { role: 'roadside'|'wild'|'both', tier: 'outpost'|'camp'|'fort'|'ruin'|'shrine'|'landmark', maxSlopeTan: number }>} */
const KIT_META = Object.freeze({
  DFF_WOD_Watchtower_01: { role: 'roadside', tier: 'outpost', maxSlopeTan: FRONTIER_ROADSIDE_TAN_MAX },
  DFF_WOD_TimberOutpost_01: { role: 'roadside', tier: 'outpost', maxSlopeTan: FRONTIER_ROADSIDE_TAN_MAX },
  DFF_WOD_TimberOutpost_Hostile: { role: 'wild', tier: 'camp', maxSlopeTan: FRONTIER_WILD_TAN_MAX },
  DFF_WOD_SignalRuin_01: { role: 'wild', tier: 'ruin', maxSlopeTan: FRONTIER_WILD_TAN_MAX },
  DFF_WOD_SignalRuin_Empty: { role: 'roadside', tier: 'ruin', maxSlopeTan: FRONTIER_ROADSIDE_TAN_MAX },
  DFF_WOD_Waystation_01: { role: 'roadside', tier: 'outpost', maxSlopeTan: FRONTIER_ROADSIDE_TAN_MAX },
  DFF_WOD_Waystation_Empty: { role: 'roadside', tier: 'ruin', maxSlopeTan: FRONTIER_ROADSIDE_TAN_MAX },
  DFF_WOD_Sanctuary_01: { role: 'both', tier: 'shrine', maxSlopeTan: FRONTIER_ROADSIDE_TAN_MAX },
  DFF_WOD_Monolith_01: { role: 'both', tier: 'landmark', maxSlopeTan: FRONTIER_WILD_TAN_MAX },
});

/**
 * Classifies one of the 17 curated stock WoD prefabs into Frontier descriptor metadata.
 * @param {string} id
 * @returns {FrontierDescriptor}
 */
function stockDescriptor(id) {
  if (id === 'WOD_Shrine_Dibella_01') {
    return Object.freeze({
      id,
      backend: 'prefab',
      role: 'both',
      tier: 'shrine',
      compact: false,
      hostile: false,
      maxSlopeTan: FRONTIER_ROADSIDE_TAN_MAX,
      skirtTiles: 3,
    });
  }
  const isFort = id.startsWith('WOD_BanditFort_');
  const isRuin = id.startsWith('WOD_Ruins_');
  const isNature = id.startsWith('WOD_Nature_');
  return Object.freeze({
    id,
    backend: 'prefab',
    role: 'wild',
    tier: isFort ? 'fort' : isRuin ? 'ruin' : isNature ? 'landmark' : 'camp',
    compact: !isFort && !isRuin,
    hostile: HOSTILE_PREFAB_IDS.has(id),
    maxSlopeTan: FRONTIER_WILD_TAN_MAX,
    skirtTiles: 3,
  });
}

/** @type {readonly FrontierDescriptor[]} */
export const FRONTIER_PREFAB_DESCRIPTORS = Object.freeze([
  ...Object.keys(KIT_PREFABS).map((id) => {
    const kit = /** @type {Record<string, any>} */ (KIT_PREFABS)[id];
    const meta = KIT_META[id] ?? { role: 'wild', tier: 'landmark', maxSlopeTan: FRONTIER_WILD_TAN_MAX };
    return Object.freeze({
      id,
      backend: /** @type {'prefab'} */ ('prefab'),
      role: meta.role,
      tier: meta.tier,
      compact: !!kit.compact,
      hostile: !!kit.hostile,
      maxSlopeTan: meta.maxSlopeTan,
      skirtTiles: 3,
    });
  }),
  ...EXPANDED_STOCK_PREFABS.map(stockDescriptor),
]);

/** Reserved stronghold descriptors (empty in Wave 1, populated in Wave 2/3 via registerFrontierStrongholds). @type {FrontierDescriptor[]} */
export const FRONTIER_STRONGHOLD_DESCRIPTORS = [];

/** @type {Map<string, FrontierDescriptor>} */
const _prefabById = new Map(FRONTIER_PREFAB_DESCRIPTORS.map((d) => [d.id, d]));

/**
 * Validates and freezes a Frontier stronghold / centerpiece descriptor against block,
 * sub-record, and model blacklists.
 * @param {FrontierDescriptor} raw
 * @returns {FrontierDescriptor|null}
 */
function sanitizeStrongholdDescriptor(raw) {
  if (!raw || typeof raw.id !== 'string' || !raw.id) return null;
  const blockRef = raw.block ?? raw.blockName;
  if (blockRef && isBlacklistedFrontierBlock(blockRef)) {
    throw new Error(`Frontier stronghold "${raw.id}" references blacklisted block "${blockRef}"`);
  }
  if (blockRef && Number.isInteger(raw.subRecordIndex)) {
    const baseNoExt = blockRef.trim().toUpperCase().replace(/\.RMB$/i, '');
    const subRef = `${baseNoExt}#${raw.subRecordIndex}`;
    if (isBlacklistedFrontierBlock(subRef)) {
      throw new Error(`Frontier stronghold "${raw.id}" references blacklisted sub-record "${subRef}"`);
    }
  }
  if (isBlacklistedFrontierBlock(raw.id)) {
    throw new Error(`Frontier stronghold "${raw.id}" has blacklisted id "${raw.id}"`);
  }
  if (Array.isArray(raw.modelIds)) {
    for (const mid of raw.modelIds) {
      if (isBlacklistedFrontierModel(mid)) {
        throw new Error(`Frontier stronghold "${raw.id}" references blacklisted model "${mid}"`);
      }
    }
  }
  return Object.freeze({
    ...raw,
    skirtTiles: Number.isFinite(raw.skirtTiles) && raw.skirtTiles > 0 ? raw.skirtTiles : 3,
    maxSlopeTan: Number.isFinite(raw.maxSlopeTan) && raw.maxSlopeTan > 0 ? raw.maxSlopeTan : FRONTIER_WILD_TAN_MAX,
  });
}

/**
 * Registers Wave 2/3 stronghold descriptors in place, enforcing the Frontier block/model blacklist.
 * @param {readonly FrontierDescriptor[]} list
 * @returns {FrontierDescriptor[]}
 */
export function registerFrontierStrongholds(list) {
  const next = [];
  const seen = new Set();
  for (const raw of list ?? []) {
    const clean = sanitizeStrongholdDescriptor(raw);
    if (!clean || seen.has(clean.id)) continue;
    seen.add(clean.id);
    next.push(clean);
  }
  FRONTIER_STRONGHOLD_DESCRIPTORS.length = 0;
  FRONTIER_STRONGHOLD_DESCRIPTORS.push(...next);
  return FRONTIER_STRONGHOLD_DESCRIPTORS;
}

/**
 * Appends Frontier stronghold / centerpiece descriptors into FRONTIER_STRONGHOLD_DESCRIPTORS,
 * deduplicating by `id` while enforcing block, sub-record, and model blacklists.
 * @param {readonly FrontierDescriptor[]} list
 * @returns {FrontierDescriptor[]}
 */
export function appendFrontierStrongholds(list) {
  const seen = new Set(FRONTIER_STRONGHOLD_DESCRIPTORS.map((d) => d.id));
  for (const raw of list ?? []) {
    const clean = sanitizeStrongholdDescriptor(raw);
    if (!clean || seen.has(clean.id)) continue;
    seen.add(clean.id);
    FRONTIER_STRONGHOLD_DESCRIPTORS.push(clean);
  }
  return FRONTIER_STRONGHOLD_DESCRIPTORS;
}

/**
 * Returns all currently registered Frontier descriptors (prefabs + strongholds).
 * @returns {FrontierDescriptor[]}
 */
export function listFrontierDescriptors() {
  return [...FRONTIER_PREFAB_DESCRIPTORS, ...FRONTIER_STRONGHOLD_DESCRIPTORS];
}

/**
 * Looks up a Frontier descriptor by ID across prefabs and strongholds.
 * @param {string} id
 * @returns {FrontierDescriptor|null}
 */
export function getFrontierDescriptor(id) {
  const hit = _prefabById.get(id);
  if (hit) return hit;
  for (const d of FRONTIER_STRONGHOLD_DESCRIPTORS) {
    if (d.id === id) return d;
  }
  return null;
}
