// @ts-check
// Centralized witness detection for violent crimes (Option 1: civilian murder,
// surrendered adventurer assault, horse trample civilian).
// Dungeons have no town law/witnesses; exterior/town crimes require a live,
// non-ally, non-hostile lawful observer with unobstructed line of sight.

import { isInvisible } from './effects.js';

export const DEFAULT_WITNESS_RANGE = 77.5;
export const DEFAULT_WITNESS_CONE_DEG = 95;
export const DEFAULT_WITNESS_NEAR_RANGE = 12;

export const LAWFUL_FOE_ROLES = new Set([
  'checkpoint_guard',
  'skirmish_guard',
  'traveler',
  'traveler_guard',
  'wandering_adventurer',
  'townsfolk',
  'citizen',
  'merchant',
  'noble',
]);

function angleDeg(toTarget, fwd) {
  const m1 = Math.hypot(toTarget[0], toTarget[1], toTarget[2]);
  const m2 = Math.hypot(fwd[0], fwd[1], fwd[2]);
  if (m1 < 1e-6 || m2 < 1e-6) return 0;
  const dot = Math.max(-1, Math.min(1, (toTarget[0] * fwd[0] + toTarget[1] * fwd[1] + toTarget[2] * fwd[2]) / (m1 * m2)));
  return Math.acos(dot) * (180 / Math.PI);
}

/**
 * True when `f` is a player companion, shipmate, summon, or PlayerAlly-team unit
 * (excluded from witnessing crimes against the player).
 * @param {any} f
 * @returns {boolean}
 */
export function isPlayerAllyFoe(f) {
  if (!f) return false;
  return (
    f.companion != null ||
    !!f.shipmate ||
    f.entity?.team === 'PlayerAlly' ||
    !!f.entity?.isSummon ||
    !!f.summon
  );
}

/**
 * True when an encounter/living-world foe record is a live, non-hostile lawful
 * bystander (never the victim, never a monster/bandit, never a player ally).
 * @param {any} f
 * @param {any} [victim=null]
 * @returns {boolean}
 */
export function isLawfulFoeWitness(f, victim = null) {
  if (!f || f === victim || f.dead || f.fleeing || f.puppet || !f.ai?.feet) return false;
  if (isPlayerAllyFoe(f) || f.ai.isHostile) return false;
  return (
    LAWFUL_FOE_ROLES.has(f.livingRole) ||
    !!f._surrenderedSpar ||
    f.entity?.team === 'CityWatch' ||
    f.entity?.team === 'TownGuard'
  );
}

function canObserverSeePlayer({
  pos,
  fwdYaw = 0,
  isIdle = false,
  isGuard = false,
  guardSeesInvis = false,
  playerFeet,
  playerInvisible,
  collider,
  coverDistance,
  maxRange,
  coneDeg,
  nearRange,
}) {
  if (!pos || !playerFeet) return false;
  const dx = playerFeet[0] - pos[0];
  const dy = playerFeet[1] - pos[1];
  const dz = playerFeet[2] - pos[2];
  const dist = Math.hypot(dx, dy, dz);
  if (!(dist <= maxRange)) return false;

  if (playerInvisible && !(isGuard && guardSeesInvis)) return false;

  const closeOrIdle = dist <= nearRange || (isGuard && isIdle);
  if (!closeOrIdle) {
    const yaw = Number.isFinite(fwdYaw) ? fwdYaw : 0;
    const deg = angleDeg([dx, dy, dz], [Math.sin(yaw), 0, Math.cos(yaw)]);
    if (deg > coneDeg) return false;
  }

  if (collider?.raycast && dist > 1e-4) {
    const eye = [pos[0], pos[1] + 0.7, pos[2]];
    const dir = [dx / dist, (dy + 0.6) / dist, dz / dist];
    const hit = collider.raycast(eye, dir, dist);
    if (Number.isFinite(hit) && hit < dist - 1e-3) return false;
    if (typeof coverDistance === 'function' && coverDistance(collider, eye, dir, dist, true) < dist - 1e-3) {
      return false;
    }
  }
  return true;
}

