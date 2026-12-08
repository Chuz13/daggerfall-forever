// @ts-check
// Built-in Conjuration Magic School (CSF):
// Registers `dff:conjuration`, Bound Weapons (64,0..7), Bound Arrows + Planar Volley (65,255),
// Planar Material Scaling + Overcharge (100+), auto-equip/unsheathe, smart 1H/2H+shield
// snapshot & auto-restore on expiration, and HUD status chips.
// Gated behind Options -> DFF -> Custom Skills (`dffConjuration` pref, ON by default).

import { t } from '../textManager.js';
import { getPref, addPrefListener } from '../uiPrefs.js';
import { registerCustomEffectCost } from '../spellcost.js';
import { registerCustomSpellEffect } from '../spell/spellEffects.js';
import { planarVolleyPower, registerModEffectKind } from '../effects.js';
import { registerConjurationCombatHook } from '../../combat/formulas.js';
import { playerEntity } from '../../characters/playerEntity.js';
import {
  registerSkill,
  isSkillRegistered,
  skillValue,
  effectiveSkill,
  ensureCustomSkillEntry,
} from '../skills.js';
import { WEAPONS, WEAPON_MATERIALS } from '../../characters/weapons.js';
import { createWeapon } from '../../combat/enemyEquipment.js';
import {
  EQUIP_SLOTS,
  equipTableOf,
  equipItem,
  unequipItem,
  addEquipChangeListener,
  isBrokenItem,
} from '../equip.js';
import { addItem, isSummoned } from '../inventory.js';
import { registerSummonedExpiryListener } from '../createItem.js';
import { mintItemId } from '../item/itemIds.js';

export const CONJURATION_SKILL = 'dff:conjuration';

export const CONJURATION_EFFECTS = Object.freeze({
  Summon: 63,
  BoundWeapon: 64,
  BoundArrows: 65,
  PlanarArt: 66,
});

export const BOUND_WEAPON_SUBTYPES = Object.freeze([
  Object.freeze({ subType: 0, key: 'dagger', templateIndex: WEAPONS.Dagger, subgroup: 'Bound Dagger', defaultLabel: 'Bound Dagger', twoHanded: false, icon: 42 }),
  Object.freeze({ subType: 1, key: 'blade', templateIndex: WEAPONS.Longsword, subgroup: 'Bound Blade', defaultLabel: 'Bound Blade', twoHanded: false, icon: 43 }),
  Object.freeze({ subType: 2, key: 'katana', templateIndex: WEAPONS.Katana, subgroup: 'Bound Katana', defaultLabel: 'Bound Katana', twoHanded: false, icon: 44 }),
  Object.freeze({ subType: 3, key: 'battleaxe', templateIndex: WEAPONS.Battle_Axe, subgroup: 'Bound Battleaxe', defaultLabel: 'Bound Battleaxe', twoHanded: true, icon: 45 }),
  Object.freeze({ subType: 4, key: 'warhammer', templateIndex: WEAPONS.Warhammer, subgroup: 'Bound Warhammer', defaultLabel: 'Bound Warhammer', twoHanded: true, icon: 46 }),
  Object.freeze({ subType: 5, key: 'staff', templateIndex: WEAPONS.Staff, subgroup: 'Bound Staff', defaultLabel: 'Bound Staff', twoHanded: true, icon: 47 }),
  Object.freeze({ subType: 6, key: 'shortbow', templateIndex: WEAPONS.Short_Bow, subgroup: 'Bound Short Bow', defaultLabel: 'Bound Short Bow', twoHanded: true, icon: 48 }),
  Object.freeze({ subType: 7, key: 'bow', templateIndex: WEAPONS.Long_Bow, subgroup: 'Bound Long Bow', defaultLabel: 'Bound Bow', twoHanded: true, icon: 49 }),
]);

export const conjurationEnabled = () => getPref('dffConjuration') !== false;

/**
 * Maximum simultaneous Conjuration summons by raw skill level:
 * 0..69 -> 1, 70..99 -> 2, 100..199 -> 3, 200+ -> 4.
 * @param {number} skillVal
 * @returns {number}
 */
export function conjurationMaxSummons(skillVal) {
  const v = Math.max(0, Number(skillVal) || 0);
  if (v >= 200) return 4;
  if (v >= 100) return 3;
  if (v >= 70) return 2;
  return 1;
}

