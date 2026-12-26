// @ts-check
// SPELL-TOME: Random Spell Tomes (template #587, MiscItems).
// - Uses random verified book sprites from ARENA2/TEXTURE.209 ([0, 1, 2, 3, 4]).
// - Mystery tome ("Spell Tome") until first study; on first use, picks a random
//   non-necromantic spell from SPELLS.STD + enabled DFF spell packs + active mod spells.
// - Non-binary Intelligence roll scaled by spell casting cost; success teaches the
//   spell and destroys the tome.
// - Already-known spells keep the tome intact and latch its identity.
// - Failed INT rolls latch the spell and reduce durability by 34 (~3 attempts).
// - Drops Tamriel-wide (all 71 regions) across enemies (high mage rates), dungeon
//   piles, house containers, and mini-dungeons.

import {
  registerCustomTemplates,
  registerCustomItemGroup,
  registerItemUseHandler,
  registerTemplateLore,
  setItemFields,
  mintCondition,
} from '../item/itemTemplates.js';
import {
  getSpellRecordsByIndex,
  shownSpellName,
  registerEnemyLootExtra,
  registerTabledLootHandler,
} from '../loot/loot.js';
import { calculateCastCost, effectSchool } from '../spellcost.js';
import { liveStat } from '../statMods.js';
import { skillName } from '../skills.js';
import { isNonDisguiseNecroSpell } from '../necromancy/necromanticSpells.js';
import { VAMPIRE_SPELL_TAG, LYCANTHROPY_SPELL_TAG } from '../lycanthropy.js';
import { pathOfSignatureIndex } from '../arcanePaths.js';
import { isOnlinePage } from '../online/onlineLane.js';
import { builtinChainSpells } from './chainSpell.js';
import { builtinExpandedSpells, expandedSpellsEnabled } from './builtinExpandedSpells.js';
import { builtinChronomancySpells, chronomancyEnabled } from '../skills/builtinChronomancy.js';
import { builtinConjurationSpells, conjurationEnabled } from '../skills/builtinConjuration.js';
import { getModOfferedSpells } from '../mods/modDataSync.js';
import { isRealEffect } from './effectKeys.js';
import { playerEntity, surfacePlayer } from '../../characters/playerEntity.js';
import { ENEMY_BASICS } from '../../characters/enemy/enemyBasics.js';
import { MOBILE_TYPES } from '../../characters/mobile/mobileTypes.js';
import { MONSTER_SPELL_LISTS } from '../enemySpells.js';
import { recordGameLog } from '../gameLog.js';
import { audio } from '../audio.js';
import { SOUND } from '../soundClips.js';
import { t } from '../textManager.js';
import { getPref } from '../uiPrefs.js';

export const SPELL_TOMES_PREF = 'dffSpellTomes';
export const spellTomesEnabled = () => getPref(SPELL_TOMES_PREF) !== false;

export const SPELL_TOME_TEMPLATE = 587;
export const SPELL_TOME_NAME = 'Spell Tome';
export const SPELL_TOME_BASE_PRICE = 400;
export const SPELL_TOME_FAIL_CONDITION_LOSS = 34;

/** Visually verified book/tome records in ARENA2/TEXTURE.209 (records 0..4). */
export const SPELL_TOME_BOOK_RECORDS = Object.freeze([0, 1, 2, 3, 4]);

export const SPELL_TOME_ROW = Object.freeze({
  index: SPELL_TOME_TEMPLATE,
  name: SPELL_TOME_NAME,
  baseWeight: 1.5,
  hitPoints: 100,
  basePrice: SPELL_TOME_BASE_PRICE,
  rarity: 6,
  worldTextureArchive: 209,
  worldTextureRecord: 2,
  playerTextureArchive: 209,
  playerTextureRecord: 2,
  bound: false,
  stackable: false,
});

registerCustomTemplates([SPELL_TOME_ROW]);
registerCustomItemGroup(SPELL_TOME_TEMPLATE, 'MiscItems');
registerTemplateLore(
  SPELL_TOME_TEMPLATE,
  'An arcane tome inscribed with shifting runes. Studying it reveals a spell to those of sufficient intellect.',
);

export const isSpellTome = (item) => item?.templateIndex === SPELL_TOME_TEMPLATE;

