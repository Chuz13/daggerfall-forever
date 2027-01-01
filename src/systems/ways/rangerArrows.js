// @ts-check
// ═══════════════════════════════════════════════════════════════════
// WAYS OF TAMRIEL — RANGER CUSTOM ARROWS (#770..#775) & FLARES (W2)
//
// - 6 Custom Arrows registered in customTemplates + registerAmmunition
// - Lazy virtual archive WAYS_ITEM_ARCHIVE = 38392 recs 20..25 (+0ms boot)
// - Carried-only cycleSelectedArrow + dry auto-fallback to standard #131
// - Starflight (#564) infinite ONLY for #131; Bound Bow spends carried
//   custom arrows while preserving Planar Mark / Planar Volley
// - weaponPoison.js integration: #772 yields to bottle poison; #775 skips
// - #773 Pitch-Fire relights cold player campfire via survival/camp.js
// - #775 Aether-Flare: max 2 non-shadow adoptLight lights + 18m ai.investigate()
// ═══════════════════════════════════════════════════════════════════

import { WEAPON_MATERIALS } from '../../characters/weapons.js';
import { MOBILE_TYPES } from '../../characters/mobile/mobileTypes.js';
import {
  registerCustomTemplates,
  registerAmmunition,
  registerOwnItemImage,
  registerItemUseHandler,
  mintCondition,
  setItemFields,
} from '../item/itemTemplates.js';
import { addVendorTextures } from '../textureReplacement.js';
import { registerBowAmmoResolver } from '../inventory.js';
import { registerArrowLabelProvider } from '../../ui/hud/hud.js';
import { adoptLight } from '../../render/lightId.js';
import { t } from '../textManager.js';
import { FIRE_MINUTES, fireLit, canStoke } from '../survival/camp.js';
import { isTargetImmuneToAlchemyPoison } from '../alchemy/weaponPoison.js';
import {
  waysMasterOn,
  wayFeatureOn,
  getWayData,
  notifyWaysChanged,
  registerWaysCleanupHandler,
} from './waysStore.js';
import { isWayActive, wayRank } from './waysCore.js';

/** @type {((entity: any, recipeKind: any, opts?: any) => number) | null} */
var _wildcraftYieldProvider;

/** Cycle-free hook registered by `druidWildcraft.js` for `#764` 1.5x yield on `#772/#773/#774`. */
export function registerWildcraftYieldProvider(fn) {
  _wildcraftYieldProvider = typeof fn === 'function' ? fn : null;
}

export const STANDARD_ARROW_TEMPLATE = 131;
export const WAYS_ITEM_ARCHIVE = 38392;

export const RANGER_ARROW_TEMPLATES = Object.freeze({
  broadhead: 770,
  silverBodkin: 771,
  venomBarbed: 772,
  pitchFire: 773,
  hoarfrost: 774,
  aetherFlare: 775,
});

const ARROW_SOURCE_ARCHIVE = 207;
const ARROW_SOURCE_RECORD = 16;

/** Canonical definitions for #770..#775. */
export const RANGER_ARROW_LIST = Object.freeze([
  Object.freeze({
    index: 770,
    key: 'broadhead',
    minRank: 0,
    name: 'Broadhead Arrow',
    nameKey: 'ways.arrow.broadhead',
    tagKey: 'ways.arrow.tag.brd',
    tagFallback: 'BRD',
    basePrice: 5,
    rarity: 2,
    record: 20,
    tint: Object.freeze([206, 98, 72]),
    hudColor: Object.freeze([232, 134, 96, 255]),
    physical: true,
    explosive: false,
    flare: false,
  }),
  Object.freeze({
    index: 771,
    key: 'silverBodkin',
    minRank: 1,
    name: 'Silver-Bodkin Arrow',
    nameKey: 'ways.arrow.silverBodkin',
    tagKey: 'ways.arrow.tag.slv',
    tagFallback: 'SLV',
    basePrice: 12,
    rarity: 4,
    record: 21,
    tint: Object.freeze([218, 230, 246]),
    hudColor: Object.freeze([214, 228, 248, 255]),
    physical: true,
    explosive: false,
    flare: false,
  }),
  Object.freeze({
    index: 772,
    key: 'venomBarbed',
    minRank: 1,
    name: 'Venom-Barbed Arrow',
    nameKey: 'ways.arrow.venomBarbed',
    tagKey: 'ways.arrow.tag.vnm',
    tagFallback: 'VNM',
    basePrice: 14,
    rarity: 4,
    record: 22,
    tint: Object.freeze([88, 206, 84]),
    hudColor: Object.freeze([116, 224, 110, 255]),
    physical: false,
    explosive: false,
    flare: false,
  }),
  Object.freeze({
    index: 773,
    key: 'pitchFire',
    minRank: 2,
    name: 'Pitch-Fire Arrow',
    nameKey: 'ways.arrow.pitchFire',
    tagKey: 'ways.arrow.tag.fir',
    tagFallback: 'FIR',
    basePrice: 18,
    rarity: 5,
    record: 23,
    tint: Object.freeze([242, 114, 42]),
    hudColor: Object.freeze([248, 138, 62, 255]),
    physical: false,
    explosive: true,
    flare: false,
  }),
  Object.freeze({
    index: 774,
    key: 'hoarfrost',
    minRank: 2,
    name: 'Hoarfrost Arrow',
    nameKey: 'ways.arrow.hoarfrost',
    tagKey: 'ways.arrow.tag.frs',
    tagFallback: 'FRS',
    basePrice: 18,
    rarity: 5,
    record: 24,
    tint: Object.freeze([108, 206, 250]),
    hudColor: Object.freeze([130, 214, 252, 255]),
    physical: false,
    explosive: true,
    flare: false,
  }),
  Object.freeze({
    index: 775,
    key: 'aetherFlare',
    minRank: 1,
    name: 'Aether-Flare Arrow',
    nameKey: 'ways.arrow.aetherFlare',
    tagKey: 'ways.arrow.tag.flr',
    tagFallback: 'FLR',
    basePrice: 15,
    rarity: 4,
    record: 25,
    tint: Object.freeze([250, 214, 108]),
    hudColor: Object.freeze([252, 224, 128, 255]),
    physical: false,
    explosive: false,
    flare: true,
  }),
]);

