// @ts-check
// ═══════════════════════════════════════════════════════════════════
// WAYS OF TAMRIEL — RANGER FIELD TRAP HOST (W2)
//
// - Deploys #785..#789 via hitEffects.showFlyingFlat(WAYS_ITEM_ARCHIVE, ...)
// - Owner-only SpellImpactFx ring <= 18m (hidden in ?shot)
// - checkArrowHitsTrap(a, b) (r = 0.65m) detonates #787 Pitch Firepot & #789 Frost-Venom Snare
// - nearestOwnedTrap(eye, dir, 2.5) + reclaimTrap() for 100% reusable #785 Iron Jaw Trap on E
// - Strict Frontier v2 & Ally Immunity:
//     allied Roadside Post Watchmen, Rangers, Pilgrims, and Waystation Travelers
//     (`allied: true`, `hostile: false`, `crimeOnAssault: true`) + `isAoeAlly(f)`
//     NEVER trigger player traps and are NEVER harmed when `aoeAllyFriendlyFireEnabled() === false`!
// - Town crime check via hasCrimeWitness / onTrapCrime
// - Floating-origin offsetAll(offset) + QuickLoad/scene clear()
// ═══════════════════════════════════════════════════════════════════

import { aoeAllyFriendlyFireEnabled, isAoeAlly } from '../../combat/friendlyFire.js';
import { tacticsNow, forceStaggerFoe } from '../../ai/tactics.js';
import { FATIGUE_MULTIPLIER } from '../../systems/effects.js';
import { addItem } from '../../systems/inventory.js';
import { hasCrimeWitness } from '../../systems/witnesses.js';
import { isTargetImmuneToAlchemyPoison } from '../../systems/alchemy/weaponPoison.js';
import { t } from '../../systems/textManager.js';
import { registerWaysCleanupHandler, getWayEntry } from '../../systems/ways/waysStore.js';
import { isWayActive, wayRank, registerWayHudChipProvider, shiftWayHarmony } from '../../systems/ways/waysCore.js';
import { quarryCombatMods } from '../../systems/ways/rangerTracking.js';
import { WAYS_ITEM_ARCHIVE, ensureWaysItemArchiveTextures } from '../../systems/ways/rangerArrows.js';
import { drainFoeFatigueWithClassicFallback } from '../../systems/ways/rangerBow.js';
import {
  rangerTrapsEnabled,
  rangerTrapDef,
  createRangerTrap,
  maxActiveTraps,
} from '../../systems/ways/rangerTraps.js';

export const TRAP_ARROW_DETONATE_RADIUS_M = 0.65;
export const TRAP_OWNER_RING_MAX_M = 18.0;
export const TRAP_RECLAIM_MAX_M = 2.5;

function isFinitePos3(p) {
  return Boolean(p && typeof p.length === 'number' && p.length >= 3 && Number.isFinite(p[0]) && Number.isFinite(p[1]) && Number.isFinite(p[2]));
}

/**
 * True if `foe` is an allied / peaceful Frontier v2 NPC or player ally that MUST NEVER
 * trigger a player's trap (and must never be harmed when `aoeAllyFriendlyFireEnabled() === false`).
 * Covers Frontier v2 Watchmen, Rangers, Pilgrims, and Waystation Travelers
 * (`allied: true`, `hostile: false`, `crimeOnAssault: true`) as well as all `isAoeAlly(f)` companions.
 * @param {any} foe
 */
export function isTrapExemptAlly(foe) {
  if (!foe || foe.dead) return true;
  if (isAoeAlly(foe)) return true;
  if (foe.allied === true) return true;
  if (foe.hostile === false && foe.crimeOnAssault === true) return true;
  if (foe.isTraveler === true || foe.role === 'traveler' || foe.role === 'pilgrim') return true;
  return false;
}

/** Shortest distance from point `p` to 3D line segment `[a, b]`. */
function pointSegmentDist3(p, a, b) {
  const vx = b[0] - a[0];
  const vy = b[1] - a[1];
  const vz = b[2] - a[2];
  const lenSq = vx * vx + vy * vy + vz * vz;
  if (!(lenSq > 1e-10)) {
    return Math.hypot(p[0] - a[0], p[1] - a[1], p[2] - a[2]);
  }
  const t0 = ((p[0] - a[0]) * vx + (p[1] - a[1]) * vy + (p[2] - a[2]) * vz) / lenSq;
  const u = t0 < 0 ? 0 : t0 > 1 ? 1 : t0;
  const cx = a[0] + vx * u;
  const cy = a[1] + vy * u;
  const cz = a[2] + vz * u;
  return Math.hypot(p[0] - cx, p[1] - cy, p[2] - cz);
}

