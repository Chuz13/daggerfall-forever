// @ts-check
// Stage 1: Mini-Dungeon Subterranean Interior Entry, Texture Restyle & Foe Spawner.

import { DOOR_TYPE } from '../../world/meshReader.js';
import { BUILDING_TYPES } from '../../world/buildingNames.js';
import {
  buildMiniDungeonInteriorRecord,
  resolveRemappedArchive,
  sanitizeClimateBase,
} from '../../world/miniDungeons/miniDungeonBlueprint.js';

function yRotationMatrix(pos, yaw = 0) {
  const c = Math.cos(yaw);
  const s = Math.sin(yaw);
  return new Float32Array([
    c, 0, -s, 0,
    0, 1, 0, 0,
    s, 0, c, 0,
    pos[0], pos[1], pos[2], 1,
  ]);
}

/**
 * Creates a restyle callback for `buildInteriorContext` (`opts.restyle`) that remaps
 * interior kit sets onto subterranean texture sets (e.g. DungeonsA=22, Caves=47)
 * while preserving doors (`% 100 === 74`) and pruning out-of-range records.
 * @param {number | null} restyleSet
 * @param {number} climateBase
 * @param {((archive: number, record: number, opts?: any) => void) | null} [uploadRecordFn]
 */
export function miniDungeonRestyle(restyleSet, climateBase, uploadRecordFn = null) {
  if (restyleSet == null) return null;
  const safeClimate = sanitizeClimateBase(climateBase);
  return async (texRemap, subMeshLists, { getTexture, uploadRecord }) => {
    const uploader = uploadRecordFn ?? uploadRecord;
    if (typeof getTexture !== 'function' || typeof uploader !== 'function') return;
    const seen = new Set();
    for (const list of subMeshLists) {
      for (const sm of list ?? []) {
        const key = `${sm.textureArchive}_${sm.textureRecord}`;
        if (seen.has(key)) continue;
        seen.add(key);
        const remapped = resolveRemappedArchive(sm.textureArchive, sm.textureRecord, safeClimate, 0, restyleSet);
        if (remapped === sm.textureArchive) continue;
        const tex = await getTexture(remapped);
        if (!tex || tex.recordCount <= 0) continue;
        const dstRec = sm.textureRecord < tex.recordCount ? sm.textureRecord : (sm.textureRecord % tex.recordCount);
        uploader(remapped, dstRec, { opaque: true });
        texRemap.set(key, `${remapped}_${dstRec}`);
      }
    }
  };
}

/**
 * Maps `interiorCtx.containers` indices to mini-dungeon blueprint container IDs
 * using transformed local-to-world coordinates and matching `modelIdNum`.
 * @param {Array<{ matrix: ArrayLike<number>, modelIdNum: number }>} ctxContainers
 * @param {Array<{ id: string, modelIdNum: number, x: number, y: number, z: number, visual?: string, kind?: string }>} containersMeta
 * @param {ArrayLike<number>} doorMatrix
 * @returns {Map<number, string>}
 */
export function mapMiniDungeonContainers(ctxContainers, containersMeta, doorMatrix) {
  const map = new Map();
  if (!Array.isArray(ctxContainers) || !Array.isArray(containersMeta) || !doorMatrix) return map;
  const dm = doorMatrix;
  const used = new Set();

  for (const meta of containersMeta) {
    if (meta.visual === 'pile' || meta.kind === 'pile') continue;
    const mx = Number(meta.x) || 0;
    const my = Number(meta.y) || 0;
    const mz = Number(meta.z) || 0;
    const wx = dm[0] * mx + dm[4] * my + dm[8] * mz + dm[12];
    const wy = dm[1] * mx + dm[5] * my + dm[9] * mz + dm[13];
    const wz = dm[2] * mx + dm[6] * my + dm[10] * mz + dm[14];

    let bestIdx = -1;
    let bestD = Infinity;
    for (let i = 0; i < ctxContainers.length; i++) {
      if (used.has(i)) continue;
      const c = ctxContainers[i];
      if (!c || Number(c.modelIdNum) !== Number(meta.modelIdNum)) continue;
      const cm = c.matrix;
      const d = cm ? Math.hypot(cm[12] - wx, cm[14] - wz) : Infinity;
      if (d < bestD) {
        bestD = d;
        bestIdx = i;
      }
    }
    if (bestIdx >= 0) {
      used.add(bestIdx);
      map.set(bestIdx, String(meta.id));
    }
  }
  return map;
}

/**
 * Builds a synthetic `enterInteriorCore` entry descriptor `{ hit, entries, building }`
 * for a windowless Mini-Dungeon subterranean interior.
 * @param {any} site
 * @param {any} bp
 * @param {{ hatchWorldPos?: number[], hatchYaw?: number, season?: number, regionIndex?: number, uploadRecord?: ((a: number, r: number, o?: any) => void) | null }} [opts]
 */
