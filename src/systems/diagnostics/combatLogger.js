// ═══════════════════════════════════════════════════════════════════
// COMBAT ENCOUNTER & RESOLUTION DIAGNOSTIC LOGGER (Daggerfall Forever)
//
// Automatically collects and structures deep combat telemetry:
// - Encounter lifecycle (start on first blow, auto-save on end via timeout/victory/death)
// - Dice rolls: toHit probability stacks, raw d100 rolls, critical strikes
// - Damage breakdown: base dice rolls, strength bonuses, material multipliers,
//   resistances/weaknesses, elite/mentor scaling, tell/poise multipliers
// - Damage absorption: shield deflection, armor mitigation, spell absorption, Active Block
// - Hooks and mods triggered: PCAAO, Roleplay & Realism, Weapons Reforged,
//   Ring of Namira, special on-hit status effects (sunder, fatigue drain, diseases)
// - Spawner context: connects engaged enemies to their encounter creation origins
// - Automatically rotates to retain the last 5 combat logs in logs/combat/
// ═══════════════════════════════════════════════════════════════════

import { playerEntity } from '../../characters/playerEntity.js';
import { getPref } from '../uiPrefs.js';
import { FORK_FLAGS } from '../../config/forkFlags.js';
import { formulaOverride } from '../../combat/formulas.js';
import { pcaaoModules } from '../../combat/pcaao.js';
import { getEncounterInfo } from './encounterLogger.js';
import { onModEvent } from '../mods/modEventBus.js';
import { recordTimelineEvent } from './eventTimeline.js';
import { isRacialOverhaulEnabled } from '../racialOverhaulData.js';
import { isSpellswordStance } from '../racialOverhaul.js';
import { SKILLS } from '../skills.js';
import { maxFatigue } from '../statMods.js';
import { equipTableOf, EQUIP_SLOTS } from '../equip.js';
import { worldMinutes } from '../worldTick.js';
import { FEATURES, resolveControl } from '../features.js';
import { difficultyPresetNow } from '../difficultyPresets.js';
import { combatFeelPresetNow } from '../combatFeelPresets.js';

const INACTIVITY_TIMEOUT_MS = 6000;
const BLOCK_MATCH_WINDOW_MS = 500;
const BODY_PART_SLOTS = [
  EQUIP_SLOTS.Head,
  EQUIP_SLOTS.RightArm,
  EQUIP_SLOTS.LeftArm,
  EQUIP_SLOTS.ChestArmor,
  EQUIP_SLOTS.Gloves,
  EQUIP_SLOTS.LegsArmor,
  EQUIP_SLOTS.Feet,
];

let _combatSeq = 0;
let _inCombat = false;
let _activeEncounter = null;
let _inactivityTimer = null;

/** Live entity references for current encounter (never serialized). */
const _combatantEntities = new Map();

/**
 * Returns string name or identifier for a combatant.
 * @param {any} entity
 * @returns {string}
 */
function getCombatantId(entity) {
  if (!entity) return 'unknown';
  if (entity.isPlayer) return 'player';
  if (entity.name) return String(entity.name);
  if (entity.basics?.name) return `${entity.basics.name}_${entity.mobileType ?? 'npc'}`;
  return `entity_${entity.mobileType ?? 'unknown'}`;
}

/**
 * Reads a numeric vanilla skill whether `entity.skills` is an array (runtime) or object (mock test).
 * @param {any} skills
 * @param {number} id
 * @param {string} key
 * @returns {number|undefined}
 */
function skillAt(skills, id, key) {
  if (!skills) return undefined;
  return Array.isArray(skills) ? skills[id] : skills[key];
}

/**
 * Returns a compact copy of custom CSF skills on an entity.
 * @param {any} entity
 * @returns {Record<string, number>|null}
 */
function snapshotCustomSkills(entity) {
  const cs = entity?.customSkills;
  if (!cs || typeof cs !== 'object') return null;
  const out = {};
  for (const [k, v] of Object.entries(cs)) {
    const val = typeof v === 'number' ? v : (v && typeof v === 'object' ? v.value : undefined);
    if (Number.isFinite(val)) out[k] = val;
  }
  return Object.keys(out).length ? out : null;
}

