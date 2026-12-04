// @ts-check
// ═══════════════════════════════════════════════════════════════════
// ELDER SCROLLS RELICS — WAVE 1 RUNTIME HOOKS (Daggerfall Forever)
//
// Registers the 8 item-use handlers (590..597) and 12 gear/pack powers
// on entityMods, loot/combat formulas, strike listeners, and absorption.
// Save/template/art/drop state lives in esRelicsStore.js so lightweight
// readers never pull survival/combat/mysticism into ESM initialization.
// ═══════════════════════════════════════════════════════════════════

import { registerItemUseHandler } from '../item/itemTemplates.js';
import { addItem, goldStack, registerTakeListener } from '../inventory.js';
import { equipTableOf, EQUIP_SLOTS } from '../equip.js';
import { registerEntityFold, registerWeaponDamageMod, registerWeaponBlowMod, computeEntityMods, newMods } from '../entityMods.js';
import { registerPlayerStrikeListener } from '../../combat/formulas.js';
import { registerAbsorptionChance } from '../absorption.js';
import { cureAllPoisons, cureDiseasesInfectionsLast } from '../effects.js';
import { savingChance, elementalResistanceChance, EFFECT_FLAGS } from '../spellcast.js';
import { survivalOf } from '../survival/needs.js';
import { fillEmptyTrap } from '../mysticism.js';
import { ENEMY_BASICS } from '../../characters/enemy/enemyBasics.js';
import { SKILLS } from '../skills.js';
import { t } from '../textManager.js';
import {
  ES_RELIC_RECORDS,
  ES_RELIC_BY_ID,
  DAEDRIC_RELIQUARY_IDS,
  DAEDRIC_RELIQUARY_EMBERS,
  DAEDRIC_RELIQUARY_STARGLASS,
  DAY_MINUTES,
  ORGNUM_TOTAL_CAP,
  PHIAL_MODES,
  _esRelicsState,
  currentEsRelicMinute,
  setEsRelicClock,
  isEsRelic,
  esRelicRecordOf,
  mintEsRelic,
  noteEsRelicFind,
  esRelicFoundIds,
  esRelicStatus,
  resetEsRelicCooldowns,
  esRelicCardLines,
  esRelicDisplayName,
  rollEsRelicForContext,
  runDaedricReliquaryExchange,
} from './esRelicsStore.js';

export {
  ES_RELIC_RECORDS,
  ES_RELIC_BY_ID,
  DAEDRIC_RELIQUARY_IDS,
  DAEDRIC_RELIQUARY_EMBERS,
  DAEDRIC_RELIQUARY_STARGLASS,
  setEsRelicClock,
  isEsRelic,
  esRelicRecordOf,
  mintEsRelic,
  noteEsRelicFind,
  esRelicFoundIds,
  esRelicStatus,
  resetEsRelicCooldowns,
  esRelicCardLines,
  esRelicDisplayName,
  rollEsRelicForContext,
  runDaedricReliquaryExchange,
};

const PHIAL_MODE_LABELS = Object.freeze({
  heal: 'Mending',
  magicka: 'Sorcery',
  fury: 'Fury',
  ward: 'Warding',
});

const targetItemName = (it) => (it?.esArtifact ? esRelicDisplayName(it) : it?.name ?? 'Item');

const STAT_KEYS = Object.freeze([
  'strength',
  'intelligence',
  'willpower',
  'agility',
  'endurance',
  'personality',
  'speed',
  'luck',
]);

// ── Helpers ─────────────────────────────────────────────────────────
function itemByEsId(entity, id) {
  const items = entity?.items;
  if (!Array.isArray(items)) return null;
  return items.find((it) => it?.esArtifact === id) ?? null;
}

function wornEsRelicIds(entity) {
  const slots = equipTableOf(entity);
  if (!slots) return new Set();
  const out = new Set();
  for (const it of Object.values(slots)) {
    if (it && typeof it.esArtifact === 'string' && ES_RELIC_BY_ID.has(it.esArtifact)) {
      out.add(it.esArtifact);
    }
  }
  return out;
}

function heldWeaponEsId(entity) {
  const slots = equipTableOf(entity);
  if (!slots) return null;
  for (const key of [EQUIP_SLOTS.RightHand, EQUIP_SLOTS.LeftHand]) {
    const it = slots[key];
    if (it && typeof it.esArtifact === 'string' && ES_RELIC_BY_ID.has(it.esArtifact)) {
      return it.esArtifact;
    }
  }
  return null;
}

