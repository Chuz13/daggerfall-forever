// @ts-check
// ═══════════════════════════════════════════════════════════════════
// ELDER SCROLLS RELICS — WAVE 1 STORE & LOOT LEAF (Daggerfall Forever)
//
// Lightweight, cycle-free module holding template/art/lootSupply/save
// registrations, canonical item minting, card lines, and thematic drops.
// Runtime combat/use/absorption hooks live in esRelics.js so lightweight
// readers (itemInfo, offlineRelicLoot, offlineBroker, undeadHorde,
// miniDungeonLoot) never pull survival/combat/mysticism into ESM init.
// ═══════════════════════════════════════════════════════════════════

import {
  registerCustomTemplates,
  registerCustomItemGroup,
  registerEsRelicImage,
  setItemFields,
  mintCondition,
} from '../item/itemTemplates.js';
import { DYE_COLORS } from '../../characters/dyes.js';
import { registerLootSupply } from '../foeLootCap.js';
import { registerModSaveData } from '../modSaveData.js';
import { DUNGEON_TYPES } from '../../formats/mapsFile.js';
import { t } from '../textManager.js';
import {
  ES_RELIC_TEMPLATES,
  ES_RELIC_RECORDS,
  ES_RELIC_BY_ID,
  DAEDRIC_RELIQUARY_IDS,
  isEsRelic,
  esRelicRecordOf,
} from './esRelicsData.js';
import { esRelicArtAddress, registerEsRelicsArt } from './esRelicsArt.js';

export { ES_RELIC_RECORDS, ES_RELIC_BY_ID, DAEDRIC_RELIQUARY_IDS, isEsRelic, esRelicRecordOf };

export const DAY_MINUTES = 1440;
export const ORGNUM_TOTAL_CAP = 25000;
export const PHIAL_MODES = Object.freeze(['heal', 'magicka', 'fury', 'ward']);
export const DAEDRIC_RELIQUARY_EMBERS = 12;
export const DAEDRIC_RELIQUARY_STARGLASS = 3;

let _reliquaryExchanger = null;
export function registerDaedricReliquaryExchanger(fn) {
  _reliquaryExchanger = typeof fn === 'function' ? fn : null;
}
export function runDaedricReliquaryExchange(ctx) {
  return _reliquaryExchanger ? _reliquaryExchanger(ctx) : { ok: false, reason: 'unavailable' };
}

let _clock = null;
let _lastKnownMinute = 0;

/** Wire live world clock (`() => Math.floor(worldMinutes())`) from scene boot. */
export function setEsRelicClock(fn) {
  _clock = typeof fn === 'function' ? fn : null;
}

/** Resolve current game minute (live clock when wired & explicitMinute is omitted/0 -> explicit arg -> last known). */
export function currentEsRelicMinute(explicitMinute) {
  if (_clock && (explicitMinute == null || explicitMinute === 0)) {
    return Math.max(0, Math.trunc(Number(_clock()) || 0));
  }
  if (Number.isFinite(explicitMinute)) {
    _lastKnownMinute = Math.max(0, Math.trunc(explicitMinute));
    return _lastKnownMinute;
  }
  if (_clock) return Math.max(0, Math.trunc(Number(_clock()) || 0));
  return _lastKnownMinute;
}

// ── Registration (Templates, Art, Image Resolver, Loot Supply) ──────
registerCustomTemplates(ES_RELIC_TEMPLATES);
for (const tpl of ES_RELIC_TEMPLATES) {
  registerCustomItemGroup(tpl.index, 'MiscItems');
}
registerEsRelicsArt();
registerEsRelicImage((item) => {
  const addr = esRelicArtAddress(item?.esArtifact);
  if (!addr) return null;
  return { archive: addr.archive, record: addr.record, dye: DYE_COLORS.Unchanged, dyeTarget: null };
});
registerLootSupply('esRelicsWave1', isEsRelic);

const BITTERCUP_STAT_KEYS = new Set([
  'strength',
  'intelligence',
  'willpower',
  'agility',
  'endurance',
  'personality',
  'speed',
  'luck',
]);

// ── Save-Safe State (playerEntity-independent modSaveData) ──────────
const FRESH_STATE = () => ({
  found: {},
  cooldowns: {},
  orgnumTotal: 0,
  phialMode: 'heal',
  buffs: {},
  bittercupBonus: null,
  statOverflows: {},
  dawnfangKills: { dayIndex: 0, period: 'day', count: 0 },
  stagBeastKills: 0,
  gambolpuddy: { nextRollMin: 0, plusStat: null, minusStat: null },
});

