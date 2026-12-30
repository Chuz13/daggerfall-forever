// TO1: THE PATH GEOMETRY of Travel Options 1.11 (Hazelnut, MIT) -
// TravelOptionsMod.cs's compass, its map-pixel bands and its direction
// arithmetic, extracted whole because three callers need it and none of
// them should own it: the mod's own follow/circumnavigate machine
// (systems/travel/travelOptions.js), the junction mini-map
// (ui/travel/travelJunctionMap.js) and the travel map's path overlay
// (ui/travel/travelPathsOverlay.js).
//
// A LEAF: no DOM, no renderer, no world. Every function here takes
// numbers and returns numbers, which is what lets the pins drive the
// whole follow machine on a table of yaws and world positions.
//
// THE COMPASS is Basic Roads' own, copied into the mod at
// TravelOptionsMod.cs:76-83 with the comment "Path type and direction
// constants copied from BasicRoadsTexturing" - one byte per map pixel,
// a bit per edge the path leaves through. The port's own roads lane
// reads the same bytes out of the same four vendored arrays
// (world/roadsProducer.js MOD_ROADS, vendor/roads-hazelnut/), so the
// mod's data and the port's are one thing and this compass is shared:
// world/road/roadNetwork.js DIR carries the identical eight values, and
// `sameCompass` below is the pin that says so out loud.

import { DIR as NETWORK_DIR, DIR_DELTA, MAP_W, MAP_H } from '../../world/road/roadNetwork.js';
import { curvePolyline, CURVE_STEPS, CURVE_DIM, JUNCTION_R } from '../../world/road/roadCurves.js';
import { inBay } from '../../world/tamriel/tamrielFrame.js';
// AUDIT JUNGLE-ROADSIDE DOC-2: the path data - the arrays' order, the compass, the units, the data-point reads - lives in
// world/road/pathData.js (the terrain worker reads the network by it too); every name is still this module's
import {
  PATH_ROADS,
  PATH_TRACKS,
  N,
  NE,
  E,
  SE,
  S,
  SW,
  W,
  NW,
  MP_WORLD_UNITS,
  HALF_MP_WORLD_UNITS,
  T_SIZE,
  P_SIZE,
} from '../../world/road/pathData.js';
export {
  PATH_ROADS,
  PATH_TRACKS,
  PATH_RIVERS,
  PATH_STREAMS,
  PATH_KEYS,
  N,
  NE,
  E,
  SE,
  S,
  SW,
  W,
  NW,
  DIRECTIONS,
  MP_WORLD_UNITS,
  HALF_MP_WORLD_UNITS,
  T_SIZE,
  P_SIZE,
  pathsDataPoint,
  roadsDataPoint,
  dataPoint,
} from '../../world/road/pathData.js';

/** The port's own road network uses the same eight values. Kept as a
 *  function rather than an assert so the pin can state it and no
 *  module pays for it at import. */
export function sameCompass() {
  return (
    NETWORK_DIR.N === N &&
    NETWORK_DIR.NE === NE &&
    NETWORK_DIR.E === E &&
    NETWORK_DIR.SE === SE &&
    NETWORK_DIR.S === S &&
    NETWORK_DIR.SW === SW &&
    NETWORK_DIR.W === W &&
    NETWORK_DIR.NW === NW
  );
}

export const MID_LO = HALF_MP_WORLD_UNITS - T_SIZE; // 16128
export const MID_HI = HALF_MP_WORLD_UNITS + T_SIZE; // 16640
/** :93 - half of 45, the half-width of a compass point. */
export const ANG_UNIT = 22.5;

/** TravelOptionsMod.cs:95-97 - the LocationPause setting's three modes. */
export const LOC_PAUSE_OFF = 0;
export const LOC_PAUSE_NEAR = 1;
export const LOC_PAUSE_ENTER = 2;

/** :34 - the circumnavigation speed ceiling. */
export const MAX_CIRCUMNAVIGATION_ACCEL = 15;

