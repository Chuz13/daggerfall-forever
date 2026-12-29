// @ts-check
// Pillar 2: 6 dry-land kit-bashed World of Daggerfall prefabs + 19 usable stock civilization prefabs.
// Strictly preserves Pillar 1 silhouette exclusivity (860, 859, 43800, 43202, 43204 reserved for Pillar 1).
// Guarantees <= 40 models, <= 3 lights, <= 6 hostile spawners on every returned prefab.

import { WOD_PREFAB_TEXTS } from './wodPrefabTexts.js';
import { loadLocationPrefab } from './wodLocationData.js';

export const EXPANDED_MAX_MODELS = 40;
export const EXPANDED_MAX_LIGHTS = 3;
export const EXPANDED_MAX_HOSTILE_SPAWNERS = 6;

const HOSTILE_ARCHIVES = new Set(['479', '457', '478']);
const ONE = Object.freeze({ x: 1, y: 1, z: 1 });
const ID_ROT = Object.freeze({ x: 0, y: 0, z: 0, w: 1 });

function quatY(rad) {
  const h = rad * 0.5;
  return { x: 0, y: Math.sin(h), z: 0, w: Math.cos(h) };
}

function mulQuat(a, b) {
  return {
    x: a.w * b.x + a.x * b.w + a.y * b.z - a.z * b.y,
    y: a.w * b.y - a.x * b.z + a.y * b.w + a.z * b.x,
    z: a.w * b.z + a.x * b.y - a.y * b.x + a.z * b.w,
    w: a.w * b.w - a.x * b.x - a.y * b.y - a.z * b.z,
  };
}

function obj(type, name, objectID, x, y, z, yawRad = 0, scale = ONE, optional = false) {
  return {
    type,
    name,
    objectID,
    pos: { x, y, z },
    rot: yawRad ? quatY(yawRad) : { ...ID_ROT },
    scale: { x: scale.x, y: scale.y, z: scale.z },
    optional,
  };
}

/** Curated 17 usable stock WoD civilization prefabs (excludes 95-model BanditFort_03, raw docks, and single-sided BanditCamp_07/08). */
export const EXPANDED_STOCK_PREFABS = Object.freeze([
  'WOD_BanditCamp_01',
  'WOD_BanditCamp_02',
  'WOD_BanditCamp_03',
  'WOD_BanditCamp_04',
  'WOD_BanditCamp_05',
  'WOD_BanditCamp_06',
  'WOD_BanditCamp_09',
  'WOD_BanditFort_01',
  'WOD_BanditFort_02',
  'WOD_Ruins_01',
  'WOD_Ruins_02',
  'WOD_Ruins_03',
  'WOD_Ruins_04',
  'WOD_Ruins_05',
  'WOD_Ruins_06',
  'WOD_Nature_01',
  'WOD_Shrine_Dibella_01',
]);

const STOCK_MODEL_SWAP = Object.freeze({
  '62112': '43506', // 100% single-sided flat wall -> 12.8m solid ruined stone wall
  '41214': '41241', // 100% open-back wagon -> closed-back supply wagon
});
const STOCK_MODEL_DROP = Object.freeze(new Set([
  '42514', // 0-thickness 100% single-sided paper quad (WOD_Ruins_05)
  '41005', // 100% single-sided flat prop (WOD_Ruins_01/02)
  '21107', // 48% single-sided prop (WOD_Ruins_02)
  '41325', // 66% single-sided prop (WOD_Ruins_03)
]));