/** Map by templateIndex -> definition. */
export const RANGER_ARROW_DEFS = Object.freeze(
  Object.fromEntries(RANGER_ARROW_LIST.map((d) => [d.index, d])),
);

/** Headless LAW_ONLY rows for `src/systems/item/itemLaw.js`. */
export const RANGER_ARROW_LAW_ROWS = Object.freeze(
  RANGER_ARROW_LIST.map((d) =>
    Object.freeze({
      index: d.index,
      name: d.name,
      group: 'Weapons',
      baseWeight: 0.25,
      hitPoints: 1,
      basePrice: d.basePrice,
      rarity: d.rarity,
      stackable: true,
      isNotRepairable: true,
      hasNoEncumbrance: true,
      worldTextureArchive: WAYS_ITEM_ARCHIVE,
      worldTextureRecord: d.record,
      playerTextureArchive: WAYS_ITEM_ARCHIVE,
      playerTextureRecord: d.record,
    }),
  ),
);

// Register custom templates & ammunition status once at module load
registerCustomTemplates(RANGER_ARROW_LAW_ROWS);
for (const def of RANGER_ARROW_LIST) {
  registerAmmunition(def.index);
  registerOwnItemImage(def.index, () => {
    ensureWaysItemArchiveTextures();
    return { archive: WAYS_ITEM_ARCHIVE, record: def.record };
  });
}

// ── Lazy Virtual Archive 38392 StandIn Tinting (+0ms boot!) ──────────────────

const clampByte = (v) => (v < 0 ? 0 : v > 255 ? 255 : Math.round(v));

/** @param {{ width: number, height: number, data: Uint8Array }} src @param {readonly number[]} tint */
function tintRgba(src, tint, strength = 0.62, bright = 1.06) {
  const { width, height, data } = src;
  const out = new Uint8Array(data.length);
  for (let i = 0; i < data.length; i += 4) {
    const a = data[i + 3];
    if (a === 0) continue;
    const r = data[i];
    const g = data[i + 1];
    const b = data[i + 2];
    const lum = (0.299 * r + 0.587 * g + 0.114 * b) / 255;
    out[i] = clampByte((r * (1 - strength) + tint[0] * (0.35 + 0.85 * lum) * strength) * bright);
    out[i + 1] = clampByte((g * (1 - strength) + tint[1] * (0.35 + 0.85 * lum) * strength) * bright);
    out[i + 2] = clampByte((b * (1 - strength) + tint[2] * (0.35 + 0.85 * lum) * strength) * bright);
    out[i + 3] = a;
  }
  return { width, height, data: out };
}

/** Additional lazy standIn entries registered by other Ways modules (e.g. traps 40..44). */
const _extraArchiveSpecs = [];
let _archiveRegistered = false;

/** Allows sibling Ways modules (e.g. rangerTraps recs 40..44) to register lazy entries into archive 38392. */
export function registerWaysArchiveEntries(specs) {
  if (!Array.isArray(specs)) return;
  for (const s of specs) {
    if (!s || !Number.isInteger(s.record)) continue;
    if (_extraArchiveSpecs.some((x) => x.record === s.record)) continue;
    _extraArchiveSpecs.push(s);
    if (_archiveRegistered) {
      addVendorTextures([buildEntry(s)]);
    }
  }
}

function buildEntry(spec) {
  return {
    archive: WAYS_ITEM_ARCHIVE,
    record: spec.record,
    frame: 0,
    map: 'Albedo',
    standIn: true,
    fileName: spec.fileName,
    build: async (ctx) => {
      const src = await ctx.classicRgba(spec.srcArchive, spec.srcRecord, 0);
      if (!src?.width) return null;
      return tintRgba(src, spec.tint, spec.strength ?? 0.62, spec.bright ?? 1.06);
    },
  };
}

/** Lazily registers WAYS_ITEM_ARCHIVE = 38392 recs 20..25 (and registered extras) on first need. */
export function ensureWaysItemArchiveTextures() {
  if (_archiveRegistered) return 0;
  _archiveRegistered = true;
  const arrowSpecs = RANGER_ARROW_LIST.map((d) => ({
    record: d.record,
    fileName: `ways_arrow_${d.key}`,
    srcArchive: ARROW_SOURCE_ARCHIVE,
    srcRecord: ARROW_SOURCE_RECORD,
    tint: d.tint,
    strength: 0.64,
    bright: 1.06,
  }));
  const all = [...arrowSpecs, ..._extraArchiveSpecs].map(buildEntry);
  return addVendorTextures(all);
}

