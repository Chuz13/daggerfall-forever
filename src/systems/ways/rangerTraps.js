// @ts-check
// ═══════════════════════════════════════════════════════════════════
// WAYS OF TAMRIEL — RANGER FIELD TRAPS (#785..#789) & ARMING (W2)
//
// - 5 Traps registered in customTemplates + WAYS_ITEM_ARCHIVE = 38392 recs 40..44
//   #785 Iron Jaw Trap (1.0kg, 100% reusable on E, rootUntil + stagger + bleed)
//   #786 Briar Caltrops (0.4kg, 0.25s instant toss, 2.8m zone 30s/4 passes)
//   #787 Pitch Firepot (0.8kg, 3.5m fire blast + 5s burn, arrow-detonatable)
//   #788 Hunter's Lure (0.4kg, 0.25s instant toss 6m, 18m/36m ai.investigate, 0 crime)
//   #789 Frost-Venom Snare (0.8kg, 3.2m cloud, slow+fatigue+poison, arrow-detonatable)
// - Arming state machine mutually exclusive with isTacticalConsuming() & isTacticalCasting()
// - 4-mode combatStamina integration + Winded lock calling noteLockedActionAttempt()
// - Cap 4 active traps (5 at Ranger Rank IV+)
// ═══════════════════════════════════════════════════════════════════

import {
  registerCustomTemplates,
  registerOwnItemImage,
  mintCondition,
  setItemFields,
} from '../item/itemTemplates.js';
import { getPref } from '../uiPrefs.js';
import { FATIGUE_MULTIPLIER } from '../effects.js';
import {
  isCombatStaminaActive,
  isLightStaminaOn,
  isStaminaWinded,
  noteStaminaSpend,
  noteLockedActionAttempt,
} from '../../combat/combatStamina.js';
import { isTacticalConsuming } from '../../combat/tacticalConsume.js';
import { isTacticalCasting } from '../../combat/tacticalCast.js';
import { addItem } from '../inventory.js';
import { t } from '../textManager.js';
import { waysMasterOn, wayFeatureOn, getWayEntry, registerWaysCleanupHandler } from './waysStore.js';
import { isWayActive, wayRank, recordWayDeed } from './waysCore.js';
import { ensureWaysItemArchiveTextures, registerWaysArchiveEntries } from './rangerArrows.js';
import { wildcraftYieldMult, consumeWildheartLureForTrap } from './druidWildcraft.js';

const WAYS_ITEM_ARCHIVE = 38392;

export const RANGER_TRAP_TEMPLATES = Object.freeze({
  ironJaw: 785,
  briarCaltrops: 786,
  pitchFirepot: 787,
  huntersLure: 788,
  frostVenomSnare: 789,
});

