// @ts-check
// ═══════════════════════════════════════════════════════════════════════════════
// REGIONAL RISK HOTSPOTS — DATA & TUNING TABLES (Wave 4C)
//
// 30 permanent lore hotspots spanning both the Iliac Bay and all 9 outer
// Tamriel provinces (71-region parity), plus Biome Colossus mappings (with
// automatic vanilla fallback when Morrowind Bestiary is toggled off) and
// tunable strength / density / rotation tables.
// ═══════════════════════════════════════════════════════════════════════════════

import { MOBILE_TYPES } from '../characters/mobile/mobileTypes.js';
import { MW_BESTIARY_IDS } from './mwBestiary/mwBestiaryData.js';

/** Map-pixel width/height of a local dynamic-hotspot sector (~40x40). */
export const HOTSPOT_SECTOR_PX = 40;

/** Allowed peacetime dynamic hotspot rotation periods (in-game days). */
export const HOTSPOT_ROTATION_OPTIONS = Object.freeze([3, 7, 14, 30, 90]);

/** Respawn cooldown after defeating a Biome Colossus (7 in-game days). */
export const HOTSPOT_COLOSSUS_RESPAWN_MIN = 7 * 1440;

/** Minimum spacing (map pixels) between dynamic hotspots in the same neighborhood. */
export const HOTSPOT_DYNAMIC_SPACING_PX = 6;

/** Minimum buffer (map pixels) away from any town / settlement / place. */
export const HOTSPOT_TOWN_BUFFER_PX = 3;

/** Maximum dynamic hotspot keys retained in save data (keeps save < 1 KB). */
export const HOTSPOT_MAX_SAVED_DYNAMIC = 64;

/** Strength multiplier tiers (`feat:dff-hotspot-strength`). */
export const HOTSPOT_STRENGTH_TABLE = Object.freeze({
  mild: Object.freeze({ tierAdd: 0.5, hpMult: 1.12, damageMult: 1.15, eliteBonus: 0.04, lootMult: 1.15 }),
  standard: Object.freeze({ tierAdd: 1.0, hpMult: 1.25, damageMult: 1.30, eliteBonus: 0.08, lootMult: 1.35 }),
  brutal: Object.freeze({ tierAdd: 2.0, hpMult: 1.45, damageMult: 1.50, eliteBonus: 0.14, lootMult: 1.60 }),
});

/** Local-sector density ranges (`feat:dff-hotspot-density`). */
export const HOTSPOT_DENSITY_TABLE = Object.freeze({
  sparse: Object.freeze({ min: 1, max: 2 }),
  balanced: Object.freeze({ min: 2, max: 4 }),
  dense: Object.freeze({ min: 4, max: 6 }),
});

/** Minimum enemy level kept untouched by `hotspotHallFoes` (preserves MW Bestiary & DEX high-tier foes). */
export const HOTSPOT_HALL_MIN_LEVEL = Object.freeze({
  1: 8,
  2: 11,
  3: 14,
  4: 17,
});

/**
 * Biome Colossus definitions — reuses Morrowind Bestiary 3D rigs when enabled,
 * falling back cleanly to vanilla classic monsters when disabled.
 * `sizeScale` is honored by `wildGiantSize(entity)`.
 */
