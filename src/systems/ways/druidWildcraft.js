// @ts-check
// ═══════════════════════════════════════════════════════════════════
// WAYS OF TAMRIEL — DRUID FIELD WILDCRAFT (#760..#764) & HERBALISM (W3)
//
// - 5 Field Wildcraft items (#760..#764) in CUSTOM_TEMPLATE_GROUPS.MiscItems
//   + lazy WAYS_ITEM_ARCHIVE = 38392 recs 0..4 + headless LAW_ONLY rows
// - 2-click Broad Botanical Families spending from playerEntity.items AND
//   offlineProfessions Stores / Materials Bag directly
// - wildcraftYieldMult(entity, recipeKind) -> 1.5x for #772/#773/#774/#789
// - #761 Wildheart Lure empowers #788 Hunter's Lure (2x beast radius + 6s calm)
// - #762 Sacred Grove Seed: OOC-only Living Sanctuary (24h..7d), Held Map green
//   Waystone, emerald adoptLight, C&C camp satisfaction, -75% rest ambush,
//   strict dry-land + Wave 3 { rivers, lakes } + Frontier v2 footprint guards!
// - #763 Hearthbloom Steep (tea_coffee / 10m tonic); #764 Wyrd Pitch (90s claw
//   coating + +20% weaponPoison duration)
// - tacticalConsume.js 1.3s combat channel for #760/#763/#764 (#762 OOC-only)
// - Standalone Forage Flora (foragingCore.js + HERB_TABLES, 1/px/day, +1 with
//   Sickle #1602) when offlineProfessions is OFF; Gentle Harvest (+1 + discoverEffect)
// ═══════════════════════════════════════════════════════════════════

import {
  registerCustomTemplates,
  registerOwnItemImage,
  mintCondition,
  setItemFields,
  templateByIndex,
} from '../item/itemTemplates.js';
import { addItem } from '../inventory.js';
import { getPref } from '../uiPrefs.js';
import { adoptLight } from '../../render/lightId.js';
import { HERB_TABLES } from '../../net/nodeLaw.js';
import { PLANT_GROUP_TEMPLATES } from '../../net/professionLaw.js';
import { registerPlayerStrikeListener } from '../../combat/formulas.js';
import { pickOneOf, attributeBand } from '../foraging/foragingCore.js';
import { FT } from '../foraging/foragingLaw.js';
import { survivalOf, DRINK_BUFF_MINUTES } from '../survival/needs.js';
import { registerSacredGroveShelterCheck } from '../survival/rest.js';
import { isTargetImmuneToAlchemyPoison, registerPoisonDurationMod } from '../alchemy/weaponPoison.js';
import { discoverEffect, knownMask } from '../alchemy/alchemyStore.js';
import { ingredientEffectsOf } from '../alchemy/alchemyIngredients.js';
import { watersIn } from '../../world/tamriel/tamrielWaters.js';
import {
  tacticalConsumablesOn,
  isTacticalConsuming,
  TACTICAL_CONSUME_DURATION_S,
} from '../../combat/tacticalConsume.js';
import { knockedDown, playerStaggerLocked } from '../blowEffects.js';
import { t } from '../textManager.js';
import { debitOfflineStore, isOfflineProfessionsActive } from '../offlineProfessions.js';
import {
  waysMasterOn,
  wayFeatureOn,
  getWayData,
  notifyWaysChanged,
  registerWaysCleanupHandler,
} from './waysStore.js';
import { isWayActive, wayRank, recordWayDeed, shiftWayHarmony, hasWayBoon, activeSynergyDef, registerWayHudChipProvider } from './waysCore.js';
import { registerWayStaminaMod } from '../../combat/combatStamina.js';
import {
  ensureWaysItemArchiveTextures,
  registerWaysArchiveEntries,
  registerWildcraftYieldProvider,
} from './rangerArrows.js';
import { feedWildBeast, isEligibleWildBondBeast } from './wildBond.js';

const WAYS_ITEM_ARCHIVE = 38392;

export const DRUID_WILDCRAFT_TEMPLATES = Object.freeze({
  livingPoultice: 760,
  wildheartLure: 761,
  sacredGroveSeed: 762,
  hearthbloomSteep: 763,
  wyrdPitchResin: 764,
});

export const SACRED_GROVE_LIGHT_RANGE = 12;
export const SACRED_GROVE_COLOR = Object.freeze([0.32, 0.92, 0.56]);
export const WYRD_PITCH_DURATION_S = 90;
export const WYRD_PITCH_CLAW_ICD_MS = 4000;
export const HEARTHBLOOM_NO_CC_DURATION_S = 600; // 10 minutes when C&C is OFF

/** Canonical definitions for #760..#764 (archive 38392 recs 0..4). */
export const DRUID_WILDCRAFT_LIST = Object.freeze([
  Object.freeze({
    index: 760,
    key: 'livingPoultice',
    minRank: 1,
    name: 'Living Poultice',
    nameKey: 'ways.wildcraft.livingPoultice',
    descKey: 'ways.wildcraft.livingPoultice.desc',
    descFallback: 'Restores 35% Health over 25s, clears bleeding and stiffness, or heals a bonded beast.',
    baseWeight: 0.25,
    basePrice: 28,
    rarity: 2,
    record: 0,
    srcArchive: 205,
    srcRecord: 26,
    tint: Object.freeze([96, 208, 122]),
    usableInForm: true,
    tacticalChannel: true,
    oocOnly: false,
    ingredients: Object.freeze([Object.freeze({ family: 'leaf_flower', count: 2 })]),
  }),
  Object.freeze({
    index: 761,
    key: 'wildheartLure',
    minRank: 1,
    name: 'Wildheart Lure',
    nameKey: 'ways.wildcraft.wildheartLure',
    descKey: 'ways.wildcraft.wildheartLure.desc',
    descFallback: 'Draws and calms wild beasts (+15 Trust when bonding) and empowers Hunter\'s Lures.',
    baseWeight: 0.3,
    basePrice: 24,
    rarity: 2,
    record: 1,
    srcArchive: 205,
    srcRecord: 35,
    tint: Object.freeze([146, 224, 118]),
    usableInForm: false,
    tacticalChannel: false,
    oocOnly: false,
    ingredients: Object.freeze([
      Object.freeze({ family: 'berry_fruit', count: 1 }),
      Object.freeze({ family: 'leaf_flower', count: 1 }),
    ]),
  }),
  Object.freeze({
    index: 762,
    key: 'sacredGroveSeed',
    minRank: 2,
    name: 'Sacred Grove Seed',
    nameKey: 'ways.wildcraft.sacredGroveSeed',
    descKey: 'ways.wildcraft.sacredGroveSeed.desc',
    descFallback: 'Out of combat, plants a Living Sanctuary marked on your map that shelters rest (-75% ambushes).',
    baseWeight: 0.4,
    basePrice: 55,
    rarity: 4,
    record: 2,
    srcArchive: 205,
    srcRecord: 24,
    tint: Object.freeze([78, 226, 152]),
    usableInForm: false,
    tacticalChannel: false,
    oocOnly: true,
    ingredients: Object.freeze([
      Object.freeze({ family: 'root_bark', count: 2 }),
      Object.freeze({ family: 'regional_rare', count: 1 }),
    ]),
  }),
  Object.freeze({
    index: 763,
    key: 'hearthbloomSteep',
    minRank: 1,
    name: 'Hearthbloom Steep',
    nameKey: 'ways.wildcraft.hearthbloomSteep',
    descKey: 'ways.wildcraft.hearthbloomSteep.desc',
    descFallback: 'Warming infusion that steadies stamina regeneration and eases cold or weariness.',
    baseWeight: 0.25,
    basePrice: 26,
    rarity: 2,
    record: 3,
    srcArchive: 205,
    srcRecord: 25,
    tint: Object.freeze([234, 184, 92]),
    usableInForm: true,
    tacticalChannel: true,
    oocOnly: false,
    ingredients: Object.freeze([
      Object.freeze({ family: 'leaf_flower', count: 1 }),
      Object.freeze({ family: 'berry_fruit', count: 1 }),
    ]),
  }),
  Object.freeze({
    index: 764,
    key: 'wyrdPitchResin',
    minRank: 2,
    name: 'Wyrd Pitch & Venom Resin',
    nameKey: 'ways.wildcraft.wyrdPitchResin',
    descKey: 'ways.wildcraft.wyrdPitchResin.desc',
    descFallback: 'Coats wild claws for 90s, extends weapon poisons (+20%), and yields 1.5x specialized Ranger arrows and snares.',
    baseWeight: 0.3,
    basePrice: 36,
    rarity: 3,
    record: 4,
    srcArchive: 205,
    srcRecord: 27,
    tint: Object.freeze([108, 198, 76]),
    usableInForm: true,
    tacticalChannel: true,
    oocOnly: false,
    ingredients: Object.freeze([
      Object.freeze({ family: 'root_bark', count: 1 }),
      Object.freeze({ family: 'regional_rare', count: 1 }),
    ]),
  }),
]);