/**
 * Resolves the worn armor piece covering `struckPart` (0..6) on the target.
 * @param {any} target
 * @param {number} struckPart
 * @returns {Record<string, any>|null}
 */
function readStruckArmorItem(target, struckPart) {
  if (!target || !Number.isInteger(struckPart) || struckPart < 0 || struckPart >= BODY_PART_SLOTS.length) {
    return null;
  }
  try {
    if (!target.equip) return null;
    const slot = BODY_PART_SLOTS[struckPart];
    const item = equipTableOf(target)?.[slot];
    if (!item) return null;
    return {
      name: item.name || item.shortName || `Armor_${item.templateIndex ?? 'unknown'}`,
      templateIndex: item.templateIndex ?? null,
      material: item.material ?? item.nativeMaterialValue ?? null,
      condition: item.currentCondition ?? item.condition ?? null,
      maxCondition: item.maxCondition ?? null,
      itemQuality: Number.isFinite(item.itemQuality) ? item.itemQuality : (item.quality ?? null),
      rarity: item.rarity ?? null,
    };
  } catch {
    return null;
  }
}

/**
 * Synthesizes concise modifier/hook summaries from `diag` when explicit arrays are empty.
 * @param {any} diag
 * @param {{ parried?: boolean, riposte?: boolean, shadowResisted?: boolean }} flags
 * @returns {{ modifiersApplied: any[], hooksTriggered: string[] }}
 */
function extractModifiersAndHooks(diag, flags = {}) {
  const explicitMods = Array.isArray(diag?.damage?.modsApplied) && diag.damage.modsApplied.length > 0
    ? diag.damage.modsApplied
    : null;
  const explicitHooks = Array.isArray(diag?.hooks) && diag.hooks.length > 0
    ? diag.hooks
    : null;

  const mods = explicitMods ? [...explicitMods] : [];
  if (!explicitMods && diag?.damage) {
    const d = diag.damage;
    if (diag.core) mods.push({ mod: 'core', value: diag.core });
    if (d.strMod) mods.push({ mod: 'strMod', amount: d.strMod });
    if (d.profDamageMod) mods.push({ mod: 'profDamageMod', amount: d.profDamageMod });
    if (d.racialDamageMod) mods.push({ mod: 'racialDamageMod', amount: d.racialDamageMod });
    if (d.matDamageMod) mods.push({ mod: 'matDamageMod', amount: d.matDamageMod });
    if (d.qualityDamageMod) mods.push({ mod: 'qualityDamageMod', amount: d.qualityDamageMod });
    if (d.critDamMulti && d.critDamMulti !== 1) mods.push({ mod: 'critDamMulti', multiplier: d.critDamMulti });
    if (d.matReqDamMulti != null && d.matReqDamMulti !== 1) mods.push({ mod: 'matReqDamMulti', multiplier: d.matReqDamMulti });
    if (d.shieldBlocked) mods.push({ mod: 'shieldBlocked', strongSpot: Boolean(d.shieldStrongSpot) });
    if (d.naturalResist && d.naturalResist !== 1) mods.push({ mod: 'naturalResist', multiplier: d.naturalResist });
    if (d.eliteScale && d.eliteScale !== 1) mods.push({ mod: 'eliteScale', multiplier: d.eliteScale });
    if (d.exhaustedMult && d.exhaustedMult !== 1) mods.push({ mod: 'exhaustedMult', multiplier: d.exhaustedMult });
    if (d.staggered) mods.push({ mod: 'staggered', applied: true });
    if (d.backstabApplied) mods.push({ mod: 'backstabApplied', applied: true });
    if (flags.shadowResisted) mods.push({ mod: 'shadowResisted', applied: true });
    if (flags.riposte) mods.push({ mod: 'riposte', applied: true });
    if (flags.parried) mods.push({ mod: 'parried', applied: true });
  }

  const hooks = explicitHooks ? [...explicitHooks] : [];
  if (!explicitHooks) {
    if (diag?.core) hooks.push(`core:${diag.core}`);
    if (diag?.damage?.shieldBlocked) hooks.push('shieldBlock');
    if (diag?.damage?.backstabApplied) hooks.push('backstab');
    if (diag?.damage?.staggered) hooks.push('stagger');
    if (diag?.damage?.critDamMulti && diag.damage.critDamMulti !== 1) hooks.push('criticalStrike');
    if (diag?.damage?.exhaustedMult && diag.damage.exhaustedMult !== 1) hooks.push('exhaustedStamina');
    if (flags.parried) hooks.push('parry');
    if (flags.riposte) hooks.push('riposte');
    if (flags.shadowResisted) hooks.push('shadowResist');
  }

  return { modifiersApplied: mods, hooksTriggered: hooks };
}

