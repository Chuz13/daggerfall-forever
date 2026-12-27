// @ts-check
// Built-in opt-in Chronomancy Magic School (CSF):
// Registers `dff:chronomancy`, 6 Chronomancy effects (57..62), 8 ready-made spells,
// speed/cast-rate folds, and pure Rewind Flesh + Echo Step state helpers.
// Gated behind Options -> DFF -> Custom Skills (`dffChronomancy` pref, OFF by default).

import { t } from '../textManager.js';
import { getPref, addPrefListener } from '../uiPrefs.js';
import { registerEntityFold, computeEntityMods, EMPTY_MODS } from '../entityMods.js';
import { registerCastSpeedMod } from '../castSpeed.js';
import { registerRunSpeedMod } from '../../player/motor.js';
import { registerCustomEffectCost } from '../spellcost.js';
import { registerCustomSpellEffect } from '../spell/spellEffects.js';
import { chronoHastePower, hasActiveEffect, cureAllOfKind, maxFatigue, registerModEffectKind } from '../effects.js';
import { clearStaminaDelay } from '../../combat/combatStamina.js';
import { CHAIN_RANGE_TYPE } from '../spell/chainSpell.js';
import { playerEntity } from '../../characters/playerEntity.js';
import { registerSkill, isSkillRegistered, ensureCustomSkillEntry } from '../skills.js';

export const CHRONOMANCY_SKILL = 'dff:chronomancy';

export const CHRONO_EFFECTS = Object.freeze({
  Haste: 57,
  Slow: 58,
  Stasis: 59,
  Rewind: 60,
  Echo: 61,
  Shift: 62,
});

export const chronomancyEnabled = () => getPref('dffChronomancy') === true;

/**
 * Computed bonuses from active Temporal Haste magnitude (single-sourced for mods & HUD tooltips).
 * @param {number} haste
 */
export function chronoHasteBonuses(haste) {
  const h = Number(haste) || 0;
  if (!(h > 0)) return { speed: 0, agility: 0, runPct: 0, castPct: 0 };
  return {
    speed: Math.min(35, 10 + Math.round(h * 0.25)),
    agility: Math.min(25, 5 + Math.round(h * 0.2)),
    runPct: Math.round(Math.min(0.35, 0.15 + h * 0.002) * 100),
    castPct: Math.min(45, 15 + Math.round(h * 0.3)),
  };
}

/**
 * EntityMods fold for active Chronomancy buffs/debuffs (Haste & Slow).
 * @param {any} entity
 */
export function computeChronoMods(entity) {
  if (!entity || !chronomancyEnabled()) return EMPTY_MODS;
  const haste = chronoHastePower(entity);
  const slowed = hasActiveEffect(entity, 'chronoSlow');
  if (!(haste > 0) && !slowed) return EMPTY_MODS;
  let speed = 0;
  let agility = 0;
  if (haste > 0) {
    const b = chronoHasteBonuses(haste);
    speed += b.speed;
    agility += b.agility;
  }
  if (slowed) {
    speed -= 25;
    agility -= 20;
  }
  return speed === 0 && agility === 0 ? EMPTY_MODS : { stats: { speed, agility } };
}

/**
 * Ring buffer for Rewind Flesh: samples player HP & Fatigue every 0.5s up to 6s back.
 * Never lowers HP/Fatigue and never restores Magicka.
 */