export const DRUID_WILDCRAFT_DEFS = Object.freeze(
  Object.fromEntries(DRUID_WILDCRAFT_LIST.map((d) => [d.index, d])),
);

/** Headless LAW_ONLY rows mirrored in `src/systems/item/itemLaw.js`. */
export const DRUID_WILDCRAFT_LAW_ROWS = Object.freeze(
  DRUID_WILDCRAFT_LIST.map((d) =>
    Object.freeze({
      index: d.index,
      name: d.name,
      group: 'MiscItems',
      baseWeight: d.baseWeight,
      hitPoints: 100,
      basePrice: d.basePrice,
      rarity: d.rarity,
      stackable: true,
      worldTextureArchive: WAYS_ITEM_ARCHIVE,
      worldTextureRecord: d.record,
      playerTextureArchive: WAYS_ITEM_ARCHIVE,
      playerTextureRecord: d.record,
    }),
  ),
);

let _wildcraftArchiveRegistered = false;
function ensureWildcraftArchiveSpecs() {
  if (_wildcraftArchiveRegistered) return;
  _wildcraftArchiveRegistered = true;
  registerWaysArchiveEntries(
    DRUID_WILDCRAFT_LIST.map((d) => ({
      record: d.record,
      fileName: `ways_wildcraft_${d.key}`,
      srcArchive: d.srcArchive,
      srcRecord: d.srcRecord,
      tint: d.tint,
      strength: 0.62,
      bright: 1.06,
    })),
  );
}

registerCustomTemplates(DRUID_WILDCRAFT_LAW_ROWS);
for (const def of DRUID_WILDCRAFT_LIST) {
  registerOwnItemImage(def.index, () => {
    ensureWildcraftArchiveSpecs();
    ensureWaysItemArchiveTextures();
    return { archive: WAYS_ITEM_ARCHIVE, record: def.record };
  });
}

// ── Broad Botanical Families (2-Click Crafting) ──────────────────────────────

/**
 * Broad Botanical Families covering classic Daggerfall PlantIngredients1 & PlantIngredients2
 * (canonical template indices 8..32 in itemTemplatesData.js) so players craft in 2 clicks
 * without hunting one rare flower.
 */
export const BOTANICAL_FAMILIES = Object.freeze({
  leaf_flower: Object.freeze({
    id: 'leaf_flower',
    nameKey: 'ways.wildcraft.family.leaf',
    nameFallback: 'Any Leaf or Blossom',
    templates: Object.freeze([9, 10, 11, 18, 19, 20, 22, 23, 27, 29, 30]),
  }),
  berry_fruit: Object.freeze({
    id: 'berry_fruit',
    nameKey: 'ways.wildcraft.family.berry',
    nameFallback: 'Any Berry or Fruit',
    templates: Object.freeze([15, 16, 17, 31, 32]),
  }),
  root_bark: Object.freeze({
    id: 'root_bark',
    nameKey: 'ways.wildcraft.family.root',
    nameFallback: 'Any Root, Bark or Moss',
    templates: Object.freeze([8, 12, 13, 14, 28]),
  }),
  regional_rare: Object.freeze({
    id: 'regional_rare',
    nameKey: 'ways.wildcraft.family.rare',
    nameFallback: 'Any Wild Fungus or Rare Herb',
    templates: Object.freeze([21, 22, 23, 24, 25, 26, 27, 30, 32]),
  }),
});

/** Classifies a plant/herb templateIndex (8..32) into its Broad Botanical Family, or null. */
export function botanicalFamilyOfTemplate(templateIndex) {
  const idx = Number(templateIndex);
  if (!Number.isInteger(idx) || idx < 8 || idx > 32) return null;
  for (const fam of Object.values(BOTANICAL_FAMILIES)) {
    if (fam.templates.includes(idx)) return fam.id;
  }
  return 'leaf_flower';
}

function isPlantInventoryItem(it) {
  if (!it || it.questItem) return false;
  if (it.group === 'PlantIngredients1' || it.group === 'PlantIngredients2') return true;
  // Allow headless test mocks that omit group when templateIndex is strictly within canonical 8..32
  return it.group == null && Number.isInteger(it.templateIndex) && it.templateIndex >= 8 && it.templateIndex <= 32;
}

// ── Live Gates & Cross-System Yield / Poison Modifiers ───────────────────────

/** Live gate for Druid Herbalism / Wildcraft (`feat:dff-way-druid-herbalism`). */
export function druidHerbalismOn() {
  return waysMasterOn() && wayFeatureOn('druid') && getPref('dffWayDruidHerbalism') !== false;
}

export function isDruidWildcraftItem(itemOrIdx) {
  const idx = typeof itemOrIdx === 'number' ? itemOrIdx : itemOrIdx?.templateIndex;
  return Number.isInteger(idx) && Object.hasOwn(DRUID_WILDCRAFT_DEFS, idx);
}

export function druidWildcraftDef(itemOrIdx) {
  const idx = typeof itemOrIdx === 'number' ? itemOrIdx : itemOrIdx?.templateIndex;
  return Number.isInteger(idx) ? (DRUID_WILDCRAFT_DEFS[idx] ?? null) : null;
}

export function wildcraftDisplayName(itemOrIdx) {
  const def = druidWildcraftDef(itemOrIdx);
  return def ? t(def.nameKey, def.name) : '';
}

/**
 * Canonical lawful factory for Wildcraft items (#760..#764).
 * @param {number} templateIndex
 * @param {number} [count]
 * @param {{ ensureArt?: boolean }} [opts]
 */