/** MapsFile.MapPixelToWorldCoord, as the mod calls it (:583, :606,
 *  :704): the pixel's SOUTH-WEST corner in world units. The port's
 *  streamingWorld.mapPixelToWorldCoords is the same mapping with the
 *  same 499 - it is restated here rather than imported so this module
 *  stays a leaf (world/streamingWorld.js reaches the renderer). The
 *  pin asserts the two agree over the whole map. */
export function mapPixelWorldOrigin(mapPixelX, mapPixelY) {
  return { x: mapPixelX * MP_WORLD_UNITS, z: (MAP_H - 1 - mapPixelY) * MP_WORLD_UNITS };
}

/** TravelOptionsMod.cs:427-434, GetNormalisedPlayerYaw. Degrees,
 *  clockwise from north, in [0, 360); `invert` answers the direction
 *  the player came FROM. The port's camera yaw is radians with 0 at
 *  +z (north) and the same clockwise sense (ui/hud/hud.js:"heading01 is the"), so the
 *  caller converts once and this takes degrees. */
export function normalisedYaw(yawDegrees, invert = false) {
  let yaw = (yawDegrees + (invert ? 180 : 0)) % 360;
  if (yaw < 0) yaw += 360;
  return yaw;
}

/** TravelOptionsMod.cs:436-455, GetDirection. THE BOUNDARIES ARE THE
 *  MOD'S, INCLUSIVE AND EXCLUSIVE AS IT WROTE THEM: the four cardinals
 *  test `>=` and `<=` (so 22.5 exactly is N, and 67.5 exactly is E),
 *  the four diagonals test `>` and `<` (so 22.5 is NOT NE). A yaw that
 *  matches nothing - which this arrangement never produces, every
 *  degree falling in some band - answers 0, and a 0 direction is
 *  "none" everywhere downstream. */
export function directionOfYaw(yaw) {
  if ((yaw >= 360 - ANG_UNIT && yaw <= 360) || (yaw >= 0 && yaw <= ANG_UNIT)) return N;
  if (yaw >= 90 - ANG_UNIT && yaw <= 90 + ANG_UNIT) return E;
  if (yaw >= 180 - ANG_UNIT && yaw <= 180 + ANG_UNIT) return S;
  if (yaw >= 270 - ANG_UNIT && yaw <= 270 + ANG_UNIT) return W;
  if (yaw > 45 - ANG_UNIT && yaw < 45 + ANG_UNIT) return NE;
  if (yaw > 135 - ANG_UNIT && yaw < 135 + ANG_UNIT) return SE;
  if (yaw > 225 - ANG_UNIT && yaw < 225 + ANG_UNIT) return SW;
  if (yaw > 315 - ANG_UNIT && yaw < 315 + ANG_UNIT) return NW;
  return 0;
}

/** TravelOptionsMod.cs:820-844, GetTargetPixel. North is -y on the map
 *  (map y counts south), which is why N takes one off and S adds one.
 *  A direction of 0 - or any value that is not one of the eight -
 *  answers the pixel itself, which is the mod's `default` arm and is
 *  how BeginPathTravel's "carry on into this pixel" case is spelled
 *  (:270, GetTargetPixel(0, currMapPixel)). */
export function targetPixel(direction, mapPixelX, mapPixelY) {
  switch (direction) {
    case N:
      return { x: mapPixelX, y: mapPixelY - 1 };
    case NE:
      return { x: mapPixelX + 1, y: mapPixelY - 1 };
    case E:
      return { x: mapPixelX + 1, y: mapPixelY };
    case SE:
      return { x: mapPixelX + 1, y: mapPixelY + 1 };
    case S:
      return { x: mapPixelX, y: mapPixelY + 1 };
    case SW:
      return { x: mapPixelX - 1, y: mapPixelY + 1 };
    case W:
      return { x: mapPixelX - 1, y: mapPixelY };
    case NW:
      return { x: mapPixelX - 1, y: mapPixelY - 1 };
    default:
      return { x: mapPixelX, y: mapPixelY };
  }
}

