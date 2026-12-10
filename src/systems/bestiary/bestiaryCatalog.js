// @ts-check
// BESTIARY-CATALOG: Canonical creature/class catalog aggregating Classic, Enemy Expansion (DEX), and Morrowind Bestiary.
// Reads directly from ENEMY_BASICS, career files, enemyGroups, enemySpells, and active mod toggles (no shadow stats).

import {
  ENEMY_BASICS,
  enemyDisplayName,
  enemyEntityType,
  isClassicEnemyId,
  isClassEnemyId,
} from '../../characters/enemy/enemyBasics.js';
import { loadEnemyCareer } from '../../characters/enemy/enemyEntity.js';
import { enemyEntityGroup, ENEMY_GROUPS } from '../../combat/enemyGroups.js';
import { enemySpellIndices } from '../enemySpells.js';
import { enemyLanguageSkill } from '../../combat/formulas.js';
import { DEX_ENEMY_IDS } from '../enemyExpansion/dexIds.js';
import { MW_BESTIARY_IDS, mwBestiaryOn } from '../mwBestiary/mwBestiaryData.js';
import { modSetting } from '../modSettings.js';
import { getLocalizedEnemyName, t } from '../textManager.js';
import { skillName } from '../skills.js';
import { WEAPON_MATERIALS } from '../../characters/weapons.js';
import { standardSpellsByIndex } from '../spell/standardSpells.js';
import { bestiaryRecord, speciesRarity, thresholdsForSpecies } from './bestiaryStore.js';

const MW_ID_SET = new Set(Object.values(MW_BESTIARY_IDS));
const DEX_ID_SET = new Set(DEX_ENEMY_IDS);
// Classic non-combat/duplicate entries excluded from encyclopedia unless actually encountered
const EXCLUDED_UNSEEN_IDS = new Set([39, 40]);

const MATERIAL_NAMES = Object.freeze({
  [-1]: () => t('bestiary.metal.any', 'Any (Iron / Unarmed)'),
  [WEAPON_MATERIALS.Iron]: () => t('bestiary.metal.iron', 'Iron+'),
  [WEAPON_MATERIALS.Steel]: () => t('bestiary.metal.steel', 'Steel+'),
  [WEAPON_MATERIALS.Silver]: () => t('bestiary.metal.silver', 'Silver+'),
  [WEAPON_MATERIALS.Elven]: () => t('bestiary.metal.elven', 'Elven+'),
  [WEAPON_MATERIALS.Dwarven]: () => t('bestiary.metal.dwarven', 'Dwarven+'),
  [WEAPON_MATERIALS.Mithril]: () => t('bestiary.metal.mithril', 'Mithril+'),
  [WEAPON_MATERIALS.Adamantium]: () => t('bestiary.metal.adamantium', 'Adamantium+'),
  [WEAPON_MATERIALS.Ebony]: () => t('bestiary.metal.ebony', 'Ebony+'),
  [WEAPON_MATERIALS.Orcish]: () => t('bestiary.metal.orcish', 'Orcish+'),
  [WEAPON_MATERIALS.Daedric]: () => t('bestiary.metal.daedric', 'Daedric'),
});

export function minMetalLabel(minMetal) {
  const fn = MATERIAL_NAMES[minMetal ?? -1];
  return fn ? fn() : MATERIAL_NAMES[-1]();
}

export function speciesSource(mobileType) {
  if (MW_ID_SET.has(mobileType)) return 'mw';
  if (DEX_ID_SET.has(mobileType)) return 'dex';
  return 'classic';
}

export function speciesGroupCategory(mobileType) {
  if (isClassEnemyId(mobileType)) return 'class';
  const basics = ENEMY_BASICS[mobileType];
  if (basics?.team === 'Constructs' || basics?.affinity === 'Construct') return 'construct';
  const g = enemyEntityGroup(mobileType);
  if (g === ENEMY_GROUPS.Animals) return 'animal';
  if (g === ENEMY_GROUPS.Humanoid) return 'humanoid';
  if (g === ENEMY_GROUPS.Undead) return 'undead';
  if (g === ENEMY_GROUPS.Daedra) return 'daedra';
  // Atronachs & special monsters
  if (mobileType >= 35 && mobileType <= 38) return 'construct';
  return 'other';
}

