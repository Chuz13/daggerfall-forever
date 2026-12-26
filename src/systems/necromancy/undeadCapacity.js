// UNDEAD-CAPACITY: Control limit calculations and integration with
// Daggerfall Forever's unified companion slots system (companionSlots.js).
//
// Key principles:
// 1. Minions have tier-based slot weights (Skeletons: 1, Zombies: 2, Mummies: 4, Liches: 8).
// 2. Control pool scales smoothly from player's Intelligence, Willpower, and Mysticism skill.
// 3. Registers under kind 'undead' with companionSlots.js so other systems know how many walk at heel.

import { liveStat } from '../statMods.js';
import { skillValue, SKILLS } from '../skills.js';
import { FORK_FLAGS } from '../../config/forkFlags.js';
import { NecroConfig, CAP_MODES } from './necroConfig.js';
import { registerModSaveData } from '../modSaveData.js';

export const UNDEAD_SLOT_COST = Object.freeze({
  skeleton: 1,
  zombie: 2,
  ghost: 3,
  mummy: 4,
  cadaver: 6,
  lich: 8,
  ancient_lich: 12,
});

/** @type {Array<object>} */
const _activeMinions = [];

/**
 * Calculates max undead control points a character can command simultaneously.
 * @param {object} playerEntity
 * @param {object} [options]
 * @param {number} [options.fixedCap] If setting specifies a fixed cap
 * @returns {number}
 */
export function calculateUndeadCapacity(playerEntity, { fixedCap = null } = {}) {
  if (fixedCap !== null && fixedCap > 0) {
    return Math.floor(fixedCap);
  }
  if (NecroConfig.capMode === CAP_MODES.FIXED) {
    return NecroConfig.fixedCap;
  }

  if (!playerEntity) return 1;

  const intVal =
    liveStat(playerEntity, 'intelligence') ||
    liveStat(playerEntity, 'Intelligence') ||
    playerEntity.stats?.intelligence ||
    playerEntity.stats?.Intelligence ||
    50;
  const wilVal =
    liveStat(playerEntity, 'willpower') ||
    liveStat(playerEntity, 'Willpower') ||
    playerEntity.stats?.willpower ||
    playerEntity.stats?.Willpower ||
    50;
  const mystVal = skillValue(playerEntity, SKILLS.Mysticism) || 15;

  const intBonus = Math.floor(intVal / 20);
  const wilBonus = Math.floor(wilVal / 30);
  const skillBonus = Math.floor(mystVal / 25);

  return Math.max(1, intBonus + wilBonus + skillBonus);
}

/**
 * Returns total control points currently consumed by active minions.
 * @returns {number}
 */
export function usedUndeadPoints() {
  let sum = 0;
  for (const m of _activeMinions) {
    if (!m.dead && !m.controlled) {
      sum += UNDEAD_SLOT_COST[m.type] || 1;
    }
  }
  return sum;
}

/**
 * Returns raw count of active minions walking with player.
 * @returns {number}
 */
export function activeUndeadCount() {
  return _activeMinions.filter((m) => !m.dead).length;
}

/**
 * Returns list of active minions formatted for the companion roster.
 * @returns {Array<{ name: string, role: string, type: string, id: string, controlled?: boolean }>}
 */
export function activeUndeadRoster() {
  return _activeMinions
    .filter((m) => !m.dead)
    .map((m) => ({
      name: m.name || `Undead ${m.type}`,
      role: m.controlled ? `Controlled (${m.type})` : `Minion (${m.type})`,
      type: m.type,
      id: m.id,
      controlled: !!m.controlled,
    }));
}

/**
 * Checks if the player has enough capacity to summon or raise an undead minion.
 * @param {object} playerEntity
 * @param {'skeleton'|'zombie'|'ghost'|'mummy'|'lich'} minionType
 * @param {object} [options]
 * @returns {boolean}
 */
export function canAffordUndead(playerEntity, minionType, options = {}) {
  const cost = UNDEAD_SLOT_COST[minionType] || 1;
  const cap = calculateUndeadCapacity(playerEntity, options);
  const used = usedUndeadPoints();
  return used + cost <= cap;
}

/**
 * Adds an undead minion to the active commanded list.
 * @param {object} minion
 * @param {string} minion.id
 * @param {string} minion.type
 * @param {string} [minion.name]
 * @param {number} [minion.health]
 * @returns {boolean}
 */
