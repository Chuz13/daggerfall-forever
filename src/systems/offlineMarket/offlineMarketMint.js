// @ts-check
// ═══════════════════════════════════════════════════════════════════
// OFFLINE NOTICE BOARD MARKET — CANONICAL ITEM & LISTING MINTERS
//
// Uses ONLY canonical item factories (`createWeapon`, `armorOfMaterial`,
// `mintCondition(setItemFields(...))`, `mintPiece`) and Wave 6B regional
// gathering tables (`REGIONAL_DEFAULTS` + `COMMON_DEFAULTS`).
// All offered Goods & Crafted items are pre-identified (`isIdentified = true`)
// and stripped of `equipSlot`, with zero Artifacts / Aetheric / Gilded.
// ═══════════════════════════════════════════════════════════════════

import {
  WEAPONS_ENUM,
  ARMOR_ENUM,
  createWeapon,
  armorOfMaterial,
} from '../../combat/enemyEquipment.js';
import {
  rollTierWithVariance,
  getWeaponMaterialForTier,
  getArmorMaterialForTier,
} from '../living/adventurerGear.js';
import {
  applyRarity,
  lastPass,
  socketPass,
  weaponSocketPass,
  rollExalted,
  cursePass,
  lootRarityOn,
} from '../loot/lootRarity.js';
import { validLootList } from '../loot/loot.js';
import { mintCondition, setItemFields } from '../item/itemTemplates.js';
import { rollItemQuality } from '../mods/modDataSync.js';
import { regionRiskTierOf } from '../regionRisk.js';
import { mintPiece } from '../smithItems.js';
import {
  RECIPES,
  MASTERWORK,
  HAND_CHEF,
  HAND_PROVISIONER,
} from '../../net/recipeLaw.js';
import {
  masterRecipe,
  masterOptions,
  rollMasterLines,
  masterRecordLines,
} from '../../net/masterLaw.js';
import { MINT_V_MASTER, MINT_V_JEWEL_KIN } from '../../net/productRecord.js';
import { marketCatalogue } from '../../net/marketLaw.js';
import { REGIONAL_DEFAULTS } from '../../net/regionalNodes.js';
import { COMMON_DEFAULTS } from '../../net/commonNodes.js';
import { material } from '../../net/nodeLaw.js';
import { CLIMATES } from '../../formats/mapsTables.js';
import { OFFLINE_MARKET_TUNING } from './offlineMarketConfig.js';

/** Maps LT dungeon types to `lootRarity.js` signature `FOE_FAMILIES`. */
export const DUNGEON_TYPE_TO_FAMILY = Object.freeze({
  Crypt: 'undead',
  Catacombs: 'undead',
  Keep: 'warrior',
  Ruin: 'daedra',
  Labyrinth: 'rogue',
  Coven: 'caster',
  Tower: 'caster',
  Mine: 'brute',
  Den: 'beast',
  Vault: 'dragon',
});

const WEAPON_TEMPLATES = Object.freeze([
  WEAPONS_ENUM.Dagger,
  WEAPONS_ENUM.Tanto,
  WEAPONS_ENUM.Shortsword,
  WEAPONS_ENUM.Wakazashi,
  WEAPONS_ENUM.Broadsword,
  WEAPONS_ENUM.Saber,
  WEAPONS_ENUM.Longsword,
  WEAPONS_ENUM.Katana,
  WEAPONS_ENUM.Claymore,
  WEAPONS_ENUM['Dai-Katana'],
  WEAPONS_ENUM.Mace,
  WEAPONS_ENUM.Flail,
  WEAPONS_ENUM.Warhammer,
  WEAPONS_ENUM['Battle Axe'],
  WEAPONS_ENUM['War Axe'],
  WEAPONS_ENUM.Staff,
  WEAPONS_ENUM['Long Bow'],
]);

const ARMOR_TEMPLATES = Object.freeze([
  ARMOR_ENUM.Cuirass,
  ARMOR_ENUM.Gauntlets,
  ARMOR_ENUM.Greaves,
  ARMOR_ENUM.Left_Pauldron,
  ARMOR_ENUM.Right_Pauldron,
  ARMOR_ENUM.Helm,
  ARMOR_ENUM.Boots,
  ARMOR_ENUM.Buckler,
  ARMOR_ENUM.Round_Shield,
  ARMOR_ENUM.Kite_Shield,
  ARMOR_ENUM.Tower_Shield,
]);