/** TravelOptionsMod.cs:876-885, CountSetBits. */
export function countSetBits(n) {
  let count = 0;
  let v = n & 0xff;
  while (v > 0) {
    count += v & 1;
    v >>= 1;
  }
  return count;
}

/** TravelOptionsMod.cs:577-604, IsPlayerOnPath. Which of the edges
 *  leaving this pixel the player is actually STANDING on, as a mask.
 *
 *  The four cardinals ask for the player inside the 512-unit band
 *  across the pixel's middle (MID_LO..MID_HI) and past its midpoint on
 *  the other axis; the four diagonals ask for the player within a path
 *  width of the pixel's diagonal - `|x - z|` for the NE/SW diagonal and
 *  `|x - (32768 - z)|` for the NW/SE one - and on the correct side.
 *  ALL of it in pixel-local world units, `posInMp`, which is the
 *  player's world position less the pixel's corner.
 *
 *  Note the mod's own asymmetry, carried: N tests `posInMp.Y > MidLo`
 *  and S tests `< MidHi` (never the far edge), so a player in the
 *  middle band is on BOTH, which is exactly what makes "the path I am
 *  standing on" answer two bits at a crossing.
 *
 *  `posInMpZ` is the C#'s `posInMp.Y`: the port's world +z is DFU's
 *  world +y here (streamingWorld.js keeps the same axis names). */
export function playerOnPath(pathsDataPt, posInMpX, posInMpZ) {
  const data = pathsDataPt & 0xff;
  if (data === 0) return 0;
  let onPath = 0;
  if ((data & N) !== 0 && posInMpX > MID_LO && posInMpX < MID_HI && posInMpZ > MID_LO) onPath |= N;
  if ((data & E) !== 0 && posInMpZ > MID_LO && posInMpZ < MID_HI && posInMpX > MID_LO) onPath |= E;
  if ((data & S) !== 0 && posInMpX > MID_LO && posInMpX < MID_HI && posInMpZ < MID_HI) onPath |= S;
  if ((data & W) !== 0 && posInMpZ > MID_LO && posInMpZ < MID_HI && posInMpX < MID_HI) onPath |= W;
  if ((data & NE) !== 0 && Math.abs(posInMpX - posInMpZ) < P_SIZE && posInMpX > MID_LO) onPath |= NE;
  if ((data & SW) !== 0 && Math.abs(posInMpX - posInMpZ) < P_SIZE && posInMpX < MID_HI) onPath |= SW;
  if ((data & NW) !== 0 && Math.abs(posInMpX - (MP_WORLD_UNITS - posInMpZ)) < P_SIZE && posInMpX < MID_HI) onPath |= NW;
  if ((data & SE) !== 0 && Math.abs(posInMpX - (MP_WORLD_UNITS - posInMpZ)) < P_SIZE && posInMpX > MID_LO) onPath |= SE;
  return onPath;
}

/** Tile distance threshold for standing on a VOYAGER2 curved road/shoulder outside the Bay. */
export const CURVE_ON_PATH_TILES = 3.2;

const CURVE_MID = CURVE_DIM / 2;
const CURVE_EXIT = new Map(DIR_DELTA.map(([bit, dx, dy]) => [bit, [CURVE_MID + CURVE_MID * dx, CURVE_MID - CURVE_MID * dy]]));
const DIR_YAW_DEG = Object.freeze([
  [N, 0],
  [NE, 45],
  [E, 90],
  [SE, 135],
  [S, 180],
  [SW, 225],
  [W, 270],
  [NW, 315],
]);

function segDist2D(x, y, ax, ay, bx, by) {
  const ex = bx - ax;
  const ey = by - ay;
  const len2 = ex * ex + ey * ey;
  let t = len2 > 0 ? ((x - ax) * ex + (y - ay) * ey) / len2 : 0;
  if (t < 0) t = 0;
  else if (t > 1) t = 1;
  const dx = x - ax - t * ex;
  const dy = y - ay - t * ey;
  return Math.hypot(dx, dy);
}

