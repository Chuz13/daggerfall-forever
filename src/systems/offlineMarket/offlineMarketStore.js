// @ts-check
// ═══════════════════════════════════════════════════════════════════
// OFFLINE NOTICE BOARD MARKET — STORE, SIMULATOR & DELIVERY PIPELINE
//
// Persists regional listings, pending LT delve queues, active Phase-2-ready
// courier deliveries, and price history under `registerModSaveData`.
// Strictly zero DOM dependencies; safe to import and test in Node.
// ═══════════════════════════════════════════════════════════════════

import { registerModSaveData } from '../modSaveData.js';
import { addItem } from '../inventory.js';
import { isCraftedFurniture, mintPiece } from '../smithItems.js';
import { rarityOf } from '../loot/lootRarity.js';
import { isMasterWork } from '../../net/masterLaw.js';
import { recipeById } from '../../net/recipeLaw.js';
import { getRegionNeighbors } from '../living/tamrielNeighbors.js';
import {
  registerAdventurerDelveListener,
  tickAdventurerSimulation,
  ensureAdventurerPool,
  getRegionalDungeonDescriptor,
  ADVENTURER_STATUS,
  ILIAC_BAY_DUNGEON_SLOTS,
} from '../living/adventurerSim.js';
import { LivingTamrielConfig, PRESENCE } from '../living/livingConfig.js';
import { getRegionProsperityShift } from '../living/settlementProsperity.js';
import { ensureRegionChapterRecords } from '../offlineChapters.js';
import { chapterBandOf } from '../../net/npcChapterLaw.js';
import { REGION_NAMES } from '../../formats/mapsTables.js';
import { recordWorldEvent } from '../gameLog.js';
import { t } from '../textManager.js';
import { registerMinuteTickHook } from '../worldTick.js';
import {
  OFFLINE_MARKET_TUNING,
  isOfflineMarketActive,
  offlineMarketDensityMult,
  offlineMarketReachMode,
} from './offlineMarketConfig.js';
import {
  computeGoodMarketPrice,
  computeCraftedMarketPrice,
  computeMaterialUnitPrice,
  computeOfflineCourierQuote,
  offlineMarketEffectivePrice,
  itemMetalTier,
} from './offlineMarketPricing.js';
import {
  mintAdventurerMarketItem,
  generateArtisanMaterialListings,
  mintArtisanCraftedListing,
} from './offlineMarketMint.js';

const MAX_PENDING_DELVES_PER_REGION = 12;
const MAX_DELIVERED_HISTORY = 15;
const MAX_PRICE_HISTORY_DAYS = 14;
const MAX_RECENT_TRADES = 20;
const MAX_CATCHUP_DAYS = 3;

const WAYFARER_NAMES = Object.freeze([
  'Roving Peddler', 'Wandering Sellsword', 'Wayward Scholar', 'Dust-Road Relic Hunter',
  'Iliac Smuggler', 'Borderland Scout', 'Traveling Collector', 'Retired Blade',
]);

let _state = createFreshState();
let _hasInTransit = false;
let _seq = 1;
/** @type {{ playerEntity?: any, creditStore?: Function|null, say?: Function|null, saveSoon?: any }|null} */
let _runtime = null;

function createFreshState() {
  return {
    version: 1,
    listingsByRegion: /** @type {Record<string, any[]>} */ ({}),
    pendingDelvesByRegion: /** @type {Record<string, any[]>} */ ({}),
    lastRefreshedDayByRegion: /** @type {Record<string, number>} */ ({}),
    deliveries: /** @type {any[]} */ ([]),
    priceHistory: /** @type {Record<string, Array<{ day: number, price: number, units: number }>>} */ ({}),
    recentTrades: /** @type {any[]} */ ([]),
  };
}

function recomputeInTransitFlag() {
  _hasInTransit = _state.deliveries.some((d) => d && d.status === 'in_transit');
}