const JEWELLERY_TEMPLATES = Object.freeze([133, 134, 135, 136, 137, 138, 139]);
const MENS_CLOTHING_TEMPLATES = Object.freeze([141, 142, 143, 144, 146, 148, 150, 155, 160]);
const WOMENS_CLOTHING_TEMPLATES = Object.freeze([182, 183, 184, 186, 188, 190, 195, 200]);

const ARTISAN_NAMES = Object.freeze([
  'Alaric', 'Brena', 'Cael', 'Daria', 'Edric', 'Fiora', 'Garrick', 'Hela',
  'Ivor', 'Jora', 'Kaelen', 'Lyra', 'Marek', 'Nessa', 'Orin', 'Petra',
  'Roderic', 'Selene', 'Toren', 'Ulrik', 'Vespera', 'Willem', 'Ysolda', 'Zoran',
]);

const ARTISAN_ROLES = Object.freeze({
  smithing: 'Master Smith',
  carpentry: 'Woodwright',
  outfitting: 'Leatherworker',
  jewelcrafting: 'Jeweller',
  cooking: 'Hearth Cook',
  masonry: 'Stonecutter',
  harvester: 'Local Supplier',
});

const INGOT_TO_RAW_ORE = Object.freeze({
  'ingot:iron': 'ore:iron',
  'ingot:steel': 'ore:iron',
  'ingot:silver': 'ore:silver',
  'ingot:moonstone': 'ore:moonstone',
  'ingot:dwarven': 'ore:dwarven',
  'ingot:mithril': 'ore:mithril',
  'ingot:adamantium': 'ore:adamantium',
  'ingot:ebony': 'ore:ebony',
  'ingot:orichalcum': 'ore:orichalcum',
  'ingot:daedric': 'ore:ebony',
});

const LOG_TO_PLANK = Object.freeze({
  'log:pine': 'plank:pine',
  'log:oak': 'plank:oak',
  'log:mahogany': 'plank:mahogany',
  'log:ironwood': 'plank:ironwood',
  'log:ghostwood': 'plank:ghostwood',
});

const pick = (arr, rng) => arr[Math.floor(Math.max(0, Math.min(0.999999, rng())) * arr.length)];

/** Generate a deterministic 16-hex provenance ID matching PROVENANCE_RE. */
function makeProvenance(rng) {
  let hex = '';
  for (let i = 0; i < 16; i++) {
    hex += Math.floor(Math.max(0, Math.min(0.999999, rng())) * 16).toString(16);
  }
  return hex;
}

/** Pick a believable artisan name deterministically from RNG. */
export function pickArtisanIdentity(profession, rng = Math.random) {
  const name = pick(ARTISAN_NAMES, rng);
  const role = ARTISAN_ROLES[profession] ?? ARTISAN_ROLES.harvester;
  return { name: `${name} (${role})`, maker: name, role };
}

/**
 * Rolls rarity tier for an adventurer dungeon trophy based on gearTier and regional risk.
 * @param {number} gearTier 1..9
 * @param {number} regionIndex
 * @param {() => number} rng
 * @returns {'magic'|'rare'|'legendary'}
 */
function rollDelveRarityTier(gearTier, regionIndex, rng) {
  const risk = regionRiskTierOf(regionIndex);
  const riskBonus = Math.max(0, risk - 1) * 0.03;
  const r = rng();
  if (gearTier <= 2) return r < 0.15 + riskBonus ? 'rare' : 'magic';
  if (gearTier <= 5) return r < 0.42 + riskBonus ? 'rare' : 'magic';
  if (gearTier <= 7) {
    if (r < 0.09 + riskBonus) return 'legendary';
    return r < 0.72 ? 'rare' : 'magic';
  }
  // Tier 8..9 (Lv 35..45 elites!)
  if (r < 0.24 + riskBonus * 1.2) return 'legendary';
  return 'rare';
}

/**
 * Mints an honest, pre-identified dungeon trophy for an LT adventurer or wayfarer.
 * Guarantees NO unique Artifacts, esRelics, Aetheric, or Gilded items.
 * @param {{ adv: { level?: number, gearTier?: number }, dungeonType?: string, regionIndex?: number, rng?: () => number }} args
 */
