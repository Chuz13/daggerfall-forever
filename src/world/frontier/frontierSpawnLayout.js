// @ts-check
// Cached 2-layer battlement & courtyard spawn extractor plus pure honest-3D geometry audit
// for Frontier .RMB strongholds.

const _layoutCache = new Map();

const TORSO_MIN_Y = 0.3;
const TORSO_MAX_Y = 1.8;
const ACTOR_PAD_M = 0.55;
const GRID_MARGIN_M = 8;
const GROUND_MIN_SPACING_M = 4.5;
const GROUND_FALLBACK_SPACING_M = 3.2;
const GROUND_MAX_SPOTS = 20;
const GROUND_MIN_TARGET = 14;
const PERCH_MIN_Y = 2.0;
const PERCH_MAX_Y = 13.0;
const PERCH_NY_MIN = 0.85;
const PERCH_MIN_SPACING_M = 4.0;
const PERCH_MAX_COUNT = 6;
const PERCH_WALL_CLEAR_M = 0.5;
const PERCH_WALL_CLEAR_SQ = PERCH_WALL_CLEAR_M * PERCH_WALL_CLEAR_M;
const PERCH_EYE_OFFSET_M = 1.4;
const PERCH_LOS_DIST_M = 12.0;
const PERCH_MIN_CLEAR_RAYS = 2;
const STRONGBOX_WALL_CLEAR_M = 0.85;
const STRONGBOX_WALL_CLEAR_SQ = STRONGBOX_WALL_CLEAR_M * STRONGBOX_WALL_CLEAR_M;
const S2 = Math.SQRT1_2;
const PERCH_RAY_DIRS = Object.freeze([
  [1, 0],
  [S2, S2],
  [0, 1],
  [-S2, S2],
  [-1, 0],
  [-S2, -S2],
  [0, -1],
  [S2, -S2],
]);

/**
 * @typedef {Object} FrontierSpawnSpot
 * @property {number} x
 * @property {number} y
 * @property {number} z
 * @property {number} yaw
 * @property {0|1} layer
 * @property {'outer'|'inner'} stage
 */

/**
 * @typedef {Object} FrontierSpawnLayout
 * @property {string} blockKey
 * @property {{ minX: number, maxX: number, minY: number, maxY: number, minZ: number, maxZ: number }} bounds
 * @property {FrontierSpawnSpot[]} groundSpots
 * @property {FrontierSpawnSpot[]} perches
 * @property {{ x: number, y: number, z: number, yaw: number }} strongboxSpot
 */

/**
 * Clears the per-block spawn layout cache (primarily for tests).
 */
export function clearFrontierSpawnLayoutCache() {
  _layoutCache.clear();
}

/**
 * Moller-Trumbore ray-triangle intersection (positive t > minT).
 * @param {number} ox @param {number} oy @param {number} oz
 * @param {number} dx @param {number} dy @param {number} dz
 * @param {readonly number[]} a @param {readonly number[]} b @param {readonly number[]} c
 * @param {number} [minT]
 * @returns {number}
 */
function rayTri(ox, oy, oz, dx, dy, dz, a, b, c, minT = 0.015) {
  const e1x = b[0] - a[0];
  const e1y = b[1] - a[1];
  const e1z = b[2] - a[2];
  const e2x = c[0] - a[0];
  const e2y = c[1] - a[1];
  const e2z = c[2] - a[2];
  const hx = dy * e2z - dz * e2y;
  const hy = dz * e2x - dx * e2z;
  const hz = dx * e2y - dy * e2x;
  const det = e1x * hx + e1y * hy + e1z * hz;
  if (Math.abs(det) < 1e-7) return -1;
  const inv = 1 / det;
  const sx = ox - a[0];
  const sy = oy - a[1];
  const sz = oz - a[2];
  const u = inv * (sx * hx + sy * hy + sz * hz);
  if (u < -1e-3 || u > 1 + 1e-3) return -1;
  const qx = sy * e1z - sz * e1y;
  const qy = sz * e1x - sx * e1z;
  const qz = sx * e1y - sy * e1x;
  const v = inv * (dx * qx + dy * qy + dz * qz);
  if (v < -1e-3 || u + v > 1 + 1e-3) return -1;
  const t = inv * (e2x * qx + e2y * qy + e2z * qz);
  return t > minT ? t : -1;
}

/**
 * Pure honest-3D geometry audit for a model's vertex/index buffers.
 * Detects unbacked single-sided vertical walls (horizontal ray along -normal must hit solid backing)
 * and open vertical edges (T-junction aware; ignores flipped 0-thickness paper backfaces).
 *
 * @param {ArrayLike<number>} positions
 * @param {ArrayLike<number>} indices
 * @returns {{ unbackedPct: number, openVertEdges: number, triCount: number }}
 */