/**
 * Snapshots combatant profile (stats, skills, equipment, resistances, spawn origin).
 * @param {any} entity
 * @returns {Record<string, any>}
 */
function snapshotCombatant(entity) {
  if (!entity || typeof entity !== 'object') return {};

  if (entity.isPlayer) {
    const stats = entity.stats || {};
    const skills = entity.skills || {};
    let maxFat = entity.maxFatigue ?? 0;
    try {
      const computed = maxFatigue(entity);
      if (Number.isFinite(computed) && computed > 0) maxFat = computed;
    } catch {
      /* fallback to entity.maxFatigue */
    }
    const curFat = entity.fatigue ?? 0;
    return {
      type: 'player',
      level: entity.level ?? 1,
      race: entity.race,
      raceId: entity.raceId ?? null,
      racialOverhaul: isRacialOverhaulEnabled(),
      spellswordStance: isSpellswordStance(entity),
      gender: entity.gender,
      health: { current: entity.health, max: entity.maxHealth },
      magicka: { current: entity.magicka, max: entity.maxMagicka },
      fatigue: {
        current: curFat,
        max: maxFat,
        displayCurrent: Math.floor(curFat / 64),
        displayMax: Math.floor(maxFat / 64),
      },
      stats: {
        str: stats.strength,
        int: stats.intelligence,
        wil: stats.willpower,
        agi: stats.agility,
        end: stats.endurance,
        spd: stats.speed,
        luc: stats.luck,
      },
      relevantSkills: {
        Dodging: skillAt(skills, SKILLS.Dodging, 'Dodging'),
        CriticalStrike: skillAt(skills, SKILLS.CriticalStrike, 'CriticalStrike'),
        Backstabbing: skillAt(skills, SKILLS.Backstabbing, 'Backstabbing'),
        HandToHand: skillAt(skills, SKILLS.HandToHand, 'HandToHand'),
        ShortBlade: skillAt(skills, SKILLS.ShortBlade, 'ShortBlade'),
        LongBlade: skillAt(skills, SKILLS.LongBlade, 'LongBlade'),
        Axe: skillAt(skills, SKILLS.Axe, 'Axe'),
        BluntWeapon: skillAt(skills, SKILLS.BluntWeapon, 'BluntWeapon'),
        Archery: skillAt(skills, SKILLS.Archery, 'Archery'),
      },
      customSkills: snapshotCustomSkills(entity),
      reflexes: entity.reflexes ?? 2,
    };
  }

  // Enemy / NPC entity
  const encInfo = getEncounterInfo(entity);
  return {
    type: entity.isClass ? 'class_enemy' : 'monster',
    mobileType: entity.mobileType,
    name: entity.basics?.name || entity.name || `Mobile_${entity.mobileType}`,
    level: entity.level,
    health: { current: entity.health, max: entity.maxHealth },
    fatigue: entity.fatigue,
    armorValues: Array.isArray(entity.armorValues) ? [...entity.armorValues] : entity.armor,
    damageScale: entity.damageScale ?? 1,
    minMetalToHit: entity.basics?.minMetalToHit ?? entity.minMetalToHit ?? -1,
    team: entity.team || 'Hostile',
    elite: Boolean(entity.eliteFoe),
    champion: entity.championTrait || null,
    shadowBoss: Boolean(entity.shadowBoss),
    shadowResist: entity.shadowResist && typeof entity.shadowResist === 'object' ? { ...entity.shadowResist } : null,
    // Spawner origin linking!
    spawnOrigin: encInfo ? {
      system: encInfo.origin?.system,
      reason: encInfo.origin?.reason,
      callSite: encInfo.origin?.callSite,
      scaling: encInfo.scaling,
      placement: encInfo.placement,
    } : null,
  };
}