export function mintAdventurerMarketItem({ adv, dungeonType = 'Labyrinth', regionIndex = 0, rng = Math.random }) {
  const baseTier = Math.max(1, Math.min(9, Math.trunc(Number(adv?.gearTier) || Math.floor((adv?.level || 1) / 5) + 1)));
  const advLevel = Math.max(1, Math.trunc(Number(adv?.level) || 1));
  const rollTier = rollTierWithVariance(baseTier, rng);
  const q = rollItemQuality(advLevel, rng);

  const catRoll = rng();
  /** @type {any} */
  let item = null;
  if (catRoll < 0.42) {
    const tmpl = pick(WEAPON_TEMPLATES, rng);
    const mat = getWeaponMaterialForTier(rollTier, rng);
    item = createWeapon(tmpl, mat, rng, q);
  } else if (catRoll < 0.80) {
    const tmpl = pick(ARMOR_TEMPLATES, rng);
    const mat = getArmorMaterialForTier(rollTier, rng);
    item = armorOfMaterial(tmpl, mat, null, q);
  } else if (catRoll < 0.94) {
    const tmpl = pick(JEWELLERY_TEMPLATES, rng);
    item = mintCondition(setItemFields({ group: 'Jewellery', templateIndex: tmpl, material: 0, flags: 0, variant: 0, message: 0, stackCount: 1 }));
  } else {
    const isWomen = rng() < 0.5;
    const tmpl = pick(isWomen ? WOMENS_CLOTHING_TEMPLATES : MENS_CLOTHING_TEMPLATES, rng);
    item = mintCondition(
      setItemFields({
        group: isWomen ? 'WomensClothing' : 'MensClothing',
        templateIndex: tmpl,
        material: 0,
        flags: 0,
        variant: Math.floor(rng() * 4),
        message: 0,
        stackCount: 1,
      }),
    );
  }

  if (!item) return null;

  // Never allow artifacts, aetheric, or gilded on the notice board
  delete item.artifact;
  delete item.esArtifact;
  delete item.equipSlot;

  const rarityTier = rollDelveRarityTier(baseTier, regionIndex, rng);
  const family = DUNGEON_TYPE_TO_FAMILY[dungeonType] ?? null;

  applyRarity(item, rarityTier, rng, null, { family });
  if (lootRarityOn()) {
    lastPass([item], rng, { on: true });
    socketPass([item], rng);
    weaponSocketPass([item], rng);
    if (item.rarity === 'legendary') rollExalted(item, rng, true);
    cursePass([item], rng);
  }

  item.isIdentified = true;
  delete item.equipSlot;
  if (item.rarity === 'aetheric' || item.rarity === 'gilded') {
    item.rarity = 'legendary';
  }

  // Validate through canonical wire clamp so saved/restored items stay spotless
  const clean = validLootList([item])?.[0] ?? item;
  clean.isIdentified = true;
  delete clean.equipSlot;
  return clean;
}

/**
 * Returns the set of raw material keys that are native/home to `regionIndex`
 * from Wave 6B `REGIONAL_DEFAULTS`.
 * @param {number} regionIndex
 */
export function regionalHomeMaterialKeys(regionIndex) {
  const entry = REGIONAL_DEFAULTS.regions.find((r) => r.region === regionIndex);
  const rawKeys = new Set();
  const herbTemplates = new Set();
  for (const res of entry?.resources ?? []) {
    if (res.kind === 'herb') {
      herbTemplates.add(res.herb);
    } else if (res.material) {
      rawKeys.add(res.material);
    }
  }
  return { rawKeys, herbTemplates };
}

/** Cached catalogue set so every emitted material listing is guaranteed valid for Stores. */
let _validCatalogueKeys = null;
function getValidCatalogue() {
  if (!_validCatalogueKeys) {
    _validCatalogueKeys = marketCatalogue().filter((c) => c && typeof c.key === 'string');
  }
  return _validCatalogueKeys;
}

/**
 * Generates daily local harvester/supplier `Material` listings anchored to
 * Wave 6B `REGIONAL_DEFAULTS` and `COMMON_DEFAULTS` for the region's climates.
 * @param {{ regionIndex: number, climates?: number[], rng?: () => number }} args
 */
