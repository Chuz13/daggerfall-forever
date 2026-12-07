// @ts-check
// Pure, zero-import leaf registry for custom skills (CSF Phase 1).
// Must remain free of imports and DOM/browser APIs so neutral bundles (BOOT2 / ACCOUNT_GRAPH) stay clean.

const CUSTOM_SKILL_ID_RE = /^[a-z0-9][a-z0-9_-]*:[a-z0-9][a-z0-9_-]*$/;
const VALID_CATEGORIES = new Set(['combat', 'magic', 'stealth', 'language', 'armor', 'misc']);
const VALID_ATTRIBUTES = new Set(['str', 'int', 'wil', 'agi', 'end', 'per', 'spd', 'luc']);
const VALID_ARMOR_WEIGHTS = new Set(['light', 'medium', 'heavy']);

export const PRIMARY_ATTR_TO_STAT = Object.freeze({
  str: 'strength',
  int: 'intelligence',
  wil: 'willpower',
  agi: 'agility',
  end: 'endurance',
  per: 'personality',
  spd: 'speed',
  luc: 'luck',
});

/**
 * @typedef {'combat' | 'magic' | 'stealth' | 'language' | 'armor' | 'misc'} CustomSkillCategory
 * @typedef {'str' | 'int' | 'wil' | 'agi' | 'end' | 'per' | 'spd' | 'luc'} PrimaryAttributeKey
 * @typedef {{ value: number, uses: number, recentlyRaised: boolean }} CustomSkillEntry
 * @typedef {{
 *   id: string,
 *   name: string,
 *   getName: (() => string) | null,
 *   description: string | (() => string) | null,
 *   getTooltipLines: ((skillValue: number) => string[]) | null,
 *   category: CustomSkillCategory,
 *   primaryAttribute: PrimaryAttributeKey,
 *   advancementMultiplier: number,
 *   isMagic: boolean,
 *   isLanguage: boolean,
 *   isArmor: boolean,
 *   armorWeight: 'light' | 'medium' | 'heavy' | null,
 *   optInFlag: string | null,
 *   isActive: (() => boolean) | null,
 *   chargen: boolean,
 *   trainers: readonly string[],
 *   guildRankSkills: readonly string[],
 *   enchantable: boolean,
 *   lootPool: boolean,
 *   modId: string | null,
 *   startingValue: number,
 *   passOrderIndex: number,
 * }} CustomSkillDef
 */

/** @type {Map<string, CustomSkillDef>} */
const _registry = new Map();

/** @type {Map<string, (entity: any, skillId: number | string, newValue: number) => void>} */
const _skillRaisedListeners = new Map();

let _nextPassOrderIndex = 1000;

/**
 * @param {unknown} id
 * @returns {id is string}
 */
export function isValidCustomSkillId(id) {
  return typeof id === 'string' && CUSTOM_SKILL_ID_RE.test(id);
}

/**
 * Register a custom skill definition.
 * @param {Partial<CustomSkillDef> & { id: string, name: string, category: CustomSkillCategory }} def
 * @returns {CustomSkillDef}
 */
