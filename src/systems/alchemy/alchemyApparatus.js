// @ts-check
// ═══════════════════════════════════════════════════════════════════
// ALCHEMY APPARATUS — RUNTIME REGISTRY & RESOLUTION (Daggerfall Forever)
//
// Registers templates 740..758 (Journeyman..Secret Master Mortar,
// Apprentice..Secret Master Alembic/Retort/Calcinator), binds classic
// tinted ARENA2 art, handles Mortar Use actions, and resolves active
// apparatus from pack + wagon with optional per-slot overrides.
// ═══════════════════════════════════════════════════════════════════

import {
  registerCustomTemplates,
  registerCustomItemGroup,
  setItemFields,
  mintCondition,
  registerItemUseHandler,
} from '../item/itemTemplates.js';
import { getPref } from '../uiPrefs.js';
import { t } from '../textManager.js';
import { apparatusArtOf } from './alchemyArt.js';
import {
  APPARATUS_KINDS,
  APPARATUS_TIERS,
  ALCHEMY_APPARATUS,
  NEW_ALCHEMY_APPARATUS,
  APPARATUS_TEMPLATE_IDS,
  APPRENTICE_APPARATUS_IDS,
  JOURNEYMAN_APPARATUS_IDS,
  MASTER_APPARATUS_IDS,
  GRANDMASTER_APPARATUS_IDS,
  SECRET_MASTER_APPARATUS_IDS,
  APPARATUS_LAW_ROWS,
  apparatusByTemplate,
} from './alchemyApparatusData.js';

export {
  APPARATUS_KINDS,
  APPARATUS_TIERS,
  ALCHEMY_APPARATUS,
  NEW_ALCHEMY_APPARATUS,
  APPARATUS_TEMPLATE_IDS,
  APPRENTICE_APPARATUS_IDS,
  JOURNEYMAN_APPARATUS_IDS,
  MASTER_APPARATUS_IDS,
  GRANDMASTER_APPARATUS_IDS,
  SECRET_MASTER_APPARATUS_IDS,
  APPARATUS_LAW_ROWS,
  apparatusByTemplate,
};

/** Live toggle read: 5-tier Alchemy Apparatus ON by default. */
export const isAlchemyApparatusOn = () => getPref('alchemyApparatus') !== false;

/** Register templates 740..758 in MiscItems with tinted ARENA2 icons. */
const _rows = NEW_ALCHEMY_APPARATUS.map((def) => {
  const art = apparatusArtOf(def.kind, def.tier);
  return Object.freeze({
    index: def.templateIndex,
    name: def.name,
    baseWeight: def.weight,
    hitPoints: 100,
    basePrice: def.price,
    rarity: def.rarity,
    worldTextureArchive: art.archive,
    worldTextureRecord: art.record,
    playerTextureArchive: 0,
    playerTextureRecord: 0,
    stackable: false,
  });
});

registerCustomTemplates(_rows);
for (const def of NEW_ALCHEMY_APPARATUS) {
  registerCustomItemGroup(def.templateIndex, 'MiscItems');
  if (def.kind === 'mortar') {
    registerItemUseHandler(def.templateIndex, (item) => ({ kind: 'potionMaker', item }));
  }
}

/** @param {any} item */
export const isAlchemyApparatus = (item) =>
  item?.group === 'MiscItems' && apparatusByTemplate(item?.templateIndex) != null;

/** @param {any} item */
export const isMortarApparatus = (item) => {
  const def = apparatusByTemplate(item?.templateIndex);
  return !!def && def.kind === 'mortar';
};

/**
 * Mint an apparatus item strictly via canonical factories.
 * @param {number} templateIndex
 * @returns {any | null}
 */
export function createApparatus(templateIndex) {
  const def = apparatusByTemplate(templateIndex);
  if (!def) return null;
  const art = apparatusArtOf(def.kind, def.tier);
  return mintCondition(
    setItemFields({
      group: 'MiscItems',
      templateIndex: def.templateIndex,
      shortName: def.name,
      longName: def.name,
      value: def.price,
      worldTextureArchive: art.archive,
      worldTextureRecord: art.record,
    }),
  );
}

/** @param {number} templateIndex @param {string} [fallback] */
export function apparatusLocalizedName(templateIndex, fallback = '') {
  const def = apparatusByTemplate(templateIndex);
  if (!def) return fallback || null;
  return t(def.l10nKey, fallback || def.name);
}

/** @param {string} tier */
export function apparatusTierLabel(tier) {
  switch (tier) {
    case 'apprentice': return t('alch.appa.tier.apprentice', 'Apprentice');
    case 'journeyman': return t('alch.appa.tier.journeyman', 'Journeyman');
    case 'master': return t('alch.appa.tier.master', 'Master');
    case 'grandmaster': return t('alch.appa.tier.grandmaster', 'Grandmaster');
    case 'secretMaster': return t('alch.appa.tier.secretMaster', "Secret Master");
    default: return tier;
  }
}

/** @param {string} kind */
export function apparatusKindLabel(kind) {
  switch (kind) {
    case 'mortar': return t('alch.appa.kind.mortar', 'Mortar');
    case 'alembic': return t('alch.appa.kind.alembic', 'Alembic');
    case 'retort': return t('alch.appa.kind.retort', 'Retort');
    case 'calcinator': return t('alch.appa.kind.calcinator', 'Calcinator');
    default: return kind;
  }
}