function sanitizeState(raw) {
  const out = createFreshState();
  if (!raw || typeof raw !== 'object') return out;
  if (raw.listingsByRegion && typeof raw.listingsByRegion === 'object') {
    for (const [k, list] of Object.entries(raw.listingsByRegion)) {
      if (Array.isArray(list)) out.listingsByRegion[String(k)] = list.filter((x) => x && typeof x === 'object' && x.id);
    }
  }
  if (raw.pendingDelvesByRegion && typeof raw.pendingDelvesByRegion === 'object') {
    for (const [k, list] of Object.entries(raw.pendingDelvesByRegion)) {
      if (Array.isArray(list)) out.pendingDelvesByRegion[String(k)] = list.slice(-MAX_PENDING_DELVES_PER_REGION);
    }
  }
  if (raw.lastRefreshedDayByRegion && typeof raw.lastRefreshedDayByRegion === 'object') {
    for (const [k, v] of Object.entries(raw.lastRefreshedDayByRegion)) {
      if (Number.isFinite(Number(v))) out.lastRefreshedDayByRegion[String(k)] = Math.floor(Number(v));
    }
  }
  if (Array.isArray(raw.deliveries)) {
    out.deliveries = raw.deliveries.filter((d) => d && typeof d === 'object' && d.id);
  }
  if (raw.priceHistory && typeof raw.priceHistory === 'object') {
    for (const [k, list] of Object.entries(raw.priceHistory)) {
      if (Array.isArray(list)) out.priceHistory[String(k)] = list.slice(-MAX_PRICE_HISTORY_DAYS);
    }
  }
  if (Array.isArray(raw.recentTrades)) {
    out.recentTrades = raw.recentTrades.slice(0, MAX_RECENT_TRADES);
  }
  return out;
}

function makeListingId(prefix, regionIndex, day) {
  _seq = (_seq + 1) & 0xffffff;
  return `${prefix}_${regionIndex}_${day}_${_seq.toString(36)}`;
}

function gameDayOf(worldMin) {
  return Math.max(1, Math.floor((Number.isFinite(worldMin) ? worldMin : 0) / 1440) + 1);
}

/** O(1) check for worldTick.js per-minute fast-path. */
export function hasInTransitOfflineDeliveries() {
  return _hasInTransit;
}

let _tickHookUnsub = null;
let _delveHookUnsub = null;

function ensureDelveHook() {
  if (!_delveHookUnsub) {
    _delveHookUnsub = registerAdventurerDelveListener(onAdventurerDelveCleared);
  }
}

/** Bind live host callbacks so worldTick.js can auto-deliver couriers seamlessly. */
export function bindOfflineMarketRuntime(ctx) {
  _runtime = ctx || null;
  ensureDelveHook();
  if (!_tickHookUnsub) {
    _tickHookUnsub = registerMinuteTickHook((gameMinute) => {
      if (_hasInTransit) pollOfflineMarketDeliveries(gameMinute);
    });
  }
}

/** Returns active regions visible on a notice board in `currentRegion`. */
export function getOfflineMarketRegions(currentRegion) {
  const r = Math.max(0, Math.min(70, Math.trunc(Number(currentRegion) || 0)));
  if (offlineMarketReachMode() === 'region') return [r];
  const neighbors = getRegionNeighbors(r) || [];
  return [...new Set([r, ...neighbors.filter((n) => Number.isInteger(n) && n >= 0 && n <= 70)])];
}

function pickOriginTown(regionIndex, activeTown, hubs) {
  const regName = REGION_NAMES[regionIndex] ?? `Region ${regionIndex}`;
  if (activeTown && activeTown.region === regionIndex && activeTown.name) {
    return { town: activeTown.name, pixel: activeTown.pixel ?? null };
  }
  const hubPx = hubs?.[regionIndex] ?? null;
  return {
    town: `${regName} Trade Post`,
    pixel: Array.isArray(hubPx) && hubPx.length >= 2 ? { x: hubPx[0], y: hubPx[1] } : null,
  };
}

function expiryMinutesFor(kind, item, rng) {
  /** @type {number} */
  let minD = OFFLINE_MARKET_TUNING.commonExpiryMinDays;
  /** @type {number} */
  let maxD = OFFLINE_MARKET_TUNING.commonExpiryMaxDays;
  if (kind === 'material') {
    minD = OFFLINE_MARKET_TUNING.materialsExpiryMinDays;
    maxD = OFFLINE_MARKET_TUNING.materialsExpiryMaxDays;
  } else if (item) {
    const tier = rarityOf(item);
    const metal = itemMetalTier(item);
    if (tier === 'legendary' || isMasterWork(item) || (tier === 'rare' && metal >= 9) || Number(item.quality) >= 4 || Number(item.itemQuality) >= 4) {
      minD = OFFLINE_MARKET_TUNING.topExpiryMinDays;
      maxD = OFFLINE_MARKET_TUNING.topExpiryMaxDays;
    }
  }
  const lo = Math.max(1, Math.min(minD, maxD));
  const hi = Math.max(lo, maxD);
  const days = lo + Math.floor(rng() * (hi - lo + 1));
  return Math.max(1440, Math.round(days * 1440 * OFFLINE_MARKET_TUNING.expiryScale));
}

function listingPrestigeScore(l) {
  if (l.kind === 'material') return l.price * l.units;
  const item = l.item;
  if (!item) return l.price;
  const tier = rarityOf(item);
  const metal = itemMetalTier(item);
  let score = l.price;
  if (tier === 'legendary' || isMasterWork(item)) score += 10_000_000;
  else if (metal >= 9) score += 2_000_000;
  else if (metal >= 7) score += 500_000;
  return score;
}