export function auditModelHonest3D(positions, indices) {
  const triCount = ((indices?.length ?? 0) / 3) | 0;
  if (!positions || triCount === 0) {
    return { unbackedPct: 0, openVertEdges: 0, triCount: 0 };
  }

  /** @type {Array<{ a: number[], b: number[], c: number[], n: number[], area: number, m: number[] }>} */
  const tris = [];
  for (let t = 0; t < triCount; t++) {
    const i0 = indices[t * 3] * 3;
    const i1 = indices[t * 3 + 1] * 3;
    const i2 = indices[t * 3 + 2] * 3;
    const a = [positions[i0], positions[i0 + 1], positions[i0 + 2]];
    const b = [positions[i1], positions[i1 + 1], positions[i1 + 2]];
    const c = [positions[i2], positions[i2 + 1], positions[i2 + 2]];
    const ux = b[0] - a[0];
    const uy = b[1] - a[1];
    const uz = b[2] - a[2];
    const vx = c[0] - a[0];
    const vy = c[1] - a[1];
    const vz = c[2] - a[2];
    const nx = uy * vz - uz * vy;
    const ny = uz * vx - ux * vz;
    const nz = ux * vy - uy * vx;
    const len = Math.hypot(nx, ny, nz);
    if (len < 1e-6) continue;
    tris.push({
      a,
      b,
      c,
      n: [nx / len, ny / len, nz / len],
      area: len * 0.5,
      m: [(a[0] + b[0] + c[0]) / 3, (a[1] + b[1] + c[1]) / 3, (a[2] + b[2] + c[2]) / 3],
    });
  }

  let totalWall = 0;
  let unbackedWall = 0;
  for (let i = 0; i < tris.length; i++) {
    const t = tris[i];
    if (Math.abs(t.n[1]) > 0.25) continue;
    const yLo = Math.min(t.a[1], t.b[1], t.c[1]);
    const yHi = Math.max(t.a[1], t.b[1], t.c[1]);
    if (yHi - yLo < 0.6) continue;
    totalWall += t.area;
    const ox = t.m[0];
    const oy = t.m[1];
    const oz = t.m[2];
    const hLen = Math.hypot(t.n[0], t.n[2]) || 1;
    const dx = -t.n[0] / hLen;
    const dz = -t.n[2] / hLen;
    let backed = false;
    for (let j = 0; j < tris.length; j++) {
      if (i === j) continue;
      const o = tris[j];
      if (rayTri(ox, oy, oz, dx, 0, dz, o.a, o.b, o.c, 0.015) > 0) {
        backed = true;
        break;
      }
    }
    if (!backed) unbackedWall += t.area;
  }

  /** @type {Array<{ tri: number, n: number[], x: number, z: number, y0: number, y1: number }>} */
  const edges = [];
  for (let i = 0; i < tris.length; i++) {
    const t = tris[i];
    const pts = [t.a, t.b, t.c];
    for (let e = 0; e < 3; e++) {
      const p0 = pts[e];
      const p1 = pts[(e + 1) % 3];
      const dy = Math.abs(p1[1] - p0[1]);
      const dh = Math.hypot(p1[0] - p0[0], p1[2] - p0[2]);
      if (dy > 0.4 && dy > dh * 3) {
        edges.push({
          tri: i,
          n: t.n,
          x: (p0[0] + p1[0]) * 0.5,
          z: (p0[2] + p1[2]) * 0.5,
          y0: Math.min(p0[1], p1[1]),
          y1: Math.max(p0[1], p1[1]),
        });
      }
    }
  }

  let openVertEdges = 0;
  for (let i = 0; i < edges.length; i++) {
    const a = edges[i];
    let covered = false;
    for (let j = 0; j < edges.length; j++) {
      if (i === j || edges[j].tri === a.tri) continue;
      const b = edges[j];
      const dot = a.n[0] * b.n[0] + a.n[1] * b.n[1] + a.n[2] * b.n[2];
      if (dot < -0.95) continue; // Coplanar opposite paper backface does not seal an edge
      if (Math.hypot(a.x - b.x, a.z - b.z) < 0.08 && b.y0 < a.y1 - 0.05 && b.y1 > a.y0 + 0.05) {
        covered = true;
        break;
      }
    }
    if (!covered) openVertEdges++;
  }

  return {
    unbackedPct: totalWall > 0 ? +(100 * (unbackedWall / totalWall)).toFixed(1) : 0,
    openVertEdges,
    triCount: tris.length,
  };
}

/** Squared distance from 2D point (px, pz) to segment (ax, az)-(bx, bz). */
function distSqPointSeg2D(px, pz, ax, az, bx, bz) {
  const dx = bx - ax;
  const dz = bz - az;
  const l2 = dx * dx + dz * dz;
  if (l2 < 1e-8) return (px - ax) * (px - ax) + (pz - az) * (pz - az);
  let t = ((px - ax) * dx + (pz - az) * dz) / l2;
  if (t < 0) t = 0;
  else if (t > 1) t = 1;
  const cx = ax + t * dx;
  const cz = az + t * dz;
  return (px - cx) * (px - cx) + (pz - cz) * (pz - cz);
}

/** Returns true if 2D point (px, pz) lies inside triangle (a, b, c) in XZ. */
function pointInTriXZ(px, pz, ax, az, bx, bz, cx, cz) {
  const d1 = (px - bx) * (az - bz) - (ax - bx) * (pz - bz);
  const d2 = (px - cx) * (bz - cz) - (bx - cx) * (pz - cz);
  const d3 = (px - ax) * (cz - az) - (cx - ax) * (pz - az);
  const hasNeg = d1 < 0 || d2 < 0 || d3 < 0;
  const hasPos = d1 > 0 || d2 > 0 || d3 > 0;
  return !(hasNeg && hasPos);
}

