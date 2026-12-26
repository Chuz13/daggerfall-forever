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
import { addItem, addGoldPieces, goldStack, registerTakeListener } from '../inventory.js';
import { equipTableOf, EQUIP_SLOTS, addEquipChangeListener } from '../equip.js';
import { registerEntityFold, registerWeaponDamageMod, registerWeaponBlowMod, computeEntityMods, newMods } from '../entityMods.js';
import { registerPlayerStrikeListener, enemyEntityGroup, ENEMY_GROUPS } from '../../combat/formulas.js';
import { registerPlayerDamageMod } from '../../characters/playerEntity.js';
import { registerAbsorptionChance, spellAbsorptionChance } from '../absorption.js';
import { registerSpellPowerMod, registerSpellPierceMod } from '../spell/spellPower.js';
import { registerSpellCostMod, castSchool } from '../spellcost.js';
import { registerMagicRoundHook } from '../worldTick.js';
import { playerInSunlight } from '../passiveSpecials.js';
import { addLightSourceListener } from '../lightSource.js';
import { registerBlockParryListener, activeBlockOn } from '../../combat/activeBlock.js';
import { noteStaminaSpend, clearStaminaDelay } from '../../combat/combatStamina.js';
import { playerDoor } from '../playerDoor.js';
import { isNonDisguiseNecroSpell } from '../necromancy/necromanticSpells.js';
import { cureAllPoisons, cureDiseasesInfectionsLast } from '../effects.js';
import { savingChance, elementalResistanceChance, careerTolerance, EFFECT_FLAGS } from '../spellcast.js';
import { raceById, raceByKey } from '../races.js';
import { effectiveRaceTemplate } from '../racialOverhaulData.js';
import { survivalOf } from '../survival/needs.js';
import { fillEmptyTrap, SOUL_TRAP_TEXT } from '../mysticism.js';
import { ENEMY_BASICS } from '../../characters/enemy/enemyBasics.js';
import { SKILLS, displaySkillValue, permanentSkillValue } from '../skills.js';
import { liveStat, maxFatigue, FATIGUE_MULTIPLIER } from '../statMods.js';
import { hudText } from '../notify.js';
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

function restoreFatiguePoints(entity, points, full = false) {
  if (!entity) return;
  if (entity.stats) {
    const cap = maxFatigue(entity);
    entity.fatigue = full ? cap : Math.min(cap, (entity.fatigue ?? 0) + points * FATIGUE_MULTIPLIER);
  } else if (Number.isFinite(entity.maxFatigue)) {
    entity.fatigue = full ? entity.maxFatigue : Math.min(entity.maxFatigue, (entity.fatigue ?? 0) + points);
  }
}

export function effectiveMagicResist(entity) {
  if (!entity) return 0;
  if (savingChance(4, EFFECT_FLAGS.Magic, entity).immune) return 100;
  let mr = (entity._mods?.resist?.magic ?? 0) + elementalResistanceChance(entity, 4);
  const rt = entity.raceTemplate ?? effectiveRaceTemplate(entity) ?? raceById(entity.raceId) ?? raceByKey(entity.race) ?? null;
  if (rt && ((rt.resistanceFlags ?? 0) & EFFECT_FLAGS.Magic)) mr += 30;
  if (entity.career && careerTolerance(entity.career, EFFECT_FLAGS.Magic) === 'Resistant') mr += 25;
  mr += entity.biographyResistMagicMod ?? 0;
  return Math.max(0, Math.min(100, mr));
}