function nowOf(_entity, nowMinute) {
  return currentEsRelicMinute(nowMinute);
}

function cdLeft(key, now) {
  return Math.max(0, (_esRelicsState().cooldowns[key] ?? 0) - now);
}

function formatCdText(mins) {
  const h = Math.floor(mins / 60);
  const m = mins % 60;
  return h > 0 ? `${h}h ${m}m` : `${m}m`;
}

function removeFromCollection(collection, item) {
  if (!Array.isArray(collection)) return;
  const idx = collection.indexOf(item);
  if (idx >= 0) collection.splice(idx, 1);
}

function repairableItems(entity) {
  const items = Array.isArray(entity?.items) ? entity.items : [];
  return items.filter(
    (it) =>
      it &&
      Number.isFinite(it.maxCondition) &&
      it.maxCondition > 0 &&
      Number.isFinite(it.currentCondition) &&
      it.currentCondition < it.maxCondition,
  );
}

// ── 8 Utility Handlers (590..597) ───────────────────────────────────
// 590: King Orgnum's Coffer
registerItemUseHandler(590, (_item, collection, /** @type {any} */ opts = {}) => {
  const { entity, rolls = Math.random, nowMinute } = opts;
  const state = _esRelicsState();
  const now = nowOf(entity, nowMinute);
  if (state.orgnumTotal >= ORGNUM_TOTAL_CAP) {
    return { kind: 'text', refused: true, text: t('esrelic.orgnum.exhausted', "King Orgnum's Coffer has yielded all its promised gold.") };
  }
  const rem = cdLeft('orgnum', now);
  if (rem > 0) {
    return { kind: 'text', refused: true, text: t('esrelic.cooldown', 'This relic must recharge ({t} remaining).', { t: formatCdText(rem) }) };
  }
  const raw = 100 + Math.floor(rolls() * 301);
  const amount = Math.min(raw, ORGNUM_TOTAL_CAP - state.orgnumTotal);
  state.orgnumTotal += amount;
  state.cooldowns.orgnum = now + DAY_MINUTES;
  const targetBag = Array.isArray(entity?.items) ? entity.items : collection;
  if (Array.isArray(targetBag)) addItem(targetBag, goldStack(amount));
  return {
    kind: 'text',
    text: t('esrelic.orgnum.used', "King Orgnum's Coffer produces {n} gold pieces.", { n: amount }),
  };
});

// 591: Bittercup
registerItemUseHandler(591, (item, collection, /** @type {any} */ opts = {}) => {
  const { entity } = opts;
  if (!entity?.stats) return null;
  let highKey = STAT_KEYS[0];
  let lowKey = STAT_KEYS[0];
  for (const k of STAT_KEYS) {
    const v = Number(entity.stats[k] ?? 50);
    if (v > Number(entity.stats[highKey] ?? 50)) highKey = k;
    if (v < Number(entity.stats[lowKey] ?? 50)) lowKey = k;
  }
  const prevHigh = Number(entity.stats[highKey] ?? 50);
  const nextHigh = prevHigh + 20;
  const overflow = Math.max(0, nextHigh - 100);
  entity.stats[highKey] = Math.min(100, nextHigh);
  if (overflow > 0) {
    _esRelicsState().bittercupBonus = { stat: highKey, overflow };
  }
  entity.stats[lowKey] = Math.max(10, Number(entity.stats[lowKey] ?? 50) - 20);
  removeFromCollection(collection, item);
  if (entity.items && entity.items !== collection) removeFromCollection(entity.items, item);
  computeEntityMods(entity);
  return {
    kind: 'text',
    text: t('esrelic.bittercup.used', 'You drink from the Bittercup. {hi} rises by 20, while {lo} falls by 20.', {
      hi: t(`levelup.attr.${highKey}`, highKey),
      lo: t(`levelup.attr.${lowKey}`, lowKey),
    }),
  };
});

