// @ts-check
// Declarative peaceful roadside rosters for Frontier watchtowers, timber outposts,
// waystations, and sanctuaries. Never emits 483.0 Rogues/Thieves.

import { MOBILE_TYPES } from '../../characters/mobile/mobileTypes.js';

const WANTED_RANGE_M = 25;

/**
 * @typedef {Object} FrontierPopulationEntry
 * @property {string} id
 * @property {number} localX
 * @property {number} localY
 * @property {number} localZ
 * @property {number} mobileType
 * @property {boolean} allied
 * @property {boolean} hostile
 * @property {boolean} crimeOnAssault
 * @property {number} wantedRangeM
 * @property {string} role
 * @property {boolean} [isTraveler]
 * @property {'male'|'female'} gender
 * @property {number} yawRad
 */

/**
 * @typedef {Object} RosterSlotSpec
 * @property {number} x
 * @property {number} y
 * @property {number} z
 * @property {readonly number[]} types
 * @property {string} role
 * @property {boolean} [isTraveler]
 * @property {number} [yawOffset]
 */

/**
 * @typedef {Object} RoadsideRosterSpec
 * @property {number} minCount
 * @property {number} maxCount
 * @property {number} chance
 * @property {readonly RosterSlotSpec[]} slots
 */

const WATCHMAN_TYPES = Object.freeze([
  MOBILE_TYPES.Knight,
  MOBILE_TYPES.Warrior,
  MOBILE_TYPES.Archer,
]);

const RANGER_TYPES = Object.freeze([
  MOBILE_TYPES.Ranger,
  MOBILE_TYPES.Archer,
  MOBILE_TYPES.Warrior,
]);

const WAYSTATION_WATCH_TYPES = Object.freeze([
  MOBILE_TYPES.Warrior,
  MOBILE_TYPES.Ranger,
  MOBILE_TYPES.Knight,
]);

const TRAVELER_TYPES = Object.freeze([
  MOBILE_TYPES.Bard,
  MOBILE_TYPES.Healer,
  MOBILE_TYPES.Ranger,
]);

const PILGRIM_TYPES = Object.freeze([
  MOBILE_TYPES.Healer,
]);

/**
 * Unrotated front-apron standing slots per roadside prefab (+Z is the road-facing front apron).
 * Coordinates stay clear of main structure footprints, braziers (210.20), crates, and horses (201.00).
 * @type {Readonly<Record<string, RoadsideRosterSpec>>}
 */
export const FRONTIER_ROADSIDE_ROSTERS = Object.freeze({
  DFF_WOD_Watchtower_01: Object.freeze({
    minCount: 1,
    maxCount: 2,
    chance: 1,
    slots: Object.freeze([
      Object.freeze({ x: 10.2, y: 0, z: 21.6, types: WATCHMAN_TYPES, role: 'watchman', yawOffset: -0.15 }),
      Object.freeze({ x: 14.2, y: 0, z: 23.2, types: WATCHMAN_TYPES, role: 'watchman', yawOffset: 0.2 }),
    ]),
  }),
  DFF_WOD_TimberOutpost_01: Object.freeze({
    minCount: 1,
    maxCount: 2,
    chance: 1,
    slots: Object.freeze([
      Object.freeze({ x: 7.4, y: 0, z: 15.0, types: RANGER_TYPES, role: 'ranger', yawOffset: -0.15 }),
      Object.freeze({ x: 11.8, y: 0, z: 15.8, types: RANGER_TYPES, role: 'ranger', yawOffset: 0.15 }),
    ]),
  }),
  DFF_WOD_Waystation_01: Object.freeze({
    minCount: 2,
    maxCount: 2,
    chance: 1,
    slots: Object.freeze([
      Object.freeze({ x: 10.2, y: 0, z: 21.4, types: WAYSTATION_WATCH_TYPES, role: 'watchman', yawOffset: -0.1 }),
      Object.freeze({ x: 14.0, y: 0, z: 22.8, types: TRAVELER_TYPES, role: 'traveler', isTraveler: true, yawOffset: 0.25 }),
    ]),
  }),
  DFF_WOD_Sanctuary_01: Object.freeze({
    minCount: 1,
    maxCount: 1,
    chance: 0.4,
    slots: Object.freeze([
      Object.freeze({ x: 4.6, y: 0, z: 9.6, types: PILGRIM_TYPES, role: 'pilgrim', yawOffset: 0.35 }),
    ]),
  }),
});