export function generateArtisanMaterialListings({ regionIndex, climates = [CLIMATES.Woodlands, CLIMATES.Mountain], rng = Math.random }) {
  const catalogue = getValidCatalogue();
  const catMap = new Map(catalogue.map((c) => [c.key, c]));
  const { rawKeys, herbTemplates } = regionalHomeMaterialKeys(regionIndex);

  const regionalPool = [];
  for (const key of rawKeys) {
    if (catMap.has(key)) regionalPool.push({ key, isHomeRegional: true });
    // Also offer matching smelted ingots / planks when valid in catalogue
    for (const [ingot, ore] of Object.entries(INGOT_TO_RAW_ORE)) {
      if (ore === key && catMap.has(ingot)) regionalPool.push({ key: ingot, isHomeRegional: true });
    }
    const plank = LOG_TO_PLANK[key];
    if (plank && catMap.has(plank)) regionalPool.push({ key: plank, isHomeRegional: true });
  }
  for (const c of catalogue) {
    if (c.key.includes(':')) {
      const [prefix, idxStr] = c.key.split(':');
      if ((prefix === 'p1' || prefix === 'p2' || prefix === 'p3') && herbTemplates.has(Number(idxStr))) {
        regionalPool.push({ key: c.key, isHomeRegional: true });
      }
    }
  }

  // Climate common materials from Wave 6B `COMMON_DEFAULTS`
  const commonSet = new Set();
  for (const cl of climates) {
    for (const v of COMMON_DEFAULTS.vein[cl] ?? []) if (catMap.has(v.material)) commonSet.add(v.material);
    for (const w of COMMON_DEFAULTS.tree[cl] ?? []) if (catMap.has(w.material)) commonSet.add(w.material);
    for (const h of COMMON_DEFAULTS.herb[cl] ?? []) {
      for (const prefix of ['p1', 'p2', 'p3']) {
        const k = `${prefix}:${h.herb}`;
        if (catMap.has(k)) commonSet.add(k);
      }
    }
  }
  // Always include a few core craft staples (leather/stone/common ingots)
  for (const staple of ['ingot:iron', 'ingot:steel', 'plank:pine', 'plank:oak', 'hide:bear', 'stone:cut']) {
    if (catMap.has(staple)) commonSet.add(staple);
  }
  const commonPool = [...commonSet].map((key) => ({ key, isHomeRegional: false }));

  const minC = Math.max(0, Math.round(OFFLINE_MARKET_TUNING.artisanMaterialsMin));
  const maxC = Math.max(minC, Math.round(OFFLINE_MARKET_TUNING.artisanMaterialsMax));
  const count = minC + Math.floor(rng() * (maxC - minC + 1));

  const out = [];
  const used = new Set();
  for (let i = 0; i < count; i++) {
    const useRegional = regionalPool.length > 0 && rng() < 0.58;
    const pool = useRegional ? regionalPool : commonPool.length ? commonPool : regionalPool;
    if (!pool.length) break;
    const chosen = pick(pool, rng);
    if (used.has(chosen.key)) continue;
    used.add(chosen.key);

    const info = material(chosen.key);
    const tier = Math.max(1, Number(info?.tier) || 1);
    const units = tier >= 5 ? 3 + Math.floor(rng() * 13) : 6 + Math.floor(rng() * 35);
    const seller = pickArtisanIdentity('harvester', rng);
    out.push({
      material: chosen.key,
      units,
      isHomeRegional: chosen.isHomeRegional,
      sellerName: seller.name,
      tier,
    });
  }
  return out;
}

/**
 * Picks a recipe for a local artisan, heavily weighting Wave 6B regional ores/woods.
 * @param {string} profession
 * @param {Set<string>} homeRawKeys
 * @param {() => number} rng
 */
function pickRegionalRecipe(profession, homeRawKeys, rng) {
  const all = RECIPES.filter((r) => r.profession === profession && r.kind !== 'arrows' && r.kind !== 'siege');
  if (!all.length) return null;

  const homeMatches = all.filter((r) => {
    if (r.metal) {
      const raw = INGOT_TO_RAW_ORE[r.metal];
      if (raw && homeRawKeys.has(raw)) return true;
    }
    if (r.wood) {
      for (const [logKey, plankKey] of Object.entries(LOG_TO_PLANK)) {
        if (r.wood === plankKey && homeRawKeys.has(logKey)) return true;
      }
    }
    return false;
  });

  if (homeMatches.length > 0 && rng() < 0.55) {
    return pick(homeMatches, rng);
  }
  return pick(all, rng);
}

