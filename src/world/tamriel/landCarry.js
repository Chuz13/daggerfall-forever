// @ts-check
// Carrying a save onto today's land past the Bay. The Bay's own map never changes, but the land past it did:
// Daggerfall's traced map became the lore land, so a pixel past the Bay names other ground now. A save made on an
// older land is moved once, when it loads, before the character reads it. The records that hold a pixel past the Bay
// let it go. A player who stood past the Bay wakes in a town: the place the save names, where it still stands, else
// the town nearest the spot the save stood on, carried onto the lore land. Pure.
import { BAY_W, BAY_H, inBay } from './tamrielFrame.js';
import { inEther } from '../ethericSea.js';
import { isArenaPlaceId } from '../arenaLane.js';
import { isCapitalPlaceId } from '../capitalLane.js';
import { DRAGON_WHERE } from '../../systems/dragon/dragonKeep.js';
import { HCC_VENDOR, WAGON_MODE, HORSE_MODE } from '../../systems/horse/horseCartLaw.js';
import { HULL_NAMES } from '../../systems/comeSailAway/comeSailAwayHulls.js';
import { FLEET_SAVE_VENDOR, FLEET_MAX, newFleetSaveData } from '../../systems/fleet.js';
import { LAND_LAW, landOfStamp } from './landLaw.js';
import { pixelMadeId } from '../../net/landWitnessLaw.js';

/** Come Sail Away's record in a save's mod data: its placed boats and the holds kept under their numbers. */
export const CSA_RECORD = 'come-sail-away';

/** Each city both maps hold: its Bay pixel on DFF's pre-Wave-3 map (x, y), then on the lore land (x, y). */
export const PICTURE_CITIES = Object.freeze([
  [451, -244, 611, -227], [1032, -206, 907, -185], [1088, -450, 983, -204], [563, -112, 505, -95],
  [1088, 113, 842, -15], [76, 900, 310, 693], [1463, 638, 1297, 226], [1238, 338, 1051, 134],
  [1126, 488, 842, 540], [638, 1144, 624, 705], [507, 910, 497, 639], [1017, 1082, 820, 780],
  [1688, -487, 1307, -239], [2682, -206, 1790, -34], [2138, -150, 1392, 118], [2701, 188, 1884, 253],
  [2476, -562, 1618, -169], [1463, -75, 1210, -65], [2063, 263, 1354, 225], [2063, -562, 1475, -165],
  [1801, -300, 1389, -146], [3826, 750, 2433, 793], [3001, -206, 1916, -20], [4435, 394, 2969, 449],
  [3526, 329, 2356, 433], [4388, 900, 2731, 1009], [3376, 19, 2308, 145], [3582, 356, 2401, 423],
  [2344, 881, 1584, 793], [1182, 1163, 794, 1113], [1463, 1088, 1021, 1001], [1876, 994, 1218, 962],
  [1894, 694, 1272, 668], [2326, 488, 1592, 480], [2888, 713, 1838, 659], [2513, 1275, 1691, 1106],
  [2701, 1816, 1764, 1469], [3601, 1800, 2321, 1413], [3488, 1163, 2278, 1042], [3151, 1538, 1910, 1466],
  [3526, 2119, 2270, 1767], [3787, 2347, 2391, 1875], [3106, 2399, 1938, 1814], [4087, 1873, 2552, 1662],
  [3994, 1294, 2601, 1085], [2063, 2175, 1368, 1738], [2476, 2175, 1637, 1779], [2101, 1538, 1450, 1205],
  [1951, 1481, 1314, 1169], [2588, 1538, 1627, 1242], [2326, 1650, 1453, 1336], [2251, 1875, 1501, 1556],
  [1351, 1838, 967, 1186], [1576, 1838, 1165, 1673], [1463, 1594, 1004, 1260], [1679, 2193, 1258, 1803],
  [826, 2025, 640, 1599], [1238, 2325, 1065, 1787], [1688, 1500, 1236, 1056], [-149, 1913, -122, 1788],
  [188, 1613, 35, 1507], [806, 2294, 249, 1915], [-187, 1538, -181, 1639], [544, 1669, 187, 1652],
  [226, 2363, 32, 1908], [413, 1275, 291, 1266], [872, 1782, 481, 1473],
].map((row) => Object.freeze(row)));