let _state = FRESH_STATE();

/** Internal accessor for esRelics.js runtime hooks (always returns live state). */
export const _esRelicsState = () => _state;

function sanitizeState(raw) {
  const out = FRESH_STATE();
  if (!raw || typeof raw !== 'object') return out;
  if (raw.found && typeof raw.found === 'object') {
    for (const [k, v] of Object.entries(raw.found)) {
      if (ES_RELIC_BY_ID.has(k) && Number.isFinite(v)) out.found[k] = Math.trunc(v);
    }
  }
  if (raw.cooldowns && typeof raw.cooldowns === 'object') {
    for (const [k, v] of Object.entries(raw.cooldowns)) {
      if (Number.isFinite(v) && v >= 0) out.cooldowns[k] = Math.trunc(v);
    }
  }
  if (Number.isFinite(raw.orgnumTotal) && raw.orgnumTotal >= 0) {
    out.orgnumTotal = Math.min(ORGNUM_TOTAL_CAP, Math.trunc(raw.orgnumTotal));
  }
  if (typeof raw.phialMode === 'string' && PHIAL_MODES.includes(raw.phialMode)) {
    out.phialMode = raw.phialMode;
  }
  if (raw.buffs && typeof raw.buffs === 'object') {
    for (const [k, v] of Object.entries(raw.buffs)) {
      if (Number.isFinite(v) && v >= 0) out.buffs[k] = Math.trunc(v);
    }
  }
  if (raw.bittercupBonus && typeof raw.bittercupBonus === 'object') {
    const { stat, overflow } = raw.bittercupBonus;
    if (typeof stat === 'string' && BITTERCUP_STAT_KEYS.has(stat) && Number.isInteger(overflow) && overflow >= 1 && overflow <= 20) {
      out.bittercupBonus = { stat, overflow };
    }
  }
  if (raw.statOverflows && typeof raw.statOverflows === 'object') {
    for (const [stat, val] of Object.entries(raw.statOverflows)) {
      if (BITTERCUP_STAT_KEYS.has(stat) && Number.isInteger(val) && val >= 1 && val <= 40) {
        out.statOverflows[stat] = val;
      }
    }
  }
  if (raw.dawnfangKills && typeof raw.dawnfangKills === 'object') {
    const dk = raw.dawnfangKills;
    out.dawnfangKills = {
      dayIndex: Number.isFinite(dk.dayIndex) && dk.dayIndex >= 0 ? Math.trunc(dk.dayIndex) : 0,
      period: dk.period === 'night' ? 'night' : 'day',
      count: Number.isFinite(dk.count) && dk.count >= 0 ? Math.min(500, Math.trunc(dk.count)) : 0,
    };
  }
  if (Number.isFinite(raw.stagBeastKills) && raw.stagBeastKills >= 0) {
    out.stagBeastKills = Math.min(60, Math.trunc(raw.stagBeastKills));
  }
  if (raw.gambolpuddy && typeof raw.gambolpuddy === 'object') {
    const gp = raw.gambolpuddy;
    const plusStat = typeof gp.plusStat === 'string' && BITTERCUP_STAT_KEYS.has(gp.plusStat) ? gp.plusStat : null;
    const minusStat =
      typeof gp.minusStat === 'string' && BITTERCUP_STAT_KEYS.has(gp.minusStat) && gp.minusStat !== plusStat
        ? gp.minusStat
        : null;
    out.gambolpuddy = {
      nextRollMin: Number.isFinite(gp.nextRollMin) && gp.nextRollMin >= 0 ? Math.trunc(gp.nextRollMin) : 0,
      plusStat: plusStat && minusStat ? plusStat : null,
      minusStat: plusStat && minusStat ? minusStat : null,
    };
  }
  return out;
}

registerModSaveData('EsRelicsWave1', {
  newSaveData: FRESH_STATE,
  getSaveData: () => ({
    found: { ..._state.found },
    cooldowns: { ..._state.cooldowns },
    orgnumTotal: _state.orgnumTotal,
    phialMode: _state.phialMode,
    buffs: { ..._state.buffs },
    bittercupBonus: _state.bittercupBonus ? { ..._state.bittercupBonus } : null,
    statOverflows: { ..._state.statOverflows },
    dawnfangKills: { ..._state.dawnfangKills },
    stagBeastKills: _state.stagBeastKills,
    gambolpuddy: { ..._state.gambolpuddy },
  }),
  restoreSaveData: (raw) => {
    _state = sanitizeState(raw);
    _lastKnownMinute = 0;
  },
  newGame: () => {
    _state = FRESH_STATE();
    _lastKnownMinute = 0;
  },
});