/**
 * Mints a single local artisan `Crafted` listing (Smith/Carpenter/Outfitter/Jeweller,
 * plus minor-dose Cook dishes/feasts and Mason stonework).
 * @param {{ regionIndex: number, prosperityShift?: number, chapterBand?: string, rng?: () => number }} args
 */
export function mintArtisanCraftedListing({ regionIndex, prosperityShift = 0, chapterBand = 'steady', rng = Math.random }) {
  const { rawKeys } = regionalHomeMaterialKeys(regionIndex);

  // Minor-dose Cook / Mason alongside the 4 primary crafts
  const roll = rng();
  let profession = 'smithing';
  if (roll < OFFLINE_MARKET_TUNING.cookChance * 0.35) {
    profession = 'cooking';
  } else if (roll < OFFLINE_MARKET_TUNING.cookChance * 0.35 + OFFLINE_MARKET_TUNING.masonChance * 0.35) {
    profession = 'masonry';
  } else {
    profession = pick(['smithing', 'smithing', 'carpentry', 'outfitting', 'jewelcrafting'], rng);
  }

  const recipe = pickRegionalRecipe(profession, rawKeys, rng);
  if (!recipe) return null;

  // Quality boosted by settlement prosperity and regional chapter band
  let qRoll = rng();
  qRoll += Math.max(-0.15, Math.min(0.25, prosperityShift * 0.04));
  if (chapterBand === 'ascendant') qRoll += 0.14;
  else if (chapterBand === 'thriving') qRoll += 0.07;

  let quality = 2; // Fine
  if (qRoll > 0.84) quality = MASTERWORK;
  else if (qRoll > 0.45) quality = 3; // Superior

  const seed = Math.floor(rng() * 0xffffffff) >>> 0;
  const provenance = makeProvenance(rng);
  const artisan = pickArtisanIdentity(profession, rng);
  const dye = recipe.dyes === true ? Math.floor(rng() * 10) : null;
  let hand = null;
  if (recipe.kind === 'dish') {
    if (prosperityShift >= 2 || chapterBand === 'ascendant') hand = rng() < 0.5 ? HAND_CHEF : HAND_PROVISIONER;
    else if (rng() < 0.35) hand = HAND_PROVISIONER;
  }

  // Occasional orange Master's Work from thriving/prosperous artisans
  const canMasterWork =
    quality === MASTERWORK &&
    masterRecipe(recipe) &&
    (prosperityShift >= 1 || chapterBand === 'thriving' || chapterBand === 'ascendant') &&
    rng() < OFFLINE_MARKET_TUNING.mastersWorkChance;

  let version = MINT_V_JEWEL_KIN;
  let lines = null;
  if (canMasterWork) {
    const opts = masterOptions(recipe);
    const numOpts = opts.filter((o) => !o.proc);
    const procOpts = opts.filter((o) => o.proc);
    const chosen = [];
    const pool = [...numOpts];
    while (chosen.length < 2 && pool.length > 0) {
      const idx = Math.floor(rng() * pool.length);
      chosen.push(pool.splice(idx, 1)[0].key);
    }
    if (procOpts.length > 0 && rng() < 0.65) {
      chosen.push(pick(procOpts, rng).key);
    } else if (pool.length > 0) {
      chosen.push(pool[Math.floor(rng() * pool.length)].key);
    }
    if (chosen.length === 3) {
      const rolled = rollMasterLines(recipe, chosen, seed);
      if (rolled) {
        lines = masterRecordLines(rolled);
        version = MINT_V_MASTER;
      }
    }
  }

  const pieceRecord = {
    recipe: recipe.id,
    quality,
    seed,
    maker: artisan.maker,
    marked: quality === MASTERWORK,
    dye,
    hand,
    version,
    lines,
  };

  const item = mintPiece(pieceRecord, provenance);
  if (!item) return null;
  item.isIdentified = true;
  delete item.equipSlot;

  return {
    pieceRecord: { ...pieceRecord, provenance },
    item,
    recipe,
    artisanName: artisan.name,
    artisanRole: artisan.role,
    profession,
  };
}