/** Root duration by target class (3.5s normal / 2.0s heavy / 1.0s boss/elite — no stunlock). */
function ironJawRootSeconds(foe) {
  const ent = foe?.entity;
  if (!ent) return 3.5;
  if (ent.staffBoss || ent.apotheosisAvatar || ent.shadowBoss || foe.elite || ent.elite) return 1.0;
  const hp = ent.maxHealth ?? 50;
  if (hp >= 180) return 2.0;
  return 3.5;
}

function hasSnareWrightBoon() {
  const e = getWayEntry('ranger');
  if (!e?.active || !Array.isArray(e.boons)) return false;
  return e.boons.includes('rn2b') || e.boons.some((b) => b.endsWith('_snare_wright'));
}

/**
 * Creates a Ranger field-trap host managing live traps, visual flats/rings, arrow detonation,
 * Frontier v2 ally immunity, town witness law, floating-origin shifting, and QuickLoad reset.
 * @param {{
 *   hitEffects?: () => any,
 *   impactFx?: () => any,
 *   playerEntity?: () => any,
 *   playerPos?: () => ArrayLike<number>|null,
 *   isOnline?: () => boolean,
 *   isShotMode?: () => boolean,
 *   inTown?: () => boolean,
 *   witnesses?: () => Iterable<any>,
 *   say?: (msg: string) => void,
 *   dealDamage?: (foe: any, dmg: number, opts?: any) => void,
 *   onTrapCrime?: (victim: any, trap: any) => void,
 *   onDeed?: (bucket: 'craft'|'field'|'milestone', amount: number) => void,
 * }} [deps]
 */