// ── Queries & Selection ──────────────────────────────────────────────────────

/** True if `itemOrIdx` is one of the 6 Ranger custom arrows (#770..#775). */
export function isRangerArrow(itemOrIdx) {
  const idx = typeof itemOrIdx === 'number' ? itemOrIdx : itemOrIdx?.templateIndex;
  return Number.isInteger(idx) && Object.hasOwn(RANGER_ARROW_DEFS, idx);
}

/** Definition row for a Ranger custom arrow (#770..#775), or null. */
export function rangerArrowDef(itemOrIdx) {
  const idx = typeof itemOrIdx === 'number' ? itemOrIdx : itemOrIdx?.templateIndex;
  return Number.isInteger(idx) ? (RANGER_ARROW_DEFS[idx] ?? null) : null;
}

/** Localized display name of an arrow template (#131 or #770..#775). */
export function arrowDisplayName(templateIndex) {
  const def = rangerArrowDef(templateIndex);
  if (def) return t(def.nameKey, def.name);
  return t('ways.arrow.standard', 'Arrow');
}

/** Short HUD tag for an arrow template (#131 -> 'STD', #770..#775 -> 'BRD'..'FLR'). */
export function arrowShortTag(templateIndex) {
  const def = rangerArrowDef(templateIndex);
  if (def) return t(def.tagKey, def.tagFallback);
  return t('ways.arrow.tag.std', 'STD');
}

/** Currently selected arrow template in canonical `modData['dff.ways'].wayData.ranger.selectedArrow`. */
export function getSelectedArrowTemplate() {
  if (!waysMasterOn() || !wayFeatureOn('ranger')) return STANDARD_ARROW_TEMPLATE;
  const wd = getWayData('ranger');
  const sel = wd?.selectedArrow ?? STANDARD_ARROW_TEMPLATE;
  return sel === STANDARD_ARROW_TEMPLATE || isRangerArrow(sel) ? sel : STANDARD_ARROW_TEMPLATE;
}

/** Sets selected arrow template in canonical Ways state (`131` or `#770..#775`). */
export function setSelectedArrowTemplate(templateIndex, { silent = false } = {}) {
  const valid = templateIndex === STANDARD_ARROW_TEMPLATE || isRangerArrow(templateIndex)
    ? templateIndex
    : STANDARD_ARROW_TEMPLATE;
  const wd = getWayData('ranger');
  if (wd) wd.selectedArrow = valid;
  if (!silent) notifyWaysChanged();
  return valid;
}

function itemsOf(entityOrList) {
  if (Array.isArray(entityOrList)) return entityOrList;
  return Array.isArray(entityOrList?.items) ? entityOrList.items : [];
}

function hasStarflightIn(list) {
  for (const it of list) {
    if (it && it.templateIndex === 564) return true;
  }
  return false;
}

/** Total non-quest arrows of `templateIndex` carried in `entityOrList`. */
export function countArrowStacks(entityOrList, templateIndex) {
  const list = itemsOf(entityOrList);
  let total = 0;
  for (const it of list) {
    if (!it || it.questItem) continue;
    if (it.templateIndex === templateIndex) {
      total += Math.max(0, it.stackCount ?? 1);
    }
  }
  if (templateIndex === STANDARD_ARROW_TEMPLATE && hasStarflightIn(list)) {
    return Math.max(total, 12);
  }
  return total;
}

const ALL_QUIVER_ORDER = Object.freeze([
  STANDARD_ARROW_TEMPLATE,
  770, 771, 772, 773, 774, 775,
]);

/** Returns only arrow templates currently carried (`count > 0`, or `#131` if Starflight is carried). */
export function carriedArrowTypes(entityOrList) {
  const list = itemsOf(entityOrList);
  if (!waysMasterOn() || !wayFeatureOn('ranger')) {
    const stdCount = countArrowStacks(list, STANDARD_ARROW_TEMPLATE);
    return stdCount > 0 ? [STANDARD_ARROW_TEMPLATE] : [];
  }
  const out = [];
  for (const tpl of ALL_QUIVER_ORDER) {
    if (countArrowStacks(list, tpl) > 0) out.push(tpl);
  }
  return out;
}

/**
 * Resolves the active arrow template for `entityOrList`.
 * If the selected custom arrow is dry (`count === 0`), automatically falls back to `#131`
 * and updates `selectedArrow`, returning `{ templateIndex, fellBack, prevTemplate, fallbackMessage }`.
 */
export function activeArrowTemplateFor(entityOrList) {
  const sel = getSelectedArrowTemplate();
  if (sel === STANDARD_ARROW_TEMPLATE) {
    return { templateIndex: STANDARD_ARROW_TEMPLATE, fellBack: false, prevTemplate: null, fallbackMessage: null };
  }
  if (countArrowStacks(entityOrList, sel) > 0) {
    return { templateIndex: sel, fellBack: false, prevTemplate: null, fallbackMessage: null };
  }
  // Dry auto-fallback to standard #131
  setSelectedArrowTemplate(STANDARD_ARROW_TEMPLATE);
  const prevName = arrowDisplayName(sel);
  return {
    templateIndex: STANDARD_ARROW_TEMPLATE,
    fellBack: true,
    prevTemplate: sel,
    fallbackMessage: t('ways.arrow.fallback', 'Last {name} spent; drawing standard arrows.', { name: prevName }),
  };
}