export const BIOME_COLOSSUS_TABLE = Object.freeze({
  mountain: Object.freeze({
    mwId: MW_BESTIARY_IDS.Udyrfrykte,
    vanillaId: MOBILE_TYPES.Giant,
    sizeScale: 1.9,
    titleKey: 'hotspots.colossus.mountain',
    titleFallback: 'Peak Colossus',
  }),
  desert: Object.freeze({
    mwId: MW_BESTIARY_IDS.GoldenSaint,
    vanillaId: MOBILE_TYPES.FireDaedra,
    sizeScale: 1.75,
    titleKey: 'hotspots.colossus.desert',
    titleFallback: 'Sunbound Sentinel',
  }),
  swamp: Object.freeze({
    mwId: MW_BESTIARY_IDS.Hunger,
    vanillaId: MOBILE_TYPES.Daedroth,
    sizeScale: 1.85,
    titleKey: 'hotspots.colossus.swamp',
    titleFallback: 'Mire Behemoth',
  }),
  volcanic: Object.freeze({
    mwId: MW_BESTIARY_IDS.Imperfect,
    vanillaId: MOBILE_TYPES.IronAtronach,
    sizeScale: 2.05,
    titleKey: 'hotspots.colossus.volcanic',
    titleFallback: 'Ashbound Warden',
  }),
  woodland: Object.freeze({
    mwId: MW_BESTIARY_IDS.HircineStrength,
    vanillaId: MOBILE_TYPES.DaedraLord,
    sizeScale: 1.8,
    titleKey: 'hotspots.colossus.woodland',
    titleFallback: 'Elder Huntlord',
  }),
  undead: Object.freeze({
    mwId: MW_BESTIARY_IDS.DraugrLord,
    vanillaId: MOBILE_TYPES.AncientLich,
    sizeScale: 1.7,
    titleKey: 'hotspots.colossus.undead',
    titleFallback: 'Dread Sovereign',
  }),
  ruin: Object.freeze({
    mwId: MW_BESTIARY_IDS.HulkingFabricant,
    vanillaId: MOBILE_TYPES.IronAtronach,
    sizeScale: 1.95,
    titleKey: 'hotspots.colossus.ruin',
    titleFallback: 'Relic Construct',
  }),
  ash: Object.freeze({
    mwId: MW_BESTIARY_IDS.AscendedSleeper,
    vanillaId: MOBILE_TYPES.AncientLich,
    sizeScale: 1.85,
    titleKey: 'hotspots.colossus.ash',
    titleFallback: 'Sleeper Avatar',
  }),
});

/**
 * @typedef {Object} PermanentHotspotDef
 * @property {string} id
 * @property {string} slug
 * @property {'bay' | 'picture'} coordSpace
 * @property {number} x
 * @property {number} y
 * @property {number} regionIndex
 * @property {number} radiusPx
 * @property {number} tierBonus
 * @property {boolean} hasHall
 * @property {boolean} hasColossus
 * @property {keyof typeof BIOME_COLOSSUS_TABLE} biomeHint
 * @property {string} nameKey
 * @property {string} fallbackName
 */

/**
 * 30 permanent lore hotspots across Tamriel:
 * - 15 in the Iliac Bay (`coordSpace: 'bay'`)
 * - 15 across all 9 outer provinces (`coordSpace: 'picture'`, converted via `pictureToBay`)
 * @type {ReadonlyArray<PermanentHotspotDef>}
 */
