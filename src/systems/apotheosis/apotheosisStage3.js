// @ts-check
// Apotheosis Stage 3: expandable 8+8 Pantheon, 71-region influence, diplomacy,
// initial standings, 30-day Grace Period, reactive REGION_FLAGS shifts,
// daily Pantheon AI turns, Chronicle, decrees, and regional war/peace triggers.

import { t, getLocalizedRegionName } from '../textManager.js';
import {
  REGION_NAMES,
  PROVINCE_REGION_NAMES,
  BAY_REGION_COUNT,
  isProvinceRegion,
} from '../../formats/mapsTables.js';
import { REGION_TEMPLES } from '../../formats/mapsFile.js';
import { FACTION_TYPES } from '../../formats/factionFile.js';
import {
  REGION_FLAGS,
  conditionFlag,
  turnOnConditionFlag,
  turnOffConditionFlag,
  createRegionConditions,
} from '../region/regionConditions.js';
import { startFactionEnemies, endFactionEnemies } from '../faction/factionRelations.js';
import { provinceFactionId } from '../faction/provinceFactions.js';
import { DIVINES } from '../guild/guildFactions.js';
import { MOBILE_TYPES } from '../../characters/mobile/mobileTypes.js';
import { APOTHEOSIS_INITIAL_FAITH, isAscendedGod, hasPortfolio } from './apotheosisLive.js';
import {
  addApotheosisFaith,
  spendApotheosisFaith,
  getApotheosisPantheonActivityMultiplier,
  getApotheosisWorldHostilityMultiplier,
  setAlliedChampionBonusHook,
  setPantheonTickHook,
  setMiracleInfluenceHook,
} from './apotheosisStage2.js';

export const TAMRIEL_REGION_COUNT = REGION_NAMES.length; // 62 Iliac Bay + 9 Provinces = 71
export const APOTHEOSIS_GRACE_PERIOD_DAYS = 30;
export const APOTHEOSIS_GRACE_PERIOD_MINUTES = APOTHEOSIS_GRACE_PERIOD_DAYS * 1440;
export const APOTHEOSIS_TRUCE_DAYS = 30;
export const APOTHEOSIS_TRUCE_MINUTES = APOTHEOSIS_TRUCE_DAYS * 1440;

export const PANTHEON_OFFERING_COST = 100;
export const PANTHEON_PACT_COST = 150;
export const PANTHEON_ALLIANCE_COST = 300;
export const PANTHEON_DISCORD_COST = 200;
export const PANTHEON_WAR_COST = 100;
export const GEOPOLITICS_WAR_COST = 350;
export const GEOPOLITICS_PEACE_COST = 300;
export const MAX_CHRONICLE_ENTRIES = 80;

const clamp = (v, lo, hi) => Math.max(lo, Math.min(hi, v));
const round1 = (n) => Math.round((Number(n) || 0) * 10) / 10;

function dayFromMinutes(nowMinutes) {
  return Math.floor((Math.max(0, Number(nowMinutes) || 0)) / 1440);
}

/** Canonical 8 Aedra + 8 Key Daedric Princes (designed so extra Princes or Mannimarco can register dynamically). */
const INITIAL_DEITIES = [
  // ── 8 AEDRA ────────────────────────────────────────────────────────────────
  {
    id: 'akatosh',
    name: 'Akatosh',
    title: 'Dragon God of Time',
    kind: 'aedra',
    factionId: DIVINES.Akatosh,
    artifactSubTypes: [],
    baseUpstart: -25,
    portfolioAffinity: { order: 35, war: 5, magic: 15, shadows: -40 },
    personality: 'guardian',
    allies: ['stendarr', 'mara', 'julianos'],
    enemies: ['mehrunes_dagon', 'molag_bal'],
    color: '#e6c34d',
  },
  {
    id: 'arkay',
    name: 'Arkay',
    title: 'Lord of Life & Death',
    kind: 'aedra',
    factionId: DIVINES.Arkay,
    artifactSubTypes: [],
    baseUpstart: -20,
    portfolioAffinity: { order: 20, war: 0, magic: -25, shadows: -40 },
    personality: 'guardian',
    allies: ['stendarr', 'mara'],
    enemies: ['molag_bal', 'mehrunes_dagon'],
    color: '#c29952',
  },
  {
    id: 'dibella',
    name: 'Dibella',
    title: 'Goddess of Beauty',
    kind: 'aedra',
    factionId: DIVINES.Dibella,
    artifactSubTypes: [],
    baseUpstart: -5,
    portfolioAffinity: { order: 10, war: -35, magic: 20, shadows: 0 },
    personality: 'diplomat',
    allies: ['mara', 'kynareth'],
    enemies: ['molag_bal', 'mehrunes_dagon'],
    color: '#e586b5',
  },
  {
    id: 'julianos',
    name: 'Julianos',
    title: 'God of Wisdom & Logic',
    kind: 'aedra',
    factionId: DIVINES.Julianos,
    artifactSubTypes: [],
    baseUpstart: -15,
    portfolioAffinity: { order: 30, war: -10, magic: 40, shadows: -10 },
    personality: 'diplomat',
    allies: ['akatosh', 'zenithar'],
    enemies: ['sheogorath', 'mehrunes_dagon'],
    color: '#6bb8f0',
  },
  {
    id: 'kynareth',
    name: 'Kynareth',
    title: 'Goddess of Winds & Storms',
    kind: 'aedra',
    factionId: DIVINES.Kynareth,
    artifactSubTypes: [],
    baseUpstart: -10,
    portfolioAffinity: { order: 5, war: 30, magic: 10, shadows: 0 },
    personality: 'diplomat',
    allies: ['dibella', 'zenithar'],
    enemies: ['molag_bal', 'sheogorath'],
    color: '#5ec99b',
  },
  {
    id: 'mara',
    name: 'Mara',
    title: 'Mother of Mercy',
    kind: 'aedra',
    factionId: DIVINES.Mara,
    artifactSubTypes: [],
    baseUpstart: -5,
    portfolioAffinity: { order: 25, war: -45, magic: 5, shadows: -20 },
    personality: 'diplomat',
    allies: ['akatosh', 'dibella', 'stendarr'],
    enemies: ['molag_bal', 'mehrunes_dagon', 'mephala'],
    color: '#f2b880',
  },
  {
    id: 'stendarr',
    name: 'Stendarr',
    title: 'God of Justice & Mercy',
    kind: 'aedra',
    factionId: DIVINES.Stendarr,
    artifactSubTypes: [],
    baseUpstart: -25,
    portfolioAffinity: { order: 40, war: 15, magic: -25, shadows: -50 },
    personality: 'expansionist',
    allies: ['akatosh', 'arkay', 'mara'],
    enemies: ['mehrunes_dagon', 'molag_bal', 'nocturnal', 'mephala'],
    color: '#f5dc7a',
  },
  {
    id: 'zenithar',
    name: 'Zenithar',
    title: 'God of Work & Commerce',
    kind: 'aedra',
    factionId: DIVINES.Zenithar,
    artifactSubTypes: [],
    baseUpstart: -10,
    portfolioAffinity: { order: 30, war: -35, magic: 5, shadows: -40 },
    personality: 'diplomat',
    allies: ['julianos', 'kynareth'],
    enemies: ['nocturnal', 'mehrunes_dagon'],
    color: '#d9a441',
  },

  // ── 8 KEY DAEDRIC PRINCES ──────────────────────────────────────────────────
  {
    id: 'mehrunes_dagon',
    name: 'Mehrunes Dagon',
    title: 'Prince of Destruction',
    kind: 'daedra',
    factionId: 2,
    artifactSubTypes: [1],
    baseUpstart: -25,
    portfolioAffinity: { order: -50, war: 40, magic: 0, shadows: 5 },
    personality: 'expansionist',
    allies: ['boethiah', 'molag_bal'],
    enemies: ['akatosh', 'stendarr', 'mara', 'zenithar'],
    color: '#d9483b',
  },
  {
    id: 'molag_bal',
    name: 'Molag Bal',
    title: 'Lord of Domination',
    kind: 'daedra',
    factionId: 3,
    artifactSubTypes: [2],
    baseUpstart: -30,
    portfolioAffinity: { order: -45, war: 20, magic: 0, shadows: 5 },
    personality: 'expansionist',
    allies: ['mehrunes_dagon', 'mephala'],
    enemies: ['arkay', 'stendarr', 'mara', 'boethiah'],
    color: '#8865f2',
  },
  {
    id: 'boethiah',
    name: 'Boethiah',
    title: 'Prince of Plots & Combat',
    kind: 'daedra',
    factionId: 10,
    artifactSubTypes: [18],
    baseUpstart: 5,
    portfolioAffinity: { order: -25, war: 40, magic: -20, shadows: 30 },
    personality: 'expansionist',
    allies: ['mephala', 'mehrunes_dagon'],
    enemies: ['molag_bal', 'mara'],
    color: '#e06b3c',
  },
  {
    id: 'mephala',
    name: 'Mephala',
    title: 'Webspinner of Secrets',
    kind: 'daedra',
    factionId: 15,
    artifactSubTypes: [22],
    baseUpstart: 0,
    portfolioAffinity: { order: -40, war: 5, magic: 5, shadows: 45 },
    personality: 'schemer',
    allies: ['boethiah', 'nocturnal'],
    enemies: ['mara', 'stendarr'],
    color: '#ab5ce0',
  },
  {
    id: 'nocturnal',
    name: 'Nocturnal',
    title: 'Mistress of Shadows',
    kind: 'daedra',
    factionId: 14,
    artifactSubTypes: [21],
    baseUpstart: 5,
    portfolioAffinity: { order: -45, war: 0, magic: 5, shadows: 45 },
    personality: 'schemer',
    allies: ['mephala', 'azura'],
    enemies: ['stendarr', 'zenithar'],
    color: '#5f74b8',
  },
  {
    id: 'hermaeus_mora',
    name: 'Hermaeus Mora',
    title: 'Scryer of Forbidden Lore',
    kind: 'daedra',
    factionId: 8,
    artifactSubTypes: [5],
    baseUpstart: 0,
    portfolioAffinity: { order: 0, war: -10, magic: 40, shadows: 15 },
    personality: 'schemer',
    allies: ['azura'],
    enemies: ['stendarr'],
    color: '#46a892',
  },
  {
    id: 'azura',
    name: 'Azura',
    title: 'Queen of Dawn & Dusk',
    kind: 'daedra',
    factionId: 16,
    artifactSubTypes: [9],
    baseUpstart: 10,
    portfolioAffinity: { order: 10, war: -10, magic: 35, shadows: 15 },
    personality: 'diplomat',
    allies: ['nocturnal', 'hermaeus_mora'],
    enemies: ['molag_bal', 'sheogorath'],
    color: '#8f9cf5',
  },
  {
    id: 'sheogorath',
    name: 'Sheogorath',
    title: 'Mad God of Isles',
    kind: 'daedra',
    factionId: 9,
    artifactSubTypes: [6],
    baseUpstart: 5,
    portfolioAffinity: { order: -50, war: 10, magic: 20, shadows: 15 },
    personality: 'schemer',
    allies: [],
    enemies: ['julianos', 'azura', 'stendarr'],
    color: '#d9b44a',
  },
];