/**
 * Pure 32-bit integer mixer for deterministic per-slot selection.
 * @param {number} n
 * @returns {number}
 */
function mix32(n) {
  let h = (n | 0) >>> 0;
  h = Math.imul(h ^ (h >>> 16), 0x85ebca6b) >>> 0;
  h = Math.imul(h ^ (h >>> 13), 0xc2b2ae35) >>> 0;
  return (h ^ (h >>> 16)) >>> 0;
}

/**
 * Builds the deterministic peaceful NPC roster for a roadside Frontier prefab.
 * Coordinates (`localX`, `localY`, `localZ`) are prefab-local metres rotated around
 * `(rect.width * 3.2, rect.height * 3.2)` by `yawRad`, matching `buildExpandedPrefab`.
 *
 * @param {string} prefabId
 * @param {{ x?: number, y?: number, width: number, height: number }} rect
 * @param {number} yawRad
 * @param {number} seed
 * @param {{ roadsideMode?: string }} [opts]
 * @returns {FrontierPopulationEntry[]}
 */
export function buildPeacefulRoster(prefabId, rect, yawRad, seed, { roadsideMode = 'populated' } = {}) {
  if (roadsideMode !== 'populated') return [];
  const spec = FRONTIER_ROADSIDE_ROSTERS[prefabId];
  if (!spec || !spec.slots.length) return [];

  const baseSeed = (Number(seed) | 0) >>> 0;
  const chanceRoll = mix32(baseSeed ^ 0x41c64e6d) / 4294967296;
  if (spec.chance < 1 && chanceRoll >= spec.chance) return [];

  const span = Math.max(0, spec.maxCount - spec.minCount);
  const count = Math.min(
    spec.slots.length,
    spec.minCount + (span > 0 ? mix32(baseSeed ^ 0x9e3779b9) % (span + 1) : 0),
  );
  if (count <= 0) return [];

  const safeYaw = Number.isFinite(yawRad) ? yawRad : 0;
  const cx = (Number.isFinite(rect?.width) ? rect.width : 4) * 3.2;
  const cz = (Number.isFinite(rect?.height) ? rect.height : 4) * 3.2;
  const cosY = Math.cos(safeYaw);
  const sinY = Math.sin(safeYaw);

  /** @type {FrontierPopulationEntry[]} */
  const out = [];
  for (let i = 0; i < count; i++) {
    const slot = spec.slots[i];
    const sHash = mix32(baseSeed ^ Math.imul(i + 1, 0x27d4eb2d));
    const dx = slot.x - cx;
    const dz = slot.z - cz;
    const localX = cx + dx * cosY + dz * sinY;
    const localZ = cz - dx * sinY + dz * cosY;
    const mobileType = slot.types[sHash % slot.types.length];
    /** @type {'male'|'female'} */
    const gender = ((sHash >>> 8) & 1) === 0 ? 'male' : 'female';
    const npcYaw = safeYaw + (slot.yawOffset ?? 0);

    /** @type {FrontierPopulationEntry} */
    const entry = {
      id: `${prefabId}:${i}:${slot.role}`,
      localX,
      localY: slot.y,
      localZ,
      mobileType,
      allied: true,
      hostile: false,
      crimeOnAssault: true,
      wantedRangeM: WANTED_RANGE_M,
      role: slot.role,
      gender,
      yawRad: npcYaw,
    };
    if (slot.isTraveler) entry.isTraveler = true;
    out.push(entry);
  }
  return out;
}