/**
 * Builds the gameplay and mods configuration matrix.
 * Essential for resolving bug reports on intersecting settings.
 * @returns {Record<string, any>}
 */
function buildConfigMatrix() {
  const pcaaoInstalled = Boolean(formulaOverride('calculateAttackDamage'));
  let pcaaoActiveModules = null;
  if (pcaaoInstalled) {
    try {
      pcaaoActiveModules = pcaaoModules();
    } catch {
      /* ignore */
    }
  }

  const readFeatureValue = (id) => {
    try {
      const c = resolveControl(FEATURES.find((f) => f.id === id));
      return c?.read ? c.read() : getPref(c?.key);
    } catch {
      return undefined;
    }
  };
  let diffPreset = 'custom';
  let feelPreset = 'custom';
  try { diffPreset = difficultyPresetNow(readFeatureValue)?.id ?? 'custom'; } catch { /* ignore */ }
  try { feelPreset = combatFeelPresetNow(readFeatureValue)?.id ?? 'custom'; } catch { /* ignore */ }

  return {
    gameplay: {
      difficulty: getPref('difficulty') ?? 'normal',
      difficultyPreset: diffPreset,
      combatFeelPreset: feelPreset,
      fatigueMode: getPref('fatigueMode') ?? 'combat',
      activeBlock: getPref('activeBlock') ?? null,
      tacticalSpellcasting: getPref('tacticalSpellcasting') ?? null,
      tacticalConsumables: Boolean(getPref('tacticalConsumables')),
      lootRarity: Boolean(getPref('lootRarity')),
      dffArmorSkills: Boolean(getPref('dffArmorSkills')),
      dffConjuration: Boolean(getPref('dffConjuration')),
      dffChronomancy: Boolean(getPref('dffChronomancy')),
      aoeAllyFriendlyFire: Boolean(getPref('aoeAllyFriendlyFire')),
      enhancedAI: Boolean(getPref('enhancedAI')),
      retroMode: Boolean(getPref('retroMode')),
      city247: Boolean(getPref('city247')),
      racialOverhaul: isRacialOverhaulEnabled(),
    },
    mods: {
      pcaao: {
        installed: pcaaoInstalled,
        modules: pcaaoActiveModules,
      },
      roleplayRealism: {
        active: Boolean(formulaOverride('calculateWeaponToHit')),
      },
      unleveledLoot: Boolean(formulaOverride('randomMaterial')),
      forkFlags: {
        ENABLE_ARMORY: FORK_FLAGS.ENABLE_ARMORY,
        ENABLE_SHOP: FORK_FLAGS.ENABLE_SHOP,
        ENABLE_ONLINE_PLAY: FORK_FLAGS.ENABLE_ONLINE_PLAY,
      },
    },
  };
}

/**
 * Computes current world clock environment snapshot.
 * @returns {{ worldDay: number, worldHour: number, isPlayerNight: boolean }}
 */
function buildEnvironment() {
  try {
    const mins = Number(worldMinutes()) || 0;
    const worldDay = Math.floor(mins / 1440);
    const worldHour = Math.floor(((mins % 1440) + 1440) % 1440 / 60);
    const isPlayerNight = worldHour < 6 || worldHour >= 18;
    return { worldDay, worldHour, isPlayerNight };
  } catch {
    return { worldDay: 0, worldHour: 12, isPlayerNight: false };
  }
}

/**
 * Starts a new combat encounter log.
 * @param {string} [initialReason='combat_start']
 */
export function startCombatEncounter(initialReason = 'combat_start') {
  if (_inCombat && _activeEncounter) return;

  _inCombat = true;
  _combatantEntities.clear();
  if (playerEntity) _combatantEntities.set('player', playerEntity);

  const now = new Date();
  const encounterId = `enc-${now.toISOString().replace(/[:.]/g, '-')}-${String(++_combatSeq).padStart(4, '0')}`;

  _activeEncounter = {
    encounterId,
    startTime: Date.now(),
    startTimeIso: now.toISOString(),
    startReason: initialReason,
    configMatrix: buildConfigMatrix(),
    environment: buildEnvironment(),
    combatants: {
      player: snapshotCombatant(playerEntity),
    },
    events: [],
    summary: null,
  };

  recordTimelineEvent({
    cat: 'combat',
    event: 'COMBAT_START',
    data: { encounterId, reason: initialReason },
  });

  resetInactivityTimer();
}