/**
 * Cycles selected arrow ONLY among arrow stacks currently carried in the pack (`count > 0`).
 * @param {any} entityOrList
 * @param {number} [dir] `+1` next, `-1` previous
 */
export function cycleSelectedArrow(entityOrList, dir = 1) {
  const carried = carriedArrowTypes(entityOrList);
  const cur = getSelectedArrowTemplate();
  if (carried.length === 0) {
    return {
      templateIndex: STANDARD_ARROW_TEMPLATE,
      def: null,
      count: 0,
      changed: false,
      message: t('ways.arrow.noneCarried', 'No other arrow types in your pack.'),
    };
  }
  if (carried.length === 1) {
    const only = carried[0];
    const changed = only !== cur;
    if (changed) setSelectedArrowTemplate(only);
    const count = countArrowStacks(entityOrList, only);
    return {
      templateIndex: only,
      def: rangerArrowDef(only),
      count,
      changed,
      message: changed
        ? t('ways.arrow.cycled', 'Quiver set to {name} ({count}).', { name: arrowDisplayName(only), count })
        : t('ways.arrow.noneCarried', 'No other arrow types in your pack.'),
    };
  }
  const idx = carried.indexOf(cur);
  const step = dir < 0 ? -1 : 1;
  const nextIdx = idx < 0 ? 0 : (idx + step + carried.length) % carried.length;
  const nextTpl = carried[nextIdx];
  setSelectedArrowTemplate(nextTpl);
  const count = countArrowStacks(entityOrList, nextTpl);
  return {
    templateIndex: nextTpl,
    def: rangerArrowDef(nextTpl),
    count,
    changed: nextTpl !== cur,
    message: t('ways.arrow.cycled', 'Quiver set to {name} ({count}).', { name: arrowDisplayName(nextTpl), count }),
  };
}

// ── Canonical Factory ────────────────────────────────────────────────────────

/**
 * Computes crafted arrow batch count for `#770..#775`, applying Druid Wildcraft `#764 Wyrd Pitch`
 * `1.5x` yield multiplier for `#772/#773/#774` (`1.0x` when Druid Wildcraft OFF).
 * @param {number} templateIndex
 * @param {number} baseCount
 * @param {any} entity
 * @param {{ consume?: boolean, assumeResin?: boolean }} [opts]
 */
export function arrowCraftBatchCount(templateIndex, baseCount, entity = null, opts = {}) {
  const base = Math.max(1, Math.trunc(Number(baseCount) || 15));
  const mult = _wildcraftYieldProvider ? Number(_wildcraftYieldProvider(entity, templateIndex, opts)) || 1.0 : 1.0;
  return Math.max(1, Math.round(base * mult));
}

/**
 * Creates a lawful, stackable Ranger custom arrow stack (#770..#775).
 * Never stamps `itemQuality` (`takesQuality = kind !== 'arrows'`) so stacks never fragment.
 * @param {number} templateIndex
 * @param {number} [count]
 * @param {{ ensureArt?: boolean }} [opts]
 */
export function createRangerArrow(templateIndex, count = 15, opts = {}) {
  const def = rangerArrowDef(templateIndex);
  if (!def) return null;
  if (opts.ensureArt !== false) ensureWaysItemArchiveTextures();
  const stackCount = Math.max(1, Math.min(500, Math.trunc(Number(count) || 1)));
  const raw = setItemFields({
    group: 'Weapons',
    templateIndex: def.index,
    name: def.name,
    material: 0,
    stackCount,
    weightInKg: 0.25,
    value: def.basePrice,
    worldTextureArchive: WAYS_ITEM_ARCHIVE,
    worldTextureRecord: def.record,
    playerTextureArchive: WAYS_ITEM_ARCHIVE,
    playerTextureRecord: def.record,
  });
  // Arrows never carry items-quality grades (prevents stack fragmentation)
  delete raw.itemQuality;
  return mintCondition(raw);
}

// ── Combat & Recovery Math ───────────────────────────────────────────────────

/**
 * Silver-Bodkin (#771) effective weapon material tier scaled by active Ranger Rank:
 *   Rank 0..II -> Silver (2)
 *   Rank III..IV -> Mithril (5)
 *   Rank V -> Daedric (9)
 */
export function silverBodkinMaterialForRank(rank = 1) {
  const r = Number.isFinite(rank) ? Math.trunc(rank) : 0;
  if (r >= 5) return WEAPON_MATERIALS.Daedric;
  if (r >= 3) return WEAPON_MATERIALS.Mithril;
  return WEAPON_MATERIALS.Silver;
}

/**
 * Recovery probability & returned template when a player arrow hits a foe or sticks in geometry.
 * - Physical (#131, #770, #771): 50% base -> 70% at Ranger Rank III+
 * - Venom-Barbed (#772): 35% returning standard #131
 * - Pitch-Fire (#773), Hoarfrost (#774), Aether-Flare (#775): 0% (consumed)
 */
export function arrowRecoveryChance(templateIndex, rangerRank = 0) {
  const r = Number.isFinite(rangerRank) ? Math.trunc(rangerRank) : 0;
  if (templateIndex === STANDARD_ARROW_TEMPLATE || templateIndex === 770 || templateIndex === 771) {
    return { chance: r >= 3 ? 0.70 : 0.50, returnTemplate: templateIndex };
  }
  if (templateIndex === 772) {
    return { chance: 0.35, returnTemplate: STANDARD_ARROW_TEMPLATE };
  }
  return { chance: 0, returnTemplate: null };
}

