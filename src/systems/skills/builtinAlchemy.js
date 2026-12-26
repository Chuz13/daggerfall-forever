// @ts-check
// Built-in Alchemy Skill (CSF):
// Registers `dff:alchemy`, dynamic potency/save/potent helpers, and character sheet tooltips.
// Active by default when Effect-Based Alchemy (`skyrimAlchemy`) is on and `alchemyProgression !== 'professions'`.

import { FORK_FLAGS } from '../../config/forkFlags.js';
import { t } from '../textManager.js';
import { getPref, addPrefListener } from '../uiPrefs.js';
import { playerEntity } from '../../characters/playerEntity.js';
import { registerSkill, isSkillRegistered, ensureCustomSkillEntry } from '../skills.js';

export const ALCHEMY_SKILL = 'dff:alchemy';

export const alchemySkillEnabled = () =>
  getPref('skyrimAlchemy') !== false &&
  (getPref('alchemyProgression') !== 'professions' ||
    !(FORK_FLAGS.ENABLE_OFFLINE_PROFESSIONS && getPref('offlineProfessions') !== false));

/**
 * Quadratic potency scaling curve: 0.65x at rank 0 -> 1.75x at 50 -> 3.50x at 100 (+up to 0.5x overcap).
 * @param {number} rank
 */
export function alchemyBasePowerCurve(rank) {
  const num = Number(rank) || 0;
  const r = Math.max(0, Math.min(100, num));
  const tNorm = r / 100;
  const base = 0.65 + 1.55 * tNorm + 1.3 * tNorm * tNorm;
  const overcap = num > 100 ? Math.min(0.5, (num - 100) * 0.005) : 0;
  return base + overcap;
}

/**
 * Reagent conservation chance (%) on brew: scales 0% -> 25% across rank 0..100.
 * @param {number} rank
 */
export function alchemyReagentSaveChance(rank) {
  const r = Math.min(100, Math.max(0, Number(rank) || 0));
  return Math.min(25, Math.floor((r / 100) * 25));
}

/**
 * Progressive base Potent brew chance (%) across rank tiers.
 * @param {number} rank
 */
export function alchemyBasePotentChance(rank) {
  const r = Number.isFinite(rank) ? rank : 0;
  if (r >= 100) return 28;
  if (r >= 75) return 18;
  if (r >= 50) return 10;
  if (r >= 25) return 5;
  return 0;
}

/**
 * Dynamic tooltip lines for `dff:alchemy` on the character sheet.
 * @param {number} skillVal
 * @returns {string[]}
 */
export function alchemyTooltipLines(skillVal) {
  const raw = Math.max(0, Number(skillVal) || 0);
  const power = alchemyBasePowerCurve(raw).toFixed(2);
  const slots = raw >= 75 ? 4 : raw >= 50 ? 3 : raw >= 25 ? 2 : 1;
  const save = alchemyReagentSaveChance(raw);
  const potent = alchemyBasePotentChance(raw);
  return [
    t(
      'tooltip.skill.alchemy.stats',
      'Potency {power}x · Inspect {slots}/4 · Save reagent {save}% · Potent +{potent}%',
      { power, slots, save, potent },
    ),
  ];
}

let _wired = false;

/**
 * Idempotent registration of `dff:alchemy` and pref listener.
 */
export function registerBuiltinAlchemy() {
  if (!isSkillRegistered(ALCHEMY_SKILL)) {
    registerSkill({
      id: ALCHEMY_SKILL,
      name: 'Alchemy',
      getName: () => t('skill.dff.alchemy', 'Alchemy'),
      description: () =>
        t(
          'skill.desc.dff.alchemy',
          'Mastery of reagents, custom potions, and weapon poisons. Increases potency, duration, Inspect depth, reagent conservation, and Potent brew chance.',
        ),
      getTooltipLines: alchemyTooltipLines,
      category: 'misc',
      primaryAttribute: 'int',
      advancementMultiplier: 1.5,
      optInFlag: 'alchemyProgression',
      isActive: alchemySkillEnabled,
      chargen: true,
      trainers: ['MagesGuild'],
      guildRankSkills: ['MagesGuild'],
      enchantable: true,
      lootPool: false,
      startingValue: 5,
    });
  }

  if (!_wired) {
    _wired = true;
    addPrefListener((key) => {
      if (key !== 'alchemyProgression' && key !== 'skyrimAlchemy' && key !== 'offlineProfessions') return;
      if (alchemySkillEnabled()) {
        ensureCustomSkillEntry(playerEntity, ALCHEMY_SKILL);
      }
    });
  }
}

registerBuiltinAlchemy();