/** Kit-bashed prefab definitions (+Z is the front apron facing the road before yaw rotation). */
export const KIT_PREFABS = Object.freeze({
  DFF_WOD_Watchtower_01: Object.freeze({
    width: 3,
    height: 4,
    compact: false,
    hostile: false,
    obj: [
      obj(0, '853', 1, 9.6, 0, 8.8),
      obj(1, '210.20', 2, 9.6, 0, 20.2),
      obj(0, '41834', 3, 4.2, 0, 19.6, 0.3, ONE, true),
      obj(0, '41832', 4, 15.0, 0, 19.6, -0.4, ONE, true),
      obj(1, '483.0', 5, 6.4, 0, 22.2, 0),
      obj(1, '483.0', 6, 12.8, 0, 22.2, 0),
    ],
  }),
  DFF_WOD_TimberOutpost_01: Object.freeze({
    width: 3,
    height: 3,
    compact: true,
    hostile: false,
    obj: [
      obj(0, '41227', 1, 9.6, 0, 6.8),
      obj(1, '210.20', 2, 9.6, 0, 13.4),
      obj(0, '41834', 3, 4.8, 0, 12.6, 0.2, ONE, true),
      obj(0, '41818', 4, 14.4, 0, 12.6, -0.5, ONE, true),
      obj(1, '483.0', 5, 6.4, 0, 15.4, 0),
      obj(1, '483.0', 6, 12.8, 0, 15.4, 0),
    ],
  }),
  DFF_WOD_TimberOutpost_Hostile: Object.freeze({
    width: 3,
    height: 3,
    compact: true,
    hostile: true,
    obj: [
      obj(0, '41227', 1, 9.6, 0, 6.8),
      obj(1, '210.20', 2, 9.6, 0, 13.4),
      obj(0, '41834', 3, 4.8, 0, 12.6, 0.2, ONE, true),
      obj(1, '216.0', 4, 14.0, 0, 10.6),
      obj(1, '479.0', 5, 6.4, 0, 15.4, 0),
      obj(1, '479.0', 6, 12.8, 0, 15.4, 0),
      obj(1, '479.0', 7, 9.6, 0, 16.6, 0),
    ],
  }),
  DFF_WOD_SignalRuin_01: Object.freeze({
    width: 3,
    height: 3,
    compact: false,
    hostile: true,
    obj: [
      obj(0, '43509', 1, 9.6, 0, 7.2),
      obj(0, '43506', 2, 2.4, 0, 7.2, Math.PI * 0.5),
      obj(0, '43508', 3, 16.8, 0, 7.2, -Math.PI * 0.5),
      obj(1, '210.20', 4, 9.6, 0, 14.4),
      obj(1, '216.0', 5, 13.2, 0, 13.8),
      obj(1, '479.0', 6, 5.8, 0, 15.8, 0),
      obj(1, '479.0', 7, 13.4, 0, 15.8, 0),
      obj(1, '479.0', 8, 9.6, 0, 17.2, 0),
    ],
  }),
  DFF_WOD_SignalRuin_Empty: Object.freeze({
    width: 3,
    height: 3,
    compact: false,
    hostile: false,
    obj: [
      obj(0, '43509', 1, 9.6, 0, 7.2),
      obj(0, '43506', 2, 2.4, 0, 7.2, Math.PI * 0.5),
      obj(0, '43508', 3, 16.8, 0, 7.2, -Math.PI * 0.5),
      obj(0, '41731', 4, 6.2, 0, 14.2, 0.4, ONE, true),
    ],
  }),
  DFF_WOD_Waystation_01: Object.freeze({
    width: 3,
    height: 4,
    compact: false,
    hostile: false,
    obj: [
      obj(0, '852', 1, 9.6, 0, 8.0),
      obj(1, '210.20', 2, 9.6, 0, 18.4),
      obj(0, '41834', 3, 4.2, 0, 18.0, 0.15, ONE, true),
      obj(0, '41832', 4, 15.0, 0, 18.0, -0.35, ONE, true),
      obj(1, '483.0', 5, 6.4, 0, 20.8, 0),
      obj(1, '483.0', 6, 12.8, 0, 20.8, 0),
    ],
  }),
  DFF_WOD_Waystation_Empty: Object.freeze({
    width: 3,
    height: 4,
    compact: false,
    hostile: false,
    obj: [
      obj(0, '852', 1, 9.6, 0, 8.0),
      obj(0, '41732', 2, 4.2, 0, 18.0, 0.4, ONE, true),
      obj(0, '41731', 3, 15.0, 0, 18.0, -0.3, ONE, true),
    ],
  }),
  DFF_WOD_Sanctuary_01: Object.freeze({
    width: 2,
    height: 2,
    compact: true,
    hostile: false,
    obj: [
      obj(0, '74091', 1, 6.4, 0, 6.0),
      obj(0, '41731', 2, 2.8, 0, 5.2, 0.2),
      obj(0, '41731', 3, 10.0, 0, 5.2, -0.2),
      obj(1, '210.20', 4, 6.4, 0, 10.2),
    ],
  }),
  DFF_WOD_Monolith_01: Object.freeze({
    width: 2,
    height: 2,
    compact: true,
    hostile: false,
    obj: [
      obj(0, '62328', 1, 6.4, 0, 6.4),
      obj(0, '41731', 2, 2.8, 0, 4.2, 0.5, ONE, true),
      obj(0, '41732', 3, 10.0, 0, 4.2, -0.5, ONE, true),
      obj(0, '41732', 4, 6.4, 0, 10.6, 1.1, ONE, true),
    ],
  }),
});

export const HOSTILE_PREFAB_IDS = Object.freeze(new Set([
  'WOD_BanditCamp_01',
  'WOD_BanditCamp_02',
  'WOD_BanditCamp_03',
  'WOD_BanditCamp_04',
  'WOD_BanditCamp_05',
  'WOD_BanditCamp_06',
  'WOD_BanditCamp_09',
  'WOD_BanditFort_01',
  'WOD_BanditFort_02',
  'WOD_Ruins_04',
  'WOD_Nature_01',
  'DFF_WOD_TimberOutpost_Hostile',
  'DFF_WOD_SignalRuin_01',
]));