/** Mutable array/map backing expandable Pantheon registry (preloaded with 8 Aedra + 8 Daedra). */
export const PANTHEON_DEITIES = [];
const DEITY_BY_ID = new Map();

/** Registers a new Deity or Daedric Prince dynamically into the 4X Pantheon registry. */
export function registerPantheonDeity(def) {
  if (!def || typeof def.id !== 'string' || !def.id.trim()) return null;
  const clean = Object.freeze({
    id: def.id.trim(),
    name: def.name || def.id,
    title: def.title || '',
    kind: def.kind === 'aedra' ? 'aedra' : def.kind === 'daedra' ? 'daedra' : 'other',
    factionId: Number.isInteger(def.factionId) ? def.factionId : 0,
    artifactSubTypes: Object.freeze(Array.isArray(def.artifactSubTypes) ? [...def.artifactSubTypes] : []),
    baseUpstart: Number.isFinite(Number(def.baseUpstart)) ? Math.trunc(Number(def.baseUpstart)) : -15,
    portfolioAffinity: Object.freeze({
      order: def.portfolioAffinity?.order ?? 0,
      war: def.portfolioAffinity?.war ?? 0,
      magic: def.portfolioAffinity?.magic ?? 0,
      shadows: def.portfolioAffinity?.shadows ?? 0,
    }),
    personality: def.personality || 'diplomat',
    allies: Object.freeze(Array.isArray(def.allies) ? [...def.allies] : []),
    enemies: Object.freeze(Array.isArray(def.enemies) ? [...def.enemies] : []),
    color: def.color || '#d4c080',
  });
  if (DEITY_BY_ID.has(clean.id)) {
    const idx = PANTHEON_DEITIES.findIndex((d) => d.id === clean.id);
    if (idx >= 0) PANTHEON_DEITIES[idx] = clean;
  } else {
    PANTHEON_DEITIES.push(clean);
  }
  DEITY_BY_ID.set(clean.id, clean);
  return clean;
}

for (const d of INITIAL_DEITIES) registerPantheonDeity(d);

export function getPantheonDeities() {
  return [...PANTHEON_DEITIES];
}

export function getPantheonDeity(godId) {
  return DEITY_BY_ID.get(String(godId ?? '').trim().toLowerCase()) ?? null;
}

const TEMPLE_ORDER_FALLBACK = Object.freeze({
  36: 'kynareth',
  82: 'arkay',
  84: 'stendarr',
  88: 'zenithar',
  92: 'akatosh',
  94: 'dibella',
  98: 'julianos',
  106: 'mara',
});

const PROVINCE_SEED_DOMINION = Object.freeze({
  62: ['akatosh', 'stendarr', 'julianos', 'nocturnal'],       // High Rock (beyond the Bay)
  63: ['kynareth', 'zenithar', 'boethiah', 'mehrunes_dagon'], // Hammerfell
  64: ['kynareth', 'akatosh', 'boethiah', 'sheogorath'],      // Skyrim
  65: ['azura', 'boethiah', 'mephala', 'hermaeus_mora'],      // Morrowind
  66: ['akatosh', 'julianos', 'azura', 'mara'],               // Sumurset Isle
  67: ['kynareth', 'dibella', 'azura', 'nocturnal'],          // Valenwood
  68: ['azura', 'nocturnal', 'kynareth', 'sheogorath'],       // Elsweyr
  69: ['mara', 'arkay', 'hermaeus_mora', 'molag_bal'],        // Black Marsh
  70: ['akatosh', 'stendarr', 'julianos', 'mehrunes_dagon'],  // Cyrodiil
});

const BAY_DAEDRA_ROTATION = ['mehrunes_dagon', 'molag_bal', 'boethiah', 'mephala', 'nocturnal', 'hermaeus_mora', 'azura', 'sheogorath'];
const AEDRA_IDS = ['akatosh', 'arkay', 'dibella', 'julianos', 'kynareth', 'mara', 'stendarr', 'zenithar'];

/** Resolves the canonical patron deity ID for a region (`0..70`), consulting live FACTION.TXT first when loaded. */
export function resolveRegionPatronDeityId(regionIndex, dict = null) {
  if (!Number.isInteger(regionIndex) || regionIndex < 0 || regionIndex >= TAMRIEL_REGION_COUNT) return 'akatosh';
  if (isProvinceRegion(regionIndex)) {
    return PROVINCE_SEED_DOMINION[regionIndex]?.[0] ?? 'akatosh';
  }
  const orderId = REGION_TEMPLES[regionIndex] ?? 0;
  if (orderId > 0 && dict instanceof Map) {
    const rec = dict.get(orderId);
    const parentId = rec?.parent > 0 ? rec.parent : orderId;
    const match = PANTHEON_DEITIES.find((d) => d.factionId === parentId);
    if (match) return match.id;
  }
  if (orderId > 0 && TEMPLE_ORDER_FALLBACK[orderId]) {
    return TEMPLE_ORDER_FALLBACK[orderId];
  }
  return AEDRA_IDS[regionIndex % AEDRA_IDS.length];
}

function getStoredFactionRep(entity, factionId) {
  const dict = entity?.factionRep?.dict;
  if (dict instanceof Map) return Number(dict.get(factionId)?.rep ?? 0) || 0;
  if (entity?.factionRep && typeof entity.factionRep[factionId] === 'number') {
    return entity.factionRep[factionId];
  }
  return 0;
}

function getTempleMembershipBonus(entity, deity) {
  if (!entity || !deity || deity.kind !== 'aedra') return 0;
  const book = entity.guildMemberships?.mortal && typeof entity.guildMemberships.mortal === 'object'
    ? entity.guildMemberships.mortal
    : (entity.guildMemberships && typeof entity.guildMemberships === 'object' ? entity.guildMemberships : {});
  for (const m of Object.values(book)) {
    if (!m || typeof m !== 'object') continue;
    const guildName = String(m.guild ?? m.name ?? '').toLowerCase();
    if (guildName.includes(deity.id) || (m.factionId && m.factionId === deity.factionId)) {
      const rank = Math.max(0, Math.min(9, Number(m.rank) || 0));
      return 15 + rank * 2;
    }
  }
  return 0;
}

function hasRacialCurse(entity, curseName) {
  const cur = entity?.racialOverride;
  if (cur && !cur.ended && cur.racial === curseName) return true;
  if (curseName === 'vampirism') return !!(entity?.isVampire || entity?.vampire);
  if (curseName === 'lycanthropy') return !!(entity?.isWerewolf || entity?.lycanthrope);
  return false;
}

function hasAnyLichState(entity) {
  return !!(
    entity?.lichdom?.active ||
    entity?.lichdom?.isLich ||
    entity?.lichdom?.stage > 0 ||
    entity?.ancientLich ||
    entity?.isLich
  );
}

function computeStatusFromEntry(entry, relation, nowMinutes = null) {
  if (entry.manualWar && (!entry.truceUntilMinutes || (nowMinutes ?? 0) >= entry.truceUntilMinutes)) {
    return 'war';
  }
  if (entry.truceUntilMinutes != null && nowMinutes != null && nowMinutes < entry.truceUntilMinutes) {
    return relation <= -40 ? 'hostile' : 'wary';
  }
  if (relation <= -60) return 'war';
  if (relation <= -40) return 'hostile';
  if (entry.allied && relation >= 50) return 'allied';
  if (entry.pact && relation >= 10) return 'pact';
  if (relation >= 75) return 'allied';
  if (relation >= 40) return 'pact';
  return 'wary';
}

function pairKey(idA, idB) {
  return idA < idB ? `${idA}|${idB}` : `${idB}|${idA}`;
}

const PANTHEON_SEED_RELATIONS = [];
for (const d of PANTHEON_DEITIES) {
  for (const allyId of d.allies) PANTHEON_SEED_RELATIONS.push([pairKey(d.id, allyId), 60]);
  for (const enemyId of d.enemies) PANTHEON_SEED_RELATIONS.push([pairKey(d.id, enemyId), -60]);
}
const _seededInterGod = new WeakSet();

function buildInitialRegions(entity) {
  const dict = entity?.factionRep?.dict instanceof Map ? entity.factionRep.dict : null;
  const ascReg = Number.isInteger(entity?.currentRegionIndex) && entity.currentRegionIndex >= 0 && entity.currentRegionIndex < TAMRIEL_REGION_COUNT
    ? entity.currentRegionIndex
    : 17;
  const playerAscended = isAscendedGod(entity);
  const out = [];

  for (let r = 0; r < TAMRIEL_REGION_COUNT; r++) {
    const shares = {};
    if (isProvinceRegion(r)) {
      const seeds = PROVINCE_SEED_DOMINION[r] ?? ['akatosh', 'stendarr', 'julianos', 'mehrunes_dagon'];
      shares[seeds[0]] = 45;
      shares[seeds[1]] = 25;
      shares[seeds[2]] = 18;
      shares[seeds[3]] = 12;
    } else {
      const primaryAedra = resolveRegionPatronDeityId(r, dict);
      const secAedra = AEDRA_IDS[(r + 3) % AEDRA_IDS.length] === primaryAedra
        ? AEDRA_IDS[(r + 4) % AEDRA_IDS.length]
        : AEDRA_IDS[(r + 3) % AEDRA_IDS.length];
      const d1 = BAY_DAEDRA_ROTATION[r % BAY_DAEDRA_ROTATION.length];
      const d2 = BAY_DAEDRA_ROTATION[(r + 3) % BAY_DAEDRA_ROTATION.length];
      shares[primaryAedra] = 56;
      shares[secAedra] = 16;
      shares[d1] = 18;
      shares[d2] = 10;
    }
    if (playerAscended && r === ascReg) {
      // Newly ascended god sparks a 10% foothold in their ascension region.
      const prevKeys = Object.keys(shares);
      for (const k of prevKeys) shares[k] = round1(shares[k] * 0.9);
      shares.player = 10;
    }
    normalizeShareMap(shares);
    out.push(shares);
  }
  return out;
}

function normalizeShareMap(shares) {
  const keys = Object.keys(shares);
  let sum = 0;
  for (const k of keys) {
    const v = Math.max(0, Number(shares[k]) || 0);
    if (v <= 0.04) {
      delete shares[k];
    } else {
      shares[k] = round1(v);
      sum += shares[k];
    }
  }
  const cleanKeys = Object.keys(shares);
  if (cleanKeys.length === 0) {
    shares.akatosh = 100;
    return shares;
  }
  if (Math.abs(sum - 100) > 0.01) {
    const scale = sum > 0 ? 100 / sum : 1;
    let newSum = 0;
    let maxKey = cleanKeys[0];
    for (const k of cleanKeys) {
      shares[k] = round1(shares[k] * scale);
      newSum += shares[k];
      if (shares[k] > shares[maxKey]) maxKey = k;
    }
    shares[maxKey] = round1(Math.max(0, shares[maxKey] + (100 - newSum)));
  }
  return shares;
}

