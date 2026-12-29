// @ts-check
// Runtime lifecycle host for Frontier sites across loaded world pixels:
// - Spawns peaceful roadside post NPCs (Watchmen, Rangers, Travelers, Pilgrims) once per visit within 90m
// - Enforces regional wanted checks (<= 25m) for peaceful Watchmen/Rangers without interrupting law-abiding travel
// - Ticks hostile Frontier WodSpawners identically to stock WoD camps
// - Resets cleanly on QuickLoad / restorePlayer

import { t } from '../systems/textManager.js';

const PEACEFUL_SPAWN_RANGE_M = 90;
const TILE_M = 6.4;
const DOWN = [0, -1, 0];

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
 *   regionIndexAt?: (px: number, py: number) => number,
 *   isArriving?: () => boolean,
 *   say?: (line: string) => void,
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
  const _t = [0, 0, 0];
  let _gen = 0;

  const getBuilt = () => (typeof deps.built === 'function' ? deps.built() : deps.built);

  /**
   * Flips all live peaceful guards at `siteKey` hostile (e.g. when player is wanted nearby
   * or assaults someone at the post).
   * @param {string} siteKey
   * @param {{ notifyWanted?: boolean }} [opts]
   */
  function alertSite(siteKey, { notifyWanted = false } = {}) {
    if (!siteKey) return false;
    let flipped = false;
    for (let i = 0; i < livePeaceful.length; i++) {
      const f = livePeaceful[i];
      if (!f || f.dead || f._gone) continue;
      const meta = f._frontierMeta;
      if (!meta || meta.siteKey !== siteKey) continue;
      if (notifyWanted && !isWatchRole(meta)) continue;
      if (!f.allied) continue;
      f.allied = false;
      if (f.entity) {
        f.entity.team = 'CityWatch';
        f.entity.mobileTeam = 'CityWatch';
      }
      if (f.ai) {
        f.ai.isHostile = true;
        f.ai.makeHostileToPlayer?.();
      }
      flipped = true;
    }
    if (notifyWanted && flipped && !wantedAlertedPosts.has(siteKey)) {
      wantedAlertedPosts.add(siteKey);
      deps.say?.(t('frontier.watch.wanted', 'Halt! You are wanted in this province!'));
    }
    return flipped;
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
    if (spawnedSites.has(siteKey)) return;
    spawnedSites.add(siteKey);
    sitePixelKeys.set(siteKey, pkey);

    const gen = _gen;
    const r = site.rect;
    for (let i = 0; i < pop.length; i++) {
      const entry = pop[i];
      if (!entry || !Number.isFinite(entry.mobileType)) continue;
      let wx = tr[0] + r.x * TILE_M + (Number(entry.localX) || 0);
      let wz = tr[2] + r.y * TILE_M + (Number(entry.localZ) || 0);
      const rawGy = deps.heightAt?.(wx, wz);
      let wy = Number.isFinite(rawGy)
        ? /** @type {number} */ (rawGy) + (Number(entry.localY) || 0)
        : (Number.isFinite(p.centerHeight) ? p.centerHeight : 0) + tr[1] + (Number(entry.localY) || 0);

      if (deps.insideSolid?.([wx, wy + 0.9, wz])) {
        outer: for (const rad of [1.5, 2.5]) {
          for (let k = 0; k < 8; k++) {
            const ang = (k * Math.PI) / 4;
            const nx = wx + Math.sin(ang) * rad;
            const nz = wz + Math.cos(ang) * rad;
            if (!deps.insideSolid([nx, wy + 0.9, nz])) {
              wx = nx;
              wz = nz;
              const ngy = deps.heightAt?.(wx, wz);
              if (Number.isFinite(ngy)) wy = /** @type {number} */ (ngy) + (Number(entry.localY) || 0);
              break outer;
            }
          }
        }
      }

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
          if (gen !== _gen) {
            deps.removeFoe?.(f);
            return;
          }
          if (!f.ai || !f.entity) return;
          f.allied = true;
          f.ai.isHostile = false;
          f._frontierMeta = {
            siteKey,
            px: p.px,
            py: p.py,
            crimeOnAssault: !!entry.crimeOnAssault,
            wantedRangeM: Number(entry.wantedRangeM) || 0,
            role: entry.role ?? 'watchman',
            isTraveler: !!entry.isTraveler,
          };
          livePeaceful.push(f);
        })
        .catch(() => {});
    }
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
        const hasSpawners = Array.isArray(p.frontierSpawners) && p.frontierSpawners.length > 0;
        if (!hasPop && !hasSpawners) continue;

        const tr = deps.pixelTranslation(p.px, p.py, _t);
        if (!hasFinitePos3(tr)) continue;

        if (hasPop) {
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
      }
    }

    // Check spawned live peaceful Watchmen/Rangers for wanted players within wantedRangeM (25m)
    const wantedFn = deps.isPlayerWantedInRegion;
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
        alertSite(meta.siteKey, { notifyWanted: true });
      }
    }

    // Prune unloaded site keys once their pixel leaves `built` and no live peaceful NPCs remain
    if (pixels && spawnedSites.size > 0) {
      for (const siteKey of [...spawnedSites]) {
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
   * Clears all spawned/sprung site tracking cleanly (QuickLoad / restorePlayer).
   */
  function reset() {
    _gen++;
    spawnedSites.clear();
    sitePixelKeys.clear();
    wantedAlertedPosts.clear();
    livePeaceful.length = 0;
  }

  return {
    tick,
    reset,
    alertSite,
    stats: () => ({
      spawnedSites: spawnedSites.size,
      alertedPosts: wantedAlertedPosts.size,
      livePeaceful: livePeaceful.length,
    }),
  };
}