/** Reference caster at skill 50 across all classic & custom skills for canonical cost evaluation. */
const REF_SKILLS_50 = Object.freeze(Object.fromEntries(Array.from({ length: 35 }, (_, i) => [i, 50])));
const REF_CUSTOM_SKILLS_50 = new Proxy({}, { get: () => 50 });
const REF_CASTER_50 = Object.freeze({
  isPlayer: false,
  skills: REF_SKILLS_50,
  customSkills: REF_CUSTOM_SKILLS_50,
});

const ENEMY_ID_BY_BASICS = new WeakMap();
for (const [idStr, row] of Object.entries(ENEMY_BASICS)) {
  if (row && typeof row === 'object') ENEMY_ID_BY_BASICS.set(row, Number(idStr));
}

const HYBRID_CASTER_TYPES = new Set([
  MOBILE_TYPES.Spellsword,
  MOBILE_TYPES.Battlemage,
  MOBILE_TYPES.Healer,
  MOBILE_TYPES.Nightblade,
]);

const PURE_MAGE_TYPES = new Set([
  MOBILE_TYPES.Mage,
  MOBILE_TYPES.Sorcerer,
  MOBILE_TYPES.OrcShaman,
  MOBILE_TYPES.Lich,
  MOBILE_TYPES.AncientLich,
]);

const PURE_MAGE_NAME_RE = /mage|sorc|wizard|witch|warlock|necro|shaman|lich|priest|cultist|enchanter|summoner/i;

export const SPELL_TOME_DROP_CHANCES = Object.freeze({
  pureMage: 0.25,
  hybridCaster: 0.16,
  magicMonster: 0.07,
  standard: 0.02,
  pileMagic: 0.10,
  pileStandard: 0.03,
  houseContainer: 0.025,
  miniDungeonMain: 0.10,
  miniDungeonSide: 0.03,
});

const MAGIC_PILE_KEYS = new Set(['K', 'N', 'E', 'Q', 'S', 'U']);

/**
 * Returns true if a spell must never appear in a Spell Tome.
 * Excludes all necromancy spells (including Mortal Disguise), internal '!' spells,
 * vampire/lycanthropy curse spells, signature path spells, and online-only spells offline.
 * @param {any} spell
 * @returns {boolean}
 */
export function isExcludedFromSpellTome(spell) {
  if (!spell || !spell.name) return true;
  const rawName = String(spell.name);
  if (!rawName.trim() || rawName.startsWith('!')) return true;

  // All necromancy spells, including Mortal Disguise (-54 / effect 54)
  if (isNonDisguiseNecroSpell(spell)) return true;
  if (spell.index === -54) return true;
  if (Number.isInteger(spell.index) && spell.index <= -47 && spell.index >= -59) return true;
  if (spell.necro === true || spell.tag === 'некро' || spell.tag === 'necro') return true;
  if (Array.isArray(spell.tags) && spell.tags.some((tg) => tg === 'некро' || tg === 'necro')) return true;
  const effects = Array.isArray(spell.effects) ? spell.effects : [];
  if (effects.some((e) => e && Number.isInteger(e.type) && e.type >= 47 && e.type <= 56)) return true;

  // Special curse & path-signature spells
  if (spell.tag === VAMPIRE_SPELL_TAG || spell.tag === LYCANTHROPY_SPELL_TAG) return true;
  if (Number.isInteger(spell.index) && pathOfSignatureIndex(spell.index)) return true;

  // Online-only spells when offline
  if (!isOnlinePage() && effects.some((e) => e && (e.type === 45 || e.type === 46) && (e.subType & 0xff) === 255)) {
    return true;
  }

  return false;
}

/**
 * Collects all eligible spells from SPELLS.STD, enabled DFF spell packs, and active mod spells.
 * @param {{ spellsByIndex?: Map<number, any>|null }} [opts]
 * @returns {Array<any>}
 */
export function getEligibleTomeSpells({ spellsByIndex = null } = {}) {
  const sbi = spellsByIndex ?? getSpellRecordsByIndex();
  const candidates = [
    ...(sbi ? sbi.values() : []),
    ...builtinChainSpells(),
    ...(expandedSpellsEnabled() ? builtinExpandedSpells() : []),
    ...(chronomancyEnabled() ? builtinChronomancySpells() : []),
    ...(conjurationEnabled() ? builtinConjurationSpells() : []),
    ...getModOfferedSpells(),
  ];

  const out = [];
  const seenIdx = new Set();
  const seenName = new Set();

  for (const sp of candidates) {
    if (isExcludedFromSpellTome(sp)) continue;
    if (Number.isInteger(sp.index)) {
      if (seenIdx.has(sp.index)) continue;
      seenIdx.add(sp.index);
    }
    const key = String(sp.name).trim().toLowerCase();
    if (seenName.has(key)) continue;
    seenName.add(key);
    out.push(sp);
  }
  return out;
}

