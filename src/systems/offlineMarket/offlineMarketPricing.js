// @ts-check
// ═══════════════════════════════════════════════════════════════════
// OFFLINE NOTICE BOARD MARKET — PRICING & COURIER QUOTES
//
// Computes gold sink market prices separately from `item.value` so buying
// on the notice board and reselling to NPC shops can never be exploited.
// Integrates seamlessly with the `items-quality` mod when active, regional
// crisis multipliers, seller traits, and in-game courier delivery times.
// ═══════════════════════════════════════════════════════════════════

import { rriNativeMaterialValue } from '../roleplayRealismItems/rriItems.js';
import { familyOfNative, MATERIAL_FAMILY } from '../armorMaterials.js';
import { rarityOf, isPerfect, isCursed, isDamned, socketsOf } from '../loot/lootRarity.js';
import { isQualityEnabled, getQualityPriceMultiplier, itemQualityOf } from '../mods/modDataSync.js';
import { getRegionEconomyMultipliers } from '../living/regionEconomy.js';
import { getRegionState, CRISIS_TYPE } from '../living/regionState.js';
import { getReputationPriceModifier } from '../living/reputationConsequences.js';
import { getPlayerTaint } from '../necromancy/necroTaint.js';
import { isNecroActive } from '../necromancy/necroConfig.js';
import { isMasterWork } from '../../net/masterLaw.js';
import { material } from '../../net/nodeLaw.js';
import { roadPixels } from '../../net/marketLaw.js';
import { OFFLINE_MARKET_TUNING } from './offlineMarketConfig.js';

/**
 * Buyer-specific market multiplier combining RCF merchant standing and Necromantic Taint.
 * Clamped to [0.75, 2.0]; never refuses a purchase.
 * @param {any} playerEntity
 * @returns {number}
 */
export function offlineMarketBuyerMultiplier(playerEntity) {
  if (!playerEntity) return 1.0;
  const rep = getReputationPriceModifier(playerEntity, 10);
  let mult = Number.isFinite(rep?.buyMult) ? rep.buyMult : 1.0;
  if (isNecroActive() && !playerEntity.necroDisguised) {
    const taint = getPlayerTaint(playerEntity);
    if (taint >= 40) {
      mult += Math.min(0.35, (taint - 30) * 0.005);
    }
  }
  return Math.round(Math.max(0.75, Math.min(2.0, mult)) * 1000) / 1000;
}

/**
 * Effective unit price on the offline market after buyer multiplier and floor.
 * @param {any} row
 * @param {any} playerEntity
 * @returns {number}
 */
export function offlineMarketEffectivePrice(row, playerEntity) {
  const base = Math.max(0, Number(row?.price) || 0);
  if (!playerEntity) return base;
  const mult = offlineMarketBuyerMultiplier(playerEntity);
  const floor = row?.kind === 'material' ? 15 : 50;
  return Math.max(floor, Math.round(base * mult));
}

/** Base market valuation by weapon/plate metal index (0=Iron..9=Daedric). */
const METAL_BASE_GOLD = Object.freeze([
  1_200,   // 0 Iron
  2_400,   // 1 Steel
  4_500,   // 2 Silver
  9_500,   // 3 Elven
  11_000,  // 4 Dwarven
  24_000,  // 5 Mithril
  48_000,  // 6 Adamantium
  78_000,  // 7 Ebony
  98_000,  // 8 Orcish
  155_000, // 9 Daedric
]);

const RARITY_MULT = Object.freeze({
  common: 1.0,
  magic: 1.4,
  rare: 2.1,
  legendary: 3.4,
});

const DEFAULT_QUALITY_PRICE_MULT = Object.freeze([0.6, 1.0, 1.5, 2.5, 4.0]);

const TRAIT_MARKUP = Object.freeze({
  MERCENARY: 1.24,
  CUTTHROAT: 1.28,
  ARROGANT: 1.18,
  ENVIOUS: 1.14,
  DUELIST: 1.06,
  HONORABLE: 0.95,
  CAUTIOUS: 0.92,
  WAYFARER: 1.08,
});

const MATERIAL_UNIT_BASE = Object.freeze([0, 65, 140, 290, 580, 1_150, 2_200]);

const SOFT_PRICE_CAP = 980_000;

/** Round gold cleanly for readable notice board listings. */
function roundMarketGold(value) {
  const n = Math.max(50, Math.round(Number(value) || 0));
  if (n >= 100_000) return Math.round(n / 1_000) * 1_000;
  if (n >= 10_000) return Math.round(n / 250) * 250;
  if (n >= 1_000) return Math.round(n / 50) * 50;
  return Math.round(n / 10) * 10;
}