const BEAST_MOBILE_TYPES = new Set([
  MOBILE_TYPES.Rat,
  MOBILE_TYPES.GrizzlyBear,
  MOBILE_TYPES.SabertoothTiger,
  MOBILE_TYPES.Spider,
  MOBILE_TYPES.Slaughterfish,
  MOBILE_TYPES.GiantBat,
  MOBILE_TYPES.GiantScorpion,
  MOBILE_TYPES.Spriggan,
  MOBILE_TYPES.Dreugh,
  MOBILE_TYPES.Lamia,
  MOBILE_TYPES.Harpy,
  MOBILE_TYPES.Giant,
  MOBILE_TYPES.Dragonling,
  MOBILE_TYPES.Dragonling_Alternate,
]);

const UNHOLY_OR_LYCAN_TYPES = new Set([
  MOBILE_TYPES.SkeletalWarrior,
  MOBILE_TYPES.Zombie,
  MOBILE_TYPES.Ghost,
  MOBILE_TYPES.Mummy,
  MOBILE_TYPES.Wraith,
  MOBILE_TYPES.Vampire,
  MOBILE_TYPES.VampireAncient,
  MOBILE_TYPES.Lich,
  MOBILE_TYPES.AncientLich,
  MOBILE_TYPES.Werewolf,
  MOBILE_TYPES.Wereboar,
  MOBILE_TYPES.Daedroth,
  MOBILE_TYPES.DaedraSeducer,
  MOBILE_TYPES.DaedraLord,
  MOBILE_TYPES.FireDaedra,
  MOBILE_TYPES.FrostDaedra,
  MOBILE_TYPES.Imp,
]);

function isTargetUnarmoredOrBeast(target) {
  if (!target) return false;
  if (isTargetUndeadDaedraOrLycan(target)) return false;
  const mt = target.mobileType ?? target.basics?.id ?? null;
  if (mt != null && BEAST_MOBILE_TYPES.has(mt)) return true;
  if (target.isClass === false) return true;
  const av = target.armorValues;
  if (Array.isArray(av) && av.length > 0) {
    let minArm = 100;
    for (let i = 0; i < av.length; i++) if (Number.isFinite(av[i]) && av[i] < minArm) minArm = av[i];
    if (minArm >= 100) return true; // DFU 100 = unarmored (0 AR)
  }
  return false;
}

function isTargetUndeadDaedraOrLycan(target) {
  if (!target) return false;
  const mt = target.mobileType ?? target.basics?.id ?? null;
  if (mt != null && UNHOLY_OR_LYCAN_TYPES.has(mt)) return true;
  const grp = target.basics?.enemyGroup ?? target.enemyGroup ?? null;
  // DFU EnemyGroups: 1=Undead, 2=Daedra
  if (grp === 1 || grp === 2 || grp === 'Undead' || grp === 'Daedra') return true;
  return false;
}

const NEUTRAL_ARROW_MODS = Object.freeze({
  arrowTemplate: STANDARD_ARROW_TEMPLATE,
  dmgMult: 1.0,
  armorPiercePct: 0,
  materialOverride: null,
  kArrow: 0.5,
  bleed: null,
  poison: null,
  fireAoe: null,
  frostAoe: null,
  flare: false,
  staminaDrainFp: 0,
  skipWeaponPoison: false,
  skipBasePoison: false,
});

/**
 * Computes per-arrow combat & world hit modifiers for `#770..#775` (dual-core `formulas` + `pcaao`).
 * @param {number} arrowTpl
 * @param {any} attacker
 * @param {any} target
 * @param {{ weapon?: any, rank?: number, isInterrupt?: boolean }} [ctx]
 */