export function createWildcraftItem(templateIndex, count = 1, opts = {}) {
  const def = druidWildcraftDef(templateIndex);
  if (!def) return null;
  if (opts.ensureArt !== false) {
    ensureWildcraftArchiveSpecs();
    ensureWaysItemArchiveTextures();
  }
  const stackCount = Math.max(1, Math.min(99, Math.trunc(Number(count) || 1)));
  return mintCondition(
    setItemFields({
      group: 'MiscItems',
      templateIndex: def.index,
      name: def.name,
      stackCount,
      weightInKg: def.baseWeight,
      value: def.basePrice,
      worldTextureArchive: WAYS_ITEM_ARCHIVE,
      worldTextureRecord: def.record,
      playerTextureArchive: WAYS_ITEM_ARCHIVE,
      playerTextureRecord: def.record,
    }),
  );
}

const YIELD_BOOSTED_RECIPES = new Set([
  772, 773, 774, 789,
  '772', '773', '774', '789',
  'venomBarbed', 'pitchFire', 'hoarfrost', 'frostVenomSnare',
]);

function hasTemplateInItems(entity, templateIndex) {
  const list = Array.isArray(entity?.items) ? entity.items : [];
  return list.some((it) => it && !it.questItem && it.templateIndex === templateIndex && (it.stackCount ?? 1) > 0);
}

function consumeTemplateFromItems(entity, templateIndex, qty = 1) {
  const list = Array.isArray(entity?.items) ? entity.items : null;
  if (!list) return false;
  let need = qty;
  for (let i = list.length - 1; i >= 0 && need > 0; i--) {
    const it = list[i];
    if (!it || it.questItem || it.templateIndex !== templateIndex) continue;
    const avail = Math.max(1, it.stackCount ?? 1);
    const take = Math.min(avail, need);
    if (avail > take) it.stackCount = avail - take;
    else list.splice(i, 1);
    need -= take;
  }
  return need === 0;
}

/**
 * Canonical inventory deduction of `qty` × `#762 Sacred Grove Seed` (e.g. Choice 4 of
 * `EVT_DRUID_BLIGHTED_GROVE` / `EVT_DRUID_ENCROACHMENT` when non-Spriggan, `#9a`).
 */
export function consumeSacredGroveSeed(entity, qty = 1) {
  return consumeTemplateFromItems(entity, DRUID_WILDCRAFT_TEMPLATES.sacredGroveSeed, qty);
}

/**
 * Canonical inventory deduction of `qty` × `#760 Living Poultice` (e.g. `#8a` Cursed Apex Beast cleanse).
 */
export function consumeLivingPoultice(entity, qty = 1) {
  return consumeTemplateFromItems(entity, DRUID_WILDCRAFT_TEMPLATES.livingPoultice, qty);
}

/**
 * Cross-Way Ranger × Druid yield multiplier for `#772/#773/#774/#789`:
 * Returns `1.5` when Druid Wildcraft is ON and `entity` carries `#764 Wyrd Pitch & Venom Resin`
 * (or when `opts.assumeResin` is true); strictly returns `1.0` when OFF or for other recipes!
 * @param {any} entity
 * @param {number|string} recipeKind
 * @param {{ consume?: boolean, assumeResin?: boolean }} [opts]
 */
export function wildcraftYieldMult(entity, recipeKind, opts = {}) {
  if (!druidHerbalismOn()) return 1.0;
  if (!YIELD_BOOSTED_RECIPES.has(recipeKind)) return 1.0;
  const hasResin = Boolean(opts.assumeResin || hasTemplateInItems(entity, DRUID_WILDCRAFT_TEMPLATES.wyrdPitchResin));
  if (!hasResin) return 1.0;
  if (opts.consume) {
    consumeTemplateFromItems(entity, DRUID_WILDCRAFT_TEMPLATES.wyrdPitchResin, 1);
  }
  return 1.5;
}

/**
 * `#764 Wyrd Pitch & Venom Resin` weapon poison duration bonus for `weaponPoison.js`:
 * Returns `1.2` (`+20%`) when Druid herbalism is ON and player carries `#764` (or has active Wyrd Pitch),
 * strictly `1.0` otherwise.
 * @param {any} entity
 */
export function wildcraftWeaponPoisonDurationMult(entity) {
  if (!druidHerbalismOn()) return 1.0;
  if (_wyrdPitchClawS > 0 || hasTemplateInItems(entity, DRUID_WILDCRAFT_TEMPLATES.wyrdPitchResin)) {
    return 1.2;
  }
  return 1.0;
}

/**
 * `#761 Wildheart Lure` -> `#788 Hunter's Lure` empowerment check (`2x` beast radius + `6s` calm).
 * When `consume: true`, spends 1 `#761 Wildheart Lure` from `entity.items`.
 * @param {any} entity
 * @param {{ consume?: boolean }} [opts]
 */
export function consumeWildheartLureForTrap(entity, { consume = true } = {}) {
  if (!druidHerbalismOn()) return false;
  if (!hasTemplateInItems(entity, DRUID_WILDCRAFT_TEMPLATES.wildheartLure)) return false;
  if (!consume) return true;
  return consumeTemplateFromItems(entity, DRUID_WILDCRAFT_TEMPLATES.wildheartLure, 1);
}

// ── Broad Botanical Crafting (Pack + offlineProfessions Stores / Bag) ────────

function extractStoreHerbTemplate(storeKey) {
  // Canonical offlineProfessions / profBook store keys: `p1:<id>` or `p2:<id>` (professionLaw.js herbKey)
  // Also accepts legacy `herb:<id>` mock keys.
  const m = /^(?:p[12]|herb):(\d+)/.exec(String(storeKey ?? ''));
  return m ? Number(m[1]) : null;
}

function storeEntryCount(rawVal) {
  if (typeof rawVal === 'number') return Math.max(0, Math.trunc(rawVal));
  if (rawVal && typeof rawVal === 'object') {
    const own = Math.max(0, Math.trunc(Number(rawVal.own) || 0));
    const bought = Math.max(0, Math.trunc(Number(rawVal.bought) || 0));
    const loose = Math.max(0, Math.trunc(Number(rawVal.loose) || 0));
    const gold = Math.max(0, Math.trunc(Number(rawVal.gold) || 0));
    return own + bought + loose + gold;
  }
  return 0;
}

function resolveStoreMap({ profBook = null, stores = null } = {}) {
  return stores ?? profBook?.state?.stores ?? profBook?.stores ?? profBook?.getStores?.() ?? null;
}

/**
 * Counts available herbs matching `familyId` across `playerEntity.items`, `playerEntity.bagItems`,
 * and `offlineProfessions` Stores (`profBook.state.stores` / `profBook.stores` / `stores`).
 */
export function countBotanicalFamily(entity, familyId, { profBook = null, stores = null } = {}) {
  const fam = BOTANICAL_FAMILIES[familyId];
  if (!fam) return 0;
  let total = 0;

  for (const list of [entity?.items, entity?.bagItems]) {
    if (!Array.isArray(list)) continue;
    for (const it of list) {
      if (!isPlantInventoryItem(it)) continue;
      if (fam.templates.includes(it.templateIndex) || botanicalFamilyOfTemplate(it.templateIndex) === familyId) {
        total += Math.max(1, it.stackCount ?? 1);
      }
    }
  }

  const stMap = resolveStoreMap({ profBook, stores });
  if (stMap && typeof stMap === 'object') {
    const entries = stMap instanceof Map ? stMap.entries() : Object.entries(stMap);
    for (const [k, qty] of entries) {
      const tpl = extractStoreHerbTemplate(k);
      if (tpl != null && (fam.templates.includes(tpl) || botanicalFamilyOfTemplate(tpl) === familyId)) {
        total += storeEntryCount(qty);
      }
    }
  }
  return total;
}