/**
 * Past-Bay counterpart of `playerOnPath`: tests whether `(posInMpX, posInMpZ)` lies on
 * any VOYAGER2 curved road/track segment in the pixel and returns the mask of connected edges.
 * @param {number} pathsDataPt
 * @param {number} posInMpX
 * @param {number} posInMpZ
 * @param {number} [toleranceTiles]
 */
export function playerOnCurvedPath(pathsDataPt, posInMpX, posInMpZ, toleranceTiles = CURVE_ON_PATH_TILES) {
  const data = pathsDataPt & 0xff;
  if (data === 0) return 0;

  const tx = posInMpX / T_SIZE;
  const tz = posInMpZ / T_SIZE;
  const ks = [];
  for (let k = 0; k < 8; k++) if (data & DIR_DELTA[k][0]) ks.push(k);

  let onPath = 0;
  const checkEnd = (ka) => {
    const bit = DIR_DELTA[ka][0];
    const a = CURVE_EXIT.get(bit);
    if (a && segDist2D(tx, tz, a[0], a[1], CURVE_MID, CURVE_MID) <= toleranceTiles) {
      onPath |= bit;
    }
  };
  const checkQuad = (ka, kb) => {
    const bitA = DIR_DELTA[ka][0];
    const bitB = DIR_DELTA[kb][0];
    const a = CURVE_EXIT.get(bitA);
    const b = CURVE_EXIT.get(bitB);
    if (!a || !b) return;
    const poly = curvePolyline([a[0], a[1], CURVE_MID, CURVE_MID, b[0], b[1]]);
    for (let s = 0; s < CURVE_STEPS; s++) {
      if (segDist2D(tx, tz, poly[2 * s], poly[2 * s + 1], poly[2 * s + 2], poly[2 * s + 3]) <= toleranceTiles) {
        onPath |= bitA | bitB;
        break;
      }
    }
  };

  if (ks.length === 1) {
    checkEnd(ks[0]);
  } else if (ks.length === 2) {
    checkQuad(ks[0], ks[1]);
  } else if (ks.length > 2) {
    const paired = new Set();
    for (let i = 0; i < ks.length; i++) {
      for (let j = i + 1; j < ks.length; j++) {
        const d = Math.abs(ks[i] - ks[j]);
        const sep = Math.min(d, 8 - d);
        if (sep >= 3) {
          checkQuad(ks[i], ks[j]);
          paired.add(ks[i]);
          paired.add(ks[j]);
        }
      }
    }
    for (const k of ks) if (!paired.has(k)) checkEnd(k);
    if (Math.hypot(tx - CURVE_MID, tz - CURVE_MID) <= JUNCTION_R + 1.5) {
      onPath |= data;
    }
  }

  return onPath;
}

/**
 * Finds the edge bit in `mask` closest to `yawDegrees` within `maxAngleDeg`.
 * Used on curved past-Bay roads where a curve tangent can sit between compass octants.
 * @param {number} mask
 * @param {number} yawDegrees
 * @param {number} [maxAngleDeg]
 */
export function closestForwardDirection(mask, yawDegrees, maxAngleDeg = 67.5) {
  const m = mask & 0xff;
  if (m === 0) return 0;
  const yaw = normalisedYaw(yawDegrees);
  let bestBit = 0;
  let bestDiff = maxAngleDeg + 1e-6;
  for (const [bit, dirDeg] of DIR_YAW_DEG) {
    if ((m & bit) === 0) continue;
    let diff = Math.abs(yaw - dirDeg);
    if (diff > 180) diff = 360 - diff;
    if (diff < bestDiff) {
      bestDiff = diff;
      bestBit = bit;
    }
  }
  return bestBit;
}