/**
 * Reset inactivity timer for automatic encounter finalization.
 */
function resetInactivityTimer() {
  if (_inactivityTimer) {
    clearTimeout(_inactivityTimer);
    _inactivityTimer = null;
  }
  _inactivityTimer = setTimeout(() => {
    if (_inCombat) {
      endCombatEncounter('inactivity_timeout');
    }
  }, INACTIVITY_TIMEOUT_MS);
}

/**
 * Ensure combatant exists in the encounter registry and track its live entity reference.
 * @param {any} entity
 */
function ensureCombatantRegistered(entity) {
  if (!_activeEncounter || !entity) return;
  const id = getCombatantId(entity);
  _combatantEntities.set(id, entity);
  if (!_activeEncounter.combatants[id]) {
    _activeEncounter.combatants[id] = snapshotCombatant(entity);
  }
}

/**
 * Refresh live HP/MP/FP values from tracked entity references before finalizing dump.
 */
function refreshCombatantVitals() {
  if (!_activeEncounter) return;
  for (const [id, snap] of Object.entries(_activeEncounter.combatants)) {
    const live = _combatantEntities.get(id);
    if (!live || !snap) continue;
    if (snap.health && Number.isFinite(live.health)) snap.health.current = live.health;
    if (id === 'player') {
      if (snap.magicka && Number.isFinite(live.magicka)) snap.magicka.current = live.magicka;
      if (snap.fatigue && Number.isFinite(live.fatigue)) {
        snap.fatigue.current = live.fatigue;
        snap.fatigue.displayCurrent = Math.floor(live.fatigue / 64);
      }
    } else if (Number.isFinite(live.fatigue)) {
      snap.fatigue = live.fatigue;
    }
  }
}

/**
 * Record a physical / weapon / unarmed attack resolution.
 * Called from formulas.js or resolution listeners.
 * @param {object} resolution
 */
export function recordAttackResolution(resolution) {
  if (!resolution) return;

  try {
    if (!_inCombat) {
      startCombatEncounter('attack_action');
    }

    const { attacker, target, weapon, damage = 0, hit, critical, backstab, ineffective, diag } = resolution;
    const attackerId = getCombatantId(attacker);
    const targetId = getCombatantId(target);

    ensureCombatantRegistered(attacker);
    ensureCombatantRegistered(target);

    const parried = Boolean(resolution.parried || diag?.parried);
    const riposte = Boolean(resolution.riposte || diag?.riposte);
    const shadowResisted = Boolean(resolution.shadowResisted || diag?.shadowResisted);
    const blockOutcome = resolution.blockOutcome ?? diag?.blockOutcome ?? (parried ? 'parry' : null);
    const struckPart = diag?.toHit?.struckPart ?? diag?.struckPart ?? resolution.struckPart ?? -1;
    const struckArmorItem = readStruckArmorItem(target, struckPart);
    const { modifiersApplied, hooksTriggered } = extractModifiersAndHooks(diag, { parried, riposte, shadowResisted });

    const hpBefore = target?.health ?? null;
    const appliedDmg = parried ? 0 : Math.max(0, Number(damage) || 0);
    const hpAfter = hpBefore != null ? Math.max(0, hpBefore - appliedDmg) : null;

    const eventRecord = {
      t: Date.now() - (_activeEncounter?.startTime ?? Date.now()),
      type: 'physical_attack',
      attacker: attackerId,
      target: targetId,
      weaponSkill: diag?.attackSkill ?? null,
      weapon: weapon ? {
        name: weapon.name || 'Weapon',
        material: weapon.material,
        condition: weapon.currentCondition ?? weapon.condition ?? null,
        maxCondition: weapon.maxCondition ?? null,
        templateIndex: weapon.templateIndex,
        quality: Number.isFinite(weapon.itemQuality) ? weapon.itemQuality : (weapon.quality ?? null),
        rarity: weapon.rarity ?? null,
        apotheosisGodWeapon: Boolean(weapon.apotheosisGodWeapon),
      } : (attacker?.isPlayer ? 'HandToHand' : 'NaturalAttack'),
      struckPart,
      struckArmorItem,
      parried,
      riposte,
      blockOutcome,
      shadowResisted,

      // Dice and ToHit mechanics
      toHit: diag?.toHit ? {
        chanceToHitMod: diag.toHit.chanceToHitMod,
        struckPart: diag.toHit.struckPart,
        modifiers: diag.toHit.modifiers,
        finalChance: diag.toHit.finalChance,
        hitRoll: diag.toHit.hitRoll,
        isHit: diag.toHit.isHit ?? hit,
        racialToHit: diag.toHitParts?.racialToHit ?? 0,
      } : {
        isHit: Boolean(hit),
        ineffective: Boolean(ineffective),
        racialToHit: diag?.toHitParts?.racialToHit ?? 0,
      },

      // Damage calculation and mitigation
      damage: {
        rawDamage: diag?.damage?.rawDamage ?? damage,
        finalDamageDealt: appliedDmg,
        damageAbsorbed: diag?.damage?.mitigated ?? 0,
        racialDamageMod: diag?.damage?.racialDamageMod ?? 0,
        critical: Boolean(critical),
        backstab: Boolean(backstab),
        modifiersApplied,
      },

      // Side effects & hooks
      hooksTriggered,
      sideEffects: {
        equipmentWear: diag?.sideEffects?.equipmentWear || null,
        targetHealthBefore: hpBefore,
        targetHealthAfter: hpAfter,
        isKill: hpAfter != null ? hpAfter <= 0 : false,
      },
    };

    _activeEncounter?.events.push(eventRecord);
    resetInactivityTimer();

    // Check if target was killed and if all engaged non-player combatants are dead
    if (eventRecord.sideEffects.isKill && target && !target.isPlayer) {
      checkAllFoesDefeated();
    }
  } catch (err) {
    console.warn('[CombatLogger] Failed to record attack resolution:', err);
  }
}