/**
 * Spends `needCount` items of `familyId` directly from `playerEntity.items`, `bagItems`,
 * and `offlineProfessions` Stores / Materials Bag.
 */
export function spendBotanicalFamily(entity, familyId, needCount, { profBook = null, stores = null } = {}) {
  const fam = BOTANICAL_FAMILIES[familyId];
  if (!fam || needCount <= 0) return true;
  if (countBotanicalFamily(entity, familyId, { profBook, stores }) < needCount) return false;

  let left = needCount;
  for (const list of [entity?.items, entity?.bagItems]) {
    if (!Array.isArray(list) || left <= 0) continue;
    for (let i = list.length - 1; i >= 0 && left > 0; i--) {
      const it = list[i];
      if (!isPlantInventoryItem(it)) continue;
      if (!fam.templates.includes(it.templateIndex) && botanicalFamilyOfTemplate(it.templateIndex) !== familyId) continue;
      const avail = Math.max(1, it.stackCount ?? 1);
      const take = Math.min(avail, left);
      if (avail > take) it.stackCount = avail - take;
      else list.splice(i, 1);
      left -= take;
    }
  }

  if (left > 0) {
    const stMap = resolveStoreMap({ profBook, stores });
    if (stMap && typeof stMap === 'object') {
      const isMap = stMap instanceof Map;
      const entries = isMap ? [...stMap.entries()] : Object.entries(stMap);
      for (const [k, rawQty] of entries) {
        if (left <= 0) break;
        const tpl = extractStoreHerbTemplate(k);
        if (tpl == null || (!fam.templates.includes(tpl) && botanicalFamilyOfTemplate(tpl) !== familyId)) continue;
        const avail = storeEntryCount(rawQty);
        if (avail <= 0) continue;
        const take = Math.min(avail, left);
        if (typeof profBook?.spendStore === 'function') {
          profBook.spendStore(k, take);
        } else if (rawQty && typeof rawQty === 'object') {
          let rem = take;
          for (const bucket of ['own', 'bought', 'loose', 'gold']) {
            if (rem <= 0) break;
            const availB = Math.max(0, Math.trunc(Number(rawQty[bucket]) || 0));
            const used = Math.min(availB, rem);
            if (used > 0) {
              rawQty[bucket] = availB - used;
              rem -= used;
            }
          }
          if (storeEntryCount(rawQty) <= 0) {
            if (isMap) stMap.delete(k);
            else delete stMap[k];
          }
          profBook?.applyStore?.(rawQty);
          if (isOfflineProfessionsActive()) debitOfflineStore(k, take);
        } else if (isMap) {
          if (avail - take > 0) stMap.set(k, avail - take);
          else stMap.delete(k);
        } else {
          if (avail - take > 0) stMap[k] = avail - take;
          else delete stMap[k];
        }
        left -= take;
      }
    }
  }
  return left === 0;
}

/**
 * 2-click Broad Botanical Family craft for `#760..#764`.
 * @param {number} templateIndex
 * @param {any} entity
 * @param {{ profBook?: any, stores?: any, batch?: number, free?: boolean }} [opts]
 */
export function craftWildcraftItem(templateIndex, entity, opts = {}) {
  if (!druidHerbalismOn()) {
    return { ok: false, reason: 'disabled', message: t('ways.wildcraft.disabled', 'Druid Wildcraft is currently disabled.') };
  }
  const def = druidWildcraftDef(templateIndex);
  if (!def || !entity) return { ok: false, reason: 'invalid', message: '' };
  const rank = isWayActive('druid') ? wayRank('druid') : 0;
  if (!opts.free && rank < def.minRank) {
    return {
      ok: false,
      reason: 'rankLocked',
      message: t('ways.wildcraft.needRank', 'Deepen the Way of the Druid to prepare {name}.', {
        name: t(def.nameKey, def.name),
      }),
    };
  }
  const batch = Math.max(1, Math.min(10, Math.trunc(Number(opts.batch) || 1)));
  if (!opts.free) {
    for (const req of def.ingredients) {
      if (countBotanicalFamily(entity, req.family, opts) < req.count * batch) {
        const fam = BOTANICAL_FAMILIES[req.family];
        return {
          ok: false,
          reason: 'missingIngredients',
          message: t('ways.wildcraft.needHerbs', 'Gather more herbs ({family}) to prepare {name}.', {
            family: t(fam.nameKey, fam.nameFallback),
            name: t(def.nameKey, def.name),
          }),
        };
      }
    }
    for (const req of def.ingredients) {
      spendBotanicalFamily(entity, req.family, req.count * batch, opts);
    }
  }

  entity.items ??= [];
  const crafted = createWildcraftItem(def.index, batch);
  if (crafted) addItem(entity.items, crafted);
  recordWayDeed('druid', { bucket: 'craft', amount: 6 * batch, entity });
  const wd = getWayData('druid');
  if (wd && Array.isArray(wd.wildcraftKnown) && !wd.wildcraftKnown.includes(def.key)) {
    wd.wildcraftKnown.push(def.key);
  }
  notifyWaysChanged();
  return {
    ok: true,
    item: crafted,
    count: batch,
    message: t('ways.wildcraft.crafted', 'Prepared {count}x {name}.', {
      count: batch,
      name: t(def.nameKey, def.name),
    }),
  };
}

// ── Runtime Timers, Sacred Grove Waystone & 1.3s Tactical Channel ───────────

/** @type {{ remainingS: number, totalHp: number, tickAccumS: number } | null} */
let _poulticeHot = null;
let _wyrdPitchClawS = 0;
let _hearthbloomNoCcS = 0;
/** @type {WeakMap<object, number>} */
let _clawPoisonIcd = new WeakMap();
/** @type {{ light: any, pos: number[], px: number, py: number, removeLight?: ((l: any) => void)|null } | null} */
let _groveLightRec = null;
let _groveSeq = 1;

/** Active tactical combat channel for `#760 / #763 / #764` (`TACTICAL_CONSUME_DURATION_S = 1.3s`). */
/** @type {{ item: any, def: any, entity: any, ctx: any, elapsedS: number, durationS: number } | null} */
let _channel = null;

export const isWildcraftChanneling = () => _channel !== null;
export const hasActiveWyrdPitchClaws = () => _wyrdPitchClawS > 0;
export const wyrdPitchClawSecondsLeft = () => Math.max(0, _wyrdPitchClawS);
export const hearthbloomTonicSecondsLeft = () => Math.max(0, _hearthbloomNoCcS);

export function activeSacredGroveLight() {
  return _groveLightRec?.light ?? null;
}

export function activeSacredGrovePos() {
  return _groveLightRec?.pos ?? null;
}

export function clearSacredGroveLight() {
  if (_groveLightRec) {
    _groveLightRec.removeLight?.(_groveLightRec.light);
    _groveLightRec = null;
  }
}

export function offsetSacredGroveLight(offset) {
  if (!_groveLightRec || !offset || offset.length < 3) return;
  if (!Number.isFinite(offset[0]) || !Number.isFinite(offset[1]) || !Number.isFinite(offset[2])) return;
  _groveLightRec.pos[0] += offset[0];
  _groveLightRec.pos[1] += offset[1];
  _groveLightRec.pos[2] += offset[2];
  _groveLightRec.light.x += offset[0];
  _groveLightRec.light.y += offset[1];
  _groveLightRec.light.z += offset[2];
}