export function addUndeadMinion(minion) {
  if (!minion || !minion.id) return false;
  const entry = {
    id: minion.id,
    type: minion.type || 'skeleton',
    name: minion.name || `Raised ${minion.type || 'Undead'}`,
    health: minion.health || 50,
    maxHealth: minion.maxHealth || minion.health || 50,
    slotCost: minion.slotCost ?? UNDEAD_SLOT_COST[minion.type] ?? 1,
    upkeep: minion.upkeep ?? null,
    profile: minion.profile || null,
    dead: false,
    controlled: !!minion.controlled,
    roundsRemaining: minion.roundsRemaining ?? null,
    mobile: minion.mobile ?? minionMobileType(minion.type),
    sceneBody: minion.sceneBody || null,
    stance: minion.stance || 'follow',
    raisedTimestamp: Date.now(),
  };
  _activeMinions.push(entry);
  return true;
}

/**
 * Finds the capacity record for a given minion ID.
 * @param {string} minionId
 * @returns {object|null}
 */
export function getUndeadCapacityEntry(minionId) {
  return _activeMinions.find((m) => m.id === minionId) || null;
}

/**
 * Releases a controlled undead from capacity without marking it dead,
 * flagging `releasedFromControl = true` so `crewAshore` leaves its 3D body in scene to turn hostile.
 * @param {string} minionId
 * @returns {object|null}
 */
export function releaseControlledUndeadFromCapacity(minionId) {
  const idx = _activeMinions.findIndex((m) => m.id === minionId && m.controlled);
  if (idx !== -1) {
    const [m] = _activeMinions.splice(idx, 1);
    m.releasedFromControl = true;
    return m;
  }
  return null;
}

/**
 * Releases all controlled undead (acquired via Control Undead spell) without affecting raised summons.
 * @returns {Array<object>}
 */
export function releaseAllControlledUndeadFromCapacity() {
  const released = [];
  for (let i = _activeMinions.length - 1; i >= 0; i--) {
    const m = _activeMinions[i];
    if (m.controlled) {
      m.releasedFromControl = true;
      released.push(m);
      _activeMinions.splice(i, 1);
    }
  }
  return released;
}

/**
 * Updates stance on all capacity-tracked minions.
 * @param {string} stance
 */
export function setUndeadMinionsStance(stance) {
  for (const m of _activeMinions) {
    m.stance = stance;
  }
}

/**
 * Marks a minion dead or removes it from active command.
 * @param {string} minionId
 * @returns {boolean}
 */
export function removeUndeadMinion(minionId) {
  const idx = _activeMinions.findIndex((m) => m.id === minionId);
  if (idx !== -1) {
    _activeMinions.splice(idx, 1);
    return true;
  }
  return false;
}

/**
 * Returns all active undead minions.
 * @returns {Array<object>}
 */
export function activeUndead() {
  return _activeMinions.filter((m) => !m.dead);
}

/**
 * Calculates current total mana upkeep per combat round for all raised active undead.
 * @returns {number}
 */
export function activeUndeadUpkeep() {
  return _activeMinions
    .filter((m) => !m.dead && !m.controlled)
    .reduce((sum, m) => sum + Number(m.upkeep ?? m.tier ?? m.slotCost ?? 1), 0);
}

import { MOBILE_TYPES } from '../../characters/mobile/mobileTypes.js';

function minionMobileType(type) {
  switch (String(type).toLowerCase()) {
    case 'zombie': return MOBILE_TYPES.Zombie;
    case 'ghost': return MOBILE_TYPES.Ghost;
    case 'mummy': return MOBILE_TYPES.Mummy;
    case 'wraith': return MOBILE_TYPES.Wraith;
    case 'vampire': return MOBILE_TYPES.Vampire;
    case 'vampire_ancient':
    case 'vampireancient': return MOBILE_TYPES.VampireAncient;
    case 'lich': return MOBILE_TYPES.Lich;
    case 'ancient_lich':
    case 'ancientlich': return MOBILE_TYPES.AncientLich;
    case 'cadaver':
    case 'flesh_colossus': return MOBILE_TYPES.FleshAtronach;
    case 'skeleton':
    default:
      return MOBILE_TYPES.SkeletalWarrior;
  }
}

/**
 * Unified party bridge for crewAshore 3D follower simulation.
 */
