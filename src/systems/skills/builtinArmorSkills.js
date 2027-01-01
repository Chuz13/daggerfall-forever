// @ts-check
// Built-in opt-in Armor Skills module (CSF Phase 3):
// Light Armor (Leather), Medium Armor (Chain), Heavy Armor (Plate).
// Gated behind Options -> DFF -> Custom Skills (`dffArmorSkills` pref, OFF by default).

import { t } from '../textManager.js';
import { getPref, addPrefListener } from '../uiPrefs.js';
import { familyOfNative, MATERIAL_FAMILY, isShieldTemplate, NUMBER_BODY_PARTS, itemArmorValue } from '../armorMaterials.js';
import { rriNativeMaterialValue } from '../roleplayRealismItems/rriItems.js';
import { equipTableOf, slotForBodyPart, isBrokenItem, isForbiddenEquip } from '../equip.js';
import { registerEntityFold, computeEntityMods, EMPTY_MODS } from '../entityMods.js';
import { registerPlayerStruckListener } from '../../combat/formulas.js';
import { playerEntity } from '../../characters/playerEntity.js';
import {
  registerSkill,
  isSkillRegistered,
  skillValue,
  displaySkillValue,
  effectiveSkill,
  skillName,
  tallySkill,
  ensureCustomSkillEntry,
} from '../skills.js';

export const ARMOR_SKILLS = Object.freeze({
  LightArmor: 'dff:light_armor',
  MediumArmor: 'dff:medium_armor',
  HeavyArmor: 'dff:heavy_armor',
});

export const armorSkillsEnabled = () => getPref('dffArmorSkills') === true;

/**
 * Determine armor weight class for an equipped item (`'light' | 'medium' | 'heavy' | null`).
 * Shields and non-Armor items return `null`.
 * @param {any} item
 * @returns {'light' | 'medium' | 'heavy' | null}
 */
export function armorWeightOfItem(item) {
  if (!item || item.group !== 'Armor' || isShieldTemplate(item.templateIndex)) return null;
  const mat = item.material !== undefined ? rriNativeMaterialValue(item) : (item.nativeMaterialValue ?? rriNativeMaterialValue(item));
  const fam = familyOfNative(mat);
  if (fam === MATERIAL_FAMILY.Leather) return 'light';
  if (fam === MATERIAL_FAMILY.Chain) return 'medium';
  if (fam === MATERIAL_FAMILY.Plate) return 'heavy';
  return null;
}

/**
 * @param {'light' | 'medium' | 'heavy' | null} weight
 * @returns {string | null}
 */
export function armorSkillForWeight(weight) {
  if (weight === 'light') return ARMOR_SKILLS.LightArmor;
  if (weight === 'medium') return ARMOR_SKILLS.MediumArmor;
  if (weight === 'heavy') return ARMOR_SKILLS.HeavyArmor;
  return null;
}

export const ARMOR_SKILL_PCT_PER_POINT = 0.5;
export const ARMOR_SKILL_MIN_STEP = 25;

/**
 * Percentage bonus granted at effective skill `val` (+0.5% per point: +50% at 100, +70% at 200/eff 140).
 * @param {number} val
 * @returns {number}
 */
export function armorSkillBonusPercent(val) {
  return Math.round(Math.max(0, Number(val) || 0) * ARMOR_SKILL_PCT_PER_POINT * 10) / 10;
}

/**
 * Minimum flat armor rating bonus at effective skill `val` (+1 per 25 skill points).
 * @param {number} val
 * @returns {number}
 */
export function armorSkillMinBonus(val) {
  return Math.floor(Math.max(0, Number(val) || 0) / ARMOR_SKILL_MIN_STEP);
}

/**
 * Armor rating bonus granted by an armor skill for an item with base AR `baseArmorValue`:
 * max(floor(skill / 25), round(baseArmorValue * skill * 0.005)).
 * Returns 0 if `baseArmorValue` is not positive.
 * @param {number} val
 * @param {number} [baseArmorValue=0]
 * @returns {number}
 */
export function armorSkillBonus(val, baseArmorValue = 0) {
  const base = Number(baseArmorValue) || 0;
  if (!(base > 0)) return 0;
  const eff = Math.max(0, Number(val) || 0);
  const pctBonus = Math.round((base * (eff * ARMOR_SKILL_PCT_PER_POINT)) / 100);
  return Math.max(armorSkillMinBonus(eff), pctBonus);
}

/**
 * Dynamic tooltip lines for built-in armor skills.
 * Note: `skillTooltip` passes `displaySkillValue` (0..200); we convert via `effectiveSkill`
 * so skills above 100 truthfully report the softcapped combat percentage and floor.
 * @param {number} val
 * @returns {string[]}
 */
export function armorTooltipLines(val) {
  const raw = Math.max(0, Number(val) || 0);
  const eff = effectiveSkill(raw);
  return [
    t('tooltip.skill.armor.bonus', 'Armor rating bonus at {skill}%: +{pct}% of each matching piece (min +{min})', {
      skill: raw,
      pct: armorSkillBonusPercent(eff),
      min: armorSkillMinBonus(eff),
    }),
  ];
}