/** Exact barycentric Y interpolation of triangle at (px, pz); returns NaN if outside. */
function sampleTriYAtXZ(px, pz, ax, ay, az, bx, by, bz, cx, cy, cz) {
  const v0x = bx - ax;
  const v0z = bz - az;
  const v1x = cx - ax;
  const v1z = cz - az;
  const det = v0x * v1z - v1x * v0z;
  if (Math.abs(det) < 1e-7) return NaN;
  const inv = 1 / det;
  const qx = px - ax;
  const qz = pz - az;
  const u = (qx * v1z - v1x * qz) * inv;
  const v = (v0x * qz - qx * v0z) * inv;
  if (u < -1e-3 || v < -1e-3 || u + v > 1 + 1e-3) return NaN;
  return ay + u * (by - ay) + v * (cy - ay);
}

/**
 * Extracts and caches the 2-layer spawn layout (Layer 0 ground BFS + Layer 1 battlement perches)
 * and exterior strongbox spot for a centered stronghold block.
 *
 * @param {string} blockKey
 * @param {Array<{ modelIdNum?: number, matrix: ArrayLike<number>, cpu?: { positions: ArrayLike<number>, indices: ArrayLike<number> } | null }>} placedModels
 * @param {Array<{ pos: readonly number[], normal: readonly number[], isPrimary?: boolean }>} [doors]
 * @param {Array<{ pos: readonly number[] }>} [lights]
 * @returns {FrontierSpawnLayout}
 */