/**
 * Calibrated market multiplier for `items-quality` (reads live mod config).
 * Smooths extreme 4.0x Masterwork spikes while keeping `quality.json` changes live.
 * @param {number|undefined|null} quality
 * @param {boolean} qualityEnabled
 */
export function marketQualityMultiplier(quality, qualityEnabled) {
  if (!qualityEnabled || !Number.isInteger(quality) || quality < 0 || quality > 4) return 1.0;
  const raw = isQualityEnabled() ? Number(getQualityPriceMultiplier(quality)) : DEFAULT_QUALITY_PRICE_MULT[quality];
  if (!Number.isFinite(raw) || raw <= 0) return 1.0;
  return raw >= 1 ? 1 + (raw - 1) * 0.55 : Math.max(0.65, raw);
}

/**
 * Resolves the metal tier index (0..9) for a weapon or plate armor piece,
 * returning -1 for leather/chain/non-metal items.
 * @param {any} item
 */
export function itemMetalTier(item) {
  if (!item) return -1;
  if (item.group === 'Weapons') {
    const mat = Number(item.material);
    return Number.isInteger(mat) && mat >= 0 && mat <= 9 ? mat : 0;
  }
  if (item.group === 'Armor') {
    const native = rriNativeMaterialValue(item);
    const fam = familyOfNative(native);
    if (fam !== MATERIAL_FAMILY.Plate) return -1;
    const metal = Number(native) - 0x0200;
    return Number.isInteger(metal) && metal >= 0 && metal <= 9 ? metal : 0;
  }
  return -1;
}

/**
 * Base market gold for an adventurer/wayfarer piece before rarity/quality/crisis.
 * @param {any} item
 */
function goodBaseGold(item) {
  if (!item) return 2_000;
  if (item.group === 'Weapons' || item.group === 'Armor') {
    const metal = itemMetalTier(item);
    if (metal >= 0) return METAL_BASE_GOLD[metal] ?? 2_400;
    const fam = familyOfNative(rriNativeMaterialValue(item));
    if (fam === MATERIAL_FAMILY.Chain) return 8_000;
    return 3_500; // Leather
  }
  if (item.group === 'Jewellery') return 18_000;
  if (item.group === 'MensClothing' || item.group === 'WomensClothing') return 5_500;
  return 2_500;
}

/**
 * Computes the notice board asking price (in gold) for an adventurer/wayfarer `Good`.
 * Never mutates `item.value`.
 * @param {any} item
 * @param {{ regionIndex?: number, sellerTrait?: string, qualityEnabled?: boolean, rng?: () => number }} [opts]
 */
export function computeGoodMarketPrice(
  item,
  { regionIndex = 0, sellerTrait = '', qualityEnabled = isQualityEnabled(), rng = Math.random } = {},
) {
  const tier = rarityOf(item);
  const metal = itemMetalTier(item);
  let price = goodBaseGold(item);

  // Rarity multiplier (with Perfect Rare & Exalted Legendary premiums)
  let rMult = RARITY_MULT[tier] ?? 1.0;
  if (tier === 'rare' && isPerfect(item)) rMult = 2.85;
  else if (tier === 'legendary' && item?.exalted === true) rMult = 4.3;
  price *= rMult;

  // Socket bonus (+18% per socket)
  const sockCount = socketsOf(item).length;
  if (sockCount > 0) price *= 1 + sockCount * 0.18;

  // Curse discount (slightly less for Damned high-roll pieces)
  if (isCursed(item)) price *= isDamned(item) ? 0.95 : 0.88;

  // Optional `items-quality` mod scaling
  price *= marketQualityMultiplier(itemQualityOf(item), qualityEnabled);

  // Regional crisis economy
  const eco = getRegionEconomyMultipliers(regionIndex);
  const crisisMult = item?.group === 'Weapons' || item?.group === 'Armor' ? eco.weaponsArmor : eco.general;
  price *= crisisMult;

  // Seller personality markup + gentle ±10% haggle variance
  price *= TRAIT_MARKUP[sellerTrait] ?? 1.0;
  price *= 0.9 + Math.max(0, Math.min(1, rng())) * 0.2;
  price *= OFFLINE_MARKET_TUNING.priceScale;

  // Tier floors to guarantee prestigious endgame gold sinks
  const scale = OFFLINE_MARKET_TUNING.priceScale;
  if (tier === 'legendary') {
    price = Math.max(price, (metal >= 9 ? 380_000 : 165_000) * scale);
  } else if (tier === 'rare' && metal >= 9) {
    price = Math.max(price, 75_000 * scale);
  } else if (tier === 'rare' && metal >= 7) {
    price = Math.max(price, 40_000 * scale);
  }

  return Math.min(Math.round(SOFT_PRICE_CAP * Math.max(1, scale)), roundMarketGold(price));
}