/**
 * Scan playerEntity.items and playerEntity.wagonItems for carried apparatus.
 * Deduplicates by templateIndex and sorts best-first by quality.
 * @param {any} playerEntity
 * @returns {Record<'mortar'|'alembic'|'retort'|'calcinator', import('./alchemyApparatusData.js').ApparatusDef[]>}
 */
export function carriedApparatusByKind(playerEntity) {
  /** @type {Record<'mortar'|'alembic'|'retort'|'calcinator', import('./alchemyApparatusData.js').ApparatusDef[]>} */
  const out = { mortar: [], alembic: [], retort: [], calcinator: [] };
  if (!playerEntity) return out;
  const seen = new Set();
  const sources = [playerEntity.items, playerEntity.wagonItems];
  for (const list of sources) {
    if (!Array.isArray(list)) continue;
    for (const it of list) {
      if (!it || !Number.isInteger(it.templateIndex)) continue;
      if (seen.has(it.templateIndex)) continue;
      const def = apparatusByTemplate(it.templateIndex);
      if (!def) continue;
      seen.add(it.templateIndex);
      out[def.kind].push(def);
    }
  }
  for (const kind of APPARATUS_KINDS) {
    out[kind].sort((a, b) => b.quality - a.quality || b.templateIndex - a.templateIndex);
  }
  return out;
}

/** Virtual Apprentice Mortar lent by an alchemy station when none is carried. */
const STATION_LENT_MORTAR = Object.freeze({
  templateIndex: 586,
  kind: 'mortar',
  tier: 'apprentice',
  name: 'Mortar and Pestle',
  l10nKey: 'item.mortarAndPestle',
  weight: 1.5,
  price: 120,
  rarity: 5,
  quality: 0.5,
  powerBonus: 0,
  potentBonus: 0,
  mwId: 'apparatus_a_mortar_01',
});

/**
 * Resolve active apparatus for brewing (best carried of each kind unless overridden).
 * Returns all `null` (`enabled: false`) when `feat:alchemy-apparatus` is turned off.
 * @param {any} playerEntity
 * @param {{ atStation?: boolean, overrides?: Record<string, number> | null }} [opts]
 */
export function resolveActiveApparatus(playerEntity, { atStation = false, overrides = null } = {}) {
  const available = carriedApparatusByKind(playerEntity);
  if (!isAlchemyApparatusOn()) {
    return {
      mortar: null,
      alembic: null,
      retort: null,
      calcinator: null,
      available,
      stationLentMortar: false,
      enabled: false,
    };
  }

  /** @type {Record<string, import('./alchemyApparatusData.js').ApparatusDef | null>} */
  const chosen = { mortar: null, alembic: null, retort: null, calcinator: null };
  for (const kind of APPARATUS_KINDS) {
    const list = available[kind];
    const ov = overrides?.[kind];
    if (ov === 0) {
      chosen[kind] = null;
      continue;
    }
    if (Number.isInteger(ov) && ov > 0) {
      const match = list.find((d) => d.templateIndex === ov);
      if (match) {
        chosen[kind] = match;
        continue;
      }
    }
    chosen[kind] = list[0] ?? null;
  }

  let stationLentMortar = false;
  if (atStation && !chosen.mortar && overrides?.mortar !== 0) {
    chosen.mortar = STATION_LENT_MORTAR;
    stationLentMortar = true;
  }

  return {
    mortar: chosen.mortar,
    alembic: chosen.alembic,
    retort: chosen.retort,
    calcinator: chosen.calcinator,
    available,
    stationLentMortar,
    enabled: true,
  };
}

/**
 * Format item-card info lines for an alchemy apparatus item.
 * @param {any} item
 * @returns {string[]}
 */
export function apparatusCardLines(item) {
  const def = apparatusByTemplate(item?.templateIndex);
  if (!def) return [];
  const lines = [
    `${apparatusKindLabel(def.kind)} · ${apparatusTierLabel(def.tier)} (${t('alch.appa.quality', 'Quality {q}', { q: def.quality })})`,
  ];
  if (def.kind === 'mortar') {
    const pct = Math.round((def.powerBonus ?? 0) * 100);
    if (pct > 0 || (def.potentBonus ?? 0) > 0) {
      lines.push(`• ${t('alch.appa.stat.mortar', 'All brews +{p}% · Potent +{c}%', { p: pct, c: def.potentBonus ?? 0 })}`);
    }
    lines.push(`• ${t('alch.appa.stat.mortarUse', 'Opens portable Potion Maker')}`);
  } else if (def.kind === 'alembic') {
    const cut = Math.round((def.sideEffectCut ?? 0) * 100);
    const dur = Math.round((def.poisonDurBonus ?? 0) * 100);
    lines.push(`• ${t('alch.appa.stat.alembicCut', 'Side-effects -{p}%', { p: cut })}`);
    lines.push(`• ${t('alch.appa.stat.alembicPoison', 'Poison duration +{p}%', { p: dur })}`);
    if ((def.puritySaveBonus ?? 0) > 0) {
      lines.push(`• ${t('alch.appa.stat.alembicSave', 'Purity: Save reagent +{p}%', { p: def.puritySaveBonus })}`);
    }
  } else if (def.kind === 'retort') {
    lines.push(`• ${t('alch.appa.stat.retort', 'Positive effects +{p}%', { p: Math.round((def.positiveBonus ?? 0) * 100) })}`);
  } else if (def.kind === 'calcinator') {
    lines.push(`• ${t('alch.appa.stat.calcinator', 'All effects +{p}%', { p: Math.round((def.allBonus ?? 0) * 100) })}`);
  }
  return lines;
}