export function noteEsRelicFind(item, { day = 0 } = {}) {
  if (!isEsRelic(item)) return false;
  const id = item.esArtifact;
  if (_state.found[id] != null) return false;
  _state.found[id] = Math.max(0, Math.trunc(Number(day) || 0));
  return true;
}

export const esRelicFoundIds = () => Object.keys(_state.found);

export function esRelicStatus(nowMinutes = 0) {
  const now = Math.max(0, Math.trunc(Number(nowMinutes) || 0));
  return {
    foundCount: Object.keys(_state.found).length,
    totalCount: ES_RELIC_RECORDS.length,
    foundIds: Object.keys(_state.found),
    orgnumTotal: _state.orgnumTotal,
    orgnumCap: ORGNUM_TOTAL_CAP,
    phialMode: _state.phialMode,
    cooldowns: Object.fromEntries(
      Object.entries(_state.cooldowns).map(([k, until]) => [k, Math.max(0, until - now)]),
    ),
    activeBuffs: Object.fromEntries(
      Object.entries(_state.buffs)
        .filter(([, until]) => until > now)
        .map(([k, until]) => [k, until - now]),
    ),
  };
}

export function resetEsRelicCooldowns() {
  _state.cooldowns = {};
}

// ── Canonical Factory & Card Info ───────────────────────────────────
/**
 * Mint a lawful Wave-1 Elder Scrolls Relic.
 * @param {string} id
 * @param {{ identified?: boolean }} [opts]
 */
export function mintEsRelic(id, { identified = true } = {}) {
  const rec = ES_RELIC_BY_ID.get(id);
  if (!rec) return null;
  const item = mintCondition(
    setItemFields({
      group: rec.group,
      templateIndex: rec.templateIndex,
      material: rec.material,
      variant: rec.variant ?? 0,
      name: rec.name,
      value: rec.value,
      enchantments: rec.enchantments.map((e) => ({ type: e.type, param: e.param })),
    }),
  );
  item.esArtifact = rec.id;
  item.name = rec.name;
  item.isIdentified = !!identified;
  if (rec.maxCondition > 0) {
    item.maxCondition = rec.maxCondition;
    item.currentCondition = rec.maxCondition;
  }
  if (Number.isFinite(rec.weightInKg)) item.weightInKg = rec.weightInKg;
  if (rec.dye != null) item.dye = rec.dye;
  if (rec.glowSet) item.glowSet = rec.glowSet;
  return item;
}

export function esRelicDisplayName(itemOrRec) {
  const rec =
    typeof itemOrRec === 'string'
      ? ES_RELIC_BY_ID.get(itemOrRec)
      : itemOrRec?.esArtifact
        ? esRelicRecordOf(itemOrRec)
        : itemOrRec;
  if (!rec) return '';
  return t(`esrelic.${rec.id}.name`, rec.name);
}

const PHIAL_MODE_FALLBACKS = Object.freeze({
  heal: 'Mending',
  magicka: 'Sorcery',
  fury: 'Fury',
  ward: 'Warding',
});

export function esRelicCardLines(item) {
  const rec = esRelicRecordOf(item);
  if (!rec) return [];
  const lines = [
    t(rec.loreKey, rec.loreFallback),
    t(rec.powerBriefKey, rec.powerBriefFallback),
  ];
  if (rec.id === 'king-orgnums-coffer') {
    lines.push(
      t('esrelic.orgnum.progress', 'Gold yielded: {cur} / {cap}', {
        cur: _state.orgnumTotal,
        cap: ORGNUM_TOTAL_CAP,
      }),
    );
  } else if (rec.id === 'white-phial') {
    lines.push(
      t('esrelic.phial.modeLine', 'Current draught: {mode}', {
        mode: t(`esrelic.phial.mode.${_state.phialMode}`, PHIAL_MODE_FALLBACKS[_state.phialMode] ?? _state.phialMode),
      }),
    );
  }
  return lines;
}