export const PERMANENT_HOTSPOTS = Object.freeze([
  // ── Iliac Bay (15) ──────────────────────────────────────────────────────────
  Object.freeze({
    id: 'perm:glenumbra_barrow',
    slug: 'glenumbra_barrow',
    coordSpace: 'bay',
    x: 205,
    y: 230,
    regionIndex: 59, // Glenumbra Moors
    radiusPx: 9,
    tierBonus: 1,
    hasHall: true,
    hasColossus: false,
    biomeHint: 'undead',
    nameKey: 'hotspots.perm.glenumbra_barrow',
    fallbackName: 'Glenumbra Barrow Mire',
  }),
  Object.freeze({
    id: 'perm:daggerfall_bluffs_lair',
    slug: 'daggerfall_bluffs_lair',
    coordSpace: 'bay',
    x: 112,
    y: 245,
    regionIndex: 3, // Daggerfall Bluffs
    radiusPx: 8,
    tierBonus: 1,
    hasHall: true,
    hasColossus: true,
    biomeHint: 'woodland',
    nameKey: 'hotspots.perm.daggerfall_bluffs_lair',
    fallbackName: 'Shrieking Bluff Hollow',
  }),
  Object.freeze({
    id: 'perm:ilessan_cairns',
    slug: 'ilessan_cairns',
    coordSpace: 'bay',
    x: 265,
    y: 195,
    regionIndex: 60, // Ilessan Hills
    radiusPx: 9,
    tierBonus: 1,
    hasHall: true,
    hasColossus: false,
    biomeHint: 'mountain',
    nameKey: 'hotspots.perm.ilessan_cairns',
    fallbackName: 'Ilessan War-Cairns',
  }),
  Object.freeze({
    id: 'perm:wrothgarian_crags',
    slug: 'wrothgarian_crags',
    coordSpace: 'bay',
    x: 745,
    y: 135,
    regionIndex: 16, // Wrothgarian Mountains
    radiusPx: 11,
    tierBonus: 1,
    hasHall: true,
    hasColossus: true,
    biomeHint: 'mountain',
    nameKey: 'hotspots.perm.wrothgarian_crags',
    fallbackName: 'Wrothgarian Titan Crags',
  }),
  Object.freeze({
    id: 'perm:orsinium_bastion',
    slug: 'orsinium_bastion',
    coordSpace: 'bay',
    x: 785,
    y: 185,
    regionIndex: 26, // Orsinium Area
    radiusPx: 9,
    tierBonus: 1,
    hasHall: true,
    hasColossus: true,
    biomeHint: 'mountain',
    nameKey: 'hotspots.perm.orsinium_bastion',
    fallbackName: 'Ironfang Outskirts',
  }),
  Object.freeze({
    id: 'perm:dragontail_caldera',
    slug: 'dragontail_caldera',
    coordSpace: 'bay',
    x: 685,
    y: 415,
    regionIndex: 1, // Dragontail Mountains
    radiusPx: 11,
    tierBonus: 1,
    hasHall: true,
    hasColossus: true,
    biomeHint: 'mountain',
    nameKey: 'hotspots.perm.dragontail_caldera',
    fallbackName: 'Dragontail Wyrm Caldera',
  }),
  Object.freeze({
    id: 'perm:alikr_sunscorch',
    slug: 'alikr_sunscorch',
    coordSpace: 'bay',
    x: 345,
    y: 430,
    regionIndex: 0, // Alik'r Desert
    radiusPx: 12,
    tierBonus: 1,
    hasHall: true,
    hasColossus: true,
    biomeHint: 'desert',
    nameKey: 'hotspots.perm.alikr_sunscorch',
    fallbackName: "Alik'r Sunscorch Basin",
  }),
  Object.freeze({
    id: 'perm:devilrock_reach',
    slug: 'devilrock_reach',
    coordSpace: 'bay',
    x: 495,
    y: 35,
    regionIndex: 7, // Devilrock
    radiusPx: 8,
    tierBonus: 2,
    hasHall: true,
    hasColossus: true,
    biomeHint: 'volcanic',
    nameKey: 'hotspots.perm.devilrock_reach',
    fallbackName: 'Devilrock Dread Reach',
  }),
  Object.freeze({
    id: 'perm:cybiades_sanctum',
    slug: 'cybiades_sanctum',
    coordSpace: 'bay',
    x: 560,
    y: 285,
    regionIndex: 61, // Cybiades
    radiusPx: 8,
    tierBonus: 2,
    hasHall: true,
    hasColossus: true,
    biomeHint: 'undead',
    nameKey: 'hotspots.perm.cybiades_sanctum',
    fallbackName: 'Cybiades Sunken Sanctum',
  }),
  Object.freeze({
    id: 'perm:balfiera_crypts',
    slug: 'balfiera_crypts',
    coordSpace: 'bay',
    x: 472,
    y: 215,
    regionIndex: 9, // Isle of Balfiera
    radiusPx: 7,
    tierBonus: 1,
    hasHall: true,
    hasColossus: false,
    biomeHint: 'ruin',
    nameKey: 'hotspots.perm.balfiera_crypts',
    fallbackName: 'Adamantine Undershadow',
  }),
  Object.freeze({
    id: 'perm:bjoulsae_fen',
    slug: 'bjoulsae_fen',
    coordSpace: 'bay',
    x: 690,
    y: 215,
    regionIndex: 15, // Bjoulsae River
    radiusPx: 9,
    tierBonus: 1,
    hasHall: false,
    hasColossus: true,
    biomeHint: 'swamp',
    nameKey: 'hotspots.perm.bjoulsae_fen',
    fallbackName: 'Bjoulsae Flooded Fen',
  }),
  Object.freeze({
    id: 'perm:daggerfall_moor_keep',
    slug: 'daggerfall_moor_keep',
    coordSpace: 'bay',
    x: 178,
    y: 252,
    regionIndex: 17, // Daggerfall
    radiusPx: 9,
    tierBonus: 1,
    hasHall: true,
    hasColossus: true,
    biomeHint: 'undead',
    nameKey: 'hotspots.perm.daggerfall_moor_keep',
    fallbackName: 'Gloamwatch Barrow',
  }),
  Object.freeze({
    id: 'perm:sentinel_sun_ruins',
    slug: 'sentinel_sun_ruins',
    coordSpace: 'bay',
    x: 320,
    y: 355,
    regionIndex: 20, // Sentinel
    radiusPx: 9,
    tierBonus: 1,
    hasHall: true,
    hasColossus: true,
    biomeHint: 'desert',
    nameKey: 'hotspots.perm.sentinel_sun_ruins',
    fallbackName: 'Sundered Dune Vault',
  }),
  Object.freeze({
    id: 'perm:malekna_depths',
    slug: 'malekna_depths',
    coordSpace: 'bay',
    x: 845,
    y: 300,
    regionIndex: 8, // Malekna Forest
    radiusPx: 9,
    tierBonus: 1,
    hasHall: false,
    hasColossus: true,
    biomeHint: 'woodland',
    nameKey: 'hotspots.perm.malekna_depths',
    fallbackName: 'Malekna Old-Growth Depths',
  }),
  Object.freeze({
    id: 'perm:wayrest_marsh_hollow',
    slug: 'wayrest_marsh_hollow',
    coordSpace: 'bay',
    x: 655,
    y: 255,
    regionIndex: 23, // Wayrest
    radiusPx: 9,
    tierBonus: 1,
    hasHall: true,
    hasColossus: true,
    biomeHint: 'swamp',
    nameKey: 'hotspots.perm.wayrest_marsh_hollow',
    fallbackName: 'Blackreed Fen',
  }),

  // ── Outer Tamriel (15 across all 9 outer provinces) ─────────────────────────
  Object.freeze({
    id: 'perm:highrock_northmoor',
    slug: 'highrock_northmoor',
    coordSpace: 'picture',
    x: 92,
    y: 66,
    regionIndex: 62, // High Rock
    radiusPx: 14,
    tierBonus: 1,
    hasHall: true,
    hasColossus: true,
    biomeHint: 'undead',
    nameKey: 'hotspots.perm.highrock_northmoor',
    fallbackName: 'Rivenspire Barrow Wastes',
  }),
  Object.freeze({
    id: 'perm:hammerfell_spellscar',
    slug: 'hammerfell_spellscar',
    coordSpace: 'picture',
    x: 139,
    y: 92.5,
    regionIndex: 63, // Hammerfell
    radiusPx: 14,
    tierBonus: 1,
    hasHall: true,
    hasColossus: true,
    biomeHint: 'desert',
    nameKey: 'hotspots.perm.hammerfell_spellscar',
    fallbackName: 'The Spellscar',
  }),
  Object.freeze({
    id: 'perm:hammerfell_hew_dunes',
    slug: 'hammerfell_hew_dunes',
    coordSpace: 'picture',
    x: 96,
    y: 124,
    regionIndex: 63, // Hammerfell
    radiusPx: 13,
    tierBonus: 1,
    hasHall: false,
    hasColossus: true,
    biomeHint: 'desert',
    nameKey: 'hotspots.perm.hammerfell_hew_dunes',
    fallbackName: 'Sandstorm Glass Dunes',
  }),
  Object.freeze({
    id: 'perm:skyrim_mount_anthor',
    slug: 'skyrim_mount_anthor',
    coordSpace: 'picture',
    x: 168.47,
    y: 73.99,
    regionIndex: 64, // Skyrim
    radiusPx: 15,
    tierBonus: 1,
    hasHall: true,
    hasColossus: true,
    biomeHint: 'mountain',
    nameKey: 'hotspots.perm.skyrim_mount_anthor',
    fallbackName: 'Mount Anthor Aerie',
  }),
  Object.freeze({
    id: 'perm:skyrim_labyrinthian',
    slug: 'skyrim_labyrinthian',
    coordSpace: 'picture',
    x: 152,
    y: 76,
    regionIndex: 64, // Skyrim
    radiusPx: 14,
    tierBonus: 2,
    hasHall: true,
    hasColossus: true,
    biomeHint: 'undead',
    nameKey: 'hotspots.perm.skyrim_labyrinthian',
    fallbackName: 'Bromjunaar Ruinfield',
  }),
  Object.freeze({
    id: 'perm:morrowind_ash_mountain',
    slug: 'morrowind_ash_mountain',
    coordSpace: 'picture',
    x: 220.32,
    y: 119.74,
    regionIndex: 65, // Morrowind
    radiusPx: 15,
    tierBonus: 2,
    hasHall: true,
    hasColossus: true,
    biomeHint: 'volcanic',
    nameKey: 'hotspots.perm.morrowind_ash_mountain',
    fallbackName: 'Ash Mountain Caldera',
  }),
  Object.freeze({
    id: 'perm:morrowind_tormented_spire',
    slug: 'morrowind_tormented_spire',
    coordSpace: 'picture',
    x: 208.92,
    y: 126.01,
    regionIndex: 65, // Morrowind
    radiusPx: 14,
    tierBonus: 2,
    hasHall: true,
    hasColossus: true,
    biomeHint: 'ash',
    nameKey: 'hotspots.perm.morrowind_tormented_spire',
    fallbackName: 'Tormented Spire Wastes',
  }),
  Object.freeze({
    id: 'perm:summerset_atonement',
    slug: 'summerset_atonement',
    coordSpace: 'picture',
    x: 72,
    y: 178,
    regionIndex: 66, // Sumurset Isle
    radiusPx: 13,
    tierBonus: 1,
    hasHall: true,
    hasColossus: false,
    biomeHint: 'ruin',
    nameKey: 'hotspots.perm.summerset_atonement',
    fallbackName: 'Duskwood Crystal Rift',
  }),
  Object.freeze({
    id: 'perm:valenwood_green_heart',
    slug: 'valenwood_green_heart',
    coordSpace: 'picture',
    x: 134,
    y: 176,
    regionIndex: 67, // Valenwood
    radiusPx: 14,
    tierBonus: 1,
    hasHall: true,
    hasColossus: true,
    biomeHint: 'woodland',
    nameKey: 'hotspots.perm.valenwood_green_heart',
    fallbackName: 'Root-Shadow Canopy',
  }),
  Object.freeze({
    id: 'perm:elsweyr_the_scar',
    slug: 'elsweyr_the_scar',
    coordSpace: 'picture',
    x: 159.72,
    y: 168.33,
    regionIndex: 68, // Elsweyr
    radiusPx: 14,
    tierBonus: 1,
    hasHall: true,
    hasColossus: true,
    biomeHint: 'desert',
    nameKey: 'hotspots.perm.elsweyr_the_scar',
    fallbackName: 'The Scar Canyon',
  }),
  Object.freeze({
    id: 'perm:blackmarsh_murkmire',
    slug: 'blackmarsh_murkmire',
    coordSpace: 'picture',
    x: 222,
    y: 174,
    regionIndex: 69, // Black Marsh
    radiusPx: 15,
    tierBonus: 2,
    hasHall: true,
    hasColossus: true,
    biomeHint: 'swamp',
    nameKey: 'hotspots.perm.blackmarsh_murkmire',
    fallbackName: 'Deep Murkmire Hollow',
  }),
  Object.freeze({
    id: 'perm:blackmarsh_soulrest_bog',
    slug: 'blackmarsh_soulrest_bog',
    coordSpace: 'picture',
    x: 205,
    y: 184,
    regionIndex: 69, // Black Marsh
    radiusPx: 13,
    tierBonus: 1,
    hasHall: false,
    hasColossus: true,
    biomeHint: 'swamp',
    nameKey: 'hotspots.perm.blackmarsh_soulrest_bog',
    fallbackName: 'Soulrest Plague Bog',
  }),
  Object.freeze({
    id: 'perm:cyrodiil_gnoll_mountain',
    slug: 'cyrodiil_gnoll_mountain',
    coordSpace: 'picture',
    x: 170.5,
    y: 110.4,
    regionIndex: 70, // Cyrodiil
    radiusPx: 14,
    tierBonus: 1,
    hasHall: true,
    hasColossus: true,
    biomeHint: 'mountain',
    nameKey: 'hotspots.perm.cyrodiil_gnoll_mountain',
    fallbackName: 'Gnoll Mountain Pass',
  }),
  Object.freeze({
    id: 'perm:cyrodiil_pale_pass',
    slug: 'cyrodiil_pale_pass',
    coordSpace: 'picture',
    x: 171.98,
    y: 104.6,
    regionIndex: 70, // Cyrodiil
    radiusPx: 12,
    tierBonus: 1,
    hasHall: true,
    hasColossus: false,
    biomeHint: 'undead',
    nameKey: 'hotspots.perm.cyrodiil_pale_pass',
    fallbackName: 'Pale Pass Catacombs',
  }),
  Object.freeze({
    id: 'perm:cyrodiil_niben_ruins',
    slug: 'cyrodiil_niben_ruins',
    coordSpace: 'picture',
    x: 190,
    y: 140,
    regionIndex: 70, // Cyrodiil
    radiusPx: 13,
    tierBonus: 1,
    hasHall: true,
    hasColossus: true,
    biomeHint: 'ruin',
    nameKey: 'hotspots.perm.cyrodiil_niben_ruins',
    fallbackName: 'Nibenese Vault Ruins',
  }),
]);