/**
 * Computes the notice board asking price (in gold) for a local artisan `Crafted` piece.
 * Never mutates `item.value`.
 * @param {any} item
 * @param {any} recipe
 * @param {{ regionIndex?: number, qualityEnabled?: boolean, rng?: () => number }} [opts]
 */
export function computeCraftedMarketPrice(
  item,
  recipe,
  { regionIndex = 0, qualityEnabled = isQualityEnabled(), rng = Math.random } = {},
) {
  const eco = getRegionEconomyMultipliers(regionIndex);
  const tier = Math.max(1, Math.min(7, Number(recipe?.tier) || 1));
  const q = Math.max(0, Math.min(4, Number(item?.quality ?? 1)));
  const jitter = 0.92 + Math.max(0, Math.min(1, rng())) * 0.16;
  const scale = OFFLINE_MARKET_TUNING.priceScale;

  // Orange Master's Work: bespoke 3-affix Legendary build piece
  if (isMasterWork(item)) {
    const mwBase = 280_000 + tier * 68_000;
    const qMult = qualityEnabled ? 1.15 : 1.0;
    const ecoMult = item?.group === 'Weapons' || item?.group === 'Armor' ? eco.weaponsArmor : eco.general;
    return Math.min(
      Math.round(SOFT_PRICE_CAP * Math.max(1, scale)),
      roundMarketGold(Math.max(280_000 * scale, mwBase * qMult * ecoMult * jitter * scale)),
    );
  }

  const kind = recipe?.kind ?? '';
  let price = 2_000;
  let ecoMult = eco.general;

  if (kind === 'dish') {
    const baseDish = 900 + tier * 420;
    const chefMult = item?.chef ? 1.55 : item?.noRot ? 1.35 : 1.0;
    price = baseDish * chefMult;
    ecoMult = eco.foodLodging;
  } else if (kind === 'furniture') {
    const isStone = recipe?.profession === 'masonry';
    price = (isStone ? 3_200 : 1_800) + tier * 950 + q * (isStone ? 2_200 : 1_400);
  } else if (kind === 'kit') {
    const qMult = q >= 4 ? 2.6 : q === 3 ? 1.9 : q === 2 ? 1.3 : 1.0;
    price = (1_100 + tier * 1_050) * qMult;
    ecoMult = eco.weaponsArmor;
  } else if (kind === 'tool') {
    const qMult = q >= 4 ? 2.2 : q === 3 ? 1.65 : q === 2 ? 1.25 : 1.0;
    price = (1_500 + tier * 850) * qMult;
  } else {
    // Weapons, Armor, Staves, Bows, Leather, Clothing, Jewellery
    const metal = itemMetalTier(item);
    let base = metal >= 0 ? METAL_BASE_GOLD[metal] : 2_000 + tier * tier * 1_350;
    if (kind === 'jewel') base = Math.max(base, 12_000 + tier * 4_500);
    if (kind === 'garment') base = Math.max(base, 3_200 + tier * 1_400);

    const craftQMult = q >= 4 ? 2.45 : q === 3 ? 1.55 : q === 2 ? 1.15 : 0.9;
    price = base * craftQMult;

    if (qualityEnabled && (item?.group === 'Weapons' || item?.group === 'Armor')) {
      const iqBonus = q >= 4 ? 1.65 : q === 3 ? 1.35 : q === 2 ? 1.15 : 1.0;
      price *= iqBonus;
    }
    ecoMult = item?.group === 'Weapons' || item?.group === 'Armor' ? eco.weaponsArmor : eco.general;
  }

  return Math.min(
    Math.round(SOFT_PRICE_CAP * Math.max(1, scale)),
    roundMarketGold(price * ecoMult * jitter * scale),
  );
}

/**
 * Computes unit gold price for a local harvester's `Material` listing.
 * @param {string} materialKey
 * @param {{ regionIndex?: number, isHomeRegional?: boolean, rng?: () => number }} [opts]
 */
export function computeMaterialUnitPrice(
  materialKey,
  { regionIndex = 0, isHomeRegional = false, rng = Math.random } = {},
) {
  const info = material(materialKey);
  const tier = Math.max(1, Math.min(6, Number(info?.tier) || 1));
  let unit = MATERIAL_UNIT_BASE[tier] ?? 100;

  // Regional abundance vs scarcity
  unit *= isHomeRegional ? 0.88 : 1.15;

  const eco = getRegionEconomyMultipliers(regionIndex);
  const fam = info?.family ?? '';
  if (fam === 'ore' || fam === 'ingot' || fam === 'metals' || materialKey.startsWith('ore:') || materialKey.startsWith('ingot:') || materialKey.startsWith('metal:')) {
    unit *= eco.weaponsArmor;
  } else if (fam === 'herb' || materialKey.startsWith('p1:') || materialKey.startsWith('p2:') || materialKey.startsWith('p3:')) {
    unit *= eco.potionsAlch;
  } else if (fam === 'food' || materialKey.startsWith('food:')) {
    unit *= eco.foodLodging;
  } else {
    unit *= eco.general;
  }

  unit *= 0.9 + Math.max(0, Math.min(1, rng())) * 0.2;
  unit *= OFFLINE_MARKET_TUNING.priceScale;
  return Math.max(15, Math.round(unit));
}