/** Points on the Bay's edge, which both lands share, so a spot beside the Bay barely moves. */
const BAY_EDGE = (() => {
  const out = [];
  for (let x = 0; x <= BAY_W; x += 50) out.push([x, 0], [x, BAY_H]);   // BAY-OWN: the Bay's own edge
  for (let y = 50; y < BAY_H; y += 50) out.push([0, y], [BAY_W, y]);   // BAY-OWN: the Bay's own edge
  return out;
})();

/** Native world units across a map pixel. */
const NATIVE_PIXEL = 32768;

/** Whether a pixel lies past the Bay on Tamriel's map: neither the Bay's own nor an isle's past the Veil. */
export const pastBay = (/** @type {number} */ x, /** @type {number} */ y) => !inBay(x, y) && !inEther(x, y);

/**
 * A pixel of Daggerfall's traced map on the lore land. The Bay's own pixels stand still. A pixel past the Bay moves as
 * the cities near it moved between the two maps (each city weighted by one over its distance cubed), and the
 * Bay's edge holds still. @param {number} x @param {number} y @returns {{ x: number, y: number }}
 */
export function carriedPixel(x, y) {
  if (inBay(x, y)) return { x, y };
  let dx = 0, dy = 0, sum = 0;
  for (const [ox, oy, nx, ny] of PICTURE_CITIES) {
    const w = 1 / Math.max(1, Math.hypot(x - ox, y - oy) ** 3);
    dx += w * (nx - ox);
    dy += w * (ny - oy);
    sum += w;
  }
  for (const [bx, by] of BAY_EDGE) sum += 1 / Math.max(1, Math.hypot(x - bx, y - by) ** 3);
  return { x: Math.round(x + dx / sum), y: Math.round(y + dy / sum) };
}

/** Whether a map id names a place that keeps its id when the land changes: an Arena or lore place, or a capital's.
 *  The countryside's, the lairs' and the spawned dungeons' ids are made from their pixel. @param {unknown} id */
export const placeIdKept = (id) => Number.isSafeInteger(id) && (isArenaPlaceId(id) || isCapitalPlaceId(id));

/** Whether a quest's site stood on ground a new land moves: a countryside place or a lair, whose id is its pixel's.
 *  @param {any} site a Place's site details */
export const siteOnMovedGround = (site) => pixelMadeId(site?.mapId);

/** The id a save keeps for the place on the player's pixel, where it keeps its id: none for any other.
 *  @param {any} loc a location of the world's index @returns {number | undefined} */
export function placeOfSave(loc) {
  const id = loc?.mapTableData?.mapId;
  return placeIdKept(id) ? id >>> 0 : undefined;
}

const pixelOk = (/** @type {any} */ p) => !!p && Number.isInteger(p.x) && Number.isInteger(p.y);
const nativePixel = (/** @type {number} */ nx, /** @type {number} */ nz) => ({
  x: Math.floor(nx / NATIVE_PIXEL),
  y: BAY_H - 1 - Math.floor(nz / NATIVE_PIXEL),
});

/** Where a save stands: its pixel and the id of the place it names, or null for a save with no place on the map.
 *  @param {any} snap @returns {{ x: number, y: number, mapId: unknown } | null} */
export function saveStanding(snap) {
  const key = String(snap?.locationKey ?? '');
  if (key === 'world' && pixelOk(snap.world?.pixel))
    return { x: snap.world.pixel.x, y: snap.world.pixel.y, mapId: snap.interior?.mapId ?? snap.world.place };
  if (key.startsWith('dungeon:') && pixelOk(snap.dungeon?.pixel))
    return { x: snap.dungeon.pixel.x, y: snap.dungeon.pixel.y, mapId: snap.dungeon.mapId ?? Number(key.slice(8)) };
  return null;
}

/** The records of a save that hold a pixel past the Bay, let go: the Recall mark and the ship's boarding spot cleared,
 *  a waiting dragon away until called, a wagon or horse left past the Bay at the stable, a boat there laid up, and the
 *  towns past the Bay that the scene cache kept forgotten. The Portal Book's spots are not let go: each follows its
 *  town when the book opens (portalBook.js portalBookOnLand).
 *  @param {any} snap */