/**
 * Canonical casting cost of a spell at reference skill 50 without player discounts.
 * @param {any} spell
 * @returns {number}
 */
export function spellTomeBaseCost(spell) {
  if (!spell) return 5;
  const probe = spell.minimumCastingCost ? { ...spell, minimumCastingCost: false } : spell;
  const res = calculateCastCost(probe, REF_CASTER_50, { portMods: false, online: true });
  return Math.max(5, Math.round(res?.sp ?? 5));
}

/**
 * Target Intelligence needed for a ~55% base study chance for a spell of cost `baseSp`.
 * @param {number} baseSp
 * @returns {number}
 */
export function spellTomeTargetInt(baseSp) {
  const sp = Math.max(4, Number(baseSp) || 5);
  return Math.max(20, Math.min(105, Math.round(18 + 10.5 * Math.log2(sp / 4))));
}

/**
 * Computes the non-binary Intelligence roll parameters for studying `spell`.
 * @param {any} entity
 * @param {any} spell
 * @param {{ intOverride?: number|null }} [opts]
 * @returns {{ intel: number, baseSp: number, targetInt: number, chance: number }}
 */
export function spellTomeLearnChance(entity, spell, { intOverride = null } = {}) {
  let intel = 50;
  if (Number.isFinite(intOverride)) {
    intel = Math.trunc(/** @type {number} */ (intOverride));
  } else if (entity) {
    const live = Number(liveStat(entity, 'intelligence'));
    intel = Number.isFinite(live) && live > 0 ? Math.trunc(live) : Math.trunc(entity.stats?.intelligence ?? 50);
  }
  const baseSp = spellTomeBaseCost(spell);
  const targetInt = spellTomeTargetInt(baseSp);
  const chance = intel >= targetInt + 30
    ? 100
    : Math.max(5, Math.min(95, Math.round(55 + (intel - targetInt) * 1.5)));
  return { intel, baseSp, targetInt, chance };
}

/**
 * Checks whether an entity already has `spell` in its spellbook.
 * @param {any} entity
 * @param {any} spell
 * @returns {boolean}
 */
export function playerKnowsSpell(entity, spell) {
  const list = entity?.spells;
  if (!Array.isArray(list) || !spell) return false;
  const targetIdx = Number.isInteger(spell.index) ? spell.index : null;
  const targetName = spell.name ? String(spell.name).trim().toLowerCase() : null;
  for (const s of list) {
    if (!s) continue;
    if (targetIdx !== null && Number.isInteger(s.index) && s.index === targetIdx) return true;
    if (targetName && s.name && String(s.name).trim().toLowerCase() === targetName) return true;
  }
  return false;
}

/**
 * Resolves a latched spell record from a Spell Tome item.
 * @param {any} item
 * @param {Array<any>|null} [pool]
 * @returns {any|null}
 */
export function resolveTomeSpell(item, pool = null) {
  if (!item || (item.tomeSpellIndex == null && !item.tomeSpellName)) return null;
  const list = pool ?? getEligibleTomeSpells();
  if (Number.isInteger(item.tomeSpellIndex)) {
    const byIdx = list.find((sp) => sp.index === item.tomeSpellIndex);
    if (byIdx) return byIdx;
  }
  if (item.tomeSpellName) {
    const low = String(item.tomeSpellName).trim().toLowerCase();
    const byName = list.find((sp) => String(sp.name ?? '').trim().toLowerCase() === low);
    if (byName) return byName;
  }
  return null;
}

/**
 * Mints a new Spell Tome item with a random book icon from TEXTURE.209.
 * @param {{ spell?: any|null, rolls?: () => number }} [opts]
 * @returns {any}
 */
export function createSpellTome({ spell = null, rolls = Math.random } = {}) {
  const rec = SPELL_TOME_BOOK_RECORDS[Math.floor(rolls() * SPELL_TOME_BOOK_RECORDS.length)] ?? 2;
  const item = mintCondition(
    setItemFields({
      group: 'MiscItems',
      templateIndex: SPELL_TOME_TEMPLATE,
      name: SPELL_TOME_NAME,
      value: SPELL_TOME_BASE_PRICE,
      worldTextureArchive: 209,
      worldTextureRecord: rec,
    }),
  );
  if (spell && spell.name) {
    if (Number.isInteger(spell.index)) item.tomeSpellIndex = spell.index;
    item.tomeSpellName = String(spell.name);
  }
  return item;
}