/** Tight footprint in terrain tiles for expanded WoD sites (avoids stock 8m object halo). */
export function expandedSiteFootprint(prefab, rect, padM = 2.0, tileMetres = 6.4) {
  let xMin = rect.x;
  let xMax = rect.x + rect.width;
  let yMin = rect.y;
  let yMax = rect.y + rect.height;
  const m = padM / tileMetres;
  for (const o of prefab?.obj ?? []) {
    const x = rect.x + o.pos.x / tileMetres;
    const y = rect.y + o.pos.z / tileMetres;
    xMin = Math.min(xMin, Math.floor(x - m));
    xMax = Math.max(xMax, Math.ceil(x + m));
    yMin = Math.min(yMin, Math.floor(y - m));
    yMax = Math.max(yMax, Math.ceil(y + m));
  }
  return { xMin, xMax, yMin, yMax };
}

/** @type {Map<string, any>} */
const _stockCache = new Map();

/** Registers raw stock prefab XML text (used by Node tests where import.meta.glob is empty). */
export function registerExpandedStockPrefabText(name, text) {
  if (!name || typeof text !== 'string') return null;
  const parsed = loadLocationPrefab(text);
  _stockCache.set(name, parsed);
  return parsed;
}

function loadStockPrefab(name) {
  if (_stockCache.has(name)) return _stockCache.get(name);
  let text = WOD_PREFAB_TEXTS[name] ?? WOD_PREFAB_TEXTS[`${name}.txt`] ?? null;
  if (!text) {
    const suffix = `/${name}.txt`;
    for (const key of Object.keys(WOD_PREFAB_TEXTS)) {
      if (key.endsWith(suffix)) {
        text = WOD_PREFAB_TEXTS[key];
        break;
      }
    }
  }
  if (!text) return null;
  const parsed = loadLocationPrefab(text);
  _stockCache.set(name, parsed);
  return parsed;
}

function capPrefabCounts(objs, capHostileSpawners) {
  const out = [];
  let models = 0;
  let lights = 0;
  let hostile = 0;
  for (const o of objs) {
    if (o.type === 0) {
      if (models >= EXPANDED_MAX_MODELS) continue;
      models++;
      out.push(o);
      continue;
    }
    const arch = String(o.name).split('.')[0];
    if (arch === '210') {
      if (lights >= EXPANDED_MAX_LIGHTS) continue;
      lights++;
      out.push(o);
      continue;
    }
    if (HOSTILE_ARCHIVES.has(arch)) {
      if (hostile >= capHostileSpawners) continue;
      hostile++;
      out.push(o);
      continue;
    }
    out.push(o);
  }
  return out;
}

/**
 * Builds a deterministic prefab copy rotated by `yawRad` around its center with optional clutter toggled by `seed`.
 * @param {string} id
 * @param {number} seed
 * @param {{ yawRad?: number, capHostileSpawners?: number }} [opts]
 */
export function buildExpandedPrefab(id, seed = 0, { yawRad = 0, capHostileSpawners = EXPANDED_MAX_HOSTILE_SPAWNERS } = {}) {
  const kit = /** @type {Record<string, any>} */ (KIT_PREFABS)[id];
  const src = kit ?? loadStockPrefab(id);
  if (!src) return null;

  const w = Number(src.width) || 2;
  const h = Number(src.height) || 2;
  const cx = w * 3.2;
  const cz = h * 3.2;
  const qYaw = yawRad ? quatY(yawRad) : null;
  const cosY = Math.cos(yawRad);
  const sinY = Math.sin(yawRad);

  const transformed = [];
  for (let i = 0; i < (src.obj?.length ?? 0); i++) {
    const o = src.obj[i];
    if (o.optional && (((seed >>> (i & 15)) ^ i) & 1) === 0) continue;
    let objName = o.name;
    if (!kit && o.type === 0) {
      const key = String(objName);
      if (STOCK_MODEL_DROP.has(key)) continue;
      if (Object.prototype.hasOwnProperty.call(STOCK_MODEL_SWAP, key)) objName = STOCK_MODEL_SWAP[key];
    }
    let px = o.pos.x;
    let pz = o.pos.z;
    let rot = { x: o.rot.x, y: o.rot.y, z: o.rot.z, w: o.rot.w };
    if (qYaw) {
      const dx = px - cx;
      const dz = pz - cz;
      px = cx + dx * cosY + dz * sinY;
      pz = cz - dx * sinY + dz * cosY;
      rot = mulQuat(qYaw, rot);
    }
    transformed.push({
      type: o.type,
      name: objName,
      objectID: o.objectID,
      pos: { x: px, y: o.pos.y, z: pz },
      rot,
      scale: { x: o.scale.x, y: o.scale.y, z: o.scale.z },
    });
  }

  return {
    width: w,
    height: h,
    obj: capPrefabCounts(transformed, capHostileSpawners),
  };
}