// 592: The White Phial
registerItemUseHandler(592, (item, _collection, /** @type {any} */ opts = {}) => {
  const { entity, nowMinute, target, chooseTarget } = opts;
  const state = _esRelicsState();
  const now = nowOf(entity, nowMinute);
  const rem = cdLeft('phial', now);
  if (rem > 0) {
    return { kind: 'text', refused: true, text: t('esrelic.cooldown', 'This relic must recharge ({t} remaining).', { t: formatCdText(rem) }) };
  }
  if (chooseTarget && !target) {
    return {
      kind: 'chooseTarget',
      item,
      targets: [...PHIAL_MODES],
      title: t('esrelic.phial.title', 'Choose The White Phial Draught'),
      labels: [
        t('esrelic.phial.heal', 'Draught of Mending (Full Health)'),
        t('esrelic.phial.magicka', 'Draught of Sorcery (Full Magicka)'),
        t('esrelic.phial.fury', 'Draught of Fury (+25% Weapon Damage, 10m)'),
        t('esrelic.phial.ward', 'Draught of Warding (+25% Magic Resist, 10m)'),
      ],
    };
  }
  const mode = PHIAL_MODES.includes(target) ? target : state.phialMode;
  state.phialMode = mode;
  state.cooldowns.phial = now + DAY_MINUTES;
  if (mode === 'heal') {
    entity.health = entity.maxHealth ?? entity.health;
  } else if (mode === 'magicka') {
    entity.magicka = entity.maxMagicka ?? entity.magicka;
  } else if (mode === 'fury') {
    entity.fatigue = entity.maxFatigue ?? entity.fatigue;
    state.buffs.phialFuryUntil = now + 10;
  } else if (mode === 'ward') {
    state.buffs.phialWardUntil = now + 10;
    computeEntityMods(entity);
  }
  return {
    kind: 'text',
    text: t('esrelic.phial.used', 'You drink from The White Phial ({mode}).', {
      mode: t(`esrelic.phial.mode.${mode}`, PHIAL_MODE_LABELS[mode] ?? mode),
    }),
  };
});

// 593: Everflow Ewer
registerItemUseHandler(593, (_item, _collection, /** @type {any} */ opts = {}) => {
  const { entity, nowMinute } = opts;
  const now = nowOf(entity, nowMinute);
  const s = survivalOf(entity, now);
  s.thirst = 0;
  s.exposure = 0;
  if (Number.isFinite(entity.maxFatigue)) {
    entity.fatigue = Math.min(entity.maxFatigue, (entity.fatigue ?? 0) + 20);
  }
  return {
    kind: 'text',
    text: t('esrelic.ewer.used', 'The Everflow Ewer quenches your thirst and cools the heat.'),
  };
});

// 594: Lamp of the Satakalaam
registerItemUseHandler(594, (_item, _collection, /** @type {any} */ opts = {}) => {
  const { entity, nowMinute } = opts;
  const state = _esRelicsState();
  const now = nowOf(entity, nowMinute);
  const rem = cdLeft('lamp', now);
  if (rem > 0) {
    return { kind: 'text', refused: true, text: t('esrelic.cooldown', 'This relic must recharge ({t} remaining).', { t: formatCdText(rem) }) };
  }
  state.cooldowns.lamp = now + 360;
  state.buffs.lampUntil = now + 180;
  cureAllPoisons(entity);
  cureDiseasesInfectionsLast(entity);
  computeEntityMods(entity);
  return {
    kind: 'text',
    text: t('esrelic.lamp.used', 'The Lamp of the Satakalaam cleanses afflictions and sharpens your mystic sight.'),
  };
});

// 595: Flask of Lillandril
registerItemUseHandler(595, (_item, _collection, /** @type {any} */ opts = {}) => {
  const { entity, nowMinute } = opts;
  const state = _esRelicsState();
  const now = nowOf(entity, nowMinute);
  const rem = cdLeft('lillandril', now);
  if (rem > 0) {
    return { kind: 'text', refused: true, text: t('esrelic.cooldown', 'This relic must recharge ({t} remaining).', { t: formatCdText(rem) }) };
  }
  state.cooldowns.lillandril = now + 720;
  state.buffs.lillandrilUntil = now + 20;
  computeEntityMods(entity);
  return {
    kind: 'text',
    text: t('esrelic.lillandril.used', 'The Flask of Lillandril surrounds you with a spell-drinking ward.'),
  };
});