/** Canonical definitions for #785..#789. */
export const RANGER_TRAP_LIST = Object.freeze([
  Object.freeze({
    index: 785,
    key: 'ironJaw',
    minRank: 1,
    name: 'Iron Jaw Trap',
    nameKey: 'ways.trap.ironJaw',
    baseWeight: 1.0,
    basePrice: 45,
    rarity: 3,
    record: 40,
    srcArchive: 205,
    srcRecord: 41,
    tint: Object.freeze([168, 174, 184]),
    scale: 0.65,
    instantToss: false,
    throwRangeM: 1.4,
    armOocS: 0.5,
    armCombatS: 1.0,
    staminaFp: 4.0,
    triggerRadiusM: 1.1,
    blastRadiusM: 1.1,
    reusable: true,
    detonatable: false,
    nonLethal: false,
    durationS: 0, // lasts until triggered or reclaimed
    maxTriggers: 1,
    ringColor: Object.freeze([0.85, 0.72, 0.36]),
  }),
  Object.freeze({
    index: 786,
    key: 'briarCaltrops',
    minRank: 1,
    name: 'Briar Caltrops',
    nameKey: 'ways.trap.briarCaltrops',
    baseWeight: 0.4,
    basePrice: 22,
    rarity: 2,
    record: 41,
    srcArchive: 205,
    srcRecord: 34,
    tint: Object.freeze([148, 118, 86]),
    scale: 0.55,
    instantToss: true,
    throwRangeM: 5.0,
    armOocS: 0.25,
    armCombatS: 0.25,
    staminaFp: 3.0,
    triggerRadiusM: 2.8,
    blastRadiusM: 2.8,
    reusable: false,
    detonatable: false,
    nonLethal: false,
    durationS: 30,
    maxTriggers: 4,
    ringColor: Object.freeze([0.74, 0.62, 0.38]),
  }),
  Object.freeze({
    index: 787,
    key: 'pitchFirepot',
    minRank: 2,
    name: 'Pitch Firepot',
    nameKey: 'ways.trap.pitchFirepot',
    baseWeight: 0.8,
    basePrice: 40,
    rarity: 4,
    record: 42,
    srcArchive: 218,
    srcRecord: 0,
    tint: Object.freeze([234, 108, 42]),
    scale: 0.60,
    instantToss: false,
    throwRangeM: 1.5,
    armOocS: 0.5,
    armCombatS: 1.0,
    staminaFp: 4.0,
    triggerRadiusM: 1.3,
    blastRadiusM: 3.5,
    reusable: false,
    detonatable: true,
    nonLethal: false,
    durationS: 0,
    burnGroundS: 5.0,
    maxTriggers: 1,
    ringColor: Object.freeze([0.96, 0.46, 0.16]),
  }),
  Object.freeze({
    index: 788,
    key: 'huntersLure',
    minRank: 1,
    name: "Hunter's Lure",
    nameKey: 'ways.trap.huntersLure',
    baseWeight: 0.4,
    basePrice: 20,
    rarity: 2,
    record: 43,
    srcArchive: 205,
    srcRecord: 35,
    tint: Object.freeze([122, 206, 142]),
    scale: 0.55,
    instantToss: true,
    throwRangeM: 6.0,
    armOocS: 0.25,
    armCombatS: 0.25,
    staminaFp: 3.0,
    triggerRadiusM: 18.0,
    blastRadiusM: 18.0,
    beastBoostRadiusM: 36.0,
    reusable: false,
    detonatable: false,
    nonLethal: true,
    durationS: 20,
    maxTriggers: 99,
    ringColor: Object.freeze([0.46, 0.86, 0.58]),
  }),
  Object.freeze({
    index: 789,
    key: 'frostVenomSnare',
    minRank: 2,
    name: 'Frost-Venom Snare',
    nameKey: 'ways.trap.frostVenomSnare',
    baseWeight: 0.8,
    basePrice: 48,
    rarity: 4,
    record: 44,
    srcArchive: 205,
    srcRecord: 14,
    tint: Object.freeze([98, 212, 224]),
    scale: 0.60,
    instantToss: false,
    throwRangeM: 1.5,
    armOocS: 0.5,
    armCombatS: 1.0,
    staminaFp: 4.0,
    triggerRadiusM: 1.3,
    blastRadiusM: 3.2,
    reusable: false,
    detonatable: true,
    nonLethal: false,
    durationS: 0,
    cloudDurationS: 6.0,
    maxTriggers: 1,
    ringColor: Object.freeze([0.42, 0.84, 0.96]),
  }),
]);

export const RANGER_TRAP_DEFS = Object.freeze(
  Object.fromEntries(RANGER_TRAP_LIST.map((d) => [d.index, d])),
);

/** Headless LAW_ONLY rows for `src/systems/item/itemLaw.js`. */
export const RANGER_TRAP_LAW_ROWS = Object.freeze(
  RANGER_TRAP_LIST.map((d) =>
    Object.freeze({
      index: d.index,
      name: d.name,
      group: 'MiscItems',
      baseWeight: d.baseWeight,
      hitPoints: 100,
      basePrice: d.basePrice,
      rarity: d.rarity,
      stackable: true,
      worldTextureArchive: WAYS_ITEM_ARCHIVE,
      worldTextureRecord: d.record,
      playerTextureArchive: WAYS_ITEM_ARCHIVE,
      playerTextureRecord: d.record,
    }),
  ),
);

let _trapArchiveRegistered = false;
function ensureTrapArchiveSpecs() {
  if (_trapArchiveRegistered) return;
  _trapArchiveRegistered = true;
  registerWaysArchiveEntries(
    RANGER_TRAP_LIST.map((d) => ({
      record: d.record,
      fileName: `ways_trap_${d.key}`,
      srcArchive: d.srcArchive,
      srcRecord: d.srcRecord,
      tint: d.tint,
      strength: 0.60,
      bright: 1.06,
    })),
  );
}

registerCustomTemplates(RANGER_TRAP_LAW_ROWS);
for (const def of RANGER_TRAP_LIST) {
  registerOwnItemImage(def.index, () => {
    ensureTrapArchiveSpecs();
    ensureWaysItemArchiveTextures();
    return { archive: WAYS_ITEM_ARCHIVE, record: def.record };
  });
}

// ── Live Pref & Queries ──────────────────────────────────────────────────────