/**
 * Returns the active Sacred Grove Waystone record (`{ px, py, region, expiresMin }`) if still valid at `nowMin`,
 * or `null` if none / expired / Druid Wildcraft OFF.
 * @param {number} [nowMin]
 */
export function activeSacredGroveWaystone(nowMin = 0) {
  if (!druidHerbalismOn()) return null;
  const ws = getWayData('druid')?.waystone;
  if (!ws || typeof ws !== 'object') return null;
  if (Number.isFinite(nowMin) && nowMin > 0 && ws.expiresMin > 0 && nowMin >= ws.expiresMin) {
    return null;
  }
  return ws;
}

/**
 * True if the player's current pixel `(px, py)` (or world position near the active grove light)
 * is sheltered by a living Sacred Grove (`-75%` rest ambush + C&C camp satisfaction).
 */
export function isShelteredBySacredGrove(ctx = {}) {
  const nowMin = Number.isFinite(ctx.nowMin) ? Number(ctx.nowMin) : 0;
  const ws = activeSacredGroveWaystone(nowMin);
  if (!ws) return false;
  if (Number.isFinite(ctx.px) && Number.isFinite(ctx.py)) {
    return Math.abs(ctx.px - ws.px) <= 1 && Math.abs(ctx.py - ws.py) <= 1;
  }
  if (_groveLightRec && ctx.pos && ctx.pos.length >= 3) {
    const d = Math.hypot(ctx.pos[0] - _groveLightRec.pos[0], ctx.pos[2] - _groveLightRec.pos[2]);
    return d <= 24;
  }
  return false;
}

function isFinitePos3(p) {
  return Boolean(p && typeof p.length === 'number' && p.length >= 3 && Number.isFinite(p[0]) && Number.isFinite(p[1]) && Number.isFinite(p[2]));
}

/**
 * Checks whether planting a `#762 Sacred Grove Seed` at `(px, py, pos)` is blocked by:
 * - Frontier v2 stronghold or peaceful Roadside Post footprint (`frontierStronghold` / `frontierSite`)
 * - Town `locationRect` / WoD site / indoor / dungeon
 * - Ocean or Wave 3 carved water (`watersIn(px, py, px, py)` `{ rivers, lakes }`)
 */
function isTileInRect(tx, tz, rect, pad = 3) {
  if (!rect || typeof rect !== 'object') return false;
  if (Number.isFinite(rect.xMin) && Number.isFinite(rect.xMax) && Number.isFinite(rect.yMin) && Number.isFinite(rect.yMax)) {
    return tx >= rect.xMin - pad && tx <= rect.xMax + pad && tz >= rect.yMin - pad && tz <= rect.yMax + pad;
  }
  if (Number.isFinite(rect.x) && Number.isFinite(rect.y) && Number.isFinite(rect.width) && Number.isFinite(rect.height)) {
    return tx >= rect.x - pad && tx <= rect.x + rect.width + pad && tz >= rect.y - pad && tz <= rect.y + rect.height + pad;
  }
  return false;
}

export function checkSacredGrovePlacement(ctx = {}) {
  if (ctx.inCombat) {
    return { ok: false, reason: 'combat', message: t('ways.wildcraft.grove.combat', 'You cannot plant a Sacred Grove while blades are drawn.') };
  }
  if (ctx.insideBuilding || ctx.insideDungeon || ctx.inTown) {
    return { ok: false, reason: 'indoors', message: t('ways.wildcraft.grove.wildOnly', 'A Sacred Grove Seed can only take root in open wild soil.') };
  }
  if (ctx.onWater || ctx.isOcean) {
    return { ok: false, reason: 'water', message: t('ways.wildcraft.grove.water', 'The seed cannot take root upon water.') };
  }
  // Frontier v2 / location / WoD footprint check: exact tile-space rect when origin+pos are known, else coarse pixel fallback
  const pixel = ctx.pixel ?? null;
  const hasPosAndOrigin =
    ctx.pos && ctx.pos.length >= 3 && Number.isFinite(ctx.pos[0]) && Number.isFinite(ctx.pos[2]) &&
    ctx.origin && ctx.origin.length >= 3 && Number.isFinite(ctx.origin[0]) && Number.isFinite(ctx.origin[2]);
  let occupied = Boolean(ctx.inFrontierSite);
  if (!occupied && pixel) {
    if (hasPosAndOrigin) {
      const tx = (ctx.pos[0] - ctx.origin[0]) / 6.4;
      const tz = (ctx.pos[2] - ctx.origin[2]) / 6.4;
      if (isTileInRect(tx, tz, pixel.locationRect, 3)) occupied = true;
      else if (isTileInRect(tx, tz, pixel.wodSite, 3)) occupied = true;
      else if (isTileInRect(tx, tz, pixel.frontierSite?.rect, 3)) occupied = true;
      else if (isTileInRect(tx, tz, pixel.frontierStronghold?.rect, 3)) occupied = true;
      else if (pixel.frontierStronghold === true) occupied = true;
    } else if (
      pixel.frontierStronghold ||
      pixel.frontierSite ||
      pixel.frontierPopulation ||
      pixel.frontierSpawners ||
      pixel.locationRect ||
      pixel.wodSite
    ) {
      occupied = true;
    }
  }
  if (occupied) {
    return {
      ok: false,
      reason: 'frontierFootprint',
      message: t('ways.wildcraft.grove.occupied', 'Worked stone and watchposts choke the soil here; find untouched wild ground.'),
    };
  }
  if (Number.isFinite(ctx.px) && Number.isFinite(ctx.py)) {
    const w = watersIn(ctx.px, ctx.py, ctx.px, ctx.py);
    if ((w?.rivers?.length ?? 0) > 0 || (w?.lakes?.length ?? 0) > 0) {
      return { ok: false, reason: 'water', message: t('ways.wildcraft.grove.water', 'The seed cannot take root upon water.') };
    }
  }
  return { ok: true, reason: 'ready', message: '' };
}

