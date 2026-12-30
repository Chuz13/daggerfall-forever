// @ts-check
// Spawn integration for Morrowind Bestiary:
//   1. Non-destructive post-modifier on encounterTableDoor (dungeons 0..18, Bay wilderness, Tamriel biomes 100+).
//   2. Procedural Mini-Dungeon minion & elite-leader additions.

import { DUNGEON_TYPES as D } from '../../formats/mapsFile.js';
import { BIOMES } from '../../world/tamriel/tamrielBiomes.js';
import { MW_BESTIARY_BY_ID, MW_BESTIARY_IDS as M, mwBestiaryOn } from './mwBestiaryData.js';

const BIOME_TABLE_BASE = 100;

/**
 * Deterministic level-matched slot injection into a 20-slot encounter table.
 * Replaces at most ~25% of slots near each creature's level so classic/DEX mobs stay dominant.
 */
function injectCreatures(table, additions, seed) {
  if (!additions.length) return null;
  const out = table.slice();
  const taken = new Set();
  for (let i = 0; i < additions.length; i++) {
    const entry = additions[i];
    const id = typeof entry === 'number' ? entry : entry.id;
    const forcedSlot = typeof entry === 'number' ? null : entry.slot;
    if (forcedSlot != null) {
      if (!taken.has(forcedSlot) && forcedSlot >= 0 && forcedSlot < out.length) {
        out[forcedSlot] = id;
        taken.add(forcedSlot);
      }
      continue;
    }
    const lv = MW_BESTIARY_BY_ID.get(id)?.basics.level ?? 8;
    const target = Math.max(1, Math.min(18, lv - 1));
    let chosen = -1;
    const dir = ((seed + i) & 1) === 0 ? 1 : -1;
    for (let d = 0; d <= 3; d++) {
      for (const sgn of d === 0 ? [0] : [dir, -dir]) {
        const s = target + d * sgn;
        if (s >= 1 && s <= 18 && !taken.has(s)) {
          chosen = s;
          break;
        }
      }
      if (chosen >= 0) break;
    }
    if (chosen >= 0) {
      out[chosen] = id;
      taken.add(chosen);
    }
  }
  return out;
}

/** Dungeon encounter table additions (indices 0..18). Table 19 (Underwater) is untouched. */
function dungeonAdditions(index) {
  switch (index) {
    case D.Crypt:
    case D.Cemetery:
      return [M.Bonewolf, M.DwarvenSpectre, M.Bonelord, M.DraugrLord];
    case D.VampireHaunt:
      return [M.Bonewolf, M.Bonelord, M.DraugrLord];
    case D.OrcStronghold:
      return [M.WildDurzog, M.GoblinOfficer, M.WarDurzog, M.GoblinWarchief];
    case D.HumanStronghold:
      return [M.WildDurzog, M.WarDurzog];
    case D.Prison:
      return [M.Bonewolf, M.DwarvenSpectre, M.Bonelord];
    case D.DesecratedTemple:
    case D.Coven:
      return [M.Clannfear, M.Bonelord, M.Hunger, M.GoldenSaint];
    case D.Mine:
      return [M.CenturionSpider, M.DwarvenSpectre, M.GoblinOfficer, M.VerminousFabricant];
    case D.NaturalCave:
    case D.HarpyNest:
      return [M.PlagueWolf, M.WildDurzog, M.PlagueBear, M.Riekling];
    case D.Laboratory:
      return [
        M.CenturionSpider,
        M.DwarvenSpectre,
        M.VerminousFabricant,
        M.Clannfear,
        M.HulkingFabricant,
        { id: M.Imperfect, slot: 19 },
      ];
    case D.RuinedCastle:
      return [M.CenturionSpider, M.Bonewolf, M.DwarvenSpectre, M.Bonelord, M.DraugrLord];
    case D.SpiderNest:
      return [M.CenturionSpider, M.PlagueWolf, M.Shalk];
    case D.GiantStronghold:
      return [M.Riekling, M.SnowBear, M.WarDurzog, M.Udyrfrykte];
    case D.DragonsDen:
      return [M.Clannfear, M.Hunger, M.GoldenSaint];
    case D.BarbarianStronghold:
      return [M.PlagueWolf, M.SnowBear, M.WildDurzog, M.WarDurzog, M.Udyrfrykte];
    case D.VolcanicCaves:
      return [M.Shalk, M.CorprusStalker, M.AshZombie, M.Clannfear, M.AshGhoul, M.Hunger, M.AscendedSleeper];
    case D.ScorpionNest:
      return [M.Kagouti, M.Shalk];
    default:
      return [];
  }
}