export function rangerArrowHitMods(arrowTpl, attacker, target, ctx = {}) {
  if (!isRangerArrow(arrowTpl)) return NEUTRAL_ARROW_MODS;
  const rank = Number.isFinite(ctx.rank)
    ? Math.max(0, Math.min(5, Math.trunc(/** @type {number} */ (ctx.rank))))
    : (isWayActive('ranger') ? wayRank('ranger') : 0);

  if (arrowTpl === 770) {
    // Broadhead: +15% vs beasts/unarmored, 4s bleed to living
    const bonus = isTargetUnarmoredOrBeast(target) ? 1.15 : 1.0;
    const living = !isTargetUndeadDaedraOrLycan(target) && !isTargetImmuneToAlchemyPoison(target);
    return {
      ...NEUTRAL_ARROW_MODS,
      arrowTemplate: 770,
      dmgMult: bonus,
      bleed: living ? { durationS: 4, dps: 3 + rank, wound: true } : null,
    };
  }

  if (arrowTpl === 771) {
    // Silver-Bodkin: 30% armor pierce, K_ARROW 0.75 (1.3 on interrupt), +25% vs undead/daedra/lycans, rank-scaled material
    const unholy = isTargetUndeadDaedraOrLycan(target);
    return {
      ...NEUTRAL_ARROW_MODS,
      arrowTemplate: 771,
      dmgMult: unholy ? 1.25 : 1.0,
      armorPiercePct: 0.30,
      materialOverride: silverBodkinMaterialForRank(rank),
      kArrow: ctx.isInterrupt ? 1.3 : 0.75,
    };
  }

  if (arrowTpl === 772) {
    // Venom-Barbed: poison DoT + stamina drain; yields base poison to coated weaponPoison bottle (no double proc)
    const hasBottlePoison = Boolean(ctx.weapon?.alchPoison && ctx.weapon.alchPoison.remainingS > 0);
    const immune = isTargetImmuneToAlchemyPoison(target);
    return {
      ...NEUTRAL_ARROW_MODS,
      arrowTemplate: 772,
      poison: (!immune && !hasBottlePoison) ? { durationS: 6, dps: 3 + rank } : null,
      staminaDrainFp: immune ? 0 : 14,
      skipBasePoison: hasBottlePoison,
    };
  }

  if (arrowTpl === 773) {
    // Pitch-Fire: 2.5m fire blast + burn, detonates #787/#789, relights cold player campfire
    return {
      ...NEUTRAL_ARROW_MODS,
      arrowTemplate: 773,
      fireAoe: { radiusM: 2.5, damage: 10 + rank * 3, burnS: 4, burnDps: 2 + Math.floor(rank / 2) },
    };
  }

  if (arrowTpl === 774) {
    // Hoarfrost: 2.0m frost AoE, -30% move speed 5s, heavy fatigue drain -> exhaustionStagger
    return {
      ...NEUTRAL_ARROW_MODS,
      arrowTemplate: 774,
      frostAoe: { radiusM: 2.0, damage: 8 + rank * 2, slowMult: 0.70, slowS: 5.0 },
      staminaDrainFp: 26,
    };
  }

  if (arrowTpl === 775) {
    // Aether-Flare: non-lethal signal flare, skips weaponPoison consumption
    return {
      ...NEUTRAL_ARROW_MODS,
      arrowTemplate: 775,
      dmgMult: 0.65,
      flare: true,
      skipWeaponPoison: true,
    };
  }

  return NEUTRAL_ARROW_MODS;
}

// ── #775 Aether-Flare Light Pool (Max 2, Non-Shadow adoptLight) ──────────────

export const AETHER_FLARE_MAX = 2;
export const AETHER_FLARE_DURATION_S = 45;
export const AETHER_FLARE_LIGHT_RANGE = 14;
export const AETHER_FLARE_REVEAL_M = 10;
export const AETHER_FLARE_LURE_M = 18;
const AETHER_FLARE_COLOR = Object.freeze([1.0, 0.88, 0.56]);

/** @type {Array<{ id: number, pos: number[], light: any, attachedFoe?: any, remainingS: number, revealPulseS: number, removeLight?: ((l: any) => void)|null }>} */
const _flares = [];
let _flareSeq = 1;

function isFinitePos3(p) {
  return Boolean(p && typeof p.length === 'number' && p.length >= 3 && Number.isFinite(p[0]) && Number.isFinite(p[1]) && Number.isFinite(p[2]));
}

/**
 * Spawns an Aether-Flare (#775) dynamic light (max 2 active, `{ shadow: false }`, registered via `adoptLight`)
 * and lures unalerted foes within 18m via `ai.investigate()`.
 * @param {ArrayLike<number>} pos
 * @param {{ addLight?: (l: any) => void, removeLight?: (l: any) => void, foes?: Iterable<any>, say?: (msg: string) => void, attachedFoe?: any }} [opts]
 */
export function spawnAetherFlareLight(pos, opts = {}) {
  if (!isFinitePos3(pos)) return null;
  while (_flares.length >= AETHER_FLARE_MAX) {
    const oldest = _flares.shift();
    if (oldest) oldest.removeLight?.(oldest.light);
  }
  const srcToken = { kind: 'aetherFlare', seq: _flareSeq++ };
  const light = adoptLight(
    {
      x: pos[0],
      y: pos[1] + 0.35,
      z: pos[2],
      range: AETHER_FLARE_LIGHT_RANGE,
      color: [AETHER_FLARE_COLOR[0], AETHER_FLARE_COLOR[1], AETHER_FLARE_COLOR[2]],
      shadow: false,
    },
    srcToken,
  );
  const rec = {
    id: srcToken.seq,
    pos: [pos[0], pos[1], pos[2]],
    light,
    attachedFoe: opts.attachedFoe ?? null,
    remainingS: AETHER_FLARE_DURATION_S,
    revealPulseS: 0,
    removeLight: opts.removeLight ?? null,
  };
  _flares.push(rec);
  opts.addLight?.(light);
  opts.say?.(t('ways.arrow.flareLit', 'The aether-flare burns bright, drawing curious eyes.'));

  // Lure unalerted foes within 18m via ai.investigate()
  if (opts.foes) {
    for (const f of opts.foes) {
      if (!f || f.dead || !f.ai || f.allied || f.hostile === false) continue;
      if (f.ai.noticedPlayer || f.ai.inSight) continue;
      const feet = f.ai.feet;
      if (!isFinitePos3(feet)) continue;
      const d = Math.hypot(feet[0] - pos[0], feet[2] - pos[2]);
      if (d <= AETHER_FLARE_LURE_M && typeof f.ai.investigate === 'function') {
        f.ai.investigate([pos[0], pos[1], pos[2]], { durationS: 6, pace: 0.65 });
      }
    }
  }
  return rec;
}

/** @type {Array<{ foe: any, kind: 'bleed'|'poison'|'burn', dps: number, remainingS: number, tickAccumS: number }>} */
const _arrowDots = [];