export function createChronoRewindBuffer() {
  /** @type {{ t: number, health: number, fatigue: number }[]} */
  const samples = [];
  let lastSampleS = -Infinity;

  return {
    sample(entity, nowS) {
      if (!entity || !Number.isFinite(nowS)) return;
      if (nowS - lastSampleS < 0.5) return;
      lastSampleS = nowS;
      samples.push({
        t: nowS,
        health: Number(entity.health ?? 0),
        fatigue: Number(entity.fatigue ?? 0),
      });
      while (samples.length > 14 || (samples.length > 1 && nowS - samples[0].t > 6.5)) {
        samples.shift();
      }
    },
    /**
     * @param {any} entity
     * @param {{ nowS?: number, targetLookbackS?: number }} [opts]
     */
    rewind(entity, { nowS = 0, targetLookbackS = 5.0 } = {}) {
      if (!entity || samples.length === 0) return { restoredHp: 0, restoredFatigue: 0, cured: 0 };
      const targetT = Number(nowS) - targetLookbackS;
      let pick = samples[0];
      for (const s of samples) {
        if (s.t <= targetT) pick = s;
        else break;
      }
      const maxHp = Number(entity.maxHealth ?? entity.rawMaxHealth ?? pick.health);
      const maxFat = Number(maxFatigue(entity) || pick.fatigue);
      const curHp = Number(entity.health ?? 0);
      const curFat = Number(entity.fatigue ?? 0);
      const nextHp = Math.max(curHp, Math.min(maxHp, pick.health));
      const nextFat = Math.max(curFat, Math.min(maxFat, pick.fatigue));
      const restoredHp = Math.max(0, Math.round(nextHp - curHp));
      const restoredFatigue = Math.max(0, Math.round(nextFat - curFat));
      if (restoredHp > 0) entity.health = curHp + restoredHp;
      if (restoredFatigue > 0) {
        entity.fatigue = curFat + restoredFatigue;
        clearStaminaDelay();
      }
      let cured = 0;
      if (hasActiveEffect(entity, 'poison')) {
        cureAllOfKind(entity, 'poison');
        cured++;
      }
      if (hasActiveEffect(entity, 'paralyze')) {
        cureAllOfKind(entity, 'paralyze');
        cured++;
      }
      if (hasActiveEffect(entity, 'chronoStasis')) {
        cureAllOfKind(entity, 'chronoStasis');
        cured++;
      }
      if (restoredHp > 0 || restoredFatigue > 0 || cured > 0) {
        samples.length = 0;
        lastSampleS = -Infinity;
      }
      return { restoredHp, restoredFatigue, cured };
    },
    clear() {
      samples.length = 0;
      lastSampleS = -Infinity;
    },
  };
}

/**
 * Local temporal anchor for Echo Step: 1st cast marks a room position for 25s,
 * 2nd cast returns the caster there with 50% of lost HP recalled.
 */