/**
 * Past-Bay forward direction resolver using the actual local tangent of the VOYAGER2 quadratic
 * curve at the player's closest projected point, rather than only the pixel's exit octant.
 * @param {number} pathsDataPt
 * @param {number} posInMpX
 * @param {number} posInMpZ
 * @param {number} yawDegrees
 * @param {{ toleranceTiles?: number, maxAngleDeg?: number }} [opts]
 */
export function curvedPathForwardDirection(
  pathsDataPt,
  posInMpX,
  posInMpZ,
  yawDegrees,
  { toleranceTiles = CURVE_ON_PATH_TILES, maxAngleDeg = 75 } = {},
) {
  const data = pathsDataPt & 0xff;
  if (data === 0) return 0;

  const tx = posInMpX / T_SIZE;
  const tz = posInMpZ / T_SIZE;
  const yaw = normalisedYaw(yawDegrees);
  const ks = [];
  for (let k = 0; k < 8; k++) if (data & DIR_DELTA[k][0]) ks.push(k);

  const angDiff = (a, b) => {
    let d = Math.abs(a - b);
    if (d > 180) d = 360 - d;
    return d;
  };

  let bestBit = 0;
  let bestAng = maxAngleDeg + 1e-6;
  let bestDist = Infinity;

  const consider = (bit, targetYawDeg, distTiles) => {
    const diff = angDiff(yaw, targetYawDeg);
    if (diff > maxAngleDeg) return;
    if (bestBit === 0 || diff + 12 < bestAng || (Math.abs(diff - bestAng) <= 12 && distTiles < bestDist) || (diff < bestAng && distTiles <= bestDist + 1e-6)) {
      bestBit = bit;
      bestAng = diff;
      bestDist = distTiles;
    }
  };

  const checkEnd = (ka) => {
    const bit = DIR_DELTA[ka][0];
    const a = CURVE_EXIT.get(bit);
    if (!a) return;
    const d = segDist2D(tx, tz, a[0], a[1], CURVE_MID, CURVE_MID);
    if (d <= toleranceTiles) {
      const outYaw = normalisedYaw((Math.atan2(a[0] - CURVE_MID, a[1] - CURVE_MID) * 180) / Math.PI);
      consider(bit, outYaw, d);
    }
  };

  const checkQuad = (ka, kb) => {
    const bitA = DIR_DELTA[ka][0];
    const bitB = DIR_DELTA[kb][0];
    const a = CURVE_EXIT.get(bitA);
    const b = CURVE_EXIT.get(bitB);
    if (!a || !b) return;
    const poly = curvePolyline([a[0], a[1], CURVE_MID, CURVE_MID, b[0], b[1]]);
    let bestSeg = -1;
    let bestSegDist = Infinity;
    for (let s = 0; s < CURVE_STEPS; s++) {
      const d = segDist2D(tx, tz, poly[2 * s], poly[2 * s + 1], poly[2 * s + 2], poly[2 * s + 3]);
      if (d < bestSegDist) {
        bestSegDist = d;
        bestSeg = s;
      }
    }
    if (bestSeg >= 0 && bestSegDist <= toleranceTiles) {
      const dx = poly[2 * bestSeg + 2] - poly[2 * bestSeg];
      const dz = poly[2 * bestSeg + 3] - poly[2 * bestSeg + 1];
      if (dx !== 0 || dz !== 0) {
        const fwdYaw = normalisedYaw((Math.atan2(dx, dz) * 180) / Math.PI);
        const revYaw = normalisedYaw(fwdYaw + 180);
        consider(bitB, fwdYaw, bestSegDist);
        consider(bitA, revYaw, bestSegDist);
      }
    }
  };

  if (ks.length === 1) {
    checkEnd(ks[0]);
  } else if (ks.length === 2) {
    checkQuad(ks[0], ks[1]);
  } else if (ks.length > 2) {
    const paired = new Set();
    for (let i = 0; i < ks.length; i++) {
      for (let j = i + 1; j < ks.length; j++) {
        const d = Math.abs(ks[i] - ks[j]);
        const sep = Math.min(d, 8 - d);
        if (sep >= 3) {
          checkQuad(ks[i], ks[j]);
          paired.add(ks[i]);
          paired.add(ks[j]);
        }
      }
    }
    for (const k of ks) if (!paired.has(k)) checkEnd(k);
    if (Math.hypot(tx - CURVE_MID, tz - CURVE_MID) <= JUNCTION_R + 1.5) {
      for (const [bit, dirDeg] of DIR_YAW_DEG) {
        if ((data & bit) !== 0) consider(bit, dirDeg, 0);
      }
    }
  }

  return bestBit;
}