function syncEntityArrowDots(foe) {
  const ent = foe?.entity;
  if (!ent) return;
  const active = [];
  for (let i = 0; i < _arrowDots.length; i++) {
    const d = _arrowDots[i];
    if (d.foe === foe && d.remainingS > 0) {
      active.push({ kind: d.kind, remainingS: d.remainingS, dps: d.dps });
    }
  }
  if (active.length > 0) ent._waysArrowDots = active;
  else if (ent._waysArrowDots) delete ent._waysArrowDots;
}

/**
 * Queues or refreshes a pause-safe Ranger special arrow DoT (`#770` bleed, `#772` poison, `#773` burn)
 * ticked inside `tickAetherFlares(dt, { paused, dealDamage })`.
 * @param {any} foe
 * @param {'bleed'|'poison'|'burn'} kind
 * @param {number} dps
 * @param {number} durationS
 */
export function applyRangerArrowDot(foe, kind, dps, durationS) {
  if (!foe || foe.dead || !(dps > 0) || !(durationS > 0)) return false;
  const existing = _arrowDots.find((d) => d.foe === foe && d.kind === kind);
  if (existing) {
    existing.dps = Math.max(existing.dps, dps);
    existing.remainingS = Math.max(existing.remainingS, durationS);
    syncEntityArrowDots(foe);
    return true;
  }
  _arrowDots.push({ foe, kind, dps, remainingS: durationS, tickAccumS: 0 });
  syncEntityArrowDots(foe);
  return true;
}

/** Pause-safe tick for active Aether-Flares + 10m invisibility reveal + Ranger arrow DoTs (`#770/#772/#773`). */
export function tickAetherFlares(dt, ctx = {}) {
  if (ctx.paused || !(dt > 0)) return _flares;
  // Tick Ranger arrow DoTs (#770 Broadhead bleed, #772 Venom-Barbed poison, #773 Pitch-Fire burn)
  for (let i = _arrowDots.length - 1; i >= 0; i--) {
    const dot = _arrowDots[i];
    if (!dot.foe || dot.foe.dead || (dot.foe.entity?.health ?? 1) <= 0) {
      const deadFoe = dot.foe;
      _arrowDots.splice(i, 1);
      syncEntityArrowDots(deadFoe);
      continue;
    }
    dot.remainingS -= dt;
    dot.tickAccumS += dt;
    while (dot.tickAccumS >= 1.0 && !dot.foe.dead) {
      dot.tickAccumS -= 1.0;
      const dmg = Math.max(1, Math.round(dot.dps));
      if (typeof ctx.dealDamage === 'function') {
        ctx.dealDamage(dot.foe, dmg, { source: 'arrowDot', kind: dot.kind });
      } else if (dot.foe.entity && Number.isFinite(dot.foe.entity.health)) {
        dot.foe.entity.health = Math.max(0, dot.foe.entity.health - dmg);
        if (dot.foe.entity.health <= 0) dot.foe.dead = true;
      }
    }
    if (dot.remainingS <= 0 || dot.foe.dead) {
      const doneFoe = dot.foe;
      _arrowDots.splice(i, 1);
      syncEntityArrowDots(doneFoe);
    } else {
      syncEntityArrowDots(dot.foe);
    }
  }
  if (_flares.length === 0) return _flares;
  for (let i = _flares.length - 1; i >= 0; i--) {
    const fl = _flares[i];
    fl.remainingS -= dt;
    if (fl.remainingS <= 0) {
      fl.removeLight?.(fl.light);
      _flares.splice(i, 1);
      continue;
    }
    // Track moving enemy when attached; detach on death so flare stays glowing at corpse
    if (fl.attachedFoe) {
      if (fl.attachedFoe.dead || (fl.attachedFoe.entity?.health ?? 1) <= 0) {
        fl.attachedFoe = null;
      } else if (isFinitePos3(fl.attachedFoe.ai?.feet)) {
        const feet = fl.attachedFoe.ai.feet;
        const hLift = (Number(fl.attachedFoe.ai.height) || 1.8) * 0.65;
        fl.pos[0] = feet[0];
        fl.pos[1] = feet[1] + hLift;
        fl.pos[2] = feet[2];
        fl.light.x = fl.pos[0];
        fl.light.y = fl.pos[1];
        fl.light.z = fl.pos[2];
      }
    }
    // Fade range gently in final 4 seconds
    fl.light.range = fl.remainingS < 4
      ? Math.max(2, AETHER_FLARE_LIGHT_RANGE * (fl.remainingS / 4))
      : AETHER_FLARE_LIGHT_RANGE;
    // Reveal invisible foes within 10m
    if (ctx.foes) {
      for (const f of ctx.foes) {
        if (!f || f.dead || !f.ai?.feet) continue;
        const d = Math.hypot(f.ai.feet[0] - fl.pos[0], f.ai.feet[2] - fl.pos[2]);
        if (d <= AETHER_FLARE_REVEAL_M) {
          f._flareRevealedUntil = (ctx.nowMs ?? Date.now()) + 1200;
        }
      }
    }
  }
  return _flares;
}

/** Active Aether-Flare lights (read-only view for scene light packing). */
export function activeAetherFlareLights() {
  return _flares.map((f) => f.light);
}