/** Bay wilderness climate additions (indices 20..37). City-Night tables (20,23,26,29,32,35) are untouched. */
function bayClimateAdditions(index) {
  switch (index) {
    case 21: // Desert Day
      return [M.Kagouti, M.Shalk];
    case 22: // Desert Night
      return [M.Kagouti, M.Shalk, M.Clannfear, M.Hunger];
    case 24: // Mountain Day
      return [M.PlagueWolf, M.Riekling, M.SnowBear, M.GoblinOfficer];
    case 25: // Mountain Night
      return [M.PlagueWolf, M.Riekling, M.Bonewolf, M.SnowBear, M.DraugrLord, M.Udyrfrykte];
    case 27: // Rainforest Day
      return [M.PlagueWolf, M.WildDurzog, M.PlagueBear, M.Kagouti];
    case 28: // Rainforest Night
      return [M.PlagueWolf, M.WildDurzog, M.WarDurzog, M.Clannfear, M.Hunger];
    case 30: // Subtropical Day
      return [M.Kagouti, M.Shalk, M.WildDurzog];
    case 31: // Subtropical Night
      return [M.Kagouti, M.Shalk, M.Clannfear, M.Bonelord];
    case 33: // Swamp / MountainWoods / Woodlands Day
      return [M.PlagueWolf, M.WildDurzog, M.PlagueBear, M.GoblinOfficer, M.WarDurzog];
    case 34: // Swamp / MountainWoods / Woodlands Night
      return [M.PlagueWolf, M.Bonewolf, M.WildDurzog, M.PlagueBear, M.GoblinOfficer, M.Bonelord];
    case 36: // HauntedWoodlands Day
      return [M.PlagueWolf, M.Bonewolf, M.PlagueBear, M.DwarvenSpectre];
    case 37: // HauntedWoodlands Night
      return [M.Bonewolf, M.DwarvenSpectre, M.Bonelord, M.DraugrLord, M.Hunger];
    default:
      return [];
  }
}

/** Tamriel-wide biome table additions (indices >= 100: [townNight, wildDay, wildNight]). */
function tamrielBiomeAdditions(index) {
  const rel = index - BIOME_TABLE_BASE;
  const bi = Math.floor(rel / 3);
  const band = rel % 3;
  const biome = BIOMES[bi];
  if (!biome || band === 0) return []; // Town-night tables untouched
  const isNight = band === 2;
  if (biome.province === 'Morrowind') {
    if (biome.key === 'morrowindRedMountain' || biome.key === 'morrowindAshlands') {
      return isNight
        ? [M.CorprusStalker, M.AshZombie, M.Clannfear, M.Bonelord, M.AshGhoul, M.Hunger, M.AscendedSleeper]
        : [M.Kagouti, M.Shalk, M.CorprusStalker, M.AshZombie, M.Clannfear, M.VerminousFabricant];
    }
    return isNight
      ? [M.Kagouti, M.Clannfear, M.Bonelord, M.AshGhoul, M.Hunger, M.GoldenSaint]
      : [M.Kagouti, M.Shalk, M.WildDurzog, M.Clannfear, M.VerminousFabricant, M.HulkingFabricant];
  }
  if (biome.province === 'Skyrim') {
    return isNight
      ? [M.PlagueWolf, M.Riekling, M.Bonewolf, M.DraugrLord, M.Udyrfrykte]
      : [M.PlagueWolf, M.Riekling, M.SnowBear, M.Udyrfrykte];
  }
  if (biome.climate === 224 || biome.climate === 225) {
    return isNight ? [M.Kagouti, M.Shalk, M.Clannfear, M.Bonelord, M.Hunger] : [M.Kagouti, M.Shalk, M.Clannfear];
  }
  if (biome.climate === 226 || biome.climate === 230) {
    return isNight
      ? [M.PlagueWolf, M.Bonewolf, M.GoblinOfficer, M.DraugrLord, M.Udyrfrykte]
      : [M.PlagueWolf, M.WildDurzog, M.SnowBear, M.GoblinOfficer, M.GoblinWarchief];
  }
  return isNight
    ? [M.PlagueWolf, M.Bonewolf, M.WildDurzog, M.Clannfear, M.Bonelord]
    : [M.PlagueWolf, M.WildDurzog, M.PlagueBear, M.GoblinOfficer, M.WarDurzog];
}