function pushChronicle(pantheon, { day = 0, minutes = 0, category = 'diplomacy', godId = null, regionIndex = null, text = '' }) {
  if (!pantheon || !text) return;
  if (!Array.isArray(pantheon.chronicle)) pantheon.chronicle = [];
  pantheon.chronicle.unshift({
    id: `chr_${day}_${(pantheon._seq = (pantheon._seq || 0) + 1)}`,
    day,
    minutes,
    category,
    godId,
    regionIndex,
    text,
  });
  if (pantheon.chronicle.length > MAX_CHRONICLE_ENTRIES) {
    pantheon.chronicle.length = MAX_CHRONICLE_ENTRIES;
  }
}

function computeUpstartHistory(entity, deity) {
  const apo = entity?.apotheosis ?? {};
  let hist = deity.baseUpstart;

  // 1. Mortal faction reputation & Temple membership on Ascension
  const rep = getStoredFactionRep(entity, deity.factionId);
  hist += clamp(Math.round(rep / 5), -20, 20);
  hist += getTempleMembershipBonus(entity, deity);
  if (entity?.worshippedDeity && String(entity.worshippedDeity).toLowerCase() === deity.id) {
    hist += 20;
  }

  // 2. Daedric Prince penalty if player shattered their artifact in 13-Artifact ritual
  const sacrificed = Array.isArray(apo.sacrificedArtifacts) ? apo.sacrificedArtifacts : [];
  if (deity.artifactSubTypes.some((sub) => sacrificed.includes(sub))) {
    hist -= 30;
  }

  // 3. Undead / Occult curse modifiers
  if (hasAnyLichState(entity)) {
    if (deity.id === 'arkay' || deity.id === 'stendarr') hist -= 40;
    else if (deity.id === 'mara' || deity.id === 'akatosh') hist -= 20;
    else if (deity.id === 'hermaeus_mora' || deity.id === 'molag_bal') hist += 20;
  }
  if (hasRacialCurse(entity, 'vampirism')) {
    if (deity.id === 'arkay' || deity.id === 'stendarr') hist -= 35;
    else if (deity.id === 'molag_bal') hist += 25;
  }
  if (hasRacialCurse(entity, 'lycanthropy')) {
    if (deity.id === 'stendarr') hist -= 15;
    else if (deity.id === 'boethiah') hist += 20;
  }

  return clamp(Math.trunc(hist), -100, 100);
}

/**
 * Ensures `entity.apotheosis.pantheon` is initialized and normalized with all registered deities,
 * inter-god standings, all 71 Tamriel regional influence maps, and the Chronicle.
 */
export function ensurePantheonState(entity, { nowMinutes = null } = {}) {
  if (!entity || typeof entity !== 'object') return null;
  if (!entity.apotheosis || typeof entity.apotheosis !== 'object') return null;
  const apo = entity.apotheosis;
  const portfolio = apo.portfolio || 'war';
  const refMin = nowMinutes != null && Number.isFinite(Number(nowMinutes))
    ? Math.trunc(Number(nowMinutes))
    : (apo.ascendedAtMinutes ?? 0);

  let createdNow = false;
  if (!apo.pantheon || typeof apo.pantheon !== 'object') {
    apo.pantheon = {
      deities: {},
      interGodRelations: {},
      regionWars: {},
      activeGodWars: [],
      regionInfluence: buildInitialRegions(entity),
      chronicle: [],
      lastPantheonTickDay: dayFromMinutes(refMin),
      initializedPortfolio: portfolio,
      playerJoinedPantheon: isAscendedGod(entity),
      _seq: 0,
    };
    createdNow = true;
  }

  const p = apo.pantheon;
  if (typeof p.playerJoinedPantheon !== 'boolean') {
    p.playerJoinedPantheon = isAscendedGod(entity);
  }
  if (!p.deities || typeof p.deities !== 'object') p.deities = {};
  if (!p.interGodRelations || typeof p.interGodRelations !== 'object') p.interGodRelations = {};
  if (!p.regionWars || typeof p.regionWars !== 'object') p.regionWars = {};
  if (!Array.isArray(p.activeGodWars)) p.activeGodWars = [];
  if (!Array.isArray(p.regionInfluence) || p.regionInfluence.length !== TAMRIEL_REGION_COUNT) {
    p.regionInfluence = buildInitialRegions(entity);
  }
  if (!Array.isArray(p.chronicle)) p.chronicle = [];

  for (const d of PANTHEON_DEITIES) {
    if (!p.deities[d.id] || typeof p.deities[d.id] !== 'object') {
      const personalHistory = computeUpstartHistory(entity, d);
      const relation = clamp(personalHistory + (d.portfolioAffinity[portfolio] ?? 0), -100, 100);
      const hasGrace = relation > -40 && relation < 20;
      p.deities[d.id] = {
        personalHistory,
        relation,
        status: 'wary',
        graceUntilMinutes: hasGrace ? refMin + APOTHEOSIS_GRACE_PERIOD_MINUTES : null,
        truceUntilMinutes: null,
        lastOfferingDay: null,
        allied: false,
        pact: false,
        manualWar: false,
        warscore: 0,
        championsDefeated: 0,
      };
    }
    const entry = p.deities[d.id];
    entry.relation = clamp(
      (Number(entry.personalHistory) || 0) + (d.portfolioAffinity[portfolio] ?? 0),
      -100,
      100,
    );
    entry.status = computeStatusFromEntry(entry, entry.relation, refMin);
  }

  if (!_seededInterGod.has(p.interGodRelations)) {
    for (let i = 0; i < PANTHEON_SEED_RELATIONS.length; i++) {
      const [k, v] = PANTHEON_SEED_RELATIONS[i];
      if (p.interGodRelations[k] === undefined) p.interGodRelations[k] = v;
    }
    _seededInterGod.add(p.interGodRelations);
  }

  if (createdNow && p.playerJoinedPantheon) {
    pushChronicle(p, {
      day: dayFromMinutes(refMin),
      minutes: refMin,
      category: 'diplomacy',
      text: t(
        'apotheosis.pantheon.logStart',
        'A new divinity ascends across Tamriel. Wary Aedra and Daedra grant a 30-day Grace Period; rivals stir at once.',
      ),
    });
  }

  return p;
}

/**
 * Transitions a pre-Ascension simulated Pantheon into active Ascended Godhood:
 * preserves accumulated regional influence, inter-god relations, active wars, and chronicle,
 * while computing fresh `personalHistory`, 30-day Grace Periods, and a 10% foothold.
 */
export function initializePlayerIntoPantheon(entity, nowMinutes = null) {
  const p = ensurePantheonState(entity, { nowMinutes });
  if (!p) return null;
  if (p.playerJoinedPantheon === true) return p;

  const apo = entity.apotheosis;
  const portfolio = apo.portfolio || 'war';
  const refMin = nowMinutes != null && Number.isFinite(Number(nowMinutes))
    ? Math.trunc(Number(nowMinutes))
    : (apo.ascendedAtMinutes ?? 0);

  p.playerJoinedPantheon = true;
  p.initializedPortfolio = portfolio;

  for (const d of PANTHEON_DEITIES) {
    const entry = p.deities[d.id];
    if (!entry) continue;
    const personalHistory = computeUpstartHistory(entity, d);
    const relation = clamp(personalHistory + (d.portfolioAffinity[portfolio] ?? 0), -100, 100);
    const hasGrace = relation > -40 && relation < 20;
    entry.personalHistory = personalHistory;
    entry.relation = relation;
    entry.graceUntilMinutes = hasGrace ? refMin + APOTHEOSIS_GRACE_PERIOD_MINUTES : null;
    entry.status = computeStatusFromEntry(entry, relation, refMin);
  }

  const ascReg = Number.isInteger(entity?.currentRegionIndex) && entity.currentRegionIndex >= 0 && entity.currentRegionIndex < TAMRIEL_REGION_COUNT
    ? entity.currentRegionIndex
    : 17;
  const shares = p.regionInfluence?.[ascReg];
  if (shares && (shares.player ?? 0) < 10) {
    const prevKeys = Object.keys(shares).filter((k) => k !== 'player');
    for (const k of prevKeys) shares[k] = round1(shares[k] * 0.9);
    shares.player = 10;
    normalizeShareMap(shares);
  }

  pushChronicle(p, {
    day: dayFromMinutes(refMin),
    minutes: refMin,
    category: 'diplomacy',
    text: t(
      'apotheosis.pantheon.logStart',
      'A new divinity ascends across Tamriel. Wary Aedra and Daedra grant a 30-day Grace Period; rivals stir at once.',
    ),
  });

  return p;
}

/**
 * Updates Pantheon standings when the player switches Portfolios.
 * Applies a `-20` apostate penalty to strong patrons of the abandoned Portfolio (unless `{ free: true }`).
 */
export function applyPantheonPortfolioSwitch(entity, oldPortfolio, newPortfolio, { free = false, nowMinutes = null } = {}) {
  if (!entity?.apotheosis) return null;
  const p = ensurePantheonState(entity, { nowMinutes });
  if (!p) return null;
  const refMin = nowMinutes ?? entity.apotheosis.ascendedAtMinutes ?? 0;

  if (oldPortfolio && newPortfolio && oldPortfolio !== newPortfolio && !free) {
    for (const d of PANTHEON_DEITIES) {
      if ((d.portfolioAffinity[oldPortfolio] ?? 0) >= 25 && (d.portfolioAffinity[newPortfolio] ?? 0) < 25) {
        const entry = p.deities[d.id];
        if (entry) {
          entry.personalHistory = clamp((entry.personalHistory || 0) - 20, -140, 140);
        }
      }
    }
    pushChronicle(p, {
      day: dayFromMinutes(refMin),
      minutes: refMin,
      category: 'diplomacy',
      text: t(
        'apotheosis.pantheon.logRealign',
        'Portfolio realigned from {old} to {next}: patrons of your former domain resent your apostasy (-20).',
        { old: oldPortfolio, next: newPortfolio },
      ),
    });
  }

  p.initializedPortfolio = newPortfolio;
  for (const d of PANTHEON_DEITIES) {
    const entry = p.deities[d.id];
    if (!entry) continue;
    entry.relation = clamp((entry.personalHistory || 0) + (d.portfolioAffinity[newPortfolio] ?? 0), -100, 100);
    entry.status = computeStatusFromEntry(entry, entry.relation, refMin);
  }
  return p;
}

/** Checks remaining 30-day Grace Period state for a given deity. */
export function getDeityGraceInfo(entity, godId, nowMinutes = null) {
  const p = ensurePantheonState(entity, { nowMinutes });
  const entry = p?.deities?.[godId];
  if (!entry || entry.graceUntilMinutes == null) return { active: false, remainingDays: 0 };
  const ref = nowMinutes ?? entity?.apotheosis?.ascendedAtMinutes ?? 0;
  const remMin = entry.graceUntilMinutes - ref;
  if (remMin <= 0) return { active: false, remainingDays: 0 };
  return { active: true, remainingDays: Math.max(1, Math.ceil(remMin / 1440)) };
}