/**
 * Bound weapon material tier scaled by Conjuration skill:
 * 0..19 Silver, 20..39 Dwarven, 40..59 Mithril, 60..79 Ebony, 80+ Daedric.
 * @param {number} skillVal
 * @returns {number}
 */
export function boundWeaponMaterialForSkill(skillVal) {
  const v = Math.max(0, Number(skillVal) || 0);
  if (v < 20) return WEAPON_MATERIALS.Silver;
  if (v < 40) return WEAPON_MATERIALS.Dwarven;
  if (v < 60) return WEAPON_MATERIALS.Mithril;
  if (v < 80) return WEAPON_MATERIALS.Ebony;
  return WEAPON_MATERIALS.Daedric;
}

/**
 * Localized material name for Bound Weapon HUD/tooltip display.
 * @param {number} mat
 * @returns {string}
 */
export function boundWeaponMaterialName(mat) {
  switch (mat) {
    case WEAPON_MATERIALS.Silver: return t('material.silver', 'Silver');
    case WEAPON_MATERIALS.Dwarven: return t('material.dwarven', 'Dwarven');
    case WEAPON_MATERIALS.Mithril: return t('material.mithril', 'Mithril');
    case WEAPON_MATERIALS.Ebony: return t('material.ebony', 'Ebony');
    case WEAPON_MATERIALS.Daedric: return t('material.daedric', 'Daedric');
    default: return t('material.silver', 'Silver');
  }
}

/**
 * Planar Overcharge bonus for Bound Weapons when Conjuration exceeds 100.
 * @param {number} skillVal
 * @returns {{ hitBonus: number, dmgBonus: number }}
 */
export function boundOverchargeBonus(skillVal) {
  const v = Number(skillVal) || 0;
  if (!(v > 100)) return { hitBonus: 0, dmgBonus: 0 };
  const over = v - 100;
  return {
    hitBonus: Math.min(20, Math.round(over * 0.2)),
    dmgBonus: Math.min(12, Math.round(over * 0.12)),
  };
}

/**
 * Dynamic tooltip lines for `dff:conjuration` on the character sheet.
 * @param {number} skillVal
 * @returns {string[]}
 */
export function conjurationTooltipLines(skillVal) {
  const raw = Math.max(0, Number(skillVal) || 0);
  const eff = effectiveSkill(raw);
  const matName = boundWeaponMaterialName(boundWeaponMaterialForSkill(eff));
  const cap = conjurationMaxSummons(raw);
  const lines = [
    t('tooltip.skill.conjuration.boundTier', 'Bound Weapon tier: {material} (scales up to Daedric at 80).', {
      material: matName,
    }),
    t('tooltip.skill.conjuration.summonCap', 'Max active summons: {cap} (2 at 70, 3 at 100, 4 at 200).', {
      cap,
    }),
  ];
  const over = boundOverchargeBonus(raw);
  if (over.hitBonus > 0 || over.dmgBonus > 0) {
    lines.push(
      t('tooltip.skill.conjuration.overcharge', 'Planar Overcharge: +{hit} Hit, +{dmg} Damage with Bound Weapons.', {
        hit: over.hitBonus,
        dmg: over.dmgBonus,
      }),
    );
  }
  return lines;
}

/**
 * Ensure and return canonical Conjuration state on `entity.conjuration`.
 * @param {any} entity
 */
export function conjurationState(entity) {
  if (!entity) return null;
  const cur = entity.conjuration;
  if (cur && typeof cur === 'object' && !Array.isArray(cur)) {
    if (!('boundWeaponUid' in cur)) cur.boundWeaponUid = null;
    if (!('boundSubType' in cur)) cur.boundSubType = null;
    if (!('prevRightUid' in cur)) cur.prevRightUid = null;
    if (!('prevLeftUid' in cur)) cur.prevLeftUid = null;
    return cur;
  }
  entity.conjuration = {
    boundWeaponUid: null,
    boundSubType: null,
    prevRightUid: null,
    prevLeftUid: null,
  };
  return entity.conjuration;
}

let _equipGuard = false;

function removeBoundItemFromList(entity, item) {
  const list = entity?.items;
  if (!Array.isArray(list) || !item) return;
  const idx = list.indexOf(item);
  if (idx >= 0) list.splice(idx, 1);
}

/**
 * Conjure a Bound Weapon (`subType` 0..7) directly into the player's RightHand slot,
 * snapshotting displaced real gear for automatic restoration on expiry.
 * @param {any} entity
 * @param {number} subType
 * @param {{ nowMinutes?: number, rounds?: number, rolls?: () => number }} [opts]
 */