const SOURCE_FALLBACKS = Object.freeze({
  seaAndLand: 'Sea holds, ruined castles & mini-dungeons',
  coven: 'Witches Covens & prisons (Lv 10+)',
  crypt: 'Crypts, Desecrated Temples & Vampire Haunts (Lv 10+)',
  lab: 'Mage Laboratories & Dwarven Mines (Lv 10+)',
  stronghold: 'Human Strongholds & Ruined Castles (Lv 10+)',
  dragon: 'Dragons Dens & Volcanic Caves (Lv 14+)',
  orc: 'Orc, Giant & Barbarian Strongholds (Lv 10+)',
  wild: 'Natural Caves & wilderness dungeons (Lv 10+)',
  daedricCoven: 'Coven Daedric Reliquary, Covens & Caves (Lv 10+)',
  daedricCrypt: 'Coven Daedric Reliquary, Crypts & Desecrated Temples (Lv 10+)',
  daedricLab: 'Coven Daedric Reliquary, Laboratories & Mines (Lv 10+)',
  daedricDragon: 'Coven Daedric Reliquary, Dragons Dens & Volcanic Caves (Lv 14+)',
  daedricCastle: 'Coven Daedric Reliquary, Castles & Strongholds (Lv 10+)',
});

function sourceKeyForRecord(rec) {
  if (rec.id === 'king-orgnums-coffer' || rec.id === 'everflow-ewer') return 'seaAndLand';
  const h = String(rec.sourceHint || '');
  if (/Dragon|Volcanic/i.test(h)) return rec.daedric ? 'daedricDragon' : 'dragon';
  if (/Orc|Giant|Barbarian/i.test(h)) return 'orc';
  if (/Temple|Crypt|Vampire|Undead/i.test(h)) return rec.daedric ? 'daedricCrypt' : 'crypt';
  if (/Laborator|Mine|Dwarven/i.test(h)) return rec.daedric ? 'daedricLab' : 'lab';
  if (/Castle|Stronghold/i.test(h)) return rec.daedric ? 'daedricCastle' : 'stronghold';
  if (/Coven|Sheogorath|Vaermina|Hircine|Reliquary/i.test(h)) return rec.daedric ? 'daedricCoven' : 'coven';
  return 'wild';
}

export function esRelicCodexRows() {
  return ES_RELIC_RECORDS.map((rec) => {
    const day = _state.found[rec.id] ?? null;
    const found = day != null;
    const srcKey = sourceKeyForRecord(rec);
    return {
      id: rec.id,
      name: esRelicDisplayName(rec),
      category: rec.category,
      daedric: !!rec.daedric,
      found,
      day,
      lore: found ? t(rec.loreKey, rec.loreFallback) : '',
      power: found ? t(rec.powerBriefKey, rec.powerBriefFallback) : '',
      hint: t(`esrelic.src.${srcKey}`, SOURCE_FALLBACKS[srcKey]),
    };
  });
}

// ── Thematic Drop Roller (Lv 10+ / Lv 14+) ──────────────────────────
const HIGH_TIER_IDS = new Set([
  'goldbrand',
  'dawnbreaker',
  'umbra',
  'dragonbone-cuirass',
  'ice-blade-of-the-monarch',
  'scourge',
  'daedric-crescent',
  'magebane',
  'helm-of-oreyn-bearclaw',
  'fists-of-randagulf',
  'escutcheon-of-chorrol',
  'barilzars-mazed-band',
  'moon-reiver',
  'dawnfang-duskfang',
  'spear-of-bitter-mercy',
  'stendarrs-hammer',
  'shadowrend',
  'dwarven-black-bow',
  'ruins-edge',
  'staff-of-sheogorath',
  'staff-of-worms',
  'darksun-shield',
  'shield-of-ysgramor',
  'mantle-of-woe',
  'rourken-steamguards',
  'esoteric-greaves',
  'ring-of-pale-order',
  'velothi-ur-mage-amulet',
]);

