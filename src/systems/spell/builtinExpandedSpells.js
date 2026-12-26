// @ts-check
// Built-in Expanded Lore Spell Effects (All 6 Classic Schools):
// Adds 16 lore-friendly Elder Scrolls spell effects (19 Spell Maker keys) and 22 ready-made spells
// using existing engine registries, existing art/VFX, and zero shadow state.
// Gated behind Options -> DFF -> Custom Skills (`dffExpandedSpells` pref, ON by default).

import { t } from '../textManager.js';
import { getPref, addPrefListener } from '../uiPrefs.js';
import { registerEntityFold, registerWeaponBlowMod, computeEntityMods, EMPTY_MODS } from '../entityMods.js';
import { registerBlowTakenMod } from '../blowTaken.js';
import { registerCastSpeedMod } from '../castSpeed.js';
import { registerSpellPowerMod, registerSpellPierceMod, spellPierce } from './spellPower.js';
import { savingThrow, rollMagnitude, EFFECT_FLAGS } from '../spellcast.js';
import { registerWeaponImbueGlow, ARCANE_LEVEL } from '../weaponGlow.js';
import { registerCustomEffectCost } from '../spellcost.js';
import { registerCustomSpellEffect } from './spellEffects.js';
import {
  registerCustomEffectRuntime,
  registerModEffectKind,
  hasActiveEffect,
  cureAllOfKind,
  cureDiseasesInfectionsLast,
  cureParalyzation,
} from '../effects.js';
import { registerStatusTip } from '../../ui/hud/statusTips.js';
import { registerEndableKind } from '../mysticism.js';
import { registerBeneficialEffectKey } from '../allyCast.js';
import { registerAttackResolutionListener } from '../../combat/formulas.js';
import { registerPlayerKillListener } from '../playerKills.js';
import { playerDoor } from '../playerDoor.js';
import { enemyGroupOf, NEARBY } from '../nearbyObjects.js';
import { isClassEnemyId } from '../../characters/enemy/enemyBasics.js';
import { forceStaggerFoe } from '../../ai/tactics.js';
import { SKILLS } from '../skills.js';
import { WEAPONS } from '../../characters/weapons.js';
import { NUMBER_BODY_PARTS } from '../armorMaterials.js';
import { playerEntity } from '../../characters/playerEntity.js';

export const EXPANDED_SPELLS_PREF = 'dffExpandedSpells';

export const expandedSpellsEnabled = () => getPref(EXPANDED_SPELLS_PREF) !== false;

export const EXPANDED_EFFECT_KEYS = Object.freeze({
  WeaknessElement: 'dff:weakness_element',
  ElementalWeapon: 'dff:elemental_weapon',
  Stoneskin: 'dff:stoneskin',
  Feather: 'dff:feather',
  ClimateWard: 'dff:climate_ward',
  ElementalCloak: 'dff:elemental_cloak',
  ArcaneHarvest: 'dff:arcane_harvest',
  FortifyMartial: 'dff:fortify_martial',
  FortifyStealth: 'dff:fortify_stealth',
  FortifySpeech: 'dff:fortify_speech',
  FortifyLore: 'dff:fortify_lore',
  FortifyMagicka: 'dff:fortify_magicka',
  Sanctuary: 'dff:sanctuary',
  MarkedForDeath: 'dff:marked_for_death',
  Purge: 'dff:purge',
  NightEye: 'dff:night_eye',
  ForcePush: 'dff:force_push',
  TurnUndead: 'dff:turn_undead',
  Demoralize: 'dff:demoralize',
  ArcaneSurge: 'dff:arcane_surge',
});

const EXPANDED_ACTIVE_KINDS = new Set([
  'dffWeakness',
  'dffElementalWeapon',
  'dffStoneskin',
  'dffFeather',
  'dffClimateWard',
  'dffElementalCloak',
  'dffArcaneHarvest',
  'dffFortifyMartial',
  'dffFortifyStealth',
  'dffFortifySpeech',
  'dffFortifyLore',
  'dffFortifyMagicka',
  'dffSanctuary',
  'dffMarkedForDeath',
  'dffNightEye',
  'dffTurned',
  'dffDemoralized',
  'dffArcaneSurge',
]);

const EL_NAMES = Object.freeze(['fire', 'frost', 'poison', 'shock', 'magic']);
const FX_KINDS = Object.freeze(['fire', 'frost', 'poison', 'shock', 'magic']);
const IMBUE_GLOW_SPECS = Object.freeze([
  Object.freeze({ look: 'fire', level: 3 }),
  Object.freeze({ look: 'frost', level: 3 }),
  Object.freeze({ look: 'arcane', level: ARCANE_LEVEL }),
  Object.freeze({ look: 'shock', level: 3 }),
  Object.freeze({ look: 'arcane', level: ARCANE_LEVEL }),
]);

const MARTIAL_SKILLS = Object.freeze([
  SKILLS.LongBlade,
  SKILLS.ShortBlade,
  SKILLS.BluntWeapon,
  SKILLS.Axe,
  SKILLS.HandToHand,
  SKILLS.Archery,
  SKILLS.CriticalStrike,
]);

const STEALTH_SKILLS = Object.freeze([
  SKILLS.Stealth,
  SKILLS.Lockpicking,
  SKILLS.Pickpocket,
  SKILLS.Backstabbing,
  SKILLS.Climbing,
  SKILLS.Dodging,
]);

const SPEECH_SKILLS = Object.freeze([
  SKILLS.Mercantile,
  SKILLS.Etiquette,
  SKILLS.Streetwise,
]);

const LORE_SKILLS = Object.freeze([
  SKILLS.Medical,
  SKILLS.Running,
  SKILLS.Jumping,
  SKILLS.Swimming,
]);

function isVec3(v) {
  return Boolean(
    v &&
      typeof v.length === 'number' &&
      v.length >= 3 &&
      Number.isFinite(v[0]) &&
      Number.isFinite(v[1]) &&
      Number.isFinite(v[2]),
  );
}

function targetMobileId(target) {
  return target?.mobileType ?? target?.mobileId ?? target?.basics?.id ?? null;
}

function isUndeadFoe(target) {
  if (!target || target.isPlayer || target.pacifyImmune || target.staffBoss || target.apotheosisAvatar) return false;
  const mt = targetMobileId(target);
  if (mt == null || target.isClass || isClassEnemyId(mt)) return false;
  return enemyGroupOf(mt) === NEARBY.Undead;
}

function isLivingFoe(target) {
  if (!target || target.isPlayer || target.pacifyImmune || target.staffBoss || target.apotheosisAvatar) return false;
  const mt = targetMobileId(target);
  if (mt == null) return false;
  if (target.isClass || isClassEnemyId(mt)) return true;
  const grp = enemyGroupOf(mt);
  return grp === NEARBY.Humanoid || grp === NEARBY.Animal;
}

function liveEffectsOfKind(entity, kind) {
  const list = entity?.activeEffects;
  if (!Array.isArray(list) || list.length === 0) return [];
  const out = [];
  for (const a of list) {
    if (a && !a.ended && a.kind === kind) out.push(a);
  }
  return out;
}

function bestEffectOfKind(entity, kind) {
  const list = entity?.activeEffects;
  if (!Array.isArray(list) || list.length === 0) return null;
  let best = null;
  for (const a of list) {
    if (!a || a.ended || a.kind !== kind) continue;
    if (!best || (Number(a.magnitude) || 0) > (Number(best.magnitude) || 0)) best = a;
  }
  return best;
}

function elLabel(el) {
  switch (el) {
    case 0:
      return t('element.fire', 'Fire');
    case 1:
      return t('element.frost', 'Frost');
    case 2:
      return t('element.poison', 'Poison');
    case 3:
      return t('element.shock', 'Shock');
    default:
      return t('element.magic', 'Magic');
  }
}

/**
 * Night Eye brightness boost for renderer night-vision composition.
 * Matches Khajiit racial scale (0.18..0.22).
 * @param {any} entity
 * @returns {number}
 */
export function nightEyeBoost(entity) {
  if (!expandedSpellsEnabled() || !entity) return 0;
  return hasActiveEffect(entity, 'dffNightEye') ? 0.22 : 0;
}

/**
 * EntityMods fold for all persistent Expanded Spell Effects.
 * @param {any} entity
 */