/**
 * Patches the latest incoming player attack event with Active Block resolution data.
 * @param {{ outcome?: string, originalDamage?: number, finalDamage?: number, staminaCost?: number, guardBroken?: boolean }} payload
 */
export function recordActiveBlockOutcome(payload) {
  if (!payload || !_activeEncounter) return;
  try {
    const nowRel = Date.now() - (_activeEncounter.startTime ?? Date.now());
    const events = _activeEncounter.events;
    for (let i = events.length - 1; i >= 0; i--) {
      const ev = events[i];
      if (ev.type === 'physical_attack' && ev.target === 'player' && (nowRel - ev.t) <= BLOCK_MATCH_WINDOW_MS) {
        ev.blockOutcome = payload.outcome ?? ev.blockOutcome;
        if (payload.outcome === 'parry') ev.parried = true;
        const finalDmg = Math.max(0, Number(payload.finalDamage ?? ev.damage.finalDamageDealt) || 0);
        const origDmg = Math.max(0, Number(payload.originalDamage ?? ev.damage.finalDamageDealt) || 0);
        ev.damage.finalDamageDealt = finalDmg;
        ev.damage.blockMitigated = Math.max(0, origDmg - finalDmg);
        ev.sideEffects.staminaCost = payload.staminaCost ?? 0;
        ev.sideEffects.guardBroken = Boolean(payload.guardBroken || payload.outcome === 'guardbreak');
        if (ev.sideEffects.targetHealthBefore != null) {
          ev.sideEffects.targetHealthAfter = Math.max(0, ev.sideEffects.targetHealthBefore - finalDmg);
          ev.sideEffects.isKill = ev.sideEffects.targetHealthAfter <= 0;
        }
        break;
      }
    }
  } catch (err) {
    console.warn('[CombatLogger] Failed to record active block outcome:', err);
  }
}

/**
 * Record a magic spell cast or effect application.
 * Called from effects.js applySpell().
 * @param {object} spellData
 */
