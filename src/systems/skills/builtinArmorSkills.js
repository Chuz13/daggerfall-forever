// @ts-check
// Built-in opt-in Armor Skills module (CSF Phase 3):
// Light Armor (Leather), Medium Armor (Chain), Heavy Armor (Plate).
// Gated behind Options -> DFF -> Custom Skills (`dffArmorSkills` pref, OFF by default).

import { t } from '../textManager.js';
import { getPref, addPrefListener } from '../uiPrefs.js';
import { familyOfNative, MATERIAL_FAMILY, isShieldTemplate, NUMBER_BODY_PARTS } from '../armorMaterials.js';
import { rriNativeMaterialValue } from '../roleplayRealismItems/rriItems.js';
import { equipTableOf, slotForBodyPart } from '../equip.js';
import { registerEntityFold, computeEntityMods, EMPTY_MODS } from '../entityMods.js';
import { registerPlayerStruckListener } from '../../combat/formulas.js';
import { playerEntity } from '../../characters/playerEntity.js';
import {
  registerSkill,
  isSkillRegistered,
  skillValue,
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

/**
 * Armor rating bonus granted by an armor skill: +1 per 10 skill points (up to +10 at 100, +14 at 200).
 * @param {number} val
 * @returns {number}
 */
export function armorSkillBonus(val) {
  return Math.floor(Math.max(0, Number(val) || 0) / 10);
}

/**
 * Dynamic tooltip lines for built-in armor skills.
 * @param {number} val
 * @returns {string[]}
 */
export function armorTooltipLines(val) {
  return [
    t('tooltip.skill.armor.bonus', 'Armor rating bonus at {skill}%: +{bonus} per matching piece', {
      skill: val,
      bonus: armorSkillBonus(val),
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
    const bonus = armorSkillBonus(skillValue(entity, skillId));
    if (bonus > 0) {
      armorParts[part] = bonus;
      any = true;
    }
  }
  return any ? { armorParts } : EMPTY_MODS;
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
          'Proficiency with leather armor. Increases armor rating by +1 per 10 skill points on each equipped leather piece and trains when struck while wearing leather.',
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
          'Proficiency with chain armor. Increases armor rating by +1 per 10 skill points on each equipped chain piece and trains when struck while wearing chain.',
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
          'Proficiency with plate armor. Increases armor rating by +1 per 10 skill points on each equipped plate piece and trains when struck while wearing plate.',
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