export function computeExpandedSpellMods(entity) {
  if (!entity || !expandedSpellsEnabled()) return EMPTY_MODS;
  const list = entity.activeEffects;
  if (!Array.isArray(list) || list.length === 0) return EMPTY_MODS;

  let touched = false;
  const armorParts = new Array(NUMBER_BODY_PARTS).fill(0);
  /** @type {Record<string, number>} */
  const stats = {};
  /** @type {Record<string, number>} */
  const skills = {};
  /** @type {Record<string, number>} */
  const resist = {};
  let weightMult = 0;
  let coldDegrees = 0;
  let heatDegrees = 0;
  let dry = 0;
  let fatigueLess = 0;
  let magicka = 0;

  for (const a of list) {
    if (!a || a.ended) continue;
    const mag = Math.max(0, Number(a.magnitude) || 0);
    switch (a.kind) {
      case 'dffWeakness': {
        const elName = EL_NAMES[a.element] ?? 'magic';
        resist[elName] = (resist[elName] ?? 0) - Math.min(50, Math.round(mag));
        touched = true;
        break;
      }
      case 'dffStoneskin': {
        const ar = Math.max(1, Math.min(10, Math.round(mag / 3)));
        for (let i = 0; i < NUMBER_BODY_PARTS; i++) armorParts[i] += ar;
        touched = true;
        break;
      }
      case 'dffFeather': {
        weightMult += Math.min(1.0, mag / 100);
        touched = true;
        break;
      }
      case 'dffClimateWard': {
        coldDegrees += Math.min(35, Math.round(mag * 0.6));
        heatDegrees += Math.min(35, Math.round(mag * 0.6));
        dry += Math.min(80, Math.round(mag * 1.2));
        fatigueLess += Math.min(40, Math.round(mag * 0.6));
        touched = true;
        break;
      }
      case 'dffElementalCloak': {
        const elName = EL_NAMES[a.element] ?? 'fire';
        resist[elName] = (resist[elName] ?? 0) + Math.min(30, Math.round(mag * 0.6));
        touched = true;
        break;
      }
      case 'dffFortifyMartial': {
        const bonus = Math.min(30, Math.round(mag));
        for (const id of MARTIAL_SKILLS) skills[id] = (skills[id] ?? 0) + bonus;
        touched = true;
        break;
      }
      case 'dffFortifyStealth': {
        const bonus = Math.min(30, Math.round(mag));
        for (const id of STEALTH_SKILLS) skills[id] = (skills[id] ?? 0) + bonus;
        touched = true;
        break;
      }
      case 'dffFortifySpeech': {
        const bonus = Math.min(30, Math.round(mag));
        for (const id of SPEECH_SKILLS) skills[id] = (skills[id] ?? 0) + bonus;
        touched = true;
        break;
      }
      case 'dffFortifyLore': {
        const bonus = Math.min(30, Math.round(mag));
        for (const id of LORE_SKILLS) skills[id] = (skills[id] ?? 0) + bonus;
        touched = true;
        break;
      }
      case 'dffFortifyMagicka': {
        magicka += Math.min(200, Math.round(mag));
        touched = true;
        break;
      }
      case 'dffSanctuary': {
        stats.agility = (stats.agility ?? 0) + Math.min(15, Math.round(mag * 0.4));
        touched = true;
        break;
      }
      case 'dffMarkedForDeath': {
        const pen = Math.min(10, Math.max(2, Math.round(mag / 4)));
        for (let i = 0; i < NUMBER_BODY_PARTS; i++) armorParts[i] -= pen;
        touched = true;
        break;
      }
      default:
        break;
    }
  }

  if (!touched) return EMPTY_MODS;
  return {
    armorParts,
    stats,
    skills,
    resist,
    weightMult,
    coldDegrees,
    heatDegrees,
    dry,
    fatigueLess,
    magicka,
  };
}

const emptySlot = () => ({
  type: -1,
  subType: -1,
  durationBase: 0,
  durationMod: 0,
  durationPerLevel: 0,
  chanceBase: 0,
  chanceMod: 0,
  chancePerLevel: 0,
  magnitudeBaseLow: 0,
  magnitudeBaseHigh: 0,
  magnitudeLevelBase: 0,
  magnitudeLevelHigh: 0,
  magnitudePerLevel: 0,
});

function makeExpandedSpell({ index, name, rangeType = 0, element = 4, icon = 15, effects }) {
  const padded = effects.map((e) => ({ ...emptySlot(), ...e }));
  while (padded.length < 3) padded.push(emptySlot());
  return {
    effects: padded.slice(0, 3),
    element,
    rangeType,
    name,
    icon,
    cost: 0,
    index,
    custom: true,
    dffExpanded: true,
  };
}

/**
 * 24 ready-made Expanded Lore spells offered by Mages Guild & Temples when `dffExpandedSpells` is ON.
 */