/** Live `feat:dff-way-ranger-traps` check. Never cached at boot. */
export function rangerTrapsEnabled() {
  return waysMasterOn() && wayFeatureOn('ranger') && getPref('dffWayRangerTraps') !== false;
}

/** True if `itemOrIdx` is one of the 5 Ranger field traps (#785..#789). */
export function isRangerTrap(itemOrIdx) {
  const idx = typeof itemOrIdx === 'number' ? itemOrIdx : itemOrIdx?.templateIndex;
  return Number.isInteger(idx) && Object.hasOwn(RANGER_TRAP_DEFS, idx);
}

/** Definition row for a Ranger trap (#785..#789), or null. */
export function rangerTrapDef(itemOrIdx) {
  const idx = typeof itemOrIdx === 'number' ? itemOrIdx : itemOrIdx?.templateIndex;
  return Number.isInteger(idx) ? (RANGER_TRAP_DEFS[idx] ?? null) : null;
}

/** Localized trap display name. */
export function trapDisplayName(itemOrIdx) {
  const def = rangerTrapDef(itemOrIdx);
  return def ? t(def.nameKey, def.name) : '';
}

/** Max simultaneous placed traps (`4` base, `5` at Ranger Rank IV+). */
export function maxActiveTraps() {
  const r = isWayActive('ranger') ? wayRank('ranger') : 0;
  return r >= 4 ? 5 : 4;
}

function hasSnareWrightBoon() {
  const e = getWayEntry('ranger');
  if (!e?.active || !Array.isArray(e.boons)) return false;
  return e.boons.includes('rn2b') || e.boons.some((b) => b.endsWith('_snare_wright'));
}

/**
 * Computes crafted trap batch count, applying Druid Wildcraft `#764 Wyrd Pitch` `1.5x` yield
 * for `#789 Frost-Venom Snare` (`1.0x` when Druid Wildcraft OFF).
 * @param {number} templateIndex
 * @param {number} baseCount
 * @param {any} entity
 * @param {{ consume?: boolean, assumeResin?: boolean }} [opts]
 */
export function trapCraftBatchCount(templateIndex, baseCount = 2, entity = null, opts = {}) {
  const base = Math.max(1, Math.trunc(Number(baseCount) || 1));
  const mult = wildcraftYieldMult(entity, templateIndex, opts);
  return Math.max(1, Math.round(base * mult));
}

/**
 * Canonical lawful factory for Ranger field traps (#785..#789).
 * @param {number} templateIndex
 * @param {number} [count]
 * @param {{ ensureArt?: boolean }} [opts]
 */
export function createRangerTrap(templateIndex, count = 1, opts = {}) {
  const def = rangerTrapDef(templateIndex);
  if (!def) return null;
  if (opts.ensureArt !== false) {
    ensureTrapArchiveSpecs();
    ensureWaysItemArchiveTextures();
  }
  const stackCount = Math.max(1, Math.min(99, Math.trunc(Number(count) || 1)));
  return mintCondition(
    setItemFields({
      group: 'MiscItems',
      templateIndex: def.index,
      name: def.name,
      stackCount,
      weightInKg: def.baseWeight,
      value: def.basePrice,
      worldTextureArchive: WAYS_ITEM_ARCHIVE,
      worldTextureRecord: def.record,
      playerTextureArchive: WAYS_ITEM_ARCHIVE,
      playerTextureRecord: def.record,
    }),
  );
}

// ── Trap Arming State Machine (Mutually Exclusive with Consume & Cast) ───────

/** @type {{
 *   item: any,
 *   def: any,
 *   entity: any,
 *   elapsedS: number,
 *   durationS: number,
 *   staminaRaw: number,
 *   inCombat: boolean,
 *   targetPos: number[]|null,
 *   wildheartBoosted: boolean,
 *   forcedWildheart?: boolean,
 * } | null} */
let _arming = null;

/** True while the player is actively arming or tossing a Ranger trap. */
export const isTrapArming = () => _arming !== null;

/** Snapshot for HUD arming progress bar (`enhancedHud.js`). */
export function trapArmingState() {
  if (!_arming) return null;
  const progress01 = _arming.durationS > 0 ? Math.max(0, Math.min(1, _arming.elapsedS / _arming.durationS)) : 1;
  const name = t(_arming.def.nameKey, _arming.def.name);
  return {
    templateIndex: _arming.def.index,
    key: _arming.def.key,
    name,
    label: _arming.def.instantToss
      ? t('ways.trap.tossing', 'Tossing {name}...', { name })
      : t('ways.trap.arming', 'Arming {name}...', { name }),
    elapsedS: _arming.elapsedS,
    durationS: _arming.durationS,
    progress01,
    instantToss: _arming.def.instantToss,
  };
}