function commitWildcraftEffect(item, def, entity, ctx = {}) {
  // Consume 1 from pack
  if (item && Array.isArray(entity?.items)) {
    const idx = entity.items.indexOf(item);
    if (idx >= 0) {
      if ((entity.items[idx].stackCount ?? 1) > 1) entity.items[idx].stackCount -= 1;
      else entity.items.splice(idx, 1);
    } else {
      consumeTemplateFromItems(entity, def.index, 1);
    }
  }

  if (def.index === DRUID_WILDCRAFT_TEMPLATES.livingPoultice) {
    // Target bonded beast if requested, else player HoT (+35% Max HP over 25s + clear bleed/wet/stiff)
    if (ctx.targetBeastId) {
      // Refund the 1 we just consumed so feedWildBeast consumes cleanly once
      if (entity) {
        entity.items ??= [];
        const tmp = createWildcraftItem(760, 1, { ensureArt: false });
        if (tmp) addItem(entity.items, tmp);
      }
      return feedWildBeast(ctx.targetBeastId, entity, ctx.targetBeastRec ?? null);
    }
    const maxHp = Math.max(20, Number(entity?.maxHealth) || 50);
    const menderMult = hasWayBoon('druid', 'grove_mender') ? 1.2 : 1.0;
    _poulticeHot = { remainingS: 25, totalHp: Math.round(maxHp * 0.35 * menderMult), tickAccumS: 0 };
    const surv = entity?.survival;
    if (surv && typeof surv === 'object') {
      surv.wetUntil = 0;
      surv.stiffUntil = 0;
    }
    if (Array.isArray(entity?.activeEffects)) {
      entity.activeEffects = entity.activeEffects.filter((e) => !e?.bleed && e?.key !== 'bleed');
    }
    const msg = t('ways.wildcraft.poulticeUsed', 'The Living Poultice knits wounds and eases travel weariness.');
    ctx.say?.(msg);
    return { ok: true, kind: 'poultice', message: msg };
  }

  if (def.index === DRUID_WILDCRAFT_TEMPLATES.sacredGroveSeed) {
    const nowMin = Number.isFinite(ctx.nowMin) ? Number(ctx.nowMin) : 0;
    const rank = isWayActive('druid') ? wayRank('druid') : 1;
    const durationDays = rank >= 5 ? 7 : rank >= 4 ? 3 : 1;
    const expiresMin = nowMin + durationDays * 1440;
    const px = Number.isFinite(ctx.px) ? Math.trunc(ctx.px) : 0;
    const py = Number.isFinite(ctx.py) ? Math.trunc(ctx.py) : 0;
    const region = Number.isFinite(ctx.region) ? Math.trunc(ctx.region) : 0;

    const wd = getWayData('druid');
    if (wd) {
      wd.waystone = { px, py, region, expiresMin };
    }
    clearSacredGroveLight();
    if (isFinitePos3(ctx.pos)) {
      const token = { kind: 'sacredGrove', seq: _groveSeq++ };
      const light = adoptLight(
        {
          x: ctx.pos[0],
          y: ctx.pos[1] + 0.9,
          z: ctx.pos[2],
          range: SACRED_GROVE_LIGHT_RANGE,
          color: [SACRED_GROVE_COLOR[0], SACRED_GROVE_COLOR[1], SACRED_GROVE_COLOR[2]],
          shadow: false,
        },
        token,
      );
      _groveLightRec = {
        light,
        pos: [ctx.pos[0], ctx.pos[1], ctx.pos[2]],
        px,
        py,
        removeLight: ctx.removeLight ?? null,
      };
      ctx.addLight?.(light);
    }
    recordWayDeed('druid', { bucket: 'field', amount: 10, entity });
    shiftWayHarmony('druid', 5, { entity });
    notifyWaysChanged();
    const msg = t('ways.wildcraft.grovePlanted', 'Emerald shoots rise around a Living Sanctuary, sheltering this ground for {days} day(s).', {
      days: durationDays,
    });
    ctx.say?.(msg);
    return { ok: true, kind: 'grove', waystone: wd?.waystone ?? null, light: _groveLightRec?.light ?? null, message: msg };
  }

  if (def.index === DRUID_WILDCRAFT_TEMPLATES.hearthbloomSteep) {
    const nowMin = Number.isFinite(ctx.nowMin) ? Number(ctx.nowMin) : 0;
    const ccOn = Boolean(ctx.survivalEnabled ?? (getPref('survivalMode') !== 'off' && getPref('climatesAndCalories') !== false));
    if (ccOn && entity) {
      const surv = survivalOf(entity, nowMin);
      surv.drinkBuffs ??= {};
      surv.drinkBuffs.tea_coffee = nowMin + DRINK_BUFF_MINUTES; // 3h tea_coffee (+12 deg, -3h sleep debt, +15% regen)
      if (Number.isFinite(surv.sleepDebt)) {
        surv.sleepDebt = Math.max(0, surv.sleepDebt - 180);
      }
    } else {
      _hearthbloomNoCcS = HEARTHBLOOM_NO_CC_DURATION_S; // 10m stamina/disease tonic when C&C is OFF
      initDruidWildcraftHooks();
    }
    const msg = t('ways.wildcraft.hearthbloomUsed', 'Warmth spreads from the Hearthbloom Steep, steadying breath and limb.');
    ctx.say?.(msg);
    return { ok: true, kind: 'hearthbloom', ccApplied: ccOn, message: msg };
  }

  if (def.index === DRUID_WILDCRAFT_TEMPLATES.wyrdPitchResin) {
    _wyrdPitchClawS = WYRD_PITCH_DURATION_S;
    const msg = t('ways.wildcraft.wyrdPitchUsed', 'Resin and wild venom coat your strikes for 90 seconds.');
    ctx.say?.(msg);
    return { ok: true, kind: 'wyrdPitch', durationS: WYRD_PITCH_DURATION_S, message: msg };
  }

  return { ok: true, kind: def.key, message: '' };
}

/**
 * Uses a Field Wildcraft item (`#760..#764`).
 * - `#762 Sacred Grove Seed`: strictly OOC-only with Frontier v2 & water guards.
 * - `#760 / #763 / #764`: when `tacticalConsumablesOn() && ctx.inCombat`, runs the `1.3s`
 *   real-time tactical channel (cancelled without consuming on stagger/knockdown/paralysis).
 */
export function useWildcraftItem(item, entity, ctx = {}) {
  const def = druidWildcraftDef(item);
  if (!def || !entity) return { ok: false, reason: 'invalid' };
  if (!druidHerbalismOn()) {
    return { ok: false, reason: 'disabled', message: t('ways.wildcraft.disabled', 'Druid Wildcraft is currently disabled.') };
  }

  if (def.index === DRUID_WILDCRAFT_TEMPLATES.sacredGroveSeed) {
    const place = checkSacredGrovePlacement(ctx);
    if (!place.ok) {
      ctx.say?.(place.message);
      return { ok: false, reason: place.reason, message: place.message };
    }
    return commitWildcraftEffect(item, def, entity, ctx);
  }

  if (def.index === DRUID_WILDCRAFT_TEMPLATES.wildheartLure) {
    // Parley-OFF & field calming: when used near eligible wild beasts (<=16m), calms them for 15s and consumes 1× #761!
    const foes = ctx.foes ?? null;
    const pos = ctx.pos ?? null;
    const nowMs = Number.isFinite(ctx.nowMs) ? Number(ctx.nowMs) : Date.now();
    let calmedCount = 0;
    if (foes && isFinitePos3(pos)) {
      for (const f of foes) {
        if (!isEligibleWildBondBeast(f)) continue;
        const fp = f.ai?.feet ?? f.pos ?? f.feet;
        if (!isFinitePos3(fp)) continue;
        if (Math.hypot(fp[0] - pos[0], fp[2] - pos[2]) > 16) continue;
        f._wildheartCalmUntil = nowMs + 15_000;
        if (f.ai) {
          f.ai.isHostile = false;
          f.ai.target = null;
          f.ai.secondaryTarget = null;
          f.ai.moving = false;
        }
        calmedCount += 1;
      }
    }
    if (calmedCount > 0) {
      if (item && Array.isArray(entity?.items)) {
        const idx = entity.items.indexOf(item);
        if (idx >= 0) {
          if ((entity.items[idx].stackCount ?? 1) > 1) entity.items[idx].stackCount -= 1;
          else entity.items.splice(idx, 1);
        } else {
          consumeTemplateFromItems(entity, def.index, 1);
        }
      } else {
        consumeTemplateFromItems(entity, def.index, 1);
      }
      recordWayDeed('druid', { bucket: 'field', amount: 4, entity });
      shiftWayHarmony('druid', 2, { entity });
      const msg = t('ways.wildcraft.lureCalmed', 'The Wildheart Lure calms {count} wild beast(s) nearby; approach to extend a Wild-Bond.', { count: calmedCount });
      ctx.say?.(msg);
      return { ok: true, kind: 'wildheartLure', calmedCount, consumed: true, closesWindow: true, message: msg };
    }
    const msg = t('ways.wildcraft.lureReady', 'Hold the Wildheart Lure near a wild beast or pair it with a Hunter\'s Lure.');
    ctx.say?.(msg);
    return { ok: true, kind: 'wildheartLure', calmedCount: 0, consumed: false, message: msg };
  }

  // Tactical real-time 1.3s channel in combat for #760 / #763 / #764
  if (def.tacticalChannel && tacticalConsumablesOn() && ctx.inCombat) {
    if (_channel || isTacticalConsuming() || Boolean(ctx.isCasting)) {
      const msg = t('tacticalConsume.busy', 'Your hands are already busy.');
      ctx.say?.(msg);
      return { ok: false, reason: 'busy', message: msg };
    }
    _channel = {
      item,
      def,
      entity,
      ctx,
      elapsedS: 0,
      durationS: TACTICAL_CONSUME_DURATION_S,
    };
    return { ok: true, kind: 'channeling', durationS: TACTICAL_CONSUME_DURATION_S, closesWindow: true };
  }

  return commitWildcraftEffect(item, def, entity, ctx);
}