export function builtinExpandedSpells() {
  return [
    makeExpandedSpell({
      index: -47101,
      name: t('spell.dff.weaknessFire', 'Weakness to Fire'),
      rangeType: 2,
      element: 0,
      icon: 0,
      effects: [
        {
          key: EXPANDED_EFFECT_KEYS.WeaknessElement,
          durationBase: 4,
          durationMod: 1,
          durationPerLevel: 2,
          magnitudeBaseLow: 25,
          magnitudeBaseHigh: 35,
          magnitudeLevelBase: 2,
          magnitudeLevelHigh: 3,
          magnitudePerLevel: 2,
        },
      ],
    }),
    makeExpandedSpell({
      index: -47102,
      name: t('spell.dff.weaknessFrost', 'Weakness to Frost'),
      rangeType: 2,
      element: 1,
      icon: 1,
      effects: [
        {
          key: EXPANDED_EFFECT_KEYS.WeaknessElement,
          durationBase: 4,
          durationMod: 1,
          durationPerLevel: 2,
          magnitudeBaseLow: 25,
          magnitudeBaseHigh: 35,
          magnitudeLevelBase: 2,
          magnitudeLevelHigh: 3,
          magnitudePerLevel: 2,
        },
      ],
    }),
    makeExpandedSpell({
      index: -47103,
      name: t('spell.dff.weaknessMagic', 'Weakness to Magic'),
      rangeType: 2,
      element: 4,
      icon: 4,
      effects: [
        {
          key: EXPANDED_EFFECT_KEYS.WeaknessElement,
          durationBase: 4,
          durationMod: 1,
          durationPerLevel: 2,
          magnitudeBaseLow: 20,
          magnitudeBaseHigh: 30,
          magnitudeLevelBase: 2,
          magnitudeLevelHigh: 3,
          magnitudePerLevel: 2,
        },
      ],
    }),
    makeExpandedSpell({
      index: -47104,
      name: t('spell.dff.flameBlade', 'Flame Blade'),
      rangeType: 0,
      element: 0,
      icon: 20,
      effects: [
        {
          key: EXPANDED_EFFECT_KEYS.ElementalWeapon,
          durationBase: 6,
          durationMod: 2,
          durationPerLevel: 2,
          magnitudeBaseLow: 10,
          magnitudeBaseHigh: 16,
          magnitudeLevelBase: 2,
          magnitudeLevelHigh: 3,
          magnitudePerLevel: 2,
        },
      ],
    }),
    makeExpandedSpell({
      index: -47105,
      name: t('spell.dff.oakflesh', 'Oakflesh'),
      rangeType: 0,
      element: 4,
      icon: 10,
      effects: [
        {
          key: EXPANDED_EFFECT_KEYS.Stoneskin,
          durationBase: 8,
          durationMod: 2,
          durationPerLevel: 2,
          magnitudeBaseLow: 6,
          magnitudeBaseHigh: 9,
          magnitudeLevelBase: 1,
          magnitudeLevelHigh: 2,
          magnitudePerLevel: 3,
        },
      ],
    }),
    makeExpandedSpell({
      index: -47106,
      name: t('spell.dff.ebonyflesh', 'Ebonyflesh'),
      rangeType: 0,
      element: 4,
      icon: 11,
      effects: [
        {
          key: EXPANDED_EFFECT_KEYS.Stoneskin,
          durationBase: 10,
          durationMod: 2,
          durationPerLevel: 2,
          magnitudeBaseLow: 18,
          magnitudeBaseHigh: 24,
          magnitudeLevelBase: 1,
          magnitudeLevelHigh: 2,
          magnitudePerLevel: 3,
        },
      ],
    }),
    makeExpandedSpell({
      index: -47107,
      name: t('spell.dff.feather', 'Feather'),
      rangeType: 0,
      element: 4,
      icon: 12,
      effects: [
        {
          key: EXPANDED_EFFECT_KEYS.Feather,
          durationBase: 12,
          durationMod: 3,
          durationPerLevel: 2,
          magnitudeBaseLow: 35,
          magnitudeBaseHigh: 50,
          magnitudeLevelBase: 3,
          magnitudeLevelHigh: 5,
          magnitudePerLevel: 2,
        },
      ],
    }),
    makeExpandedSpell({
      index: -47108,
      name: t('spell.dff.hearthsEmbrace', "Hearth's Embrace"),
      rangeType: 0,
      element: 4,
      icon: 13,
      effects: [
        {
          key: EXPANDED_EFFECT_KEYS.ClimateWard,
          durationBase: 15,
          durationMod: 4,
          durationPerLevel: 2,
          magnitudeBaseLow: 25,
          magnitudeBaseHigh: 35,
          magnitudeLevelBase: 2,
          magnitudeLevelHigh: 4,
          magnitudePerLevel: 2,
        },
      ],
    }),
    makeExpandedSpell({
      index: -47109,
      name: t('spell.dff.flameCloak', 'Flame Cloak'),
      rangeType: 0,
      element: 0,
      icon: 16,
      effects: [
        {
          key: EXPANDED_EFFECT_KEYS.ElementalCloak,
          durationBase: 6,
          durationMod: 2,
          durationPerLevel: 2,
          magnitudeBaseLow: 14,
          magnitudeBaseHigh: 22,
          magnitudeLevelBase: 2,
          magnitudeLevelHigh: 3,
          magnitudePerLevel: 2,
        },
      ],
    }),
    makeExpandedSpell({
      index: -47110,
      name: t('spell.dff.frostCloak', 'Frost Cloak'),
      rangeType: 0,
      element: 1,
      icon: 17,
      effects: [
        {
          key: EXPANDED_EFFECT_KEYS.ElementalCloak,
          durationBase: 6,
          durationMod: 2,
          durationPerLevel: 2,
          magnitudeBaseLow: 14,
          magnitudeBaseHigh: 22,
          magnitudeLevelBase: 2,
          magnitudeLevelHigh: 3,
          magnitudePerLevel: 2,
        },
      ],
    }),
    makeExpandedSpell({
      index: -47111,
      name: t('spell.dff.arcaneHarvest', 'Arcane Harvest'),
      rangeType: 2,
      element: 4,
      icon: 18,
      effects: [
        {
          key: EXPANDED_EFFECT_KEYS.ArcaneHarvest,
          durationBase: 5,
          durationMod: 1,
          durationPerLevel: 2,
          magnitudeBaseLow: 22,
          magnitudeBaseHigh: 34,
          magnitudeLevelBase: 2,
          magnitudeLevelHigh: 4,
          magnitudePerLevel: 2,
        },
      ],
    }),
    makeExpandedSpell({
      index: -47112,
      name: t('spell.dff.blessingOfZenithar', 'Blessing of Zenithar'),
      rangeType: 0,
      element: 4,
      icon: 22,
      effects: [
        {
          key: EXPANDED_EFFECT_KEYS.FortifySpeech,
          durationBase: 10,
          durationMod: 2,
          durationPerLevel: 2,
          magnitudeBaseLow: 15,
          magnitudeBaseHigh: 22,
          magnitudeLevelBase: 1,
          magnitudeLevelHigh: 2,
          magnitudePerLevel: 3,
        },
      ],
    }),
    makeExpandedSpell({
      index: -47113,
      name: t('spell.dff.martialFocus', 'Martial Focus'),
      rangeType: 0,
      element: 4,
      icon: 23,
      effects: [
        {
          key: EXPANDED_EFFECT_KEYS.FortifyMartial,
          durationBase: 6,
          durationMod: 2,
          durationPerLevel: 2,
          magnitudeBaseLow: 12,
          magnitudeBaseHigh: 18,
          magnitudeLevelBase: 1,
          magnitudeLevelHigh: 2,
          magnitudePerLevel: 3,
        },
      ],
    }),
    makeExpandedSpell({
      index: -47114,
      name: t('spell.dff.fontOfMagicka', 'Font of Magicka'),
      rangeType: 0,
      element: 4,
      icon: 24,
      effects: [
        {
          key: EXPANDED_EFFECT_KEYS.FortifyMagicka,
          durationBase: 8,
          durationMod: 2,
          durationPerLevel: 2,
          magnitudeBaseLow: 40,
          magnitudeBaseHigh: 60,
          magnitudeLevelBase: 5,
          magnitudeLevelHigh: 8,
          magnitudePerLevel: 2,
        },
      ],
    }),
    makeExpandedSpell({
      index: -47115,
      name: t('spell.dff.sanctuary', 'Sanctuary'),
      rangeType: 0,
      element: 4,
      icon: 25,
      effects: [
        {
          key: EXPANDED_EFFECT_KEYS.Sanctuary,
          durationBase: 6,
          durationMod: 2,
          durationPerLevel: 2,
          magnitudeBaseLow: 18,
          magnitudeBaseHigh: 26,
          magnitudeLevelBase: 2,
          magnitudeLevelHigh: 3,
          magnitudePerLevel: 3,
        },
      ],
    }),
    makeExpandedSpell({
      index: -47116,
      name: t('spell.dff.markForDeath', 'Mark for Death'),
      rangeType: 2,
      element: 4,
      icon: 26,
      effects: [
        {
          key: EXPANDED_EFFECT_KEYS.MarkedForDeath,
          durationBase: 5,
          durationMod: 1,
          durationPerLevel: 2,
          magnitudeBaseLow: 20,
          magnitudeBaseHigh: 30,
          magnitudeLevelBase: 2,
          magnitudeLevelHigh: 3,
          magnitudePerLevel: 2,
        },
      ],
    }),
    makeExpandedSpell({
      index: -47117,
      name: t('spell.dff.purgeAfflictions', 'Purge Afflictions'),
      rangeType: 0,
      element: 4,
      icon: 27,
      effects: [
        {
          key: EXPANDED_EFFECT_KEYS.Purge,
          chanceBase: 65,
          chanceMod: 5,
          chancePerLevel: 1,
        },
      ],
    }),
    makeExpandedSpell({
      index: -47118,
      name: t('spell.dff.nightEye', 'Night Eye'),
      rangeType: 0,
      element: 4,
      icon: 28,
      effects: [
        {
          key: EXPANDED_EFFECT_KEYS.NightEye,
          durationBase: 12,
          durationMod: 3,
          durationPerLevel: 2,
        },
      ],
    }),
    makeExpandedSpell({
      index: -47119,
      name: t('spell.dff.telekineticWave', 'Telekinetic Wave'),
      rangeType: 3,
      element: 4,
      icon: 29,
      effects: [
        {
          key: EXPANDED_EFFECT_KEYS.ForcePush,
          magnitudeBaseLow: 20,
          magnitudeBaseHigh: 30,
          magnitudeLevelBase: 2,
          magnitudeLevelHigh: 4,
          magnitudePerLevel: 2,
        },
      ],
    }),
    makeExpandedSpell({
      index: -47120,
      name: t('spell.dff.turnUndead', 'Turn Undead'),
      rangeType: 3,
      element: 4,
      icon: 30,
      effects: [
        {
          key: EXPANDED_EFFECT_KEYS.TurnUndead,
          durationBase: 3,
          durationMod: 1,
          durationPerLevel: 3,
          chanceBase: 60,
          chanceMod: 5,
          chancePerLevel: 1,
        },
      ],
    }),
    makeExpandedSpell({
      index: -47121,
      name: t('spell.dff.demoralize', 'Demoralize'),
      rangeType: 2,
      element: 4,
      icon: 31,
      effects: [
        {
          key: EXPANDED_EFFECT_KEYS.Demoralize,
          durationBase: 3,
          durationMod: 1,
          durationPerLevel: 3,
          chanceBase: 60,
          chanceMod: 5,
          chancePerLevel: 1,
        },
      ],
    }),
    makeExpandedSpell({
      index: -47122,
      name: t('spell.dff.arcaneSurge', 'Arcane Surge'),
      rangeType: 0,
      element: 4,
      icon: 32,
      effects: [
        {
          key: EXPANDED_EFFECT_KEYS.ArcaneSurge,
          durationBase: 4,
          durationMod: 1,
          durationPerLevel: 3,
          magnitudeBaseLow: 20,
          magnitudeBaseHigh: 30,
          magnitudeLevelBase: 2,
          magnitudeLevelHigh: 3,
          magnitudePerLevel: 2,
        },
      ],
    }),
    makeExpandedSpell({
      index: -47123,
      name: t('spell.dff.shadowsGuile', "Shadow's Guile"),
      rangeType: 0,
      element: 4,
      icon: 33,
      effects: [
        {
          key: EXPANDED_EFFECT_KEYS.FortifyStealth,
          durationBase: 8,
          durationMod: 2,
          durationPerLevel: 2,
          magnitudeBaseLow: 12,
          magnitudeBaseHigh: 18,
          magnitudeLevelBase: 1,
          magnitudeLevelHigh: 2,
          magnitudePerLevel: 3,
        },
      ],
    }),
    makeExpandedSpell({
      index: -47124,
      name: t('spell.dff.travelersVigor', "Traveler's Vigor"),
      rangeType: 0,
      element: 4,
      icon: 34,
      effects: [
        {
          key: EXPANDED_EFFECT_KEYS.FortifyLore,
          durationBase: 10,
          durationMod: 2,
          durationPerLevel: 2,
          magnitudeBaseLow: 12,
          magnitudeBaseHigh: 18,
          magnitudeLevelBase: 1,
          magnitudeLevelHigh: 2,
          magnitudePerLevel: 3,
        },
      ],
    }),
  ];
}

let _wired = false;
let _retaliating = false;

/**
 * Idempotently register all 16 Expanded Lore Spell Effects (19 Spell Maker keys),
 * cost entries, HUD tips, combat/world hooks, and live pref toggle cleanup.
 */