function playPageTurnSafely() {
  try {
    audio?.playOneShot?.(SOUND.PageTurn, 1);
  } catch {
    /* headless / no audio context */
  }
}

function latchTomeSpell(item, spell) {
  if (!item || !spell) return;
  if (Number.isInteger(spell.index)) item.tomeSpellIndex = spell.index;
  if (spell.name) item.tomeSpellName = String(spell.name);
}

function removeFromCollection(collection, item) {
  if (!Array.isArray(collection) || !item) return false;
  const idx = collection.indexOf(item);
  if (idx < 0) return false;
  collection.splice(idx, 1);
  return true;
}

/**
 * Uses a Spell Tome from inventory.
 * @param {any} item
 * @param {Array<any>|null} collection
 * @param {{ entity?: any, rolls?: () => number, forcedSpell?: any|null, spellsByIndex?: Map<number, any>|null }} [opts]
 * @returns {any}
 */
export function useSpellTome(item, collection, { entity = null, rolls = Math.random, forcedSpell = null, spellsByIndex = null } = {}) {
  const target = entity ?? playerEntity;
  if (!target) {
    return { kind: 'text', outcome: 'noTarget', consumed: false, text: t('spelltome.emptyPool', 'The arcane runes are illegible right now.') };
  }

  const pool = getEligibleTomeSpells({ spellsByIndex });
  const latched = forcedSpell ?? resolveTomeSpell(item, pool);
  if (!forcedSpell && !latched && (item?.tomeSpellIndex != null || item?.tomeSpellName)) {
    return {
      kind: 'text',
      outcome: 'modUnavailable',
      consumed: false,
      text: t('spelltome.modUnavailable', 'The runes belong to an inactive mod or disabled school. Re-enable it to study this tome.'),
    };
  }
  const spell = latched ?? (pool.length ? pool[Math.floor(rolls() * pool.length)] : null);
  if (!spell) {
    return { kind: 'text', outcome: 'emptyPool', consumed: false, text: t('spelltome.emptyPool', 'The arcane runes are illegible right now.') };
  }

  const displaySpell = shownSpellName(spell) || spell.name;

  if (playerKnowsSpell(target, spell)) {
    latchTomeSpell(item, spell);
    playPageTurnSafely();
    recordGameLog({
      cat: 'magic',
      kind: 'spell_tome',
      tone: 'world',
      data: { outcome: 'known', spellName: spell.name, spellIndex: spell.index },
    });
    return {
      kind: 'text',
      outcome: 'known',
      spell,
      consumed: false,
      text: t('spelltome.known', 'You already know {0}. The tome remains intact.', displaySpell),
    };
  }

  const stats = spellTomeLearnChance(target, spell);
  const roll = Math.floor(rolls() * 100) + 1;
  const success = roll <= stats.chance;

  if (success) {
    if (!Array.isArray(target.spells)) target.spells = [];
    const copy = spell.custom || spell.modSpell ? structuredClone(spell) : spell;
    target.spells.push(copy);
    const consumed = removeFromCollection(collection, item);
    surfacePlayer?.();
    playPageTurnSafely();
    recordGameLog({
      cat: 'magic',
      kind: 'spell_tome',
      tone: 'magic',
      data: { outcome: 'learned', spellName: spell.name, spellIndex: spell.index, ...stats, roll },
    });
    return {
      kind: 'text',
      outcome: 'learned',
      spell,
      ...stats,
      roll,
      consumed,
      text: t(
        'spelltome.learned',
        'You decipher the tome and learn {0}! The arcane pages crumble to dust. (INT {1}, chance {2}%)',
        displaySpell,
        String(stats.intel),
        String(stats.chance),
      ),
    };
  }

  // Failed roll: latch spell identity and damage tome durability
  latchTomeSpell(item, spell);
  const max = Number.isFinite(item?.maxCondition) && item.maxCondition > 0 ? item.maxCondition : 100;
  const cur = Number.isFinite(item?.currentCondition) ? item.currentCondition : max;
  if (item) item.currentCondition = Math.max(0, cur - SPELL_TOME_FAIL_CONDITION_LOSS);
  playPageTurnSafely();

  if (!item || item.currentCondition <= 0) {
    const consumed = removeFromCollection(collection, item);
    recordGameLog({
      cat: 'magic',
      kind: 'spell_tome',
      tone: 'danger',
      data: { outcome: 'crumbled', spellName: spell.name, spellIndex: spell.index, ...stats, roll },
    });
    return {
      kind: 'text',
      outcome: 'crumbled',
      spell,
      ...stats,
      roll,
      consumed,
      attemptsLeft: 0,
      text: t(
        'spelltome.crumbled',
        'You fail to grasp {0} (INT {1}, chance {2}%). The fragile tome crumbles to dust!',
        displaySpell,
        String(stats.intel),
        String(stats.chance),
      ),
    };
  }

  const attemptsLeft = Math.max(1, Math.ceil(item.currentCondition / SPELL_TOME_FAIL_CONDITION_LOSS));
  recordGameLog({
    cat: 'magic',
    kind: 'spell_tome',
    tone: 'miss',
    data: { outcome: 'failed', spellName: spell.name, spellIndex: spell.index, ...stats, roll, attemptsLeft },
  });
  return {
    kind: 'text',
    outcome: 'failed',
    spell,
    ...stats,
    roll,
    consumed: false,
    attemptsLeft,
    text: t(
      'spelltome.failed',
      'You fail to grasp {0} (INT {1}, chance {2}%). The tome weakens ({3} attempt(s) left).',
      displaySpell,
      String(stats.intel),
      String(stats.chance),
      String(attemptsLeft),
    ),
  };
}