// 596: Zenithar's Blessed Awl
registerItemUseHandler(596, (item, _collection, /** @type {any} */ opts = {}) => {
  const { entity, nowMinute, target, chooseTarget } = opts;
  const state = _esRelicsState();
  const now = nowOf(entity, nowMinute);
  const rem = cdLeft('awl', now);
  if (rem > 0) {
    return { kind: 'text', refused: true, text: t('esrelic.cooldown', 'This relic must recharge ({t} remaining).', { t: formatCdText(rem) }) };
  }
  const targets = repairableItems(entity);
  if (!targets.length) {
    return { kind: 'text', refused: true, text: t('esrelic.repair.none', 'None of your items need repair.') };
  }
  if (chooseTarget && !target) {
    return {
      kind: 'chooseTarget',
      item,
      targets,
      title: t('esrelic.awl.title', "Repair Item with Zenithar's Blessed Awl"),
      labels: targets.map((it) => `${targetItemName(it)} (${Math.round((it.currentCondition / it.maxCondition) * 100)}%)`),
    };
  }
  const chosen = target && targets.includes(target)
    ? target
    : targets.slice().sort((a, b) => a.currentCondition / a.maxCondition - b.currentCondition / b.maxCondition)[0];
  chosen.currentCondition = Math.min(chosen.maxCondition, chosen.currentCondition + Math.ceil(chosen.maxCondition * 0.5));
  state.cooldowns.awl = now + DAY_MINUTES;
  return {
    kind: 'text',
    text: t('esrelic.awl.used', "Zenithar's Blessed Awl restores {name}.", { name: targetItemName(chosen) }),
  };
});

// 597: Coffer of Restoration
registerItemUseHandler(597, (item, collection, /** @type {any} */ opts = {}) => {
  const { entity, target, chooseTarget } = opts;
  const targets = repairableItems(entity);
  if (!targets.length) {
    return { kind: 'text', refused: true, text: t('esrelic.repair.none', 'None of your items need repair.') };
  }
  if (chooseTarget && !target) {
    return {
      kind: 'chooseTarget',
      item,
      targets,
      title: t('esrelic.coffer.title', 'Restore Item to 100% (Consumes Coffer)'),
      labels: targets.map((it) => `${targetItemName(it)} (${Math.round((it.currentCondition / it.maxCondition) * 100)}%)`),
    };
  }
  if (!target || !targets.includes(target)) {
    return { kind: 'text', refused: true, text: t('esrelic.coffer.pickInBag', 'Open your inventory to choose an item for the Coffer of Restoration.') };
  }
  target.currentCondition = target.maxCondition;
  removeFromCollection(collection, item);
  if (entity.items && entity.items !== collection) removeFromCollection(entity.items, item);
  return {
    kind: 'text',
    text: t('esrelic.coffer.used', 'The Coffer of Restoration completely mends {name} and vanishes.', { name: targetItemName(target) }),
  };
});

// ── 12 Gear & Pack Powers on Existing Registries ───────────────────
registerEntityFold('esRelicsWave1', (entity) => {
  /** @type {any} */
  const mods = newMods();
  if (!entity?.isPlayer || entity.peer) return mods;
  const worn = wornEsRelicIds(entity);
  const state = _esRelicsState();
  const now = nowOf(entity);

  if (worn.has('dragonbone-cuirass')) {
    mods.resist.fire = (mods.resist.fire ?? 0) + 100;
    mods.heatDegrees += 15;
  }
  if (worn.has('saviors-hide')) {
    mods.resist.magic = (mods.resist.magic ?? 0) + 40;
    mods.resist.poison = (mods.resist.poison ?? 0) + 50;
    mods.warmth += 15;
  }
  if (worn.has('ring-of-phynaster')) {
    mods.resist.magic = (mods.resist.magic ?? 0) + 25;
    mods.resist.poison = (mods.resist.poison ?? 0) + 25;
    mods.resist.shock = (mods.resist.shock ?? 0) + 25;
  }
  if (worn.has('ice-blade-of-the-monarch')) {
    mods.resist.frost = (mods.resist.frost ?? 0) + 35;
  }
  if (worn.has('staff-of-hasedoki')) {
    mods.resist.magic = (mods.resist.magic ?? 0) + 35;
  }
  if (worn.has('eleidons-ward')) {
    for (let i = 0; i < mods.armorParts.length; i++) mods.armorParts[i] += 3;
  }
  if (worn.has('boots-of-blinding-speed')) {
    mods.stats.speed = (mods.stats.speed ?? 0) + 60;
    mods.statMax.speed = (mods.statMax.speed ?? 0) + 60;
  }
  if (itemByEsId(entity, 'zenithars-blessed-awl')) {
    mods.skills[SKILLS.Mercantile] = (mods.skills[SKILLS.Mercantile] ?? 0) + 10;
  }
  if ((state.buffs.phialWardUntil ?? 0) > now) {
    mods.resist.magic = (mods.resist.magic ?? 0) + 25;
  }
  if ((state.buffs.lillandrilUntil ?? 0) > now) {
    mods.resist.magic = (mods.resist.magic ?? 0) + 30;
  }
  if ((state.buffs.lampUntil ?? 0) > now) {
    mods.skills[SKILLS.Mysticism] = (mods.skills[SKILLS.Mysticism] ?? 0) + 15;
  }
  if (state.bittercupBonus && state.bittercupBonus.overflow > 0) {
    const { stat, overflow } = state.bittercupBonus;
    mods.stats[stat] = (mods.stats[stat] ?? 0) + overflow;
    mods.statMax[stat] = (mods.statMax[stat] ?? 0) + overflow;
  }
  return mods;
});

