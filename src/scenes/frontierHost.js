// @ts-check
// Runtime lifecycle host for Frontier sites across loaded world pixels:
// - Spawns peaceful roadside post NPCs (Watchmen, Rangers, Travelers, Pilgrims) once per visit within 90m
// - Enforces regional wanted checks (<= 25m) for peaceful Watchmen/Rangers without interrupting law-abiding travel
// - Ticks hostile Frontier WodSpawners identically to stock WoD camps
// - Manages Wave 2 .RMB strongholds: staged outer (<= 90m) / inner (<= 45m) garrison wake,
//   Layer 1 surfaceHit battlement perches, primary/barred doors, and exterior strongbox loot
// - Resets cleanly on QuickLoad / restorePlayer

import { t } from '../systems/textManager.js';
import { decorateGreetingWithEpithet } from '../systems/ways/waysCore.js';
import {
  DOOR_ACTIVATION_DISTANCE,
  RAY_DISTANCE,
  TREASURE_ACTIVATION_DISTANCE,
  pickActivatableHit,
  tooFarAwayText,
} from '../player/activate.js';
import {
  buildUnifiedFrontierInteriorBlueprint,
  buildUnifiedFrontierInteriorRoster,
} from '../world/frontier/frontierCenterpiece.js';
import { generateMiniDungeonContainerLoot } from '../systems/miniDungeons/miniDungeonLoot.js';
import { PLAYER_TARGET } from '../characters/enemy/enemyTargets.js';

const PEACEFUL_SPAWN_RANGE_M = 90;
const STRONGHOLD_OUTER_RANGE_M = 90;
const STRONGHOLD_INNER_RANGE_M = 45;
const STRONGHOLD_SPOT_RANGE_M = 160;
const STRONGHOLD_COMPASS_REACH_M = 180;
const STRONGHOLD_TARGET_CULL_M = RAY_DISTANCE + 60;
const STRONGHOLD_TARGET_CULL_SQ = STRONGHOLD_TARGET_CULL_M * STRONGHOLD_TARGET_CULL_M;
const MAX_CACHED_STRONGBOXES = 32;
const MAX_CACHED_INTERIORS = 24;
const TILE_M = 6.4;
const DOWN = [0, -1, 0];

/**
 * Deterministic PRNG (mulberry32) for seeded strongbox & interior loot.
 * @param {number} seed
 * @returns {() => number}
 */
function seededRng(seed) {
  let a = (Number(seed) | 0) >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let r = Math.imul(a ^ (a >>> 15), 1 | a);
    r = (r + Math.imul(r ^ (r >>> 7), 61 | r)) ^ r;
    return ((r ^ (r >>> 14)) >>> 0) / 4294967296;
  };
}

/**
 * Checks whether a position-like value (Array or TypedArray such as Float32Array)
 * has at least 3 finite numeric coordinates.
 * @param {any} pos
 * @returns {boolean}
 */
function hasFinitePos3(pos) {
  return (
    !!pos &&
    typeof pos.length === 'number' &&
    pos.length >= 3 &&
    Number.isFinite(pos[0]) &&
    Number.isFinite(pos[1]) &&
    Number.isFinite(pos[2])
  );
}

/**
 * Whether a Frontier NPC entry represents a law-enforcing post guard
 * (Watchman or Ranger) rather than a civilian traveler or pilgrim.
 * @param {any} meta
 * @returns {boolean}
 */
function isWatchRole(meta) {
  return !!meta && !meta.isTraveler && meta.role !== 'pilgrim';
}

/**
 * Returns true if `foe` is a live peaceful Waystation Traveler who can open peddler trade & road rumors.
 * @param {any} foe
 * @returns {boolean}
 */
export function isFrontierTraveler(foe) {
  return !!foe && !foe.dead && !foe._gone && foe.allied === true && !foe.ai?.isHostile && !!foe._frontierMeta?.isTraveler;
}

/**
 * Returns a clean friendly hover display label for a peaceful Frontier roadside NPC.
 * @param {any} meta
 * @returns {string}
 */
export function frontierPeacefulLabel(meta) {
  if (!meta) return t('frontier.role.watchman', 'Roadside Watchman');
  if (meta.isTraveler || meta.role === 'traveler') return t('frontier.role.traveler', 'Waystation Traveler');
  if (meta.role === 'ranger') return t('frontier.role.ranger', 'Frontier Ranger');
  if (meta.role === 'pilgrim') return t('frontier.role.pilgrim', 'Shrine Pilgrim');
  return t('frontier.role.watchman', 'Roadside Watchman');
}

/**
 * Creates the runtime Frontier site host.
 *
 * @param {{
 *   built: Map<string, any> | (() => Map<string, any>),
 *   pixelTranslation: (px: number, py: number, out?: number[]) => ArrayLike<number>,
 *   spawnFoe: (mobileType: number, pos: number[], opts?: any) => Promise<any>,
 *   removeFoe?: (foe: any) => void,
 *   heightAt?: (wx: number, wz: number) => number | undefined,
 *   surfaceHit?: (origin: number[], dir: number[], maxDist: number) => { dist?: number } | null,
 *   insideSolid?: (pt: number[]) => boolean,
 *   standFrontierAction?: (p: any, w: any, act: any, x?: number, y?: number, z?: number) => void,
 *   isPlayerWantedInRegion?: (regionIndex?: number) => boolean,
 *   onWantedHalt?: () => void,
 *   regionIndexAt?: (px: number, py: number) => number,
 *   isArriving?: () => boolean,
 *   say?: (line: string) => void,
 *   enterMiniDungeon?: (site: any, opts?: any) => any,
 *   openLootList?: (items: any[], opts?: any) => any,
 *   unlockContainer?: (opts: { site: any, cont: any, onUnlocked: () => void }) => void,
 *   playBarredSound?: () => void,
 *   openTravelerTalk?: (foe: any) => boolean,
 *   playerLevel?: () => number,
 *   playerGender?: () => string,
 *   activeInteriorId?: () => string | null,
 * }} deps
 */