export function cancelWildcraftChannel(say = null) {
  if (!_channel) return false;
  const s = say ?? _channel.ctx?.say ?? null;
  _channel = null;
  s?.(t('tacticalConsume.interrupted', 'Interrupted!'));
  return true;
}

/** Pause-safe per-frame tick for Wildcraft channel, Living Poultice HoT, Wyrd Pitch claws, and Grove expiry. */
export function stepWildcraftRuntime(dt, ctx = {}) {
  if (ctx.paused || !(dt > 0)) return;

  // 1. Tactical 1.3s combat channel for #760 / #763 / #764
  if (_channel) {
    const dead = !!_channel.entity && !(_channel.entity.health > 0);
    if (dead || ctx.paralyzed || ctx.staggered || knockedDown() || playerStaggerLocked()) {
      cancelWildcraftChannel(ctx.say);
    } else {
      _channel.elapsedS += dt;
      if (_channel.elapsedS >= _channel.durationS) {
        const done = _channel;
        _channel = null;
        commitWildcraftEffect(done.item, done.def, done.entity, { ...done.ctx, ...ctx });
      }
    }
  }

  // 2. #760 Living Poultice HoT
  if (_poulticeHot) {
    _poulticeHot.remainingS -= dt;
    _poulticeHot.tickAccumS += dt;
    if (_poulticeHot.tickAccumS >= 1.0 && ctx.entity) {
      const ticks = Math.floor(_poulticeHot.tickAccumS);
      _poulticeHot.tickAccumS -= ticks;
      const perSec = Math.max(1, Math.round(_poulticeHot.totalHp / 25));
      const maxHp = Number(ctx.entity.maxHealth) || 50;
      if (ctx.entity.health > 0) {
        ctx.entity.health = Math.min(maxHp, ctx.entity.health + perSec * ticks);
      }
    }
    if (_poulticeHot.remainingS <= 0) _poulticeHot = null;
  }

  // 3. #764 Wyrd Pitch claw coating
  if (_wyrdPitchClawS > 0) {
    _wyrdPitchClawS = Math.max(0, _wyrdPitchClawS - dt);
  }

  // 4. #763 Hearthbloom C&C-OFF tonic
  if (_hearthbloomNoCcS > 0) {
    _hearthbloomNoCcS = Math.max(0, _hearthbloomNoCcS - dt);
  }

  // 5. Sacred Grove expiry check
  if (_groveLightRec && Number.isFinite(ctx.nowMin) && !activeSacredGroveWaystone(ctx.nowMin)) {
    clearSacredGroveLight();
  }
}

/** Triggers `#764 Wyrd Pitch` venom proc on a Druid claw strike (respects immunity & Per-Target ICD). */
export function triggerWyrdPitchClawStrike(attacker, target, { nowMs = Date.now(), dealPoison = null } = {}) {
  if (_wyrdPitchClawS <= 0 || !attacker?.isPlayer || !target || target.isPlayer) return false;
  if (isTargetImmuneToAlchemyPoison(target)) return false;
  const readyAt = _clawPoisonIcd.get(target) ?? 0;
  if (nowMs < readyAt) return false;
  _clawPoisonIcd.set(target, nowMs + WYRD_PITCH_CLAW_ICD_MS);
  const rank = isWayActive('druid') ? wayRank('druid') : 1;
  const dmg = 5 + rank * 2;
  dealPoison?.(target, dmg, { durationS: 5, element: 'poison', source: 'wyrdPitch' });
  return true;
}

// ── Gentle Harvest (Rank II+) & Standalone Forage Flora (offlineProfessions OFF)

/**
 * Druid Gentle Harvest bonus (Rank II+):
 * - `+1` extra herb
 * - ignores `herbsWet` rain penalty
 * - unlocks the first undiscovered effect slot on `herbTemplateIndex` in `alchemyStore.js`!
 */
export function gentleHarvestBonus(entity, herbTemplateIndex) {
  const hasGreenThumb = hasWayBoon('druid', 'green_thumb');
  const isRank2 = isWayActive('druid') && wayRank('druid') >= 2;
  if (!druidHerbalismOn() || (!isRank2 && !(isWayActive('druid') && hasGreenThumb))) {
    return { active: false, bonusCount: 0, ignoreRainWet: false, discoveredSlot: -1 };
  }
  let discoveredSlot = -1;
  if (isRank2 && Number.isInteger(herbTemplateIndex) && ingredientEffectsOf(herbTemplateIndex)) {
    const mask = knownMask(herbTemplateIndex);
    for (let slot = 0; slot < 4; slot++) {
      if ((mask & (1 << slot)) === 0) {
        if (discoverEffect(herbTemplateIndex, slot)) {
          discoveredSlot = slot;
        }
        break;
      }
    }
  }
  const wyrdBonus = activeSynergyDef()?.id === 'wyrd_warden' ? 1 : 0;
  recordWayDeed('druid', { bucket: 'craft', amount: 3, entity });
  shiftWayHarmony('druid', 1, { entity });
  return { active: true, bonusCount: 1 + wyrdBonus, ignoreRainWet: isRank2, discoveredSlot };
}

/** @type {Set<string>} `day:px,py` keys for standalone 1/pixel/day cap */
const _standaloneForaged = new Set();

export function _resetWildcraftForTests() {
  _poulticeHot = null;
  _wyrdPitchClawS = 0;
  _hearthbloomNoCcS = 0;
  _clawPoisonIcd = new WeakMap();
  _channel = null;
  _standaloneForaged.clear();
  clearSacredGroveLight();
}

/**
 * Standalone `Forage Flora` (`foragingCore.js` + `HERB_TABLES`) when `offlineProfessions` is OFF:
 * - `1` forage per map pixel per day (`day:px,py`)
 * - `+1` extra herb when carrying a `Sickle (#1602)` (`FT.Sickle`)
 * - zero QBN quest spam (never invokes `foragingInstall.js`)
 * @param {any} entity
 * @param {{ px: number, py: number, day: number, climate: number, rng?: () => number, say?: (m: string) => void }} ctx
 */