/**
 * Opposite compass edge bit (`N <-> S`, `E <-> W`, `NE <-> SW`, `NW <-> SE`), or `0`.
 * @param {number} bit
 */
export function oppositeDirection(bit) {
  switch (bit) {
    case N: return S;
    case NE: return SW;
    case E: return W;
    case SE: return NW;
    case S: return N;
    case SW: return NE;
    case W: return E;
    case NW: return SE;
    default: return 0;
  }
}

/**
 * Past-Bay inward stem resolver for unpaired `checkEnd` segments (1-bit dead-ends and
 * T-junction stems): returns the stem's edge bit when the player stands on it facing inward
 * toward the pixel center within `maxAngleDeg` (so FollowPaths can walk to `targetPixel(0)`).
 * @param {number} pathsDataPt
 * @param {number} posInMpX
 * @param {number} posInMpZ
 * @param {number} yawDegrees
 * @param {{ toleranceTiles?: number, maxAngleDeg?: number }} [opts]
 */
export function curvedPathInwardStem(
  pathsDataPt,
  posInMpX,
  posInMpZ,
  yawDegrees,
  { toleranceTiles = CURVE_ON_PATH_TILES, maxAngleDeg = 75 } = {},
) {
  const data = pathsDataPt & 0xff;
  if (data === 0) return 0;
  const ks = [];
  for (let k = 0; k < 8; k++) if (data & DIR_DELTA[k][0]) ks.push(k);
  if (ks.length === 2) return 0;

  const ends = [];
  if (ks.length === 1) {
    ends.push(ks[0]);
  } else {
    const paired = new Set();
    for (let i = 0; i < ks.length; i++) {
      for (let j = i + 1; j < ks.length; j++) {
        const d = Math.abs(ks[i] - ks[j]);
        if (Math.min(d, 8 - d) >= 3) {
          paired.add(ks[i]);
          paired.add(ks[j]);
        }
      }
    }
    for (const k of ks) if (!paired.has(k)) ends.push(k);
  }
  if (ends.length === 0) return 0;

  const tx = posInMpX / T_SIZE;
  const tz = posInMpZ / T_SIZE;
  const yaw = normalisedYaw(yawDegrees);
  let bestBit = 0;
  let bestAng = maxAngleDeg + 1e-6;
  let bestDist = Infinity;

  for (const ka of ends) {
    const bit = DIR_DELTA[ka][0];
    const a = CURVE_EXIT.get(bit);
    if (!a) continue;
    const d = segDist2D(tx, tz, a[0], a[1], CURVE_MID, CURVE_MID);
    if (d > toleranceTiles) continue;
    const inYaw = normalisedYaw((Math.atan2(CURVE_MID - a[0], CURVE_MID - a[1]) * 180) / Math.PI);
    let diff = Math.abs(yaw - inYaw);
    if (diff > 180) diff = 360 - diff;
    if (diff > maxAngleDeg) continue;
    if (bestBit === 0 || diff < bestAng || (diff === bestAng && d < bestDist)) {
      bestBit = bit;
      bestAng = diff;
      bestDist = d;
    }
  }
  return bestBit;
}

const RING_ANGULAR_BINS = 36;