export function createFrontierHost(deps) {
  /** @type {Set<string>} */
  const spawnedSites = new Set();
  /** @type {Map<string, string>} siteKey -> pixelKey */
  const sitePixelKeys = new Map();
  /** @type {Set<string>} */
  const wantedAlertedPosts = new Set();
  /** @type {any[]} */
  const livePeaceful = [];

  // Wave 2 stronghold tracking (all cleared on reset())
  /** @type {Set<string>} `${siteKey}:outer` | `${siteKey}:inner` */
  const spawnedStrongholdStages = new Set();
  /** @type {Map<string, string>} siteKey -> pixelKey */
  const strongholdPixelKeys = new Map();
  /** @type {any[]} */
  const liveGarrison = [];
  /** @type {Map<string, { items: any[], unlocked: boolean, opened: boolean }>} */
  const strongboxState = new Map();
  /** @type {Map<string, { site: any, bp: any }>} */
  const interiorCache = new Map();
  /** @type {Map<string, any>} saved interior overrides for unloaded fallback restore */
  const restoredInteriorOverrides = new Map();
  /** @type {Set<string>} */
  const spottedStrongholds = new Set();

  // Zero-GC scratch buffers for ray-pick interactables & compass marks
  /** @type {any[]} */
  const _targetPool = [];
  /** @type {any[]} */
  const _targetsOut = [];
  let _targetCount = 0;
  /** @type {any[]} */
  const _compassPool = [];
  /** @type {any[]} */
  const _compassOut = [];
  const _t = [0, 0, 0];
  const _playerFeet = [0, 0, 0];
  let _gen = 0;

  const getBuilt = () => (typeof deps.built === 'function' ? deps.built() : deps.built);

  /**
   * Pushes one pooled world-space AABB target into `_targetsOut` without per-frame allocation.
   * @param {string} key
   * @param {{ min: ArrayLike<number>, max: ArrayLike<number> }} localBox
   * @param {ArrayLike<number>} tr
   * @param {number} reach
   */
  function pushTarget(key, localBox, tr, reach) {
    let obj = _targetPool[_targetCount];
    if (!obj) {
      obj = {
        key: '',
        distance: RAY_DISTANCE,
        reach: DOOR_ACTIVATION_DISTANCE,
        aabb: { min: [0, 0, 0], max: [0, 0, 0] },
      };
      _targetPool[_targetCount] = obj;
    }
    obj.key = key;
    obj.distance = RAY_DISTANCE;
    obj.reach = reach;
    obj.aabb.min[0] = localBox.min[0] + tr[0];
    obj.aabb.min[1] = localBox.min[1] + tr[1];
    obj.aabb.min[2] = localBox.min[2] + tr[2];
    obj.aabb.max[0] = localBox.max[0] + tr[0];
    obj.aabb.max[1] = localBox.max[1] + tr[1];
    obj.aabb.max[2] = localBox.max[2] + tr[2];
    _targetsOut[_targetCount++] = obj;
  }

  /**
   * Finds the loaded pixel entry whose `frontierStronghold.siteKey` matches `siteKey`.
   * @param {string} siteKey
   * @returns {any | null}
   */
  function findStrongholdPixel(siteKey) {
    const pixels = getBuilt();
    if (!pixels || !siteKey) return null;
    for (const p of pixels.values()) {
      if (p?.frontierStronghold?.siteKey === siteKey) return p;
    }
    return null;
  }

  /**
   * Flips all live peaceful guards at `siteKey` hostile (e.g. when player is wanted nearby
   * or assaults someone at the post). Watchmen and Travelers share a post `campId`, so
   * flipping Watchmen hostile never causes them to attack post Travelers or Pilgrims.
   * @param {string} siteKey
   * @param {{ notifyWanted?: boolean, playerFeet?: ArrayLike<number> | null }} [opts]
   */
  function alertSite(siteKey, { notifyWanted = false, playerFeet = null } = {}) {
    if (!siteKey) return false;
    const targetFeet = hasFinitePos3(playerFeet)
      ? [Number(playerFeet[0]), Number(playerFeet[1]), Number(playerFeet[2])]
      : null;
    let flipped = false;
    for (let i = 0; i < livePeaceful.length; i++) {
      const f = livePeaceful[i];
      if (!f || f.dead || f._gone) continue;
      const meta = f._frontierMeta;
      if (!meta || meta.siteKey !== siteKey) continue;
      if (notifyWanted && !isWatchRole(meta)) continue;
      if (!f.allied) {
        if (!notifyWanted) {
          f._frontierWantedAlerted = false;
          if (f.entity) {
            f.entity.team = 'CityWatch';
            f.entity.mobileTeam = 'CityWatch';
          }
          if (f.ai) {
            f.ai.isHostile = true;
            f.ai.makeEnemyHostileToAttacker?.(PLAYER_TARGET, targetFeet);
            f.ai.target = PLAYER_TARGET;
            f.ai.detected = true;
            f.ai.inSight = true;
          }
        }
        continue;
      }
      f.allied = false;
      f._frontierWantedAlerted = !!notifyWanted;
      if (f.entity) {
        f.entity.team = 'CityWatch';
        f.entity.mobileTeam = 'CityWatch';
      }
      if (f.ai) {
        f.ai.isHostile = true;
        f.ai.makeEnemyHostileToAttacker?.(PLAYER_TARGET, targetFeet);
        f.ai.target = PLAYER_TARGET;
        f.ai.detected = true;
        f.ai.inSight = true;
      }
      flipped = true;
    }
    if (notifyWanted && flipped && !wantedAlertedPosts.has(siteKey)) {
      wantedAlertedPosts.add(siteKey);
      deps.onWantedHalt?.();
      deps.say?.(t('frontier.watch.wanted', 'Halt! You are wanted in this province!'));
    }
    return flipped;
  }

  /**
   * Clears wanted alert latches and calms live Watchmen that were only wanted-alerted
   * (skipping any personally assaulted via `_frontierCrimeReported`).
   */
  function onBountyCleared() {
    wantedAlertedPosts.clear();
    for (let i = 0; i < livePeaceful.length; i++) {
      const f = livePeaceful[i];
      if (!f || f.dead || f._gone) continue;
      if (f._frontierCrimeReported || !f._frontierWantedAlerted) continue;
      f._frontierWantedAlerted = false;
      f.allied = true;
      if (f.entity) {
        f.entity.team = 'PlayerAlly';
        f.entity.mobileTeam = 'PlayerAlly';
      }
      if (f.ai) {
        f.ai.isHostile = false;
        f.ai.target = null;
        f.ai.detected = false;
        f.ai.inSight = false;
      }
    }
  }

  /**
   * Nudges a Layer 0 spawn position clear of solid geometry when possible.
   * @param {number} wx
   * @param {number} wy
   * @param {number} wz
   * @param {number} yOff
   * @returns {[number, number, number]}
   */
  function nudgeGroundClear(wx, wy, wz, yOff = 0) {
    if (!deps.insideSolid?.([wx, wy + 0.9, wz])) return [wx, wy, wz];
    for (const rad of [1.5, 2.5]) {
      for (let k = 0; k < 8; k++) {
        const ang = (k * Math.PI) / 4;
        const nx = wx + Math.sin(ang) * rad;
        const nz = wz + Math.cos(ang) * rad;
        if (!deps.insideSolid([nx, wy + 0.9, nz])) {
          const ngy = deps.heightAt?.(nx, nz);
          const ny = Number.isFinite(ngy) ? /** @type {number} */ (ngy) + yOff : wy;
          return [nx, ny, nz];
        }
      }
    }
    return [wx, wy, wz];
  }

  /**
   * Spawns all declarative peaceful entries for a pixel's Frontier site once per visit.
   * @param {any} p
   * @param {ArrayLike<number>} tr
   */
  function spawnPeacefulSite(p, tr) {
    const site = p.frontierSite;
    const pop = p.frontierPopulation;
    if (!site?.rect || !Array.isArray(pop) || !pop.length) return;

    const pkey = `${p.px},${p.py}`;
    const siteKey = site.key || `${pkey}:${site.name}`;
    p._frontierPopGen = _gen;
    if (spawnedSites.has(siteKey)) return;
    spawnedSites.add(siteKey);
    sitePixelKeys.set(siteKey, pkey);

    const gen = _gen;
    const r = site.rect;
    for (let i = 0; i < pop.length; i++) {
      const entry = pop[i];
      if (!entry || !Number.isFinite(entry.mobileType)) continue;
      const rawX = tr[0] + r.x * TILE_M + (Number(entry.localX) || 0);
      const rawZ = tr[2] + r.y * TILE_M + (Number(entry.localZ) || 0);
      const yOff = Number(entry.localY) || 0;
      const rawGy = deps.heightAt?.(rawX, rawZ);
      const rawY = Number.isFinite(rawGy)
        ? /** @type {number} */ (rawGy) + yOff
        : (Number.isFinite(p.centerHeight) ? p.centerHeight : 0) + tr[1] + yOff;
      const [wx, wy, wz] = nudgeGroundClear(rawX, rawY, rawZ, yOff);

      const hit = deps.surfaceHit ? deps.surfaceHit([wx, wy + 0.2, wz], DOWN, 3) : null;
      const hitDist = hit && Number.isFinite(hit.dist) ? hit.dist : null;
      const yaw = Number.isFinite(entry.yawRad) ? entry.yawRad : 0;

      Promise.resolve(
        deps.spawnFoe(entry.mobileType, [wx, wy, wz], {
          yaw,
          gender: entry.gender,
          allied: true,
          placed: true,
          groundAlign: { hitDist },
        }),
      )
        .then((f) => {
          if (!f) return;
          if (gen !== _gen || !spawnedSites.has(siteKey)) {
            deps.removeFoe?.(f);
            return;
          }
          if (!f.ai || !f.entity) return;
          const postCampId = `frontier-post:${siteKey}`;
          f.allied = true;
          f.ai.isHostile = false;
          f.campId = postCampId;
          f.entity.campId = postCampId;
          f.entity.pacifyImmune = true;
          f._frontierMeta = {
            siteKey,
            px: p.px,
            py: p.py,
            crimeOnAssault: !!entry.crimeOnAssault,
            wantedRangeM: Number(entry.wantedRangeM) || 0,
            role: entry.role ?? 'watchman',
            isTraveler: !!entry.isTraveler,
          };
          const roleLabel = frontierPeacefulLabel(f._frontierMeta);
          f.entity.name = roleLabel;
          f.entity.properName = roleLabel;
          livePeaceful.push(f);
        })
        .catch(() => {});
    }
  }

  /**
   * Spawns one wake stage (`'outer'` <= 90m or `'inner'` <= 45m) of a Frontier `.RMB` stronghold garrison.
   * Layer 1 perches align strictly via `surfaceHit([wx, wy + 0.5, wz], DOWN, 3)` — NEVER `heightAt(wx, wz)`.
   *
   * @param {any} sh
   * @param {'outer'|'inner'} stage
   * @param {ArrayLike<number>} tr
   * @param {string | null} [pkey]
   */
  function spawnStrongholdStage(sh, stage, tr, pkey = null) {
    if (stage === 'outer') sh._frontierOuterGen = _gen;
    else sh._frontierInnerGen = _gen;
    const stageKey = `${sh.siteKey}:${stage}`;
    if (spawnedStrongholdStages.has(stageKey)) return;
    spawnedStrongholdStages.add(stageKey);
    const resolvedPkey = pkey || (Number.isFinite(sh.px) && Number.isFinite(sh.py) ? `${sh.px},${sh.py}` : null);
    if (resolvedPkey) strongholdPixelKeys.set(sh.siteKey, resolvedPkey);

    const gen = _gen;
    const roster = Array.isArray(sh.garrison) ? sh.garrison : [];
    for (let i = 0; i < roster.length; i++) {
      const g = roster[i];
      if (!g || g.stage !== stage || !Number.isFinite(g.mobileType)) continue;
      const yaw = Number.isFinite(g.yaw) ? g.yaw : 0;

      let spawnPos;
      /** @type {number | null} */
      let hitDist = null;

      if (g.layer === 1) {
        // CRITICAL LAYER 1 SEAM: align to battlement/roof geometry via surfaceHit ONLY (never heightAt)
        const wx = tr[0] + g.x;
        const wy = tr[1] + g.y;
        const wz = tr[2] + g.z;
        const hit = deps.surfaceHit ? deps.surfaceHit([wx, wy + 0.5, wz], DOWN, 3) : null;
        hitDist = hit && Number.isFinite(hit.dist) ? hit.dist : null;
        spawnPos = [wx, wy + 0.5, wz];
      } else {
        const rawX = tr[0] + g.x;
        const rawZ = tr[2] + g.z;
        const gy = deps.heightAt?.(rawX, rawZ);
        const rawY = Number.isFinite(gy) ? /** @type {number} */ (gy) : tr[1] + g.y;
        const [wx, wy, wz] = nudgeGroundClear(rawX, rawY, rawZ, 0);
        const hit = deps.surfaceHit ? deps.surfaceHit([wx, wy + 0.2, wz], DOWN, 3) : null;
        hitDist = hit && Number.isFinite(hit.dist) ? hit.dist : null;
        spawnPos = [wx, wy, wz];
      }

      Promise.resolve(
        deps.spawnFoe(g.mobileType, spawnPos, {
          yaw,
          allied: false,
          placed: true,
          groundAlign: { hitDist },
          ...(g.isCommander ? { eliteFoe: true } : {}),
        }),
      )
        .then((f) => {
          if (!f) return;
          if (gen !== _gen || !spawnedStrongholdStages.has(stageKey)) {
            deps.removeFoe?.(f);
            return;
          }
          if (!f.ai || !f.entity) return;
          const campKey = `frontier:${sh.siteKey}`;
          f.campId = campKey;
          f.entity.campId = campKey;
          f._frontierStronghold = {
            siteKey: sh.siteKey,
            pixelKey: resolvedPkey,
            layer: g.layer,
            stage: g.stage,
            isCommander: !!g.isCommander,
            role: g.role,
          };
          liveGarrison.push(f);
        })
        .catch(() => {});
    }
  }

  /**
   * Returns pooled world-space interactable targets for all loaded Frontier strongholds
   * (primary enterable door, barred doors, and exterior strongbox).
   * @param {ArrayLike<number> | null} [rayOrigin]
   */
  function targets(rayOrigin = null) {
    _targetCount = 0;
    const pixels = getBuilt();
    if (!pixels) {
      _targetsOut.length = 0;
      return _targetsOut;
    }
    const cullByOrigin = hasFinitePos3(rayOrigin);
    const ox = cullByOrigin ? /** @type {ArrayLike<number>} */ (rayOrigin)[0] : 0;
    const oz = cullByOrigin ? /** @type {ArrayLike<number>} */ (rayOrigin)[2] : 0;

    for (const p of pixels.values()) {
      const sh = p?.frontierStronghold;
      if (!sh) continue;
      const tr = deps.pixelTranslation(p.px, p.py, _t);
      if (!hasFinitePos3(tr)) continue;
      if (cullByOrigin && hasFinitePos3(sh.center)) {
        const dx = tr[0] + sh.center[0] - ox;
        const dz = tr[2] + sh.center[2] - oz;
        if (dx * dx + dz * dz > STRONGHOLD_TARGET_CULL_SQ) continue;
      }
      if (sh.primaryDoor?.aabb) {
        sh._primaryDoorKey ??= `frontierDoor:${sh.siteKey}:primary`;
        pushTarget(sh._primaryDoorKey, sh.primaryDoor.aabb, tr, DOOR_ACTIVATION_DISTANCE);
      }
      if (Array.isArray(sh.barredDoors) && sh.barredDoors.length > 0) {
        if (!sh._barredDoorKeys || sh._barredDoorKeys.length !== sh.barredDoors.length) {
          sh._barredDoorKeys = sh.barredDoors.map((_, i) => `frontierDoor:${sh.siteKey}:barred:${i}`);
        }
        for (let i = 0; i < sh.barredDoors.length; i++) {
          const bd = sh.barredDoors[i];
          if (bd?.aabb) {
            pushTarget(sh._barredDoorKeys[i], bd.aabb, tr, DOOR_ACTIVATION_DISTANCE);
          }
        }
      }
      if (sh.strongbox?.aabb) {
        sh._strongboxKey ??= `frontierBox:${sh.siteKey}`;
        pushTarget(sh._strongboxKey, sh.strongbox.aabb, tr, TREASURE_ACTIVATION_DISTANCE);
      }
    }
    _targetsOut.length = _targetCount;
    return _targetsOut;
  }

  /**
   * Ray-picks the nearest Frontier stronghold door or strongbox along `(rayOrigin, rayDir)`.
   * @param {ArrayLike<number>} rayOrigin
   * @param {ArrayLike<number>} rayDir
   * @param {number} [maxDist]
   * @param {any} [hitCollider]
   */
  function pickInteractable(rayOrigin, rayDir, maxDist = RAY_DISTANCE, hitCollider = null) {
    const list = targets(rayOrigin);
    if (!list.length) return null;
    const hit = pickActivatableHit(rayOrigin, rayDir, list, hitCollider);
    if (!hit) return null;
    if (Number.isFinite(maxDist) && hit.distance > maxDist) return null;
    return hit;
  }

  /**
   * Marks a Frontier stronghold as spotted by the player (compass & Overworld map).
   * @param {string} siteKey
   */
  function markSpotted(siteKey) {
    if (!siteKey) return;
    if (spottedStrongholds.has(siteKey)) return;
    if (spottedStrongholds.size >= MAX_CACHED_INTERIORS * 4) {
      const oldest = spottedStrongholds.values().next().value;
      if (oldest) spottedStrongholds.delete(oldest);
    }
    spottedStrongholds.add(siteKey);
  }

  /**
   * Returns pooled zero-GC compass marks for spotted loaded Frontier strongholds within reach.
   * @param {ArrayLike<number> | null | undefined} feet
   */
  function compassMarks(feet) {
    _compassOut.length = 0;
    if (!hasFinitePos3(feet) || spottedStrongholds.size === 0) return _compassOut;
    const pixels = getBuilt();
    if (!pixels) return _compassOut;
    let used = 0;
    for (const p of pixels.values()) {
      const sh = p?.frontierStronghold;
      if (!sh || !spottedStrongholds.has(sh.siteKey) || !hasFinitePos3(sh.center)) continue;
      const tr = deps.pixelTranslation(p.px, p.py, _t);
      if (!hasFinitePos3(tr)) continue;
      const cx = tr[0] + sh.center[0];
      const cz = tr[2] + sh.center[2];
      const d = Math.hypot(cx - feet[0], cz - feet[2]);
      if (d > STRONGHOLD_COMPASS_REACH_M) continue;
      const cleared = !!interiorCache.get(sh.siteKey)?.site?.cleared;
      let m = _compassPool[used];
      if (!m) {
        m = { profession: 'minidungeon', at: [0, 0, 0], d: 0, reach: STRONGHOLD_COMPASS_REACH_M };
        _compassPool[used] = m;
      }
      used++;
      m.profession = cleared ? 'minidungeon_cleared' : 'minidungeon';
      m.at[0] = cx;
      m.at[1] = 0;
      m.at[2] = cz;
      m.d = d;
      m.reach = STRONGHOLD_COMPASS_REACH_M;
      _compassOut.push(m);
    }
    return _compassOut;
  }

  /**
   * Returns Overworld map marks for spotted loaded Frontier strongholds.
   */
  function overworldMarks() {
    if (spottedStrongholds.size === 0) return [];
    const pixels = getBuilt();
    if (!pixels) return [];
    const out = [];
    for (const p of pixels.values()) {
      const sh = p?.frontierStronghold;
      if (!sh || !spottedStrongholds.has(sh.siteKey) || !hasFinitePos3(sh.center)) continue;
      const tr = deps.pixelTranslation(p.px, p.py, _t);
      if (!hasFinitePos3(tr)) continue;
      const cx = tr[0] + sh.center[0];
      const cz = tr[2] + sh.center[2];
      const gy = deps.heightAt?.(cx, cz);
      const cy = Number.isFinite(gy) ? /** @type {number} */ (gy) : tr[1] + sh.center[1];
      const cleared = !!interiorCache.get(sh.siteKey)?.site?.cleared;
      out.push({
        key: `frontier:${sh.siteKey}`,
        at: [cx, cy + 2, cz],
        label: sh.name || sh.blockName,
        ...(cleared ? { sub: t('frontier.door.cleared', 'Cleared') } : {}),
        kind: cleared ? 'lair' : 'place dungeon',
      });
    }
    return out;
  }

  /**
   * Resolves hover plaque title & subtitle for Frontier stronghold doors and strongboxes.
   * @param {string} key
   */
  function hoverName(key) {
    if (typeof key !== 'string') return null;
    if (key.startsWith('frontierDoor:')) {
      const rest = key.slice('frontierDoor:'.length);
      if (rest.endsWith(':primary')) {
        const siteKey = rest.slice(0, -':primary'.length);
        const sh = findStrongholdPixel(siteKey)?.frontierStronghold;
        if (!sh) return null;
        markSpotted(sh.siteKey);
        const cleared = !!interiorCache.get(sh.siteKey)?.site?.cleared;
        return {
          title: sh.name || sh.blockName,
          subs: cleared
            ? [t('frontier.door.cleared', 'Cleared'), t('miniDungeons.enterSub', 'Enter')]
            : [t('miniDungeons.enterSub', 'Enter')],
        };
      }
      const barredIdx = rest.lastIndexOf(':barred:');
      if (barredIdx > 0) {
        const siteKey = rest.slice(0, barredIdx);
        const sh = findStrongholdPixel(siteKey)?.frontierStronghold;
        if (!sh) return null;
        markSpotted(sh.siteKey);
        return {
          title: sh.name || sh.blockName,
          subs: [t('frontier.door.barredTag', 'Barred')],
        };
      }
      return null;
    }
    if (key.startsWith('frontierBox:')) {
      const siteKey = key.slice('frontierBox:'.length);
      const sh = findStrongholdPixel(siteKey)?.frontierStronghold;
      if (!sh) return null;
      markSpotted(sh.siteKey);
      const st = strongboxState.get(siteKey);
      const locked = (Number(sh.strongbox?.lockValue) || 0) > 0 && !st?.unlocked;
      const empty = !!st && st.opened && (!Array.isArray(st.items) || st.items.length === 0);
      const label = sh.name || sh.blockName;
      return {
        title: t('miniDungeons.chestMain', 'Strongbox'),
        subs: locked
          ? [t('miniDungeons.lockedTag', 'Locked'), label]
          : empty
            ? [t('frontier.strongbox.empty', 'Empty'), label]
            : [label],
      };
    }
    return null;
  }

  /**
   * Returns hover item list for an unlocked Frontier exterior strongbox.
   * @param {string} key
   */
  function hoverContents(key) {
    if (typeof key !== 'string' || !key.startsWith('frontierBox:')) return null;
    const siteKey = key.slice('frontierBox:'.length);
    const st = strongboxState.get(siteKey);
    if (!st || !st.unlocked) return null;
    return st.items;
  }

  /**
   * Gets or creates the cached strongbox state (seeded canonical item-factory loot).
   * @param {any} sh
   */
  function ensureStrongbox(sh) {
    let st = strongboxState.get(sh.siteKey);
    if (!st) {
      const items = generateMiniDungeonContainerLoot(
        { role: 'main', lootBias: sh.family === 'RUIN' ? 1.2 : 1.5 },
        {
          playerLevel: deps.playerLevel?.() ?? 1,
          gender: deps.playerGender?.() ?? 'male',
          regionIndex: sh.regionIndex,
          rng: seededRng(sh.strongbox?.seed ?? sh.seed ?? 1),
        },
      );
      st = {
        items,
        unlocked: !(Number(sh.strongbox?.lockValue) > 0),
        opened: false,
      };
      strongboxState.set(sh.siteKey, st);
    }
    return st;
  }

  /**
   * Gets or creates the cached synthetic interior site + blueprint for a stronghold's primary door.
   * Populates finite pixel-local exit coordinates (`px`, `py`, `lx`, `ly`, `lz`, `yaw`, `isFrontier`)
   * so `exitInteriorNow` never produces NaN on exit.
   * @param {any} sh
   * @param {any} [p]
   */
  function ensureInteriorSite(sh, p = null) {
    let entry = interiorCache.get(sh.siteKey);
    if (!entry) {
      const bp = buildUnifiedFrontierInteriorBlueprint(sh);
      const roster = buildUnifiedFrontierInteriorRoster(sh, sh.seed ?? 0);
      const lvl = deps.playerLevel?.() ?? 1;
      const gender = deps.playerGender?.() ?? 'male';
      const d = sh.primaryDoor ?? null;
      const rnx = Number(d?.normal?.[0]) || 0;
      const rnz = Number(d?.normal?.[2]) || 0;
      const nLen = Math.hypot(rnx, rnz);
      const nx = nLen > 0.1 ? rnx / nLen : 0;
      const nz = nLen > 0.1 ? rnz / nLen : 1;
      const lx = (Number(d?.pos?.[0]) || Number(sh.center?.[0]) || 0) + nx * 2.4;
      const lz = (Number(d?.pos?.[2]) || Number(sh.center?.[2]) || 0) + nz * 2.4;
      const ly = Number.isFinite(sh.baseY) ? sh.baseY : (Number(d?.pos?.[1]) || 0);
      const yaw = Number.isFinite(d?.yaw) ? d.yaw : 0;
      const px = Number.isFinite(p?.px) ? p.px : (Number.isFinite(sh.px) ? sh.px : null);
      const py = Number.isFinite(p?.py) ? p.py : (Number.isFinite(sh.py) ? sh.py : null);
      const containers = (bp.containers ?? []).map((c, idx) => ({
        id: c.id,
        role: c.role,
        where: c.where,
        lockValue: c.role === 'main' ? (sh.family === 'RUIN' ? 10 : 16) : 0,
        unlocked: c.role !== 'main',
        opened: false,
        items: generateMiniDungeonContainerLoot(c, {
          playerLevel: lvl,
          gender,
          regionIndex: sh.regionIndex,
          rng: seededRng(((sh.seed ?? 0) ^ Math.imul(idx + 1, 0x9e3779b1)) >>> 0),
        }),
      }));
      const site = {
        id: `frontier:${sh.siteKey}`,
        siteKey: sh.siteKey,
        seed: sh.seed ?? 0,
        family: sh.family ?? null,
        name: sh.name || sh.blockName || bp.name || bp.id,
        displayName: bp.name || sh.name || sh.blockName || bp.id,
        restyleSet: sh.restyleSet ?? null,
        interiorType: sh.interiorType ?? null,
        typeId: bp.id,
        climateBase: sh.climateBase ?? 231,
        regionIndex: sh.regionIndex ?? 0,
        hostile: true,
        isFrontier: true,
        cleared: false,
        px,
        py,
        lx,
        ly,
        lz,
        yaw,
        roster,
        foesAlive: roster.length,
        containers,
      };
      entry = { site, bp };
      interiorCache.set(sh.siteKey, entry);
    }
    return entry;
  }

  /**
   * Reconstructs `{ site, blueprint }` for a saved Frontier stronghold interior
   * (Save/Load/QuickLoad/Recall), preferring a live built pixel's stronghold when present.
   * @param {any} md
   */
  function restoreInteriorSite(md) {
    if (!md) return null;
    const siteKey =
      md.siteKey ||
      (typeof md.instanceId === 'string' && md.instanceId.startsWith('frontier:')
        ? md.instanceId.slice('frontier:'.length)
        : null);
    if (!siteKey) return null;

    const pixels = getBuilt();
    const px = Number.isFinite(md.px) ? md.px : null;
    const py = Number.isFinite(md.py) ? md.py : null;
    const directPixel = px != null && py != null ? pixels?.get?.(`${px},${py}`) : null;
    const livePixel =
      directPixel?.frontierStronghold?.siteKey === siteKey ? directPixel : findStrongholdPixel(siteKey);
    const liveSh = livePixel?.frontierStronghold ?? null;

    let entry = liveSh ? ensureInteriorSite(liveSh, livePixel) : (interiorCache.get(siteKey) ?? null);
    if (!entry) {
      const sh = {
        siteKey,
        px,
        py,
        seed: Number.isFinite(md.seed) ? md.seed : 0,
        family: md.family || 'CAST',
        name: md.name || md.typeId || 'Frontier Stronghold',
        blockName: md.name || 'Frontier Stronghold',
        restyleSet: Number.isInteger(md.restyleSet) ? md.restyleSet : undefined,
        interiorType: md.interiorType || undefined,
        climateBase: Number.isFinite(md.climateBase) ? md.climateBase : 231,
        regionIndex: Number.isInteger(md.regionIndex) ? md.regionIndex : 0,
        baseY: Number.isFinite(md.ly) ? md.ly : 0,
        primaryDoor: {
          pos: [Number.isFinite(md.lx) ? md.lx : 0, Number.isFinite(md.ly) ? md.ly : 0, Number.isFinite(md.lz) ? md.lz : 0],
          normal: [0, 0, 0],
          yaw: Number.isFinite(md.yaw) ? md.yaw : 0,
        },
      };
      entry = ensureInteriorSite(sh, null);
      if (Number.isFinite(md.lx)) entry.site.lx = md.lx;
      if (Number.isFinite(md.ly)) entry.site.ly = md.ly;
      if (Number.isFinite(md.lz)) entry.site.lz = md.lz;
    }

    if (Number.isFinite(md.yaw)) entry.site.yaw = md.yaw;
    if (Array.isArray(md.exitWorldPos) && md.exitWorldPos.length >= 3 && md.exitWorldPos.every(Number.isFinite)) {
      entry.site.exitWorldPos = [md.exitWorldPos[0], md.exitWorldPos[1], md.exitWorldPos[2]];
    }
    if (md.cleared === true) {
      entry.site.cleared = true;
      entry.site.foesAlive = 0;
    }
    const override = restoredInteriorOverrides.get(siteKey);
    if (override) {
      applyInteriorSnapshot(entry.site, override);
    }
    return { site: entry.site, blueprint: entry.bp, bp: entry.bp };
  }

  /**
   * Applies a serialized interior snapshot row onto a live/synthetic Frontier interior site.
   * @param {any} site
   * @param {any} row
   */
  function applyInteriorSnapshot(site, row) {
    if (!site || !row) return;
    if (row.cleared === true) {
      site.cleared = true;
      site.foesAlive = 0;
    } else if (Number.isFinite(row.foesAlive)) {
      site.foesAlive = Math.max(0, row.foesAlive);
    }
    if (Array.isArray(row.containers) && Array.isArray(site.containers)) {
      for (const sc of row.containers) {
        if (!sc || !sc.id) continue;
        const target = site.containers.find((c) => c?.id === sc.id);
        if (!target) continue;
        target.unlocked = !!sc.unlocked;
        target.opened = !!sc.opened;
        if (Array.isArray(sc.items)) {
          target.items = sc.items.map((it) => ({ ...it }));
        }
      }
    }
  }

  /**
   * Activates a Frontier stronghold primary door, barred door, or exterior strongbox.
   * @param {string} key
   * @returns {boolean}
   */
  function tryActivate(key) {
    if (typeof key !== 'string') return false;
    if (key.startsWith('frontierDoor:')) {
      const rest = key.slice('frontierDoor:'.length);
      if (rest.endsWith(':primary')) {
        const siteKey = rest.slice(0, -':primary'.length);
        const p = findStrongholdPixel(siteKey);
        const sh = p?.frontierStronghold;
        if (!p || !sh || !sh.primaryDoor) return false;
        const tr = deps.pixelTranslation(p.px, p.py, _t);
        const d = sh.primaryDoor;
        const rnx = Number(d.normal?.[0]) || 0;
        const rnz = Number(d.normal?.[2]) || 0;
        const nLen = Math.hypot(rnx, rnz);
        const nx = nLen > 0.1 ? rnx / nLen : 0;
        const nz = nLen > 0.1 ? rnz / nLen : 1;
        const ax = tr[0] + d.pos[0] + nx * 2.4;
        const az = tr[2] + d.pos[2] + nz * 2.4;
        const gy = deps.heightAt?.(ax, az);
        const ay = Number.isFinite(gy) ? /** @type {number} */ (gy) : tr[1] + (Number.isFinite(sh.baseY) ? sh.baseY : 0);
        const { site, bp } = ensureInteriorSite(sh, p);
        const outYaw = Number.isFinite(d.yaw) ? d.yaw : 0;
        if (Number.isFinite(ax) && Number.isFinite(ay) && Number.isFinite(az)) {
          site.exitWorldPos = [ax, ay, az];
          site.yaw = outYaw;
        }
        deps.enterMiniDungeon?.(site, { bp, worldPos: [ax, ay, az], yaw: outYaw });
        return true;
      }
      const barredIdx = rest.lastIndexOf(':barred:');
      if (barredIdx > 0) {
        deps.playBarredSound?.();
        deps.say?.(t('frontier.door.barred', 'The heavy bolt holds fast from within.'));
        return true;
      }
      return false;
    }

    if (key.startsWith('frontierBox:')) {
      const siteKey = key.slice('frontierBox:'.length);
      const sh = findStrongholdPixel(siteKey)?.frontierStronghold;
      if (!sh) return false;
      const st = ensureStrongbox(sh);
      if (st.opened && (!Array.isArray(st.items) || st.items.length === 0)) {
        deps.say?.(t('frontier.strongbox.alreadyLooted', 'The strongbox is empty.'));
        return true;
      }
      const openBox = () => {
        st.opened = true;
        deps.openLootList?.(st.items, {
          items: st.items,
          title: t('miniDungeons.chestMain', 'Strongbox'),
          onChanged: () => {},
        });
      };
      const lockVal = Number(sh.strongbox?.lockValue) || 0;
      if (lockVal > 0 && !st.unlocked && typeof deps.unlockContainer === 'function') {
        deps.unlockContainer({
          site: { id: `frontier:${sh.siteKey}`, regionIndex: sh.regionIndex },
          cont: { id: 'strongbox', lockValue: lockVal, unlocked: false, items: st.items },
          onUnlocked: () => {
            st.unlocked = true;
            openBox();
          },
        });
        return true;
      }
      openBox();
      return true;
    }
    return false;
  }

  /**
   * Advances Frontier site lifecycle for one exterior frame.
   * @param {ArrayLike<number>} playerPos
   * @param {boolean} [isInside]
   */
  function tick(playerPos, isInside = false) {
    if (isInside || deps.isArriving?.()) return;
    if (!hasFinitePos3(playerPos)) return;

    const px0 = playerPos[0];
    const py0 = playerPos[1];
    const pz0 = playerPos[2];
    const pixels = getBuilt();

    if (pixels) {
      for (const p of pixels.values()) {
        if (!p) continue;
        const hasPop = Array.isArray(p.frontierPopulation) && p.frontierPopulation.length > 0 && p.frontierSite?.rect;
        const needPop = hasPop && p._frontierPopGen !== _gen;
        const hasSpawners = Array.isArray(p.frontierSpawners) && p.frontierSpawners.length > 0;
        const sh = p.frontierStronghold ?? null;
        const needOuter = !!sh && sh._frontierOuterGen !== _gen;
        const needInner = !!sh && sh._frontierInnerGen !== _gen;
        const needSpot = !!sh && !spottedStrongholds.has(sh.siteKey);
        if (!needPop && !hasSpawners && !needOuter && !needInner && !needSpot) continue;

        const tr = deps.pixelTranslation(p.px, p.py, _t);
        if (!hasFinitePos3(tr)) continue;

        if (needPop) {
          const r = p.frontierSite.rect;
          const scx = tr[0] + (r.x + r.width * 0.5) * TILE_M;
          const scz = tr[2] + (r.y + r.height * 0.5) * TILE_M;
          const dx = px0 - scx;
          const dz = pz0 - scz;
          if (dx * dx + dz * dz <= PEACEFUL_SPAWN_RANGE_M * PEACEFUL_SPAWN_RANGE_M) {
            spawnPeacefulSite(p, tr);
          }
        }

        if (hasSpawners) {
          for (let i = 0; i < p.frontierSpawners.length; i++) {
            const w = p.frontierSpawners[i];
            if (!w) continue;
            if (w.restand) {
              w.restand = false;
              deps.standFrontierAction?.(p, w, w.flat);
            }
            if (!w.spawner?.active) continue;
            const x = w.centre[0] + tr[0];
            const y = w.centre[1] + tr[1];
            const z = w.centre[2] + tr[2];
            const act = w.spawner.tick(Math.hypot(x - px0, y - py0, z - pz0));
            if (act) deps.standFrontierAction?.(p, w, act, x, y, z);
          }
        }

        if ((needOuter || needInner || needSpot) && hasFinitePos3(sh.center)) {
          const scx = tr[0] + sh.center[0];
          const scz = tr[2] + sh.center[2];
          const d2 = (px0 - scx) * (px0 - scx) + (pz0 - scz) * (pz0 - scz);
          if (needSpot && d2 <= STRONGHOLD_SPOT_RANGE_M * STRONGHOLD_SPOT_RANGE_M) {
            markSpotted(sh.siteKey);
          }
          if (needOuter && d2 <= STRONGHOLD_OUTER_RANGE_M * STRONGHOLD_OUTER_RANGE_M) {
            spawnStrongholdStage(sh, 'outer', tr, `${p.px},${p.py}`);
          }
          if (needInner && d2 <= STRONGHOLD_INNER_RANGE_M * STRONGHOLD_INNER_RANGE_M) {
            spawnStrongholdStage(sh, 'inner', tr, `${p.px},${p.py}`);
          }
        }
      }
    }

    // Check spawned live peaceful Watchmen/Rangers for wanted players within wantedRangeM (25m)
    const wantedFn = deps.isPlayerWantedInRegion;
    _playerFeet[0] = px0;
    _playerFeet[1] = py0;
    _playerFeet[2] = pz0;
    for (let i = livePeaceful.length - 1; i >= 0; i--) {
      const f = livePeaceful[i];
      if (!f || f.dead || f._gone || !f.ai || !f.entity) {
        livePeaceful[i] = livePeaceful[livePeaceful.length - 1];
        livePeaceful.pop();
        continue;
      }
      const meta = f._frontierMeta;
      if (!meta || !(meta.wantedRangeM > 0) || !f.allied || !isWatchRole(meta)) continue;
      if (!wantedFn) continue;
      const feet = f.ai.feet;
      if (!hasFinitePos3(feet)) continue;
      const dx = feet[0] - px0;
      const dz = feet[2] - pz0;
      const range = meta.wantedRangeM;
      if (dx * dx + dz * dz > range * range) continue;
      const regIdx = deps.regionIndexAt ? deps.regionIndexAt(meta.px, meta.py) : undefined;
      if (wantedFn(regIdx)) {
        alertSite(meta.siteKey, { notifyWanted: true, playerFeet: _playerFeet });
      }
    }

    // Prune unloaded site keys once their pixel leaves `built` and no live peaceful NPCs remain
    if (pixels && spawnedSites.size > 0) {
      for (const siteKey of spawnedSites) {
        const pkey = sitePixelKeys.get(siteKey);
        if (pkey && pixels.has(pkey)) continue;
        let hasLive = false;
        for (let i = 0; i < livePeaceful.length; i++) {
          if (livePeaceful[i]?._frontierMeta?.siteKey === siteKey) {
            hasLive = true;
            break;
          }
        }
        if (!hasLive) {
          spawnedSites.delete(siteKey);
          sitePixelKeys.delete(siteKey);
          wantedAlertedPosts.delete(siteKey);
        }
      }
    }
  }

  /**
   * Cleans up live `placed: true` Frontier NPCs & stronghold garrisons belonging to an
   * evicted pixel, prunes its spawned site/stage tracking, and caps evicted caches safely.
   * @param {string} pixelKey
   */
  function collectPixel(pixelKey) {
    if (!pixelKey) return;
    const pixels = getBuilt();
    const p = pixels?.get?.(pixelKey);
    if (p) {
      p._frontierPopGen = -1;
      if (p.frontierStronghold) {
        p.frontierStronghold._frontierOuterGen = -1;
        p.frontierStronghold._frontierInnerGen = -1;
      }
    }

    for (let i = livePeaceful.length - 1; i >= 0; i--) {
      const f = livePeaceful[i];
      if (!f) {
        livePeaceful.splice(i, 1);
        continue;
      }
      const meta = f._frontierMeta;
      const fKey = meta
        ? (sitePixelKeys.get(meta.siteKey) ?? (meta.px != null && meta.py != null ? `${meta.px},${meta.py}` : null))
        : null;
      if (fKey !== pixelKey) continue;
      if (!f.dead && !f._gone) deps.removeFoe?.(f);
      livePeaceful.splice(i, 1);
    }

    for (let i = liveGarrison.length - 1; i >= 0; i--) {
      const f = liveGarrison[i];
      if (!f || f.dead || f._gone) {
        liveGarrison.splice(i, 1);
        continue;
      }
      const shMeta = f._frontierStronghold;
      const fKey = shMeta?.pixelKey ?? (shMeta?.siteKey ? strongholdPixelKeys.get(shMeta.siteKey) : null);
      if (fKey !== pixelKey) continue;
      deps.removeFoe?.(f);
      liveGarrison.splice(i, 1);
    }

    for (const [siteKey, pkey] of sitePixelKeys) {
      if (pkey !== pixelKey) continue;
      spawnedSites.delete(siteKey);
      sitePixelKeys.delete(siteKey);
      wantedAlertedPosts.delete(siteKey);
    }

    const activeId = deps.activeInteriorId?.() ?? null;
    const prefix = `${pixelKey}:`;
    /** @type {Set<string>} */
    const pixelSiteKeys = new Set();
    for (const [siteKey, pkey] of strongholdPixelKeys) {
      if (pkey === pixelKey) pixelSiteKeys.add(siteKey);
    }
    for (const siteKey of strongboxState.keys()) {
      if (siteKey.startsWith(prefix)) pixelSiteKeys.add(siteKey);
    }
    for (const siteKey of interiorCache.keys()) {
      if (siteKey.startsWith(prefix)) pixelSiteKeys.add(siteKey);
    }
    for (const siteKey of spottedStrongholds) {
      if (siteKey.startsWith(prefix)) pixelSiteKeys.add(siteKey);
    }
    for (const siteKey of restoredInteriorOverrides.keys()) {
      if (siteKey.startsWith(prefix)) pixelSiteKeys.add(siteKey);
    }
    for (const siteKey of pixelSiteKeys) {
      spawnedStrongholdStages.delete(`${siteKey}:outer`);
      spawnedStrongholdStages.delete(`${siteKey}:inner`);
      strongholdPixelKeys.delete(siteKey);
      strongboxState.delete(siteKey);
      spottedStrongholds.delete(siteKey);
      const ent = interiorCache.get(siteKey);
      if (ent && activeId !== ent.site.id) {
        interiorCache.delete(siteKey);
      }
      if (!ent || activeId !== ent.site.id) {
        restoredInteriorOverrides.delete(siteKey);
      }
    }

    // Bound cache growth across long sessions without evicting active interior
    if (strongboxState.size > MAX_CACHED_STRONGBOXES) {
      for (const k of strongboxState.keys()) {
        if (strongboxState.size <= MAX_CACHED_STRONGBOXES) break;
        if (!strongholdPixelKeys.has(k)) strongboxState.delete(k);
      }
    }
    if (interiorCache.size > MAX_CACHED_INTERIORS) {
      for (const [k, ent] of interiorCache) {
        if (interiorCache.size <= MAX_CACHED_INTERIORS) break;
        if (activeId !== ent.site.id && !strongholdPixelKeys.has(k)) interiorCache.delete(k);
      }
    }
  }

  /**
   * Serializes ONLY currently loaded Frontier pixel state (active-pixel snapshot).
   * Returns `null` when nothing active needs saving (0 bytes overhead).
   */
  function snapshotActive() {
    const pixels = getBuilt();
    if (!pixels) return null;
    const activeId = deps.activeInteriorId?.() ?? null;

    const isLoadedSiteKey = (siteKey) => {
      if (typeof siteKey !== 'string' || !siteKey) return false;
      const mapped = strongholdPixelKeys.get(siteKey);
      if (mapped && pixels.has(mapped)) return true;
      for (const p of pixels.values()) {
        if (p?.frontierStronghold?.siteKey === siteKey) return true;
      }
      const colon = siteKey.indexOf(':');
      return colon > 0 && pixels.has(siteKey.slice(0, colon));
    };

    /** @type {Array<[string, string]>} */
    const snapSites = [];
    for (const siteKey of spawnedSites) {
      const pkey = sitePixelKeys.get(siteKey);
      if (pkey && pixels.has(pkey)) snapSites.push([siteKey, pkey]);
    }

    /** @type {string[]} */
    const snapWanted = [];
    for (const siteKey of wantedAlertedPosts) {
      const pkey = sitePixelKeys.get(siteKey);
      if (pkey && pixels.has(pkey)) snapWanted.push(siteKey);
    }

    /** @type {Array<{ stageKey: string, siteKey: string, pkey: string }>} */
    const snapStages = [];
    for (const stageKey of spawnedStrongholdStages) {
      const sep = stageKey.lastIndexOf(':');
      if (sep <= 0) continue;
      const siteKey = stageKey.slice(0, sep);
      const pkey = strongholdPixelKeys.get(siteKey);
      if (pkey && pixels.has(pkey)) snapStages.push({ stageKey, siteKey, pkey });
    }

    /** @type {string[]} */
    const snapSpotted = [];
    for (const siteKey of spottedStrongholds) {
      if (isLoadedSiteKey(siteKey)) snapSpotted.push(siteKey);
    }

    /** @type {Array<{ siteKey: string, unlocked: boolean, opened: boolean, items: any[] }>} */
    const snapBoxes = [];
    for (const [siteKey, st] of strongboxState) {
      if (!isLoadedSiteKey(siteKey)) continue;
      snapBoxes.push({
        siteKey,
        unlocked: !!st.unlocked,
        opened: !!st.opened,
        items: Array.isArray(st.items) ? st.items.map((it) => ({ ...it })) : [],
      });
    }

    /** @type {Array<{ siteKey: string, cleared: boolean, foesAlive: number, containers: any[] }>} */
    const snapInteriors = [];
    for (const [siteKey, ent] of interiorCache) {
      if (!isLoadedSiteKey(siteKey) && activeId !== ent.site.id) continue;
      snapInteriors.push({
        siteKey,
        cleared: !!ent.site.cleared,
        foesAlive: Number.isFinite(ent.site.foesAlive) ? Math.max(0, ent.site.foesAlive) : 0,
        containers: (ent.site.containers ?? []).map((c) => ({
          id: c.id,
          unlocked: !!c.unlocked,
          opened: !!c.opened,
          items: Array.isArray(c.items) ? c.items.map((it) => ({ ...it })) : null,
        })),
      });
    }

    if (
      snapSites.length === 0 &&
      snapWanted.length === 0 &&
      snapStages.length === 0 &&
      snapSpotted.length === 0 &&
      snapBoxes.length === 0 &&
      snapInteriors.length === 0
    ) {
      return null;
    }

    return {
      version: 1,
      spawnedSites: snapSites,
      wantedAlertedPosts: snapWanted,
      spawnedStrongholdStages: snapStages,
      spottedStrongholds: snapSpotted,
      strongboxes: snapBoxes,
      interiors: snapInteriors,
    };
  }

  /**
   * Restores an active-pixel Frontier snapshot after teleport/reset and stamps loaded
   * pixels so `tick()` never double-spawns already-present posts or stronghold garrisons.
   * @param {any} snap
   */
  function restoreActive(snap) {
    if (!snap || snap.version !== 1) return;
    const pixels = getBuilt();

    if (Array.isArray(snap.spawnedSites)) {
      for (const pair of snap.spawnedSites) {
        if (!Array.isArray(pair) || pair.length < 2) continue;
        const [siteKey, pkey] = pair;
        if (!siteKey || !pkey) continue;
        spawnedSites.add(siteKey);
        sitePixelKeys.set(siteKey, pkey);
        const p = pixels?.get?.(pkey);
        if (p) p._frontierPopGen = _gen;
      }
    }

    if (Array.isArray(snap.wantedAlertedPosts)) {
      for (const siteKey of snap.wantedAlertedPosts) {
        if (typeof siteKey === 'string' && siteKey) wantedAlertedPosts.add(siteKey);
      }
    }

    if (Array.isArray(snap.spawnedStrongholdStages)) {
      for (const row of snap.spawnedStrongholdStages) {
        if (!row || !row.stageKey || !row.siteKey || !row.pkey) continue;
        spawnedStrongholdStages.add(row.stageKey);
        strongholdPixelKeys.set(row.siteKey, row.pkey);
        const sh = pixels?.get?.(row.pkey)?.frontierStronghold;
        if (sh) {
          if (row.stageKey.endsWith(':outer')) sh._frontierOuterGen = _gen;
          if (row.stageKey.endsWith(':inner')) sh._frontierInnerGen = _gen;
        }
      }
    }

    if (Array.isArray(snap.spottedStrongholds)) {
      for (const siteKey of snap.spottedStrongholds) {
        if (typeof siteKey === 'string' && siteKey) markSpotted(siteKey);
      }
    }

    if (Array.isArray(snap.strongboxes)) {
      for (const row of snap.strongboxes) {
        if (!row || !row.siteKey) continue;
        strongboxState.set(row.siteKey, {
          unlocked: !!row.unlocked,
          opened: !!row.opened,
          items: Array.isArray(row.items) ? row.items.map((it) => ({ ...it })) : [],
        });
      }
    }

    if (Array.isArray(snap.interiors)) {
      for (const row of snap.interiors) {
        if (!row || !row.siteKey) continue;
        restoredInteriorOverrides.set(row.siteKey, row);
        const p = findStrongholdPixel(row.siteKey);
        const sh = p?.frontierStronghold ?? null;
        if (sh) {
          const entry = ensureInteriorSite(sh, p);
          applyInteriorSnapshot(entry.site, row);
        } else {
          const existing = interiorCache.get(row.siteKey);
          if (existing) applyInteriorSnapshot(existing.site, row);
        }
      }
    }
  }

  /**
   * Re-registers a Frontier foe revived by `exteriorFoes.restoreWorld` into the live
   * tracking arrays and stamps its pixel so `tick()` will not spawn a duplicate.
   * @param {any} f
   */
  function adoptRestoredFoe(f) {
    if (!f) return;
    const pixels = getBuilt();
    if (f._frontierMeta) {
      if (!livePeaceful.includes(f)) livePeaceful.push(f);
      const { siteKey, px, py } = f._frontierMeta;
      const pkey = Number.isFinite(px) && Number.isFinite(py) ? `${px},${py}` : null;
      if (siteKey) {
        spawnedSites.add(siteKey);
        if (pkey) sitePixelKeys.set(siteKey, pkey);
      }
      if (pkey) {
        const p = pixels?.get?.(pkey);
        if (p) p._frontierPopGen = _gen;
      }
    }
    if (f._frontierStronghold) {
      if (!liveGarrison.includes(f)) liveGarrison.push(f);
      const { siteKey, pixelKey, stage } = f._frontierStronghold;
      if (siteKey && stage) {
        spawnedStrongholdStages.add(`${siteKey}:${stage}`);
        if (pixelKey) strongholdPixelKeys.set(siteKey, pixelKey);
      }
      if (pixelKey) {
        const sh = pixels?.get?.(pixelKey)?.frontierStronghold;
        if (sh) {
          if (stage === 'outer') sh._frontierOuterGen = _gen;
          if (stage === 'inner') sh._frontierInnerGen = _gen;
        }
      }
    }
  }

  /**
   * Clears all spawned/sprung site tracking, stronghold staged wake sets,
   * looted strongbox cache, and cached interior states cleanly (QuickLoad / restorePlayer).
   */
  function reset() {
    _gen++;
    spawnedSites.clear();
    sitePixelKeys.clear();
    wantedAlertedPosts.clear();
    livePeaceful.length = 0;
    spawnedStrongholdStages.clear();
    strongholdPixelKeys.clear();
    liveGarrison.length = 0;
    strongboxState.clear();
    interiorCache.clear();
    restoredInteriorOverrides.clear();
    spottedStrongholds.clear();
    _targetsOut.length = 0;
    _compassOut.length = 0;
  }

  /**
   * Handles player E/click interaction on a live peaceful Frontier NPC.
   * Waystation Travelers open peddler Buy/Sell supplies & regional road rumors.
   * Watchmen, Rangers, and Pilgrims speak a brief atmospheric roadside bark.
   * @param {any} foe
   * @param {{ distance?: number, midScreen?: (msg: string) => void } | null} [ctx]
   * @returns {boolean}
   */
  function interactPeacefulFoe(foe, ctx = null) {
    if (isFrontierTraveler(foe)) {
      if (ctx && Number.isFinite(ctx.distance) && /** @type {number} */ (ctx.distance) > TREASURE_ACTIVATION_DISTANCE) {
        ctx.midScreen?.(tooFarAwayText());
        return true;
      }
      return Boolean(deps.openTravelerTalk?.(foe));
    }
    // Non-traveler peaceful Frontier post personnel (Watchmen, Rangers, Pilgrims)
    // emit a localized 1-line bark and consume the click so they never fall through to Parley.
    if (foe?._frontierMeta && foe.allied === true && !foe.ai?.isHostile && !foe.dead && !foe._gone) {
      if (ctx && Number.isFinite(ctx.distance) && /** @type {number} */ (ctx.distance) > TREASURE_ACTIVATION_DISTANCE) {
        ctx.midScreen?.(tooFarAwayText());
        return true;
      }
      const role = foe._frontierMeta.role;
      if (role === 'ranger') {
        deps.say?.(decorateGreetingWithEpithet(t('frontier.bark.ranger', 'Keep to the road, traveler. The wilds beyond these trees are unkind.')));
      } else if (role === 'pilgrim') {
        deps.say?.(decorateGreetingWithEpithet(t('frontier.bark.pilgrim', 'May the Divines guide your footsteps along these roads.')));
      } else {
        deps.say?.(decorateGreetingWithEpithet(t('frontier.bark.watchman', 'Move along, citizen. These roads are under the watch.')));
      }
      return true;
    }
    return false;
  }

  return {
    tick,
    reset,
    collectPixel,
    alertSite,
    onBountyCleared,
    targets,
    pickInteractable,
    hoverName,
    hoverContents,
    tryActivate,
    compassMarks,
    overworldMarks,
    markSpotted,
    interactPeacefulFoe,
    restoreInteriorSite,
    snapshotActive,
    restoreActive,
    adoptRestoredFoe,
    pixelTranslation: (px, py, out) => deps.pixelTranslation(px, py, out),
    stats: () => ({
      spawnedSites: spawnedSites.size,
      alertedPosts: wantedAlertedPosts.size,
      livePeaceful: livePeaceful.length,
    }),
    strongholdStats: () => ({
      strongholdStages: spawnedStrongholdStages.size,
      strongboxes: strongboxState.size,
      interiors: interiorCache.size,
    }),
  };
}
