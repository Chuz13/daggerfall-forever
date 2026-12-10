// @ts-check
// BESTIARY-STORE: Pure-leaf persistence, study progression, anti-farm guards, and Tier 4 Mastery bonuses.
// Imports zero modules from scenes/ or ui/ to prevent circular dependencies with combat/formulas and systems/effects.

import { ENEMY_BASICS, isClassEnemyId, enemyDisplayName } from '../../characters/enemy/enemyBasics.js';
import { getPref } from '../uiPrefs.js';
import { getLocalizedEnemyName } from '../textManager.js';
import { registerModSaveData } from '../modSaveData.js';

export const BESTIARY_MOD_KEY = 'dff.bestiary';
export const BESTIARY_PREF_MODE = 'dffBestiaryMode';
export const BESTIARY_PREF_MASTERY_BONUS = 'dffBestiaryMasteryBonus';

export const BESTIARY_THRESHOLDS = Object.freeze({
  common: Object.freeze([1, 3, 6, 12]),
  uncommon: Object.freeze([1, 2, 5, 9]),
  rare: Object.freeze([1, 2, 3, 5]),
});

const _pacifiedSeen = new WeakSet();
const _soulTrappedSeen = new WeakSet();
const _harvestedSeen = new WeakSet();
const _harvestedKeys = new Set();

/** @type {((info: { mobileType: number, name: string, tier: number, prevTier: number }) => void) | null} */
let _tierUpListener = null;
export function setBestiaryTierUpListener(fn) {
  _tierUpListener = typeof fn === 'function' ? fn : null;
}

export function speciesRarity(mobileType) {
  const id = Number(mobileType);
  if (!Number.isFinite(id)) return 'common';
  if (isClassEnemyId(id)) return 'uncommon';
  const lvl = Number(ENEMY_BASICS[id]?.level ?? 1);
  if (lvl >= 15) return 'rare';
  if (lvl >= 7) return 'uncommon';
  return 'common';
}

export function thresholdsForSpecies(mobileType) {
  return BESTIARY_THRESHOLDS[speciesRarity(mobileType)];
}

export function isAlliedUnit(foeOrEntity) {
  if (!foeOrEntity) return false;
  const foe = foeOrEntity?.entity ? foeOrEntity : null;
  const entity = foe ? foe.entity : foeOrEntity;
  if (!entity) return false;
  if (entity.isPlayer || entity.isMinion || entity.isConjured || entity.isAllied || entity.playerSummon) return true;
  if (foe && (foe.isCompanion || foe.companion != null || foe.isMinion || foe.isConjured || foe.isAllied || foe.playerSummon)) {
    return true;
  }
  return false;
}

function resolveEntity(foeOrEntity) {
  if (!foeOrEntity) return null;
  return foeOrEntity.entity ? foeOrEntity.entity : foeOrEntity;
}

function resolveMobileType(foeOrEntity) {
  const e = resolveEntity(foeOrEntity);
  const mt = e?.mobileType ?? foeOrEntity?.mobileType;
  return Number.isInteger(mt) ? mt : null;
}

let _liveBestiary = { v: 1, entries: {} };

function normalizeBestiaryStore(rec) {
  const out = { v: 1, entries: {} };
  const src = rec?.entries;
  if (!src || typeof src !== 'object' || Array.isArray(src)) return out;
  for (const [k, v] of Object.entries(src)) {
    if (!/^\d{1,5}$/.test(k) || !v || typeof v !== 'object') continue;
    out.entries[k] = {
      s: Math.max(0, Number(v.s) || 0),
      k: Math.max(0, Number(v.k) || 0),
      p: Math.max(0, Number(v.p) || 0),
      st: Math.max(0, Number(v.st) || 0),
      h: Math.max(0, Number(v.h) || 0),
      d: Math.max(0, Number(v.d) || 0),
      r: Array.isArray(v.r) ? v.r.filter((x) => Number.isInteger(x) && x >= 0) : [],
      fd: Math.max(0, Number(v.fd) || 0),
    };
  }
  return out;
}

registerModSaveData(BESTIARY_MOD_KEY, {
  newSaveData: () => ({ v: 1, entries: {} }),
  getSaveData: () => normalizeBestiaryStore(_liveBestiary),
  restoreSaveData: (rec) => {
    _liveBestiary = normalizeBestiaryStore(rec);
  },
});