export function bootsBlindingState(entity) {
  if (!entity?.isPlayer || entity.peer || !wornEsRelicIds(entity).has('boots-of-blinding-speed')) {
    return { worn: false, effectiveMr: 0, blindFraction: 0, overlayAlpha: 0, dmgPenaltyPct: 0 };
  }
  const effectiveMr = effectiveMagicResist(entity);
  const blindFraction = Math.max(0, Math.min(1, 1 - effectiveMr / 100));
  const overlayAlpha = Number((blindFraction * 0.86).toFixed(4));
  const dmgPenaltyPct = Math.round(20 * blindFraction);
  return { worn: true, effectiveMr, blindFraction, overlayAlpha, dmgPenaltyPct };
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
  if (entity) addGoldPieces(entity, amount);
  else if (Array.isArray(collection)) addItem(collection, goldStack(amount));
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
      hi: t(`levelup.attr.${highKey}`, highKey[0].toUpperCase() + highKey.slice(1)),
      lo: t(`levelup.attr.${lowKey}`, lowKey[0].toUpperCase() + lowKey.slice(1)),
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
    restoreFatiguePoints(entity, 0, true);
    clearStaminaDelay();
    state.buffs.phialFuryUntil = now + 10;
    computeEntityMods(entity);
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
  restoreFatiguePoints(entity, 20, false);
  clearStaminaDelay();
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

// ── 4 Wave-2 Utility Handlers (598, 599, 702, 700) ──────────────────
function addPermanentStatWithOverflow(entity, stat, delta) {
  if (!entity?.stats) return;
  const cur = Number(entity.stats[stat] ?? 50);
  const next = cur + delta;
  const overflow = Math.max(0, next - 100);
  entity.stats[stat] = Math.min(100, next);
  if (overflow > 0) {
    const state = _esRelicsState();
    state.statOverflows[stat] = Math.min(40, (state.statOverflows[stat] ?? 0) + overflow);
  }
}

// 598: Folium Discognitum
registerItemUseHandler(598, (item, collection, /** @type {any} */ opts = {}) => {
  const { entity } = opts;
  if (!entity?.stats) return null;
  for (const stat of ['intelligence', 'willpower', 'personality']) {
    addPermanentStatWithOverflow(entity, stat, 3);
  }
  removeFromCollection(collection, item);
  if (entity.items && entity.items !== collection) removeFromCollection(entity.items, item);
  computeEntityMods(entity);
  return {
    kind: 'text',
    text: t('esrelic.folium.used', 'You study the Folium Discognitum. Intelligence, Willpower, and Personality each rise by 3.'),
  };
});

// 599: Mysterium Xarxes
registerItemUseHandler(599, (item, collection, /** @type {any} */ opts = {}) => {
  const { entity, rolls = Math.random } = opts;
  if (!entity) return null;
  let burned = 0;
  if (rolls() < 0.3) {
    const fireRes = Math.min(100, Math.max(0, entity._mods?.resist?.fire ?? 0));
    const dmg = Math.max(1, Math.round(80 * (1 - fireRes / 100)));
    if (Number.isFinite(entity.health)) {
      entity.health = Math.max(1, entity.health - dmg);
    }
    burned = dmg;
  }
  if (Array.isArray(entity.skills)) {
    const cur = Number(entity.skills[SKILLS.Destruction] ?? 0);
    const cap = cur > 100 ? 200 : 100;
    entity.skills[SKILLS.Destruction] = Math.min(cap, cur + 8);
  }
  removeFromCollection(collection, item);
  if (entity.items && entity.items !== collection) removeFromCollection(entity.items, item);
  computeEntityMods(entity);
  return {
    kind: 'text',
    text: burned > 0
      ? t('esrelic.xarxes.burned', 'The Mysterium Xarxes scorches you for {dmg} fire damage, but grants +8 Destruction.', { dmg: burned })
      : t('esrelic.xarxes.used', 'You decipher the Mysterium Xarxes and permanently gain +8 Destruction.'),
  };
});

// 702: Totem of Claw and Fang (passive in pack; 600 is reserved by BAG_TEMPLATE)
registerItemUseHandler(702, (item) => {
  if (item && typeof item.esArtifact === 'string' && item.esArtifact !== 'totem-of-claw-and-fang') return null;
  return {
    kind: 'text',
    text: t('esrelic.totem.used', 'The Totem of Claw and Fang pulses in your pack (+10 Critical Strike; +25% melee & +15 Speed in beast form).'),
  };
});

// 700: Eye of Baan Dar
registerItemUseHandler(700, (_item, _collection, /** @type {any} */ opts = {}) => {
  const { entity, nowMinute } = opts;
  const state = _esRelicsState();
  const now = nowOf(entity, nowMinute);
  const rem = cdLeft('eyeBaanDar', now);
  if (rem > 0) {
    return { kind: 'text', refused: true, text: t('esrelic.cooldown', 'This relic must recharge ({t} remaining).', { t: formatCdText(rem) }) };
  }
  state.cooldowns.eyeBaanDar = now + 360;
  state.buffs.eyeBaanDarUntil = now + 20;
  computeEntityMods(entity);
  return {
    kind: 'text',
    text: t('esrelic.eyebaandar.used', 'The Eye of Baan Dar shrouds you in trickster shadow (+30 Stealth & +25% ambush damage for 20m).'),
  };
});

// ── Gear & Pack Powers on Existing Registries (Waves 1 & 2) ────────
registerEntityFold('esRelicsWave1', (entity) => {
  ensureMagicRoundHook();
  /** @type {any} */
  const mods = newMods();
  if (!entity?.isPlayer || entity.peer) return mods;
  const worn = wornEsRelicIds(entity);
  const state = _esRelicsState();
  const now = nowOf(entity);
  syncDawnfangVisuals(entity, now);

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
    mods.stats.speed = (mods.stats.speed ?? 0) + 100;
    mods.statMax.speed = (mods.statMax.speed ?? 0) + 100;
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
  if (state.statOverflows) {
    for (const [stat, overflow] of Object.entries(state.statOverflows)) {
      if (overflow > 0) {
        mods.stats[stat] = (mods.stats[stat] ?? 0) + overflow;
        mods.statMax[stat] = (mods.statMax[stat] ?? 0) + overflow;
      }
    }
  }

  // Wave 2 pack & active powers
  if (itemByEsId(entity, 'totem-of-claw-and-fang')) {
    if (entity.isInBeastForm) {
      mods.stats.speed = (mods.stats.speed ?? 0) + 15;
      mods.statMax.speed = (mods.statMax.speed ?? 0) + 15;
    } else {
      mods.skills[SKILLS.CriticalStrike] = (mods.skills[SKILLS.CriticalStrike] ?? 0) + 10;
    }
  }
  if (itemByEsId(entity, 'eye-of-baan-dar')) {
    mods.skills[SKILLS.Pickpocket] = (mods.skills[SKILLS.Pickpocket] ?? 0) + 15;
    mods.skills[SKILLS.Stealth] = (mods.skills[SKILLS.Stealth] ?? 0) + 15;
  }
  if ((state.buffs.eyeBaanDarUntil ?? 0) > now) {
    mods.skills[SKILLS.Stealth] = (mods.skills[SKILLS.Stealth] ?? 0) + 30;
  }

  // Wave 2 worn gear
  if (worn.has('magebane')) {
    mods.resist.magic = (mods.resist.magic ?? 0) + 15;
  }
  if (worn.has('escutcheon-of-chorrol')) {
    mods.stats.endurance = (mods.stats.endurance ?? 0) + 10;
    mods.statMax.endurance = (mods.statMax.endurance ?? 0) + 10;
    for (let i = 0; i < mods.armorParts.length; i++) mods.armorParts[i] += 2;
  }
  if (worn.has('shield-of-the-crusader')) {
    mods.skills[SKILLS.Restoration] = (mods.skills[SKILLS.Restoration] ?? 0) + 10;
    mods.resist.magic = (mods.resist.magic ?? 0) + 15;
    for (let i = 0; i < mods.armorParts.length; i++) mods.armorParts[i] += 2;
  }
  if (worn.has('helm-of-oreyn-bearclaw')) {
    mods.stats.agility = (mods.stats.agility ?? 0) + 20;
    mods.statMax.agility = (mods.statMax.agility ?? 0) + 20;
    mods.stats.endurance = (mods.stats.endurance ?? 0) + 20;
    mods.statMax.endurance = (mods.statMax.endurance ?? 0) + 20;
  }
  if (worn.has('fists-of-randagulf')) {
    mods.stats.strength = (mods.stats.strength ?? 0) + 20;
    mods.statMax.strength = (mods.statMax.strength ?? 0) + 20;
    mods.stats.agility = (mods.stats.agility ?? 0) + 20;
    mods.statMax.agility = (mods.statMax.agility ?? 0) + 20;
    mods.skills[SKILLS.HandToHand] = (mods.skills[SKILLS.HandToHand] ?? 0) + 15;
  }
  if (worn.has('boots-of-the-apostle')) {
    mods.fallLess += 50;
    mods.stats.agility = (mods.stats.agility ?? 0) + 10;
    mods.statMax.agility = (mods.statMax.agility ?? 0) + 10;
  }
  if (worn.has('mentors-ring')) {
    mods.stats.intelligence = (mods.stats.intelligence ?? 0) + 10;
    mods.statMax.intelligence = (mods.statMax.intelligence ?? 0) + 10;
    mods.stats.willpower = (mods.stats.willpower ?? 0) + 10;
    mods.statMax.willpower = (mods.statMax.willpower ?? 0) + 10;
  }
  if (worn.has('denstagmers-ring')) {
    mods.resist.fire = (mods.resist.fire ?? 0) + 30;
    mods.resist.frost = (mods.resist.frost ?? 0) + 30;
    mods.resist.shock = (mods.resist.shock ?? 0) + 30;
  }
  if (worn.has('barilzars-mazed-band')) {
    mods.skills[SKILLS.Mysticism] = (mods.skills[SKILLS.Mysticism] ?? 0) + 15;
  }
  if (worn.has('armlet-of-torug')) {
    mods.stats.strength = (mods.stats.strength ?? 0) + 15;
    mods.statMax.strength = (mods.statMax.strength ?? 0) + 15;
    mods.stats.willpower = (mods.stats.willpower ?? 0) + 15;
    mods.statMax.willpower = (mods.statMax.willpower ?? 0) + 15;
    for (let i = 0; i < mods.armorParts.length; i++) mods.armorParts[i] += 2;
  }

  // ── Wave 3 Folds ──────────────────────────────────────────────────
  if (entity.lightSource?.esArtifact === 'everflame-torch') {
    mods.warmth += 15;
  }
  const held = heldWeapons(entity);
  if (held.some((w) => w?.esArtifact === 'moon-reiver')) {
    const chest = equipTableOf(entity)?.[EQUIP_SLOTS.ChestArmor];
    if (chest && Number.isFinite(chest.material) && chest.material >= 0x0200) {
      for (let i = 0; i < mods.armorParts.length; i++) mods.armorParts[i] -= 10;
    }
  }
  if (held.some((w) => w?.esArtifact === 'dagger-of-symmachus')) {
    mods.skills[SKILLS.CriticalStrike] = (mods.skills[SKILLS.CriticalStrike] ?? 0) + 15;
  }
  if (held.some((w) => w?.esArtifact === 'spear-of-bitter-mercy')) {
    mods.resist.magic = (mods.resist.magic ?? 0) + 15;
  }
  if (held.some((w) => w?.esArtifact === 'stag-prince-bow')) {
    const tiers = Math.min(6, Math.floor((_esRelicsState().stagBeastKills || 0) / 10));
    if (tiers > 0) {
      const bonus = tiers * 5;
      mods.stats.strength = (mods.stats.strength ?? 0) + bonus;
      mods.statMax.strength = (mods.statMax.strength ?? 0) + bonus;
      mods.stats.endurance = (mods.stats.endurance ?? 0) + bonus;
      mods.statMax.endurance = (mods.statMax.endurance ?? 0) + bonus;
    }
  }
  if (held.some((w) => w?.esArtifact === 'staff-of-sheogorath')) {
    mods.stats.willpower = (mods.stats.willpower ?? 0) + 15;
    mods.statMax.willpower = (mods.statMax.willpower ?? 0) + 15;
    mods.stats.personality = (mods.stats.personality ?? 0) + 10;
    mods.statMax.personality = (mods.statMax.personality ?? 0) + 10;
  }
  if (held.some((w) => w?.esArtifact === 'hrormirs-icestaff')) {
    mods.resist.frost = (mods.resist.frost ?? 0) + 25;
  }
  if (held.some((w) => w?.esArtifact === 'staff-of-worms')) {
    mods.skills[SKILLS.Mysticism] = (mods.skills[SKILLS.Mysticism] ?? 0) + 15;
  }
  if (worn.has('shield-of-ysgramor')) {
    mods.stats.endurance = (mods.stats.endurance ?? 0) + 20;
    mods.statMax.endurance = (mods.statMax.endurance ?? 0) + 20;
    mods.resist.magic = (mods.resist.magic ?? 0) + 20;
    for (let i = 0; i < mods.armorParts.length; i++) mods.armorParts[i] += 2;
  }
  if (worn.has('bloodworm-helm')) {
    mods.skills[SKILLS.Mysticism] = (mods.skills[SKILLS.Mysticism] ?? 0) + 15;
  }
  if (worn.has('mantle-of-woe')) {
    mods.magicka = (mods.magicka ?? 0) + 100;
    mods.skills[SKILLS.Destruction] = (mods.skills[SKILLS.Destruction] ?? 0) + 15;
    mods.skills[SKILLS.Mysticism] = (mods.skills[SKILLS.Mysticism] ?? 0) + 15;
  }
  if (worn.has('gambolpuddy')) {
    const gp = _esRelicsState().gambolpuddy;
    if (gp?.plusStat && gp?.minusStat && STAT_KEYS.includes(gp.plusStat) && STAT_KEYS.includes(gp.minusStat)) {
      mods.stats[gp.plusStat] = (mods.stats[gp.plusStat] ?? 0) + 25;
      mods.statMax[gp.plusStat] = (mods.statMax[gp.plusStat] ?? 0) + 25;
      mods.stats[gp.minusStat] = (mods.stats[gp.minusStat] ?? 0) - 15;
    }
  }
  if (worn.has('rourken-steamguards')) {
    mods.stats.endurance = (mods.stats.endurance ?? 0) + 10;
    mods.statMax.endurance = (mods.statMax.endurance ?? 0) + 10;
    for (let i = 0; i < mods.armorParts.length; i++) mods.armorParts[i] += 2;
  }
  if (worn.has('ring-of-pale-order')) {
    mods.skills[SKILLS.Restoration] = (mods.skills[SKILLS.Restoration] ?? 0) - 20;
  }
  if (worn.has('amulet-of-shadows')) {
    mods.skills[SKILLS.Stealth] = (mods.skills[SKILLS.Stealth] ?? 0) + 25;
  }
  return mods;
});

function heldWeapons(entity) {
  const slots = equipTableOf(entity);
  return [slots?.[EQUIP_SLOTS.RightHand], slots?.[EQUIP_SLOTS.LeftHand]].filter(Boolean);
}

export function dawnfangPeriodInfo(nowMinutes) {
  const m = Math.max(0, Math.trunc(Number(nowMinutes) || 0));
  const dayIndex = Math.floor(m / DAY_MINUTES);
  const tod = m % DAY_MINUTES;
  const period = tod >= 360 && tod < 1080 ? 'day' : 'night';
  return { dayIndex, period };
}

function syncDawnfangPeriod(nowMinutes) {
  const state = _esRelicsState();
  const { dayIndex, period } = dawnfangPeriodInfo(nowMinutes);
  if (state.dawnfangKills.dayIndex !== dayIndex || state.dawnfangKills.period !== period) {
    state.dawnfangKills = { dayIndex, period, count: 0 };
  }
  return state.dawnfangKills;
}

function applyDawnfangVisuals(item, isDay) {
  if (!item || item.esArtifact !== 'dawnfang-duskfang') return;
  const wantGlow = isDay ? 'fire3' : 'frost3';
  const wantShape = isDay ? 'longsword' : 'saber';
  const wantMat = isDay ? 'Dwarven' : 'Ebony';
  if (item.glowSet !== wantGlow) item.glowSet = wantGlow;
  if (item.mwShapeOverride !== wantShape) {
    Object.defineProperty(item, 'mwShapeOverride', { value: wantShape, writable: true, configurable: true, enumerable: false });
  }
  if (item.mwMaterialOverride !== wantMat) {
    Object.defineProperty(item, 'mwMaterialOverride', { value: wantMat, writable: true, configurable: true, enumerable: false });
  }
}

function syncDawnfangVisuals(entity, nowMinutes) {
  const isDay = syncDawnfangPeriod(nowMinutes).period === 'day';
  if (Array.isArray(entity?.items)) {
    for (const it of entity.items) {
      if (it?.esArtifact === 'dawnfang-duskfang') applyDawnfangVisuals(it, isDay);
    }
  }
  for (const w of heldWeapons(entity)) {
    if (w?.esArtifact === 'dawnfang-duskfang') applyDawnfangVisuals(w, isDay);
  }
  return isDay;
}

addLightSourceListener((entity, nowLight, wasLight) => {
  if (nowLight?.esArtifact === 'everflame-torch' || wasLight?.esArtifact === 'everflame-torch') {
    computeEntityMods(entity);
  }
});

function rollGambolpuddyIfNeeded(entity, now) {
  if (!wornEsRelicIds(entity).has('gambolpuddy')) return false;
  const state = _esRelicsState();
  const gp = state.gambolpuddy;
  if (gp?.plusStat && gp?.minusStat && now < (gp.nextRollMin ?? 0)) return false;
  const iPlus = Math.floor(Math.random() * STAT_KEYS.length);
  let iMinus = Math.floor(Math.random() * (STAT_KEYS.length - 1));
  if (iMinus >= iPlus) iMinus += 1;
  state.gambolpuddy = {
    nextRollMin: now + 15,
    plusStat: STAT_KEYS[iPlus],
    minusStat: STAT_KEYS[iMinus],
  };
  return true;
}

addEquipChangeListener((entity, opts) => {
  if (opts?.restore || !entity?.isPlayer || entity.peer) return;
  if (rollGambolpuddyIfNeeded(entity, nowOf(entity))) {
    computeEntityMods(entity);
  }
  if (entity.stats && Number.isFinite(entity.fatigue)) {
    const mf = maxFatigue(entity);
    if (entity.fatigue > mf) entity.fatigue = mf;
  }
  if (Number.isFinite(entity.magicka) && Number.isFinite(entity.maxMagicka) && entity.magicka > entity.maxMagicka) {
    entity.magicka = entity.maxMagicka;
  }
});

registerWeaponDamageMod('esRelicsWave1', (weapon, damage) => {
  if (weapon?.esArtifact === 'umbra') return Math.round(damage * 1.15);
  if (weapon?.esArtifact === 'skull-crusher') return Math.round(damage * 1.2);
  if (weapon?.esArtifact === 'daedric-crescent') return Math.round(damage * 1.15);
  if (weapon?.esArtifact === 'stendarrs-hammer') return Math.round(damage * 1.65);
  return damage;
});

function targetIsTeamOrGroup(target, teamName, groupVal) {
  if (!target) return false;
  if (target.careerIndex != null && enemyEntityGroup(target.careerIndex) === groupVal) return true;
  if (target.mobileType != null && ENEMY_BASICS[target.mobileType]?.team === teamName) return true;
  return target.team === teamName;
}

registerWeaponBlowMod('esRelicsWave1', (weapon, damage, attacker, target, info) => {
  let dmg = damage;
  if (weapon?.esArtifact === 'goldbrand') dmg = Math.round(dmg * 1.15);
  if (weapon?.esArtifact === 'bow-of-shadows' && info?.unaware) dmg = Math.round(dmg * 1.25);
  if (weapon?.esArtifact === 'scourge' && targetIsTeamOrGroup(target, 'Daedra', ENEMY_GROUPS.Daedra)) dmg = Math.round(dmg * 1.25);
  if (weapon?.esArtifact === 'fang-of-haynekhtnamet') dmg = Math.round(dmg * 1.2);
  if (weapon?.esArtifact === 'soul-sword') {
    dmg = Math.round(dmg * (targetIsTeamOrGroup(target, 'Undead', ENEMY_GROUPS.Undead) ? 1.3 : 1.2));
  }
  if (weapon?.esArtifact === 'blade-of-woe' && (info?.unaware || info?.backstab)) dmg = Math.round(dmg * 1.35);
  if (weapon?.esArtifact === 'dawnfang-duskfang') dmg += 20;
  if (weapon?.esArtifact === 'shadowrend') dmg += 25;
  if (
    weapon?.esArtifact === 'spear-of-bitter-mercy' &&
    (targetIsTeamOrGroup(target, 'Daedra', ENEMY_GROUPS.Daedra) || targetIsTeamOrGroup(target, 'Animals', ENEMY_GROUPS.Animals))
  ) {
    dmg = Math.round(dmg * 1.2);
  }
  if (weapon?.esArtifact === 'stag-prince-bow') {
    const tiers = Math.min(6, Math.floor((_esRelicsState().stagBeastKills || 0) / 10));
    if (tiers > 0) dmg = Math.round(dmg * (1 + tiers * 0.05));
  }

  if (attacker?.isPlayer && !attacker.peer) {
    const state = _esRelicsState();
    const now = nowOf(attacker);
    if ((state.buffs.phialFuryUntil ?? 0) > now) dmg = Math.round(dmg * 1.25);
    if ((state.buffs.eyeBaanDarUntil ?? 0) > now && (info?.unaware || info?.backstab)) dmg = Math.round(dmg * 1.25);
    if (attacker.isInBeastForm && itemByEsId(attacker, 'totem-of-claw-and-fang')) dmg = Math.round(dmg * 1.25);
    if (wornEsRelicIds(attacker).has('velothi-ur-mage-amulet')) dmg = Math.max(1, Math.round(dmg * 0.25));
    const blind = bootsBlindingState(attacker);
    if (blind.worn && blind.blindFraction > 0) {
      dmg = Math.max(1, Math.round(dmg * (1 - 0.2 * blind.blindFraction)));
    }
  }
  return dmg;
});

let _lastSteamVentMs = -Infinity;
let _lastEsotericToastMs = -Infinity;
let _lastSunburnToastMs = -Infinity;
export function resetSteamVentCooldownForTest() {
  _lastSteamVentMs = -Infinity;
}

function applyRelicBonusDamage(target, bonus) {
  if (!target || !(bonus > 0) || !Number.isFinite(target.health) || target.health <= 1) return 0;
  const back = Math.min(bonus, Math.max(0, target.health - 1));
  if (!(back > 0)) return 0;
  const door = playerDoor();
  const f = door?.foes?.()?.find?.((x) => x.entity === target);
  if (f && !f.dead && door?.hurtFoe) door.hurtFoe(f, back);
  else target.health = Math.max(1, target.health - back);
  return back;
}

export function triggerSteamguardsParry(playerEntity, foeEntity = undefined) {
  if (!playerEntity?.isPlayer || playerEntity.peer || !wornEsRelicIds(playerEntity).has('rourken-steamguards')) {
    return { ok: false, hitFoe: false };
  }
  let targetFoe = foeEntity;
  if (targetFoe === undefined) {
    const live = playerDoor()?.foes?.()?.find?.((x) => x && !x.dead && x.entity);
    targetFoe = live?.entity ?? null;
  }
  restoreFatiguePoints(playerEntity, 20, false);
  clearStaminaDelay();
  const dealt = targetFoe ? applyRelicBonusDamage(targetFoe, 25) : 0;
  hudText(t('esrelic.rourken.parry', 'Rourken Steamguards: Steam Burst! (25 dmg, +20 Fatigue)'));
  return { ok: true, hitFoe: dealt > 0 || Boolean(targetFoe) };
}

registerPlayerDamageMod('esRelicsWave2', (entity, dmg) => {
  if (!entity?.isPlayer || entity.peer || !(dmg > 0)) return dmg;
  const worn = wornEsRelicIds(entity);
  let out = dmg;
  if (worn.has('escutcheon-of-chorrol')) {
    out = Math.max(1, Math.round(out * 0.85));
  }
  if (worn.has('esoteric-greaves')) {
    const mf = maxFatigue(entity);
    if (mf > 0 && (entity.fatigue ?? 0) > mf * 0.5) {
      const drain = 10 * FATIGUE_MULTIPLIER;
      entity.fatigue = Math.max(0, (entity.fatigue ?? 0) - drain);
      noteStaminaSpend(entity, drain, { inCombat: true, triggerWinded: false });
      out = Math.max(1, Math.round(out * 0.7));
      const nowMs = Date.now();
      if (nowMs - _lastEsotericToastMs >= 1500) {
        _lastEsotericToastMs = nowMs;
        hudText(t('esrelic.esoteric.proc', 'Esoteric Barrier: -30% dmg (-10 Fatigue)'));
      }
    }
  }
  if (worn.has('rourken-steamguards') && !activeBlockOn()) {
    out = Math.max(1, Math.round(out * 0.88));
    const nowMs = Date.now();
    if (nowMs - _lastSteamVentMs >= 10000) {
      _lastSteamVentMs = nowMs;
      restoreFatiguePoints(entity, 10, false);
      hudText(t('esrelic.rourken.vent', 'Rourken Steamguards: Steam Vent (-12% dmg, +10 Fatigue)'));
    }
  }
  return out;
});

registerBlockParryListener('esRelicsWave3', ({ playerEntity, foeEntity }) => {
  triggerSteamguardsParry(playerEntity, foeEntity);
});

registerPlayerStrikeListener('esRelicsWave1', (attacker, target, damage, weapon, info) => {
  if (!attacker?.isPlayer || attacker.peer || !target) return;
  const esId = weapon?.esArtifact ?? heldWeaponEsId(attacker);
  const worn = wornEsRelicIds(attacker);

  if (esId === 'stendarrs-hammer') {
    const drain = 15 * FATIGUE_MULTIPLIER;
    attacker.fatigue = Math.max(0, (attacker.fatigue ?? 0) - drain);
    noteStaminaSpend(attacker, drain, { inCombat: true, triggerWinded: true });
  }
  if (damage > 0) {
    const mpLeech =
      esId === 'magebane'
        ? 15
        : esId === 'fang-of-haynekhtnamet' || esId === 'cleaver-of-st-felms'
          ? 12
          : esId === 'scourge'
            ? 10
            : 0;
    if (mpLeech > 0) {
      if (Number.isFinite(target.magicka)) target.magicka = Math.max(0, target.magicka - mpLeech);
      if (Number.isFinite(attacker.maxMagicka)) {
        attacker.magicka = Math.min(attacker.maxMagicka, (attacker.magicka ?? 0) + mpLeech);
      }
    }
    if (esId === 'dragonsword-of-lainlyn') {
      restoreFatiguePoints(attacker, 10, false);
    }
  }
  if (esId === 'dawnfang-duskfang') {
    const nowMin = nowOf(attacker);
    const dk = syncDawnfangPeriod(nowMin);
    syncDawnfangVisuals(attacker, nowMin);
    if (dk.count >= 12 && Number.isFinite(attacker.maxHealth)) {
      attacker.health = Math.min(attacker.maxHealth, (attacker.health ?? 0) + 8);
    }
  }
  if (esId === 'dwarven-black-bow' && damage > 0) {
    const procs = [];
    if (Math.random() < 0.5) {
      applyRelicBonusDamage(target, 20);
      if (Number.isFinite(attacker.maxHealth)) attacker.health = Math.min(attacker.maxHealth, (attacker.health ?? 0) + 20);
      procs.push('+20 HP');
    }
    if (Math.random() < 0.5) {
      if (Number.isFinite(attacker.maxMagicka)) attacker.magicka = Math.min(attacker.maxMagicka, (attacker.magicka ?? 0) + 20);
      procs.push('+20 MP');
    }
    if (Math.random() < 0.5) {
      restoreFatiguePoints(attacker, 20, false);
      procs.push('+20 Fatigue');
    }
    if (procs.length) {
      hudText(t('esrelic.dwarvenBow.proc', 'Dwarven Black Bow: {effects}', { effects: procs.join(', ') }));
    }
  }
  if (esId === 'ruins-edge' && damage > 0) {
    const roll = Math.floor(Math.random() * 5);
    if (roll === 0) {
      applyRelicBonusDamage(target, 25);
      hudText(t('esrelic.ruinsEdge.proc0', "Ruin's Edge: Frost Blast (-25 HP)"));
    } else if (roll === 1) {
      if (Number.isFinite(target.magicka)) target.magicka = Math.max(0, target.magicka - 25);
      if (Number.isFinite(attacker.maxMagicka)) attacker.magicka = Math.min(attacker.maxMagicka, (attacker.magicka ?? 0) + 15);
      hudText(t('esrelic.ruinsEdge.proc1', "Ruin's Edge: Magicka Siphon (+15 MP)"));
    } else if (roll === 2) {
      restoreFatiguePoints(attacker, 15, false);
      hudText(t('esrelic.ruinsEdge.proc2', "Ruin's Edge: Fatigue Surge (+15 Fatigue)"));
    } else if (roll === 3) {
      applyRelicBonusDamage(target, 15);
      if (Number.isFinite(attacker.maxHealth)) attacker.health = Math.min(attacker.maxHealth, (attacker.health ?? 0) + 12);
      hudText(t('esrelic.ruinsEdge.proc3', "Ruin's Edge: Soul Leech (+12 HP)"));
    } else if (roll === 4) {
      applyRelicBonusDamage(target, 30);
      hudText(t('esrelic.ruinsEdge.proc4', "Ruin's Edge: Arcane Rupture (-30 HP)"));
    }
  }
  if (worn.has('vampiric-ring') && damage > 0) {
    if (Number.isFinite(attacker.maxHealth)) attacker.health = Math.min(attacker.maxHealth, (attacker.health ?? 0) + 6);
    restoreFatiguePoints(attacker, 6, false);
  }
  if (worn.has('ring-of-pale-order') && damage > 0 && Number.isFinite(attacker.maxHealth)) {
    const heal = Math.max(1, Math.round(damage * 0.15));
    attacker.health = Math.min(attacker.maxHealth, (attacker.health ?? 0) + heal);
  }

  const lethal = (target.health ?? 0) - damage <= 0;
  if (!lethal) return;
  if (esId === 'dawnfang-duskfang') {
    const dk = syncDawnfangPeriod(nowOf(attacker));
    dk.count = Math.min(500, dk.count + 1);
  }
  if (esId === 'stag-prince-bow') {
    const mt = target.mobileType;
    const team = mt != null ? ENEMY_BASICS[mt]?.team : null;
    const grp = target.careerIndex != null ? enemyEntityGroup(target.careerIndex) : null;
    if (
      grp === ENEMY_GROUPS.Animals ||
      team === 'Vermin' ||
      team === 'Animals' ||
      team === 'Bears' ||
      team === 'Tigers' ||
      team === 'Spiders'
    ) {
      const state = _esRelicsState();
      if (state.stagBeastKills < 60) {
        const prevTier = Math.floor(state.stagBeastKills / 10);
        state.stagBeastKills += 1;
        if (Math.floor(state.stagBeastKills / 10) > prevTier) {
          const tier = Math.floor(state.stagBeastKills / 10);
          computeEntityMods(attacker);
          hudText(
            t('esrelic.stagPrince.tier', 'Stag Prince Blessing: +{n} Str/End, +{pct}% bow damage ({k}/60)', {
              n: tier * 5,
              pct: tier * 5,
              k: state.stagBeastKills,
            }),
          );
        }
      }
    }
  }
  if (esId === 'umbra' && !info?.arrow) {
    if (Number.isFinite(attacker.maxHealth)) {
      attacker.health = Math.min(attacker.maxHealth, (attacker.health ?? 0) + 15);
    }
    if (target.mobileType != null && target.mobileType < 128 && Array.isArray(attacker.items)) {
      const filled = fillEmptyTrap(attacker.items, target.mobileType);
      if (filled) hudText(SOUL_TRAP_TEXT.trapSuccess);
    }
  } else if (esId === 'dawnbreaker') {
    const team = ENEMY_BASICS[target.mobileType]?.team;
    if (team === 'Undead') {
      if (Number.isFinite(attacker.maxHealth)) {
        attacker.health = Math.min(attacker.maxHealth, (attacker.health ?? 0) + 12);
      }
      restoreFatiguePoints(attacker, 15, false);
    }
  }
});

registerAbsorptionChance('esRelicsWave1', (target) => {
  if (!target?.isPlayer || target.peer) return 0;
  let pct = itemByEsId(target, 'flask-of-lillandril') ? 10 : 0;
  if (wornEsRelicIds(target).has('spellturn-cloak')) pct += 15;
  const now = nowOf(target);
  if ((_esRelicsState().buffs.lillandrilUntil ?? 0) > now) pct += 40;
  return pct;
});

registerSpellPowerMod('esRelicsWave3', (caster) => {
  if (!caster?.isPlayer || caster.peer) return 0;
  return wornEsRelicIds(caster).has('velothi-ur-mage-amulet') ? 25 : 0;
});

registerSpellPierceMod('esRelicsWave3', (caster) => {
  if (!caster?.isPlayer || caster.peer) return 0;
  let pierce = 0;
  if (wornEsRelicIds(caster).has('velothi-ur-mage-amulet')) pierce += 15;
  if (heldWeapons(caster).some((w) => w?.esArtifact === 'shadowrend')) pierce += 15;
  return pierce;
});

registerSpellCostMod('esRelicsWave3', (entity, sp, spell) => {
  if (!entity?.isPlayer || entity.peer || !spell) return sp;
  if (!wornEsRelicIds(entity).has('bloodworm-helm')) return sp;
  const isNecroOrMystic =
    isNonDisguiseNecroSpell(spell) ||
    (Array.isArray(spell.effects) && spell.effects.some((e) => castSchool(entity, spell, e) === SKILLS.Mysticism));
  return isNecroOrMystic ? Math.max(1, Math.round(sp * 0.75)) : sp;
});

let _roundHookRegistered = false;
function ensureMagicRoundHook() {
  if (_roundHookRegistered) return;
  _roundHookRegistered = true;
  registerMagicRoundHook('esRelicsWave3', (entity, /** @type {any} */ opts = {}) => {
    const { nowMinutes, sinks } = opts;
    if (!entity?.isPlayer || entity.peer) return;
    const worn = wornEsRelicIds(entity);
    const now = nowOf(entity, nowMinutes);
    syncDawnfangVisuals(entity, now);
    if (now % 4 === 0 && playerInSunlight(now)) {
      const sunRelics = (worn.has('darksun-shield') ? 1 : 0) + (worn.has('mantle-of-woe') ? 1 : 0);
      if (sunRelics > 0) {
        sinks?.hurt?.(5 * sunRelics);
        const nowMs = Date.now();
        if (nowMs - _lastSunburnToastMs >= 5000) {
          _lastSunburnToastMs = nowMs;
          hudText(t('esrelic.sunburn.tick', 'The sun scorches you through your cursed relic! (-{dmg} HP)', { dmg: 6 * sunRelics }));
        }
      }
    }
    if (rollGambolpuddyIfNeeded(entity, now)) {
      computeEntityMods(entity);
    }
    if (worn.has('torc-of-tonal-constancy')) {
      const mf = maxFatigue(entity);
      if (mf > 0 && (entity.fatigue ?? 0) < mf * 0.5 && Number.isFinite(entity.maxMagicka)) {
        entity.magicka = Math.min(entity.maxMagicka, (entity.magicka ?? 0) + 3);
      }
      if ((entity.maxMagicka ?? 0) > 0 && (entity.magicka ?? 0) < entity.maxMagicka * 0.5) {
        restoreFatiguePoints(entity, 5, false);
      }
    }
  });
}
Promise.resolve().then(ensureMagicRoundHook);

registerTakeListener('esRelicsWave1', (item) => {
  if (isEsRelic(item)) {
    noteEsRelicFind(item, { day: Math.floor(currentEsRelicMinute() / DAY_MINUTES) });
  }
});

// ── HUD Buff Cards & Live Diagnostic Snapshot ───────────────────────
export function esRelicHudChips(entity, nowMinute) {
  if (!entity?.isPlayer || entity.peer) return [];
  const state = _esRelicsState();
  const now = nowOf(entity, nowMinute);
  const meta = t('esrelic.buff.meta', 'Artifact Effect');
  const chips = [];

  const phialFuryRem = Math.max(0, (state.buffs.phialFuryUntil ?? 0) - now);
  if (phialFuryRem > 0) {
    const foot = formatCdText(phialFuryRem);
    chips.push({
      key: 'mod:esrelic:phial-fury',
      kind: 'buff',
      glyph: 'thriving',
      name: t('esrelic.buff.phialFury.name', 'White Phial: Fury'),
      foot,
      blink: phialFuryRem <= 2,
      meta,
      lines: [t('esrelic.buff.phialFury.desc', '+25% weapon damage from The White Phial.')],
      tipFoot: t('esrelic.buff.remaining', '{t} remaining', { t: foot }),
    });
  }

  const phialWardRem = Math.max(0, (state.buffs.phialWardUntil ?? 0) - now);
  if (phialWardRem > 0) {
    const foot = formatCdText(phialWardRem);
    chips.push({
      key: 'mod:esrelic:phial-ward',
      kind: 'buff',
      glyph: 'arcane',
      name: t('esrelic.buff.phialWard.name', 'White Phial: Warding'),
      foot,
      blink: phialWardRem <= 2,
      meta,
      lines: [t('esrelic.buff.phialWard.desc', '+25% Magic Resistance from The White Phial.')],
      tipFoot: t('esrelic.buff.remaining', '{t} remaining', { t: foot }),
    });
  }

  const lampRem = Math.max(0, (state.buffs.lampUntil ?? 0) - now);
  if (lampRem > 0) {
    const foot = formatCdText(lampRem);
    chips.push({
      key: 'mod:esrelic:lamp',
      kind: 'buff',
      glyph: 'hearth',
      name: t('esrelic.buff.lamp.name', 'Satakalaam Radiance'),
      foot,
      blink: lampRem <= 15,
      meta,
      lines: [t('esrelic.buff.lamp.desc', '+15 Mysticism from the Lamp of the Satakalaam.')],
      tipFoot: t('esrelic.buff.remaining', '{t} remaining', { t: foot }),
    });
  }

  const lillandrilRem = Math.max(0, (state.buffs.lillandrilUntil ?? 0) - now);
  if (lillandrilRem > 0) {
    const foot = formatCdText(lillandrilRem);
    chips.push({
      key: 'mod:esrelic:lillandril',
      kind: 'buff',
      glyph: 'arcane',
      name: t('esrelic.buff.lillandril.name', 'Ward of Lillandril'),
      foot,
      blink: lillandrilRem <= 2,
      meta,
      lines: [t('esrelic.buff.lillandril.desc', '+40% Spell Absorption and +30% Magic Resistance (+10% passive in pack).')],
      tipFoot: t('esrelic.buff.remaining', '{t} remaining', { t: foot }),
    });
  }

  const blind = bootsBlindingState(entity);
  if (blind.worn) {
    if (blind.blindFraction > 0) {
      const blindPct = Math.round(blind.blindFraction * 100);
      chips.push({
        key: 'mod:esrelic:boots-blind',
        kind: 'warn',
        glyph: 'rules',
        name: t('esrelic.buff.bootsBlind.name', 'Blinding Speed'),
        foot: `${blindPct}%`,
        meta,
        lines: [
          t(
            'esrelic.buff.bootsBlind.desc',
            '+100 Speed, but blinding glare dims vision ({blind}% blind, -{dmg}% blow damage). Raise Magic Resistance to 100% to clear it (current MR: {mr}%).',
            { blind: blindPct, dmg: blind.dmgPenaltyPct, mr: Math.round(blind.effectiveMr) },
          ),
        ],
        tipFoot: null,
      });
    } else {
      chips.push({
        key: 'mod:esrelic:boots-blind',
        kind: 'buff',
        glyph: 'thriving',
        name: t('esrelic.buff.bootsBlind.name', 'Blinding Speed'),
        foot: '+100',
        meta,
        lines: [
          t(
            'esrelic.buff.bootsClear.desc',
            '+100 Speed with 100% Magic Resistance — blinding glare completely resisted.',
          ),
        ],
        tipFoot: null,
      });
    }
  }

  const eyeRem = Math.max(0, (state.buffs.eyeBaanDarUntil ?? 0) - now);
  if (eyeRem > 0) {
    const foot = formatCdText(eyeRem);
    chips.push({
      key: 'mod:esrelic:eye-baan-dar',
      kind: 'buff',
      glyph: 'stealth',
      name: t('esrelic.buff.eyeBaanDar.name', "Trickster's Veil"),
      foot,
      blink: eyeRem <= 2,
      meta,
      lines: [t('esrelic.buff.eyeBaanDar.desc', '+30 Stealth and +25% ambush weapon damage from the Eye of Baan Dar.')],
      tipFoot: t('esrelic.buff.remaining', '{t} remaining', { t: foot }),
    });
  }

  if (entity.isInBeastForm && itemByEsId(entity, 'totem-of-claw-and-fang')) {
    chips.push({
      key: 'mod:esrelic:totem-beast',
      kind: 'buff',
      glyph: 'thriving',
      name: t('esrelic.buff.totemBeast.name', 'Totem of Claw and Fang'),
      foot: '+25%',
      meta,
      lines: [t('esrelic.buff.totemBeast.desc', '+25% beast-form melee damage and +15 Speed while transformed.')],
      tipFoot: null,
    });
  }

  // ── Wave 3 HUD Cards (Standing Rule #9) ───────────────────────────
  const worn = wornEsRelicIds(entity);
  const held = heldWeapons(entity);

  if (entity.lightSource?.esArtifact === 'everflame-torch') {
    chips.push({
      key: 'mod:esrelic:everflame',
      kind: 'buff',
      glyph: 'hearth',
      name: t('esrelic.buff.everflame.name', 'Everflame Torch'),
      foot: '+15°',
      meta,
      lines: [t('esrelic.buff.everflame.desc', 'Eternal flame that never burns out; grants +15 Warmth.')],
      tipFoot: null,
    });
  }

  if (held.some((w) => w?.esArtifact === 'dawnfang-duskfang')) {
    syncDawnfangVisuals(entity, now);
    const dk = syncDawnfangPeriod(now);
    const isDay = dk.period === 'day';
    const isSup = dk.count >= 12;
    chips.push({
      key: 'mod:esrelic:dawnfang',
      kind: 'buff',
      glyph: isDay ? 'hearth' : 'arcane',
      name: isDay
        ? t('esrelic.buff.dawnfang.name', 'Dawnfang')
        : t('esrelic.buff.duskfang.name', 'Duskfang'),
      foot: isSup ? '★' : `${dk.count}/12`,
      meta,
      lines: [
        isSup
          ? t('esrelic.buff.dawnfangSup.desc', '+20 elemental damage and +8 HP per strike (Superior form unlocked).')
          : t('esrelic.buff.dawnfang.desc', '+20 elemental damage ({k}/12 kills toward Superior +8 HP/strike).', { k: dk.count }),
      ],
      tipFoot: null,
    });
  }

  if (held.some((w) => w?.esArtifact === 'stag-prince-bow')) {
    const k = state.stagBeastKills || 0;
    const tiers = Math.min(6, Math.floor(k / 10));
    const n = tiers * 5;
    const pct = tiers * 5;
    chips.push({
      key: 'mod:esrelic:stag-prince',
      kind: 'buff',
      glyph: 'thriving',
      name: t('esrelic.buff.stagPrince.name', 'Stag Prince Blessing'),
      foot: `${k}/60`,
      meta,
      lines: [
        t('esrelic.buff.stagPrince.desc', '+{n} Strength/Endurance and +{pct}% bow damage ({k}/60 beasts felled).', {
          n,
          pct,
          k,
        }),
      ],
      tipFoot: null,
    });
  }

  if (worn.has('gambolpuddy') && state.gambolpuddy?.plusStat && state.gambolpuddy?.minusStat) {
    const gp = state.gambolpuddy;
    const rem = Math.max(0, (gp.nextRollMin ?? 0) - now);
    const foot = formatCdText(rem || 15);
    const plusLabel = t(`esrelic.stat.${gp.plusStat}`, gp.plusStat[0].toUpperCase() + gp.plusStat.slice(1));
    const minusLabel = t(`esrelic.stat.${gp.minusStat}`, gp.minusStat[0].toUpperCase() + gp.minusStat.slice(1));
    chips.push({
      key: 'mod:esrelic:gambolpuddy',
      kind: 'buff',
      glyph: 'rules',
      name: t('esrelic.buff.gambolpuddy.name', 'Gambolpuddy'),
      foot,
      blink: rem > 0 && rem <= 2,
      meta,
      lines: [
        t('esrelic.buff.gambolpuddy.desc', '+25 {plus} / -15 {minus} (rerolls every 15m).', {
          plus: plusLabel,
          minus: minusLabel,
        }),
      ],
      tipFoot: rem > 0 ? t('esrelic.buff.remaining', '{t} remaining', { t: foot }) : null,
    });
  }

  if (worn.has('rourken-steamguards')) {
    const parryMode = activeBlockOn();
    chips.push({
      key: 'mod:esrelic:rourken',
      kind: 'buff',
      glyph: 'thriving',
      name: parryMode
        ? t('esrelic.buff.rourkenParry.name', 'Steamguards (Parry)')
        : t('esrelic.buff.rourkenClassic.name', 'Steamguards (Vent)'),
      foot: parryMode ? '25' : '-12%',
      meta,
      lines: [
        parryMode
          ? t('esrelic.buff.rourkenParry.desc', 'Timed Parry blasts attacker for 25 dmg & restores 20 Fatigue.')
          : t('esrelic.buff.rourkenClassic.desc', 'Active Block off: -12% incoming damage & +10 Fatigue on hit (10s CD).'),
      ],
      tipFoot: null,
    });
  }

  if (worn.has('esoteric-greaves')) {
    const mf = maxFatigue(entity);
    const active = mf > 0 && (entity.fatigue ?? 0) > mf * 0.5;
    chips.push({
      key: 'mod:esrelic:esoteric',
      kind: active ? 'buff' : 'warn',
      glyph: 'arcane',
      name: t('esrelic.buff.esoteric.name', 'Esoteric Barrier'),
      foot: active ? '-30%' : '<50%',
      meta,
      lines: [
        active
          ? t('esrelic.buff.esotericActive.desc', '-30% incoming damage while Fatigue > 50% (-10 Fatigue per hit).')
          : t('esrelic.buff.esotericLow.desc', 'Fatigue below 50% — kinetic barrier inactive.'),
      ],
      tipFoot: null,
    });
  }

  if (worn.has('torc-of-tonal-constancy')) {
    const mf = maxFatigue(entity);
    const lowFat = mf > 0 && (entity.fatigue ?? 0) < mf * 0.5;
    const lowMp = (entity.maxMagicka ?? 0) > 0 && (entity.magicka ?? 0) < entity.maxMagicka * 0.5;
    chips.push({
      key: 'mod:esrelic:torc-tonal',
      kind: 'buff',
      glyph: 'arcane',
      name: t('esrelic.buff.torcTonal.name', 'Tonal Constancy'),
      foot: lowFat && lowMp ? '+MP/+F' : lowFat ? '+3 MP' : lowMp ? '+5 F' : 'OK',
      meta,
      lines: [
        t('esrelic.buff.torcTonal.desc', 'Fatigue < 50%: +3 MP/round; Magicka < 50%: +5 Fatigue/round.'),
      ],
      tipFoot: null,
    });
  }

  if (worn.has('velothi-ur-mage-amulet')) {
    chips.push({
      key: 'mod:esrelic:velothi',
      kind: 'buff',
      glyph: 'arcane',
      name: t('esrelic.buff.velothi.name', 'Velothi Ur-Mage'),
      foot: '+25%',
      meta,
      lines: [
        t('esrelic.buff.velothi.desc', '+25% Spell Power, +15 Spell Pierce, -75% weapon blow damage.'),
      ],
      tipFoot: null,
    });
  }

  if (worn.has('spellturn-cloak')) {
    chips.push({
      key: 'mod:esrelic:spellturn',
      kind: 'buff',
      glyph: 'arcane',
      name: t('esrelic.buff.spellturn.name', 'Spellturn Cloak'),
      foot: '+15%',
      meta,
      lines: [
        t('esrelic.buff.spellturn.desc', '+15% Spell Absorption (in addition to Spell Reflection).'),
      ],
      tipFoot: null,
    });
  }

  if ((worn.has('darksun-shield') || worn.has('mantle-of-woe')) && playerInSunlight(now)) {
    const sunRelics = (worn.has('darksun-shield') ? 1 : 0) + (worn.has('mantle-of-woe') ? 1 : 0);
    chips.push({
      key: 'mod:esrelic:sunburn',
      kind: 'warn',
      glyph: 'rules',
      name: t('esrelic.buff.sunburn.name', 'Sunlight Burn'),
      foot: `-${6 * sunRelics} HP`,
      meta,
      lines: [
        t('esrelic.buff.sunburn.desc', 'Your shadow-forged relic burns you in direct sunlight.'),
      ],
      tipFoot: null,
    });
  }

  if (held.some((w) => w?.esArtifact === 'moon-reiver')) {
    const chest = equipTableOf(entity)?.[EQUIP_SLOTS.ChestArmor];
    if (chest && Number.isFinite(chest.material) && chest.material >= 0x0200) {
      chips.push({
        key: 'mod:esrelic:moon-reiver-pen',
        kind: 'warn',
        glyph: 'rules',
        name: t('esrelic.buff.moonReiverPen.name', 'Moon Reiver Burden'),
        foot: '-10 AC',
        meta,
        lines: [
          t('esrelic.buff.moonReiverPen.desc', 'Wearing a plate cuirass with Moon Reiver imposes -10 Armor across all slots.'),
        ],
        tipFoot: null,
      });
    }
  }

  if (worn.has('ring-of-pale-order')) {
    chips.push({
      key: 'mod:esrelic:pale-order',
      kind: 'buff',
      glyph: 'thriving',
      name: t('esrelic.buff.paleOrder.name', 'Pale Order'),
      foot: '15%',
      meta,
      lines: [
        t('esrelic.buff.paleOrder.desc', 'Weapon hits heal 15% of damage dealt; -20 Restoration.'),
      ],
      tipFoot: null,
    });
  }

  if (held.some((w) => w?.esArtifact === 'shadowrend')) {
    chips.push({
      key: 'mod:esrelic:shadowrend',
      kind: 'buff',
      glyph: 'arcane',
      name: t('esrelic.buff.shadowrend.name', 'Shadowrend'),
      foot: '+15',
      meta,
      lines: [
        t('esrelic.buff.shadowrend.desc', '+25 magic strike damage and +15 Spell Pierce.'),
      ],
      tipFoot: null,
    });
  }

  if (worn.has('escutcheon-of-chorrol')) {
    chips.push({
      key: 'mod:esrelic:chorrol',
      kind: 'buff',
      glyph: 'thriving',
      name: t('esrelic.buff.chorrol.name', 'Escutcheon of Chorrol'),
      foot: '-15%',
      meta,
      lines: [
        t('esrelic.buff.chorrol.desc', '-15% incoming damage, +10 Endurance, and +2 Armor.'),
      ],
      tipFoot: null,
    });
  }

  return chips;
}

export function esRelicDebugSnapshot(entity, nowMinute) {
  if (!entity) return null;
  const state = _esRelicsState();
  const now = nowOf(entity, nowMinute);
  const packIds = Array.isArray(entity.items)
    ? entity.items.filter((it) => typeof it?.esArtifact === 'string' && ES_RELIC_BY_ID.has(it.esArtifact)).map((it) => it.esArtifact)
    : [];
  const maxMp = Number(entity.maxMagicka ?? 0);
  const curMp = Number(entity.magicka ?? 0);
  return {
    wornIds: [...wornEsRelicIds(entity)],
    packIds,
    speed: {
      base: entity.stats?.speed ?? 0,
      live: entity.stats ? liveStat(entity, 'speed') : 0,
      foldMod: entity._mods?.stats?.speed ?? 0,
      statMaxMod: entity._mods?.statMax?.speed ?? 0,
    },
    mercantile: {
      base: permanentSkillValue(entity, SKILLS.Mercantile),
      display: displaySkillValue(entity, SKILLS.Mercantile),
      foldMod: entity._mods?.skills?.[SKILLS.Mercantile] ?? 0,
    },
    mysticism: {
      base: permanentSkillValue(entity, SKILLS.Mysticism),
      display: displaySkillValue(entity, SKILLS.Mysticism),
      foldMod: entity._mods?.skills?.[SKILLS.Mysticism] ?? 0,
    },
    skills: {
      shortBlade: displaySkillValue(entity, SKILLS.ShortBlade),
      longBlade: displaySkillValue(entity, SKILLS.LongBlade),
      blunt: displaySkillValue(entity, SKILLS.BluntWeapon),
    },
    fatigue: {
      cur: entity.stats ? Math.trunc((entity.fatigue ?? 0) / FATIGUE_MULTIPLIER) : (entity.fatigue ?? 0),
      max: entity.stats ? Math.trunc(maxFatigue(entity) / FATIGUE_MULTIPLIER) : (entity.maxFatigue ?? 0),
      raw: entity.fatigue ?? 0,
      rawMax: entity.stats ? maxFatigue(entity) : (entity.maxFatigue ?? 0),
    },
    resist: {
      magicFold: entity._mods?.resist?.magic ?? 0,
      magicEffective: effectiveMagicResist(entity),
      fire: entity._mods?.resist?.fire ?? 0,
      frost: entity._mods?.resist?.frost ?? 0,
      poison: entity._mods?.resist?.poison ?? 0,
      shock: entity._mods?.resist?.shock ?? 0,
    },
    absorption: {
      esRelicPassivePct: itemByEsId(entity, 'flask-of-lillandril') ? 10 : 0,
      esRelicActivePct: (state.buffs.lillandrilUntil ?? 0) > now ? 40 : 0,
      spellturnCloakPct: wornEsRelicIds(entity).has('spellturn-cloak') ? 15 : 0,
      spellEffectPct: spellAbsorptionChance(entity),
      freeMagickaRoom: Math.max(0, maxMp - curMp),
      magicka: curMp,
      maxMagicka: maxMp,
    },
    boots: bootsBlindingState(entity),
    activeBlockOn: activeBlockOn(),
    dawnfang: state.dawnfangKills,
    dawnfangGlow: itemByEsId(entity, 'dawnfang-duskfang')?.glowSet ?? null,
    stagBeastKills: state.stagBeastKills,
    stagPrince: {
      kills: state.stagBeastKills || 0,
      tiers: Math.min(6, Math.floor((state.stagBeastKills || 0) / 10)),
      statBonus: Math.min(6, Math.floor((state.stagBeastKills || 0) / 10)) * 5,
      dmgPct: Math.min(6, Math.floor((state.stagBeastKills || 0) / 10)) * 5,
    },
    esotericBarrier: {
      worn: wornEsRelicIds(entity).has('esoteric-greaves'),
      active: wornEsRelicIds(entity).has('esoteric-greaves') && entity.stats && maxFatigue(entity) > 0 && (entity.fatigue ?? 0) > maxFatigue(entity) * 0.5,
      curFatigue: entity.stats ? Math.trunc((entity.fatigue ?? 0) / FATIGUE_MULTIPLIER) : (entity.fatigue ?? 0),
      halfThreshold: entity.stats ? Math.trunc((maxFatigue(entity) * 0.5) / FATIGUE_MULTIPLIER) : 0,
    },
    inSunlight: playerInSunlight(now),
    gambolpuddy: state.gambolpuddy,
    status: esRelicStatus(now),
  };
}