function enforceCategoryCap(list, kind, cap) {
  const same = list.filter((l) => l.kind === kind);
  if (same.length <= cap) return list;
  const toDrop = same.length - cap;
  const ranked = [...same].sort((a, b) => listingPrestigeScore(a) - listingPrestigeScore(b) || a.createdAtMin - b.createdAtMin);
  const dropIds = new Set(ranked.slice(0, toDrop).map((l) => l.id));
  return list.filter((l) => !dropIds.has(l.id));
}

function recordPriceSample(materialKey, day, price, units) {
  const arr = (_state.priceHistory[materialKey] ??= []);
  const existing = arr.find((r) => r.day === day);
  if (existing) {
    existing.units += units;
    existing.price = Math.round((existing.price + price) / 2);
  } else {
    arr.push({ day, price, units });
    if (arr.length > MAX_PRICE_HISTORY_DAYS) arr.shift();
  }
}

function getBestChapterBand(regionIndex, worldMin) {
  try {
    const records = ensureRegionChapterRecords(regionIndex, worldMin);
    if (!Array.isArray(records) || !records.length) return 'steady';
    let best = 0;
    for (const r of records) {
      const s = Number(r?.strength) || 50;
      if (s > best) best = s;
    }
    return chapterBandOf(best)?.band ?? 'steady';
  } catch {
    return 'steady';
  }
}

/** Handles successful LT adventurer dungeon clears by queuing lightweight delve metadata. */
function onAdventurerDelveCleared(info) {
  if (!isOfflineMarketActive() || !info?.adv) return;
  const regIdx = info.regionIndex;
  if (!Number.isInteger(regIdx) || regIdx < 0 || regIdx > 70) return;

  const traitBonus =
    info.adv.trait === 'MERCENARY' ? 0.16 : info.adv.trait === 'CUTTHROAT' ? 0.12 : info.adv.trait === 'CAUTIOUS' ? -0.1 : 0;
  const chance = Math.max(0, Math.min(1, OFFLINE_MARKET_TUNING.delveListChance + traitBonus));
  const guaranteed = info.tierUp || (info.adv.level >= 25 && Math.random() < 0.7);
  if (!guaranteed && Math.random() > chance) return;

  const key = String(regIdx);
  const queue = (_state.pendingDelvesByRegion[key] ??= []);
  queue.push({
    adv: { ...info.adv },
    dungeonName: info.dungeonName || 'Unknown Ruin',
    dungeonType: info.dungeonType || 'Labyrinth',
    tierUp: Boolean(info.tierUp),
    simDay: info.simDay || 0,
  });
  if (queue.length > MAX_PENDING_DELVES_PER_REGION) queue.shift();
}

/**
 * Lazily populates and prunes a single region's notice board listings up to `worldMin`.
 * @param {number} regionIndex
 * @param {number} worldMin
 * @param {{ maps?: any, hubs?: Record<string|number, number[]>|null, activeTown?: { region: number, name: string, pixel?: any }|null, rng?: () => number, force?: boolean }} [opts]
 */