export function registerBuiltinExpandedSpells() {
  const grpDestruction = () => t('spellGroup.dff.destruction', 'Destruction');
  const grpAlteration = () => t('spellGroup.dff.alteration', 'Alteration');
  const grpThaumaturgy = () => t('spellGroup.dff.thaumaturgy', 'Thaumaturgy');
  const grpMysticism = () => t('spellGroup.dff.mysticism', 'Mysticism');
  const grpRestoration = () => t('spellGroup.dff.restoration', 'Restoration');
  const grpIllusion = () => t('spellGroup.dff.illusion', 'Illusion');

  // 1. Weakness to Element / Magic (Destruction)
  registerCustomEffectCost(EXPANDED_EFFECT_KEYS.WeaknessElement, {
    skill: SKILLS.Destruction,
    duration: { A: 20, B: 10, offset: 0 },
    magnitude: { A: 24, B: 16, offset: 0 },
  });
  registerCustomSpellEffect({
    key: EXPANDED_EFFECT_KEYS.WeaknessElement,
    group: 'Destruction',
    getGroup: grpDestruction,
    subgroup: 'Weakness to Element',
    getSubgroup: () => t('spell.dff.fx.weakness', 'Weakness to Element'),
    supports: ['duration', 'magnitude'],
    targetMode: 'other',
    magicOnly: false,
    beneficial: false,
    isActive: expandedSpellsEnabled,
    tags: ['destruction', 'debuff'],
    descriptionLines: () => [
      t('spell.dff.fx.weakness', 'Weakness to Element'),
      t('spell.dff.fx.weakness.desc', 'Lowers the target resistance to the chosen element and increases elemental spell damage taken.'),
    ],
  });
  registerCustomEffectRuntime(EXPANDED_EFFECT_KEYS.WeaknessElement, {
    kind: 'dffWeakness',
    school: SKILLS.Destruction,
    hostile: true,
    beneficial: false,
    magicOnly: false,
    resistible: true,
    reflectable: true,
    absorbable: true,
    saveScaled: false,
    stackMode: 'stack',
    onApply: ({ caster, target, spell, effect, casterLevel, duration, magnitude, rolls, out, helpers }) => {
      if (!expandedSpellsEnabled()) return;
      const el = spell?.element ?? 4;
      let effMagRaw = magnitude;
      if (el !== 4 && (spell?.rangeType ?? 0) !== 0 && effect) {
        const base = rollMagnitude(effect, casterLevel, rolls);
        const pct = savingThrow(4, EFFECT_FLAGS.Magic, target, 0, rolls, caster ? spellPierce(caster, target) : 0);
        effMagRaw = Math.trunc((base * pct) / 100);
      }
      if (!(effMagRaw > 0)) {
        out.saved = (out.saved ?? 0) + 1;
        if (caster?.isPlayer) {
          playerDoor()?.say?.(t('spell.dff.resisted', 'Target resisted the spell.'));
        }
        return;
      }
      const effMag = Math.max(10, Math.min(60, Math.round(effMagRaw)));
      const rds = Math.max(1, duration);
      const inc = (target?.activeEffects ?? []).find(
        (a) => a && !a.ended && a.kind === 'dffWeakness' && a.element === el,
      );
      if (inc) {
        inc.roundsRemaining = Math.max(Number(inc.roundsRemaining) || 0, rds);
        inc.magnitude = Math.max(Number(inc.magnitude) || 0, effMag);
        out.continuous++;
      } else {
        helpers.pushActive({
          roundsRemaining: rds,
          magnitude: effMag,
          element: el,
        });
      }
      computeEntityMods(target);
      if (caster?.isPlayer) {
        playerDoor()?.say?.(
          t('spell.dff.weakness.applied', 'Target weakened to {el} (-{mag}% resist, +{mag}% dmg).', {
            el: elLabel(el),
            mag: effMag,
          }),
        );
      }
    },
    onExpire: ({ target }) => computeEntityMods(target),
  });
  registerStatusTip('dffWeakness', (a) =>
    t('spell.dff.tip.weakness', 'Weakness to {el}: -{mag}% resistance and +{mag}% spell damage taken.', {
      el: elLabel(a?.element ?? 4),
      mag: Math.round(a?.magnitude ?? 25),
    }),
  );

  // 2. Elemental Weapon (Destruction)
  registerCustomEffectCost(EXPANDED_EFFECT_KEYS.ElementalWeapon, {
    skill: SKILLS.Destruction,
    duration: { A: 24, B: 12, offset: 0 },
    magnitude: { A: 28, B: 20, offset: 0 },
  });
  registerCustomSpellEffect({
    key: EXPANDED_EFFECT_KEYS.ElementalWeapon,
    group: 'Destruction',
    getGroup: grpDestruction,
    subgroup: 'Elemental Weapon',
    getSubgroup: () => t('spell.dff.fx.elementalWeapon', 'Elemental Weapon'),
    supports: ['duration', 'magnitude'],
    targetMode: 'self',
    magicOnly: false,
    beneficial: true,
    isActive: expandedSpellsEnabled,
    tags: ['destruction', 'buff', 'weapon'],
    descriptionLines: () => [
      t('spell.dff.fx.elementalWeapon', 'Elemental Weapon'),
      t('spell.dff.fx.elementalWeapon.desc', 'Imbues weapon strikes with bonus elemental damage.'),
    ],
  });
  registerCustomEffectRuntime(EXPANDED_EFFECT_KEYS.ElementalWeapon, {
    kind: 'dffElementalWeapon',
    school: SKILLS.Destruction,
    hostile: false,
    beneficial: true,
    magicOnly: false,
    resistible: false,
    reflectable: false,
    absorbable: false,
    saveScaled: false,
    stackMode: 'replace',
    onApply: ({ spell, duration, magnitude, helpers }) => {
      if (!expandedSpellsEnabled()) return;
      helpers.pushActive({
        roundsRemaining: Math.max(1, duration),
        magnitude: Math.max(2, Math.min(40, Math.round(magnitude))),
        element: spell?.element ?? 0,
      });
    },
  });
  registerStatusTip('dffElementalWeapon', (a) =>
    t('spell.dff.tip.elementalWeapon', 'Elemental Weapon ({el}): +{dmg} bonus damage on melee and bow hits.', {
      el: elLabel(a?.element ?? 0),
      dmg: Math.max(2, Math.round((a?.magnitude ?? 10) * 0.45)),
    }),
  );
  registerEndableKind('dffElementalWeapon');
  registerBeneficialEffectKey(EXPANDED_EFFECT_KEYS.ElementalWeapon);

  // 3. Stoneskin / Mage Armor (Alteration)
  registerCustomEffectCost(EXPANDED_EFFECT_KEYS.Stoneskin, {
    skill: SKILLS.Alteration,
    duration: { A: 22, B: 10, offset: 0 },
    magnitude: { A: 35, B: 24, offset: 0 },
  });
  registerCustomSpellEffect({
    key: EXPANDED_EFFECT_KEYS.Stoneskin,
    group: 'Alteration',
    getGroup: grpAlteration,
    subgroup: 'Mage Armor',
    getSubgroup: () => t('spell.dff.fx.stoneskin', 'Mage Armor'),
    supports: ['duration', 'magnitude'],
    targetMode: 'self',
    magicOnly: true,
    beneficial: true,
    isActive: expandedSpellsEnabled,
    tags: ['alteration', 'armor', 'buff'],
    descriptionLines: () => [
      t('spell.dff.fx.stoneskin', 'Mage Armor'),
      t('spell.dff.fx.stoneskin.desc', 'Hardens the skin like stone, granting Armor Rating across all body parts.'),
    ],
  });
  registerCustomEffectRuntime(EXPANDED_EFFECT_KEYS.Stoneskin, {
    kind: 'dffStoneskin',
    school: SKILLS.Alteration,
    hostile: false,
    beneficial: true,
    magicOnly: true,
    resistible: false,
    reflectable: false,
    absorbable: false,
    saveScaled: false,
    stackMode: 'renew',
    onApply: ({ target, duration, magnitude, helpers }) => {
      if (!expandedSpellsEnabled()) return;
      helpers.pushActive({
        roundsRemaining: Math.max(1, duration),
        magnitude: Math.max(3, Math.min(35, Math.round(magnitude))),
      });
      computeEntityMods(target);
    },
    onExpire: ({ target }) => computeEntityMods(target),
  });
  registerStatusTip('dffStoneskin', (a) =>
    t('spell.dff.tip.stoneskin', 'Mage Armor: +{ar} Armor Rating on all body parts.', {
      ar: Math.max(1, Math.min(10, Math.round((a?.magnitude ?? 6) / 3))),
    }),
  );
  registerEndableKind('dffStoneskin');
  registerBeneficialEffectKey(EXPANDED_EFFECT_KEYS.Stoneskin);

  // 4. Feather (Alteration)
  registerCustomEffectCost(EXPANDED_EFFECT_KEYS.Feather, {
    skill: SKILLS.Alteration,
    duration: { A: 14, B: 6, offset: 0 },
    magnitude: { A: 18, B: 10, offset: 0 },
  });
  registerCustomSpellEffect({
    key: EXPANDED_EFFECT_KEYS.Feather,
    group: 'Alteration',
    getGroup: grpAlteration,
    subgroup: 'Feather',
    getSubgroup: () => t('spell.dff.fx.feather', 'Feather'),
    supports: ['duration', 'magnitude'],
    targetMode: 'self',
    magicOnly: true,
    beneficial: true,
    isActive: expandedSpellsEnabled,
    tags: ['alteration', 'utility', 'buff'],
    descriptionLines: () => [
      t('spell.dff.fx.feather', 'Feather'),
      t('spell.dff.fx.feather.desc', 'Lightens your burden, increasing maximum carrying capacity.'),
    ],
  });
  registerCustomEffectRuntime(EXPANDED_EFFECT_KEYS.Feather, {
    kind: 'dffFeather',
    school: SKILLS.Alteration,
    hostile: false,
    beneficial: true,
    magicOnly: true,
    resistible: false,
    reflectable: false,
    absorbable: false,
    saveScaled: false,
    stackMode: 'renew',
    onApply: ({ target, duration, magnitude, helpers }) => {
      if (!expandedSpellsEnabled()) return;
      helpers.pushActive({
        roundsRemaining: Math.max(1, duration),
        magnitude: Math.max(10, Math.min(100, Math.round(magnitude))),
      });
      computeEntityMods(target);
    },
    onExpire: ({ target }) => computeEntityMods(target),
  });
  registerStatusTip('dffFeather', (a) =>
    t('spell.dff.tip.feather', 'Feather: +{pct}% carrying capacity.', {
      pct: Math.min(100, Math.round(a?.magnitude ?? 35)),
    }),
  );
  registerEndableKind('dffFeather');
  registerBeneficialEffectKey(EXPANDED_EFFECT_KEYS.Feather);

  // 5. Climate Ward / Hearth's Embrace (Alteration)
  registerCustomEffectCost(EXPANDED_EFFECT_KEYS.ClimateWard, {
    skill: SKILLS.Alteration,
    duration: { A: 12, B: 6, offset: 0 },
    magnitude: { A: 16, B: 10, offset: 0 },
  });
  registerCustomSpellEffect({
    key: EXPANDED_EFFECT_KEYS.ClimateWard,
    group: 'Alteration',
    getGroup: grpAlteration,
    subgroup: 'Climate Ward',
    getSubgroup: () => t('spell.dff.fx.climateWard', 'Climate Ward'),
    supports: ['duration', 'magnitude'],
    targetMode: 'self',
    magicOnly: true,
    beneficial: true,
    isActive: expandedSpellsEnabled,
    tags: ['alteration', 'survival', 'buff'],
    descriptionLines: () => [
      t('spell.dff.fx.climateWard', 'Climate Ward'),
      t('spell.dff.fx.climateWard.desc', 'Shields against harsh cold and heat, keeps clothes dry, and reduces fatigue drain.'),
    ],
  });
  registerCustomEffectRuntime(EXPANDED_EFFECT_KEYS.ClimateWard, {
    kind: 'dffClimateWard',
    school: SKILLS.Alteration,
    hostile: false,
    beneficial: true,
    magicOnly: true,
    resistible: false,
    reflectable: false,
    absorbable: false,
    saveScaled: false,
    stackMode: 'renew',
    onApply: ({ target, duration, magnitude, helpers }) => {
      if (!expandedSpellsEnabled()) return;
      helpers.pushActive({
        roundsRemaining: Math.max(1, duration),
        magnitude: Math.max(5, Math.min(60, Math.round(magnitude))),
      });
      computeEntityMods(target);
    },
    onExpire: ({ target }) => computeEntityMods(target),
  });
  registerStatusTip('dffClimateWard', (a) => {
    const mag = Math.max(5, Math.min(60, Math.round(a?.magnitude ?? 25)));
    return t('spell.dff.tip.climateWard', 'Climate Ward: +/-{deg} deg exposure protection, -{fat}% fatigue drain.', {
      deg: Math.min(35, Math.round(mag * 0.6)),
      fat: Math.min(40, Math.round(mag * 0.6)),
    });
  });
  registerEndableKind('dffClimateWard');
  registerBeneficialEffectKey(EXPANDED_EFFECT_KEYS.ClimateWard);

  // 6. Elemental Cloak (Thaumaturgy)
  registerCustomEffectCost(EXPANDED_EFFECT_KEYS.ElementalCloak, {
    skill: SKILLS.Thaumaturgy,
    duration: { A: 26, B: 12, offset: 0 },
    magnitude: { A: 28, B: 18, offset: 0 },
  });
  registerCustomSpellEffect({
    key: EXPANDED_EFFECT_KEYS.ElementalCloak,
    group: 'Thaumaturgy',
    getGroup: grpThaumaturgy,
    subgroup: 'Elemental Cloak',
    getSubgroup: () => t('spell.dff.fx.elementalCloak', 'Elemental Cloak'),
    supports: ['duration', 'magnitude'],
    targetMode: 'self',
    magicOnly: false,
    beneficial: true,
    isActive: expandedSpellsEnabled,
    tags: ['thaumaturgy', 'cloak', 'buff'],
    descriptionLines: () => [
      t('spell.dff.fx.elementalCloak', 'Elemental Cloak'),
      t('spell.dff.fx.elementalCloak.desc', 'Surrounds the caster with an elemental aura that grants resistance and retaliates against melee attackers.'),
    ],
  });
  registerCustomEffectRuntime(EXPANDED_EFFECT_KEYS.ElementalCloak, {
    kind: 'dffElementalCloak',
    school: SKILLS.Thaumaturgy,
    hostile: false,
    beneficial: true,
    magicOnly: false,
    resistible: false,
    reflectable: false,
    absorbable: false,
    saveScaled: false,
    stackMode: 'replace',
    onApply: ({ target, spell, duration, magnitude, helpers }) => {
      if (!expandedSpellsEnabled()) return;
      helpers.pushActive({
        roundsRemaining: Math.max(1, duration),
        magnitude: Math.max(4, Math.min(45, Math.round(magnitude))),
        element: spell?.element ?? 0,
      });
      computeEntityMods(target);
    },
    onExpire: ({ target }) => computeEntityMods(target),
  });
  registerStatusTip('dffElementalCloak', (a) => {
    const mag = Math.max(4, Math.min(45, Math.round(a?.magnitude ?? 16)));
    return t('spell.dff.tip.elementalCloak', 'Elemental Cloak ({el}): +{res}% resist and {dmg} melee retaliation.', {
      el: elLabel(a?.element ?? 0),
      res: Math.min(30, Math.round(mag * 0.6)),
      dmg: Math.max(2, Math.round(mag * 0.5)),
    });
  });
  registerEndableKind('dffElementalCloak');
  registerBeneficialEffectKey(EXPANDED_EFFECT_KEYS.ElementalCloak);

  // 7. Arcane Harvest (Mysticism)
  registerCustomEffectCost(EXPANDED_EFFECT_KEYS.ArcaneHarvest, {
    skill: SKILLS.Mysticism,
    duration: { A: 20, B: 10, offset: 0 },
    magnitude: { A: 22, B: 16, offset: 0 },
  });
  registerCustomSpellEffect({
    key: EXPANDED_EFFECT_KEYS.ArcaneHarvest,
    group: 'Mysticism',
    getGroup: grpMysticism,
    subgroup: 'Arcane Harvest',
    getSubgroup: () => t('spell.dff.fx.arcaneHarvest', 'Arcane Harvest'),
    supports: ['duration', 'magnitude'],
    targetMode: 'other',
    magicOnly: true,
    beneficial: false,
    isActive: expandedSpellsEnabled,
    tags: ['mysticism', 'magicka', 'debuff'],
    descriptionLines: () => [
      t('spell.dff.fx.arcaneHarvest', 'Arcane Harvest'),
      t('spell.dff.fx.arcaneHarvest.desc', 'Marks a foe so slaying them before the spell expires restores Magicka to the caster.'),
    ],
  });
  registerCustomEffectRuntime(EXPANDED_EFFECT_KEYS.ArcaneHarvest, {
    kind: 'dffArcaneHarvest',
    school: SKILLS.Mysticism,
    hostile: true,
    beneficial: false,
    magicOnly: true,
    resistible: true,
    reflectable: true,
    absorbable: true,
    saveScaled: false,
    stackMode: 'renew',
    onApply: ({ duration, magnitude, out, helpers }) => {
      if (!expandedSpellsEnabled()) return;
      if (!(magnitude > 0)) {
        out.saved = (out.saved ?? 0) + 1;
        return;
      }
      helpers.pushActive({
        roundsRemaining: Math.max(1, duration),
        magnitude: Math.max(5, Math.min(80, Math.round(magnitude))),
      });
    },
  });
  registerStatusTip('dffArcaneHarvest', (a) =>
    t('spell.dff.tip.arcaneHarvest', 'Arcane Harvest: slaying this target restores {mag} Magicka.', {
      mag: Math.round(a?.magnitude ?? 22),
    }),
  );

  // 8. Fortify Skill (4 non-magic disciplines in Restoration)
  const fortifyDefs = [
    {
      key: EXPANDED_EFFECT_KEYS.FortifyMartial,
      kind: 'dffFortifyMartial',
      subId: 'spell.dff.fx.fortifyMartial',
      subDefault: 'Fortify Martial',
      tipId: 'spell.dff.tip.fortifyMartial',
      tipDefault: 'Fortify Martial: +{mag} to weapon and Critical Strike skills.',
    },
    {
      key: EXPANDED_EFFECT_KEYS.FortifyStealth,
      kind: 'dffFortifyStealth',
      subId: 'spell.dff.fx.fortifyStealth',
      subDefault: 'Fortify Stealth',
      tipId: 'spell.dff.tip.fortifyStealth',
      tipDefault: 'Fortify Stealth: +{mag} to Stealth, Lockpicking, Dodging, and subterfuge.',
    },
    {
      key: EXPANDED_EFFECT_KEYS.FortifySpeech,
      kind: 'dffFortifySpeech',
      subId: 'spell.dff.fx.fortifySpeech',
      subDefault: 'Fortify Speech',
      tipId: 'spell.dff.tip.fortifySpeech',
      tipDefault: 'Fortify Speech: +{mag} to Mercantile, Etiquette, and Streetwise.',
    },
    {
      key: EXPANDED_EFFECT_KEYS.FortifyLore,
      kind: 'dffFortifyLore',
      subId: 'spell.dff.fx.fortifyLore',
      subDefault: 'Fortify Athletics',
      tipId: 'spell.dff.tip.fortifyLore',
      tipDefault: 'Fortify Athletics: +{mag} to Medical, Running, Jumping, and Swimming.',
    },
  ];
  for (const fd of fortifyDefs) {
    registerCustomEffectCost(fd.key, {
      skill: SKILLS.Restoration,
      duration: { A: 18, B: 8, offset: 0 },
      magnitude: { A: 26, B: 18, offset: 0 },
    });
    registerCustomSpellEffect({
      key: fd.key,
      group: 'Restoration',
      getGroup: grpRestoration,
      subgroup: fd.subDefault,
      getSubgroup: () => t(fd.subId, fd.subDefault),
      supports: ['duration', 'magnitude'],
      targetMode: 'self',
      magicOnly: true,
      beneficial: true,
      isActive: expandedSpellsEnabled,
      tags: ['restoration', 'skill', 'buff'],
      descriptionLines: () => [
        t(fd.subId, fd.subDefault),
        t('spell.dff.fx.fortifySkill.desc', 'Temporarily raises non-magical skills in this discipline.'),
      ],
    });
    registerCustomEffectRuntime(fd.key, {
      kind: fd.kind,
      school: SKILLS.Restoration,
      hostile: false,
      beneficial: true,
      magicOnly: true,
      resistible: false,
      reflectable: false,
      absorbable: false,
      saveScaled: false,
      stackMode: 'renew',
      onApply: ({ target, duration, magnitude, helpers }) => {
        if (!expandedSpellsEnabled()) return;
        helpers.pushActive({
          roundsRemaining: Math.max(1, duration),
          magnitude: Math.max(2, Math.min(30, Math.round(magnitude))),
        });
        computeEntityMods(target);
      },
      onExpire: ({ target }) => computeEntityMods(target),
    });
    registerStatusTip(fd.kind, (a) =>
      t(fd.tipId, fd.tipDefault, { mag: Math.min(30, Math.round(a?.magnitude ?? 10)) }),
    );
    registerEndableKind(fd.kind);
    registerBeneficialEffectKey(fd.key);
  }

  // 9. Fortify Magicka (Restoration)
  registerCustomEffectCost(EXPANDED_EFFECT_KEYS.FortifyMagicka, {
    skill: SKILLS.Restoration,
    duration: { A: 22, B: 10, offset: 0 },
    magnitude: { A: 18, B: 12, offset: 0 },
  });
  registerCustomSpellEffect({
    key: EXPANDED_EFFECT_KEYS.FortifyMagicka,
    group: 'Restoration',
    getGroup: grpRestoration,
    subgroup: 'Fortify Magicka',
    getSubgroup: () => t('spell.dff.fx.fortifyMagicka', 'Fortify Magicka'),
    supports: ['duration', 'magnitude'],
    targetMode: 'self',
    magicOnly: true,
    beneficial: true,
    isActive: expandedSpellsEnabled,
    tags: ['restoration', 'magicka', 'buff'],
    descriptionLines: () => [
      t('spell.dff.fx.fortifyMagicka', 'Fortify Magicka'),
      t('spell.dff.fx.fortifyMagicka.desc', 'Temporarily raises your maximum Magicka pool.'),
    ],
  });
  registerCustomEffectRuntime(EXPANDED_EFFECT_KEYS.FortifyMagicka, {
    kind: 'dffFortifyMagicka',
    school: SKILLS.Restoration,
    hostile: false,
    beneficial: true,
    magicOnly: true,
    resistible: false,
    reflectable: false,
    absorbable: false,
    saveScaled: false,
    stackMode: 'renew',
    onApply: ({ target, duration, magnitude, helpers }) => {
      if (!expandedSpellsEnabled()) return;
      const alreadyActive = hasActiveEffect(target, 'dffFortifyMagicka');
      const gain = Math.max(10, Math.min(200, Math.round(magnitude)));
      const pushed = helpers.pushActive({ roundsRemaining: Math.max(1, duration), magnitude: gain, bonusGranted: 0 });
      computeEntityMods(target);
      if (!alreadyActive && Number.isFinite(target?.magicka)) {
        const cap = Number.isFinite(target.maxMagicka) ? target.maxMagicka : target.magicka + gain;
        const prev = target.magicka;
        target.magicka = Math.min(cap, prev + gain);
        const bonusGranted = Math.max(0, target.magicka - prev);
        const activeEntry = pushed ?? target?.activeEffects?.find((a) => !a.ended && a.kind === 'dffFortifyMagicka');
        if (activeEntry) activeEntry.bonusGranted = bonusGranted;
      }
    },
    onExpire: ({ target, entry }) => {
      computeEntityMods(target);
      if (Number.isFinite(target?.magicka)) {
        const granted = Number(entry?.bonusGranted) || 0;
        if (granted > 0) target.magicka = Math.max(0, target.magicka - granted);
        if (Number.isFinite(target?.maxMagicka)) {
          target.magicka = Math.min(target.magicka, target.maxMagicka);
        }
      }
    },
  });
  registerStatusTip('dffFortifyMagicka', (a) =>
    t('spell.dff.tip.fortifyMagicka', 'Fortify Magicka: +{mag} maximum Magicka.', {
      mag: Math.min(200, Math.round(a?.magnitude ?? 40)),
    }),
  );
  registerEndableKind('dffFortifyMagicka');
  registerBeneficialEffectKey(EXPANDED_EFFECT_KEYS.FortifyMagicka);

  // 10. Sanctuary (Illusion)
  registerCustomEffectCost(EXPANDED_EFFECT_KEYS.Sanctuary, {
    skill: SKILLS.Illusion,
    duration: { A: 24, B: 12, offset: 0 },
    magnitude: { A: 30, B: 20, offset: 0 },
  });
  registerCustomSpellEffect({
    key: EXPANDED_EFFECT_KEYS.Sanctuary,
    group: 'Illusion',
    getGroup: grpIllusion,
    subgroup: 'Sanctuary',
    getSubgroup: () => t('spell.dff.fx.sanctuary', 'Sanctuary'),
    supports: ['duration', 'magnitude'],
    targetMode: 'self',
    magicOnly: true,
    beneficial: true,
    isActive: expandedSpellsEnabled,
    tags: ['illusion', 'defense', 'buff'],
    descriptionLines: () => [
      t('spell.dff.fx.sanctuary', 'Sanctuary'),
      t('spell.dff.fx.sanctuary.desc', 'Distorts your silhouette, reducing incoming weapon damage and raising Agility.'),
    ],
  });
  registerCustomEffectRuntime(EXPANDED_EFFECT_KEYS.Sanctuary, {
    kind: 'dffSanctuary',
    school: SKILLS.Illusion,
    hostile: false,
    beneficial: true,
    magicOnly: true,
    resistible: false,
    reflectable: false,
    absorbable: false,
    saveScaled: false,
    stackMode: 'renew',
    onApply: ({ target, duration, magnitude, helpers }) => {
      if (!expandedSpellsEnabled()) return;
      helpers.pushActive({
        roundsRemaining: Math.max(1, duration),
        magnitude: Math.max(5, Math.min(40, Math.round(magnitude))),
      });
      computeEntityMods(target);
    },
    onExpire: ({ target }) => computeEntityMods(target),
  });
  registerStatusTip('dffSanctuary', (a) => {
    const mag = Math.max(5, Math.min(40, Math.round(a?.magnitude ?? 18)));
    return t('spell.dff.tip.sanctuary', 'Sanctuary: -{pct}% physical damage taken and +{agi} Agility.', {
      pct: Math.min(35, mag),
      agi: Math.min(15, Math.round(mag * 0.4)),
    });
  });
  registerEndableKind('dffSanctuary');
  registerBeneficialEffectKey(EXPANDED_EFFECT_KEYS.Sanctuary);

  // 11. Marked for Death / Sunder Armor (Destruction)
  registerCustomEffectCost(EXPANDED_EFFECT_KEYS.MarkedForDeath, {
    skill: SKILLS.Destruction,
    duration: { A: 20, B: 10, offset: 0 },
    magnitude: { A: 26, B: 18, offset: 0 },
  });
  registerCustomSpellEffect({
    key: EXPANDED_EFFECT_KEYS.MarkedForDeath,
    group: 'Destruction',
    getGroup: grpDestruction,
    subgroup: 'Marked for Death',
    getSubgroup: () => t('spell.dff.fx.markedForDeath', 'Marked for Death'),
    supports: ['duration', 'magnitude'],
    targetMode: 'other',
    magicOnly: true,
    beneficial: false,
    isActive: expandedSpellsEnabled,
    tags: ['destruction', 'armor', 'debuff'],
    descriptionLines: () => [
      t('spell.dff.fx.markedForDeath', 'Marked for Death'),
      t('spell.dff.fx.markedForDeath.desc', 'Fractures the target armor and increases physical damage taken.'),
    ],
  });
  registerCustomEffectRuntime(EXPANDED_EFFECT_KEYS.MarkedForDeath, {
    kind: 'dffMarkedForDeath',
    school: SKILLS.Destruction,
    hostile: true,
    beneficial: false,
    magicOnly: true,
    resistible: true,
    reflectable: true,
    absorbable: true,
    saveScaled: false,
    stackMode: 'renew',
    onApply: ({ caster, target, duration, magnitude, out, helpers }) => {
      if (!expandedSpellsEnabled()) return;
      if (!(magnitude > 0)) {
        out.saved = (out.saved ?? 0) + 1;
        if (caster?.isPlayer) {
          playerDoor()?.say?.(t('spell.dff.resisted', 'Target resisted the spell.'));
        }
        return;
      }
      const effMag = Math.max(10, Math.min(45, Math.round(magnitude)));
      helpers.pushActive({
        roundsRemaining: Math.max(1, duration),
        magnitude: effMag,
      });
      computeEntityMods(target);
      if (caster?.isPlayer) {
        const pen = Math.min(10, Math.max(2, Math.round(effMag / 4)));
        playerDoor()?.say?.(
          t('spell.dff.markedForDeath.applied', 'Target Marked for Death (-{ar} armor, +{pct}% physical dmg).', {
            ar: pen,
            pct: Math.min(40, effMag),
          }),
        );
      }
    },
    onExpire: ({ target }) => computeEntityMods(target),
  });
  registerStatusTip('dffMarkedForDeath', (a) =>
    t('spell.dff.tip.markedForDeath', 'Marked for Death: reduced armor and +{pct}% physical damage taken.', {
      pct: Math.min(40, Math.round(a?.magnitude ?? 20)),
    }),
  );

  // 12. Purge / Cleanse (Restoration)
  registerCustomEffectCost(EXPANDED_EFFECT_KEYS.Purge, {
    skill: SKILLS.Restoration,
    chance: { A: 22, B: 120, offset: 0 },
  });
  registerCustomSpellEffect({
    key: EXPANDED_EFFECT_KEYS.Purge,
    group: 'Restoration',
    getGroup: grpRestoration,
    subgroup: 'Purge Afflictions',
    getSubgroup: () => t('spell.dff.fx.purge', 'Purge Afflictions'),
    supports: ['chance'],
    targetMode: 'self',
    magicOnly: true,
    beneficial: true,
    isActive: expandedSpellsEnabled,
    tags: ['restoration', 'cure'],
    descriptionLines: () => [
      t('spell.dff.fx.purge', 'Purge Afflictions'),
      t('spell.dff.fx.purge.desc', 'Cleanses poison, disease, paralysis, silence, drains, and hostile curses at once.'),
    ],
  });
  registerCustomEffectRuntime(EXPANDED_EFFECT_KEYS.Purge, {
    kind: 'dffPurge',
    school: SKILLS.Restoration,
    hostile: false,
    beneficial: true,
    magicOnly: true,
    resistible: false,
    reflectable: false,
    absorbable: false,
    saveScaled: false,
    onApply: ({ target, chanceOk, out, helpers }) => {
      if (!expandedSpellsEnabled() || !target) return;
      if (!chanceOk) {
        out.chanceFailed = (out.chanceFailed ?? 0) + 1;
        return;
      }
      cureAllOfKind(target, 'poison');
      cureDiseasesInfectionsLast(target);
      cureParalyzation(target);
      cureAllOfKind(target, 'silenced');
      cureAllOfKind(target, 'drainAttribute');
      cureAllOfKind(target, 'transferAttribute');
      cureAllOfKind(target, 'continuousDamage');
      cureAllOfKind(target, 'continuousDamageFatigue');
      cureAllOfKind(target, 'continuousDamageSpellPoints');
      cureAllOfKind(target, 'chronoSlow');
      cureAllOfKind(target, 'dffWeakness');
      cureAllOfKind(target, 'dffMarkedForDeath');
      cureAllOfKind(target, 'dffTurned');
      cureAllOfKind(target, 'dffDemoralized');
      computeEntityMods(target);
      helpers.say(t('spell.dff.purge.done', 'Your body and spirit are cleansed of afflictions.'));
    },
  });
  registerBeneficialEffectKey(EXPANDED_EFFECT_KEYS.Purge);

  // 13. Night Eye (Illusion)
  registerCustomEffectCost(EXPANDED_EFFECT_KEYS.NightEye, {
    skill: SKILLS.Illusion,
    duration: { A: 10, B: 4, offset: 0 },
  });
  registerCustomSpellEffect({
    key: EXPANDED_EFFECT_KEYS.NightEye,
    group: 'Illusion',
    getGroup: grpIllusion,
    subgroup: 'Night Eye',
    getSubgroup: () => t('spell.dff.fx.nightEye', 'Night Eye'),
    supports: ['duration'],
    targetMode: 'self',
    magicOnly: true,
    beneficial: true,
    isActive: expandedSpellsEnabled,
    tags: ['illusion', 'vision', 'buff'],
    descriptionLines: () => [
      t('spell.dff.fx.nightEye', 'Night Eye'),
      t('spell.dff.fx.nightEye.desc', 'Grants clear vision in darkness without emitting a visible light.'),
    ],
  });
  registerCustomEffectRuntime(EXPANDED_EFFECT_KEYS.NightEye, {
    kind: 'dffNightEye',
    school: SKILLS.Illusion,
    hostile: false,
    beneficial: true,
    magicOnly: true,
    resistible: false,
    reflectable: false,
    absorbable: false,
    saveScaled: false,
    stackMode: 'renew',
    onApply: ({ duration, helpers }) => {
      if (!expandedSpellsEnabled()) return;
      helpers.pushActive({ roundsRemaining: Math.max(1, duration) });
    },
  });
  registerStatusTip('dffNightEye', () =>
    t('spell.dff.tip.nightEye', 'Night Eye: enhanced sight in darkness without revealing light.'),
  );
  registerEndableKind('dffNightEye');
  registerBeneficialEffectKey(EXPANDED_EFFECT_KEYS.NightEye);

  // 14. Force Push / Telekinetic Wave (Mysticism)
  registerCustomEffectCost(EXPANDED_EFFECT_KEYS.ForcePush, {
    skill: SKILLS.Mysticism,
    magnitude: { A: 24, B: 18, offset: 0 },
  });
  registerCustomSpellEffect({
    key: EXPANDED_EFFECT_KEYS.ForcePush,
    group: 'Mysticism',
    getGroup: grpMysticism,
    subgroup: 'Force Push',
    getSubgroup: () => t('spell.dff.fx.forcePush', 'Force Push'),
    supports: ['magnitude'],
    targetMode: 'other',
    magicOnly: true,
    beneficial: false,
    isActive: expandedSpellsEnabled,
    tags: ['mysticism', 'knockback', 'stagger'],
    descriptionLines: () => [
      t('spell.dff.fx.forcePush', 'Force Push'),
      t('spell.dff.fx.forcePush.desc', 'Blasts foes back with a telekinetic shockwave, staggering them and dealing minor force damage.'),
    ],
  });
  registerCustomEffectRuntime(EXPANDED_EFFECT_KEYS.ForcePush, {
    kind: 'dffForcePush',
    school: SKILLS.Mysticism,
    hostile: true,
    beneficial: false,
    magicOnly: true,
    resistible: true,
    reflectable: true,
    absorbable: true,
    saveScaled: false,
    onApply: ({ caster, target, magnitude, out, ctx, helpers }) => {
      if (!expandedSpellsEnabled()) return;
      if (!(magnitude > 0)) {
        out.saved = (out.saved ?? 0) + 1;
        return;
      }
      const dmg = Math.max(1, Math.round(magnitude * 0.2));
      if (dmg > 0) helpers.hurtTarget(dmg);
      const ai = ctx?.foe?.ai;
      if (!ai) return;
      if (!target?.staffBoss && !target?.apotheosisAvatar) {
        const foeFeet = ai.feet;
        const origin = playerDoor()?.feet?.() ?? caster?.ai?.feet;
        let nx = 0;
        let nz = 1;
        if (isVec3(foeFeet) && isVec3(origin)) {
          const dx = foeFeet[0] - origin[0];
          const dz = foeFeet[2] - origin[2];
          const len = Math.hypot(dx, dz);
          if (len > 0.001) {
            nx = dx / len;
            nz = dz / len;
          }
        }
        ai.knockbackSpeed = Math.max(Number(ai.knockbackSpeed) || 0, Math.min(11, 4.5 + magnitude * 0.12));
        ai.knockbackDir = [nx, 0, nz];
      }
      forceStaggerFoe(ai, target, Math.min(2.2, 0.8 + magnitude * 0.025), { source: 'push' });
    },
  });

  // 15a. Turn Undead (Restoration) & 15b. Demoralize (Illusion)
  const fearDefs = [
    {
      key: EXPANDED_EFFECT_KEYS.TurnUndead,
      kind: 'dffTurned',
      school: SKILLS.Restoration,
      group: 'Restoration',
      getGroup: grpRestoration,
      subId: 'spell.dff.fx.turnUndead',
      subDefault: 'Turn Undead',
      descId: 'spell.dff.fx.turnUndead.desc',
      descDefault: 'Drives undead creatures to flee in terror.',
      tipId: 'spell.dff.tip.turnUndead',
      tipDefault: 'Turned: fleeing from holy force.',
      matches: isUndeadFoe,
    },
    {
      key: EXPANDED_EFFECT_KEYS.Demoralize,
      kind: 'dffDemoralized',
      school: SKILLS.Illusion,
      group: 'Illusion',
      getGroup: grpIllusion,
      subId: 'spell.dff.fx.demoralize',
      subDefault: 'Demoralize',
      descId: 'spell.dff.fx.demoralize.desc',
      descDefault: 'Instills panic in living foes, forcing them to flee.',
      tipId: 'spell.dff.tip.demoralize',
      tipDefault: 'Demoralized: fleeing in panic.',
      matches: isLivingFoe,
    },
  ];
  for (const fd of fearDefs) {
    registerCustomEffectCost(fd.key, {
      skill: fd.school,
      duration: { A: 20, B: 10, offset: 0 },
      chance: { A: 24, B: 100, offset: 0 },
    });
    registerCustomSpellEffect({
      key: fd.key,
      group: fd.group,
      getGroup: fd.getGroup,
      subgroup: fd.subDefault,
      getSubgroup: () => t(fd.subId, fd.subDefault),
      supports: ['duration', 'chance'],
      targetMode: 'other',
      magicOnly: true,
      beneficial: false,
      isActive: expandedSpellsEnabled,
      tags: ['fear', 'control'],
      descriptionLines: () => [t(fd.subId, fd.subDefault), t(fd.descId, fd.descDefault)],
    });
    registerCustomEffectRuntime(fd.key, {
      kind: fd.kind,
      school: fd.school,
      hostile: true,
      beneficial: false,
      magicOnly: true,
      resistible: true,
      reflectable: true,
      absorbable: true,
      saveScaled: true,
      stackMode: 'renew',
      onApply: ({ caster, target, duration, chanceOk, savePercent, out, ctx, helpers }) => {
        if (!expandedSpellsEnabled() || !fd.matches(target)) return;
        if (!chanceOk) {
          out.chanceFailed = (out.chanceFailed ?? 0) + 1;
          return;
        }
        if (savePercent <= 0) {
          out.saved = (out.saved ?? 0) + 1;
          return;
        }
        helpers.pushActive({ roundsRemaining: Math.max(1, duration) });
        const ai = ctx?.foe?.ai;
        if (typeof ai?.flee === 'function') {
          const origin = playerDoor()?.feet?.() ?? caster?.ai?.feet;
          if (isVec3(origin)) {
            ai.flee(origin, Math.max(4, Math.min(20, duration * 3)));
          }
        }
      },
    });
    registerStatusTip(fd.kind, () => t(fd.tipId, fd.tipDefault));
  }

  // 16. Arcane Surge (Thaumaturgy)
  registerCustomEffectCost(EXPANDED_EFFECT_KEYS.ArcaneSurge, {
    skill: SKILLS.Thaumaturgy,
    duration: { A: 26, B: 14, offset: 0 },
    magnitude: { A: 30, B: 20, offset: 0 },
  });
  registerCustomSpellEffect({
    key: EXPANDED_EFFECT_KEYS.ArcaneSurge,
    group: 'Thaumaturgy',
    getGroup: grpThaumaturgy,
    subgroup: 'Arcane Surge',
    getSubgroup: () => t('spell.dff.fx.arcaneSurge', 'Arcane Surge'),
    supports: ['duration', 'magnitude'],
    targetMode: 'self',
    magicOnly: true,
    beneficial: true,
    isActive: expandedSpellsEnabled,
    tags: ['thaumaturgy', 'casting', 'buff'],
    descriptionLines: () => [
      t('spell.dff.fx.arcaneSurge', 'Arcane Surge'),
      t('spell.dff.fx.arcaneSurge.desc', 'Accelerates casting speed, boosts spell power, and pierces target magic resistance.'),
    ],
  });
  registerCustomEffectRuntime(EXPANDED_EFFECT_KEYS.ArcaneSurge, {
    kind: 'dffArcaneSurge',
    school: SKILLS.Thaumaturgy,
    hostile: false,
    beneficial: true,
    magicOnly: true,
    resistible: false,
    reflectable: false,
    absorbable: false,
    saveScaled: false,
    stackMode: 'renew',
    onApply: ({ duration, magnitude, helpers }) => {
      if (!expandedSpellsEnabled()) return;
      helpers.pushActive({
        roundsRemaining: Math.max(1, duration),
        magnitude: Math.max(10, Math.min(50, Math.round(magnitude))),
      });
    },
  });
  registerStatusTip('dffArcaneSurge', (a) => {
    const mag = Math.max(10, Math.min(50, Math.round(a?.magnitude ?? 20)));
    return t('spell.dff.tip.arcaneSurge', 'Arcane Surge: +{spd}% cast speed, +{pwr}% spell power, +{prc} spell pierce.', {
      spd: Math.min(35, 10 + Math.round(mag * 0.5)),
      pwr: Math.min(25, 5 + Math.round(mag * 0.4)),
      prc: Math.min(25, 5 + Math.round(mag * 0.4)),
    });
  });
  registerEndableKind('dffArcaneSurge');
  registerBeneficialEffectKey(EXPANDED_EFFECT_KEYS.ArcaneSurge);

  for (const kind of EXPANDED_ACTIVE_KINDS) {
    registerModEffectKind(kind, expandedSpellsEnabled);
  }

  if (!_wired) {
    _wired = true;

    registerWeaponImbueGlow(() => {
      if (!expandedSpellsEnabled()) return null;
      const buff = bestEffectOfKind(playerEntity, 'dffElementalWeapon');
      if (!buff) return null;
      return IMBUE_GLOW_SPECS[buff.element] ?? IMBUE_GLOW_SPECS[0];
    });

    registerEntityFold('dffExpandedSpells', computeExpandedSpellMods);

    registerBlowTakenMod('dffExpandedSpells', (_attacker, target, _weapon, info) => {
      if (!expandedSpellsEnabled() || !target) return 1;
      let mult = 1;
      if (info?.kind === 'spell') {
        const weaknesses = liveEffectsOfKind(target, 'dffWeakness');
        for (const w of weaknesses) {
          const mag = Math.max(0, Number(w.magnitude) || 0);
          if (w.element === info.element) {
            mult *= 1 + Math.min(0.6, mag / 100);
          } else if (w.element === 4 && info.element !== 4) {
            mult *= 1 + Math.min(0.45, (mag * 0.75) / 100);
          }
        }
      } else if (info?.kind === 'melee' || info?.kind === 'arrow') {
        const sanc = bestEffectOfKind(target, 'dffSanctuary');
        if (sanc) {
          mult *= Math.max(0.65, 1 - Math.min(0.35, (Number(sanc.magnitude) || 0) / 100));
        }
        const mark = bestEffectOfKind(target, 'dffMarkedForDeath');
        if (mark) {
          mult *= 1 + Math.min(0.4, (Number(mark.magnitude) || 0) / 100);
        }
      }
      return mult;
    });

    registerWeaponBlowMod('dffExpandedSpells', (_weapon, damage, attacker, target, info) => {
      if (!expandedSpellsEnabled() || !attacker?.isPlayer || !(damage > 0)) return damage;
      const buff = bestEffectOfKind(attacker, 'dffElementalWeapon');
      if (!buff) return damage;
      let bonus = Math.max(2, Math.round((Number(buff.magnitude) || 10) * 0.45));
      if (target) {
        const weaknesses = liveEffectsOfKind(target, 'dffWeakness');
        let mult = 1;
        for (const w of weaknesses) {
          const wmag = Math.max(0, Number(w.magnitude) || 0);
          if (w.element === buff.element) {
            mult *= 1 + Math.min(0.6, wmag / 100);
          } else if (w.element === 4 && buff.element !== 4) {
            mult *= 1 + Math.min(0.45, (wmag * 0.75) / 100);
          }
        }
        if (mult > 1) bonus = Math.max(bonus + 1, Math.round(bonus * mult));
      }
      if (!info?.estimate && target) {
        try {
          const foeRec = playerDoor()?.foes?.()?.find((f) => f && !f.dead && f.entity === target);
          if (foeRec?.ai?.feet) {
            playerDoor()?.burst?.(FX_KINDS[buff.element] ?? 'fire', foeRec.ai.feet);
          }
        } catch {
          /* VFX is non-critical */
        }
      }
      return damage + bonus;
    });

    registerAttackResolutionListener('dffExpandedSpells', ({ hit, damage, attacker, target, weapon }) => {
      if (_retaliating || !expandedSpellsEnabled()) return;
      if (!hit || !(damage > 0) || !target?.isPlayer || target.peer) return;
      if (!attacker || attacker === target || attacker.isPlayer) return;
      if (attacker.dead || !((attacker.health ?? 0) > 0)) return;
      if (
        weapon?.templateIndex === WEAPONS.Short_Bow ||
        weapon?.templateIndex === WEAPONS.Long_Bow ||
        weapon?.templateIndex === WEAPONS.Arrow
      ) {
        return;
      }
      const cloak = bestEffectOfKind(target, 'dffElementalCloak');
      if (!cloak) return;
      const retDmg = Math.max(2, Math.round((Number(cloak.magnitude) || 10) * 0.5));
      _retaliating = true;
      try {
        const door = playerDoor();
        const foeRec = door?.foes?.()?.find((f) => f && !f.dead && f.entity === attacker);
        if (foeRec && typeof door?.hurtFoe === 'function') {
          door.hurtFoe(foeRec, retDmg);
          try {
            if (foeRec.ai?.feet) door.burst?.(FX_KINDS[cloak.element] ?? 'fire', foeRec.ai.feet);
          } catch {
            /* VFX is non-critical */
          }
        } else if (Number.isFinite(attacker.health)) {
          attacker.health = Math.max(0, attacker.health - retDmg);
        }
      } finally {
        _retaliating = false;
      }
    });

    registerPlayerKillListener('dffExpandedSpells', (killedEntity) => {
      if (!expandedSpellsEnabled() || !killedEntity) return;
      const harvest = bestEffectOfKind(killedEntity, 'dffArcaneHarvest');
      if (!harvest) return;
      const gain = Math.max(5, Math.round(Number(harvest.magnitude) || 20));
      const cur = Number(playerEntity?.magicka ?? 0);
      const maxMp = Number.isFinite(playerEntity?.maxMagicka) ? playerEntity.maxMagicka : cur + gain;
      const next = Math.min(maxMp, cur + gain);
      const restored = Math.max(0, Math.round(next - cur));
      if (restored > 0) {
        playerEntity.magicka = next;
        playerDoor()?.say?.(
          t('spell.dff.arcaneHarvest.gain', 'Arcane Harvest restores {n} Magicka.', { n: restored }),
        );
      }
    });

    registerCastSpeedMod('dffExpandedSpells', (entity) => {
      if (!expandedSpellsEnabled()) return 0;
      const surge = bestEffectOfKind(entity, 'dffArcaneSurge');
      if (!surge) return 0;
      const mag = Math.max(10, Math.min(50, Number(surge.magnitude) || 20));
      return Math.min(35, 10 + Math.round(mag * 0.5));
    });

    registerSpellPierceMod('dffExpandedSpells', (caster) => {
      if (!expandedSpellsEnabled()) return 0;
      const surge = bestEffectOfKind(caster, 'dffArcaneSurge');
      if (!surge) return 0;
      const mag = Math.max(10, Math.min(50, Number(surge.magnitude) || 20));
      return Math.min(25, 5 + Math.round(mag * 0.4));
    });

    registerSpellPowerMod('dffExpandedSpells', (caster) => {
      if (!expandedSpellsEnabled()) return 0;
      const surge = bestEffectOfKind(caster, 'dffArcaneSurge');
      if (!surge) return 0;
      const mag = Math.max(10, Math.min(50, Number(surge.magnitude) || 20));
      return Math.min(25, 5 + Math.round(mag * 0.4));
    });

    addPrefListener((key, val) => {
      if (key !== EXPANDED_SPELLS_PREF) return;
      if (val === false && Array.isArray(playerEntity?.activeEffects)) {
        playerEntity.activeEffects = playerEntity.activeEffects.filter(
          (a) => a && !EXPANDED_ACTIVE_KINDS.has(a.kind),
        );
        computeEntityMods(playerEntity);
        if (Number.isFinite(playerEntity.magicka) && Number.isFinite(playerEntity.maxMagicka)) {
          playerEntity.magicka = Math.min(playerEntity.magicka, playerEntity.maxMagicka);
        }
      }
    });
  }
}

registerBuiltinExpandedSpells();