export function conjureBoundWeapon(entity, subType, { nowMinutes = 0, rounds = 12, rolls = Math.random } = {}) {
  if (!entity || !conjurationEnabled()) return null;
  const spec = BOUND_WEAPON_SUBTYPES[subType];
  if (!spec) return null;

  const skill = skillValue(entity, CONJURATION_SKILL);
  const mat = boundWeaponMaterialForSkill(skill);
  const dur = Math.max(1, Math.round(Number(rounds) || 1));
  const now = Math.max(0, Math.floor(Number(nowMinutes) || 0));

  entity.items = entity.items || [];
  const slots = equipTableOf(entity);
  const state = conjurationState(entity);
  const curR = slots[EQUIP_SLOTS.RightHand];

  if (curR?.boundConjured && curR.templateIndex === spec.templateIndex && curR.material === mat) {
    curR.timeForItemToDisappear = Math.max(curR.timeForItemToDisappear ?? 0, now + dur);
    if (!curR.uid) curR.uid = mintItemId();
    state.boundWeaponUid = curR.uid;
    state.boundSubType = subType;
    return { item: curR, refreshed: true, material: mat, displaced: [] };
  }

  _equipGuard = true;
  try {
    const prevR = slots[EQUIP_SLOTS.RightHand] ?? null;
    const prevL = slots[EQUIP_SLOTS.LeftHand] ?? null;

    const oldBound = prevR?.boundConjured
      ? prevR
      : entity.items.find((it) => it?.boundConjured && it.templateIndex !== WEAPONS.Arrow && it.uid === state.boundWeaponUid);

    if (oldBound) {
      unequipItem(entity, oldBound);
      removeBoundItemFromList(entity, oldBound);
    }

    const item = createWeapon(spec.templateIndex, mat, rolls);
    item.uid = mintItemId();
    item.boundConjured = true;
    item.weightInKg = 0;
    item.value = 0;
    item.glowSet = 'edge2';
    item.isIdentified = true;
    item.name = t(`item.bound.${spec.key}`, spec.defaultLabel);
    item.timeForItemToDisappear = now + dur;

    addItem(entity.items, item);
    const displaced = equipItem(entity, item, EQUIP_SLOTS.RightHand) ?? [];

    if (prevR && !prevR.boundConjured && displaced.includes(prevR) && !state.prevRightUid) {
      if (!prevR.uid) prevR.uid = mintItemId();
      state.prevRightUid = prevR.uid;
    }
    if (prevL && !prevL.boundConjured && displaced.includes(prevL) && !state.prevLeftUid) {
      if (!prevL.uid) prevL.uid = mintItemId();
      state.prevLeftUid = prevL.uid;
    }

    state.boundWeaponUid = item.uid;
    state.boundSubType = subType;
    return { item, refreshed: false, material: mat, displaced };
  } finally {
    _equipGuard = false;
  }
}

/**
 * Conjure a stack of weightless Bound Arrows directly into `entity.items`.
 * @param {any} entity
 * @param {{ nowMinutes?: number, rounds?: number, magnitude?: number, rolls?: () => number }} [opts]
 */
export function conjureBoundArrows(entity, { nowMinutes = 0, rounds = 12, magnitude = 0, rolls = Math.random } = {}) {
  if (!entity || !conjurationEnabled()) return null;
  const skill = skillValue(entity, CONJURATION_SKILL);
  const count = Math.min(99, Math.max(12, Math.round(20 + skill * 0.4 + Math.max(0, Number(magnitude) || 0))));
  const dur = Math.max(1, Math.round(Number(rounds) || 1));
  const now = Math.max(0, Math.floor(Number(nowMinutes) || 0));

  const item = createWeapon(WEAPONS.Arrow, 0, rolls);
  item.uid = mintItemId();
  item.stackCount = count;
  item.boundConjured = true;
  item.weightInKg = 0;
  item.value = 0;
  item.isIdentified = true;
  item.name = t('item.bound.arrows', 'Bound Arrows');
  item.timeForItemToDisappear = now + dur;

  addItem((entity.items ??= []), item);
  return { item, count };
}

/**
 * Restore real weapons/shields displaced by a Bound Weapon when it expires or is dismissed.
 * @param {any} entity
 * @returns {{ restored: any[] }}
 */