export function ensureRegionMarketPopulated(
  regionIndex,
  worldMin,
  { maps = null, hubs = null, activeTown = null, rng = Math.random, force = false } = {},
) {
  ensureDelveHook();
  const key = String(regionIndex);
  const nowMin = Math.max(0, Math.floor(Number(worldMin) || 0));
  const day = gameDayOf(nowMin);
  let list = (_state.listingsByRegion[key] ??= []);

  // 1. Prune expired listings
  list = list.filter((l) => l && Number(l.expiresAtMin) > nowMin);

  const origin = pickOriginTown(regionIndex, activeTown, hubs);
  const prosperityShift = getRegionProsperityShift(regionIndex);
  const chapterBand = getBestChapterBand(regionIndex, nowMin);

  // 2. Materialize pending LT adventurer delves
  const queue = _state.pendingDelvesByRegion[key];
  if (Array.isArray(queue) && queue.length > 0) {
    while (queue.length > 0) {
      const delve = queue.shift();
      const maxItems =
        delve.tierUp || (delve.adv?.level ?? 1) >= 25
          ? OFFLINE_MARKET_TUNING.delveEliteMaxItems
          : OFFLINE_MARKET_TUNING.delveMaxItems;
      const minItems = Math.max(1, Math.min(OFFLINE_MARKET_TUNING.delveMinItems, maxItems));
      const count = minItems + Math.floor(rng() * (maxItems - minItems + 1));
      for (let i = 0; i < count; i++) {
        const item = mintAdventurerMarketItem({
          adv: delve.adv,
          dungeonType: delve.dungeonType,
          regionIndex,
          rng,
        });
        if (!item) continue;
        const price = computeGoodMarketPrice(item, { regionIndex, sellerTrait: delve.adv.trait, rng });
        const ttl = expiryMinutesFor('good', item, rng);
        list.push({
          id: makeListingId('good', regionIndex, day),
          kind: 'good',
          region: regionIndex,
          originTown: origin.town,
          originPixel: origin.pixel,
          sellerName: delve.adv.name,
          sellerType: 'adventurer',
          sellerTrait: delve.adv.trait,
          provenanceText: delve.dungeonName,
          item,
          price,
          units: 1,
          createdAtMin: nowMin,
          expiresAtMin: nowMin + ttl,
        });
      }
    }
  }

  // 3. Daily refresh: Wayfarers + local Artisans (materials + crafted)
  const lastDay = _state.lastRefreshedDayByRegion[key] ?? 0;
  const elapsed = force ? 1 : Math.min(MAX_CATCHUP_DAYS, Math.max(0, day - lastDay));
  if (elapsed > 0) {
    // Seed initial LT adventurer spoils on a region's very first board opening
    if (lastDay === 0 && Number(LivingTamrielConfig.adventurers) !== PRESENCE.OFF) {
      const pool = ensureAdventurerPool(rng);
      const localAdvs = pool
        .filter((a) => a && a.status !== ADVENTURER_STATUS.DEAD && a.currentRegion === regionIndex)
        .sort((a, b) => (b.level || 1) - (a.level || 1));
      const seeded = [];
      if (localAdvs.length > 0) seeded.push(localAdvs[0]);
      if (localAdvs.length > 2) {
        const other = localAdvs[1 + Math.floor(rng() * (localAdvs.length - 1))];
        if (other && other !== seeded[0]) seeded.push(other);
      }
      for (const adv of seeded) {
        const slot = Math.floor(rng() * ILIAC_BAY_DUNGEON_SLOTS);
        const desc = getRegionalDungeonDescriptor(regionIndex, slot);
        const item = mintAdventurerMarketItem({ adv, dungeonType: desc.type, regionIndex, rng });
        if (!item) continue;
        const price = computeGoodMarketPrice(item, { regionIndex, sellerTrait: adv.trait, rng });
        const ttl = expiryMinutesFor('good', item, rng);
        list.push({
          id: makeListingId('good', regionIndex, day),
          kind: 'good',
          region: regionIndex,
          originTown: origin.town,
          originPixel: origin.pixel,
          sellerName: adv.name,
          sellerType: 'adventurer',
          sellerTrait: adv.trait,
          provenanceText: desc.name,
          item,
          price,
          units: 1,
          createdAtMin: nowMin,
          expiresAtMin: nowMin + ttl,
        });
      }
    }

    for (let d = 0; d < elapsed; d++) {
      // Wayfarer listings (always 1..N per region even if LT adventurers are ON or OFF)
      const activeWayfarers = list.filter((l) => l.kind === 'good' && l.sellerType === 'wayfarer').length;
      const targetWayfarers = Math.max(0, Math.round(OFFLINE_MARKET_TUNING.wayfarerPerRegion));
      for (let w = activeWayfarers; w < targetWayfarers; w++) {
        const level = 6 + Math.floor(rng() * 34); // Lv 6..39 traveler finds
        const gearTier = Math.min(9, Math.floor(level / 5) + 1);
        const item = mintAdventurerMarketItem({ adv: { level, gearTier }, dungeonType: 'Labyrinth', regionIndex, rng });
        if (!item) continue;
        const wName = WAYFARER_NAMES[Math.floor(rng() * WAYFARER_NAMES.length)];
        const price = computeGoodMarketPrice(item, { regionIndex, sellerTrait: 'WAYFARER', rng });
        const ttl = expiryMinutesFor('good', item, rng);
        list.push({
          id: makeListingId('way', regionIndex, day),
          kind: 'good',
          region: regionIndex,
          originTown: origin.town,
          originPixel: origin.pixel,
          sellerName: wName,
          sellerType: 'wayfarer',
          sellerTrait: 'WAYFARER',
          provenanceText: t('market.offline.wayfarerOrigin', 'Passing traveler'),
          item,
          price,
          units: 1,
          createdAtMin: nowMin,
          expiresAtMin: nowMin + ttl,
        });
      }

      // Local harvester Materials (Wave 6B regional + climate)
      const climates = maps?.getRegionClimates?.(regionIndex);
      const mats = generateArtisanMaterialListings({
        regionIndex,
        climates: Array.isArray(climates) && climates.length ? climates : undefined,
        rng,
      });
      for (const m of mats) {
        const unitPrice = computeMaterialUnitPrice(m.material, {
          regionIndex,
          isHomeRegional: m.isHomeRegional,
          rng,
        });
        const ttl = expiryMinutesFor('material', null, rng);
        list.push({
          id: makeListingId('mat', regionIndex, day),
          kind: 'material',
          region: regionIndex,
          originTown: origin.town,
          originPixel: origin.pixel,
          sellerName: m.sellerName,
          sellerType: 'artisan',
          isHomeRegional: m.isHomeRegional,
          material: m.material,
          tier: m.tier,
          units: m.units,
          price: unitPrice,
          createdAtMin: nowMin,
          expiresAtMin: nowMin + ttl,
        });
        recordPriceSample(m.material, day, unitPrice, m.units);
      }

      // Local artisan Crafted (Smith/Carpenter/Outfitter/Jeweller + minor Cook/Mason)
      const minCr = Math.max(0, Math.round(OFFLINE_MARKET_TUNING.artisanCraftedMin));
      const maxCr = Math.max(minCr, Math.round(OFFLINE_MARKET_TUNING.artisanCraftedMax));
      const craftedCount = minCr + Math.floor(rng() * (maxCr - minCr + 1));
      for (let c = 0; c < craftedCount; c++) {
        const made = mintArtisanCraftedListing({ regionIndex, prosperityShift, chapterBand, rng });
        if (!made) continue;
        const price = computeCraftedMarketPrice(made.item, made.recipe, { regionIndex, rng });
        const ttl = expiryMinutesFor('crafted', made.item, rng);
        list.push({
          id: makeListingId('crf', regionIndex, day),
          kind: 'crafted',
          region: regionIndex,
          originTown: origin.town,
          originPixel: origin.pixel,
          sellerName: made.artisanName,
          sellerType: 'artisan',
          profession: made.profession,
          piece: made.pieceRecord,
          item: made.item,
          recipeId: made.recipe.id,
          price,
          units: 1,
          createdAtMin: nowMin,
          expiresAtMin: nowMin + ttl,
        });
      }
    }
    _state.lastRefreshedDayByRegion[key] = day;
  }

  // 4. Enforce per-region category caps (protecting Daedric / Legendary / Master's Work)
  const mult = offlineMarketDensityMult();
  list = enforceCategoryCap(list, 'good', Math.max(2, Math.round(OFFLINE_MARKET_TUNING.goodsCap * mult)));
  list = enforceCategoryCap(list, 'crafted', Math.max(2, Math.round(OFFLINE_MARKET_TUNING.craftedCap * mult)));
  list = enforceCategoryCap(list, 'material', Math.max(2, Math.round(OFFLINE_MARKET_TUNING.materialsCap * mult)));

  _state.listingsByRegion[key] = list;
  return list;
}