/**
 * Extracts an ordered polyline along the painted `townRoadRing` hugging a shaped/round town's
 * outline (`shape` + `paths`, 128x128 tile arrays) in native world coordinates.
 * Returns `{ pts: Array<[number, number]>, closed: boolean }` or `null`.
 * @param {number} originX
 * @param {number} originZ
 * @param {Uint8Array|null|undefined} shape
 * @param {Uint8Array|null|undefined} paths
 */
export function buildShapedTownRing(originX, originZ, shape, paths) {
  const D = CURVE_DIM;
  if (!shape || !paths || shape.length < D * D || paths.length < D * D) return null;
  let sumX = 0;
  let sumY = 0;
  let shapeCount = 0;
  for (let y = 0; y < D; y++) {
    const row = y * D;
    for (let x = 0; x < D; x++) {
      if (shape[row + x]) {
        sumX += x + 0.5;
        sumY += y + 0.5;
        shapeCount++;
      }
    }
  }
  if (shapeCount === 0) return null;
  const cx = sumX / shapeCount;
  const cz = sumY / shapeCount;

  const binSumX = new Float64Array(RING_ANGULAR_BINS);
  const binSumY = new Float64Array(RING_ANGULAR_BINS);
  const binCnt = new Int32Array(RING_ANGULAR_BINS);

  for (let y = 0; y < D; y++) {
    const row = y * D;
    for (let x = 0; x < D; x++) {
      const idx = row + x;
      if (!paths[idx] || shape[idx]) continue;
      // Keep only ring tiles hugging the town's outline (<= 3 tiles outside shape)
      let nearShape = false;
      const y0 = Math.max(0, y - 3);
      const y1 = Math.min(D - 1, y + 3);
      const x0 = Math.max(0, x - 3);
      const x1 = Math.min(D - 1, x + 3);
      for (let ny = y0; ny <= y1 && !nearShape; ny++) {
        const nrow = ny * D;
        for (let nx = x0; nx <= x1; nx++) {
          if (shape[nrow + nx]) {
            nearShape = true;
            break;
          }
        }
      }
      if (!nearShape) continue;
      let ang = Math.atan2(x + 0.5 - cx, y + 0.5 - cz);
      if (ang < 0) ang += Math.PI * 2;
      const b = Math.min(RING_ANGULAR_BINS - 1, Math.floor((ang / (Math.PI * 2)) * RING_ANGULAR_BINS));
      binSumX[b] += x + 0.5;
      binSumY[b] += y + 0.5;
      binCnt[b]++;
    }
  }

  /** @type {Array<[number, number]>} */
  const pts = [];
  let maxGap = 0;
  let curGap = 0;
  let firstPop = -1;
  let lastPop = -1;
  for (let b = 0; b < RING_ANGULAR_BINS; b++) {
    if (binCnt[b] > 0) {
      if (firstPop < 0) firstPop = b;
      lastPop = b;
      if (curGap > maxGap) maxGap = curGap;
      curGap = 0;
      const mx = binSumX[b] / binCnt[b];
      const my = binSumY[b] / binCnt[b];
      pts.push([originX + mx * T_SIZE, originZ + my * T_SIZE]);
    } else if (firstPop >= 0) {
      curGap++;
    }
  }
  if (pts.length < 4) return null;
  const wrapGap = firstPop + (RING_ANGULAR_BINS - 1 - lastPop);
  if (wrapGap > maxGap) maxGap = wrapGap;
  return { pts, closed: maxGap <= 4 };
}

/**
 * Tests whether `(worldX, worldZ)` stands on a shaped town's circular/organic ring road
 * (outside `shape` and within `toleranceTiles` of `ring.pts`).
 * @param {{ pts: Array<[number, number]>, closed: boolean }|null} ring
 * @param {number} worldX
 * @param {number} worldZ
 * @param {Uint8Array|null|undefined} shape
 * @param {number} originX
 * @param {number} originZ
 * @param {number} [toleranceTiles]
 */