registerItemUseHandler(SPELL_TOME_TEMPLATE, (item, collection, ctx = {}) => {
  return useSpellTome(item, collection, ctx);
});

/**
 * Classifies an enemy for Spell Tome drop rates.
 * @param {any} basics
 * @param {number|null} [mobileType]
 * @returns {'pureMage'|'hybridCaster'|'magicMonster'|'standard'|'none'}
 */
export function classifySpellTomeEnemyTier(basics, mobileType = null) {
  if (!basics) return 'none';
  const id = Number.isInteger(mobileType)
    ? mobileType
    : Number.isInteger(basics.mobileType)
      ? basics.mobileType
      : (ENEMY_ID_BY_BASICS.get(basics) ?? null);

  if (id !== null && PURE_MAGE_TYPES.has(id)) return 'pureMage';
  if (id !== null && HYBRID_CASTER_TYPES.has(id)) return 'hybridCaster';
  if (basics.castsMagic === true) {
    const nm = String(basics.name ?? '');
    if (basics.lootTableKey === 'U' || basics.lootTableKey === 'S' || PURE_MAGE_NAME_RE.test(nm)) {
      return 'pureMage';
    }
    return 'hybridCaster';
  }
  if (id !== null && Object.hasOwn(MONSTER_SPELL_LISTS, id)) return 'magicMonster';
  if (basics.lootTableKey && basics.lootTableKey !== '-') return 'standard';
  return 'none';
}

/**
 * Rolls a Spell Tome drop on an enemy corpse.
 * @param {Array<any>} items
 * @param {any} basics
 * @param {() => number} [rolls]
 * @param {number|null} [mobileType]
 * @returns {boolean}
 */
export function rollEnemySpellTome(items, basics, rolls = Math.random, mobileType = null) {
  if (!spellTomesEnabled()) return false;
  if (!Array.isArray(items) || !basics) return false;
  if (items.some(isSpellTome)) return false;
  const tier = classifySpellTomeEnemyTier(basics, mobileType);
  const chance = SPELL_TOME_DROP_CHANCES[tier] ?? 0;
  if (chance <= 0) return false;
  if (rolls() < chance) {
    items.push(createSpellTome({ rolls }));
    return true;
  }
  return false;
}

/**
 * Rolls a Spell Tome drop on a dungeon loot pile.
 * @param {Array<any>} items
 * @param {string} lootTableKey
 * @param {() => number} [rolls]
 * @returns {boolean}
 */