/**
 * Reads the full offline market view for the player's current notice board,
 * attaching live courier quotes relative to `(currentRegion, currentTown, currentPixel)`.
 */
export function readOfflineMarket({
  currentRegion,
  currentTown = '',
  currentPixel = null,
  hubs = null,
  worldMin = 0,
  maps = null,
}) {
  const regions = getOfflineMarketRegions(currentRegion);
  const goods = [];
  const crafted = [];
  const materials = [];

  for (const r of regions) {
    const activeTown = r === currentRegion ? { region: r, name: currentTown, pixel: currentPixel } : null;
    const rows = ensureRegionMarketPopulated(r, worldMin, { maps, hubs, activeTown });
    for (const row of rows) {
      const courier = computeOfflineCourierQuote({
        originRegion: row.region,
        originTown: row.originTown,
        originPixel: row.originPixel,
        destRegion: currentRegion,
        destTown: currentTown,
        destPixel: currentPixel,
        totalGold: row.kind === 'material' ? row.price * row.units : row.price,
        units: row.units ?? 1,
        hubs,
        seed: row.id,
      });
      const enriched = { ...row, courier };
      if (row.kind === 'good') goods.push(enriched);
      else if (row.kind === 'crafted') crafted.push(enriched);
      else if (row.kind === 'material') materials.push(enriched);
    }
  }

  return {
    regions,
    goods,
    crafted,
    materials,
    deliveries: _state.deliveries.filter((d) => d.status === 'in_transit'),
    history: buildPriceHistorySummary(gameDayOf(worldMin)),
    recentTrades: [..._state.recentTrades],
  };
}

