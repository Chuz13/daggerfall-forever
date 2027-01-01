// @ts-check
// ═══════════════════════════════════════════════════════════════════
// WAYS OF TAMRIEL — WILD-BOND ASHORE COMPANION HOST (W3)
//
// - Strictly OUTSIDE `COMPANION_SLOTS (3)` (zero imports from companionSlots.js!)
// - Wired into `companionBodies()`, `bodyCapsules()`, `isAoeAlly()`, `clearSworn()`
// - Honors `parleyTownMonstersMode()` in towns / interiors
// - Strictly respects Frontier v2 allied Roadside Post NPCs (`allied: true`,
//   `hostile: false`, `crimeOnAssault: true`, `_frontierMeta != null`) and
//   `EVT_DRUID_CURSED_BEAST` 5s cease-fire (`_cursedBeastCeasefire === true`)
// - Coexists cleanly with `frontierHost` active-pixel `restoreActive`/`collectPixel`
// - Disabled in co-op (`online === true`) until Co-op v0.1 relay sync
// ═══════════════════════════════════════════════════════════════════

import { createCrewAshore } from '../crewAshore.js';
import { parleyTownMonstersMode } from '../../systems/parley/parleyConfig.js';
import { t } from '../../systems/textManager.js';
import {
  wildBondFeatureOn,
  wildBondCap,
  wildBondDisplayName,
  awardWildBeastXp,
  createWildBondPartyAdapter,
  setWildBondStandReasonProvider,
  setWildBondPlayerProvider,
  setWildBondNotifySink,
  getWildBondBeast,
} from '../../systems/ways/wildBond.js';

/**
 * True if `foe` is a peaceful Frontier v2 Roadside Post NPC or allied/ceasefire actor
 * that Wild-Bond beasts MUST NEVER target or attack.
 * @param {any} foe
 */
export function isWildBondProtectedTarget(foe) {
  if (!foe || foe.dead || foe._gone) return true;
  if (foe.allied === true || foe.shipmate === true || foe.companion != null) return true;
  if (foe._frontierMeta != null) return true;
  if (foe.hostile === false || foe.ai?.isHostile === false) return true;
  if (foe.crimeOnAssault === true && foe.hostile === false) return true;
  if (foe.entity?.pacifyImmune === true) return true;
  // EVT_DRUID_CURSED_BEAST 5s cease-fire window on <35% HP: never finish off the beast!
  if (foe._cursedBeastCeasefire === true) return true;
  return false;
}

/**
 * Creates the Wild-Bond companion runtime host wrapping `createCrewAshore`.
 * IMPORTANT: Never read any `deps` getter synchronously here (avoids HOST-SPLIT TDZ!).
 * @param {{
 *   playerSpawned?: () => boolean,
 *   playerEntity?: () => any,
 *   playerPos?: () => ArrayLike<number>|null,
 *   camYaw?: () => number,
 *   playerGrounded?: () => boolean,
 *   companionPlace?: () => any,
 *   nowMinutes?: () => number,
 *   inTown?: () => boolean,
 *   mode?: () => string,
 *   activeFoes?: () => Iterable<any>,
 *   isHostileTarget?: (target: any, rec: any) => boolean,
 *   isOnline?: () => boolean,
 *   say?: (msg: string) => void,
 * }} [deps]
 */