function ensureStore(player) {
  if (!player || typeof player !== 'object') return _liveBestiary;
  if (!player.modData || typeof player.modData !== 'object') player.modData = {};
  const existing = player.modData[BESTIARY_MOD_KEY];
  if (!existing || typeof existing !== 'object') {
    player.modData[BESTIARY_MOD_KEY] = _liveBestiary;
  } else if (existing !== _liveBestiary) {
    _liveBestiary = existing;
  }
  const store = player.modData[BESTIARY_MOD_KEY];
  if (!store.entries || typeof store.entries !== 'object') store.entries = {};
  return store;
}

function ensureEntry(player, mobileType, day = 0) {
  const store = ensureStore(player);
  if (!store || !Number.isInteger(mobileType)) return null;
  const key = String(mobileType);
  let rec = store.entries[key];
  if (!rec || typeof rec !== 'object') {
    rec = { s: 0, k: 0, p: 0, st: 0, h: 0, d: 0, r: [], fd: Number.isFinite(day) ? Math.floor(day) : 0 };
    store.entries[key] = rec;
  }
  if (!Array.isArray(rec.r)) rec.r = [];
  return rec;
}

export function bestiaryRecord(player, mobileType) {
  const entries = player?.modData?.[BESTIARY_MOD_KEY]?.entries ?? _liveBestiary?.entries;
  if (!entries || !Number.isInteger(mobileType)) return null;
  return entries[String(mobileType)] ?? null;
}

export function bestiaryTierFromPoints(studyPoints, mobileType) {
  if (!(studyPoints >= 0)) return 0;
  const th = thresholdsForSpecies(mobileType);
  let tier = 0;
  for (let i = 0; i < th.length; i++) {
    if (studyPoints >= th[i]) tier = i + 1;
  }
  return tier;
}

/** Real earned tier (-1 if never encountered, 0..4 otherwise). */
export function bestiaryTier(player, mobileType) {
  const rec = bestiaryRecord(player, mobileType);
  if (!rec) return -1;
  return bestiaryTierFromPoints(Number(rec.s) || 0, mobileType);
}

/** Effective UI/Inspect tier (returns 4 when Full Data mode is active). */
export function bestiaryEffectiveTier(player, mobileType) {
  if (getPref(BESTIARY_PREF_MODE) === 'full') return 4;
  return bestiaryTier(player, mobileType);
}

export function isBestiaryFullData() {
  return getPref(BESTIARY_PREF_MODE) === 'full';
}

export function isSpeciesMastered(player, mobileType) {
  return bestiaryTier(player, mobileType) >= 4;
}

function addRegion(rec, regionIndex) {
  if (!rec || !Number.isInteger(regionIndex) || regionIndex < 0) return;
  if (!rec.r.includes(regionIndex)) rec.r.push(regionIndex);
}

function addStudyPoints(player, mobileType, pts, { regionIndex = null, day = 0, counter = null } = {}) {
  if (!player || !Number.isInteger(mobileType)) return null;
  const prevTier = bestiaryTier(player, mobileType);
  const rec = ensureEntry(player, mobileType, day);
  if (!rec) return null;
  if (counter && Object.hasOwn(rec, counter)) rec[counter] = (Number(rec[counter]) || 0) + 1;
  if (pts > 0) rec.s = (Number(rec.s) || 0) + pts;
  addRegion(rec, regionIndex);
  const nextTier = bestiaryTier(player, mobileType);
  if (nextTier > Math.max(0, prevTier) && _tierUpListener) {
    const name = getLocalizedEnemyName(mobileType, enemyDisplayName(mobileType) ?? `#${mobileType}`);
    _tierUpListener({ mobileType, name, tier: nextTier, prevTier: Math.max(0, prevTier) });
  }
  return { rec, tier: nextTier, prevTier };
}

export function recordBestiarySighting(player, foeOrEntity, { regionIndex = null, day = 0 } = {}) {
  if (!player || isAlliedUnit(foeOrEntity)) return null;
  const mt = resolveMobileType(foeOrEntity);
  if (mt == null) return null;
  const rec = ensureEntry(player, mt, day);
  addRegion(rec, regionIndex);
  return rec;
}