function buildPriceHistorySummary(today) {
  const out = [];
  for (const [materialKey, rows] of Object.entries(_state.priceHistory)) {
    const line = [];
    let totalUnits = 0;
    const prices = [];
    for (let d = today - 6; d <= today; d++) {
      const hit = rows.find((r) => r.day === d);
      if (hit) {
        line.push(hit.price);
        prices.push(hit.price);
        totalUnits += hit.units;
      } else {
        line.push(null);
      }
    }
    if (totalUnits > 0 && prices.length > 0) {
      prices.sort((a, b) => a - b);
      const mid = Math.floor(prices.length / 2);
      const median = prices.length % 2 ? prices[mid] : Math.round((prices[mid - 1] + prices[mid]) / 2);
      out.push({ material: materialKey, units: totalUnits, median, line });
    }
  }
  return out.sort((a, b) => b.units - a.units);
}

function grantDeliveredPayload(entry, { playerEntity, creditStore, say }) {
  if (entry.kind === 'material') {
    if (typeof creditStore === 'function') {
      const res = creditStore(entry.material, entry.units, 'bought');
      if (res && res.ok === false) return false;
    }
    if (typeof say === 'function') {
      say(t('market.offline.courierArrived', 'A courier has delivered {name}.', { name: entry.label }));
    }
    recordWorldEvent('economy', `Delivered ${entry.label}`);
    return true;
  }

  let it = entry.item;
  if (!it && entry.piece?.provenance) {
    it = mintPiece(entry.piece, entry.piece.provenance);
  }
  if (!it || !playerEntity) return false;
  delete it.equipSlot;
  it.isIdentified = true;

  if (isCraftedFurniture(it)) {
    (playerEntity.furnishings ??= []).push(it);
  } else {
    addItem((playerEntity.items ??= []), it, 'back');
  }
  if (typeof say === 'function') {
    say(t('market.offline.courierArrived', 'A courier has delivered {name}.', { name: entry.label }));
  }
  recordWorldEvent('economy', `Delivered ${entry.label}`);
  return true;
}

/**
 * Purchases a listing from the offline market for gold (purse -> letters -> bank).
 * Instant when same town & region; otherwise dispatches a Phase-2-ready courier delivery.
 */
export function buyOfflineListing({
  listingId,
  units = 1,
  currentRegion,
  currentTown = '',
  currentPixel = null,
  hubs = null,
  worldMin = 0,
  playerEntity = null,
  wallet = null,
  creditStore = null,
  say = null,
  saveSoon = null,
  label = 'item',
}) {
  if (!listingId) return { ok: false, error: 'Missing listing.' };
  let foundRegionKey = null;
  let foundIdx = -1;
  for (const [rk, list] of Object.entries(_state.listingsByRegion)) {
    const idx = list.findIndex((l) => l.id === listingId);
    if (idx >= 0) {
      foundRegionKey = rk;
      foundIdx = idx;
      break;
    }
  }
  if (foundRegionKey == null || foundIdx < 0) {
    return { ok: false, error: t('market.offline.gone', 'That listing is no longer on the board.') };
  }

  const listing = _state.listingsByRegion[foundRegionKey][foundIdx];
  const nowMin = Math.max(0, Math.floor(Number(worldMin) || 0));
  if (Number(listing.expiresAtMin) <= nowMin) {
    _state.listingsByRegion[foundRegionKey].splice(foundIdx, 1);
    return { ok: false, error: t('market.offline.gone', 'That listing is no longer on the board.') };
  }

  const qty = listing.kind === 'material' ? Math.max(1, Math.min(listing.units, Math.trunc(Number(units) || 1))) : 1;
  const unitPrice = offlineMarketEffectivePrice(listing, playerEntity);
  const itemTotal = unitPrice * qty;
  const courier = computeOfflineCourierQuote({
    originRegion: listing.region,
    originTown: listing.originTown,
    originPixel: listing.originPixel,
    destRegion: currentRegion,
    destTown: currentTown,
    destPixel: currentPixel,
    totalGold: itemTotal,
    units: qty,
    hubs,
    seed: listing.id,
  });
  const total = itemTotal + courier.fee;

  if (typeof wallet !== 'function') return { ok: false, error: 'No purse available.' };
  const w = wallet(currentRegion);
  if (!w || w.gold() < total) {
    return { ok: false, error: t('market.offline.noGold', 'You do not have enough gold for this purchase and courier fee.') };
  }

  const undo = w.pay(total);

  // Build frozen delivery payload (Phase-2 ready schema)
  const payload = {
    id: makeListingId('dlv', currentRegion, gameDayOf(nowMin)),
    kind: listing.kind,
    item: listing.item ? JSON.parse(JSON.stringify(listing.item)) : null,
    piece: listing.piece ? { ...listing.piece } : null,
    material: listing.material ?? null,
    units: qty,
    label,
    pricePaid: itemTotal,
    courierFee: courier.fee,
    sellerName: listing.sellerName,
    sellerType: listing.sellerType,
    originRegion: listing.region,
    originTown: listing.originTown,
    destRegion: currentRegion,
    destTown: currentTown,
    routeRegions: listing.region === currentRegion ? [currentRegion] : [listing.region, currentRegion],
    dispatchedAtMin: nowMin,
    arrivesAtMin: nowMin + courier.minutes,
    crisisHazard: courier.crisisHazard,
    status: courier.instant ? 'delivered' : 'in_transit',
    interceptData: null, // Reserved for Phase 2: courier interception & investigation
  };

  if (courier.instant) {
    const ok = grantDeliveredPayload(payload, { playerEntity, creditStore, say });
    if (!ok) {
      if (typeof undo === 'function') undo();
      return { ok: false, error: 'Could not deliver item.' };
    }
  } else {
    _state.deliveries.push(payload);
    recomputeInTransitFlag();
    recordWorldEvent('economy', `Ordered ${label} via courier (${courier.minutes}m ETA)`);
  }

  // Update listing stock
  if (listing.kind === 'material' && qty < listing.units) {
    listing.units -= qty;
  } else {
    _state.listingsByRegion[foundRegionKey].splice(foundIdx, 1);
  }

  _state.recentTrades.unshift({
    label,
    kind: listing.kind,
    units: qty,
    total,
    courierFee: courier.fee,
    day: gameDayOf(nowMin),
  });
  if (_state.recentTrades.length > MAX_RECENT_TRADES) _state.recentTrades.length = MAX_RECENT_TRADES;

  saveSoon?.changed?.();
  return {
    ok: true,
    instant: courier.instant,
    delivery: payload,
    total,
    courierFee: courier.fee,
    minutes: courier.minutes,
    label,
  };
}