export const undeadParty = {
  get party() {
    return _activeMinions
      .filter((m) => !m.dead)
      .map((m) => {
        m.key = m.key || m.id;
        m.title = m.title || m.name;
        m.name = m.id;
        m.boat = 'undead';
        m.team = 'PlayerAlly';
        m.mobileTeam = 'PlayerAlly';
        m.mobile = m.mobile || minionMobileType(m.type);
        m.gender = m.gender || 'unspecified';
        m.stance = m.stance || 'follow';
        return m;
      });
  },
  wake: () => {},
  isAshore: (boat, name) => {
    return _activeMinions.some(
      (m) => !m.dead && (m.id === name || m.key === name || m.name === name),
    );
  },
  knock: (boat, name) => {
    const idx = _activeMinions.findIndex((m) => !m.dead && (m.id === name || m.key === name))
      >= 0
      ? _activeMinions.findIndex((m) => !m.dead && (m.id === name || m.key === name))
      : _activeMinions.findIndex((m) => !m.dead && m.name === name);
    if (idx >= 0) {
      const minion = _activeMinions[idx];
      minion.dead = true;
      _activeMinions.splice(idx, 1);
    }
    return true;
  },
  hurt: (boat, name, hp, maxHp) => {
    const idx = _activeMinions.findIndex((m) => !m.dead && (m.id === name || m.key === name))
      >= 0
      ? _activeMinions.findIndex((m) => !m.dead && (m.id === name || m.key === name))
      : _activeMinions.findIndex((m) => !m.dead && m.name === name);
    if (idx >= 0) {
      const minion = _activeMinions[idx];
      minion.health = hp;
      minion.maxHealth = maxHp;
      if (hp <= 0) {
        minion.dead = true;
        _activeMinions.splice(idx, 1);
      }
    }
  },
};

/**
 * Adapter initializer (kept for caller compatibility).
 * Undead minions deliberately do NOT register into companionSlots.js:
 * COMPANION_SLOTS (3) belongs exclusively to Naval Crew and Sworn Revenants
 * so revenantAshoreTick() never auto-evicts Revenants.
 */
export function initUndeadCompanionAdapter() {
  if (!FORK_FLAGS.ENABLE_NECROMANCY) return;
}

/** Plain-whitelist serializer for undead minions (never includes sceneBody). */
function getUndeadSaveData() {
  const minions = _activeMinions
    .filter((m) => m && !m.dead && !m.controlled)
    .map((m) => ({
      id: m.id,
      type: m.type || 'skeleton',
      name: m.name || `Raised ${m.type || 'Undead'}`,
      title: m.title ?? null,
      health: Number.isFinite(m.health) ? m.health : 50,
      maxHealth: Number.isFinite(m.maxHealth) ? m.maxHealth : 50,
      slotCost: Number.isFinite(m.slotCost) ? m.slotCost : (UNDEAD_SLOT_COST[m.type] ?? 1),
      upkeep: m.upkeep ?? null,
      stance: m.stance || 'follow',
      mobile: m.mobile ?? null,
      gender: m.gender ?? null,
    }));
  return { minions };
}

function restoreUndeadSaveData(data) {
  clearAllUndeadMinions();
  const list = data?.minions;
  if (!Array.isArray(list)) return;
  for (const m of list) {
    if (!m || !m.id) continue;
    addUndeadMinion({
      id: m.id,
      type: m.type || 'skeleton',
      name: m.name || m.title || `Raised ${m.type || 'Undead'}`,
      health: Number.isFinite(m.health) ? m.health : 50,
      maxHealth: Number.isFinite(m.maxHealth) ? m.maxHealth : 50,
      slotCost: Number.isFinite(m.slotCost) ? m.slotCost : (UNDEAD_SLOT_COST[m.type] ?? 1),
      upkeep: m.upkeep ?? null,
    });
    const added = _activeMinions[_activeMinions.length - 1];
    if (added) {
      added.title = m.title ?? added.name;
      added.stance = m.stance || 'follow';
      if (m.mobile != null) added.mobile = m.mobile;
      if (m.gender != null) added.gender = m.gender;
    }
  }
}

registerModSaveData('dff-undead-minions', {
  newSaveData: () => ({ minions: [] }),
  getSaveData: getUndeadSaveData,
  restoreSaveData: restoreUndeadSaveData,
  newGame: () => clearAllUndeadMinions(),
});

/**
 * Clears all active undead minions from the capacity tracker.
 */
export function clearAllUndeadMinions() {
  _activeMinions.length = 0;
}

/**
 * Resets state for unit testing.
 */
export function _resetUndeadCapacityForTests() {
  _activeMinions.length = 0;
}