function letGoPastBay(snap) {
  const past = (/** @type {any} */ p) => pixelOk(p) && pastBay(p.x, p.y);
  if (past(snap.anchorPosition?.pixel)) snap.anchorPosition = null;
  if (past(snap.boardShipPosition?.mapPixel)) snap.boardShipPosition = null;
  const keep = snap.dragonKeep;
  if (keep?.where === DRAGON_WHERE.Waiting && past(nativePixel(keep.nx, keep.nz))) snap.dragonKeep = { ...keep, where: DRAGON_WHERE.Away };
  const scenes = snap.sceneCache?.scenes;
  if (Array.isArray(scenes)) {
    const kept = new Set(snap.sceneCache.permanentScenes ?? []);
    snap.sceneCache.scenes = scenes.filter((s) => {
      const m = /^DaggerfallWorld \[mapX=(-?\d+), mapY=(-?\d+)\]$/.exec(s?.sceneName ?? '');
      return !m || kept.has(s.sceneName) || !pastBay(Number(m[1]), Number(m[2]));
    });
  }
  const cart = snap.modData?.[HCC_VENDOR];
  if (cart && typeof cart === 'object') snap.modData[HCC_VENDOR] = wagonStabled(cart, past);
  if (snap.modData && typeof snap.modData === 'object') boatsLaidUp(snap.modData, past);
  // DFF: clear ephemeral outer-Bay mini-dungeons on land change so they respawn cleanly on new terrain.
  const md = snap.modData?.miniDungeons;
  if (md && typeof md === 'object' && Array.isArray(md.active)) {
    md.active = md.active.filter((s) => !(s && Number.isInteger(s.px) && Number.isInteger(s.py) && past({ x: s.px, y: s.py })));
  }
}

const shipNumberOk = (/** @type {unknown} */ uid) => Number.isSafeInteger(uid) && /** @type {number} */ (uid) > 0;
const hullOk = (/** @type {unknown} */ hull) => Number.isInteger(hull) && /** @type {number} */ (hull) >= 0 && /** @type {number} */ (hull) < HULL_NAMES.length;

/**
 * Each boat of the player's that stands past the Bay, laid up as the Fleet page's "send away" lays one up: her hold
 * kept under her number, her title in the Fleet's book, no port named, and she is gone from the water. Summon stands
 * her at a port. A booked passage's ship, a boat with no number, and one the Fleet's restore would not keep (a hull it
 * does not know, or no room left in the ledger) stay where they are. The helm's index follows the boats that stay.
 * @param {any} modData @param {(p: any) => boolean} past
 */
function boatsLaidUp(modData, past) {
  const csa = modData[CSA_RECORD];
  if (!csa || typeof csa !== 'object' || !Array.isArray(csa.placedBoats)) return;
  const held = modData[FLEET_SAVE_VENDOR];
  const fleet = held && typeof held === 'object' ? held : newFleetSaveData();
  if (!Array.isArray(fleet.ships)) fleet.ships = [];
  const helm = Number.isInteger(csa.currentBoat) ? csa.placedBoats[csa.currentBoat] : undefined;
  const kept = [];
  for (const boat of csa.placedBoats) {
    const at = boat?.MapPixel;
    const away = !!at && past({ x: at.X, y: at.Y }) && !boat.Charter && shipNumberOk(boat.UID) && titled(fleet.ships, boat);
    if (!away) {
      kept.push(boat);
      continue;
    }
    if (Array.isArray(boat.Items) && boat.Items.length > 0) {
      const holds = csa.packedCargoes && typeof csa.packedCargoes === 'object' ? csa.packedCargoes : (csa.packedCargoes = {});
      const key = String(boat.UID);
      holds[key] = [...(Array.isArray(holds[key]) ? holds[key] : []), ...boat.Items];
    }
  }
  if (kept.length === csa.placedBoats.length) return;
  csa.placedBoats = kept;
  if (helm !== undefined) csa.currentBoat = kept.indexOf(helm);
  modData[FLEET_SAVE_VENDOR] = fleet;
}