export function registerSkill(def) {
  if (!def || typeof def !== 'object') {
    throw new TypeError('registerSkill: definition must be an object.');
  }
  if (!isValidCustomSkillId(def.id)) {
    throw new TypeError(`registerSkill: invalid skill id "${String(def.id)}". Expected "namespace:slug".`);
  }
  if (_registry.has(def.id)) {
    throw new Error(`registerSkill: skill "${def.id}" is already registered.`);
  }
  if (typeof def.name !== 'string' || !def.name.trim()) {
    throw new TypeError(`registerSkill(${def.id}): name must be a non-empty string.`);
  }
  if (!VALID_CATEGORIES.has(def.category)) {
    throw new TypeError(`registerSkill(${def.id}): invalid category "${String(def.category)}".`);
  }

  const primaryAttribute = def.primaryAttribute ?? 'int';
  if (!VALID_ATTRIBUTES.has(primaryAttribute)) {
    throw new TypeError(`registerSkill(${def.id}): invalid primaryAttribute "${String(primaryAttribute)}".`);
  }

  const advancementMultiplier = def.advancementMultiplier ?? 1;
  if (typeof advancementMultiplier !== 'number' || !Number.isFinite(advancementMultiplier) || advancementMultiplier < 0) {
    throw new TypeError(`registerSkill(${def.id}): advancementMultiplier must be a finite number >= 0.`);
  }

  const startingValue = def.startingValue ?? 5;
  if (typeof startingValue !== 'number' || !Number.isFinite(startingValue) || startingValue < 0 || startingValue > 100) {
    throw new TypeError(`registerSkill(${def.id}): startingValue must be a finite number between 0 and 100.`);
  }

  const armorWeight = def.armorWeight ?? null;
  if (armorWeight !== null && !VALID_ARMOR_WEIGHTS.has(armorWeight)) {
    throw new TypeError(`registerSkill(${def.id}): invalid armorWeight "${String(armorWeight)}".`);
  }

  const isActive = def.isActive ?? null;
  if (isActive !== null && typeof isActive !== 'function') {
    throw new TypeError(`registerSkill(${def.id}): isActive must be a function or null.`);
  }

  const getName = def.getName ?? null;
  if (getName !== null && typeof getName !== 'function') {
    throw new TypeError(`registerSkill(${def.id}): getName must be a function or null.`);
  }

  let description = def.description ?? null;
  if (description !== null && typeof description !== 'string' && typeof description !== 'function') {
    throw new TypeError(`registerSkill(${def.id}): description must be a string, function, or null.`);
  }
  if (typeof description === 'string') {
    description = description.trim() || null;
  }

  const getTooltipLines = def.getTooltipLines ?? null;
  if (getTooltipLines !== null && typeof getTooltipLines !== 'function') {
    throw new TypeError(`registerSkill(${def.id}): getTooltipLines must be a function or null.`);
  }

  const passOrderIndex =
    typeof def.passOrderIndex === 'number' && Number.isFinite(def.passOrderIndex)
      ? def.passOrderIndex
      : _nextPassOrderIndex++;

  /** @type {CustomSkillDef} */
  const normalized = Object.freeze({
    id: def.id,
    name: def.name.trim(),
    getName,
    description,
    getTooltipLines,
    category: def.category,
    primaryAttribute,
    advancementMultiplier,
    isMagic: def.isMagic !== undefined ? Boolean(def.isMagic) : def.category === 'magic',
    isLanguage: def.isLanguage !== undefined ? Boolean(def.isLanguage) : def.category === 'language',
    isArmor: def.isArmor !== undefined ? Boolean(def.isArmor) : def.category === 'armor',
    armorWeight,
    optInFlag: typeof def.optInFlag === 'string' && def.optInFlag.trim() ? def.optInFlag.trim() : null,
    isActive,
    chargen: def.chargen !== undefined ? Boolean(def.chargen) : true,
    trainers: Object.freeze(Array.isArray(def.trainers) ? def.trainers.filter((t) => typeof t === 'string') : []),
    guildRankSkills: Object.freeze(
      Array.isArray(def.guildRankSkills) ? def.guildRankSkills.filter((g) => typeof g === 'string') : [],
    ),
    enchantable: Boolean(def.enchantable),
    lootPool: Boolean(def.lootPool),
    modId: typeof def.modId === 'string' && def.modId.trim() ? def.modId.trim() : null,
    startingValue,
    passOrderIndex,
  });

  _registry.set(normalized.id, normalized);
  return normalized;
}

/**
 * @param {string} id
 * @returns {boolean}
 */
export function unregisterSkill(id) {
  return _registry.delete(id);
}

/**
 * @param {string} modId
 * @returns {number}
 */
export function unregisterModSkills(modId) {
  if (typeof modId !== 'string' || !modId) return 0;
  let removed = 0;
  for (const [id, def] of _registry.entries()) {
    if (def.modId === modId) {
      _registry.delete(id);
      removed++;
    }
  }
  return removed;
}

/**
 * Reset registry and listeners (for unit tests only).
 */
export function _resetSkillRegistryForTests() {
  _registry.clear();
  _nextPassOrderIndex = 1000;
}

/**
 * @param {string} id
 * @returns {CustomSkillDef | null}
 */
export function getSkillDef(id) {
  return _registry.get(id) ?? null;
}

/**
 * Resolve full stat name (`'strength' | ... | 'luck'`) for a custom skill's primaryAttribute.
 * @param {unknown} id
 * @returns {string | null}
 */
export function governingStatForCustomSkill(id) {
  if (typeof id !== 'string') return null;
  const def = _registry.get(id);
  if (!def) return null;
  return PRIMARY_ATTR_TO_STAT[def.primaryAttribute] ?? null;
}

/**
 * @param {unknown} id
 * @returns {boolean}
 */
export function isSkillRegistered(id) {
  return typeof id === 'string' && _registry.has(id);
}

/**
 * @param {unknown} id
 * @returns {boolean}
 */
export function isSkillActive(id) {
  if (typeof id !== 'string') return false;
  const def = _registry.get(id);
  if (!def) return false;
  if (def.isActive) {
    try {
      return Boolean(def.isActive());
    } catch {
      return false;
    }
  }
  return true;
}

/**
 * @param {{ activeOnly?: boolean }} [opts]
 * @returns {CustomSkillDef[]}
 */