/** Cancels active trap arming without consuming the trap item. */
export function cancelTrapArming(reason = null, say = null) {
  if (!_arming) return false;
  _arming = null;
  if (reason && say) {
    say(t('ways.trap.cancelled', 'Trap placement interrupted.'));
  }
  return true;
}

/**
 * Starts arming (0.5s OOC / 1.0s combat) or tossing (0.25s instant toss) a Ranger trap.
 * Enforces mutual exclusivity with `isTacticalConsuming()` & `isTacticalCasting()`,
 * and 4-mode `combatStamina` Winded lock (`noteLockedActionAttempt()`).
 * @param {any} item
 * @param {any} entity
 * @param {{
 *   inCombat?: boolean,
 *   isOnline?: boolean,
 *   targetPos?: number[]|null,
 *   paralyzed?: boolean,
 *   staggered?: boolean,
 *   climbing?: boolean,
 *   wildheartBoosted?: boolean,
 *   say?: (msg: string) => void,
 * }} [ctx]
 */
export function beginTrapArming(item, entity, ctx = {}) {
  const def = rangerTrapDef(item);
  if (!def || !entity) return { ok: false, reason: 'invalid' };
  if (!rangerTrapsEnabled()) return { ok: false, reason: 'disabled' };
  if (ctx.isOnline) {
    const message = t('ways.trap.coopDisabled', 'Field traps are unavailable while playing online.');
    ctx.say?.(message);
    return { ok: false, reason: 'online', message };
  }
  if (_arming || isTacticalConsuming() || isTacticalCasting() || ctx.paralyzed || ctx.staggered || ctx.climbing) {
    const message = t('ways.trap.busy', 'Cannot set a trap right now.');
    ctx.say?.(message);
    return { ok: false, reason: 'busy', message };
  }
  if (Array.isArray(entity.items)) {
    const hasTrap = entity.items.some((it) => it && !it.questItem && (it === item || it.templateIndex === def.index) && (it.stackCount ?? 1) > 0);
    if (!hasTrap) {
      return { ok: false, reason: 'missing' };
    }
  }

  // 4-mode combatStamina check: Winded locks trap arming in 'combat'/'light'; 0 flat cost in 'classic'/'classicPlus'
  let staminaRaw = 0;
  if (isCombatStaminaActive()) {
    if (isStaminaWinded()) {
      noteLockedActionAttempt();
      const message = t('ways.trap.winded', 'Too winded to set a trap.');
      ctx.say?.(message);
      return { ok: false, reason: 'winded', message };
    }
    const mult = isLightStaminaOn() ? 0.6 : 1.0;
    staminaRaw = Math.max(1, Math.round(def.staminaFp * mult * FATIGUE_MULTIPLIER));
  }

  const speedMult = hasSnareWrightBoon() ? 0.75 : 1.0;
  const baseDur = def.instantToss ? def.armOocS : (ctx.inCombat ? def.armCombatS : def.armOocS);
  const durationS = Math.max(0.15, baseDur * speedMult);

  const forcedWildheart = Boolean(ctx.wildheartBoosted);
  const wildheartBoosted =
    def.index === RANGER_TRAP_TEMPLATES.huntersLure &&
    Boolean(forcedWildheart || consumeWildheartLureForTrap(entity, { consume: false }));

  _arming = {
    item,
    def,
    entity,
    elapsedS: 0,
    durationS,
    staminaRaw,
    inCombat: Boolean(ctx.inCombat),
    targetPos: Array.isArray(ctx.targetPos) ? [...ctx.targetPos] : null,
    wildheartBoosted,
    forcedWildheart,
  };

  return { ok: true, instant: def.instantToss, durationS };
}

/**
 * Crafts a batch of Ranger field traps in the field for gold parts (wrapped in Math.max(0, ...)).
 * Reuses `trapCraftBatchCount()` and grants `+4` Ranger craft deeds.
 * @param {number} templateIndex
 * @param {any} entity
 */
