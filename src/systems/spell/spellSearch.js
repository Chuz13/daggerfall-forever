// @ts-check
import { shownSpellName } from '../loot/loot.js';
import { effectByKey } from './spellEffects.js';
import { effectKeyOf, isRealEffect } from './effectKeys.js';
import { effectSchool } from '../spellcost.js';
import { skillName } from '../skills.js';
import { ELEMENT_DESCRIPTIONS, targetDescriptionOf } from '../../ui/spell/spellIcons.js';

/**
 * Builds a lowercased, space-joined search haystack for a spell record.
 * Includes localized name, canonical English name, effect group/subgroup names,
 * magic school name, target description, and element description.
 * @param {any} spell
 * @returns {string}
 */
export function spellSearchHaystack(spell) {
  if (!spell) return '';
  const parts = [];
  const shown = shownSpellName(spell);
  if (shown) parts.push(String(shown));
  if (spell.name && spell.name !== shown) parts.push(String(spell.name));

  if (typeof spell.customSchool === 'string' && spell.customSchool) {
    const sc = skillName(spell.customSchool);
    if (sc) parts.push(sc);
  }

  for (const e of spell.effects ?? []) {
    if (!isRealEffect(e)) continue;
    const key = effectKeyOf(e);
    const tpl = key ? effectByKey(key) : null;
    if (tpl?.group) parts.push(tpl.group);
    if (tpl?.subgroup) parts.push(tpl.subgroup);
    const sc = skillName(effectSchool(e));
    if (sc) parts.push(sc);
  }

  const target = targetDescriptionOf(spell.rangeType ?? -1);
  if (target) parts.push(target);
  const elem = ELEMENT_DESCRIPTIONS[spell.element ?? -1];
  if (elem) parts.push(elem);

  return parts.join(' ').toLowerCase();
}

/**
 * Returns true if the spell matches all whitespace-separated query tokens.
 * @param {any} spell
 * @param {string} query
 * @returns {boolean}
 */
export function spellMatchesQuery(spell, query) {
  const q = String(query ?? '').trim().toLowerCase();
  if (!q) return true;
  const hay = spellSearchHaystack(spell);
  if (!hay) return false;
  const tokens = q.split(/\s+/);
  for (let i = 0; i < tokens.length; i++) {
    if (!hay.includes(tokens[i])) return false;
  }
  return true;
}