export function groupLabel(cat) {
  switch (cat) {
    case 'animal': return t('bestiary.group.animal', 'Animal');
    case 'humanoid': return t('bestiary.group.humanoid', 'Humanoid');
    case 'undead': return t('bestiary.group.undead', 'Undead');
    case 'daedra': return t('bestiary.group.daedra', 'Daedra');
    case 'construct': return t('bestiary.group.construct', 'Construct');
    case 'class': return t('bestiary.group.class', 'Class / Mortal');
    default: return t('bestiary.group.other', 'Creature');
  }
}

export function behaviourLabel(b) {
  switch (b) {
    case 'Flying': return t('bestiary.behav.flying', 'Flying');
    case 'Aquatic': return t('bestiary.behav.aquatic', 'Aquatic');
    case 'Spectral': return t('bestiary.behav.spectral', 'Spectral');
    case 'Guard': return t('bestiary.behav.guard', 'Guard');
    default: return t('bestiary.behav.general', 'Terrestrial');
  }
}

export function toleranceWord(val) {
  // DFU Tolerance: 0=Normal, 1=Immune, 2=Resistant, 3=Weak (or string names)
  if (val === 1 || val === 'Immune') return { key: 'immune', label: t('bestiary.tol.immune', 'Immune') };
  if (val === 2 || val === 'Resistant') return { key: 'resistant', label: t('bestiary.tol.resistant', 'Resistant') };
  if (val === 3 || val === 'Weak') return { key: 'weak', label: t('bestiary.tol.weak', 'Weak') };
  return { key: 'normal', label: t('bestiary.tol.normal', 'Normal') };
}

/** Returns sorted list of active bestiary species entries `{ id, name, source, group, rarity, thresholds }`. */
export function bestiarySpeciesList(player = null) {
  const dexOn = modSetting('daggerfall-enemy-expansion', 'Enabled') !== false;
  const mwOn = mwBestiaryOn();
  const out = [];
  for (const key of Object.keys(ENEMY_BASICS)) {
    const id = Number(key);
    if (!Number.isInteger(id)) continue;
    const src = speciesSource(id);
    const seen = !!bestiaryRecord(player, id);
    if (!seen) {
      if (EXCLUDED_UNSEEN_IDS.has(id)) continue;
      if (src === 'dex' && !dexOn) continue;
      if (src === 'mw' && !mwOn) continue;
    }
    const baseName = enemyDisplayName(id);
    if (!baseName) continue;
    out.push({
      id,
      name: getLocalizedEnemyName(id, baseName),
      source: src,
      group: speciesGroupCategory(id),
      rarity: speciesRarity(id),
      thresholds: thresholdsForSpecies(id),
    });
  }
  // Include classic class enemies (128..146) which live outside ENEMY_BASICS monster rows
  for (let id = 128; id <= 146; id++) {
    if (ENEMY_BASICS[String(id)]) continue;
    const baseName = enemyDisplayName(id);
    if (!baseName) continue;
    out.push({
      id,
      name: getLocalizedEnemyName(id, baseName),
      source: 'classic',
      group: 'class',
      rarity: speciesRarity(id),
      thresholds: thresholdsForSpecies(id),
    });
  }
  out.sort((a, b) => a.id - b.id);
  return out;
}

let _stdSpellsCache = null;
export async function loadStandardSpellsCached(fetchBytes) {
  if (_stdSpellsCache) return _stdSpellsCache;
  if (!fetchBytes) return null;
  try {
    const bytes = await fetchBytes('SPELLS.STD');
    if (bytes) _stdSpellsCache = standardSpellsByIndex(bytes);
  } catch {
    _stdSpellsCache = null;
  }
  return _stdSpellsCache;
}

export async function loadSpeciesCareer(mobileType, fetchBytes) {
  if (!fetchBytes) return null;
  try {
    return await loadEnemyCareer(mobileType, fetchBytes);
  } catch {
    return null;
  }
}