/**
 * Checks in-transit deliveries and completes any whose `arrivesAtMin <= worldMin`.
 * Safe to call every game minute (O(1) fast-path when `_hasInTransit` is false).
 */
export function pollOfflineMarketDeliveries(worldMin, ctx = null) {
  if (!_hasInTransit) return 0;
  const host = ctx ?? _runtime;
  if (!host?.playerEntity) return 0;
  const nowMin = Math.max(0, Math.floor(Number(worldMin) || 0));
  let delivered = 0;

  for (const d of _state.deliveries) {
    if (d.status !== 'in_transit' || Number(d.arrivesAtMin) > nowMin) continue;
    const ok = grantDeliveredPayload(d, host);
    if (ok) {
      d.status = 'delivered';
      delivered++;
    }
  }

  if (delivered > 0) {
    const inTransit = _state.deliveries.filter((d) => d.status === 'in_transit');
    const done = _state.deliveries.filter((d) => d.status !== 'in_transit').slice(-MAX_DELIVERED_HISTORY);
    _state.deliveries = [...done, ...inTransit];
    recomputeInTransitFlag();
    host.saveSoon?.changed?.();
  }
  return delivered;
}

/** Forces immediate delivery of all in-transit couriers (QA console command). */
export function forceDeliverAllOfflineMarket(worldMin, ctx = null) {
  for (const d of _state.deliveries) {
    if (d.status === 'in_transit') d.arrivesAtMin = Math.floor(Number(worldMin) || 0);
  }
  return pollOfflineMarketDeliveries(worldMin, ctx);
}

/** Clears listings for a region, or all regions when `regionIndex == null`. */
export function clearOfflineMarketListings(regionIndex = null) {
  if (regionIndex == null) {
    _state.listingsByRegion = {};
    _state.pendingDelvesByRegion = {};
    _state.lastRefreshedDayByRegion = {};
  } else {
    const k = String(regionIndex);
    delete _state.listingsByRegion[k];
    delete _state.pendingDelvesByRegion[k];
    delete _state.lastRefreshedDayByRegion[k];
  }
}

/** Returns a lightweight status summary for a region (+ neighbors). */
export function getOfflineMarketStatus(regionIndex, worldMin = 0) {
  const regions = getOfflineMarketRegions(regionIndex);
  const goods = [];
  const crafted = [];
  const materials = [];
  for (const r of regions) {
    for (const l of _state.listingsByRegion[String(r)] ?? []) {
      if (Number(l.expiresAtMin) <= worldMin) continue;
      if (l.kind === 'good') goods.push(l);
      else if (l.kind === 'crafted') crafted.push(l);
      else if (l.kind === 'material') materials.push(l);
    }
  }
  const daedric = goods.filter((l) => itemMetalTier(l.item) >= 9).length;
  const legendary = goods.filter((l) => rarityOf(l.item) === 'legendary').length;
  const exalted = goods.filter((l) => l.item?.exalted === true).length;
  const mastersWork = crafted.filter((l) => isMasterWork(l.item)).length;
  const cooks = crafted.filter((l) => l.profession === 'cooking').length;
  const masons = crafted.filter((l) => l.profession === 'masonry').length;
  return {
    active: isOfflineMarketActive(),
    reach: offlineMarketReachMode(),
    density: offlineMarketDensityMult(),
    regions,
    counts: {
      goods: goods.length,
      crafted: crafted.length,
      materials: materials.length,
      daedric,
      legendary,
      exalted,
      mastersWork,
      cooks,
      masons,
      inTransit: _state.deliveries.filter((d) => d.status === 'in_transit').length,
    },
    goods,
    crafted,
    materials,
    tuning: { ...OFFLINE_MARKET_TUNING },
  };
}