/**
 * EntityMods fold: adds per-body-part armor points from Light/Medium/Heavy Armor skills.
 * Returns `EMPTY_MODS` when disabled or when no armor skill grants a bonus.
 * @param {any} entity
 */
export function computeArmorSkillMods(entity) {
  if (!entity || !armorSkillsEnabled()) return EMPTY_MODS;
  const table = equipTableOf(entity);
  if (!table) return EMPTY_MODS;
  const armorParts = new Array(NUMBER_BODY_PARTS).fill(0);
  let any = false;
  for (let part = 0; part < NUMBER_BODY_PARTS; part++) {
    const slot = slotForBodyPart(part);
    const item = slot ? table[slot] : null;
    const weight = armorWeightOfItem(item);
    const skillId = armorSkillForWeight(weight);
    if (!skillId) continue;
    const baseArmor = itemArmorValue(item);
    const bonus = armorSkillBonus(skillValue(entity, skillId), baseArmor);
    if (bonus > 0) {
      armorParts[part] = bonus;
      any = true;
    }
  }
  return any ? { armorParts } : EMPTY_MODS;
}

/**
 * Resolve armor skill metadata and current/projected bonus for an item card.
 * Returns `null` when `dffArmorSkills` is OFF or when the item has no armor skill (shields, weapons, clothing).
 * @param {any} item
 * @param {any} [entity=null]
 * @param {{ equipped?: boolean }} [options]
 * @returns {{
 *   weight: 'light' | 'medium' | 'heavy',
 *   skillId: string,
 *   skillName: string,
 *   baseArmor: number,
 *   skillValue: number | null,
 *   displaySkill: number | null,
 *   bonusPercent: number | null,
 *   bonusArmor: number | null,
 *   totalArmor: number,
 *   equipped: boolean,
 *   status: 'active' | 'onEquip' | 'forbidden' | 'broken' | null,
 * } | null}
 */
export function itemArmorSkillInfo(item, entity = null, { equipped = undefined } = {}) {
  if (!armorSkillsEnabled()) return null;
  const weight = armorWeightOfItem(item);
  const skillId = armorSkillForWeight(weight);
  if (!weight || !skillId) return null;
  const baseArmor = itemArmorValue(item);
  const name = skillName(skillId);
  if (!entity) {
    return {
      weight,
      skillId,
      skillName: name,
      baseArmor,
      skillValue: null,
      displaySkill: null,
      bonusPercent: null,
      bonusArmor: null,
      totalArmor: baseArmor,
      equipped: false,
      status: null,
    };
  }
  const effVal = skillValue(entity, skillId);
  const dispVal = displaySkillValue(entity, skillId);
  const bonusPercent = armorSkillBonusPercent(effVal);
  const rawBonus = armorSkillBonus(effVal, baseArmor);
  const table = equipTableOf(entity);
  const isWorn = equipped !== undefined ? Boolean(equipped) : Boolean(table && table.includes(item));
  const broken = isBrokenItem(item);
  const forbidden = isForbiddenEquip(entity.career, item);
  /** @type {'active' | 'onEquip' | 'forbidden' | 'broken'} */
  const status = isWorn ? 'active' : broken ? 'broken' : forbidden ? 'forbidden' : 'onEquip';
  const bonusArmor = status === 'broken' ? 0 : rawBonus;
  return {
    weight,
    skillId,
    skillName: name,
    baseArmor,
    skillValue: effVal,
    displaySkill: dispVal,
    bonusPercent,
    bonusArmor,
    totalArmor: baseArmor + bonusArmor,
    equipped: isWorn,
    status,
  };
}

/**
 * Format the Skill Bonus value text for item cards and stat rows.
 * @param {ReturnType<typeof itemArmorSkillInfo>} info
 * @returns {string | null}
 */
export function formatArmorSkillBonusText(info) {
  if (!info || info.bonusArmor == null) return null;
  if (info.status === 'broken') {
    return `+0 · ${t('item.armorSkill.broken', 'broken')}`;
  }
  const statusText =
    info.status === 'active'
      ? t('item.armorSkill.active', 'active')
      : info.status === 'forbidden'
        ? t('item.armorSkill.forbidden', 'class restricted')
        : t('item.armorSkill.onEquip', 'on equip');
  return `+${info.bonusArmor} (+${info.bonusPercent}%) · ${statusText}`;
}

let _skipArmorXpPredicate = null;
/** WAYS-W3: Cycle-free predicate to skip armor hit-XP (e.g. Druid Wolf/Bear/Bat wild forms). */
export function registerArmorXpSkipPredicate(fn) {
  _skipArmorXpPredicate = typeof fn === 'function' ? fn : null;
}