/** Build structured dossier data for Tiers 0..4 from canonical engine tables + optional loaded career. */
export function buildSpeciesDossier(mobileType, { career = null, entity = null, spellsByIndex = null } = {}) {
  const basics = ENEMY_BASICS[String(mobileType)] ?? entity?.basics ?? {};
  const isClass = isClassEnemyId(mobileType) || enemyEntityType(mobileType) === 'class';
  const baseName = enemyDisplayName(mobileType) ?? entity?.name ?? `#${mobileType}`;
  const name = getLocalizedEnemyName(mobileType, baseName);
  const group = speciesGroupCategory(mobileType);
  const source = speciesSource(mobileType);
  const c = career ?? entity?.career ?? null;

  const langId = enemyLanguageSkill({ mobileType, careerIndex: entity?.careerIndex ?? (isClass ? mobileType - 128 : mobileType) });
  const langLabel = langId != null && langId >= 0 ? skillName(langId) : t('bestiary.none', 'None');

  const attacks = [];
  if (Number.isFinite(basics.minDamage) && Number.isFinite(basics.maxDamage)) {
    attacks.push(`${basics.minDamage}–${basics.maxDamage}`);
  }
  if (Number.isFinite(basics.minDamage2) && Number.isFinite(basics.maxDamage2) && basics.maxDamage2 > 0) {
    attacks.push(`${basics.minDamage2}–${basics.maxDamage2}`);
  }
  if (Number.isFinite(basics.minDamage3) && Number.isFinite(basics.maxDamage3) && basics.maxDamage3 > 0) {
    attacks.push(`${basics.minDamage3}–${basics.maxDamage3}`);
  }

  let spellNames = [];
  const spIndices = enemySpellIndices({ mobileType, level: entity?.level ?? basics.level ?? 1, career: c, isClass }, entity?.level ?? basics.level ?? 1);
  if (spIndices?.length) {
    const stdMap = spellsByIndex ?? _stdSpellsCache ?? null;
    const entitySpells = new Map((entity?.spells ?? []).filter((s) => s?.index != null).map((s) => [s.index, s]));
    spellNames = spIndices.map((idx) => {
      const sp = stdMap?.get(idx) ?? entitySpells.get(idx);
      return sp?.name ? String(sp.name).replace(/^!+/, '') : `#${idx}`;
    });
  } else if (entity?.spells?.length) {
    spellNames = entity.spells.map((s) => String(s?.name ?? '').replace(/^!+/, '')).filter(Boolean);
  }

  const tolerances = [
    { key: 'fire', elemLabel: t('bestiary.elem.fire', 'Fire'), val: c?.fire ?? 0 },
    { key: 'frost', elemLabel: t('bestiary.elem.frost', 'Frost'), val: c?.frost ?? 0 },
    { key: 'poison', elemLabel: t('bestiary.elem.poison', 'Poison'), val: c?.poison ?? 0 },
    { key: 'shock', elemLabel: t('bestiary.elem.shock', 'Shock'), val: c?.shock ?? 0 },
    { key: 'magic', elemLabel: t('bestiary.elem.magic', 'Magic'), val: c?.magic ?? 0 },
    { key: 'paralysis', elemLabel: t('bestiary.elem.paralysis', 'Paralysis'), val: c?.paralysis ?? 0 },
    { key: 'disease', elemLabel: t('bestiary.elem.disease', 'Disease'), val: c?.disease ?? 0 },
  ].map((row) => {
    const tw = toleranceWord(row.val);
    return { ...row, tolKey: tw.key, tolLabel: tw.label };
  });

  const attrs = c
    ? {
        STR: c.strength, INT: c.intelligence, WIL: c.willpower, AGI: c.agility,
        END: c.endurance, PER: c.personality, SPD: c.speed, LUC: c.luck,
      }
    : null;

  return {
    id: mobileType,
    name,
    source,
    group,
    groupText: groupLabel(group),
    behaviour: basics.behaviour ?? 'General',
    behaviourText: behaviourLabel(basics.behaviour ?? 'General'),
    affinity: basics.affinity ?? null,
    isClass,
    rarity: speciesRarity(mobileType),
    thresholds: thresholdsForSpecies(mobileType),
    // Tier 1
    minMetal: basics.minMetalToHit ?? -1,
    minMetalText: minMetalLabel(basics.minMetalToHit ?? -1),
    levelText: isClass ? t('bestiary.scalesWithPlayer', 'Scales with player') : String(basics.level ?? 1),
    hpRangeText: isClass
      ? (c?.hitPointsPerLevel ? `10 + ${c.hitPointsPerLevel}/lvl` : t('bestiary.scalesWithPlayer', 'Scales with player'))
      : `${basics.minHealth ?? '?'}–${basics.maxHealth ?? '?'}`,
    armorText: isClass ? t('bestiary.gearBased', 'Equipped Armor') : String((basics.armorValue ?? 0) * 5),
    speedText: String(c?.speed ?? entity?.liveSpeed ?? 50),
    languageText: langLabel,
    // Tier 2
    tolerances,
    seesInvisible: !!basics.seesThroughInvisibility,
    opensDoors: !!basics.canOpenDoors,
    // Tier 3
    attacks,
    spellNames,
    soulPts: basics.soulPts ?? 0,
    lootKey: basics.lootTableKey ?? null,
    // Tier 4
    attrs,
    hasCareer: !!c,
  };
}