/**
 * Runs a fast multi-day simulation across the region (+ neighbors) for console QA balancing.
 * @param {number} days
 * @param {number} regionIndex
 * @param {number} startWorldMin
 * @param {{ maps?: any, hubs?: any, playerEntity?: any }} [opts]
 */
export function simulateOfflineMarketDays(days, regionIndex, startWorldMin = 0, { maps = null, hubs = null, playerEntity = null } = {}) {
  const stepDays = Math.max(1, Math.min(365, Math.trunc(Number(days) || 14)));
  const regions = getOfflineMarketRegions(regionIndex);
  const anchorMin = Math.max(0, Math.floor(Number(startWorldMin) || 0));
  const anchorDay = gameDayOf(anchorMin);
  let wm = anchorMin;

  for (let d = 0; d < stepDays; d++) {
    wm += 1440;
    tickAdventurerSimulation({ playerEntity });
    for (const r of regions) {
      ensureRegionMarketPopulated(r, wm, { maps, hubs });
    }
  }

  // Re-anchor simulated listings and price history back to `anchorMin` so live
  // `market list` displays realistic remaining durations instead of +stepDays.
  const deltaMin = wm - anchorMin;
  for (const r of regions) {
    const key = String(r);
    const list = _state.listingsByRegion[key];
    if (Array.isArray(list)) {
      _state.listingsByRegion[key] = list
        .filter((l) => Number(l.expiresAtMin) > wm)
        .map((l) => ({
          ...l,
          createdAtMin: Math.max(0, Math.floor(Number(l.createdAtMin) - deltaMin)),
          expiresAtMin: Math.max(anchorMin + 60, Math.floor(Number(l.expiresAtMin) - deltaMin)),
        }));
    }
    _state.lastRefreshedDayByRegion[key] = anchorDay;
  }

  for (const [matKey, rows] of Object.entries(_state.priceHistory)) {
    if (!Array.isArray(rows)) continue;
    const byDay = new Map();
    for (const entry of rows) {
      const shiftedDay = Math.floor(Number(entry.day) - stepDays);
      if (shiftedDay < 0 || shiftedDay > anchorDay) continue;
      byDay.set(shiftedDay, { ...entry, day: shiftedDay });
    }
    _state.priceHistory[matKey] = Array.from(byDay.values())
      .sort((a, b) => a.day - b.day)
      .slice(-MAX_PRICE_HISTORY_DAYS);
  }

  const status = getOfflineMarketStatus(regionIndex, anchorMin);
  const gearPrices = [...status.goods, ...status.crafted].map((l) => l.price).sort((a, b) => a - b);
  const minPrice = gearPrices[0] ?? 0;
  const maxPrice = gearPrices[gearPrices.length - 1] ?? 0;
  const medianPrice = gearPrices.length ? gearPrices[Math.floor(gearPrices.length / 2)] : 0;
  const top5 = [...status.goods, ...status.crafted]
    .sort((a, b) => b.price - a.price)
    .slice(0, 5)
    .map((l) => ({
      name: l.item?.name || recipeById(l.recipeId)?.name || 'Item',
      kind: l.kind,
      rarity: rarityOf(l.item),
      price: l.price,
      seller: l.sellerName,
    }));

  return {
    days: stepDays,
    endWorldMin: wm,
    ...status,
    prices: { min: minPrice, median: medianPrice, max: maxPrice },
    top5,
  };
}

/** Exposes raw snapshot for unit tests. */
export function getOfflineMarketSnapshot() {
  return JSON.parse(JSON.stringify(_state));
}

registerModSaveData('offlineMarket', {
  newSaveData: () => createFreshState(),
  getSaveData: () => JSON.parse(JSON.stringify(_state)),
  restoreSaveData: (data) => {
    _state = sanitizeState(data);
    recomputeInTransitFlag();
  },
  newGame: () => {
    _state = createFreshState();
    recomputeInTransitFlag();
  },
});