/**
 * Mutates relation with `godId`, enforcing doubled Grace Period penalties (`x2` + breaks Grace),
 * world hostility scaling, and ally (`+50%`) / enemy (`-25%`) propagation.
 */
export function changeDeityRelation(entity, godId, delta, {
  propagate = true,
  nowMinutes = null,
  reason = '',
  category = 'diplomacy',
} = {}) {
  const deity = getPantheonDeity(godId);
  if (!deity || !entity?.apotheosis) return { ok: false, error: 'Unknown deity.' };
  const p = ensurePantheonState(entity, { nowMinutes });
  const entry = p.deities[deity.id];
  const refMin = nowMinutes ?? entity.apotheosis.ascendedAtMinutes ?? 0;
  const portfolio = entity.apotheosis.portfolio || 'war';

  let rawDelta = Math.trunc(Number(delta) || 0);
  if (rawDelta === 0) return { ok: true, deityId: deity.id, deltaApplied: 0, relation: entry.relation, status: entry.status };

  let brokeGrace = false;
  if (rawDelta < 0 && entry.graceUntilMinutes != null && refMin < entry.graceUntilMinutes) {
    rawDelta *= 2;
    entry.graceUntilMinutes = null;
    brokeGrace = true;
  } else if (rawDelta < 0 && Math.abs(rawDelta) >= 8) {
    const hMult = getApotheosisWorldHostilityMultiplier();
    if (hMult !== 1) rawDelta = Math.trunc(Math.round(rawDelta * hMult));
  }

  const beforeRel = entry.relation;
  entry.personalHistory = clamp((entry.personalHistory || 0) + rawDelta, -140, 140);
  entry.relation = clamp(entry.personalHistory + (deity.portfolioAffinity[portfolio] ?? 0), -100, 100);
  entry.status = computeStatusFromEntry(entry, entry.relation, refMin);

  if (brokeGrace) {
    pushChronicle(p, {
      day: dayFromMinutes(refMin),
      minutes: refMin,
      category: 'against_me',
      godId: deity.id,
      text: t(
        'apotheosis.pantheon.logGraceBroken',
        '{name} revokes your 30-day Grace Period after your offense ({delta} relation)!',
        { name: deity.name, delta: rawDelta },
      ),
    });
  } else if (reason) {
    pushChronicle(p, {
      day: dayFromMinutes(refMin),
      minutes: refMin,
      category,
      godId: deity.id,
      text: reason,
    });
  }

  const propagated = [];
  if (propagate) {
    const allyDelta = Math.trunc(rawDelta * 0.5);
    if (allyDelta !== 0) {
      for (const allyId of deity.allies) {
        const allyDef = getPantheonDeity(allyId);
        const allyEntry = p.deities[allyId];
        if (!allyDef || !allyEntry) continue;
        allyEntry.personalHistory = clamp((allyEntry.personalHistory || 0) + allyDelta, -140, 140);
        allyEntry.relation = clamp(allyEntry.personalHistory + (allyDef.portfolioAffinity[portfolio] ?? 0), -100, 100);
        allyEntry.status = computeStatusFromEntry(allyEntry, allyEntry.relation, refMin);
        propagated.push({ id: allyId, delta: allyDelta });
      }
    }
    const enemyDelta = Math.trunc(-rawDelta * 0.25);
    if (enemyDelta !== 0) {
      for (const enemyId of deity.enemies) {
        const enemyDef = getPantheonDeity(enemyId);
        const enemyEntry = p.deities[enemyId];
        if (!enemyDef || !enemyEntry) continue;
        enemyEntry.personalHistory = clamp((enemyEntry.personalHistory || 0) + enemyDelta, -140, 140);
        enemyEntry.relation = clamp(enemyEntry.personalHistory + (enemyDef.portfolioAffinity[portfolio] ?? 0), -100, 100);
        enemyEntry.status = computeStatusFromEntry(enemyEntry, enemyEntry.relation, refMin);
        propagated.push({ id: enemyId, delta: enemyDelta });
      }
    }
  }

  return {
    ok: true,
    deityId: deity.id,
    beforeRelation: beforeRel,
    deltaApplied: rawDelta,
    relation: entry.relation,
    status: entry.status,
    brokeGrace,
    propagated,
  };
}

// ── 71-REGION TAMRIEL INFLUENCE SYSTEM ────────────────────────────────────────

/** Returns influence shares (`sum = 100`), leading holder, and player's cult share for `regionIndex` (`0..70`). */
export function getRegionInfluence(entity, regionIndex) {
  const idx = clamp(Math.trunc(Number(regionIndex) || 0), 0, TAMRIEL_REGION_COUNT - 1);
  const p = ensurePantheonState(entity);
  const shares = p?.regionInfluence?.[idx] ?? { akatosh: 100 };
  const sorted = Object.entries(shares)
    .filter(([, v]) => v > 0)
    .sort((a, b) => b[1] - a[1]);
  const [leaderId = 'akatosh', leaderShare = 100] = sorted[0] ?? [];
  return {
    regionIndex: idx,
    regionName: getLocalizedRegionName(idx, (i) => REGION_NAMES[i] ?? `Region ${i}`),
    isProvince: isProvinceRegion(idx),
    shares: { ...shares },
    sorted,
    leaderId,
    leaderShare,
    playerShare: round1(shares.player ?? 0),
  };
}

/** Shifts `holderId` (`'player'` or `godId`) by `deltaShare` inside `regionIndex` (`0..70`) and normalizes to 100%. */
export function shiftRegionInfluence(entity, regionIndex, holderId, deltaShare) {
  const idx = clamp(Math.trunc(Number(regionIndex) || 0), 0, TAMRIEL_REGION_COUNT - 1);
  const p = ensurePantheonState(entity);
  if (!p) return null;
  const shares = p.regionInfluence[idx];
  const cur = Number(shares[holderId] ?? 0);
  const target = clamp(round1(cur + (Number(deltaShare) || 0)), 0, 100);
  return setRegionInfluenceShare(entity, idx, holderId, target);
}

/** Explicitly sets `holderId`'s share (`0..100`) in `regionIndex` and rescales all other cults to preserve `sum === 100`. */
export function setRegionInfluenceShare(entity, regionIndex, holderId, targetShare) {
  const idx = clamp(Math.trunc(Number(regionIndex) || 0), 0, TAMRIEL_REGION_COUNT - 1);
  const p = ensurePantheonState(entity);
  if (!p) return null;
  const shares = p.regionInfluence[idx];
  const clampedTarget = round1(clamp(Number(targetShare) || 0, 0, 100));
  const otherKeys = Object.keys(shares).filter((k) => k !== holderId && (shares[k] ?? 0) > 0);
  const otherTotal = otherKeys.reduce((acc, k) => acc + (shares[k] || 0), 0);
  const remaining = round1(100 - clampedTarget);

  if (otherKeys.length === 0 || otherTotal <= 0) {
    if (remaining > 0) {
      const patron = resolveRegionPatronDeityId(idx, entity?.factionRep?.dict ?? null);
      const fallback = patron === holderId ? 'akatosh' : patron;
      shares[fallback] = remaining;
    }
  } else {
    for (const k of otherKeys) {
      shares[k] = round1((shares[k] / otherTotal) * remaining);
    }
  }
  shares[holderId] = clampedTarget;
  normalizeShareMap(shares);
  return getRegionInfluence(entity, idx);
}

/** Summarizes global average influence and count of dominated regions across all 71 Tamriel regions. */
export function getGlobalInfluenceSummary(entity) {
  const p = ensurePantheonState(entity);
  const totals = { player: 0 };
  const dominatedCounts = { player: 0 };
  for (const d of PANTHEON_DEITIES) {
    totals[d.id] = 0;
    dominatedCounts[d.id] = 0;
  }
  if (!p) return { regionCount: TAMRIEL_REGION_COUNT, avgShares: totals, dominatedCounts };

  for (let r = 0; r < TAMRIEL_REGION_COUNT; r++) {
    const shares = p.regionInfluence[r] ?? {};
    let bestId = 'akatosh';
    let bestVal = -1;
    for (const [k, val] of Object.entries(shares)) {
      totals[k] = (totals[k] || 0) + val;
      if (val > bestVal) {
        bestVal = val;
        bestId = k;
      }
    }
    dominatedCounts[bestId] = (dominatedCounts[bestId] || 0) + 1;
  }

  const avgShares = {};
  for (const [k, sum] of Object.entries(totals)) {
    avgShares[k] = round1(sum / TAMRIEL_REGION_COUNT);
  }
  return {
    regionCount: TAMRIEL_REGION_COUNT,
    avgShares,
    dominatedCounts,
  };
}

// ── WORLD SIM 26 REGION_FLAGS -> REGIONAL INFLUENCE SHIFTS ────────────────────

const CONDITION_INFLUENCE_TABLE = Object.freeze([
  { flag: REGION_FLAGS.WarBeginning, deities: ['mehrunes_dagon', 'boethiah'], delta: 0.7, portfolio: 'war' },
  { flag: REGION_FLAGS.WarOngoing, deities: ['mehrunes_dagon', 'boethiah', 'kynareth'], delta: 0.9, portfolio: 'war' },
  { flag: REGION_FLAGS.WarWon, deities: ['akatosh', 'stendarr'], delta: 0.8, portfolio: 'order' },
  { flag: REGION_FLAGS.WarLost, deities: ['molag_bal', 'mehrunes_dagon'], delta: 0.6, portfolio: 'war' },
  { flag: REGION_FLAGS.PlagueBeginning, deities: ['molag_bal', 'arkay'], delta: 0.6, portfolio: null },
  { flag: REGION_FLAGS.PlagueOngoing, deities: ['molag_bal', 'arkay'], delta: 0.8, portfolio: null },
  { flag: REGION_FLAGS.PlagueEnding, deities: ['mara', 'stendarr'], delta: 0.8, portfolio: 'order' },
  { flag: REGION_FLAGS.FamineBeginning, deities: ['molag_bal'], delta: 0.5, portfolio: null },
  { flag: REGION_FLAGS.FamineOngoing, deities: ['molag_bal', 'mehrunes_dagon'], delta: 0.7, portfolio: null },
  { flag: REGION_FLAGS.FamineEnding, deities: ['kynareth', 'mara', 'zenithar'], delta: 0.7, portfolio: 'order' },
  { flag: REGION_FLAGS.WitchBurnings, deities: ['stendarr', 'hermaeus_mora'], delta: 0.6, portfolio: 'magic' },
  { flag: REGION_FLAGS.CrimeWave, deities: ['nocturnal', 'mephala'], delta: 0.9, portfolio: 'shadows' },
  { flag: REGION_FLAGS.NewRuler, deities: ['akatosh', 'boethiah'], delta: 0.5, portfolio: 'order' },
  { flag: REGION_FLAGS.BadHarvest, deities: ['kynareth', 'molag_bal'], delta: 0.5, portfolio: null },
  { flag: REGION_FLAGS.TGMInJail, deities: ['stendarr', 'julianos'], delta: 0.5, portfolio: 'order' },
  { flag: REGION_FLAGS.TGMSetFree, deities: ['nocturnal', 'mephala'], delta: 0.7, portfolio: 'shadows' },
  { flag: REGION_FLAGS.TGMExecuted, deities: ['stendarr', 'arkay'], delta: 0.6, portfolio: 'order' },
  { flag: REGION_FLAGS.NewTGM, deities: ['nocturnal', 'mephala'], delta: 0.8, portfolio: 'shadows' },
  { flag: REGION_FLAGS.PersecutedTemple, deities: ['azura', 'mehrunes_dagon'], delta: 0.7, portfolio: null },
  { flag: REGION_FLAGS.PricesHigh, deities: ['mephala', 'molag_bal'], delta: 0.5, portfolio: 'shadows' },
  { flag: REGION_FLAGS.PricesLow, deities: ['zenithar', 'mara'], delta: 0.6, portfolio: 'order' },
  { flag: REGION_FLAGS.HappyHoliday, deities: ['dibella', 'mara'], delta: 0.6, portfolio: 'order' },
  { flag: REGION_FLAGS.ScaryHoliday, deities: ['sheogorath', 'nocturnal'], delta: 0.6, portfolio: 'shadows' },
  { flag: REGION_FLAGS.HolyHoliday, deities: ['akatosh', 'stendarr', 'julianos', 'arkay'], delta: 0.6, portfolio: 'order' },
  { flag: REGION_FLAGS.MadWizardNearby, deities: ['julianos', 'hermaeus_mora', 'sheogorath'], delta: 0.8, portfolio: 'magic' },
  { flag: REGION_FLAGS.MadWizardDies, deities: ['stendarr', 'julianos'], delta: 0.6, portfolio: 'magic' },
]);