export function restoreBoundSnapshot(entity) {
  const state = entity?.conjuration;
  if (!state) return { restored: [] };

  const rUid = state.prevRightUid;
  const lUid = state.prevLeftUid;
  state.boundWeaponUid = null;
  state.boundSubType = null;
  state.prevRightUid = null;
  state.prevLeftUid = null;

  if (!rUid && !lUid) return { restored: [] };

  const slots = equipTableOf(entity);
  const list = entity.items ?? [];
  const restored = [];

  _equipGuard = true;
  try {
    if (rUid && !slots[EQUIP_SLOTS.RightHand]) {
      const it = list.find((x) => x?.uid === rUid && !isSummoned(x) && !isBrokenItem(x));
      if (it && equipItem(entity, it, EQUIP_SLOTS.RightHand) !== null) restored.push(it);
    }
    if (lUid && !slots[EQUIP_SLOTS.LeftHand]) {
      const it = list.find((x) => x?.uid === lUid && !isSummoned(x) && !isBrokenItem(x));
      if (it && equipItem(entity, it, EQUIP_SLOTS.LeftHand) !== null) restored.push(it);
    }
  } finally {
    _equipGuard = false;
  }

  return { restored };
}

/**
 * Dismiss any active Bound Weapon, optionally restoring the snapshotted gear.
 * @param {any} entity
 * @param {{ restore?: boolean }} [opts]
 */
export function dismissBoundWeapon(entity, { restore = true } = {}) {
  if (!entity) return { removed: false, restored: [] };
  const state = conjurationState(entity);
  const slots = equipTableOf(entity);
  const list = entity.items ?? [];
  const active = slots[EQUIP_SLOTS.RightHand]?.boundConjured
    ? slots[EQUIP_SLOTS.RightHand]
    : list.find((it) => it?.boundConjured && it.templateIndex !== WEAPONS.Arrow && it.uid === state?.boundWeaponUid);

  let removed = false;
  _equipGuard = true;
  try {
    if (active) {
      unequipItem(entity, active);
      removeBoundItemFromList(entity, active);
      removed = true;
    }
  } finally {
    _equipGuard = false;
  }

  if (restore) {
    const res = restoreBoundSnapshot(entity);
    return { removed, restored: res.restored };
  }
  if (state) {
    state.boundWeaponUid = null;
    state.boundSubType = null;
    state.prevRightUid = null;
    state.prevLeftUid = null;
  }
  return { removed, restored: [] };
}

/**
 * Status HUD chips for active Bound Weapon and Bound Arrows.
 * @param {any} entity
 * @param {number} [nowMinutes]
 */
export function conjurationHudChips(entity, nowMinutes = 0) {
  if (!entity?.isPlayer || entity.peer || !conjurationEnabled()) return [];
  const now = Math.max(0, Math.floor(Number(nowMinutes) || 0));
  const meta = t('conjuration.hud.meta', 'Conjuration');
  const chips = [];

  const slots = equipTableOf(entity);
  const right = slots[EQUIP_SLOTS.RightHand];
  if (right?.boundConjured && right.templateIndex !== WEAPONS.Arrow) {
    const rem = Math.max(0, (right.timeForItemToDisappear ?? now) - now);
    const matName = boundWeaponMaterialName(right.material);
    const foot = `${rem}m`;
    chips.push({
      key: 'mod:conjuration:weapon',
      kind: 'buff',
      glyph: 'arcane',
      name: right.name || t('item.bound.blade', 'Bound Blade'),
      foot,
      blink: rem <= 1,
      meta,
      lines: [
        t('conjuration.hud.weaponDesc', '{material} planar weapon (weightless, unbreakable).', { material: matName }),
      ],
      tipFoot: t('conjuration.hud.remaining', '{t} remaining', { t: foot }),
    });
  }

  let arrowCount = 0;
  let maxArrowRem = 0;
  for (const it of entity.items ?? []) {
    if (it?.boundConjured && it.templateIndex === WEAPONS.Arrow) {
      arrowCount += Math.max(0, it.stackCount ?? 1);
      const rem = Math.max(0, (it.timeForItemToDisappear ?? now) - now);
      if (rem > maxArrowRem) maxArrowRem = rem;
    }
  }
  if (arrowCount > 0) {
    const foot = `×${arrowCount}`;
    chips.push({
      key: 'mod:conjuration:arrows',
      kind: 'buff',
      glyph: 'arcane',
      name: t('conjuration.hud.arrows', 'Bound Arrows'),
      foot,
      blink: maxArrowRem <= 1,
      meta,
      lines: [
        t('conjuration.hud.arrowsDesc', '{count} weightless planar arrows ready in quiver.', { count: arrowCount }),
      ],
      tipFoot: t('conjuration.hud.remaining', '{t} remaining', { t: `${maxArrowRem}m` }),
    });
  }

  return chips;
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

function makeConjurationSpell({ index, name, rangeType = 0, element = 4, icon = 43, effects }) {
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
    dffConjuration: true,
    customSchool: CONJURATION_SKILL,
  };
}