export function recordSpellApplication(spellData) {
  if (!spellData) return;

  try {
    if (!_inCombat) {
      startCombatEncounter('spell_cast');
    }

    const { spell, caster, target, damage = 0, healed = 0, absorbed = 0, reflected = false, savingThrow, diag, shadowResisted = false } = spellData;
    const casterId = getCombatantId(caster?.entity || caster);
    const targetId = getCombatantId(target);

    ensureCombatantRegistered(caster?.entity || caster);
    ensureCombatantRegistered(target);

    const hpAfter = diag?.targetHpAfter ?? target?.health;
    const eventRecord = {
      t: Date.now() - (_activeEncounter?.startTime ?? Date.now()),
      type: 'spell_application',
      caster: casterId,
      target: targetId,
      spell: {
        name: spell?.name || 'Spell',
        element: spell?.element,
        rangeType: spell?.rangeType,
      },
      shadowResisted: Boolean(shadowResisted || diag?.shadowResisted),
      effectKinds: Array.isArray(diag?.effectKinds) ? [...diag.effectKinds] : [],
      savingThrow: savingThrow || null,
      absorption: absorbed > 0 ? { absorbedPoints: absorbed } : null,
      reflection: Boolean(reflected),
      outcome: {
        damage,
        healed,
        targetHealthAfter: hpAfter,
        isKill: (hpAfter ?? 1) <= 0,
      },
    };

    _activeEncounter?.events.push(eventRecord);
    resetInactivityTimer();

    if (eventRecord.outcome.isKill && target && !target.isPlayer) {
      checkAllFoesDefeated();
    }
  } catch (err) {
    console.warn('[CombatLogger] Failed to record spell application:', err);
  }
}

/**
 * Checks if all registered enemies in the encounter have zero health (using live refs when available).
 */
function checkAllFoesDefeated() {
  if (!_activeEncounter) return;
  const foes = Object.entries(_activeEncounter.combatants).filter(([id]) => id !== 'player');
  if (
    foes.length > 0 &&
    foes.every(([id, f]) => {
      const live = _combatantEntities.get(id);
      return Boolean(live?.dead) || (live?.health ?? f.health?.current ?? 1) <= 0;
    })
  ) {
    // End combat with victory after a short delay
    setTimeout(() => {
      if (_inCombat) {
        endCombatEncounter('victory');
      }
    }, 1000);
  }
}

/**
 * Computes statistical summary of the encounter.
 * @param {object} encounter
 * @param {string} outcome
 * @returns {Record<string, any>}
 */
function computeEncounterSummary(encounter, outcome) {
  const durationMs = Date.now() - encounter.startTime;
  const events = encounter.events || [];

  let playerAttacks = 0;
  let playerHits = 0;
  let playerCrits = 0;
  let playerBackstabs = 0;
  let playerDamageDealt = 0;
  let playerDamageTaken = 0;
  let enemyAttacks = 0;
  let enemyHits = 0;
  const defeated = [];

  for (const ev of events) {
    if (ev.type === 'physical_attack') {
      if (ev.attacker === 'player') {
        playerAttacks++;
        if (ev.toHit?.isHit) playerHits++;
        if (ev.damage?.critical) playerCrits++;
        if (ev.damage?.backstab) playerBackstabs++;
        playerDamageDealt += ev.damage?.finalDamageDealt || 0;
      } else if (ev.target === 'player') {
        enemyAttacks++;
        if (ev.toHit?.isHit) enemyHits++;
        playerDamageTaken += ev.damage?.finalDamageDealt || 0;
      }
      if (ev.sideEffects?.isKill && ev.target !== 'player' && !defeated.includes(ev.target)) {
        defeated.push(ev.target);
      }
    } else if (ev.type === 'spell_application') {
      if (ev.caster === 'player') {
        playerDamageDealt += ev.outcome?.damage || 0;
      } else if (ev.target === 'player') {
        playerDamageTaken += ev.outcome?.damage || 0;
      }
      if (ev.outcome?.isKill && ev.target !== 'player' && !defeated.includes(ev.target)) {
        defeated.push(ev.target);
      }
    }
  }

  const playerAccuracy = playerAttacks > 0 ? `${Math.round((playerHits / playerAttacks) * 1000) / 10}%` : 'N/A';
  const enemyAccuracy = enemyAttacks > 0 ? `${Math.round((enemyHits / enemyAttacks) * 1000) / 10}%` : 'N/A';

  return {
    outcome,
    durationMs,
    durationSec: Math.round(durationMs / 100) / 10,
    totalEvents: events.length,
    playerCombatStats: {
      attacksTotal: playerAttacks,
      hits: playerHits,
      accuracy: playerAccuracy,
      criticalStrikes: playerCrits,
      backstabs: playerBackstabs,
      totalDamageDealt: playerDamageDealt,
      totalDamageTaken: playerDamageTaken,
    },
    enemyCombatStats: {
      attacksTotal: enemyAttacks,
      hits: enemyHits,
      accuracy: enemyAccuracy,
    },
    enemiesDefeated: defeated,
  };
}