/** Applies World Sim shifts across all 26 `REGION_FLAGS` in `regionIndex`. Returns applied rule count. */
export function applyRegionConditionInfluenceShifts(entity, regionIndex) {
  const store = entity?.regionConditions;
  if (!Array.isArray(store) || !store[regionIndex]) return 0;
  let hits = 0;
  const portfolio = entity?.apotheosis?.portfolio;
  const pShares = ensurePantheonState(entity)?.regionInfluence?.[regionIndex];
  const hasPlayerPresence = (pShares?.player ?? 0) >= 1;

  for (const rule of CONDITION_INFLUENCE_TABLE) {
    if (!conditionFlag(store, regionIndex, rule.flag)) continue;
    hits++;
    for (const deityId of rule.deities) {
      shiftRegionInfluence(entity, regionIndex, deityId, rule.delta);
    }
    if (rule.portfolio && rule.portfolio === portfolio && hasPlayerPresence && isAscendedGod(entity)) {
      shiftRegionInfluence(entity, regionIndex, 'player', rule.delta * 0.6);
    }
  }
  return hits;
}

// ── DAILY PANTHEON AI TURN (1 MOVE / GOD / TICK) ──────────────────────────────

function pickDeityTargetRegion(entity, god, rng, playerActive = true, targetPlayerBias = 0.7) {
  const p = entity.apotheosis.pantheon;
  if (god.kind === 'daedra' && Array.isArray(entity.regionConditions)) {
    const crisisRegs = [];
    for (let r = 0; r < TAMRIEL_REGION_COUNT; r++) {
      if (
        conditionFlag(entity.regionConditions, r, REGION_FLAGS.WarOngoing) ||
        conditionFlag(entity.regionConditions, r, REGION_FLAGS.CrimeWave) ||
        conditionFlag(entity.regionConditions, r, REGION_FLAGS.PlagueOngoing)
      ) {
        crisisRegs.push(r);
      }
    }
    if (crisisRegs.length > 0 && rng() < 0.65) {
      return crisisRegs[Math.floor(rng() * crisisRegs.length) % crisisRegs.length];
    }
  }
  if (playerActive && (p.deities[god.id]?.status === 'war' || p.deities[god.id]?.status === 'hostile')) {
    const playerRegs = [];
    for (let r = 0; r < TAMRIEL_REGION_COUNT; r++) {
      if ((p.regionInfluence[r]?.player ?? 0) >= 5) playerRegs.push(r);
    }
    if (playerRegs.length > 0 && rng() < targetPlayerBias) {
      return playerRegs[Math.floor(rng() * playerRegs.length) % playerRegs.length];
    }
  }
  return Math.floor(rng() * TAMRIEL_REGION_COUNT) % TAMRIEL_REGION_COUNT;
}

function getHeldBastionDefense(entity, regionIndex, godId) {
  const sites = entity?.apotheosis?.cult?.sites;
  if (!sites || !godId || godId === 'player') return 0;
  let active = 0;
  for (const s of Object.values(sites)) {
    if (s && s.regionIndex === regionIndex && s.ownerId === godId) active++;
  }
  return Math.min(0.45, active * 0.15);
}

let _cultDailyTickHook = null;
let _stage34DailyTickHook = null;

/** Registers daily Cult & Edicts simulation callback invoked inside tickPantheonDay. */
export function setCultDailyTickHook(fn) {
  _cultDailyTickHook = typeof fn === 'function' ? fn : null;
}

/** Registers Stage 3.4 Temple Siege & Inter-Deity Religious War daily tick callback. */
export function setStage34DailyTickHook(fn) {
  _stage34DailyTickHook = typeof fn === 'function' ? fn : null;
}

/**
 * Runs daily Pantheon simulation (`worldTick.runDayChange` via `tickApotheosisMythicDecay`):
 * 1) Applies all 26 `REGION_FLAGS` shifts in every region;
 * 2) Gives each of the 16 deities at most 1 global strategic move per day (`apotheosisPantheonActivity`).
 */
export function tickPantheonDay(entity, nowMinutes = 0, { daysOverride = null, rng = Math.random, allowPreAscension = false } = {}) {
  const ascended = isAscendedGod(entity);
  if (!entity || (!ascended && !allowPreAscension)) return { daysProcessed: 0, aiMoves: 0 };
  if (!ascended && allowPreAscension && (!entity.apotheosis || typeof entity.apotheosis !== 'object')) {
    entity.apotheosis = {};
  }
  const p = ensurePantheonState(entity, { nowMinutes });
  if (!p) return { daysProcessed: 0, aiMoves: 0 };
  const playerActive = ascended && p.playerJoinedPantheon !== false;

  const currentDay = dayFromMinutes(nowMinutes);
  let daysToRun = 0;
  if (daysOverride != null) {
    daysToRun = clamp(Math.trunc(Number(daysOverride) || 0), 0, 30);
  } else {
    const prev = p.lastPantheonTickDay ?? currentDay;
    daysToRun = clamp(currentDay - prev, 0, 30);
    p.lastPantheonTickDay = currentDay;
  }
  if (daysToRun <= 0) return { daysProcessed: 0, aiMoves: 0 };

  const actMult = getApotheosisPantheonActivityMultiplier();
  const hostMult = getApotheosisWorldHostilityMultiplier();
  let aiMoves = 0;

  for (let step = 0; step < daysToRun; step++) {
    const simDay = daysOverride != null ? currentDay + step + 1 : currentDay - daysToRun + step + 1;
    const simMin = simDay * 1440;
    const eg4x = playerActive ? (_endgame4xHook?.(entity) ?? null) : null;
    const targetPlayerBias = eg4x?.totalWarActive ? 0.85 : eg4x?.coalitionActive ? 0.80 : 0.70;
    const coalitionPushMult = eg4x?.totalWarActive ? 1.6 : eg4x?.coalitionActive ? 1.35 : 1.0;
    const maxDayCap = eg4x?.totalWarActive ? 5.0 : eg4x?.coalitionActive ? 4.0 : 99;
    const allowHostileErosionToday = step < 5 && !eg4x?.supremeGod;
    let erodedRegionsToday = 0;

    if (Array.isArray(entity.regionConditions)) {
      for (let r = 0; r < TAMRIEL_REGION_COUNT; r++) {
        applyRegionConditionInfluenceShifts(entity, r);
      }
    }

    for (const d of PANTHEON_DEITIES) {
      const entry = p.deities[d.id];
      if (!entry) continue;
      entry.status = computeStatusFromEntry(entry, entry.relation, simMin);
      const chance = clamp(0.35 * actMult, 0.05, 0.95);
      if (rng() >= chance) continue;

      aiMoves++;
      const regIdx = pickDeityTargetRegion(entity, d, rng, playerActive, targetPlayerBias);
      const regName = getLocalizedRegionName(regIdx, (i) => REGION_NAMES[i] ?? `Region ${i}`);
      const graceActive = entry.graceUntilMinutes != null && simMin < entry.graceUntilMinutes;
      const playerShare = p.regionInfluence[regIdx]?.player ?? 0;

      // 1 global strategic move per deity per tick:
      if (
        playerActive &&
        allowHostileErosionToday &&
        erodedRegionsToday < 5 &&
        !graceActive &&
        (entry.status === 'war' || entry.status === 'hostile') &&
        playerShare >= 2
      ) {
        const bastionDef = clamp(Number(_playerBastionHook?.(entity, regIdx) ?? 0) || 0, 0, 0.75);
        const strongholdMult = playerShare >= 75 ? 0.5 : 1.0;
        const rawPressure = (1.5 + rng() * 1.5) * hostMult * coalitionPushMult * (1 - bastionDef) * strongholdMult;
        const pressure = round1(Math.min(playerShare, maxDayCap, Math.max(0.5, rawPressure)));
        erodedRegionsToday++;
        shiftRegionInfluence(entity, regIdx, 'player', -pressure);
        shiftRegionInfluence(entity, regIdx, d.id, pressure);
        pushChronicle(p, {
          day: simDay,
          minutes: simMin,
          category: 'against_me',
          godId: d.id,
          regionIndex: regIdx,
          text: t(
            'apotheosis.pantheon.aiPressure',
            '{name} incites zealous opposition in {region}, eroding your cult (-{pct}%).',
            { name: d.name, region: regName, pct: pressure },
          ),
        });
      } else if (playerActive && entry.status === 'allied' && rng() < 0.45) {
        const aid = 1.5;
        shiftRegionInfluence(entity, regIdx, 'player', aid);
        pushChronicle(p, {
          day: simDay,
          minutes: simMin,
          category: 'my_cult',
          godId: d.id,
          regionIndex: regIdx,
          text: t(
            'apotheosis.pantheon.aiAid',
            'Your ally {name} blesses joint shrines in {region}, lifting your standing (+{pct}%).',
            { name: d.name, region: regName, pct: aid },
          ),
        });
      } else if (d.enemies.length > 0 && rng() < 0.3) {
        const foeId = d.enemies[Math.floor(rng() * d.enemies.length) % d.enemies.length];
        const foeDef = getPantheonDeity(foeId);
        const k = pairKey(d.id, foeId);
        const clashDrop = 5;
        const foeBastion = foeDef ? getHeldBastionDefense(entity, regIdx, foeId) : 0;
        const clashGain = round1(1.5 * (1 - foeBastion));
        p.interGodRelations[k] = clamp((p.interGodRelations[k] ?? -50) - clashDrop, -100, 100);
        shiftRegionInfluence(entity, regIdx, d.id, clashGain);
        if (foeDef) {
          pushChronicle(p, {
            day: simDay,
            minutes: simMin,
            category: 'diplomacy',
            godId: d.id,
            regionIndex: regIdx,
            text: t(
              'apotheosis.pantheon.aiClash',
              '{name} and {foe} clash in {region} over mortal devotion (+{pct}% {name} influence, -{drop} mutual standing -> {rel}).',
              { name: d.name, foe: foeDef.name, region: regName, pct: clashGain, drop: clashDrop, rel: p.interGodRelations[k] },
            ),
          });
        }
      } else {
        shiftRegionInfluence(entity, regIdx, d.id, 1.8);
        pushChronicle(p, {
          day: simDay,
          minutes: simMin,
          category: 'regions',
          godId: d.id,
          regionIndex: regIdx,
          text: t(
            'apotheosis.pantheon.aiExpand',
            '{name} dispatches emissaries across {region} (+1.8% influence).',
            { name: d.name, region: regName },
          ),
        });
      }
    }

    if (playerActive) {
      if (!eg4x?.supremeGod && (eg4x?.dominatedCount ?? 0) >= 10) {
        const weakRegs = [];
        for (let r = 0; r < TAMRIEL_REGION_COUNT; r++) {
          if ((p.regionInfluence[r]?.player ?? 0) < 60) weakRegs.push(r);
        }
        if (weakRegs.length > 0) {
          const dom = eg4x.dominatedCount;
          const waveCount = dom >= 56 ? 4 : dom >= 36 ? 3 : 2;
          const waveGain = dom >= 56 ? 3.5 : dom >= 36 ? 2.8 : 2.0;
          for (let w = 0; w < waveCount && weakRegs.length > 0; w++) {
            const pickIdx = Math.floor(rng() * weakRegs.length) % weakRegs.length;
            const rPick = weakRegs.splice(pickIdx, 1)[0];
            shiftRegionInfluence(entity, rPick, 'player', waveGain);
          }
        }
      }
      _cultDailyTickHook?.(entity, simMin, simDay, rng);
    }
    _stage34DailyTickHook?.(entity, simMin, simDay, rng, null, { preAscension: !playerActive });
    if (playerActive) {
      _endgameDailyHook?.(entity, simMin);
    }
  }

  return { daysProcessed: daysToRun, aiMoves };
}