registerWeaponDamageMod('esRelicsWave1', (weapon, damage) => {
  if (weapon?.esArtifact === 'umbra') return Math.round(damage * 1.15);
  return damage;
});

registerWeaponBlowMod('esRelicsWave1', (weapon, damage, attacker, _target, info) => {
  let dmg = damage;
  if (weapon?.esArtifact === 'goldbrand') dmg = Math.round(dmg * 1.15);
  if (weapon?.esArtifact === 'bow-of-shadows' && info?.unaware) dmg = Math.round(dmg * 1.25);

  if (attacker?.isPlayer && !attacker.peer) {
    const state = _esRelicsState();
    const now = nowOf(attacker);
    if ((state.buffs.phialFuryUntil ?? 0) > now) dmg = Math.round(dmg * 1.25);
    const worn = wornEsRelicIds(attacker);
    if (worn.has('boots-of-blinding-speed')) {
      const foldMr = attacker._mods?.resist?.magic ?? 0;
      const elemMr = elementalResistanceChance(attacker, 4);
      const sc = savingChance(4, EFFECT_FLAGS.Magic, attacker);
      const effectiveMr = sc.immune ? 100 : Math.min(100, Math.max(foldMr, sc.chance) + elemMr);
      const mr = Math.max(0, Math.min(1, effectiveMr / 100));
      if (mr < 1) dmg = Math.max(1, Math.round(dmg * (1 - 0.2 * (1 - mr))));
    }
  }
  return dmg;
});

registerPlayerStrikeListener('esRelicsWave1', (attacker, target, damage, weapon, info) => {
  if (!attacker?.isPlayer || attacker.peer || !target) return;
  const lethal = (target.health ?? 0) - damage <= 0;
  if (!lethal) return;
  const esId = weapon?.esArtifact ?? heldWeaponEsId(attacker);
  if (esId === 'umbra' && !info?.arrow) {
    if (Number.isFinite(attacker.maxHealth)) {
      attacker.health = Math.min(attacker.maxHealth, (attacker.health ?? 0) + 15);
    }
    if (target.mobileType != null && target.mobileType < 128 && Array.isArray(attacker.items)) {
      fillEmptyTrap(attacker.items, target.mobileType);
    }
  } else if (esId === 'dawnbreaker') {
    const team = ENEMY_BASICS[target.mobileType]?.team;
    if (team === 'Undead') {
      if (Number.isFinite(attacker.maxHealth)) {
        attacker.health = Math.min(attacker.maxHealth, (attacker.health ?? 0) + 12);
      }
      if (Number.isFinite(attacker.maxFatigue)) {
        attacker.fatigue = Math.min(attacker.maxFatigue, (attacker.fatigue ?? 0) + 15);
      }
    }
  }
});

registerAbsorptionChance('esRelicsWave1', (target) => {
  if (!target?.isPlayer || target.peer) return 0;
  let pct = itemByEsId(target, 'flask-of-lillandril') ? 10 : 0;
  const now = nowOf(target);
  if ((_esRelicsState().buffs.lillandrilUntil ?? 0) > now) pct += 40;
  return pct;
});

registerTakeListener('esRelicsWave1', (item) => {
  if (isEsRelic(item)) {
    noteEsRelicFind(item, { day: Math.floor(currentEsRelicMinute() / DAY_MINUTES) });
  }
});