export function forageFloraStandalone(entity, ctx) {
  if (!druidHerbalismOn() || !entity) {
    return { ok: false, reason: 'disabled', items: [], message: '' };
  }
  const px = Math.trunc(Number(ctx?.px) || 0);
  const py = Math.trunc(Number(ctx?.py) || 0);
  const day = Math.trunc(Number(ctx?.day) || 0);
  const key = `${day}:${px},${py}`;
  if (_standaloneForaged.has(key)) {
    const msg = t('ways.wildcraft.forage.doneToday', 'You have already foraged what grows freely here today.');
    ctx.say?.(msg);
    return { ok: false, reason: 'alreadyForaged', items: [], message: msg };
  }
  const rng = typeof ctx.rng === 'function' ? ctx.rng : Math.random;
  const climateTable = HERB_TABLES[ctx.climate] ?? Object.values(HERB_TABLES)[0] ?? null;
  const pool = Array.isArray(climateTable)
    ? climateTable.flat().filter(Number.isInteger)
    : BOTANICAL_FAMILIES.leaf_flower.templates;
  const tpl = pickOneOf(pool.length > 0 ? pool : BOTANICAL_FAMILIES.leaf_flower.templates, rng);
  const hasSickle = hasTemplateInItems(entity, FT.Sickle);
  const intBand = attributeBand(Number(entity?.stats?.intelligence ?? 50));
  const baseQty = 1 + (intBand >= 2 ? 1 : 0) + (hasSickle ? 1 : 0);
  const gentle = gentleHarvestBonus(entity, tpl);
  const totalQty = baseQty + gentle.bonusCount + (hasWayBoon('druid', 'green_thumb') ? 1 : 0);

  _standaloneForaged.add(key);
  entity.items ??= [];
  const herbGroup = PLANT_GROUP_TEMPLATES.p1.includes(tpl) ? 'PlantIngredients1' : 'PlantIngredients2';
  const tplRow = templateByIndex(tpl);
  const herbItem = mintCondition(
    setItemFields({
      group: herbGroup,
      templateIndex: tpl,
      name: tplRow?.name ?? 'Wild Herb',
      stackCount: totalQty,
      weightInKg: Number.isFinite(tplRow?.baseWeight) ? tplRow.baseWeight : 0.1,
      value: Number.isFinite(tplRow?.basePrice) ? tplRow.basePrice : 10,
    }),
  );
  addItem(entity.items, herbItem);
  recordWayDeed('druid', { bucket: 'craft', amount: 4, entity });
  const msg = t('ways.wildcraft.forage.found', 'You gather {count} wild herbs from the undergrowth.', { count: totalQty });
  ctx.say?.(msg);
  return { ok: true, templateIndex: tpl, count: totalQty, hasSickle, discoveredSlot: gentle.discoveredSlot, items: [herbItem], message: msg };
}

// Active-only HUD chip for Wyrd Pitch claw coating & Living Poultice (0 idle chips!)
registerWayHudChipProvider('ways:wildcraft', () => {
  const chips = [];
  if (_wyrdPitchClawS > 0) {
    const secs = Math.ceil(_wyrdPitchClawS);
    chips.push({
      key: 'ways:wyrdPitch',
      id: 'ways:wyrdPitch',
      kind: 'buff',
      name: t('ways.wildcraft.wyrdPitchResin', 'Wyrd Pitch & Venom Resin'),
      glyph: 'poison',
      foot: `${secs}s`,
      blink: secs <= 10,
      meta: t('ways.wildcraft.hud.meta', 'Wildcraft'),
      lines: [t('ways.wildcraft.wyrdPitchActive', 'Wyrd Pitch active ({secs}s)', { secs })],
    });
  }
  if (_poulticeHot) {
    const secs = Math.ceil(_poulticeHot.remainingS);
    chips.push({
      key: 'ways:poultice',
      id: 'ways:poultice',
      kind: 'buff',
      name: t('ways.wildcraft.livingPoultice', 'Living Poultice'),
      glyph: 'way_druid',
      foot: `${secs}s`,
      blink: false,
      meta: t('ways.wildcraft.hud.meta', 'Wildcraft'),
      lines: [t('ways.wildcraft.poulticeActive', 'Living Poultice restoring health ({secs}s)', { secs })],
    });
  }
  if (_hearthbloomNoCcS > 0) {
    const mins = Math.max(1, Math.ceil(_hearthbloomNoCcS / 60));
    chips.push({
      key: 'ways:hearthbloom',
      id: 'ways:hearthbloom',
      kind: 'buff',
      name: t('ways.wildcraft.hearthbloomSteep', 'Hearthbloom Steep'),
      glyph: 'way_druid',
      foot: `${mins}m`,
      blink: false,
      meta: t('ways.wildcraft.hud.meta', 'Wildcraft'),
      lines: [t('ways.wildcraft.hearthbloomUsed', 'Warmth spreads from the Hearthbloom Steep, steadying breath and limb.')],
    });
  }
  if (_channel) {
    const left = Math.max(0.1, _channel.durationS - _channel.elapsedS);
    chips.push({
      key: 'ways:wcChannel',
      id: 'ways:wcChannel',
      kind: 'buff',
      name: t(_channel.def.nameKey, _channel.def.name),
      glyph: 'way_druid',
      foot: `${left.toFixed(1)}s`,
      blink: true,
      meta: t('ways.wildcraft.hud.meta', 'Wildcraft'),
      lines: [t(_channel.def.nameKey, _channel.def.name)],
    });
  }
  return chips;
});

/**
 * Registers lazy runtime hooks (Hearthbloom stamina regen mod) outside module top-level
 * so circular ESM imports (`combatStamina -> ... -> rangerTraps -> druidWildcraft`) never hit TDZ.
 */
export function initDruidWildcraftHooks() {
  registerWayStaminaMod('ways:hearthbloom', () => (_hearthbloomNoCcS > 0 ? { regenBonus: 0.15 } : null));
}

/** Unregisters lazy Hearthbloom stamina mod hook on host teardown. */
export function disposeDruidWildcraftHooks() {
  registerWayStaminaMod('ways:hearthbloom', null);
}

registerPoisonDurationMod('ways:wyrdPitch', wildcraftWeaponPoisonDurationMult);
registerWildcraftYieldProvider(wildcraftYieldMult);
registerSacredGroveShelterCheck(isShelteredBySacredGrove);
registerPlayerStrikeListener('ways:wyrdPitchClaw', (attacker, target, damage, weapon) => {
  if (weapon || !(damage > 0) || !attacker?.isPlayer || !target || target.isPlayer) return;
  triggerWyrdPitchClawStrike(attacker, target, {
    dealPoison: (tgt, dmg) => {
      if (Number.isFinite(tgt.health) && tgt.health > 0) {
        tgt.health = Math.max(0, tgt.health - dmg);
      }
    },
  });
});

registerWaysCleanupHandler('druidWildcraft:runtime', (scope) => {
  if (scope === 'all' || scope === 'scene' || scope === 'restore' || scope === 'druid') {
    _channel = null;
    if (scope === 'all' || scope === 'restore') {
      _poulticeHot = null;
      _wyrdPitchClawS = 0;
      _hearthbloomNoCcS = 0;
      _standaloneForaged.clear();
    }
    if (scope === 'all' || scope === 'scene' || scope === 'restore' || scope === 'druid') {
      clearSacredGroveLight();
    }
  }
});