export function createWildBondHost(deps = {}) {
  const _waitingNotified = new Set();

  function standBlockReason(beast) {
    if (!beast) return 'invalid';
    if (beast.dormant) return 'dormant';
    if (deps.isOnline?.()) return 'online';
    if (!wildBondFeatureOn() || wildBondCap() <= 0) return 'disabled';
    const inTownOrInt = Boolean(deps.inTown?.()) || deps.mode?.() === 'interior';
    if (inTownOrInt) {
      const mode = parleyTownMonstersMode();
      if (mode === 'wait' || mode === 'stay') return 'town';
    }
    return null;
  }

  setWildBondStandReasonProvider((beast) => standBlockReason(beast));
  setWildBondPlayerProvider(() => deps.playerEntity?.() ?? null);
  setWildBondNotifySink((msg) => deps.say?.(msg));

  const _party = createWildBondPartyAdapter({
    onWake: (b) => {
      deps.say?.(
        t('ways.wildbond.recovered', '{name} has recovered and pads back to your side.', {
          name: wildBondDisplayName(b),
        }),
      );
    },
    shouldStand: (b) => {
      const reason = standBlockReason(b);
      if (reason === 'town' && !_waitingNotified.has(b.id)) {
        _waitingNotified.add(b.id);
        deps.say?.(
          t('ways.wildbond.townWait', '{name} waits patiently outside the town walls.', {
            name: wildBondDisplayName(b),
          }),
        );
      } else if (reason === null) {
        _waitingNotified.delete(b.id);
      }
      return reason === null;
    },
  });

  function isValidHostile(target, rec) {
    if (!target || isWildBondProtectedTarget(target)) return false;
    if (typeof deps.isHostileTarget === 'function') {
      return Boolean(deps.isHostileTarget(target, rec));
    }
    return !target.dead && !target._gone && target.ai?.isHostile !== false;
  }

  const wildBondAshore = createCrewAshore(/** @type {any} */ ({
    party: () => {
      if (deps.isOnline?.()) return null;
      if (!deps.playerSpawned?.()) return null;
      return wildBondFeatureOn() && wildBondCap() > 0 ? /** @type {any} */ (_party) : null;
    },
    place: () => deps.companionPlace?.() ?? null,
    leader: () => {
      if (!deps.playerSpawned?.()) return null;
      const pos = deps.playerPos?.();
      if (!pos || pos.length < 3 || !Number.isFinite(pos[0]) || !Number.isFinite(pos[1]) || !Number.isFinite(pos[2])) {
        return null;
      }
      return {
        feet: [pos[0], pos[1], pos[2]],
        yaw: Number(deps.camYaw?.()) || 0,
        grounded: Boolean(deps.playerGrounded?.()),
      };
    },
    now: () => Math.floor(Number(deps.nowMinutes?.()) || 0),
    onKnocked: (c) => {
      deps.say?.(
        t('ways.wildbond.knockedOut', '{name} retreats to nurse its wounds and will return once recovered.', {
          name: wildBondDisplayName(c?._wildBond) || c?.title || c?.name,
        }),
      );
    },
    onStood: (c, rec) => {
      rec.livingRole = 'wildbond_companion';
      rec.shipmate = true;
      rec.allied = true;
      rec.wildBondId = c.name;
      if (rec.entity) {
        rec.entity.team = 'PlayerAlly';
        rec.entity.mobileTeam = 'PlayerAlly';
        rec.entity.level = c._wildBond?.level ?? rec.entity.level;
        rec.entity.name = wildBondDisplayName(c._wildBond);
      }
      if (rec.ai) {
        rec.ai.isHostile = false;
        rec.ai.target = null;
        rec.ai.secondaryTarget = null;
        rec.ai.giveUpTimer = 0;
      }
    },
    allowCatchUp: (c) => (c._wildBond?.stance || 'follow') !== 'wait',
    follow: (c, rec, _i, defFollow) => {
      const stance = c._wildBond?.stance || 'follow';
      if (stance === 'wait') return null;
      return isValidHostile(rec.ai?.target, rec) ? null : defFollow;
    },
    onFrame: (c, rec) => {
      const beast = c._wildBond;
      const stance = beast?.stance || 'follow';
      if (rec.entity) {
        rec.entity.team = 'PlayerAlly';
        rec.entity.mobileTeam = 'PlayerAlly';
      }
      if (!rec.ai) return;

      // Award XP on kill
      if (rec._wbLastTgt && (rec._wbLastTgt.dead || (rec._wbLastTgt.entity?.health ?? 1) <= 0)) {
        rec._wbLastTgt = null;
        const playerEnt = deps.playerEntity?.();
        if (playerEnt && awardWildBeastXp(c.name, 25, playerEnt)) {
          if (rec.entity && beast) {
            rec.entity.level = beast.level;
            rec.entity.maxHealth = beast.maxHealth;
            rec.entity.health = beast.health ?? beast.maxHealth;
          }
          deps.say?.(
            t('ways.wildbond.levelUp', '{name} grows fiercer (Lv.{lvl})!', {
              name: wildBondDisplayName(beast),
              lvl: beast.level,
            }),
          );
        }
      }

      if (stance === 'wait') {
        rec.ai.follow = null;
        rec.ai.moving = false;
        rec.ai.target = null;
        rec.ai.secondaryTarget = null;
        rec.ai.path = null;
        rec.ai.velY = 0;
        rec.ai.canAct = false;
        rec.ai._following = false;
        rec.ai._followWalking = false;
        return;
      }

      rec.ai.canAct = true;
      if (!isValidHostile(rec.ai.target, rec)) {
        rec.ai.target = null;
        rec.ai.secondaryTarget = null;
      }
      if (stance === 'defensive' && rec.ai.target) {
        const ft = rec.ai.target.ai?.target;
        const attackingUs = !!ft && (ft.isPlayer || ft.companion != null || ft === rec);
        if (!attackingUs) {
          rec.ai.target = null;
          rec.ai.secondaryTarget = null;
        }
      }
      if (rec.ai.target) {
        rec._wbLastTgt = rec.ai.target;
        rec.ai._armedTargeting = true;
        rec.ai.follow = null;
        rec.ai.isHostile = false;
        rec.ai.moving = true;
        return;
      }

      if (stance === 'aggressive' || stance === 'defensive' || stance === 'follow') {
        const pFeet = deps.playerPos?.();
        if (!pFeet || pFeet.length < 3) return;
        const foes = deps.activeFoes?.() ?? [];
        let nearest = null;
        let nearestDist = stance === 'aggressive' ? 28 : 18;
        for (const f of foes) {
          if (!isValidHostile(f, rec)) continue;
          if (stance !== 'aggressive') {
            const ft = f.ai?.target;
            if (!ft || (!ft.isPlayer && ft.companion == null && ft !== rec)) continue;
          }
          const ff = f.ai?.feet ?? f.pos;
          if (!ff || ff.length < 3) continue;
          const dist = Math.hypot(ff[0] - pFeet[0], ff[2] - pFeet[2]);
          if (dist < nearestDist) {
            nearestDist = dist;
            nearest = f;
          }
        }
        if (nearest) {
          const nf = nearest.ai?.feet ?? nearest.pos;
          if (typeof rec.ai.makeEnemyHostileToAttacker === 'function') {
            rec.ai.makeEnemyHostileToAttacker(nearest, nf, 9999);
          }
          rec.ai.target = nearest;
          rec.ai.secondaryTarget = nearest;
          rec.ai.targetSenses = nearest;
          rec.ai._armedTargeting = true;
          rec.ai.inSight = true;
          rec.ai.detected = true;
          rec.ai.giveUpTimer = 9999;
          rec.ai.follow = null;
          rec.ai.isHostile = false;
          rec.ai.moving = true;
          rec._wbLastTgt = nearest;
          return;
        }
      }
      rec.ai.isHostile = false;
    },
  }));

  function bodies() {
    try {
      return wildBondAshore.bodies();
    } catch {
      return [];
    }
  }

  function capsules() {
    try {
      return wildBondAshore.capsules();
    } catch {
      return [];
    }
  }

  function frame() {
    try {
      wildBondAshore.frame();
    } catch (e) {
      console.warn('[wildbond] companions', e?.message ?? e);
    }
  }

  function clear() {
    _waitingNotified.clear();
    try {
      wildBondAshore.clear();
    } catch {
      /* ignore */
    }
  }

  /** True if any active Wild-Bond companion is currently engaging `target` (Wolf +25% flanking!). */
  function isTargetEngaged(target) {
    if (!target) return false;
    for (const rec of bodies()) {
      if (!rec || rec.dead) continue;
      const t0 = rec.ai?.target;
      if (t0 && (t0 === target || t0.entity === target || t0 === target.entity)) {
        return true;
      }
    }
    return false;
  }

  /** Heals all active Wild-Bond beasts by `fraction` of maxHealth (Wolf Pack Howl: 15%–25%). */
  function healActiveBeasts(fraction = 0.20) {
    const f = Math.max(0.05, Math.min(1, Number(fraction) || 0.20));
    let count = 0;
    for (const rec of bodies()) {
      if (!rec || rec.dead || !rec.entity) continue;
      const maxHp = Math.max(1, Number(rec.entity.maxHealth) || 40);
      const next = Math.min(maxHp, Math.round((Number(rec.entity.health) || 0) + maxHp * f));
      rec.entity.health = next;
      const b = rec.wildBondId ? getWildBondBeast(rec.wildBondId) : null;
      if (b) b.health = next;
      count++;
    }
    return count;
  }

  function dispose() {
    clear();
    setWildBondStandReasonProvider(null);
    setWildBondPlayerProvider(null);
    setWildBondNotifySink(null);
  }

  return {
    ashore: wildBondAshore,
    party: _party,
    bodies,
    capsules,
    frame,
    clear,
    isTargetEngaged,
    healActiveBeasts,
    onSceneReset: clear,
    dispose,
  };
}