/** A boat's record in the Fleet's ledger, made where she has none, with her title in the book and no port named.
 *  Answers false, and changes nothing, where the Fleet's restore would drop her record. @param {any[]} ships @param {any} boat */
function titled(ships, boat) {
  const rec = ships.find((s) => s?.uid === boat.UID);
  const kept = rec ? hullOk(rec.hull) && ships.indexOf(rec) < FLEET_MAX : ships.length < FLEET_MAX;
  if (!hullOk(boat.Hull) || !kept) return false;
  if (rec) {
    if (rec.hull === boat.Hull && Number.isInteger(boat.Variant)) rec.variant = boat.Variant;
    Object.assign(rec, { title: true, port: null });
  } else {
    const variant = Number.isInteger(boat.Variant) ? boat.Variant : 0;
    const value = Number.isFinite(boat.Value) ? { value: boat.Value } : {};
    ships.push({ uid: boat.UID, hull: boat.Hull, variant, ...value, name: '', upgrades: {}, credit: null, port: null, title: true });
  }
  return true;
}

/** A wagon or horse record whose wagon or loose horse stands past the Bay, as if sent to the stable.
 *  @param {any} d @param {(p: any) => boolean} past */
function wagonStabled(d, past) {
  const out = { ...d };
  if (d.Mode === WAGON_MODE.Deployed && past(nativePixel(d.WorldX, d.WorldZ))) {
    Object.assign(out, { Mode: WAGON_MODE.WithPlayer, WorldX: 0, WorldZ: 0, HeadingX: 0, HeadingZ: 1, WagonStabled: true });
    if (d.HorseMode === HORSE_MODE.HitchedToWagon) Object.assign(out, { HorseMode: HORSE_MODE.WithPlayer, HorseStabled: true });
  }
  if (d.HorseMode === HORSE_MODE.LooseStationary && past(nativePixel(d.HorseWorldX, d.HorseWorldZ)))
    Object.assign(out, { HorseMode: HORSE_MODE.WithPlayer, HorseWorldX: 0, HorseWorldZ: 0, HorseStabled: true });
  return out;
}

/** Whether a save was made on an older land past the Bay than today's. A save with no stamp was made on Daggerfall's
 *  traced map. @param {any} snap */
export const madeOnOlderLand = (snap) => !!snap && typeof snap === 'object' && landOfStamp(snap.land) !== LAND_LAW;

/**
 * A save made on an older land, carried onto today's: stamped with LAND_LAW and its records past the Bay let go. It runs
 * on the save itself, before the character reads it, so the character never holds a record the land moved. Answers the
 * carry, `{ stood }`: where the save stood past the Bay, or null where it stood in the Bay or nowhere. Answers null for a
 * save of today's land, which is left as it is.
 * @param {any} snap
 * @returns {{ stood: { x: number, y: number, mapId: unknown } | null } | null}
 */
export function carryPastLand(snap) {
  if (!madeOnOlderLand(snap)) return null;
  snap.land = LAND_LAW;
  letGoPastBay(snap);
  const stood = saveStanding(snap);
  return { stood: stood && pastBay(stood.x, stood.y) ? stood : null };
}

/**
 * The town a carried save's player wakes in: the place the save names, where it keeps its id and still stands, else the
 * town nearest the spot the save stood on, carried onto the lore land. Answers null where the player stays put: no
 * carry, a save that stood in the Bay, or no town found.
 * @param {{ stood: { x: number, y: number, mapId: unknown } | null } | null} carry carryPastLand's answer
 * @param {{ placeAt: (id: number) => ({ x: number, y: number, name?: string } | null), townNear: (p: { x: number, y: number }) => ({ x: number, y: number, name?: string } | null) }} find
 * @returns {{ x: number, y: number, name: string } | null}
 */
export function carriedTown(carry, { placeAt, townNear }) {
  const stood = carry?.stood;
  if (!stood) return null;
  const own = placeIdKept(stood.mapId) ? placeAt(/** @type {number} */ (stood.mapId)) : null;
  const town = own ?? townNear(carriedPixel(stood.x, stood.y));
  return town && Number.isInteger(town.x) && Number.isInteger(town.y) ? { x: town.x, y: town.y, name: town.name ?? '' } : null;
}