// ── DIPLOMATIC DECREES & DYNAMIC TRUCE COST ──────────────────────────────────

/** Computes dynamic Faith cost to conclude a Divine Truce from power balance, warscore, and hostility. */
export function computeDivineTruceCost(entity, godId) {
  const deity = getPantheonDeity(godId);
  const p = ensurePantheonState(entity);
  if (!deity || !p) return 500;
  const entry = p.deities[deity.id];
  if (!entry) return 500;
  if ((entry.championsDefeated ?? 0) >= 3) return 0;

  const summary = getGlobalInfluenceSummary(entity);
  const godPower = Math.max(1, summary.avgShares[deity.id] ?? 5);
  const playerPower = Math.max(5, summary.avgShares.player ?? 1);
  const powerRatio = clamp(godPower / playerPower, 0.35, 3.0);
  const hostilityDepth = clamp(Math.abs(Math.min(0, entry.relation)) / 50, 0.6, 2.0);
  const warscoreFactor = clamp(1 - (entry.warscore ?? 0) * 0.12 - (entry.championsDefeated ?? 0) * 0.25, 0.25, 1.4);
  const raw = Math.round(350 * powerRatio * hostilityDepth * warscoreFactor);
  return clamp(raw, 100, 1500);
}

/** Sends a respectful Divine Offering (`100 Faith`) -> `+15` relation (once every 7 days per deity). */
export function sendDivineOffering(entity, godId, { nowMinutes = null, force = false } = {}) {
  const deity = getPantheonDeity(godId);
  if (!deity) return { ok: false, error: t('apotheosis.pantheon.errUnknown', 'Unknown deity.') };
  const p = ensurePantheonState(entity, { nowMinutes });
  const entry = p?.deities?.[deity.id];
  if (!entry) return { ok: false, error: 'Pantheon unavailable.' };
  const diploBlock = !force ? _endgameDiplomacyHook?.(entity, deity.id) : null;
  if (diploBlock?.blocked) return { ok: false, error: diploBlock.reason };
  const refMin = nowMinutes ?? entity.apotheosis?.ascendedAtMinutes ?? 0;
  const curDay = dayFromMinutes(refMin);
  if (!force && entry.lastOfferingDay != null && curDay - entry.lastOfferingDay < 7) {
    return {
      ok: false,
      error: t('apotheosis.pantheon.errOfferingCd', 'You already sent an offering to {name} within the last 7 days.', { name: deity.name }),
    };
  }
  const cost = force ? 0 : PANTHEON_OFFERING_COST;
  const spend = cost > 0
    ? spendApotheosisFaith(entity, cost, { reason: `pantheon_offer_${deity.id}` })
    : { ok: true, spent: 0, faith: entity.apotheosis?.faith ?? 0 };
  if (!spend.ok) return spend;
  entry.lastOfferingDay = curDay;
  const rel = changeDeityRelation(entity, deity.id, 15, {
    nowMinutes: refMin,
    category: 'diplomacy',
  });
  pushChronicle(p, {
    day: curDay,
    minutes: refMin,
    category: 'diplomacy',
    godId: deity.id,
    text: t('apotheosis.pantheon.logOffer', 'Sent a Divine Offering to {name} (+15 relation -> {rel}, -{cost} Faith).', {
      name: deity.name, rel: rel.relation, cost,
    }),
  });
  return { ok: true, deityId: deity.id, faithSpent: cost, faith: spend.faith, relation: rel.relation, status: rel.status };
}

/** Proposes a Non-Aggression Pact (`150 Faith`, requires `relation >= 10`). */
export function proposeDivinePact(entity, godId, { nowMinutes = null, force = false } = {}) {
  const deity = getPantheonDeity(godId);
  if (!deity) return { ok: false, error: t('apotheosis.pantheon.errUnknown', 'Unknown deity.') };
  const p = ensurePantheonState(entity, { nowMinutes });
  const entry = p?.deities?.[deity.id];
  if (!entry) return { ok: false, error: 'Pantheon unavailable.' };
  const diploBlock = !force ? _endgameDiplomacyHook?.(entity, deity.id) : null;
  if (diploBlock?.blocked) return { ok: false, error: diploBlock.reason };
  if (!force && entry.relation < 10) {
    return {
      ok: false,
      error: t('apotheosis.pantheon.errPactRep', '{name} requires at least +10 relation for a Non-Aggression Pact.', { name: deity.name }),
    };
  }
  const cost = force ? 0 : PANTHEON_PACT_COST;
  const spend = cost > 0
    ? spendApotheosisFaith(entity, cost, { reason: `pantheon_pact_${deity.id}` })
    : { ok: true, spent: 0, faith: entity.apotheosis?.faith ?? 0 };
  if (!spend.ok) return spend;
  const refMin = nowMinutes ?? entity.apotheosis?.ascendedAtMinutes ?? 0;
  if (force && entry.relation < 10) {
    entry.personalHistory = clamp((entry.personalHistory || 0) + (10 - entry.relation), -140, 140);
    entry.relation = clamp(entry.personalHistory + (deity.portfolioAffinity[entity.apotheosis?.portfolio] ?? 0), -100, 100);
  }
  entry.pact = true;
  entry.manualWar = false;
  entry.graceUntilMinutes = null;
  const rel = changeDeityRelation(entity, deity.id, 10, {
    nowMinutes: refMin,
    category: 'diplomacy',
  });
  pushChronicle(p, {
    day: dayFromMinutes(refMin),
    minutes: refMin,
    category: 'diplomacy',
    godId: deity.id,
    text: t('apotheosis.pantheon.logPact', 'Signed a Non-Aggression Pact with {name} (+10 relation -> {rel}, -{cost} Faith).', {
      name: deity.name, rel: rel.relation, cost,
    }),
  });
  return { ok: true, deityId: deity.id, faithSpent: cost, faith: spend.faith, relation: entry.relation, status: entry.status };
}

/** Forges a full Divine Alliance (`300 Faith`, requires `relation >= 50`). */
export function forgeDivineAlliance(entity, godId, { nowMinutes = null, force = false } = {}) {
  const deity = getPantheonDeity(godId);
  if (!deity) return { ok: false, error: t('apotheosis.pantheon.errUnknown', 'Unknown deity.') };
  const p = ensurePantheonState(entity, { nowMinutes });
  const entry = p?.deities?.[deity.id];
  if (!entry) return { ok: false, error: 'Pantheon unavailable.' };
  const diploBlock = !force ? _endgameDiplomacyHook?.(entity, deity.id) : null;
  if (diploBlock?.blocked) return { ok: false, error: diploBlock.reason };
  if (!force && entry.relation < 50) {
    return {
      ok: false,
      error: t('apotheosis.pantheon.errAllyRep', '{name} requires at least +50 relation for a Divine Alliance.', { name: deity.name }),
    };
  }
  const cost = force ? 0 : PANTHEON_ALLIANCE_COST;
  const spend = cost > 0
    ? spendApotheosisFaith(entity, cost, { reason: `pantheon_ally_${deity.id}` })
    : { ok: true, spent: 0, faith: entity.apotheosis?.faith ?? 0 };
  if (!spend.ok) return spend;
  const refMin = nowMinutes ?? entity.apotheosis?.ascendedAtMinutes ?? 0;
  if (force && entry.relation < 50) {
    entry.personalHistory = clamp((entry.personalHistory || 0) + (50 - entry.relation), -140, 140);
    entry.relation = clamp(entry.personalHistory + (deity.portfolioAffinity[entity.apotheosis?.portfolio] ?? 0), -100, 100);
  }
  entry.pact = true;
  entry.allied = true;
  entry.manualWar = false;
  entry.graceUntilMinutes = null;
  const rel = changeDeityRelation(entity, deity.id, 15, {
    nowMinutes: refMin,
    category: 'diplomacy',
  });
  pushChronicle(p, {
    day: dayFromMinutes(refMin),
    minutes: refMin,
    category: 'diplomacy',
    godId: deity.id,
    text: t('apotheosis.pantheon.logAlly', 'Forged a Divine Alliance with {name} (+15 relation -> {rel}, -{cost} Faith)!', {
      name: deity.name, rel: rel.relation, cost,
    }),
  });
  return { ok: true, deityId: deity.id, faithSpent: cost, faith: spend.faith, relation: entry.relation, status: entry.status };
}