/**
 * End the active combat encounter, generate summary, and automatically save log to disk.
 * Retains only the last 5 combat logs.
 * @param {string} [outcome='timeout']
 * @returns {Record<string, any>|null}
 */
export function endCombatEncounter(outcome = 'timeout') {
  if (!_inCombat || !_activeEncounter) return null;

  if (_inactivityTimer) {
    clearTimeout(_inactivityTimer);
    _inactivityTimer = null;
  }

  refreshCombatantVitals();
  const encounter = _activeEncounter;
  _inCombat = false;
  _activeEncounter = null;
  _combatantEntities.clear();

  encounter.summary = computeEncounterSummary(encounter, outcome);
  encounter.endTimeIso = new Date().toISOString();

  recordTimelineEvent({
    cat: 'combat',
    event: 'COMBAT_END',
    data: {
      encounterId: encounter.encounterId,
      outcome,
      eventsCount: encounter.events.length,
    },
  });

  // Persist to disk (Electron or Vite dev server)
  // Path 1: Electron Desktop
  if (globalThis.window?.daggerShell?.writeCombatLog) {
    try {
      globalThis.window.daggerShell.writeCombatLog(encounter);
      return encounter;
    } catch (e) {
      console.warn('[CombatLogger] Electron dump error:', e);
    }
  }

  // Path 2: Browser / Vite Dev Server
  if (typeof navigator !== 'undefined') {
    const jsonStr = JSON.stringify(encounter);
    let sent = false;

    if (typeof navigator.sendBeacon === 'function') {
      try {
        const blob = new Blob([jsonStr], { type: 'application/json' });
        sent = navigator.sendBeacon('/api/dev/combat-log', blob);
      } catch {
        /* fallback to fetch */
      }
    }

    if (!sent && typeof fetch === 'function') {
      fetch('/api/dev/combat-log', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: jsonStr,
        keepalive: true,
      }).catch(() => {
        /* best effort */
      });
    }
  }

  return encounter;
}

/**
 * Manual dump of the current combat encounter (e.g. for /combatdump command).
 * @param {string} [reason='manual']
 * @returns {Record<string, any>|null}
 */
export function dumpCombatLog(reason = 'manual') {
  if (_activeEncounter) {
    return endCombatEncounter(reason);
  }
  return null;
}

/**
 * Check whether an encounter is currently ongoing.
 */
export function isInCombat() {
  return _inCombat;
}

// Subscribe to combat events on the Mod Event Bus
onModEvent('combatAttackResolved', (resolution) => {
  recordAttackResolution(resolution);
}, 'dff_combat_logger');

onModEvent('combatBlockResolved', (payload) => {
  recordActiveBlockOutcome(payload);
}, 'dff_combat_logger');

onModEvent('combatSpellResolved', (payload) => {
  recordSpellApplication({
    spell: payload.spell,
    caster: payload.caster,
    target: payload.target,
    damage: payload.out?.damage ?? 0,
    healed: payload.out?.healed ?? 0,
    absorbed: payload.out?.absorbed ?? 0,
    reflected: (payload.out?.reflected ?? 0) > 0,
    shadowResisted: Boolean(payload.out?.shadowResisted || payload.diag?.shadowResisted),
    diag: payload.diag,
  });
}, 'dff_combat_logger');

onModEvent('combat:enemyKill', () => {
  checkAllFoesDefeated();
}, 'dff_combat_logger');

// Global doors for console and probes
if (typeof globalThis !== 'undefined') {
  globalThis.__dffDumpCombatLog = dumpCombatLog;
  globalThis.__dffIsInCombat = isInCombat;
}
