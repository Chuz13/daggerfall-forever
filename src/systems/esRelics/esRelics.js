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
import { equipTableOf, EQUIP_SLOTS } from '../equip.js';
import { registerEntityFold, registerWeaponDamageMod, registerWeaponBlowMod, computeEntityMods, newMods } from '../entityMods.js';
import { registerPlayerStrikeListener, enemyEntityGroup, ENEMY_GROUPS } from '../../combat/formulas.js';
import { registerPlayerDamageMod } from '../../characters/playerEntity.js';
import { registerAbsorptionChance, spellAbsorptionChance } from '../absorption.js';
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
    restoreFatiguePoints(entity, 0, true);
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

// ── 4 Wave-2 Utility Handlers (598, 599, 600, 700) ──────────────────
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

// 600: Totem of Claw and Fang (passive in pack)
registerItemUseHandler(600, () => ({
  kind: 'text',
  text: t('esrelic.totem.used', 'The Totem of Claw and Fang pulses in your pack (+10 Critical Strike; +25% melee & +15 Speed in beast form).'),
}));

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
    mods.fallLess += 0.5;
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
  return mods;
});

registerWeaponDamageMod('esRelicsWave1', (weapon, damage) => {
  if (weapon?.esArtifact === 'umbra') return Math.round(damage * 1.15);
  if (weapon?.esArtifact === 'skull-crusher') return Math.round(damage * 1.2);
  if (weapon?.esArtifact === 'daedric-crescent') return Math.round(damage * 1.15);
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

  if (attacker?.isPlayer && !attacker.peer) {
    const state = _esRelicsState();
    const now = nowOf(attacker);
    if ((state.buffs.phialFuryUntil ?? 0) > now) dmg = Math.round(dmg * 1.25);
    if ((state.buffs.eyeBaanDarUntil ?? 0) > now && (info?.unaware || info?.backstab)) dmg = Math.round(dmg * 1.25);
    if (attacker.isInBeastForm && itemByEsId(attacker, 'totem-of-claw-and-fang')) dmg = Math.round(dmg * 1.25);
    const blind = bootsBlindingState(attacker);
    if (blind.worn && blind.blindFraction > 0) {
      dmg = Math.max(1, Math.round(dmg * (1 - 0.2 * blind.blindFraction)));
    }
  }
  return dmg;
});

registerPlayerDamageMod('esRelicsWave2', (entity, dmg) => {
  if (!entity?.isPlayer || entity.peer || !(dmg > 0)) return dmg;
  if (wornEsRelicIds(entity).has('escutcheon-of-chorrol')) {
    return Math.max(1, Math.round(dmg * 0.85));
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
  const now = nowOf(target);
  if ((_esRelicsState().buffs.lillandrilUntil ?? 0) > now) pct += 40;
  return pct;
});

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
      spellEffectPct: spellAbsorptionChance(entity),
      freeMagickaRoom: Math.max(0, maxMp - curMp),
      magicka: curMp,
      maxMagicka: maxMp,
    },
    boots: bootsBlindingState(entity),
    status: esRelicStatus(now),
  };
}