/**
 * Determine whether a violent crime has a live lawful witness with clear LOS.
 * Guard witnesses take precedence over civilian witnesses (`byGuard: true`).
 * @param {object} [opts]
 * @param {string} [opts.mode='exterior']
 * @param {any} [opts.playerEntity=null]
 * @param {number[] | null} [opts.playerFeet=null]
 * @param {any} [opts.victim=null]
 * @param {any[]} [opts.pool=[]]
 * @param {any[]} [opts.guards=[]]
 * @param {any[]} [opts.foes=[]]
 * @param {any} [opts.collider=null]
 * @param {Function | null} [opts.coverDistance=null]
 * @param {number} [opts.maxRange=DEFAULT_WITNESS_RANGE]
 * @param {number} [opts.coneDeg=DEFAULT_WITNESS_CONE_DEG]
 * @param {number} [opts.nearRange=DEFAULT_WITNESS_NEAR_RANGE]
 * @param {boolean} [opts.seesThroughInvisibility=false]
 * @returns {{ witnessed: boolean, byGuard: boolean, witness: any }}
 */
export function hasCrimeWitness({
  mode = 'exterior',
  playerEntity = null,
  playerFeet = null,
  victim = null,
  pool = [],
  guards = [],
  foes = [],
  collider = null,
  coverDistance = null,
  maxRange = DEFAULT_WITNESS_RANGE,
  coneDeg = DEFAULT_WITNESS_CONE_DEG,
  nearRange = DEFAULT_WITNESS_NEAR_RANGE,
  seesThroughInvisibility = false,
} = {}) {
  if (mode === 'dungeon' || !playerFeet) {
    return { witnessed: false, byGuard: false, witness: null };
  }

  const playerInvisible = !!playerEntity && isInvisible(playerEntity);
  const victimPerson = victim?.person ?? victim;
  let civilianWitness = null;

  for (const g of guards ?? []) {
    if (!g || g === victim || g.dead || g.fleeing || !g.ai?.feet) continue;
    if (isPlayerAllyFoe(g)) continue;
    const guardSeesInvis = seesThroughInvisibility || !!g.entity?.seesThroughInvisibility;
    if (
      canObserverSeePlayer({
        pos: g.ai.feet,
        fwdYaw: g.ai.yaw ?? g.yaw ?? 0,
        isIdle: g.ai.state === 'idle',
        isGuard: true,
        guardSeesInvis,
        playerFeet,
        playerInvisible,
        collider,
        coverDistance,
        maxRange,
        coneDeg,
        nearRange,
      })
    ) {
      return { witnessed: true, byGuard: true, witness: g };
    }
  }

  for (const p of pool ?? []) {
    if (!p || !p.pos) continue;
    if (typeof p.live === 'function' && !p.live()) continue;
    if (p === victim || (p.person && p.person === victimPerson) || p.person?.trampled) continue;
    const isGuard = !!p.guard;
    if (
      canObserverSeePlayer({
        pos: p.pos,
        fwdYaw: p.fwdYaw ?? 0,
        isIdle: p.person?.state === 'idle',
        isGuard,
        guardSeesInvis: seesThroughInvisibility,
        playerFeet,
        playerInvisible,
        collider,
        coverDistance,
        maxRange,
        coneDeg,
        nearRange,
      })
    ) {
      if (isGuard) return { witnessed: true, byGuard: true, witness: p };
      if (!civilianWitness) civilianWitness = { witnessed: true, byGuard: false, witness: p };
    }
  }

  for (const f of foes ?? []) {
    if (!isLawfulFoeWitness(f, victim)) continue;
    const isGuard =
      f.livingRole === 'checkpoint_guard' ||
      f.livingRole === 'skirmish_guard' ||
      f.livingRole === 'traveler_guard' ||
      f.entity?.team === 'CityWatch' ||
      f.entity?.team === 'TownGuard';
    const guardSeesInvis = seesThroughInvisibility || !!f.entity?.seesThroughInvisibility;
    if (
      canObserverSeePlayer({
        pos: f.ai.feet,
        fwdYaw: f.ai.yaw ?? f.yaw ?? 0,
        isIdle: f.ai.state === 'idle',
        isGuard,
        guardSeesInvis,
        playerFeet,
        playerInvisible,
        collider,
        coverDistance,
        maxRange,
        coneDeg,
        nearRange,
      })
    ) {
      if (isGuard) return { witnessed: true, byGuard: true, witness: f };
      if (!civilianWitness) civilianWitness = { witnessed: true, byGuard: false, witness: f };
    }
  }

  return civilianWitness ?? { witnessed: false, byGuard: false, witness: null };
}