export function createChronoAnchor() {
  /** @type {{ pos: number[], health: number, placedAt: number, expiresAt: number } | null} */
  let anchor = null;

  return {
    active(nowS) {
      if (!anchor) return null;
      if (Number(nowS) >= anchor.expiresAt) {
        anchor = null;
        return null;
      }
      return anchor;
    },
    place(pos, health, nowS, durationS = 25) {
      if (!pos || typeof pos.length !== 'number' || pos.length < 3) return null;
      const x = Number(pos[0]),
        y = Number(pos[1]),
        z = Number(pos[2]);
      if (!Number.isFinite(x) || !Number.isFinite(y) || !Number.isFinite(z)) return null;
      anchor = {
        pos: [x, y, z],
        health: Number(health ?? 0),
        placedAt: Number(nowS ?? 0),
        expiresAt: Number(nowS ?? 0) + durationS,
      };
      return anchor;
    },
    triggerReturn(entity, nowS) {
      const a = this.active(nowS);
      if (!a) return null;
      anchor = null;
      const curHp = Number(entity?.health ?? 0);
      const lost = Math.max(0, a.health - curHp);
      const healAmount = Math.round(lost * 0.5);
      return { pos: a.pos, healAmount };
    },
    shift(offset) {
      if (!anchor || !offset || typeof offset.length !== 'number' || offset.length < 3) return;
      anchor.pos[0] += Number(offset[0]) || 0;
      anchor.pos[1] += Number(offset[1]) || 0;
      anchor.pos[2] += Number(offset[2]) || 0;
    },
    clear() {
      anchor = null;
    },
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

function makeChronoSpell({ index, name, rangeType = 0, element = 4, icon = 15, effects }) {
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
    dffChrono: true,
    customSchool: CHRONOMANCY_SKILL,
  };
}

/**
 * 8 ready-made Chronomancy spells offered by Mages Guild & Temples when `dffChronomancy` is ON.
 */
export function builtinChronomancySpells() {
  return [
    makeChronoSpell({
      index: -2201,
      name: t('spell.dff.hasteOfAkatosh', 'Haste of Akatosh'),
      rangeType: 0,
      icon: 14,
      effects: [
        {
          type: CHRONO_EFFECTS.Haste,
          subType: 255,
          durationBase: 3,
          durationMod: 1,
          durationPerLevel: 2,
          magnitudeBaseLow: 25,
          magnitudeBaseHigh: 40,
          magnitudeLevelBase: 2,
          magnitudeLevelHigh: 3,
          magnitudePerLevel: 2,
        },
      ],
    }),
    makeChronoSpell({
      index: -2202,
      name: t('spell.dff.temporalDilation', 'Temporal Dilation'),
      rangeType: CHAIN_RANGE_TYPE,
      icon: 18,
      effects: [
        {
          type: CHRONO_EFFECTS.Slow,
          subType: 255,
          durationBase: 3,
          durationMod: 1,
          durationPerLevel: 2,
          chanceBase: 45,
          chanceMod: 3,
          chancePerLevel: 1,
        },
      ],
    }),
    makeChronoSpell({
      index: -2203,
      name: t('spell.dff.temporalStasis', 'Temporal Stasis'),
      rangeType: 2,
      icon: 20,
      effects: [
        {
          type: CHRONO_EFFECTS.Stasis,
          subType: 255,
          durationBase: 2,
          durationMod: 1,
          durationPerLevel: 3,
          chanceBase: 40,
          chanceMod: 3,
          chancePerLevel: 1,
        },
      ],
    }),
    makeChronoSpell({
      index: -2204,
      name: t('spell.dff.rewindFlesh', 'Rewind Flesh'),
      rangeType: 0,
      icon: 10,
      effects: [{ type: CHRONO_EFFECTS.Rewind, subType: 255 }],
    }),
    makeChronoSpell({
      index: -2205,
      name: t('spell.dff.entropy', 'Entropy'),
      rangeType: CHAIN_RANGE_TYPE,
      icon: 22,
      effects: [
        {
          type: 4,
          subType: 0, // Damage Health
          magnitudeBaseLow: 7,
          magnitudeBaseHigh: 15,
          magnitudeLevelBase: 2,
          magnitudeLevelHigh: 3,
          magnitudePerLevel: 1,
        },
        {
          type: 1,
          subType: 0, // Continuous Damage Health
          durationBase: 2,
          durationMod: 1,
          durationPerLevel: 3,
          magnitudeBaseLow: 3,
          magnitudeBaseHigh: 5,
          magnitudeLevelBase: 1,
          magnitudeLevelHigh: 1,
          magnitudePerLevel: 2,
        },
        {
          type: 7,
          subType: 4, // Drain Endurance
          magnitudeBaseLow: 8,
          magnitudeBaseHigh: 14,
          magnitudeLevelBase: 1,
          magnitudeLevelHigh: 2,
          magnitudePerLevel: 2,
        },
      ],
    }),
    makeChronoSpell({
      index: -2206,
      name: t('spell.dff.echoStep', 'Echo Step'),
      rangeType: 0,
      icon: 25,
      effects: [{ type: CHRONO_EFFECTS.Echo, subType: 255 }],
    }),
    makeChronoSpell({
      index: -2207,
      name: t('spell.dff.shiftTheHour', 'Shift the Hour'),
      rangeType: 0,
      icon: 27,
      effects: [{ type: CHRONO_EFFECTS.Shift, subType: 255 }],
    }),
    makeChronoSpell({
      index: -2208,
      name: t('spell.dff.chronoWard', 'Chrono Ward'),
      rangeType: 0,
      icon: 30,
      effects: [
        {
          type: 35,
          subType: 255, // Shield
          durationBase: 4,
          durationMod: 1,
          durationPerLevel: 2,
          magnitudeBaseLow: 25,
          magnitudeBaseHigh: 45,
          magnitudeLevelBase: 4,
          magnitudeLevelHigh: 6,
          magnitudePerLevel: 1,
        },
        {
          type: 21,
          subType: 255, // Spell Reflection
          durationBase: 3,
          durationMod: 1,
          durationPerLevel: 3,
          chanceBase: 35,
          chanceMod: 2,
          chancePerLevel: 1,
        },
      ],
    }),
  ];
}

let _wired = false;

/**
 * Idempotent registration of `dff:chronomancy`, its 6 effects, cost rows, and speed hooks.
 */
export function registerBuiltinChronomancy() {
  if (!isSkillRegistered(CHRONOMANCY_SKILL)) {
    registerSkill({
      id: CHRONOMANCY_SKILL,
      name: 'Chronomancy',
      getName: () => t('skill.dff.chronomancy', 'Chronomancy'),
      description: () =>
        t(
          'skill.desc.dff.chronomancy',
          'Manipulation of time itself: accelerating reflexes, dilating foes, freezing targets in stasis, rewinding wounds, and bending the hour.',
        ),
      category: 'magic',
      isMagic: true,
      primaryAttribute: 'wil',
      advancementMultiplier: 2,
      optInFlag: 'dffChronomancy',
      isActive: chronomancyEnabled,
      chargen: true,
      trainers: ['MagesGuild', 'Akatosh'],
      guildRankSkills: ['MagesGuild'],
      enchantable: true,
      lootPool: true,
      startingValue: 5,
    });
  }

  registerCustomEffectCost('57,255', {
    skill: CHRONOMANCY_SKILL,
    duration: { A: 32, B: 12, offset: 0 },
    magnitude: { A: 40, B: 30, offset: 0 },
  });
  registerCustomEffectCost('58,255', {
    skill: CHRONOMANCY_SKILL,
    duration: { A: 28, B: 16, offset: 0 },
    chance: { A: 24, B: 80, offset: 0 },
  });
  registerCustomEffectCost('59,255', {
    skill: CHRONOMANCY_SKILL,
    duration: { A: 36, B: 90, offset: 0 },
    chance: { A: 32, B: 100, offset: 0 },
  });
  registerCustomEffectCost('60,255', { skill: CHRONOMANCY_SKILL });
  registerCustomEffectCost('61,255', { skill: CHRONOMANCY_SKILL });
  registerCustomEffectCost('62,255', { skill: CHRONOMANCY_SKILL });

  registerCustomSpellEffect({
    type: CHRONO_EFFECTS.Haste,
    subType: 255,
    group: 'Chronomancy',
    subgroup: 'Temporal Haste',
    supports: ['duration', 'magnitude'],
    isActive: chronomancyEnabled,
    descriptionLines: () => [
      'Temporal Haste',
      'Accelerates the target in the stream of time,',
      'boosting movement speed, agility, and spell',
      'casting rate for the duration.',
    ],
  });
  registerCustomSpellEffect({
    type: CHRONO_EFFECTS.Slow,
    subType: 255,
    group: 'Chronomancy',
    subgroup: 'Temporal Dilation',
    supports: ['duration', 'chance'],
    isActive: chronomancyEnabled,
    descriptionLines: () => [
      'Temporal Dilation',
      'Slows a foe through time, cutting movement',
      'and attack cadence by more than half.',
    ],
  });
  registerCustomSpellEffect({
    type: CHRONO_EFFECTS.Stasis,
    subType: 255,
    group: 'Chronomancy',
    subgroup: 'Temporal Stasis',
    supports: ['duration', 'chance'],
    isActive: chronomancyEnabled,
    descriptionLines: () => [
      'Temporal Stasis',
      'Locks a creature outside the flow of time,',
      'halting all movement, blows, and spellcasts.',
    ],
  });
  registerCustomSpellEffect({
    type: CHRONO_EFFECTS.Rewind,
    subType: 255,
    group: 'Chronomancy',
    subgroup: 'Rewind Flesh',
    supports: [],
    isActive: chronomancyEnabled,
    descriptionLines: () => [
      'Rewind Flesh',
      'Restores the caster body and stamina to their',
      'state five seconds ago and purges fresh',
      'poisons and paralysis.',
    ],
  });
  registerCustomSpellEffect({
    type: CHRONO_EFFECTS.Echo,
    subType: 255,
    group: 'Chronomancy',
    subgroup: 'Echo Step',
    supports: [],
    isActive: chronomancyEnabled,
    descriptionLines: () => [
      'Echo Step',
      'First cast anchors your current spot for 25s.',
      'Second cast snaps you back to the anchor',
      'and recovers half of lost health.',
    ],
  });
  registerCustomSpellEffect({
    type: CHRONO_EFFECTS.Shift,
    subType: 255,
    group: 'Chronomancy',
    subgroup: 'Shift the Hour',
    supports: [],
    isActive: chronomancyEnabled,
    descriptionLines: () => [
      'Shift the Hour',
      'Bends local time forward by six hours offline,',
      'turning day into night or night into dawn.',
    ],
  });

  if (!_wired) {
    _wired = true;
    registerModEffectKind('chronoHaste', chronomancyEnabled);
    registerModEffectKind('chronoSlow', chronomancyEnabled);
    registerModEffectKind('chronoStasis', chronomancyEnabled);
    registerEntityFold('dff_chronomancy', computeChronoMods);
    registerCastSpeedMod('dff_chronomancy', (entity) => {
      if (!chronomancyEnabled() || !entity) return 0;
      let pct = 0;
      const haste = chronoHastePower(entity);
      if (haste > 0) pct += chronoHasteBonuses(haste).castPct;
      if (hasActiveEffect(entity, 'chronoSlow')) pct -= 30;
      return pct;
    });
    registerRunSpeedMod('dff_chronomancy', () => {
      if (!chronomancyEnabled()) return 1;
      const haste = chronoHastePower(playerEntity);
      return haste > 0 ? 1 + chronoHasteBonuses(haste).runPct / 100 : 1;
    });
    addPrefListener((key, val) => {
      if (key !== 'dffChronomancy') return;
      if (val === true) ensureCustomSkillEntry(playerEntity, CHRONOMANCY_SKILL);
      if (val === false && Array.isArray(playerEntity?.activeEffects)) {
        playerEntity.activeEffects = playerEntity.activeEffects.filter(
          (a) => a && a.kind !== 'chronoHaste' && a.kind !== 'chronoSlow' && a.kind !== 'chronoStasis',
        );
      }
      computeEntityMods(playerEntity);
    });
  }
}

registerBuiltinChronomancy();
