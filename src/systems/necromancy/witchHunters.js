// WITCH-HUNTERS: Holy zealots, Templars of Arkay, and purifiers of unlife.
//
// Key principles:
// 1. Holy factions hunt players with high Necromantic Taint.
// 2. Ambushes can interrupt wilderness resting or fast-travel.
// 3. Purifiers carry silver weapons, holy water, and dispel magic.

import { getPlayerTaint, TAINT_TIERS, getTaintTier } from './necroTaint.js';
import { WEAPON_MATERIALS } from '../../characters/weapons.js';
import { NecroConfig, WITCH_HUNTER_MODES, isNecroActive } from './necroConfig.js';

export const HUNTER_TYPES = Object.freeze({
  TEMPLAR: 'arkay_templar',
  ARCHER: 'witch_hunter_archer',
  INQUISITOR: 'holy_inquisitor',
});

/**
 * Creates an encounter party of purifiers.
 * @param {'tainted'|'defiler'|'abomination'} tier
 * @returns {Array<object>}
 */
export function generatePurifierParty(tier) {
  const party = [];

  // Leader: Templar or Inquisitor
  party.push({
    type: tier === TAINT_TIERS.ABOMINATION ? HUNTER_TYPES.INQUISITOR : HUNTER_TYPES.TEMPLAR,
    name: tier === TAINT_TIERS.ABOMINATION ? 'High Inquisitor of Arkay' : 'Templar of the Circle',
    health: tier === TAINT_TIERS.ABOMINATION ? 240 : 150,
    minMetalToHit: 0,
    weaponMaterial: WEAPON_MATERIALS.Silver,
    spells: ['Dispel Undead', 'Holy Light'],
  });

  // Escort: Witch-hunter archer
  party.push({
    type: HUNTER_TYPES.ARCHER,
    name: 'Witch-Hunter Marksman',
    health: 90,
    weaponMaterial: WEAPON_MATERIALS.Silver,
    spells: ['Cure Poison'],
  });

  // Abomination gets an extra holy knight
  if (tier === TAINT_TIERS.ABOMINATION) {
    party.push({
      type: HUNTER_TYPES.TEMPLAR,
      name: 'Knight of Arkay',
      health: 160,
      weaponMaterial: WEAPON_MATERIALS.Silver,
      spells: [],
    });
  }

  return party;
}

export const WITCH_HUNTER_MIN_TRAVEL_HOURS = 3;
export const WITCH_HUNTER_COOLDOWN_MINUTES = 1440; // 1 in-game day (3 days on RARE)

/**
 * Evaluates whether resting or travel is interrupted by an Arkay ambush.
 * @param {object} playerEntity
 * @param {object} [options]
 * @param {boolean} [options.isResting=true]
 * @param {number|null} [options.durationHours=null]
 * @param {number|null} [options.nowMinutes=null]
 * @param {() => number} [options.rolls=Math.random]
 * @returns {{ ambush: boolean, party: Array<object>, message?: string }}
 */
export function checkWitchHunterAmbush(playerEntity, { isResting = true, durationHours = null, nowMinutes = null, rolls = Math.random } = {}) {
  if (!isNecroActive()) return { ambush: false, party: [] };
  if (NecroConfig.witchHunterFrequency === WITCH_HUNTER_MODES.OFF) return { ambush: false, party: [] };

  // Short fast-travel hops (< 180 minutes / 3 hours) do not trigger purifier ambushes.
  if (!isResting && Number.isFinite(durationHours) && durationHours < WITCH_HUNTER_MIN_TRAVEL_HOURS) {
    return { ambush: false, party: [] };
  }

  // Cooldown gate prevents back-to-back purifier ambushes when world minutes are supplied.
  if (Number.isFinite(nowMinutes) && Number.isFinite(playerEntity?._lastWitchHunterAmbushMinutes)) {
    const cooldown = NecroConfig.witchHunterFrequency === WITCH_HUNTER_MODES.RARE
      ? WITCH_HUNTER_COOLDOWN_MINUTES * 3
      : WITCH_HUNTER_COOLDOWN_MINUTES;
    if (nowMinutes - playerEntity._lastWitchHunterAmbushMinutes < cooldown) {
      return { ambush: false, party: [] };
    }
  }

  const taint = getPlayerTaint(playerEntity);
  if (taint < 40) return { ambush: false, party: [] };

  const tier = getTaintTier(playerEntity);
  // Base chance scales with taint: 40 taint = 5%, 80 taint = 25%, 100 taint = 35%
  let chance = (taint - 30) * 0.005;
  if (isResting) chance *= 1.5;
  if (NecroConfig.witchHunterFrequency === WITCH_HUNTER_MODES.RARE) chance *= 0.5;
  if (Number.isFinite(durationHours) && durationHours > 0) {
    chance *= isResting
      ? Math.min(2.0, Math.max(0.25, durationHours / 8))
      : Math.min(2.0, Math.max(0.5, durationHours / 24));
  }

  if (rolls() < chance) {
    if (playerEntity && Number.isFinite(nowMinutes)) {
      playerEntity._lastWitchHunterAmbushMinutes = nowMinutes;
    }
    const party = generatePurifierParty(tier);
    return {
      ambush: true,
      party,
      message: 'Your rest is shattered! "In the name of Arkay, unholy defiler, face righteous judgment!"',
    };
  }

  return { ambush: false, party: [] };
}

/**
 * Evaluates whether resting is interrupted by an Arkay ambush.
 * @param {object} playerEntity
 * @param {number} [restHours=8]
 * @param {object|(() => number)} [options]
 * @returns {{ ambush: boolean, party: Array<object>, message?: string }}
 */
export function checkRestWitchHunterAmbush(playerEntity, restHours = 8, options = {}) {
  const rolls = typeof options === 'function' ? options : (options?.rolls ?? Math.random);
  const nowMinutes = typeof options === 'object' && Number.isFinite(options?.nowMinutes) ? options.nowMinutes : null;
  return checkWitchHunterAmbush(playerEntity, { isResting: true, durationHours: restHours, nowMinutes, rolls });
}

/**
 * Evaluates whether fast-travel is interrupted by an Arkay ambush.
 * @param {object} playerEntity
 * @param {number} [tripHours=24]
 * @param {object|(() => number)} [options]
 * @returns {{ ambush: boolean, party: Array<object>, message?: string }}
 */
export function checkTravelWitchHunterAmbush(playerEntity, tripHours = 24, options = {}) {
  const rolls = typeof options === 'function' ? options : (options?.rolls ?? Math.random);
  const nowMinutes = typeof options === 'object' && Number.isFinite(options?.nowMinutes) ? options.nowMinutes : null;
  const result = checkWitchHunterAmbush(playerEntity, { isResting: false, durationHours: tripHours, nowMinutes, rolls });
  if (result.ambush) {
    result.message = 'Holy zealots bar your path! "In the name of Arkay, unholy defiler, face righteous judgment!"';
  }
  return result;
}