function deterministicHashInt(seed, mod) {
  const s = String(seed ?? '0');
  let h = 2166136261;
  for (let i = 0; i < s.length; i++) {
    h ^= s.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return (h >>> 0) % Math.max(1, mod);
}

/**
 * Computes courier fee and in-game delivery time between origin and destination.
 * Same region + same town = instant & free.
 * @param {{
 *   originRegion: number,
 *   originTown?: string,
 *   originPixel?: { x: number, y: number } | number[] | null,
 *   destRegion: number,
 *   destTown?: string,
 *   destPixel?: { x: number, y: number } | number[] | null,
 *   totalGold: number,
 *   units?: number,
 *   hubs?: Record<string|number, number[]> | null,
 *   seed?: string|number,
 * }} args
 */
export function computeOfflineCourierQuote({
  originRegion,
  originTown = '',
  originPixel = null,
  destRegion,
  destTown = '',
  destPixel = null,
  totalGold = 0,
  units = 1,
  hubs = null,
  seed = 0,
}) {
  const sameRegion = originRegion === destRegion;
  const sameTown =
    sameRegion &&
    String(originTown || '').trim().toLowerCase() === String(destTown || '').trim().toLowerCase();

  if (sameTown) {
    return { fee: 0, minutes: 0, instant: true, crisisHazard: false, distancePx: 0 };
  }

  const toPt = (p) => {
    if (!p) return null;
    if (Array.isArray(p) && p.length >= 2 && Number.isFinite(p[0]) && Number.isFinite(p[1])) {
      return { x: p[0], y: p[1] };
    }
    if (typeof p === 'object' && Number.isFinite(p.x) && Number.isFinite(p.y)) {
      return { x: p.x, y: p.y };
    }
    return null;
  };

  let dist = 0;
  let minutes = 0;
  let fee = 0;

  if (sameRegion) {
    const a = toPt(originPixel);
    const b = toPt(destPixel);
    dist = a && b ? Math.max(8, roadPixels(a, b)) : 18 + deterministicHashInt(`${seed}:${originTown}:${destTown}`, 58);
    const norm = Math.max(0, Math.min(1, (dist - 10) / 80));
    const minM = OFFLINE_MARKET_TUNING.sameRegionHoursMin * 60;
    const maxM = Math.max(minM, OFFLINE_MARKET_TUNING.sameRegionHoursMax * 60);
    minutes = Math.round(minM + norm * (maxM - minM));
    fee = Math.max(150, Math.round(dist * 18 + Math.max(0, totalGold) * OFFLINE_MARKET_TUNING.courierInsuranceSamePct));
  } else {
    const a = toPt(hubs?.[originRegion]) ?? toPt(originPixel);
    const b = toPt(hubs?.[destRegion]) ?? toPt(destPixel);
    dist = a && b ? Math.max(30, roadPixels(a, b)) : 85 + deterministicHashInt(`${seed}:${originRegion}:${destRegion}`, 90);
    const norm = Math.max(0, Math.min(1, (dist - 30) / 220));
    const minM = OFFLINE_MARKET_TUNING.neighborDaysMin * 1440;
    const maxM = Math.max(minM, OFFLINE_MARKET_TUNING.neighborDaysMax * 1440);
    minutes = Math.round(minM + norm * (maxM - minM));
    fee = Math.max(
      450,
      Math.round(
        dist * 28 +
          Math.ceil(Math.max(1, units) / 10) * 60 +
          Math.max(0, totalGold) * OFFLINE_MARKET_TUNING.courierInsuranceNeighborPct,
      ),
    );
  }

  const originCrisis = getRegionState(originRegion)?.crisis;
  const destCrisis = getRegionState(destRegion)?.crisis;
  const crisisHazard =
    originCrisis === CRISIS_TYPE.WAR ||
    originCrisis === CRISIS_TYPE.CIVIL_STRIFE ||
    destCrisis === CRISIS_TYPE.WAR ||
    destCrisis === CRISIS_TYPE.CIVIL_STRIFE;

  if (crisisHazard) {
    fee = Math.round(fee * 1.35);
    minutes = Math.round(minutes * 1.35);
  }

  return {
    fee: roundMarketGold(fee),
    minutes: Math.max(60, Math.round(minutes)),
    instant: false,
    crisisHazard,
    distancePx: dist,
  };
}