/** Floating-origin shift for active Aether-Flares. */
export function offsetAetherFlares(offset) {
  if (!isFinitePos3(offset)) return;
  for (const fl of _flares) {
    fl.pos[0] += offset[0];
    fl.pos[1] += offset[1];
    fl.pos[2] += offset[2];
    fl.light.x += offset[0];
    fl.light.y += offset[1];
    fl.light.z += offset[2];
  }
}

/** Clears all active Aether-Flares & arrow DoTs (scene reset / QuickLoad / Ways off). */
export function clearAetherFlares() {
  for (const fl of _flares) fl.removeLight?.(fl.light);
  _flares.length = 0;
  for (const dot of _arrowDots) {
    if (dot?.foe?.entity?._waysArrowDots) delete dot.foe.entity._waysArrowDots;
  }
  _arrowDots.length = 0;
}

/**
 * #773 Pitch-Fire Arrow world hook: relights a cold player-owned campfire within `radiusM`
 * using canonical `survival/camp.js` rules (`canStoke` / `FIRE_MINUTES`).
 * Supports BOTH raw camp records (`{ pos, litUntil, mine }`) and `createCamps` entries (`{ rec, owner }`).
 * Never touches static dungeon braziers.
 * @param {ArrayLike<number>} pos
 * @param {Iterable<any>|null|undefined} camps
 * @param {{ nowMin?: number, radiusM?: number, say?: (msg: string) => void }} [opts]
 */
export function tryRelightPlayerCampfire(pos, camps, opts = {}) {
  if (!isFinitePos3(pos) || !camps) return null;
  const nowMin = Number.isFinite(opts.nowMin) ? /** @type {number} */ (opts.nowMin) : 0;
  const radiusM = Number.isFinite(opts.radiusM) ? /** @type {number} */ (opts.radiusM) : 2.6;
  for (const entry of camps) {
    if (!entry) continue;
    const rec = entry.rec && isFinitePos3(entry.rec.pos) ? entry.rec : entry;
    if (!rec || !isFinitePos3(rec.pos)) continue;
    const isMine = entry.rec
      ? entry.owner == null
      : (rec.mine !== false && (rec.owner == null || rec.owner === 'me' || rec.mine === true));
    if (!isMine || fireLit(rec, nowMin)) continue;
    if (!canStoke(rec, nowMin, true)) continue;
    const d = Math.hypot(rec.pos[0] - pos[0], rec.pos[1] - pos[1], rec.pos[2] - pos[2]);
    if (d <= radiusM) {
      rec.litUntil = nowMin + FIRE_MINUTES;
      opts.say?.(t('ways.arrow.campfireRelit', 'Your pitch-fire arrow kindles the cold campfire.'));
      return entry;
    }
  }
  return null;
}

/**
 * Formats the live quiver arrow readout for `hud.js` `arrowCountLabel` (Classic, Enhanced Plus, Grimoire, Retro Mode).
 * Returns `null` when standard `#131` is selected so classic Starflight/Conjured/Real behavior stays 100% verbatim.
 * `color` is normalized `[0..1]` RGBA for WebGL Classic HUD `drawText`; `cssColor` is CSS `rgb(...)` for DOM HUD.
 * @param {any} entity
 */
export function arrowCounterLabelFor(entity) {
  if (!waysMasterOn() || !wayFeatureOn('ranger')) return null;
  const resolved = activeArrowTemplateFor(entity);
  const tpl = resolved.templateIndex;
  if (tpl === STANDARD_ARROW_TEMPLATE) return null;
  const def = rangerArrowDef(tpl);
  if (!def) return null;
  const count = countArrowStacks(entity, tpl);
  const tag = arrowShortTag(tpl);
  const [r, g, b, a = 255] = def.hudColor;
  return {
    text: `${count} ${tag}`,
    color: [r / 255, g / 255, b / 255, a / 255],
    cssColor: `rgb(${r}, ${g}, ${b})`,
    arrowTemplate: tpl,
    tag,
    count,
  };
}

registerArrowLabelProvider(arrowCounterLabelFor);

// Register inventory/hotbar Use handlers for custom arrows #770..#775 (selects that arrow in the quiver)
for (const def of RANGER_ARROW_LIST) {
  registerItemUseHandler(def.index, (item, list, ctx = {}) => {
    if (!waysMasterOn() || !wayFeatureOn('ranger')) return null;
    setSelectedArrowTemplate(def.index);
    const pack = ctx?.localItems ?? ctx?.entity?.items ?? list;
    const count = countArrowStacks(pack, def.index);
    return {
      kind: 'text',
      text: t('ways.arrow.cycled', 'Quiver set to {name} ({count}).', { name: arrowDisplayName(def.index), count }),
    };
  });
}

registerBowAmmoResolver((list) => {
  const res = activeArrowTemplateFor(list);
  return {
    templateIndex: res.templateIndex,
    onDryFallback: (spentTpl) => {
      if (spentTpl === STANDARD_ARROW_TEMPLATE) return null;
      setSelectedArrowTemplate(STANDARD_ARROW_TEMPLATE);
      return t('ways.arrow.fallback', 'Last {name} spent; drawing standard arrows.', { name: arrowDisplayName(spentTpl) });
    },
  };
});

registerWaysCleanupHandler('rangerArrows:flares', (scope) => {
  if (scope === 'all' || scope === 'scene' || scope === 'restore' || scope === 'ranger') {
    clearAetherFlares();
  }
});