/**
 * Ready-made Conjuration spells offered by Mages Guild & Temples when `dffConjuration` is ON.
 */
export function builtinConjurationSpells() {
  return [
    makeConjurationSpell({
      index: -2301,
      name: t('spell.dff.boundDagger', 'Bound Dagger'),
      icon: 42,
      effects: [
        {
          type: CONJURATION_EFFECTS.BoundWeapon,
          subType: 0,
          durationBase: 8,
          durationMod: 2,
          durationPerLevel: 2,
        },
      ],
    }),
    makeConjurationSpell({
      index: -2302,
      name: t('spell.dff.boundBlade', 'Bound Blade'),
      icon: 43,
      effects: [
        {
          type: CONJURATION_EFFECTS.BoundWeapon,
          subType: 1,
          durationBase: 8,
          durationMod: 2,
          durationPerLevel: 2,
        },
      ],
    }),
    makeConjurationSpell({
      index: -2303,
      name: t('spell.dff.boundBattleaxe', 'Bound Battleaxe'),
      icon: 45,
      effects: [
        {
          type: CONJURATION_EFFECTS.BoundWeapon,
          subType: 3,
          durationBase: 8,
          durationMod: 2,
          durationPerLevel: 2,
        },
      ],
    }),
    makeConjurationSpell({
      index: -2304,
      name: t('spell.dff.boundBow', 'Bound Bow'),
      icon: 49,
      effects: [
        {
          type: CONJURATION_EFFECTS.BoundWeapon,
          subType: 7,
          durationBase: 10,
          durationMod: 2,
          durationPerLevel: 2,
        },
        {
          type: CONJURATION_EFFECTS.BoundArrows,
          subType: 255,
          durationBase: 10,
          durationMod: 2,
          durationPerLevel: 2,
          magnitudeBaseLow: 8,
          magnitudeBaseHigh: 12,
          magnitudeLevelBase: 1,
          magnitudeLevelHigh: 2,
          magnitudePerLevel: 2,
        },
      ],
    }),
    makeConjurationSpell({
      index: -2305,
      name: t('spell.dff.boundQuiver', 'Bound Quiver'),
      icon: 48,
      effects: [
        {
          type: CONJURATION_EFFECTS.BoundArrows,
          subType: 255,
          durationBase: 10,
          durationMod: 2,
          durationPerLevel: 2,
          magnitudeBaseLow: 12,
          magnitudeBaseHigh: 18,
          magnitudeLevelBase: 2,
          magnitudeLevelHigh: 3,
          magnitudePerLevel: 2,
        },
      ],
    }),
  ];
}

let _wired = false;

/**
 * Idempotent registration of `dff:conjuration`, Bound Weapon / Bound Arrows Spellmaker effects,
 * cost rows, combat scaling hooks, expiry restore listener, and manual equip dissipation.
 */