export function craftRangerTrap(templateIndex, entity) {
  if (!rangerTrapsEnabled() || !isWayActive('ranger')) {
    return { ok: false, reason: 'disabled', message: t('ways.trap.disabled', 'Ranger Traps are currently disabled.') };
  }
  const def = RANGER_TRAP_DEFS[templateIndex];
  if (!def) {
    return { ok: false, reason: 'bad_template', message: t('ways.trap.blocked', 'Cannot craft this trap.') };
  }
  const rank = wayRank('ranger');
  const reqRank = templateIndex === RANGER_TRAP_TEMPLATES.pitchFirepot || templateIndex === RANGER_TRAP_TEMPLATES.frostVenomSnare ? 2 : 1;
  if (rank < reqRank) {
    return { ok: false, reason: 'rank_too_low', message: t('ways.trap.needRank', 'Requires Way of the Ranger Rank {r}+.', { r: reqRank }) };
  }
  const cost = reqRank >= 2 ? 35 : 20;
  if (entity) {
    const curGold = Math.max(0, Number(entity.goldPieces) || 0);
    if (curGold < cost) {
      return { ok: false, reason: 'no_gold', message: t('ways.trap.needGold', 'Need {cost} gold for trap parts.', { cost }) };
    }
    entity.goldPieces = Math.max(0, curGold - cost);
  }
  const batch = Math.max(1, trapCraftBatchCount(templateIndex, entity));
  const item = createRangerTrap(templateIndex, batch);
  if (item && entity) {
    entity.items ??= [];
    addItem(entity.items, item);
  }
  recordWayDeed('ranger', { bucket: 'craft', amount: 4, entity });
  return {
    ok: true,
    count: batch,
    cost,
    item,
    message: t('ways.trap.crafted', 'Crafted {count}× {name} ({cost}g parts).', { count: batch, name: def.name, cost }),
  };
}

/**
 * Advances active trap arming in unpaused real time.
 * Consumes 1 trap item & spends flat combatStamina ONLY upon completion!
 * @param {number} dt
 * @param {{
 *   paused?: boolean,
 *   paralyzed?: boolean,
 *   staggered?: boolean,
 *   knockedDown?: boolean,
 *   uiOpen?: boolean,
 *   say?: (msg: string) => void,
 * }} [ctx]
 */
export function stepTrapArming(dt, ctx = {}) {
  if (!_arming) return { state: 'idle', progress01: 0 };
  if (ctx.paused || !(dt > 0)) {
    return {
      state: 'arming',
      progress01: Math.min(1, _arming.elapsedS / Math.max(0.01, _arming.durationS)),
    };
  }
  if (ctx.paralyzed || ctx.staggered || ctx.knockedDown || ctx.uiOpen || isTacticalConsuming() || isTacticalCasting()) {
    cancelTrapArming('interrupted', ctx.say);
    return { state: 'cancelled', progress01: 0, cancelled: true };
  }

  _arming.elapsedS += dt;
  if (_arming.elapsedS < _arming.durationS) {
    return {
      state: 'arming',
      progress01: Math.min(1, _arming.elapsedS / Math.max(0.01, _arming.durationS)),
    };
  }

  // Commit: consume 1 trap from inventory & spend flat stamina (if combat/light)
  const done = _arming;
  _arming = null;
  const list = Array.isArray(done.entity?.items) ? done.entity.items : null;
  if (list) {
    const idx = list.indexOf(done.item);
    if (idx >= 0) {
      if ((done.item.stackCount ?? 1) > 1) done.item.stackCount -= 1;
      else list.splice(idx, 1);
    } else {
      // Fallback: match by templateIndex if item reference shifted
      const foundIdx = list.findIndex((it) => it && it.templateIndex === done.def.index && !it.questItem);
      if (foundIdx >= 0) {
        if ((list[foundIdx].stackCount ?? 1) > 1) list[foundIdx].stackCount -= 1;
        else list.splice(foundIdx, 1);
      } else {
        return { state: 'cancelled', progress01: 0, cancelled: true };
      }
    }
  }
  if (done.staminaRaw > 0 && isCombatStaminaActive()) {
    done.entity.fatigue = Math.max(0, (done.entity.fatigue ?? 0) - done.staminaRaw);
    noteStaminaSpend(done.entity, done.staminaRaw, { triggerWinded: true, combatAction: done.inCombat });
  }

  let finalWildheartBoosted = false;
  if (done.wildheartBoosted && done.def.index === RANGER_TRAP_TEMPLATES.huntersLure) {
    const spent = consumeWildheartLureForTrap(done.entity, { consume: true });
    finalWildheartBoosted = spent || Boolean(done.forcedWildheart);
  }
  return {
    state: 'completed',
    progress01: 1,
    completed: true,
    trapItem: done.item,
    def: done.def,
    targetPos: done.targetPos,
    wildheartBoosted: finalWildheartBoosted,
  };
}

registerWaysCleanupHandler('rangerTraps:arming', (scope) => {
  if (scope === 'all' || scope === 'scene' || scope === 'restore' || scope === 'ranger') {
    _arming = null;
  }
});