export function getAllCustomSkills({ activeOnly = false } = {}) {
  const list = [];
  for (const def of _registry.values()) {
    if (!activeOnly || isSkillActive(def.id)) list.push(def);
  }
  list.sort((a, b) => a.passOrderIndex - b.passOrderIndex);
  return list;
}

/**
 * @param {{ activeOnly?: boolean }} [opts]
 * @returns {string[]}
 */
export function getCustomSkillIds(opts) {
  return getAllCustomSkills(opts).map((d) => d.id);
}

/**
 * @returns {string[]}
 */
export function getChargenCustomSkillIds() {
  return getAllCustomSkills({ activeOnly: true })
    .filter((d) => d.chargen)
    .map((d) => d.id);
}

/**
 * @param {string} trainerKey
 * @returns {CustomSkillDef[]}
 */
export function getTrainersFor(trainerKey) {
  if (typeof trainerKey !== 'string' || !trainerKey) return [];
  return getAllCustomSkills({ activeOnly: true }).filter((d) => d.trainers.includes(trainerKey));
}

/**
 * @param {string} guildKey
 * @returns {CustomSkillDef[]}
 */
export function getGuildRankSkillsFor(guildKey) {
  if (typeof guildKey !== 'string' || !guildKey) return [];
  return getAllCustomSkills({ activeOnly: true }).filter((d) => d.guildRankSkills.includes(guildKey));
}

/**
 * @returns {CustomSkillDef[]}
 */
export function getEnchantableCustomSkills() {
  return getAllCustomSkills({ activeOnly: true }).filter((d) => d.enchantable);
}

/**
 * @returns {string[]}
 */
export function getLootPoolCustomSkillIds() {
  return getAllCustomSkills({ activeOnly: true })
    .filter((d) => d.lootPool)
    .map((d) => d.id);
}

/**
 * @param {any} raw
 * @param {number} [defaultValue]
 * @returns {CustomSkillEntry}
 */
export function normalizeCustomSkillEntry(raw, defaultValue = 5) {
  const fallback = Number.isFinite(defaultValue) && defaultValue >= 0 ? defaultValue : 0;
  const value = typeof raw?.value === 'number' && Number.isFinite(raw.value) && raw.value >= 0 ? raw.value : fallback;
  const uses = typeof raw?.uses === 'number' && Number.isFinite(raw.uses) && raw.uses >= 0 ? raw.uses : 0;
  const recentlyRaised = Boolean(raw?.recentlyRaised);
  return { value, uses, recentlyRaised };
}

/**
 * @param {unknown} rawMap
 * @returns {Record<string, CustomSkillEntry>}
 */
export function sanitizeCustomSkills(rawMap) {
  /** @type {Record<string, CustomSkillEntry>} */
  const out = {};
  if (!rawMap || typeof rawMap !== 'object' || Array.isArray(rawMap)) return out;
  for (const [k, v] of Object.entries(rawMap)) {
    if (!isValidCustomSkillId(k)) continue;
    if (!v || typeof v !== 'object' || Array.isArray(v)) continue;
    out[k] = normalizeCustomSkillEntry(v, 0);
  }
  return out;
}

/**
 * Sanitize a custom-skill numeric map (e.g. `customSkillUseFrac`, `customSkillProgress`).
 * @param {unknown} rawMap
 * @returns {Record<string, number> | null}
 */
export function sanitizeCustomSkillNumberMap(rawMap) {
  if (!rawMap || typeof rawMap !== 'object' || Array.isArray(rawMap)) return null;
  /** @type {Record<string, number>} */
  const out = {};
  for (const [k, v] of Object.entries(rawMap)) {
    if (!isValidCustomSkillId(k)) continue;
    if (typeof v !== 'number' || !Number.isFinite(v) || v < 0) continue;
    out[k] = v;
  }
  return Object.keys(out).length ? out : null;
}

/**
 * @param {string} key
 * @param {(entity: any, skillId: number | string, newValue: number) => void} fn
 */
export function registerSkillRaisedListener(key, fn) {
  if (typeof key !== 'string' || !key || typeof fn !== 'function') return;
  _skillRaisedListeners.set(key, fn);
}

/**
 * @param {string} key
 */
export function unregisterSkillRaisedListener(key) {
  _skillRaisedListeners.delete(key);
}

/**
 * @param {any} entity
 * @param {number | string} skillId
 * @param {number} newValue
 */
export function notifySkillRaised(entity, skillId, newValue) {
  for (const fn of _skillRaisedListeners.values()) {
    try {
      fn(entity, skillId, newValue);
    } catch {
      // Keep skill advancement resilient if a mod listener throws.
    }
  }
}