export function extractFrontierSpawnLayout(blockKey, placedModels, doors = [], lights = []) {
  if (blockKey && _layoutCache.has(blockKey)) {
    return _layoutCache.get(blockKey);
  }

  let minX = Infinity;
  let maxX = -Infinity;
  let minY = Infinity;
  let maxY = -Infinity;
  let minZ = Infinity;
  let maxZ = -Infinity;

  /**
   * Transformed world triangles stored compactly for fast Layer 0 blocking & Layer 1 headroom queries.
   * @type {Array<{ ax: number, ay: number, az: number, bx: number, by: number, bz: number, cx: number, cy: number, cz: number, x0: number, x1: number, y0: number, y1: number, z0: number, z1: number, ny: number, area: number }>}
   */
  const allTris = [];
  /** @type {typeof allTris} */
  const upTris = [];
  /** @type {typeof allTris} */
  const elevatedTris = [];

  for (const pm of placedModels ?? []) {
    const cpu = pm?.cpu;
    const M = pm?.matrix;
    if (!cpu || !M || !cpu.positions || !cpu.indices) continue;
    const pos = cpu.positions;
    const ind = cpu.indices;
    const vertCount = (pos.length / 3) | 0;
    const wxArr = new Float32Array(vertCount);
    const wyArr = new Float32Array(vertCount);
    const wzArr = new Float32Array(vertCount);

    for (let v = 0; v < vertCount; v++) {
      const lx = pos[v * 3];
      const ly = pos[v * 3 + 1];
      const lz = pos[v * 3 + 2];
      const wx = M[0] * lx + M[4] * ly + M[8] * lz + M[12];
      const wy = M[1] * lx + M[5] * ly + M[9] * lz + M[13];
      const wz = M[2] * lx + M[6] * ly + M[10] * lz + M[14];
      wxArr[v] = wx;
      wyArr[v] = wy;
      wzArr[v] = wz;
      if (wx < minX) minX = wx;
      if (wx > maxX) maxX = wx;
      if (wy < minY) minY = wy;
      if (wy > maxY) maxY = wy;
      if (wz < minZ) minZ = wz;
      if (wz > maxZ) maxZ = wz;
    }

    const triCount = (ind.length / 3) | 0;
    for (let t = 0; t < triCount; t++) {
      const i0 = ind[t * 3];
      const i1 = ind[t * 3 + 1];
      const i2 = ind[t * 3 + 2];
      const ax = wxArr[i0];
      const ay = wyArr[i0];
      const az = wzArr[i0];
      const bx = wxArr[i1];
      const by = wyArr[i1];
      const bz = wzArr[i1];
      const cx = wxArr[i2];
      const cy = wyArr[i2];
      const cz = wzArr[i2];
      const ux = bx - ax;
      const uy = by - ay;
      const uz = bz - az;
      const vx = cx - ax;
      const vy = cy - ay;
      const vz = cz - az;
      const nx = uy * vz - uz * vy;
      const nyRaw = uz * vx - ux * vz;
      const nz = ux * vy - uy * vx;
      const len = Math.hypot(nx, nyRaw, nz);
      if (len < 1e-6) continue;
      const ny = nyRaw / len;
      const y0 = Math.min(ay, by, cy);
      const y1 = Math.max(ay, by, cy);
      const x0 = Math.min(ax, bx, cx);
      const x1 = Math.max(ax, bx, cx);
      const z0 = Math.min(az, bz, cz);
      const z1 = Math.max(az, bz, cz);
      const tri = { ax, ay, az, bx, by, bz, cx, cy, cz, x0, x1, y0, y1, z0, z1, ny, area: len * 0.5 };
      allTris.push(tri);
      if (ny > PERCH_NY_MIN && y1 >= PERCH_MIN_Y - 0.3 && y0 <= PERCH_MAX_Y + 0.3) {
        upTris.push(tri);
      }
      if (y1 >= PERCH_MIN_Y + 0.2 && y0 <= PERCH_MAX_Y + 2.1) {
        elevatedTris.push(tri);
      }
    }
  }

  if (!Number.isFinite(minX)) {
    minX = -10;
    maxX = 10;
    minY = 0;
    maxY = 6;
    minZ = -10;
    maxZ = 10;
  }

  // ── Layer 0: 1m Grid + Torso Slice Blocking + Perimeter-Inward BFS ──
  const gx0 = Math.floor(minX) - GRID_MARGIN_M;
  const gx1 = Math.ceil(maxX) + GRID_MARGIN_M;
  const gz0 = Math.floor(minZ) - GRID_MARGIN_M;
  const gz1 = Math.ceil(maxZ) + GRID_MARGIN_M;
  const gw = Math.max(1, gx1 - gx0 + 1);
  const gh = Math.max(1, gz1 - gz0 + 1);
  const blocked = new Uint8Array(gw * gh);
  const padSq = ACTOR_PAD_M * ACTOR_PAD_M;

  for (let i = 0; i < allTris.length; i++) {
    const tr = allTris[i];
    if (tr.y1 < TORSO_MIN_Y || tr.y0 > TORSO_MAX_Y) continue;
    // Flat ground-level courtyard slabs do not block standing torso space
    if (Math.abs(tr.ny) > 0.85 && tr.y1 < 0.45) continue;

    const ix0 = Math.max(0, Math.floor(tr.x0 - ACTOR_PAD_M) - gx0);
    const ix1 = Math.min(gw - 1, Math.ceil(tr.x1 + ACTOR_PAD_M) - gx0);
    const iz0 = Math.max(0, Math.floor(tr.z0 - ACTOR_PAD_M) - gz0);
    const iz1 = Math.min(gh - 1, Math.ceil(tr.z1 + ACTOR_PAD_M) - gz0);
    for (let iz = iz0; iz <= iz1; iz++) {
      const pz = gz0 + iz + 0.5;
      const rowOff = iz * gw;
      for (let ix = ix0; ix <= ix1; ix++) {
        if (blocked[rowOff + ix]) continue;
        const px = gx0 + ix + 0.5;
        if (
          pointInTriXZ(px, pz, tr.ax, tr.az, tr.bx, tr.bz, tr.cx, tr.cz) ||
          distSqPointSeg2D(px, pz, tr.ax, tr.az, tr.bx, tr.bz) <= padSq ||
          distSqPointSeg2D(px, pz, tr.bx, tr.bz, tr.cx, tr.cz) <= padSq ||
          distSqPointSeg2D(px, pz, tr.cx, tr.cz, tr.ax, tr.az) <= padSq
        ) {
          blocked[rowOff + ix] = 1;
        }
      }
    }
  }

  // BFS flood fill from outer perimeter inward
  const visited = new Uint8Array(gw * gh);
  const queue = new Int32Array(gw * gh);
  let qHead = 0;
  let qTail = 0;
  const enqueue = (ix, iz) => {
    const idx = iz * gw + ix;
    if (blocked[idx] || visited[idx]) return;
    visited[idx] = 1;
    queue[qTail++] = idx;
  };
  for (let ix = 0; ix < gw; ix++) {
    enqueue(ix, 0);
    enqueue(ix, gh - 1);
  }
  for (let iz = 1; iz < gh - 1; iz++) {
    enqueue(0, iz);
    enqueue(gw - 1, iz);
  }
  while (qHead < qTail) {
    const cur = queue[qHead++];
    const ix = cur % gw;
    const iz = (cur / gw) | 0;
    if (ix > 0) enqueue(ix - 1, iz);
    if (ix + 1 < gw) enqueue(ix + 1, iz);
    if (iz > 0) enqueue(ix, iz - 1);
    if (iz + 1 < gh) enqueue(ix, iz + 1);
  }

  const isCellReachable = (x, z) => {
    const ix = Math.floor(x - gx0);
    const iz = Math.floor(z - gz0);
    if (ix < 0 || ix >= gw || iz < 0 || iz >= gh) return false;
    return visited[iz * gw + ix] === 1;
  };

  // Distance-to-solid (1..7) via quick 1-ring / 2-ring check for hugging perimeter/courtyard walls nicely
  const primaryDoor = doors.find((d) => d.isPrimary) ?? doors[0] ?? null;
  const pDoorX = primaryDoor?.pos?.[0] ?? 0;
  const pDoorZ = primaryDoor?.pos?.[2] ?? 0;
  const pDoorNx = primaryDoor?.normal?.[0] ?? 0;
  const pDoorNz = primaryDoor?.normal?.[2] ?? 1;
  const halfSpan = Math.max(maxX - minX, maxZ - minZ) * 0.5;
  const innerRadius = Math.max(10, halfSpan * 0.72);

  /** @type {Array<{ x: number, z: number, priority: number, preferInner: boolean }>} */
  const candidates = [];

  // 1. Door outward apron points (+3.0m .. +4.5m along door normal)
  for (const d of doors ?? []) {
    const dx = d.pos?.[0] ?? 0;
    const dz = d.pos?.[2] ?? 0;
    const nx = d.normal?.[0] ?? 0;
    const nz = d.normal?.[2] ?? 1;
    const nLen = Math.hypot(nx, nz) || 1;
    const ux = nx / nLen;
    const uz = nz / nLen;
    const tx = -uz;
    const tz = ux;
    for (const [fwd, side] of [[3.0, -1.8], [3.0, 1.8], [3.5, 0], [4.5, -2.5], [4.5, 2.5]]) {
      const px = dx + ux * fwd + tx * side;
      const pz = dz + uz * fwd + tz * side;
      if (isCellReachable(px, pz)) {
        candidates.push({ x: px, z: pz, priority: d.isPrimary ? 100 : 80, preferInner: true });
      }
    }
  }

  // 2. Brazier / light perimeter offsets
  for (const l of lights ?? []) {
    const lx = l.pos?.[0] ?? 0;
    const lz = l.pos?.[2] ?? 0;
    for (const [ox, oz] of [[2.5, 0], [-2.5, 0], [0, 2.5], [0, -2.5]]) {
      const px = lx + ox;
      const pz = lz + oz;
      if (isCellReachable(px, pz)) {
        candidates.push({ x: px, z: pz, priority: 70, preferInner: Math.hypot(px, pz) <= innerRadius });
      }
    }
  }

  // 3. Single-pass distance-from-solid BFS (up to 6m) for O(gw*gh) courtyard & perimeter harvesting
  const solidDist = new Uint8Array(gw * gh).fill(255);
  let sHead = 0;
  let sTail = 0;
  for (let i = 0; i < blocked.length; i++) {
    if (blocked[i]) {
      solidDist[i] = 0;
      queue[sTail++] = i;
    }
  }
  while (sHead < sTail) {
    const cur = queue[sHead++];
    const nd = solidDist[cur] + 1;
    if (nd > 6) continue;
    const ix = cur % gw;
    const iz = (cur / gw) | 0;
    if (ix > 0 && solidDist[cur - 1] > nd) { solidDist[cur - 1] = nd; queue[sTail++] = cur - 1; }
    if (ix + 1 < gw && solidDist[cur + 1] > nd) { solidDist[cur + 1] = nd; queue[sTail++] = cur + 1; }
    if (iz > 0 && solidDist[cur - gw] > nd) { solidDist[cur - gw] = nd; queue[sTail++] = cur - gw; }
    if (iz + 1 < gh && solidDist[cur + gw] > nd) { solidDist[cur + gw] = nd; queue[sTail++] = cur + gw; }
  }

  for (let iz = 1; iz < gh - 1; iz += 2) {
    const rowOff = iz * gw;
    const z = gz0 + iz + 0.5;
    for (let ix = 1; ix < gw - 1; ix += 2) {
      const idx = rowOff + ix;
      if (!visited[idx]) continue;
      const sd = solidDist[idx];
      if (sd > 6) continue;
      const x = gx0 + ix + 0.5;
      const insideBox = x >= minX - 1 && x <= maxX + 1 && z >= minZ - 1 && z <= maxZ + 1;
      const distOut = Math.hypot(
        Math.max(minX - x, 0, x - maxX),
        Math.max(minZ - z, 0, z - maxZ),
      );
      if (distOut > 6.5) continue;
      if (!insideBox && sd > 5) continue;
      const prio = insideBox ? (sd <= 2 ? 55 : 62) : (distOut >= 1.5 && distOut <= 5.0 ? 48 : 35);
      const distDoor = Math.hypot(x - pDoorX, z - pDoorZ);
      candidates.push({
        x,
        z,
        priority: prio,
        preferInner: insideBox || distDoor <= 14,
      });
    }
  }

  // Sort deterministically: higher priority first, then angular spread around center
  candidates.sort((a, b) => {
    if (b.priority !== a.priority) return b.priority - a.priority;
    const aa = Math.atan2(a.z, a.x);
    const ba = Math.atan2(b.z, b.x);
    return aa - ba;
  });

  /** @type {FrontierSpawnSpot[]} */
  const groundSpots = [];
  const harvestWithSpacing = (minSpacing) => {
    const spSq = minSpacing * minSpacing;
    for (const c of candidates) {
      if (groundSpots.length >= GROUND_MAX_SPOTS) break;
      // Avoid standing right inside the primary door doorway
      if (primaryDoor && Math.hypot(c.x - pDoorX, c.z - pDoorZ) < 2.2) continue;
      let tooClose = false;
      for (const s of groundSpots) {
        const dx = c.x - s.x;
        const dz = c.z - s.z;
        if (dx * dx + dz * dz < spSq) {
          tooClose = true;
          break;
        }
      }
      if (tooClose) continue;
      groundSpots.push({
        x: +c.x.toFixed(2),
        y: 0,
        z: +c.z.toFixed(2),
        yaw: Math.atan2(c.x, c.z),
        layer: 0,
        stage: c.preferInner ? 'inner' : 'outer',
      });
    }
  };

  harvestWithSpacing(GROUND_MIN_SPACING_M);
  if (groundSpots.length < GROUND_MIN_TARGET) {
    harvestWithSpacing(GROUND_FALLBACK_SPACING_M);
  }

  // Ensure both inner and outer stages have spots (classify closest 45% to primary door/center as inner)
  if (groundSpots.length >= 4) {
    const hasInner = groundSpots.some((s) => s.stage === 'inner');
    const hasOuter = groundSpots.some((s) => s.stage === 'outer');
    if (!hasInner || !hasOuter) {
      const byDist = groundSpots
        .map((s, idx) => ({ idx, d: Math.hypot(s.x - pDoorX, s.z - pDoorZ) }))
        .sort((a, b) => a.d - b.d);
      const split = Math.max(2, Math.floor(groundSpots.length * 0.45));
      for (let k = 0; k < byDist.length; k++) {
        groundSpots[byDist[k].idx].stage = k < split ? 'inner' : 'outer';
      }
    }
  }

  // Pick 1 guaranteed exterior strongbox spot (near primary door / courtyard, off direct doorway line)
  // Strongly require >= 0.85m solid-wall clearance (solidDist >= 2 preferred) so the +/-0.70m chest AABB
  // never grazes adjacent masonry walls, falling back gracefully only if a block has no clearer spot.
  const solidDistAt = (x, z) => {
    const ix = Math.floor(x - gx0);
    const iz = Math.floor(z - gz0);
    if (ix < 0 || ix >= gw || iz < 0 || iz >= gh) return 0;
    return solidDist[iz * gw + ix];
  };

  const minChestWallDistSq = (px, pz) => {
    let minD2 = Infinity;
    for (let i = 0; i < allTris.length; i++) {
      const tr = allTris[i];
      if (tr.y1 < 0.15 || tr.y0 > 1.3) continue;
      if (Math.abs(tr.ny) > 0.85 && tr.y1 < 0.45) continue;
      if (px < tr.x0 - 1.0 || px > tr.x1 + 1.0 || pz < tr.z0 - 1.0 || pz > tr.z1 + 1.0) continue;
      if (pointInTriXZ(px, pz, tr.ax, tr.az, tr.bx, tr.bz, tr.cx, tr.cz)) return 0;
      const d2 = Math.min(
        distSqPointSeg2D(px, pz, tr.ax, tr.az, tr.bx, tr.bz),
        distSqPointSeg2D(px, pz, tr.bx, tr.bz, tr.cx, tr.cz),
        distSqPointSeg2D(px, pz, tr.cx, tr.cz, tr.ax, tr.az),
      );
      if (d2 < minD2) minD2 = d2;
    }
    return minD2;
  };

  const pDoorNLen = Math.hypot(pDoorNx, pDoorNz) || 1;
  const pDoorUx = pDoorNx / pDoorNLen;
  const pDoorUz = pDoorNz / pDoorNLen;

  let strongboxSpot = {
    x: +(pDoorX + pDoorNx * 3.8 - pDoorNz * 2.4).toFixed(2),
    y: 0,
    z: +(pDoorZ + pDoorNz * 3.8 + pDoorNx * 2.4).toFixed(2),
    yaw: Math.atan2(pDoorNx, pDoorNz),
  };
  /** @type {{ x: number, y: number, z: number, yaw: number } | null} */
  let bestStrictBox = null;
  let bestStrictScore = -Infinity;
  /** @type {{ x: number, y: number, z: number, yaw: number } | null} */
  let bestClearBox = null;
  let bestClearScore = -Infinity;
  /** @type {{ x: number, y: number, z: number, yaw: number } | null} */
  let bestFallbackBox = null;
  let bestFallbackScore = -Infinity;

  const evalStrongboxCand = (cx, cz, preferInner) => {
    const distDoor = Math.hypot(cx - pDoorX, cz - pDoorZ);
    if (distDoor < 3.0 || distDoor > 14.0) return;
    // Lateral distance from doorway center line so the chest never blocks entering
    const relX = cx - pDoorX;
    const relZ = cz - pDoorZ;
    const fwd = relX * pDoorUx + relZ * pDoorUz;
    const side = Math.abs(relX * -pDoorUz + relZ * pDoorUx);
    if (fwd > 0 && fwd < 4.5 && side < 1.8) return;
    const wallD2 = minChestWallDistSq(cx, cz);
    const sd = solidDistAt(cx, cz);
    const baseScore = 20 - Math.abs(distDoor - 5.5) + (preferInner ? 4 : 0);
    const spot = {
      x: +cx.toFixed(2),
      y: 0,
      z: +cz.toFixed(2),
      yaw: Math.atan2(cx - pDoorX, cz - pDoorZ),
    };
    if (wallD2 >= STRONGBOX_WALL_CLEAR_SQ && sd >= 2) {
      if (baseScore > bestStrictScore) {
        bestStrictScore = baseScore;
        bestStrictBox = spot;
      }
    } else if (wallD2 >= STRONGBOX_WALL_CLEAR_SQ) {
      if (baseScore > bestClearScore) {
        bestClearScore = baseScore;
        bestClearBox = spot;
      }
    } else {
      const fbScore = baseScore + Math.min(8, Math.sqrt(wallD2) * 8) + (sd >= 2 ? 2 : 0);
      if (fbScore > bestFallbackScore) {
        bestFallbackScore = fbScore;
        bestFallbackBox = spot;
      }
    }
  };

  for (const c of candidates) {
    evalStrongboxCand(c.x, c.z, c.preferInner);
  }
  // If 2m-strided candidates missed a >=0.85m / solidDist>=2 pocket near the primary door, scan 1m grid cells
  if (!bestStrictBox) {
    const minIx = Math.max(1, Math.floor(pDoorX - 14 - gx0));
    const maxIx = Math.min(gw - 2, Math.ceil(pDoorX + 14 - gx0));
    const minIz = Math.max(1, Math.floor(pDoorZ - 14 - gz0));
    const maxIz = Math.min(gh - 2, Math.ceil(pDoorZ + 14 - gz0));
    for (let iz = minIz; iz <= maxIz; iz++) {
      const rowOff = iz * gw;
      const cz = gz0 + iz + 0.5;
      for (let ix = minIx; ix <= maxIx; ix++) {
        const idx = rowOff + ix;
        if (!visited[idx] || solidDist[idx] < 2) continue;
        const cx = gx0 + ix + 0.5;
        const insideBox = cx >= minX - 1 && cx <= maxX + 1 && cz >= minZ - 1 && cz <= maxZ + 1;
        evalStrongboxCand(cx, cz, insideBox);
      }
    }
  }
  if (bestStrictBox) strongboxSpot = bestStrictBox;
  else if (bestClearBox) strongboxSpot = bestClearBox;
  else if (bestFallbackBox) strongboxSpot = bestFallbackBox;

  if (!isCellReachable(strongboxSpot.x, strongboxSpot.z) && groundSpots.length > 0) {
    const fb = groundSpots[0];
    strongboxSpot = { x: fb.x, y: 0, z: fb.z, yaw: fb.yaw };
  }

  // ── Layer 1: Elevated Battlement / Roof Perches ──
  const hasUpSupportAt = (px, py, pz) => {
    for (let i = 0; i < upTris.length; i++) {
      const tr = upTris[i];
      if (px < tr.x0 - 0.02 || px > tr.x1 + 0.02 || pz < tr.z0 - 0.02 || pz > tr.z1 + 0.02) continue;
      if (py < tr.y0 - 0.3 || py > tr.y1 + 0.3) continue;
      const sy = sampleTriYAtXZ(px, pz, tr.ax, tr.ay, tr.az, tr.bx, tr.by, tr.bz, tr.cx, tr.cy, tr.cz);
      if (Number.isFinite(sy) && Math.abs(sy - py) <= 0.25) return true;
    }
    return false;
  };

  const hasClearHeadroom = (px, py, pz) => {
    const yLo = py + 0.3;
    const yHi = py + 2.0;
    for (let i = 0; i < elevatedTris.length; i++) {
      const tr = elevatedTris[i];
      if (tr.y1 < yLo || tr.y0 > yHi) continue;
      if (px < tr.x0 - PERCH_WALL_CLEAR_M || px > tr.x1 + PERCH_WALL_CLEAR_M || pz < tr.z0 - PERCH_WALL_CLEAR_M || pz > tr.z1 + PERCH_WALL_CLEAR_M) continue;
      const sy = sampleTriYAtXZ(px, pz, tr.ax, tr.ay, tr.az, tr.bx, tr.by, tr.bz, tr.cx, tr.cy, tr.cz);
      if (Number.isFinite(sy) && sy >= yLo && sy <= yHi) return false;
      // Guard against vertical walls within 0.50m of perch center so mob capsules (r=0.45m) never embed in masonry
      if (Math.abs(tr.ny) < 0.3) {
        const dSq = Math.min(
          distSqPointSeg2D(px, pz, tr.ax, tr.az, tr.bx, tr.bz),
          distSqPointSeg2D(px, pz, tr.bx, tr.bz, tr.cx, tr.cz),
          distSqPointSeg2D(px, pz, tr.cx, tr.cz, tr.ax, tr.az),
        );
        if (dSq < PERCH_WALL_CLEAR_SQ) return false;
      }
    }
    return true;
  };

  const hasOpenSightlines = (px, py, pz) => {
    const ey = py + PERCH_EYE_OFFSET_M;
    let clearRays = 0;
    for (let k = 0; k < PERCH_RAY_DIRS.length; k++) {
      const dx = PERCH_RAY_DIRS[k][0];
      const dz = PERCH_RAY_DIRS[k][1];
      let blockedRay = false;
      for (let i = 0; i < elevatedTris.length; i++) {
        const tr = elevatedTris[i];
        if (tr.y1 < ey || tr.y0 > ey) continue;
        if ((dx > 0 && tr.x1 < px) || (dx < 0 && tr.x0 > px) || (dz > 0 && tr.z1 < pz) || (dz < 0 && tr.z0 > pz)) continue;
        const e1x = tr.bx - tr.ax;
        const e1y = tr.by - tr.ay;
        const e1z = tr.bz - tr.az;
        const e2x = tr.cx - tr.ax;
        const e2y = tr.cy - tr.ay;
        const e2z = tr.cz - tr.az;
        const hx = -dz * e2y;
        const hy = dz * e2x - dx * e2z;
        const hz = dx * e2y;
        const det = e1x * hx + e1y * hy + e1z * hz;
        if (Math.abs(det) < 1e-7) continue;
        const inv = 1 / det;
        const sx = px - tr.ax;
        const sy = ey - tr.ay;
        const sz = pz - tr.az;
        const u = inv * (sx * hx + sy * hy + sz * hz);
        if (u < -1e-3 || u > 1 + 1e-3) continue;
        const qx = sy * e1z - sz * e1y;
        const qy = sz * e1x - sx * e1z;
        const qz = sx * e1y - sy * e1x;
        const v = inv * (dx * qx + dz * qz);
        if (v < -1e-3 || u + v > 1 + 1e-3) continue;
        const t = inv * (e2x * qx + e2y * qy + e2z * qz);
        if (t > 0.015 && t <= PERCH_LOS_DIST_M) {
          blockedRay = true;
          break;
        }
      }
      if (!blockedRay) {
        clearRays++;
        if (clearRays >= PERCH_MIN_CLEAR_RAYS) return true;
      } else if (clearRays + (PERCH_RAY_DIRS.length - 1 - k) < PERCH_MIN_CLEAR_RAYS) {
        return false;
      }
    }
    return clearRays >= PERCH_MIN_CLEAR_RAYS;
  };

  /** @type {Array<{ x: number, y: number, z: number, score: number }>} */
  const perchCandidates = [];
  for (let i = 0; i < upTris.length; i++) {
    const tr = upTris[i];
    const cx = (tr.ax + tr.bx + tr.cx) / 3;
    const cy = (tr.ay + tr.by + tr.cy) / 3;
    const cz = (tr.az + tr.bz + tr.cz) / 3;
    if (cy < PERCH_MIN_Y || cy > PERCH_MAX_Y) continue;
    if (tr.area < 0.25) continue;

    // Require horizontal walkable patch support (>= 3 of 4 0.45m cardinal probes)
    let supportCount = 0;
    if (hasUpSupportAt(cx + 0.45, cy, cz)) supportCount++;
    if (hasUpSupportAt(cx - 0.45, cy, cz)) supportCount++;
    if (hasUpSupportAt(cx, cy, cz + 0.45)) supportCount++;
    if (hasUpSupportAt(cx, cy, cz - 0.45)) supportCount++;
    if (supportCount < 3) continue;

    if (!hasClearHeadroom(cx, cy, cz)) continue;
    if (!hasOpenSightlines(cx, cy, cz)) continue;

    // Tactical overlook score: good battlement height + perimeter visibility + door overlook
    const radial = Math.hypot(cx, cz);
    const doorBonus = primaryDoor ? Math.max(0, 20 - Math.hypot(cx - pDoorX, cz - pDoorZ)) * 0.4 : 0;
    const heightScore = cy >= 3.0 && cy <= 11.5 ? 10 : 5;
    perchCandidates.push({
      x: cx,
      y: cy,
      z: cz,
      score: heightScore + radial * 0.35 + doorBonus + Math.min(4, tr.area * 0.2),
    });
  }

  perchCandidates.sort((a, b) => b.score - a.score);

  /** @type {FrontierSpawnSpot[]} */
  const perches = [];
  const perchSpSq = PERCH_MIN_SPACING_M * PERCH_MIN_SPACING_M;
  for (const p of perchCandidates) {
    if (perches.length >= PERCH_MAX_COUNT) break;
    let tooClose = false;
    for (const s of perches) {
      const dx = p.x - s.x;
      const dz = p.z - s.z;
      const dy = p.y - s.y;
      if (dx * dx + dz * dz + dy * dy < perchSpSq) {
        tooClose = true;
        break;
      }
    }
    if (tooClose) continue;
    perches.push({
      x: +p.x.toFixed(2),
      y: +p.y.toFixed(2),
      z: +p.z.toFixed(2),
      yaw: Math.atan2(p.x, p.z),
      layer: 1,
      stage: 'outer',
    });
  }

  /** @type {FrontierSpawnLayout} */
  const result = {
    blockKey: blockKey || '',
    bounds: {
      minX: +minX.toFixed(2),
      maxX: +maxX.toFixed(2),
      minY: +minY.toFixed(2),
      maxY: +maxY.toFixed(2),
      minZ: +minZ.toFixed(2),
      maxZ: +maxZ.toFixed(2),
    },
    groundSpots,
    perches,
    strongboxSpot,
  };

  if (blockKey) _layoutCache.set(blockKey, result);
  return result;
}