/** Post-modifier registered on encounterTableDoor.js. */
export function mwBestiaryEncounterModifier(table, index) {
  if (!mwBestiaryOn()) return null;
  if (!Array.isArray(table) || table.length !== 20) return null;
  if (index === 19) return null; // Underwater table untouched
  let adds = [];
  if (index >= 0 && index <= 18) adds = dungeonAdditions(index);
  else if (index >= 20 && index <= 37) adds = bayClimateAdditions(index);
  else if (index >= BIOME_TABLE_BASE) adds = tamrielBiomeAdditions(index);
  return injectCreatures(table, adds, index);
}

const mdEntry = (id, minLevel, weight, extra = {}) => ({
  mobileType: id,
  name: MW_BESTIARY_BY_ID.get(id)?.name ?? String(id),
  minLevel,
  weight,
  ...extra,
});

/** Extra candidates injected into Procedural Mini-Dungeon encounter pools when mwBestiaryOn() is true.
 *  @param {string | null} groupId
 *  @param {string} climateName
 *  @param {number} [playerLevel=1]
 *  @returns {Array<{ mobileType: number, name: string, minLevel: number, weight: number, isLeader?: boolean }>} */
export function mwBestiaryMiniDungeonExtras(groupId, climateName, playerLevel = 1) {
  if (!mwBestiaryOn()) return [];
  const id = String(groupId || '').toLowerCase();
  const cold = climateName === 'Mountain';
  const desert = climateName === 'Desert';
  const lvl = Math.max(1, Number(playerLevel) || 1);

  if (id.includes('orc') || id.includes('goblin') || id.includes('bandit') || id.includes('raider') || id.includes('deserter')) {
    return [
      mdEntry(M.WildDurzog, 4, 1.5),
      mdEntry(M.WarDurzog, 9, 1.1),
      mdEntry(M.GoblinOfficer, 8, 1.4, { isLeader: true }),
      mdEntry(M.GoblinWarchief, 12, 1.2, { isLeader: true }),
    ];
  }
  if (id.includes('undead') || id.includes('crypt') || id.includes('chapel') || id.includes('horror') || id.includes('draugr') || id.includes('ancestral') || id.includes('dunmer')) {
    return [
      mdEntry(M.Bonewolf, 5, 1.6),
      mdEntry(M.DwarvenSpectre, 7, 1.3),
      mdEntry(M.Bonelord, 10, 1.3, { isLeader: true }),
      mdEntry(M.DraugrLord, 13, 1.1, { isLeader: true }),
      mdEntry(M.Imperfect, 20, 0.7, { isLeader: true }),
      ...(lvl >= 12 ? [mdEntry(M.AshGhoul, 12, 0.9)] : []),
    ];
  }
  if (id.includes('cult') || id.includes('coven') || id.includes('shrine')) {
    return [
      mdEntry(M.Clannfear, 8, 1.5),
      mdEntry(M.CorprusStalker, 5, 1.2),
      mdEntry(M.Hunger, 12, 1.2),
      mdEntry(M.GoldenSaint, 16, 1.0, { isLeader: true }),
      mdEntry(M.AscendedSleeper, 16, 0.9, { isLeader: true }),
      mdEntry(M.HircineGuile, 19, 0.7, { isLeader: true }),
    ];
  }
  if (id.includes('dwemer') || id.includes('construct')) {
    return [
      mdEntry(M.CenturionSpider, 3, 1.5),
      mdEntry(M.DwarvenSpectre, 7, 1.4),
      mdEntry(M.Imperfect, 18, 0.7, { isLeader: true }),
    ];
  }
  if (id.includes('beast') || id.includes('vermin') || id.includes('spirit')) {
    return [
      mdEntry(M.PlagueWolf, 3, 1.6),
      mdEntry(M.WildDurzog, 5, 1.3),
      mdEntry(cold ? M.SnowBear : M.PlagueBear, 6, 1.3),
      ...(cold ? [mdEntry(M.Riekling, 4, 1.3), mdEntry(M.Udyrfrykte, 14, 0.9, { isLeader: true })] : []),
      ...(desert ? [mdEntry(M.Kagouti, 3, 1.4), mdEntry(M.Shalk, 4, 1.3)] : []),
      mdEntry(M.CenturionSpider, 3, 1.0),
      mdEntry(M.HircineSpeed, 18, 0.6, { isLeader: true }),
      mdEntry(M.HircineStrength, 18, 0.6, { isLeader: true }),
    ];
  }
  return [];
}