export function rollPileSpellTome(items, lootTableKey, rolls = Math.random) {
  if (!spellTomesEnabled()) return false;
  if (!Array.isArray(items) || !lootTableKey || lootTableKey === '-') return false;
  if (items.some(isSpellTome)) return false;
  const ch = String(lootTableKey).charAt(0).toUpperCase();
  const chance = MAGIC_PILE_KEYS.has(ch) ? SPELL_TOME_DROP_CHANCES.pileMagic : SPELL_TOME_DROP_CHANCES.pileStandard;
  if (rolls() < chance) {
    items.push(createSpellTome({ rolls }));
    return true;
  }
  return false;
}

registerEnemyLootExtra('spell-tome', ({ items, basics, rolls = Math.random }) => {
  rollEnemySpellTome(items, basics, rolls);
});

registerTabledLootHandler('spell-tome', ({ key, items, rolls = Math.random }) => {
  rollPileSpellTome(items, key, rolls);
});

/**
 * Rolls a Spell Tome in house containers (containerType === 5).
 * Registered in containerLoot.js to keep the ESM module graph acyclic.
 * @param {number} containerType
 * @param {Array<any>} items
 * @param {() => number} [rolls]
 * @returns {boolean}
 */
export function rollContainerSpellTome(containerType, items, rolls = Math.random) {
  if (!spellTomesEnabled()) return false;
  if (containerType !== 5 || !Array.isArray(items)) return false;
  if (items.some(isSpellTome)) return false;
  if (rolls() < SPELL_TOME_DROP_CHANCES.houseContainer) {
    items.push(createSpellTome({ rolls }));
    return true;
  }
  return false;
}

/**
 * Rolls a Spell Tome in a mini-dungeon chest (main or side).
 * @param {Array<any>} items
 * @param {boolean} isMain
 * @param {() => number} [rolls]
 * @returns {boolean}
 */
export function rollMiniDungeonSpellTome(items, isMain, rolls = Math.random) {
  if (!spellTomesEnabled()) return false;
  if (!Array.isArray(items) || items.some(isSpellTome)) return false;
  const tomeChance = isMain ? SPELL_TOME_DROP_CHANCES.miniDungeonMain : SPELL_TOME_DROP_CHANCES.miniDungeonSide;
  if (rolls() < tomeChance) {
    items.push(createSpellTome({ rolls }));
    return true;
  }
  return false;
}

/**
 * Display name for a Spell Tome (mystery until latched, then reveals spell name).
 * @param {any} item
 * @returns {string}
 */
export function spellTomeDisplayName(item) {
  const base = t('item.spellTome.name', SPELL_TOME_NAME);
  if (!item || (item.tomeSpellIndex == null && !item.tomeSpellName)) return base;
  const sp = resolveTomeSpell(item);
  const spName = sp ? (shownSpellName(sp) || sp.name) : item.tomeSpellName;
  if (!spName) return base;
  return t('item.spellTome.named', 'Spell Tome: {0}', spName);
}

/**
 * Descriptive card lines for Enhanced Inventory tooltip/detail card.
 * @param {any} item
 * @param {any} [entity]
 * @returns {string[]}
 */
export function spellTomeCardLines(item, entity = playerEntity) {
  if (!isSpellTome(item)) return [];
  const sp = resolveTomeSpell(item);
  if (!sp) {
    return [
      t('item.spellTome.mysteryHint', 'Use to study a random arcane spell (Intelligence roll; destroyed on success).'),
    ];
  }
  const lines = [];
  const effects = Array.isArray(sp.effects) ? sp.effects.filter(isRealEffect) : [];
  const schoolId = sp.customSchool ?? (effects[0] ? effectSchool(effects[0]) : null);
  const schoolLabel = schoolId != null ? skillName(schoolId) : null;
  if (schoolLabel) lines.push(schoolLabel);

  if (entity && playerKnowsSpell(entity, sp)) {
    lines.push(t('item.spellTome.cardKnown', 'Already in your spellbook'));
  } else {
    const stats = spellTomeLearnChance(entity, sp);
    lines.push(
      t(
        'item.spellTome.cardChance',
        'Study chance: {0}% (INT {1} vs {2}, {3} SP)',
        String(stats.chance),
        String(stats.intel),
        String(stats.targetInt),
        String(stats.baseSp),
      ),
    );
  }
  const cur = Number.isFinite(item.currentCondition) ? item.currentCondition : (item.maxCondition || 100);
  const attemptsLeft = Math.max(1, Math.ceil(cur / SPELL_TOME_FAIL_CONDITION_LOSS));
  lines.push(t('item.spellTome.cardAttempts', 'Remaining attempts: {0}', String(attemptsLeft)));
  return lines;
}