export function createRangerTrapHost(deps = {}) {
  /** @type {Array<{
   *   id: number,
   *   def: any,
   *   pos: number[],
   *   flat: { move?: (p: number[]) => void, retire?: () => void } | null,
   *   armed: boolean,
   *   sprung: boolean,
   *   triggersLeft: number,
   *   remainingS: number,
   *   ringPulseS: number,
   *   lurePulseS: number,
   *   wildheartBoosted: boolean,
   *   hitCooldowns: WeakMap<object, number>,
   * }>} */
  const _traps = [];

  /** Active lingering ground hazard zones (Pitch Firepot 5s burn / Frost-Venom 6s cloud). */
  /** @type {Array<{
   *   kind: 'fire'|'frostVenom',
   *   pos: number[],
   *   radiusM: number,
   *   remainingS: number,
   *   tickAccumS: number,
   *   dps: number,
   *   slowMult: number,
   *   slowS: number,
   *   fatigueFp: number,
   * }>} */
  const _zones = [];

  /** Active Iron Jaw (#785) 8s bleed DoTs ticked cleanly across all scenes. */
  /** @type {Array<{ foe: any, dps: number, remainingS: number, tickAccumS: number }>} */
  const _bleeds = [];

  let _nextId = 1;
  let _clockS = 0;
  const _cleanupKey = `rangerTrapHost:${Math.random().toString(36).slice(2, 8)}`;

  function retireTrapAt(index) {
    const tr = _traps[index];
    if (!tr) return;
    try {
      tr.flat?.retire?.();
    } catch {
      /* ignore flat teardown error */
    }
    _traps.splice(index, 1);
  }

  function clear() {
    while (_traps.length > 0) retireTrapAt(_traps.length - 1);
    _zones.length = 0;
    _bleeds.length = 0;
  }

  function deployTrap(defOrIdx, pos, opts = {}) {
    if (!rangerTrapsEnabled()) return null;
    if (deps.isOnline?.()) {
      deps.say?.(t('ways.trap.coopDisabled', 'Field traps are unavailable while playing online.'));
      return null;
    }
    const def = typeof defOrIdx === 'number' ? rangerTrapDef(defOrIdx) : defOrIdx;
    if (!def || !isFinitePos3(pos)) return null;

    ensureWaysItemArchiveTextures();
    const cap = maxActiveTraps();
    if (_traps.length >= cap) {
      retireTrapAt(0);
      deps.say?.(t('ways.trap.capReached', 'You already have {cap} traps set; the oldest springs harmlessly.', { cap }));
    }

    const p = [pos[0], pos[1], pos[2]];
    const fx = deps.hitEffects?.();
    const flat = fx?.showFlyingFlat
      ? fx.showFlyingFlat(WAYS_ITEM_ARCHIVE, p, { record: def.record, fps: 1, scale: def.scale })
      : null;

    const tr = {
      id: _nextId++,
      def,
      pos: p,
      flat,
      armed: true,
      sprung: false,
      triggersLeft: def.maxTriggers ?? 1,
      remainingS: def.durationS > 0 ? def.durationS : Infinity,
      ringPulseS: 0,
      lurePulseS: 0,
      wildheartBoosted: Boolean(opts.wildheartBoosted),
      hitCooldowns: new WeakMap(),
    };
    _traps.push(tr);

    const name = t(def.nameKey, def.name);
    if (def.index === 788) {
      deps.say?.(t('ways.trap.lureActive', "The lure's scent and chime draw nearby foes."));
    } else {
      deps.say?.(t('ways.trap.placed', '{name} armed.', { name }));
    }
    return tr;
  }

  function checkTownCrime(tr, victim) {
    if (tr.def.nonLethal) return;
    if (!deps.inTown?.()) return;
    const isNeutralOrGuard = victim.hostile === false || victim.isGuard === true || victim.crimeOnAssault === true;
    if (!isNeutralOrGuard) return;
    const wit = deps.witnesses?.();
    const witnessed = !wit || hasCrimeWitness({
      mode: 'exterior',
      playerEntity: deps.playerEntity?.() ?? null,
      playerFeet: tr.pos,
      victim,
      pool: [...wit],
    }).witnessed;
    if (witnessed) {
      if (isWayActive('ranger')) {
        shiftWayHarmony('ranger', -8, { entity: deps.playerEntity?.() ?? null });
      }
      deps.onTrapCrime?.(victim, tr);
    }
  }

  function triggerTrapOnFoe(tr, foe, foesList, opts = {}) {
    const def = tr.def;
    const player = deps.playerEntity?.() ?? null;
    const rank = isWayActive('ranger') ? wayRank('ranger') : 0;
    const boonMult = hasSnareWrightBoon() ? 1.15 : 1.0;
    const qMods = foe ? quarryCombatMods(player, foe.entity ?? foe) : { trapPotencyMult: 1.0 };
    const pot = boonMult * (qMods.trapPotencyMult || 1.0) * (opts.arrowDetonated ? 1.15 : 1.0);
    const nowS = Number.isFinite(opts.nowS) ? /** @type {number} */ (opts.nowS) : tacticsNow();
    const name = t(def.nameKey, def.name);

    if (def.index === 785) {
      // #785 Iron Jaw Trap: damage + ai.rootUntil + forceStaggerFoe + 8s bleed, 100% reusable!
      const dmg = Math.max(1, Math.round((14 + rank * 4) * pot));
      const rootS = ironJawRootSeconds(foe);
      if (foe?.ai) {
        foe.ai.rootUntil = Math.max(Number(foe.ai.rootUntil) || 0, nowS + rootS);
        foe.ai.moving = false;
      }
      if (foe?.ai && foe.entity) {
        forceStaggerFoe(foe.ai, foe.entity, Math.min(1.0, rootS * 0.5), { source: 'trap' });
      }
      deps.dealDamage?.(foe, dmg, { source: 'trap', trapIndex: 785, bleedS: 8, bleedDps: 3 + rank });
      if (foe && !foe.dead) {
        _bleeds.push({ foe, dps: Math.max(1, Math.round((3 + rank) * pot)), remainingS: 8.0, tickAccumS: 0 });
      }
      checkTownCrime(tr, foe);
      deps.say?.(t('ways.trap.triggered', '{name} springs on {target}!', { name, target: foe?.entity?.name ?? 'foe' }));
      tr.armed = false;
      tr.sprung = true; // Stays on ground for 100% reclaim via E!
      deps.onDeed?.('field', 6);
      return true;
    }

    if (def.index === 786) {
      // #786 Briar Caltrops: -45% slow + stamina drain on pass, up to 4 passes
      const dmg = Math.max(1, Math.round((4 + rank) * pot));
      if (foe?.ai) {
        const prevSlow = foe.ai.slowUntil > nowS ? (Number(foe.ai.slowMult) || 1) : 1;
        foe.ai.slowUntil = Math.max(Number(foe.ai.slowUntil) || 0, nowS + 3.0);
        foe.ai.slowMult = Math.min(prevSlow, 0.55);
      }
      drainFoeFatigueWithClassicFallback(foe, Math.round(14 * pot) * FATIGUE_MULTIPLIER, { nowS });
      deps.dealDamage?.(foe, dmg, { source: 'trap', trapIndex: 786 });
      checkTownCrime(tr, foe);
      tr.triggersLeft -= 1;
      return true;
    }

    if (def.index === 787) {
      // #787 Pitch Firepot: 3.5m fire blast + 5s burning ground
      const blastDmg = Math.max(1, Math.round((20 + rank * 5) * pot));
      const allowAllyFF = aoeAllyFriendlyFireEnabled();
      for (const f of foesList ?? []) {
        if (!f || f.dead || !f.ai?.feet) continue;
        if (isTrapExemptAlly(f) && !allowAllyFF) continue;
        const d = Math.hypot(f.ai.feet[0] - tr.pos[0], f.ai.feet[2] - tr.pos[2]);
        if (d <= def.blastRadiusM) {
          deps.dealDamage?.(f, blastDmg, { source: 'trap', trapIndex: 787, element: 'fire' });
          checkTownCrime(tr, f);
        }
      }
      _zones.push({
        kind: 'fire',
        pos: [...tr.pos],
        radiusM: def.blastRadiusM,
        remainingS: def.burnGroundS ?? 5.0,
        tickAccumS: 0,
        dps: Math.round((5 + rank) * pot),
        slowMult: 1.0,
        slowS: 0,
        fatigueFp: 0,
      });
      const fx = deps.impactFx?.();
      if (fx?.burst) fx.burst('fire', tr.pos, { area: def.blastRadiusM, ground: tr.pos[1] });
      else fx?.spawn?.('fire', tr.pos, { radius: def.blastRadiusM });
      if (opts.arrowDetonated) {
        deps.say?.(t('ways.trap.detonated', 'Your arrow detonates the {name}!', { name }));
      } else if (foe) {
        deps.say?.(t('ways.trap.triggered', '{name} springs on {target}!', { name, target: foe?.entity?.name ?? 'foe' }));
      }
      tr.armed = false;
      tr.sprung = true;
      tr.triggersLeft = 0;
      deps.onDeed?.('field', 8);
      return true;
    }

    if (def.index === 789) {
      // #789 Frost-Venom Snare: 3.2m cloud (-40% slow 6s + fatigue drain + poison to living)
      const blastDmg = Math.max(1, Math.round((12 + rank * 3) * pot));
      const allowAllyFF = aoeAllyFriendlyFireEnabled();
      for (const f of foesList ?? []) {
        if (!f || f.dead || !f.ai?.feet) continue;
        if (isTrapExemptAlly(f) && !allowAllyFF) continue;
        const d = Math.hypot(f.ai.feet[0] - tr.pos[0], f.ai.feet[2] - tr.pos[2]);
        if (d <= def.blastRadiusM) {
          if (f.ai) {
            const prevSlow = f.ai.slowUntil > nowS ? (Number(f.ai.slowMult) || 1) : 1;
            f.ai.slowUntil = Math.max(Number(f.ai.slowUntil) || 0, nowS + 6.0);
            f.ai.slowMult = Math.min(prevSlow, 0.60);
          }
          drainFoeFatigueWithClassicFallback(f, Math.round(22 * pot) * FATIGUE_MULTIPLIER, { nowS });
          const poisonDmg = isTargetImmuneToAlchemyPoison(f.entity) ? 0 : Math.round(4 * pot);
          deps.dealDamage?.(f, blastDmg + poisonDmg, { source: 'trap', trapIndex: 789, element: 'frost' });
          checkTownCrime(tr, f);
        }
      }
      _zones.push({
        kind: 'frostVenom',
        pos: [...tr.pos],
        radiusM: def.blastRadiusM,
        remainingS: def.cloudDurationS ?? 6.0,
        tickAccumS: 0,
        dps: Math.round((3 + Math.floor(rank / 2)) * pot),
        slowMult: 0.60,
        slowS: 2.0,
        fatigueFp: 8,
      });
      const fx = deps.impactFx?.();
      if (fx?.burst) fx.burst('frost', tr.pos, { area: def.blastRadiusM, ground: tr.pos[1] });
      else fx?.spawn?.('frost', tr.pos, { radius: def.blastRadiusM });
      if (opts.arrowDetonated) {
        deps.say?.(t('ways.trap.detonated', 'Your arrow detonates the {name}!', { name }));
      } else if (foe) {
        deps.say?.(t('ways.trap.triggered', '{name} springs on {target}!', { name, target: foe?.entity?.name ?? 'foe' }));
      }
      tr.armed = false;
      tr.sprung = true;
      tr.triggersLeft = 0;
      deps.onDeed?.('field', 8);
      return true;
    }

    return false;
  }

  /**
   * Tests arrow segment `[a, b]` against active detonatable traps (`#787` / `#789`, `r = 0.65m`).
   * Called from BOTH `arrowFlight.js` (exterior/interior) and `dungeonContext.js`!
   * @param {ArrayLike<number>} a
   * @param {ArrayLike<number>} b
   * @param {{ foes?: Iterable<any>, arrowTemplate?: number, nowS?: number }} [opts]
   */
  function checkArrowHitsTrap(a, b, opts = {}) {
    if (!isFinitePos3(a) || !isFinitePos3(b) || _traps.length === 0) return null;
    for (let i = _traps.length - 1; i >= 0; i--) {
      const tr = _traps[i];
      if (!tr.armed || !tr.def.detonatable) continue;
      const d = pointSegmentDist3(tr.pos, a, b);
      if (d <= TRAP_ARROW_DETONATE_RADIUS_M) {
        const foesArr = opts.foes ? [...opts.foes] : [];
        triggerTrapOnFoe(tr, null, foesArr, { arrowDetonated: true, arrowTemplate: opts.arrowTemplate, nowS: opts.nowS });
        retireTrapAt(i);
        return tr;
      }
    }
    return null;
  }

  /**
   * Finds nearest reclaimable owned trap within `maxDist` (2.5m) of player eye along look dir.
   * Reclaimable: any armed trap OR a sprung `#785 Iron Jaw Trap` (100% reusable!).
   */
  function nearestOwnedTrap(eye, dir, maxDist = TRAP_RECLAIM_MAX_M) {
    if (!isFinitePos3(eye) || _traps.length === 0) return null;
    const hasDir = isFinitePos3(dir);
    let best = null;
    let bestScore = Infinity;
    for (const tr of _traps) {
      const reclaimable = tr.armed || (tr.sprung && tr.def.reusable);
      if (!reclaimable) continue;
      const dx = tr.pos[0] - eye[0];
      const dy = tr.pos[1] - eye[1];
      const dz = tr.pos[2] - eye[2];
      const dist = Math.hypot(dx, dy, dz);
      if (dist > maxDist) continue;
      if (hasDir && dist > 0.2) {
        const dot = (dx * dir[0] + dy * dir[1] + dz * dir[2]) / dist;
        if (dot < 0.45) continue;
      }
      if (dist < bestScore) {
        bestScore = dist;
        best = tr;
      }
    }
    return best;
  }

  /** Reclaims an owned trap back into `entity.items` via canonical `createRangerTrap`. */
  function reclaimTrap(trapOrId, entity) {
    const id = typeof trapOrId === 'number' ? trapOrId : trapOrId?.id;
    const idx = _traps.findIndex((x) => x.id === id);
    if (idx < 0) return false;
    const tr = _traps[idx];
    if (!tr.armed && !(tr.sprung && tr.def.reusable)) return false;
    retireTrapAt(idx);
    if (entity) {
      entity.items = entity.items || [];
      const item = createRangerTrap(tr.def.index, 1);
      if (item) addItem(entity.items, item);
    }
    deps.say?.(t('ways.trap.reclaimed', 'Recovered {name}.', { name: t(tr.def.nameKey, tr.def.name) }));
    return true;
  }

  /** Pause-safe per-frame tick for live traps, owner-only rings, lures, triggers, and ground hazards. */
  function tick(dt, frameCtx = {}) {
    if (frameCtx.paused || !(dt > 0)) return;
    _clockS += dt;
    if (_traps.length === 0 && _zones.length === 0 && _bleeds.length === 0) return;
    const foesArr = frameCtx.foes ? [...frameCtx.foes] : [];
    const pPos = frameCtx.playerPos ?? deps.playerPos?.() ?? null;
    const isShot = Boolean(frameCtx.isShot ?? deps.isShotMode?.());
    const fx = deps.impactFx?.() ?? null;
    const nowS = Number.isFinite(frameCtx.nowS) ? /** @type {number} */ (frameCtx.nowS) : tacticsNow();

    // 1. Step active traps
    for (let i = _traps.length - 1; i >= 0; i--) {
      const tr = _traps[i];
      if (Number.isFinite(tr.remainingS)) {
        tr.remainingS -= dt;
        if (tr.remainingS <= 0) {
          retireTrapAt(i);
          continue;
        }
      }

      // Owner-only subtle ground ring (<= 18m, hidden in ?shot)
      if (!isShot && tr.armed && fx && (fx.emitRing || fx._decal) && isFinitePos3(pPos)) {
        tr.ringPulseS -= dt;
        if (tr.ringPulseS <= 0) {
          const distP = Math.hypot(tr.pos[0] - pPos[0], tr.pos[2] - pPos[2]);
          if (distP <= TRAP_OWNER_RING_MAX_M) {
            const rad = tr.def.triggerRadiusM <= 4 ? tr.def.triggerRadiusM : 1.0;
            if (fx.emitRing) {
              fx.emitRing(tr.pos, rad, tr.def.ringColor);
            } else if (fx._decal) {
              const rc = tr.def.ringColor;
              const look = { hot: rc, main: rc, end: rc };
              fx._decal(look, [tr.pos[0], tr.pos[1] + 0.04, tr.pos[2]], {
                r0: rad * 0.85,
                r1: rad,
                band: 0.08,
                life: 1.35,
                fadeIn: 0.15,
                I: 0.55,
              });
            }
          }
          tr.ringPulseS = 1.4;
        }
      }

      if (!tr.armed) continue;

      // #788 Hunter's Lure: non-lethal pull via ai.investigate()
      if (tr.def.index === 788) {
        tr.lurePulseS -= dt;
        if (tr.lurePulseS <= 0) {
          tr.lurePulseS = 1.5;
          for (const f of foesArr) {
            if (isTrapExemptAlly(f) || !f.ai?.feet) continue;
            if (f.ai.noticedPlayer || f.ai.inSight) continue;
            const isBeast = f.entity?.isClass === false;
            const radius = tr.wildheartBoosted && isBeast ? tr.def.beastBoostRadiusM : tr.def.triggerRadiusM;
            const d = Math.hypot(f.ai.feet[0] - tr.pos[0], f.ai.feet[2] - tr.pos[2]);
            if (d <= radius && typeof f.ai.investigate === 'function') {
              f.ai.investigate(tr.pos, { durationS: 6, pace: 0.65 });
              if (tr.wildheartBoosted && isBeast) {
                f._wildheartCalmUntil = nowS + 6.0;
              }
            }
          }
        }
        continue;
      }

      // Lethal/CC traps (#785, #786, #787, #789): check hostile non-ally foes inside trigger radius
      for (const f of foesArr) {
        if (isTrapExemptAlly(f) || !f.ai?.feet) continue;
        const d = Math.hypot(f.ai.feet[0] - tr.pos[0], f.ai.feet[2] - tr.pos[2]);
        if (d > tr.def.triggerRadiusM) continue;

        if (tr.def.index === 786) {
          // Caltrops: per-foe 1.2s cooldown between triggers
          const nextOk = tr.hitCooldowns.get(f) ?? -Infinity;
          if (_clockS < nextOk) continue;
          tr.hitCooldowns.set(f, _clockS + 1.2);
          triggerTrapOnFoe(tr, f, foesArr, { nowS });
          if (tr.triggersLeft <= 0) {
            retireTrapAt(i);
            break;
          }
        } else {
          triggerTrapOnFoe(tr, f, foesArr, { nowS });
          if (!tr.def.reusable) retireTrapAt(i);
          break;
        }
      }
    }

    // 2. Step lingering ground zones (Pitch Firepot burn / Frost-Venom cloud)
    const allowAllyFF = aoeAllyFriendlyFireEnabled();
    for (let i = _zones.length - 1; i >= 0; i--) {
      const z = _zones[i];
      z.remainingS -= dt;
      if (z.remainingS <= 0) {
        _zones.splice(i, 1);
        continue;
      }
      z.tickAccumS += dt;
      if (z.tickAccumS < 1.0) continue;
      z.tickAccumS -= 1.0;
      for (const f of foesArr) {
        if (!f || f.dead || !f.ai?.feet) continue;
        if (isTrapExemptAlly(f) && !allowAllyFF) continue;
        const d = Math.hypot(f.ai.feet[0] - z.pos[0], f.ai.feet[2] - z.pos[2]);
        if (d > z.radiusM) continue;
        if (z.slowS > 0 && f.ai) {
          const prevSlow = f.ai.slowUntil > nowS ? (Number(f.ai.slowMult) || 1) : 1;
          f.ai.slowUntil = Math.max(Number(f.ai.slowUntil) || 0, nowS + z.slowS);
          f.ai.slowMult = Math.min(prevSlow, z.slowMult);
        }
        if (z.fatigueFp > 0) {
          drainFoeFatigueWithClassicFallback(f, z.fatigueFp * FATIGUE_MULTIPLIER, { nowS });
        }
        if (z.dps > 0) {
          const skipPoison = z.kind === 'frostVenom' && isTargetImmuneToAlchemyPoison(f.entity);
          if (!skipPoison) deps.dealDamage?.(f, z.dps, { source: 'trapZone', element: z.kind === 'fire' ? 'fire' : 'frost' });
        }
      }
    }

    // 3. Step Iron Jaw (#785) 8s bleed DoTs
    for (let i = _bleeds.length - 1; i >= 0; i--) {
      const bl = _bleeds[i];
      if (!bl.foe || bl.foe.dead || (bl.foe.entity?.health ?? 1) <= 0) {
        _bleeds.splice(i, 1);
        continue;
      }
      bl.remainingS -= dt;
      bl.tickAccumS += dt;
      while (bl.tickAccumS >= 1.0 && !bl.foe.dead) {
        bl.tickAccumS -= 1.0;
        deps.dealDamage?.(bl.foe, bl.dps, { source: 'trapBleed', trapIndex: 785 });
      }
      if (bl.remainingS <= 0 || bl.foe.dead) {
        _bleeds.splice(i, 1);
      }
    }
  }

  function offsetAll(offset) {
    if (!isFinitePos3(offset)) return;
    for (const tr of _traps) {
      tr.pos[0] += offset[0];
      tr.pos[1] += offset[1];
      tr.pos[2] += offset[2];
      tr.flat?.move?.(tr.pos);
    }
    for (const z of _zones) {
      z.pos[0] += offset[0];
      z.pos[1] += offset[1];
      z.pos[2] += offset[2];
    }
  }

  // Register active-only HUD chip keyed by unique host id (0 chips when 0 traps deployed; dungeon dispose never nukes exterior!)
  registerWayHudChipProvider(_cleanupKey, () => {
    if (_traps.length === 0) return [];
    const cap = maxActiveTraps();
    const label = t('ways.hud.trapsChip', 'Traps');
    return [
      {
        key: 'ways:traps',
        id: 'ways:traps',
        kind: 'buff',
        name: label,
        glyph: 'way_quarry',
        foot: `${_traps.length}/${cap}`,
        blink: false,
        meta: label,
        lines: _traps.map((tr) => t(tr.def.nameKey, tr.def.name)),
      },
    ];
  });

  registerWaysCleanupHandler(_cleanupKey, (scope) => {
    if (scope === 'all' || scope === 'scene' || scope === 'restore' || scope === 'ranger') {
      clear();
    }
  });

  function dispose() {
    clear();
    registerWayHudChipProvider(_cleanupKey, null);
    registerWaysCleanupHandler(_cleanupKey, null);
  }

  return {
    deployTrap,
    tick,
    checkArrowHitsTrap,
    nearestOwnedTrap,
    reclaimTrap,
    activeTraps: () => _traps.slice(),
    activeTrapCount: () => _traps.length,
    offsetAll,
    clear,
    dispose,
  };
}