export function playerOnShapedTownRing(
  ring,
  worldX,
  worldZ,
  shape,
  originX,
  originZ,
  toleranceTiles = CURVE_ON_PATH_TILES,
) {
  if (!ring?.pts?.length || ring.pts.length < 2) return null;
  const tx = Math.floor((worldX - originX) / T_SIZE);
  const tz = Math.floor((worldZ - originZ) / T_SIZE);
  if (shape && tx >= 0 && tx < CURVE_DIM && tz >= 0 && tz < CURVE_DIM && shape[tz * CURVE_DIM + tx]) {
    return null;
  }
  const tol = toleranceTiles * T_SIZE;
  const pts = ring.pts;
  const segCount = ring.closed ? pts.length : pts.length - 1;
  let bestSeg = -1;
  let bestDist = Infinity;
  for (let i = 0; i < segCount; i++) {
    const a = pts[i];
    const b = pts[(i + 1) % pts.length];
    const d = segDist2D(worldX, worldZ, a[0], a[1], b[0], b[1]);
    if (d < bestDist) {
      bestDist = d;
      bestSeg = i;
    }
  }
  if (bestSeg < 0 || bestDist > tol) return null;
  return { seg: bestSeg, dist: bestDist };
}

/** The same, from a WORLD position and the map pixel it stands in -
 *  the shape the mod's caller has (:579-581). Past the Bay, roads are VOYAGER2 curves. */
export function playerOnPathAt(pathsDataPt, worldX, worldZ, mapPixelX, mapPixelY) {
  const origin = mapPixelWorldOrigin(mapPixelX, mapPixelY);
  const lx = worldX - origin.x;
  const lz = worldZ - origin.z;
  return inBay(mapPixelX, mapPixelY)
    ? playerOnPath(pathsDataPt, lx, lz)
    : playerOnCurvedPath(pathsDataPt, lx, lz);
}

/** TravelOptionsMod.cs:1025-1050, SelectNextPath's junction arm. At a
 *  pixel with exactly two edges the mod carries straight on: keep the
 *  edge the player is already facing, and when the facing matches
 *  neither, take the OTHER edge - `pathsDataPt ^ fromDirection` - and,
 *  where that leaves more than one bit (the from-direction was not one
 *  of the two), walk the from-direction around the compass until it is.
 *
 *  The walk is the mod's own, quirks included: the shift is by the
 *  SEARCH COUNTER rather than by one (`fromDirection >> sc`), so it
 *  skips, and the wrap is to 128 going clockwise and 1 going anti-,
 *  and `clockwise` flips every step because it is `sc % 2 == 0`. Nine
 *  tries, then whatever it holds. It is "should work 99% of the time"
 *  in the mod's own comment (:1036) and it is carried as written: a
 *  cleverer search would take a different turn at some junction
 *  somewhere, and that is the mod's turn to take.
 *
 *  Returns the mask the mod would hold at :1053, RAW - not narrowed to
 *  a single bit when the search gave up. That matters: the mod uses it
 *  TWICE, once for `road = (roadDataPt & playerDirection) != 0` and
 *  once for GetTargetPixel, and a two-bit leftover can still say "this
 *  is a road" while GetTargetPixel's `default` arm holds the pixel. */
export function nextPathDirection(pathsDataPt, playerDirection, fromDirection) {
  const data = pathsDataPt & 0xff;
  let dir = data & playerDirection;
  if (dir !== 0) return dir;
  let from = fromDirection & 0xff;
  let sc = 1;
  let clockwise = sc % 2 === 0;
  dir = (data ^ from) & 0xff;
  while (countSetBits(dir) !== 1 && sc < 9) {
    from = (clockwise ? from >> sc : from << sc) & 0xff;
    if (from === 0) from = clockwise ? 128 : 1;
    sc++;
    clockwise = sc % 2 === 0;
    dir = (data ^ from) & 0xff;
  }
  return dir;
}