export function recordBestiaryKill(player, foeOrEntity, { regionIndex = null, day = 0 } = {}) {
  if (!player || isAlliedUnit(foeOrEntity)) return null;
  const entity = resolveEntity(foeOrEntity);
  const mt = resolveMobileType(foeOrEntity);
  if (mt == null) return null;
  const isSpecial = !!(
    entity?.elite ||
    entity?.boss ||
    entity?.raidLeader ||
    entity?.champion ||
    (Array.isArray(entity?.bossTraits) && entity.bossTraits.length > 0)
  );
  return addStudyPoints(player, mt, isSpecial ? 2 : 1, { regionIndex, day, counter: 'k' });
}

export function recordBestiaryPacify(player, foeOrEntity, { regionIndex = null, day = 0 } = {}) {
  if (!player || isAlliedUnit(foeOrEntity)) return null;
  const entity = resolveEntity(foeOrEntity);
  const foe = foeOrEntity?.entity ? foeOrEntity : null;
  const guardObj = entity ?? foe;
  if (guardObj && _pacifiedSeen.has(guardObj)) return null;
  if (guardObj) _pacifiedSeen.add(guardObj);
  if (foe) foe._bestiaryPacified = true;
  if (entity) entity._bestiaryPacified = true;
  const mt = resolveMobileType(foeOrEntity);
  if (mt == null) return null;
  return addStudyPoints(player, mt, 2, { regionIndex, day, counter: 'p' });
}

export function recordBestiarySoulTrap(player, targetEntity, { regionIndex = null, day = 0 } = {}) {
  if (!player || isAlliedUnit(targetEntity)) return null;
  const entity = resolveEntity(targetEntity);
  if (entity && _soulTrappedSeen.has(entity)) return null;
  if (entity) _soulTrappedSeen.add(entity);
  const mt = resolveMobileType(targetEntity);
  if (mt == null) return null;
  return addStudyPoints(player, mt, 1, { regionIndex, day, counter: 'st' });
}

export function recordBestiaryHarvest(player, corpseOrEntity, { regionIndex = null, day = 0 } = {}) {
  if (!player || isAlliedUnit(corpseOrEntity)) return null;
  const obj = typeof corpseOrEntity === 'object' ? corpseOrEntity : null;
  if (obj && _harvestedSeen.has(obj)) return null;
  const key = obj?._key ?? obj?.id ?? null;
  if (typeof key === 'string' && _harvestedKeys.has(key)) return null;
  if (obj) _harvestedSeen.add(obj);
  if (typeof key === 'string') _harvestedKeys.add(key);
  const mt = resolveMobileType(corpseOrEntity);
  if (mt == null) return null;
  return addStudyPoints(player, mt, 1, { regionIndex, day, counter: 'h' });
}

export function recordBestiaryDeathBy(player, killerEntity) {
  if (!player || isAlliedUnit(killerEntity)) return null;
  const mt = resolveMobileType(killerEntity);
  if (mt == null) return null;
  const rec = ensureEntry(player, mt, 0);
  if (rec) rec.d = (Number(rec.d) || 0) + 1;
  return rec;
}

export function unlockBestiarySpecies(player, mobileType, pts = null) {
  if (!player || !Number.isInteger(mobileType)) return null;
  const rec = ensureEntry(player, mobileType, 0);
  if (!rec) return null;
  const th = thresholdsForSpecies(mobileType);
  const target = pts == null ? th[3] : Math.max(0, Number(pts) || 0);
  if ((rec.s || 0) < target) rec.s = target;
  return rec;
}

export function resetBestiary(player) {
  _liveBestiary = { v: 1, entries: {} };
  if (player?.modData) delete player.modData[BESTIARY_MOD_KEY];
}

export function bestiaryMasteryDamageMult(attacker, target) {
  if (!attacker?.isPlayer || attacker.peer) return 1;
  if (getPref(BESTIARY_PREF_MASTERY_BONUS) === false) return 1;
  const mt = resolveMobileType(target);
  if (mt == null) return 1;
  return isSpeciesMastered(attacker, mt) ? 1.05 : 1;
}

export function bestiaryMasteryPacifyBonus(player, target) {
  if (!player?.isPlayer || player.peer) return { langBonus: 0, spellPct: 0 };
  if (getPref(BESTIARY_PREF_MASTERY_BONUS) === false) return { langBonus: 0, spellPct: 0 };
  const mt = resolveMobileType(target);
  if (mt == null || !isSpeciesMastered(player, mt)) return { langBonus: 0, spellPct: 0 };
  return { langBonus: 10, spellPct: 5 };
}