/** Sows Discord between two deities (`200 Faith`), dropping their mutual standing so they spend AI turns fighting each other. */
export function sowDivineDiscord(entity, godIdA, godIdB, { nowMinutes = null, force = false } = {}) {
  const defA = getPantheonDeity(godIdA);
  const defB = getPantheonDeity(godIdB);
  if (!defA || !defB || defA.id === defB.id) {
    return { ok: false, error: t('apotheosis.pantheon.errDiscordPair', 'Select two distinct deities to sow discord between.') };
  }
  const p = ensurePantheonState(entity, { nowMinutes });
  const cost = force ? 0 : PANTHEON_DISCORD_COST;
  const spend = cost > 0
    ? spendApotheosisFaith(entity, cost, { reason: `pantheon_discord_${defA.id}_${defB.id}` })
    : { ok: true, spent: 0, faith: entity.apotheosis?.faith ?? 0 };
  if (!spend.ok) return spend;
  const refMin = nowMinutes ?? entity.apotheosis?.ascendedAtMinutes ?? 0;
  const k = pairKey(defA.id, defB.id);
  p.interGodRelations[k] = clamp((p.interGodRelations[k] ?? 0) - 50, -100, 100);
  pushChronicle(p, {
    day: dayFromMinutes(refMin),
    minutes: refMin,
    category: 'diplomacy',
    godId: defA.id,
    text: t(
      'apotheosis.pantheon.logDiscord',
      'Whispered lies between {a} and {b} (-50 mutual standing -> {val}, -{cost} Faith).',
      { a: defA.name, b: defB.name, val: p.interGodRelations[k], cost },
    ),
  });
  return {
    ok: true,
    pair: [defA.id, defB.id],
    interRelation: p.interGodRelations[k],
    faithSpent: cost,
    faith: spend.faith,
  };
}

/** Declares Holy War (`100 Faith`), dropping standing by -40 (propagated) and unlocking forceful claims. */
export function declareHolyWar(entity, godId, { nowMinutes = null, force = false } = {}) {
  const deity = getPantheonDeity(godId);
  if (!deity) return { ok: false, error: t('apotheosis.pantheon.errUnknown', 'Unknown deity.') };
  const p = ensurePantheonState(entity, { nowMinutes });
  const entry = p?.deities?.[deity.id];
  if (!entry) return { ok: false, error: 'Pantheon unavailable.' };
  const cost = force ? 0 : PANTHEON_WAR_COST;
  const spend = cost > 0
    ? spendApotheosisFaith(entity, cost, { reason: `pantheon_war_${deity.id}` })
    : { ok: true, spent: 0, faith: entity.apotheosis?.faith ?? 0 };
  if (!spend.ok) return spend;
  const refMin = nowMinutes ?? entity.apotheosis?.ascendedAtMinutes ?? 0;
  entry.pact = false;
  entry.allied = false;
  entry.truceUntilMinutes = null;
  entry.manualWar = true;
  entry.graceUntilMinutes = null;
  const rel = changeDeityRelation(entity, deity.id, -40, {
    nowMinutes: refMin,
    category: 'against_me',
  });
  entry.status = 'war';
  pushChronicle(p, {
    day: dayFromMinutes(refMin),
    minutes: refMin,
    category: 'against_me',
    godId: deity.id,
    text: t('apotheosis.pantheon.logWar', 'Declared Holy War upon {name} ({delta} relation -> {rel}, -{cost} Faith)!', {
      name: deity.name, delta: rel.deltaApplied, rel: entry.relation, cost,
    }),
  });
  return { ok: true, deityId: deity.id, faithSpent: cost, faith: spend.faith, relation: entry.relation, status: entry.status };
}

/** Offers a 30-day Divine Truce (cost calculated dynamically via `computeDivineTruceCost`, or free after defeating 3 Champions). */
export function offerDivineTruce(entity, godId, { nowMinutes = null, byForce = false, force = false } = {}) {
  const deity = getPantheonDeity(godId);
  if (!deity) return { ok: false, error: t('apotheosis.pantheon.errUnknown', 'Unknown deity.') };
  const p = ensurePantheonState(entity, { nowMinutes });
  const entry = p?.deities?.[deity.id];
  if (!entry) return { ok: false, error: 'Pantheon unavailable.' };
  const diploBlock = !force ? _endgameDiplomacyHook?.(entity, deity.id) : null;
  if (diploBlock?.blocked) return { ok: false, error: diploBlock.reason };

  const freeByVictory = byForce || force || (entry.championsDefeated ?? 0) >= 3;
  const cost = freeByVictory ? 0 : computeDivineTruceCost(entity, deity.id);
  const spend = cost > 0
    ? spendApotheosisFaith(entity, cost, { reason: `pantheon_truce_${deity.id}` })
    : { ok: true, spent: 0, faith: entity.apotheosis?.faith ?? 0 };
  if (!spend.ok) return spend;

  const refMin = nowMinutes ?? entity.apotheosis?.ascendedAtMinutes ?? 0;
  entry.manualWar = false;
  entry.championsDefeated = 0;
  entry.truceUntilMinutes = refMin + APOTHEOSIS_TRUCE_MINUTES;
  if (entry.relation <= -60) {
    entry.personalHistory = clamp(entry.personalHistory + 25, -140, 140);
    entry.relation = clamp(entry.personalHistory + (deity.portfolioAffinity[entity.apotheosis.portfolio] ?? 0), -100, 100);
  }
  entry.status = computeStatusFromEntry(entry, entry.relation, refMin);

  pushChronicle(p, {
    day: dayFromMinutes(refMin),
    minutes: refMin,
    category: 'diplomacy',
    godId: deity.id,
    text: freeByVictory
      ? t('apotheosis.pantheon.logTruceForce', 'Forced a 30-day Divine Truce upon {name} (relation -> {rel})!', { name: deity.name, rel: entry.relation })
      : t('apotheosis.pantheon.logTrucePaid', 'Sealed a 30-day Divine Truce with {name} (relation -> {rel}, -{cost} Faith).', { name: deity.name, rel: entry.relation, cost }),
  });

  return {
    ok: true,
    deityId: deity.id,
    faithSpent: cost,
    faith: spend.faith,
    relation: entry.relation,
    status: entry.status,
    truceUntilMinutes: entry.truceUntilMinutes,
  };
}

// ── TARGETED DIVINE GEOPOLITICS (WAR & PEACE BETWEEN TWO REGIONS) ─────────────

function findProvinceFactionId(dict, regionIndex) {
  if (!(dict instanceof Map)) return -1;
  if (isProvinceRegion(regionIndex)) {
    const pid = provinceFactionId('province', regionIndex);
    if (dict.has(pid)) return pid;
  }
  for (const [id, f] of dict) {
    if (f && f.region === regionIndex && f.type === FACTION_TYPES.Province) return id;
  }
  return -1;
}

/** Returns whether two distinct Tamriel regions are currently locked in war. */
export function areRegionsAtWar(entity, regionA, regionB) {
  const rA = Math.trunc(Number(regionA));
  const rB = Math.trunc(Number(regionB));
  if (
    !Number.isInteger(rA) || !Number.isInteger(rB) ||
    rA < 0 || rA >= TAMRIEL_REGION_COUNT || rB < 0 || rB >= TAMRIEL_REGION_COUNT || rA === rB
  ) {
    return false;
  }
  const p = entity?.apotheosis?.pantheon;
  const k = pairKey(String(rA), String(rB));
  if (p?.regionWars && k in p.regionWars) return Boolean(p.regionWars[k]);
  const aWar = conditionFlag(entity?.regionConditions, rA, REGION_FLAGS.WarOngoing)
    || conditionFlag(entity?.regionConditions, rA, REGION_FLAGS.WarBeginning);
  const bWar = conditionFlag(entity?.regionConditions, rB, REGION_FLAGS.WarOngoing)
    || conditionFlag(entity?.regionConditions, rB, REGION_FLAGS.WarBeginning);
  return Boolean(aWar && bWar);
}

/**
 * Targeted geopolitical decree: ignites war between `regionA` and `regionB` (`250 Faith`),
 * setting `WarOngoing` in both regions and wiring faction hostility when `factionRep.dict` exists.
 */
export function igniteRegionWar(entity, regionA, regionB, { nowMinutes = null, force = false } = {}) {
  const rA = Math.trunc(Number(regionA));
  const rB = Math.trunc(Number(regionB));
  if (
    !Number.isInteger(rA) || !Number.isInteger(rB) ||
    rA < 0 || rA >= TAMRIEL_REGION_COUNT || rB < 0 || rB >= TAMRIEL_REGION_COUNT || rA === rB
  ) {
    return { ok: false, error: t('apotheosis.geo.errRegions', 'Select two distinct Tamriel regions.') };
  }
  const nameA = getLocalizedRegionName(rA, (i) => REGION_NAMES[i] ?? `Region ${i}`);
  const nameB = getLocalizedRegionName(rB, (i) => REGION_NAMES[i] ?? `Region ${i}`);
  if (!force && areRegionsAtWar(entity, rA, rB)) {
    return { ok: false, error: t('apotheosis.geo.errAlreadyWar', '{a} and {b} are already at war.', { a: nameA, b: nameB }) };
  }
  const cost = force ? 0 : GEOPOLITICS_WAR_COST;
  const spend = cost > 0
    ? spendApotheosisFaith(entity, cost, { reason: `geo_war_${rA}_${rB}` })
    : { ok: true, spent: 0, faith: entity.apotheosis?.faith ?? 0 };
  if (!spend.ok) return spend;

  const p = ensurePantheonState(entity, { nowMinutes });
  if (p) p.regionWars[pairKey(String(rA), String(rB))] = true;
  if (!Array.isArray(entity.regionConditions)) entity.regionConditions = createRegionConditions(TAMRIEL_REGION_COUNT);
  turnOnConditionFlag(entity.regionConditions, rA, REGION_FLAGS.WarOngoing);
  turnOnConditionFlag(entity.regionConditions, rB, REGION_FLAGS.WarOngoing);
  const cult = entity?.apotheosis?.cult;
  if (cult?.mundaneWarStances) {
    delete cult.mundaneWarStances[rA];
    delete cult.mundaneWarStances[rB];
  }
  if (cult?.mundaneWarPacified) {
    delete cult.mundaneWarPacified[rA];
    delete cult.mundaneWarPacified[rB];
  }

  const dict = entity?.factionRep?.dict;
  if (dict instanceof Map) {
    const fA = findProvinceFactionId(dict, rA);
    const fB = findProvinceFactionId(dict, rB);
    if (fA > 0 && fB > 0) startFactionEnemies(dict, fA, 0, fB);
  }

  for (const reg of [rA, rB]) {
    shiftRegionInfluence(entity, reg, 'mehrunes_dagon', 3);
    shiftRegionInfluence(entity, reg, 'boethiah', 2);
    if (hasPortfolio(entity, 'war') || hasPortfolio(entity, 'shadows')) {
      shiftRegionInfluence(entity, reg, 'player', 4);
    }
  }

  const refMin = nowMinutes ?? entity.apotheosis?.ascendedAtMinutes ?? 0;
  pushChronicle(p, {
    day: dayFromMinutes(refMin),
    minutes: refMin,
    category: 'regions',
    regionIndex: rA,
    text: t(
      'apotheosis.geo.logWar',
      'Ignited Divine War between {a} and {b} (-{cost} Faith).',
      { a: nameA, b: nameB, cost },
    ),
  });

  return { ok: true, action: 'war', regions: [rA, rB], faithSpent: cost, faith: spend.faith };
}