export function createMiniDungeonInteriorEntry(site, bp, {
  hatchWorldPos = [0, 0, 0],
  hatchYaw = 0,
  season = 0,
  regionIndex = undefined,
  uploadRecord = null,
} = {}) {
  if (!site || !bp) return null;
  const reg = Number.isInteger(regionIndex) ? regionIndex : (Number.isInteger(site.regionIndex) ? site.regionIndex : 0);
  const safeClimateBase = sanitizeClimateBase(site.climateBase);
  const built = buildMiniDungeonInteriorRecord(bp, site.seed);
  const matrix = yRotationMatrix(hatchWorldPos, hatchYaw);
  const door = {
    doorType: DOOR_TYPE.BUILDING,
    blockIndex: -1,
    recordIndex: 0,
    doorIndex: 0,
    buildingKey: 0,
    centre: { x: 0, y: 0, z: 0 },
    position: { x: 0, y: 0, z: 0 },
    normal: { x: 0, y: 0, z: 1 },
    size: { x: 2, y: 2.5, z: 1 },
    matrix,
  };
  const building = {
    buildingType: BUILDING_TYPES.Special1,
    buildingKey: 0,
    regionIndex: reg,
    townMapId: 0,
    name: bp.name || bp.id,
    factionId: 0,
    quality: 50,
    miniDungeonId: site.id,
  };
  const hit = {
    door,
    pixelKey: `minidungeon:${site.id}`,
    dfBlock: built.dfBlock,
    dfLocation: {
      name: bp.name || bp.id,
      regionIndex: reg,
      climate: { worldClimate: safeClimateBase },
      mapTableData: { mapId: 0 },
    },
    blockX: 0,
    blockY: 0,
    recordIndex: 0,
    climateBase: safeClimateBase,
    season,
    restyle: miniDungeonRestyle(built.restyleSet, safeClimateBase, uploadRecord),
    miniDungeonSite: site,
    miniDungeonBlueprint: bp,
    miniDungeonYaw: hatchYaw,
    miniDungeonContainersMeta: built.containersMeta,
  };
  return { hit, entries: [hit], building };
}

const isFoeAlive = (f) => Boolean(f && !f.dead && !(f.entity ? f.entity.health <= 0 : (f.health ?? 1) <= 0));

/**
 * Polls remaining alive enemies in a mini-dungeon interior until all are defeated or stopped.
 * @param {any} site
 * @param {any} interiorFoes
 * @param {{ onFoesUpdated?: (aliveCount: number) => void, trackedFoes?: any[] | null, getPendingCount?: () => number }} [opts]
 * @returns {{ stop: () => void }}
 */
export function watchMiniDungeonInteriorFoes(site, interiorFoes, {
  onFoesUpdated = null,
  trackedFoes = null,
  getPendingCount = () => 0,
} = {}) {
  let stopped = false;
  let timerId = null;

  const stop = () => {
    stopped = true;
    if (timerId !== null) {
      clearTimeout(timerId);
      timerId = null;
    }
  };

  if (!site || !site.hostile || !interiorFoes) {
    return { stop };
  }

  const poll = () => {
    timerId = null;
    if (stopped) return;
    const pool = Array.isArray(interiorFoes.foes) ? interiorFoes.foes : [];
    const list = Array.isArray(trackedFoes) ? trackedFoes : pool;
    const pendingCount = Number(getPendingCount()) || 0;
    const alive = pendingCount + list.filter((f) => isFoeAlive(f)).length;
    onFoesUpdated?.(alive);
    if (alive <= 0) {
      stopped = true;
      return;
    }
    timerId = setTimeout(poll, 700);
  };

  timerId = setTimeout(poll, 700);
  return { stop };
}

/**
 * Spawns remaining alive enemies for a mini-dungeon interior and reports when all are defeated.
 * @param {any} site
 * @param {any} interiorFoes
 * @param {any} ctx
 * @param {{ onFoesUpdated?: (aliveCount: number) => void }} [opts]
 * @returns {{ foes: any[], stop: () => void }}
 */
export function spawnMiniDungeonInteriorFoes(site, interiorFoes, ctx, { onFoesUpdated = null } = {}) {
  if (!site || !site.hostile || (Number(site.foesAlive) || 0) <= 0 || !interiorFoes?.spawnFoe || !ctx) {
    return { foes: [], stop: () => {} };
  }
  const spawns = ctx.spawnPoints?.length ? ctx.spawnPoints : [ctx.landing ?? [0, 0, 0]];
  const count = Math.min(site.foesAlive, site.roster?.length || site.foesAlive);
  const activeFoes = [];
  const pending = [];
  let pendingCount = 0;

  for (let i = 0; i < count; i++) {
    const sp = spawns[i % spawns.length];
    const jitter = (i - (count - 1) * 0.5) * 0.9;
    const pos = [sp[0] + jitter, sp[1], sp[2] + jitter];
    const entry = site.roster?.[i];
    const mob = entry?.mobileType ?? 136;
    const spawned = interiorFoes.spawnFoe(mob, pos, { yaw: 0, loose: true, hostile: true, ...(entry?.isLeader ? { eliteFoe: true } : {}) });
    if (spawned && typeof spawned.then === 'function') {
      pendingCount += 1;
      pending.push(
        Promise.resolve(spawned)
          .then((f) => {
            if (f && f.ai && f.entity) {
              f._miniDungeonId = site.id;
              f.campId = site.id;
              f.entity.campId = site.id;
              activeFoes.push(f);
            }
          })
          .catch(() => {})
          .finally(() => {
            pendingCount = Math.max(0, pendingCount - 1);
          }),
      );
    } else if (spawned && spawned.ai && spawned.entity) {
      spawned._miniDungeonId = site.id;
      spawned.campId = site.id;
      spawned.entity.campId = site.id;
      activeFoes.push(spawned);
    }
  }

  let innerWatch = null;
  let cancelled = false;
  const stop = () => {
    cancelled = true;
    innerWatch?.stop?.();
  };

  Promise.all(pending).then(() => {
    if (cancelled) return;
    if (activeFoes.length === 0) {
      onFoesUpdated?.(0);
    } else {
      innerWatch = watchMiniDungeonInteriorFoes(site, interiorFoes, {
        onFoesUpdated,
        trackedFoes: activeFoes,
        getPendingCount: () => pendingCount,
      });
    }
  });

  return { foes: activeFoes, stop };
}