export function registerBuiltinConjuration() {
  if (!isSkillRegistered(CONJURATION_SKILL)) {
    registerSkill({
      id: CONJURATION_SKILL,
      name: 'Conjuration',
      getName: () => t('skill.dff.conjuration', 'Conjuration'),
      description: () =>
        t(
          'skill.desc.dff.conjuration',
          'Calling planar arms and Oblivion allies: conjures weightless scaling Bound Weapons, Bound Arrows, and Daedric or Atronach companions.',
        ),
      getTooltipLines: conjurationTooltipLines,
      category: 'magic',
      isMagic: true,
      primaryAttribute: 'int',
      advancementMultiplier: 2,
      optInFlag: 'dffConjuration',
      isActive: conjurationEnabled,
      chargen: true,
      trainers: ['MagesGuild', 'Julianos'],
      guildRankSkills: ['MagesGuild'],
      enchantable: true,
      lootPool: true,
      startingValue: 5,
    });
  }

  for (const spec of BOUND_WEAPON_SUBTYPES) {
    const key = `${CONJURATION_EFFECTS.BoundWeapon},${spec.subType}`;
    registerCustomEffectCost(key, {
      skill: CONJURATION_SKILL,
      duration: { A: spec.twoHanded ? 36 : 28, B: spec.twoHanded ? 16 : 12, offset: 0 },
    });
    registerCustomSpellEffect({
      type: CONJURATION_EFFECTS.BoundWeapon,
      subType: spec.subType,
      group: 'Conjuration',
      subgroup: spec.subgroup,
      supports: ['duration'],
      targetMode: 'self',
      magicOnly: true,
      isActive: conjurationEnabled,
      descriptionLines: () => [
        spec.subgroup,
        'Conjures a weightless, unbreakable planar weapon',
        'directly into your hand, scaling from Silver to',
        'Daedric with Conjuration.',
      ],
    });
  }

  registerCustomEffectCost(`${CONJURATION_EFFECTS.BoundArrows},255`, {
    skill: CONJURATION_SKILL,
    duration: { A: 24, B: 10, offset: 0 },
    magnitude: { A: 20, B: 14, offset: 0 },
  });
  registerCustomSpellEffect({
    type: CONJURATION_EFFECTS.BoundArrows,
    subType: 255,
    group: 'Conjuration',
    subgroup: 'Bound Arrows',
    supports: ['duration', 'magnitude'],
    targetMode: 'self',
    magicOnly: true,
    isActive: conjurationEnabled,
    descriptionLines: () => [
      'Bound Arrows',
      'Conjures weightless planar arrows and empowers',
      'bow shots with Planar Volley magic damage.',
    ],
  });

  if (!_wired) {
    _wired = true;
    registerModEffectKind('planarVolley', conjurationEnabled);

    registerConjurationCombatHook((attacker, weapon) => {
      if (!conjurationEnabled() || !attacker?.isPlayer) return null;
      const isBoundWep = Boolean(weapon?.boundConjured);
      const isBow = weapon?.templateIndex === WEAPONS.Short_Bow || weapon?.templateIndex === WEAPONS.Long_Bow;
      const volley = isBow ? planarVolleyPower(attacker) : 0;
      if (!isBoundWep && !(volley > 0)) return null;
      const over = isBoundWep ? boundOverchargeBonus(skillValue(attacker, CONJURATION_SKILL)) : { hitBonus: 0, dmgBonus: 0 };
      const volleyDmg = volley > 0 ? Math.max(2, Math.round(volley * 0.25)) : 0;
      return {
        hitBonus: over.hitBonus,
        dmgBonus: over.dmgBonus + volleyDmg,
        bypassMaterialImmunity: volley > 0,
      };
    });

    registerSummonedExpiryListener('dff:conjuration', (entity, doomed) => {
      if (!entity || !Array.isArray(doomed)) return;
      if (doomed.some((it) => it?.boundConjured && it.templateIndex !== WEAPONS.Arrow)) {
        restoreBoundSnapshot(entity);
      }
    });

    addEquipChangeListener((entity) => {
      if (_equipGuard || !entity) return;
      const state = entity?.conjuration;
      if (!state?.boundWeaponUid) return;
      const slots = equipTableOf(entity);
      if (slots[EQUIP_SLOTS.RightHand]?.uid === state.boundWeaponUid) return;

      const orphaned = (entity.items ?? []).find(
        (it) => it?.boundConjured && it.templateIndex !== WEAPONS.Arrow && it.uid === state.boundWeaponUid,
      );
      if (orphaned?._expiring) return;
      if (orphaned) {
        removeBoundItemFromList(entity, orphaned);
      }
      state.boundWeaponUid = null;
      state.boundSubType = null;
      state.prevRightUid = null;
      state.prevLeftUid = null;
    });

    addPrefListener((key, val) => {
      if (key !== 'dffConjuration') return;
      if (val !== false) {
        ensureCustomSkillEntry(playerEntity, CONJURATION_SKILL);
      } else {
        if (Array.isArray(playerEntity?.activeEffects)) {
          playerEntity.activeEffects = playerEntity.activeEffects.filter((a) => a && a.kind !== 'planarVolley');
        }
        dismissBoundWeapon(playerEntity, { restore: true });
      }
    });
  }
}

registerBuiltinConjuration();