/**
 * Targeted geopolitical decree: enforces peace between `regionA` and `regionB` (`300 Faith`),
 * ending active war flags and faction hostility while boosting Order deities & player cult.
 */
export function enforceRegionPeace(entity, regionA, regionB, { nowMinutes = null, force = false } = {}) {
  const rA = Math.trunc(Number(regionA));
  const rB = Math.trunc(Number(regionB));
  if (
    !Number.isInteger(rA) || !Number.isInteger(rB) ||
    rA < 0 || rA >= TAMRIEL_REGION_COUNT || rB < 0 || rB >= TAMRIEL_REGION_COUNT || rA === rB
  ) {
    return { ok: false, error: t('apotheosis.geo.errRegions', 'Select two distinct Tamriel regions.') };
  }
  const nameA = getLocalizedRegionName(rA, (i) => REGION_NAMES[i] ?? `Region ${i}`);
  const nameB = getLocalizedRegionName(rB, (i) => REGION_NAMES[i] ?? `Region ${i}`);
  if (!force && !areRegionsAtWar(entity, rA, rB)) {
    return { ok: false, error: t('apotheosis.geo.errAlreadyPeace', '{a} and {b} are already at peace.', { a: nameA, b: nameB }) };
  }
  const cost = force ? 0 : GEOPOLITICS_PEACE_COST;
  const spend = cost > 0
    ? spendApotheosisFaith(entity, cost, { reason: `geo_peace_${rA}_${rB}` })
    : { ok: true, spent: 0, faith: entity.apotheosis?.faith ?? 0 };
  if (!spend.ok) return spend;

  const p = ensurePantheonState(entity, { nowMinutes });
  if (p) p.regionWars[pairKey(String(rA), String(rB))] = false;
  if (!Array.isArray(entity.regionConditions)) entity.regionConditions = createRegionConditions(TAMRIEL_REGION_COUNT);
  for (const reg of [rA, rB]) {
    turnOffConditionFlag(entity.regionConditions, reg, REGION_FLAGS.WarBeginning);
    turnOffConditionFlag(entity.regionConditions, reg, REGION_FLAGS.WarOngoing);
    turnOnConditionFlag(entity.regionConditions, reg, REGION_FLAGS.WarWon);
  }

  const dict = entity?.factionRep?.dict;
  if (dict instanceof Map) {
    const fA = findProvinceFactionId(dict, rA);
    const fB = findProvinceFactionId(dict, rB);
    if (fA > 0 && fB > 0) endFactionEnemies(dict, fA, fB);
  }

  for (const reg of [rA, rB]) {
    shiftRegionInfluence(entity, reg, 'akatosh', 2.5);
    shiftRegionInfluence(entity, reg, 'mara', 2.5);
    if (hasPortfolio(entity, 'order') || hasPortfolio(entity, 'magic')) {
      shiftRegionInfluence(entity, reg, 'player', 4);
    }
  }

  const refMin = nowMinutes ?? entity.apotheosis?.ascendedAtMinutes ?? 0;
  pushChronicle(p, {
    day: dayFromMinutes(refMin),
    minutes: refMin,
    category: 'regions',
    regionIndex: rA,
    text: t(
      'apotheosis.geo.logPeace',
      'Enforced Divine Peace between {a} and {b} (-{cost} Faith).',
      { a: nameA, b: nameB, cost },
    ),
  });

  return { ok: true, action: 'peace', regions: [rA, rB], faithSpent: cost, faith: spend.faith };
}

/** Appends an entry directly to the Pantheon Chronicle from sister Stage 3 modules (e.g. Cult & Edicts). */
export function appendPantheonChronicle(entity, entry) {
  const p = ensurePantheonState(entity, { nowMinutes: entry?.minutes ?? 0 });
  if (!p) return null;
  return pushChronicle(p, entry);
}

/** Filters & searches the Pantheon Chronicle (`filter`: 'all'|'my_cult'|'against_me'|'diplomacy'|'regions'). */
export function queryPantheonChronicle(entity, { filter = 'all', search = '' } = {}) {
  const p = ensurePantheonState(entity);
  const rows = p?.chronicle ?? [];
  const q = String(search ?? '').trim().toLowerCase();
  return rows.filter((entry) => {
    if (filter && filter !== 'all' && entry.category !== filter) return false;
    if (!q) return true;
    const deityName = entry.godId ? (getPantheonDeity(entry.godId)?.name ?? entry.godId) : '';
    const regName = entry.regionIndex != null ? (REGION_NAMES[entry.regionIndex] ?? '') : '';
    const hay = `${entry.text ?? ''} ${deityName} ${regName}`.toLowerCase();
    return hay.includes(q);
  });
}

/** Thematic bonus Champion granted when summoning Champions while Allied with a Deity or Daedric Prince. */
export const ALLIED_DEITY_CHAMPIONS = Object.freeze({
  akatosh: Object.freeze({ title: 'Dragon-Knight of Time', mobile: MOBILE_TYPES.Knight, gender: 'male' }),
  arkay: Object.freeze({ title: 'Warden of the Cycle', mobile: MOBILE_TYPES.Spellsword, gender: 'male' }),
  dibella: Object.freeze({ title: 'Muse of Radiance', mobile: MOBILE_TYPES.Bard, gender: 'female' }),
  julianos: Object.freeze({ title: 'Arch-Scribe of Logic', mobile: MOBILE_TYPES.Mage, gender: 'male' }),
  kynareth: Object.freeze({ title: 'Tempest-Ranger of the Sky', mobile: MOBILE_TYPES.Ranger, gender: 'female' }),
  mara: Object.freeze({ title: 'Seraphic Templar of Mercy', mobile: MOBILE_TYPES.Healer, gender: 'female' }),
  stendarr: Object.freeze({ title: 'Crusader of Mercy', mobile: MOBILE_TYPES.Knight, gender: 'male' }),
  zenithar: Object.freeze({ title: 'Ironclad Arbiter of Toil', mobile: MOBILE_TYPES.Warrior, gender: 'male' }),
  mehrunes_dagon: Object.freeze({ title: 'Dremora Scourge of Destruction', mobile: MOBILE_TYPES.FireDaedra, gender: 'male' }),
  molag_bal: Object.freeze({ title: 'Harvester of Coldharbour', mobile: MOBILE_TYPES.DaedraLord, gender: 'male' }),
  boethiah: Object.freeze({ title: 'Blade of Plots', mobile: MOBILE_TYPES.Assassin, gender: 'female' }),
  mephala: Object.freeze({ title: 'Webspinner Seducer', mobile: MOBILE_TYPES.DaedraSeducer, gender: 'female' }),
  nocturnal: Object.freeze({ title: 'Nightingale Shadow-Wraith', mobile: MOBILE_TYPES.Nightblade, gender: 'female' }),
  hermaeus_mora: Object.freeze({ title: 'Seeker of Apocrypha', mobile: MOBILE_TYPES.Sorcerer, gender: 'male' }),
  azura: Object.freeze({ title: 'Starlight Dawn-Guard', mobile: MOBILE_TYPES.Battlemage, gender: 'female' }),
  sheogorath: Object.freeze({ title: 'Golden Jester of Mania', mobile: MOBILE_TYPES.Daedroth, gender: 'male' }),
});

/**
 * Returns the highest-standing Allied deity's bonus Champion descriptor without
 * mutating uninitialized Pantheon state (so tests without Pantheon keep exact base counts).
 */
export function getAlliedGodChampionBonus(entity) {
  const deities = entity?.apotheosis?.pantheon?.deities;
  if (!deities || typeof deities !== 'object') return null;
  let bestDeity = null;
  let bestRel = -Infinity;
  for (const d of PANTHEON_DEITIES) {
    const entry = deities[d.id];
    if (!entry || entry.status !== 'allied') continue;
    const rel = Number(entry.relation) || 0;
    if (rel > bestRel) {
      bestRel = rel;
      bestDeity = d;
    }
  }
  if (!bestDeity) return null;
  const tpl = ALLIED_DEITY_CHAMPIONS[bestDeity.id] ?? {
    title: 'Allied Emissary',
    mobile: MOBILE_TYPES.Knight,
    gender: 'male',
  };
  return {
    deityId: bestDeity.id,
    deityName: bestDeity.name,
    relation: bestRel,
    title: tpl.title,
    mobile: tpl.mobile,
    gender: tpl.gender,
  };
}

let _endgameDailyHook = null;
let _endgameDiplomacyHook = null;
let _endgame4xHook = null;
let _playerBastionHook = null;
let _combatVictoryWaveHook = null;

/** Registers Stage 4 Endgame Crisis daily evaluation hook (avoids circular import with apotheosisEndgame). */
export function setEndgameDailyHook(fn) {
  _endgameDailyHook = typeof fn === 'function' ? fn : null;
}
export function setEndgameDiplomacyHook(fn) {
  _endgameDiplomacyHook = typeof fn === 'function' ? fn : null;
}
export function setEndgame4xHook(fn) {
  _endgame4xHook = typeof fn === 'function' ? fn : null;
}
export function setPlayerBastionHook(fn) {
  _playerBastionHook = typeof fn === 'function' ? fn : null;
}
export function setCombatVictoryWaveHook(fn) {
  _combatVictoryWaveHook = typeof fn === 'function' ? fn : null;
}
export function emitCombatVictory4xWave(entity, opts = {}) {
  return _combatVictoryWaveHook ? _combatVictoryWaveHook(entity, opts) : null;
}

// Register daily Pantheon turn, Allied Champion bonus, and Miracle regional influence hooks into Stage 2 without creating an ESM import cycle.
setPantheonTickHook((entity, nowMinutes, opts) => tickPantheonDay(entity, nowMinutes, opts));
setAlliedChampionBonusHook((entity) => getAlliedGodChampionBonus(entity));
setMiracleInfluenceHook((entity, regionIndex, deltaShare, meta = {}) => {
  const res = shiftRegionInfluence(entity, regionIndex, 'player', deltaShare);
  if (res && Math.abs(deltaShare) >= 1) {
    const regName = getLocalizedRegionName(res.regionIndex, (i) => REGION_NAMES[i] ?? `Region ${i}`);
    const day = dayFromMinutes(meta.nowMinutes ?? entity?._lastWorldMinutes ?? 0);
    const sign = deltaShare > 0 ? '+' : '';
    appendPantheonChronicle(entity, {
      day,
      minutes: meta.nowMinutes ?? entity?._lastWorldMinutes ?? 0,
      category: 'my_cult',
      regionIndex: res.regionIndex,
      text: meta.alignment === 'opposed'
        ? `Public blasphemy (${meta.cmd || 'miracle'}) in ${regName}: ${sign}${deltaShare}% Influence (Apostasy ${meta.apostasyCount ?? 1}/5).`
        : `Public miracle (${meta.cmd || 'miracle'}) before ${meta.witnesses || 1} witnesses in ${regName}: ${sign}${deltaShare}% Influence.`,
    });
  }
  return res;
});
