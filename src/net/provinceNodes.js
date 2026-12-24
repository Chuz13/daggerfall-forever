// @ts-check
// Each province's ground (theatres 1..8, by region; Cyrodiil is rich in every kind): its climate and richness
// multipliers. Rare materials live in net/regionalNodes.js (Wave 6B, adapted from upstream #1866).
// Pure: tables in, answers out. Both ends read it through nodeLaw.js.
import { CLIMATES, CYRODIIL_REGION, regionOfTheatre } from '../formats/mapsTables.js';

/** A node kind a province can be rich in (nodeLaw.js NODE_COUNTS' four). */
export const RICH_KINDS = Object.freeze(['tree', 'herb', 'vein', 'boulder']);

/** @typedef {{ climate: number, rich: Readonly<Record<string, number>> }} ProvinceGround */
/** @returns {ProvinceGround} */
const ground = (climate, rich) => Object.freeze({ climate, rich: Object.freeze(rich) });
/** Each province's ground but Cyrodiil's (theatres 1..8, by region): its climate (world/tamriel/tamrielGeography.js
 *  PROVINCES' - pinned), and the kinds it is rich in with how many times its climate's count of each. */
export const PROVINCE_GROUND = Object.freeze({
  [regionOfTheatre(1)]: ground(CLIMATES.Woodlands, { tree: 3, herb: 2 }), // High Rock: the Breton woods
  [regionOfTheatre(2)]: ground(CLIMATES.Desert, { vein: 3, boulder: 2 }), // Hammerfell: the Alik'r's ore, the Dwemer's ruins
  [regionOfTheatre(3)]: ground(CLIMATES.Mountain, { vein: 3, boulder: 2 }), // Skyrim: the mountains' mines
  [regionOfTheatre(4)]: ground(CLIMATES.MountainWoods, { vein: 2, herb: 2 }), // Morrowind: Red Mountain's ore
  [regionOfTheatre(5)]: ground(CLIMATES.Subtropical, { herb: 3, tree: 2 }), // Sumurset Isle
  [regionOfTheatre(6)]: ground(CLIMATES.Rainforest, { tree: 4 }), // Valenwood: the forests - the jungle's forty-eight
  [regionOfTheatre(7)]: ground(CLIMATES.Desert2, { herb: 3, vein: 2 }), // Elsweyr
  [regionOfTheatre(8)]: ground(CLIMATES.Swamp, { herb: 4, tree: 2 }), // Black Marsh: the Hist's swamp
});
const PROVINCES = Object.values(PROVINCE_GROUND);
/** Cyrodiil's own climate (the Imperial Province's - tamrielGeography.js, pinned). */
export const CYRODIIL_CLIMATE = CLIMATES.Woodlands;

/** How many times its climate's count of `kind` a pixel of `region` stands: a province's richness; Cyrodiil's
 *  the richest any province has; 1 for a kind a province is not rich in, and for every Bay region. */
export function richness(region, kind) {
  if (region === CYRODIIL_REGION) return Math.max(1, ...PROVINCES.map((p) => p.rich[kind] ?? 1));
  return PROVINCE_GROUND[region]?.rich[kind] ?? 1;
}