/**
 * Struck listener: tallies Light/Medium/Heavy Armor when taking a damaging hit while wearing that armor weight.
 * @param {any} _attacker
 * @param {any} target
 * @param {number} damage
 * @param {{ struckPart?: number }} [info]
 */
export function onArmorSkillStruck(_attacker, target, damage, info = undefined) {
  if (!target || !armorSkillsEnabled() || !(damage > 0)) return;
  if (_skipArmorXpPredicate?.(target)) return;
  const table = equipTableOf(target);
  if (!table) return;
  if (Number.isInteger(info?.struckPart)) {
    const slot = slotForBodyPart(info?.struckPart);
    const skillId = armorSkillForWeight(armorWeightOfItem(slot ? table[slot] : null));
    if (skillId) tallySkill(target, skillId, 1);
    return;
  }
  /** @type {Set<string>} */
  const wornWeights = new Set();
  for (let part = 0; part < NUMBER_BODY_PARTS; part++) {
    const slot = slotForBodyPart(part);
    const skillId = armorSkillForWeight(armorWeightOfItem(slot ? table[slot] : null));
    if (skillId) wornWeights.add(skillId);
  }
  for (const skillId of wornWeights) tallySkill(target, skillId, 1);
}

let _wired = false;

/**
 * Idempotent registration of the 3 built-in Armor Skills and their gameplay hooks.
 */
export function registerBuiltinArmorSkills() {
  if (!isSkillRegistered(ARMOR_SKILLS.LightArmor)) {
    registerSkill({
      id: ARMOR_SKILLS.LightArmor,
      name: 'Light Armor',
      getName: () => t('skill.dff.lightArmor', 'Light Armor'),
      description: () =>
        t(
          'skill.desc.dff.lightArmor',
          'Proficiency with leather armor. Increases each leather piece\'s armor rating by +0.5% per skill point (+50% at 100, min +1 per 25) and trains when struck while wearing leather.',
        ),
      getTooltipLines: armorTooltipLines,
      category: 'armor',
      armorWeight: 'light',
      primaryAttribute: 'agi',
      advancementMultiplier: 1.5,
      optInFlag: 'dffArmorSkills',
      isActive: armorSkillsEnabled,
      chargen: true,
      trainers: ['ThievesGuild', 'DarkBrotherhood'],
      guildRankSkills: ['ThievesGuild'],
      enchantable: true,
      lootPool: true,
      startingValue: 5,
    });
  }
  if (!isSkillRegistered(ARMOR_SKILLS.MediumArmor)) {
    registerSkill({
      id: ARMOR_SKILLS.MediumArmor,
      name: 'Medium Armor',
      getName: () => t('skill.dff.mediumArmor', 'Medium Armor'),
      description: () =>
        t(
          'skill.desc.dff.mediumArmor',
          'Proficiency with chain armor. Increases each chain piece\'s armor rating by +0.5% per skill point (+50% at 100, min +1 per 25) and trains when struck while wearing chain.',
        ),
      getTooltipLines: armorTooltipLines,
      category: 'armor',
      armorWeight: 'medium',
      primaryAttribute: 'end',
      advancementMultiplier: 1.5,
      optInFlag: 'dffArmorSkills',
      isActive: armorSkillsEnabled,
      chargen: true,
      trainers: ['FightersGuild', 'Kynareth'],
      guildRankSkills: ['FightersGuild'],
      enchantable: true,
      lootPool: true,
      startingValue: 5,
    });
  }
  if (!isSkillRegistered(ARMOR_SKILLS.HeavyArmor)) {
    registerSkill({
      id: ARMOR_SKILLS.HeavyArmor,
      name: 'Heavy Armor',
      getName: () => t('skill.dff.heavyArmor', 'Heavy Armor'),
      description: () =>
        t(
          'skill.desc.dff.heavyArmor',
          'Proficiency with plate armor. Increases each plate piece\'s armor rating by +0.5% per skill point (+50% at 100, min +1 per 25) and trains when struck while wearing plate.',
        ),
      getTooltipLines: armorTooltipLines,
      category: 'armor',
      armorWeight: 'heavy',
      primaryAttribute: 'str',
      advancementMultiplier: 2,
      optInFlag: 'dffArmorSkills',
      isActive: armorSkillsEnabled,
      chargen: true,
      trainers: ['FightersGuild', 'Stendarr'],
      guildRankSkills: ['FightersGuild'],
      enchantable: true,
      lootPool: true,
      startingValue: 5,
    });
  }

  if (!_wired) {
    _wired = true;
    registerEntityFold('dff_armor_skills', computeArmorSkillMods);
    registerPlayerStruckListener('dff_armor_skills', onArmorSkillStruck);
    addPrefListener((key, val) => {
      if (key !== 'dffArmorSkills') return;
      if (val === true) {
        for (const id of Object.values(ARMOR_SKILLS)) ensureCustomSkillEntry(playerEntity, id);
      }
      computeEntityMods(playerEntity);
    });
  }
}

registerBuiltinArmorSkills();