function poolForContext({ source = 'foe', dungeonType = -1 } = {}) {
  if (source === 'sea') return ['king-orgnums-coffer', 'flask-of-lillandril', 'everflow-ewer', 'soul-sword', 'hrormirs-icestaff'];
  switch (dungeonType) {
    case DUNGEON_TYPES.DragonsDen:
    case DUNGEON_TYPES.VolcanicCaves:
      return ['dragonbone-cuirass', 'goldbrand', 'ice-blade-of-the-monarch', 'scourge', 'daedric-crescent', 'skull-crusher', 'moon-reiver', 'darksun-shield'];
    case DUNGEON_TYPES.DesecratedTemple:
    case DUNGEON_TYPES.Crypt:
    case DUNGEON_TYPES.VampireHaunt:
      return ['dawnbreaker', 'umbra', 'lamp-of-satakalaam', 'coffer-of-restoration', 'everflow-ewer', 'shield-of-the-crusader', 'boots-of-the-apostle', 'denstagmers-ring', 'everflame-torch', 'cleaver-of-st-felms', 'staff-of-worms', 'shield-of-ysgramor', 'bloodworm-helm', 'vampiric-ring', 'ring-of-pale-order', 'velothi-ur-mage-amulet'];
    case DUNGEON_TYPES.Laboratory:
    case DUNGEON_TYPES.Mine:
      return ['white-phial', 'staff-of-hasedoki', 'flask-of-lillandril', 'zenithars-blessed-awl', 'folium-discognitum', 'mysterium-xarxes', 'magebane', 'mentors-ring', 'barilzars-mazed-band', 'skull-crusher', 'dwarven-black-bow', 'rourken-steamguards', 'esoteric-greaves', 'torc-of-tonal-constancy'];
    case DUNGEON_TYPES.HumanStronghold:
    case DUNGEON_TYPES.RuinedCastle:
      return ['king-orgnums-coffer', 'dragonsword-of-lainlyn', 'eleidons-ward', 'ice-blade-of-the-monarch', 'escutcheon-of-chorrol', 'fists-of-randagulf', 'soul-sword', 'dawnfang-duskfang', 'dagger-of-symmachus', 'stendarrs-hammer'];
    case DUNGEON_TYPES.Coven:
    case DUNGEON_TYPES.NaturalCave:
    case DUNGEON_TYPES.Prison:
      return ['saviors-hide', 'bow-of-shadows', 'ring-of-phynaster', 'bittercup', 'boots-of-blinding-speed', 'totem-of-claw-and-fang', 'eye-of-baan-dar', 'fang-of-haynekhtnamet', 'blade-of-woe', 'spear-of-bitter-mercy', 'shadowrend', 'ruins-edge', 'stag-prince-bow', 'staff-of-sheogorath', 'mantle-of-woe', 'gambolpuddy', 'spellturn-cloak', 'amulet-of-shadows'];
    case DUNGEON_TYPES.OrcStronghold:
    case DUNGEON_TYPES.GiantStronghold:
    case DUNGEON_TYPES.BarbarianStronghold:
      return ['helm-of-oreyn-bearclaw', 'armlet-of-torug', 'fists-of-randagulf', 'scourge', 'skull-crusher', 'stendarrs-hammer', 'hrormirs-icestaff', 'shield-of-ysgramor'];
    default:
      return ['king-orgnums-coffer', 'everflow-ewer', 'white-phial', 'zenithars-blessed-awl', 'boots-of-blinding-speed', 'ring-of-phynaster', 'saviors-hide', 'mentors-ring', 'denstagmers-ring', 'boots-of-the-apostle', 'armlet-of-torug', 'totem-of-claw-and-fang', 'everflame-torch', 'dagger-of-symmachus', 'stag-prince-bow', 'spellturn-cloak', 'torc-of-tonal-constancy'];
  }
}

/**
 * Roll a Wave-1 Elder Scrolls Relic for offlineRelicLoot / miniDungeons.
 * Conservative chance (1.5%–3.5%) with 70% unfound bias.
 * @param {{ source?: string, level?: number, dungeonType?: number, titled?: boolean, boss?: boolean, eliteDungeon?: boolean, chanceOverride?: number }} ctx
 * @param {() => number} [rolls]
 */
export function rollEsRelicForContext(ctx = {}, rolls = Math.random) {
  const level = Math.max(1, Math.trunc(Number(ctx.level) || 1));
  if (level < 10) return [];
  const source = ctx.source ?? 'foe';
  const eligible =
    source === 'sea' ||
    (source === 'foe' && (ctx.titled || ctx.boss)) ||
    (source === 'pile' && (ctx.eliteDungeon || ctx.boss));
  if (!eligible) return [];

  const baseChance = ctx.titled ? 0.035 : source === 'sea' ? 0.025 : 0.015;
  const computedChance = ctx.eliteDungeon ? Math.min(0.06, baseChance * 1.35) : baseChance;
  const chance = Number.isFinite(ctx.chanceOverride) && ctx.chanceOverride >= 0 && ctx.chanceOverride <= 1
    ? ctx.chanceOverride
    : computedChance;
  if (rolls() >= chance) return [];

  const candidates = poolForContext(ctx).filter((id) => level >= 14 || !HIGH_TIER_IDS.has(id));
  if (!candidates.length) return [];

  const found = new Set(esRelicFoundIds());
  const unfound = candidates.filter((id) => !found.has(id));
  const pickFrom = unfound.length && rolls() < 0.7 ? unfound : candidates;
  const chosenId = pickFrom[Math.min(pickFrom.length - 1, Math.floor(rolls() * pickFrom.length))];
  const item = mintEsRelic(chosenId, { identified: false });
  return item ? [item] : [];
}
