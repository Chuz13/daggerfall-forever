// @ts-check
// Apotheosis cycle-free live combat, vitals, and rebirth primitives.
// Imports only leaf modules (`skills.js`, `statMods.js`) so chargen, formulas,
// effects, and playerEntity consume god vitals and rebirth without ESM cycles.

import { SKILLS, realSkillValue } from '../skills.js';
import { getAllCustomSkills } from '../skills/skillRegistry.js';
import { FATIGUE_MULTIPLIER, maxFatigue } from '../statMods.js';
import { t } from '../textManager.js';

export const APOTHEOSIS_BASE_HP_BONUS = 500;
export const APOTHEOSIS_BASE_MP_BONUS = 500;
export const APOTHEOSIS_BASE_FATIGUE_POINTS = 500;
export const APOTHEOSIS_REBIRTH_MINUTES = 1440; // 1 full in-game day
export const SHADOW_DAMAGE_RESIST_MULT = 0.3;   // 70% mitigation on resisted skills/schools

export const APOTHEOSIS_FAITH_BASE_MAX = 1000;
export const APOTHEOSIS_INITIAL_FAITH = 500;
export const APOTHEOSIS_REBIRTH_FAITH_COST = 150;
export const APOTHEOSIS_PORTFOLIO_SWITCH_COST = 250;
export const APOTHEOSIS_PORTFOLIO_ALTAR_SWITCH_COST = 125;
export const APOTHEOSIS_COMMUNION_DURATION_MINUTES = 1440;
export const APOTHEOSIS_COMMUNION_FAITH_BONUS_PCT = 15;
export const APOTHEOSIS_PORTFOLIO_SWITCH_COOLDOWN_DAYS = 30;
export const APOTHEOSIS_PORTFOLIO_SWITCH_COOLDOWN_MINUTES = APOTHEOSIS_PORTFOLIO_SWITCH_COOLDOWN_DAYS * 1440;
export const APOTHEOSIS_CHAMPION_DURATION_MINUTES = 1440;
export const APOTHEOSIS_MYTHIC_DECAY_FLAT = 15;
export const APOTHEOSIS_MAX_APOSTASY = 5;
export const APOTHEOSIS_APOSTASY_FAITH_PENALTY_PCT = 10;
export const APOTHEOSIS_WITNESS_ALIGNED_INFLUENCE = 1.5;
export const APOTHEOSIS_WITNESS_ALIGNED_CROWD_INFLUENCE = 2.5;
export const APOTHEOSIS_WITNESS_OPPOSED_INFLUENCE = -2.0;
export const APOTHEOSIS_WITNESS_OPPOSED_CROWD_INFLUENCE = -3.0;
export const APOTHEOSIS_PREACH_DAILY_CAP = 5;
export const APOTHEOSIS_PREACH_FAITH_SUCCESS = 15;
export const APOTHEOSIS_PREACH_FAITH_CRIT = 25;
export const APOTHEOSIS_PREACH_INFLUENCE_SUCCESS = 1.0;
export const APOTHEOSIS_PREACH_INFLUENCE_CRIT = 2.0;
export const APOTHEOSIS_CHAMPION_AURA_RANGE = 14;
export const CHAMPION_HEALTH = 2;
export const CHAMPION_DAMAGE = 1.25;
export const SWORN_HEALTH_PER_RANK = 0.25;
export const SWORN_DAMAGE_PER_RANK = 0.1;

export const APOTHEOSIS_FLASH_HOLD_S = 0.45;
export const APOTHEOSIS_FLASH_FADE_S = 1.6;
export const APOTHEOSIS_FLASH_RGB = Object.freeze([1.0, 0.94, 0.72]);

export const APOTHEOSIS_MARTIAL_SKILLS = Object.freeze([
  SKILLS.ShortBlade,
  SKILLS.LongBlade,
  SKILLS.HandToHand,
  SKILLS.Axe,
  SKILLS.BluntWeapon,
  SKILLS.Archery,
]);

export const APOTHEOSIS_MAGIC_SKILLS = Object.freeze([
  SKILLS.Destruction,
  SKILLS.Restoration,
  SKILLS.Illusion,
  SKILLS.Alteration,
  SKILLS.Thaumaturgy,
  SKILLS.Mysticism,
]);

const PORTFOLIO_WAR = 'war';
const PORTFOLIO_MAGIC = 'magic';
const PORTFOLIO_SHADOWS = 'shadows';
const PORTFOLIO_ORDER = 'order';

const NEGATIVE_REBIRTH_EFFECT_KINDS = new Set([
  'poison',
  'disease',
  'drainAttribute',
  'drainSkill',
  'paralyze',
  'silenced',
  'continuousDamage',
  'continuousDamageSpellPoints',
  'continuousDamageFatigue',
  'transferHealth',
  'transferAttribute',
]);

let _activePlayerRef = null;
let _rebirthHook = null;
let _rebirthFailedHook = null;

const _eventHandlers = new Map();
const _aurbisRuntime = {
  executeCommand: null,
  findItemTemplate: null,
  getSceneContext: null,
  getWorldMinutes: null,
};

const _screenFlash = {
  active: false,
  elapsed: 0,
  alpha: 0,
};

/** Registers the runtime player entity reference for zero-arg weaponDamageMods lookups. */
export function setActiveApotheosisPlayer(entity) {
  _activePlayerRef = entity ?? null;
}

/** Returns the currently active player entity registered with Apotheosis. */
export function getActiveApotheosisPlayer() {
  return _activePlayerRef;
}

/**
 * Returns the dynamic maximum Faith capacity for a god.
 * Starts at APOTHEOSIS_FAITH_BASE_MAX (1000) in Stage 2 and scales via `cultFaithBonus` in Stage 3.
 */
export function getFaithMax(entityOrState) {
  const st = entityOrState?.apotheosis && typeof entityOrState.apotheosis === 'object'
    ? entityOrState.apotheosis
    : entityOrState;
  const cultBonus = Number(st?.cultFaithBonus);
  const safeBonus = Number.isFinite(cultBonus) && cultBonus > 0 ? Math.trunc(cultBonus) : 0;
  return APOTHEOSIS_FAITH_BASE_MAX + safeBonus;
}

/** Registers a cycle-free leaf event handler for Apotheosis Stage 2 subsystems. */
export function registerApotheosisEventHandler(eventName, fn) {
  if (!eventName) return;
  if (typeof fn === 'function') _eventHandlers.set(String(eventName), fn);
  else _eventHandlers.delete(String(eventName));
}

/** Emits a leaf-safe runtime event to Stage 2 handlers if registered. */
export function notifyApotheosisEvent(eventName, payload = {}) {
  const fn = _eventHandlers.get(String(eventName));
  if (typeof fn !== 'function') return null;
  try {
    return fn(payload);
  } catch {
    return null;
  }
}

/** Registers runtime bridges from consoleCommands/scenes without introducing ESM import cycles.
 * @param {Record<string, any>} [patch] */
export function registerAurbisRuntime(patch = {}) {
  if (!patch || typeof patch !== 'object') return;
  if (typeof patch.executeCommand === 'function') _aurbisRuntime.executeCommand = patch.executeCommand;
  if (typeof patch.findItemTemplate === 'function') _aurbisRuntime.findItemTemplate = patch.findItemTemplate;
  if (typeof patch.getSceneContext === 'function') _aurbisRuntime.getSceneContext = patch.getSceneContext;
  if (typeof patch.getWorldMinutes === 'function') _aurbisRuntime.getWorldMinutes = patch.getWorldMinutes;
}

/** Returns the current Scroll of Aurbis runtime bridges. */
export function getAurbisRuntime() {
  return _aurbisRuntime;
}

/** Returns true if entity has completed Apotheosis and ascended as a god. */
export function isAscendedGod(entity) {
  const apo = entity?.apotheosis;
  return Boolean(apo && (apo.ascended === true || apo.stage === 'ascended'));
}

/** Returns true if entity has achieved Pax Amaranth (Supreme God of Tamriel). */
export function isSupremeGod(entity) {
  return Boolean(isAscendedGod(entity) && entity?.apotheosis?.endgame?.supremeGod === true);
}

/**
 * Returns true if the ascended god holds `portfolioId` — either as their chosen
 * Portfolio or because they have achieved Pax Amaranth (all 4 Portfolios active).
 */
export function hasPortfolio(entity, portfolioId) {
  if (!isAscendedGod(entity) || !portfolioId) return false;
  if (entity?.apotheosis?.endgame?.supremeGod === true) return true;
  return entity?.apotheosis?.portfolio === portfolioId;
}

/** Base god max-health gift (+500 HP), mirroring Lichdom's live getter seam. */
export function apotheosisHpOf(entity) {
  return isAscendedGod(entity) ? APOTHEOSIS_BASE_HP_BONUS : 0;
}

/** Base god max-magicka gift (+500 MP), mirroring Lichdom's live getter seam. */
export function apotheosisMpOf(entity) {
  return isAscendedGod(entity) ? APOTHEOSIS_BASE_MP_BONUS : 0;
}

/** Base god max-fatigue gift (+500 displayed stamina * 64 = +32000 raw fatigue). */
export function apotheosisFatigueOf(entity) {
  return isAscendedGod(entity) ? APOTHEOSIS_BASE_FATIGUE_POINTS * FATIGUE_MULTIPLIER : 0;
}

/**
 * Computes real entityMods channels for an ascended god's currently selected Portfolio.
 * Returns null when the entity is not ascended or has no portfolio yet.
 */
export function computeApotheosisPortfolioMods(entity) {
  if (!isAscendedGod(entity)) return null;
  if (entity?.isPlayer) _activePlayerRef = entity;
  if (isSupremeGod(entity)) {
    const skills = {
      [SKILLS.Lockpicking]: 25,
      [SKILLS.Pickpocket]: 25,
      [SKILLS.Stealth]: 25,
      [SKILLS.Backstabbing]: 25,
      [SKILLS.Dodging]: 25,
      [SKILLS.CriticalStrike]: 25,
      [SKILLS.Etiquette]: 25,
      [SKILLS.Streetwise]: 25,
      [SKILLS.Mercantile]: 25,
    };
    for (const id of APOTHEOSIS_MAGIC_SKILLS) skills[id] = 25;
    return {
      stats: {
        strength: 15,
        endurance: 15,
        intelligence: 20,
        willpower: 20,
        agility: 20,
        speed: 20,
        personality: 20,
        luck: 20,
      },
      statMax: {
        strength: 15,
        endurance: 15,
        intelligence: 20,
        willpower: 20,
        agility: 20,
        speed: 20,
        personality: 20,
        luck: 20,
      },
      armorParts: [15, 15, 15, 15, 15, 15, 15],
      fatigueLess: 25,
      magicka: 250,
      fallLess: 50,
      skills,
      resist: { magic: 50, fire: 25, frost: 25, shock: 25, poison: 25 },
      standing: [25, 25, 25, 25, 25],
    };
  }
  const portfolio = entity?.apotheosis?.portfolio;
  if (!portfolio) return null;

  if (portfolio === PORTFOLIO_WAR) {
    return {
      stats: { strength: 15, endurance: 15 },
      statMax: { strength: 15, endurance: 15 },
      armorParts: [15, 15, 15, 15, 15, 15, 15],
      fatigueLess: 25,
    };
  }

  if (portfolio === PORTFOLIO_MAGIC) {
    const skills = {};
    for (const id of APOTHEOSIS_MAGIC_SKILLS) skills[id] = 25;
    return {
      stats: { intelligence: 20, willpower: 20 },
      statMax: { intelligence: 20, willpower: 20 },
      magicka: 250,
      skills,
      resist: { magic: 25 },
    };
  }

  if (portfolio === PORTFOLIO_SHADOWS) {
    return {
      stats: { agility: 20, speed: 20 },
      statMax: { agility: 20, speed: 20 },
      skills: {
        [SKILLS.Lockpicking]: 25,
        [SKILLS.Pickpocket]: 25,
        [SKILLS.Stealth]: 25,
        [SKILLS.Backstabbing]: 25,
        [SKILLS.Dodging]: 25,
        [SKILLS.CriticalStrike]: 25,
      },
      fallLess: 50,
    };
  }

  if (portfolio === PORTFOLIO_ORDER) {
    return {
      stats: { personality: 20, luck: 20 },
      statMax: { personality: 20, luck: 20 },
      skills: {
        [SKILLS.Etiquette]: 25,
        [SKILLS.Streetwise]: 25,
        [SKILLS.Mercantile]: 25,
      },
      resist: { magic: 25, fire: 25, frost: 25, shock: 25, poison: 25 },
      standing: [25, 25, 25, 25, 25],
    };
  }

  return null;
}

/**
 * Portfolio of War weapon damage bonus (+15%) for registerWeaponDamageMod.
 * Falls back cleanly to unchanged damage when the active player is not War-ascended.
 */
export function apotheosisWeaponDamageMod(weapon, damage, entityOverride = undefined) {
  const actor = entityOverride !== undefined ? entityOverride : _activePlayerRef;
  if (!(damage > 0)) return damage;
  let out = damage;
  if (hasPortfolio(actor, PORTFOLIO_WAR)) {
    out = Math.max(1, Math.round(out * 1.15));
  }
  if (weapon?.apotheosisGodWeapon === true) {
    out = Math.max(1, Math.round(out * 1.75) + 25);
  }
  return out;
}

/** Localized special-bonus lines shown on the Sovereign Godly Weapon's inventory/info card. */
export function sovereignWeaponCardLines(item) {
  if (!item?.apotheosisGodWeapon) return [];
  return [
    t('apotheosis.endgame.wpnTierLine', 'Sovereign Relic (Pax Amaranth)'),
    t('apotheosis.endgame.wpnDmgLine', '×1.75 + 25 Weapon Damage'),
    t('apotheosis.endgame.wpnHitLine', '+25 Chance to Hit'),
    t('apotheosis.endgame.wpnUnbreakableLine', 'Unbreakable · Weightless · Bound'),
  ];
}

function topSkillsOver100OrMax(entity, candidates) {
  const over100 = [];
  let bestId = candidates[0] ?? null;
  let bestVal = -Infinity;
  for (const id of candidates) {
    const val = realSkillValue(entity, id);
    if (val > 100) over100.push(id);
    if (val > bestVal) {
      bestVal = val;
      bestId = id;
    }
  }
  if (over100.length > 0) return over100;
  return bestId != null ? [bestId] : [];
}

/**
 * Anti-abuse resistance snapshot for Shadow of the Agent:
 * takes ALL martial skills > 100 AND ALL magic schools > 100;
 * if none exceed 100 in a category, falls back to the highest skill in that category.
 */
export function computeShadowResistProfile(entity) {
  const activeCustom = getAllCustomSkills({ activeOnly: true });
  const martialCandidates = [
    ...APOTHEOSIS_MARTIAL_SKILLS,
    ...activeCustom.filter((d) => d.category === 'combat').map((d) => d.id),
  ];
  const magicCandidates = [
    ...APOTHEOSIS_MAGIC_SKILLS,
    ...activeCustom.filter((d) => d.isMagic || d.category === 'magic').map((d) => d.id),
  ];
  const martialSkills = topSkillsOver100OrMax(entity, martialCandidates);
  const magicSchools = topSkillsOver100OrMax(entity, magicCandidates);
  const allSkills = [...new Set([...martialSkills, ...magicSchools])];
  return {
    martialSkills,
    magicSchools,
    allSkills,
    multiplier: SHADOW_DAMAGE_RESIST_MULT,
  };
}

/**
 * Checks whether a given skill ID or school ID is resisted by a target's Shadow profile.
 * Supports dual-school signature arrays returned by castSchool/pathCastSchool.
 */
export function isShadowResistedSkill(target, skillOrSchool) {
  const profile = target?.shadowResist;
  const list = profile?.allSkills;
  if (!target?.shadowBoss || !Array.isArray(list) || !list.length || skillOrSchool == null) {
    return false;
  }
  const isKey = (s) => Number.isInteger(s) || (typeof s === 'string' && s.length > 0);
  if (Array.isArray(skillOrSchool)) {
    return skillOrSchool.some((s) => isKey(s) && list.includes(s));
  }
  return isKey(skillOrSchool) && list.includes(skillOrSchool);
}

/**
 * Applies Shadow of the Agent damage mitigation (70% reduction) for martial attacks
 * and spell schools covered by target.shadowResist.
 */
export function mitigateShadowDamage(damage, { target = null, skillId = null, schoolId = null } = {}) {
  if (!(damage > 0) || !target?.shadowBoss || !target?.shadowResist) return damage;
  if (isShadowResistedSkill(target, skillId) || isShadowResistedSkill(target, schoolId)) {
    return Math.max(1, Math.round(damage * SHADOW_DAMAGE_RESIST_MULT));
  }
  return damage;
}

/** Registers the scene-host handler that advances world time (+1 day) and clears nearby threats on god rebirth. */
export function setApotheosisRebirthHook(fn) {
  _rebirthHook = typeof fn === 'function' ? fn : null;
}

/** Registers a callback invoked when divine rebirth is skipped due to insufficient Faith. */
export function setApotheosisRebirthFailedHook(fn) {
  _rebirthFailedHook = typeof fn === 'function' ? fn : null;
}

/** Triggers the golden-white full-screen flash overlay on divine rebirth. */
export function triggerApotheosisScreenFlash(_intensity = 1) {
  _screenFlash.active = true;
  _screenFlash.elapsed = 0;
  _screenFlash.alpha = 1;
}

/** Triggers golden-white flash (canvas + DOM overlay so Pause menus see it) and Arena fanfare sound. */
export function triggerApotheosisCelebration() {
  triggerApotheosisScreenFlash(1);
  try {
    getAurbisRuntime().getSceneContext?.()?.playFanfare?.();
  } catch { /* ignore */ }
  const doc = globalThis.document;
  if (doc?.body) {
    try {
      const ov = doc.createElement('div');
      ov.style.cssText = 'pointer-events:none;position:fixed;inset:0;z-index:99999;background:rgb(255,240,184);opacity:1;transition:opacity 1.2s ease-out;';
      doc.body.appendChild(ov);
      setTimeout(() => { ov.style.opacity = '0'; }, 500);
      setTimeout(() => { ov.remove(); }, 1800);
    } catch { /* ignore */ }
  }
}

/** Advances and returns the current golden-white flash overlay alpha in [0, 1]. */
export function tickApotheosisScreenFlash(dt) {
  if (!_screenFlash.active) return 0;
  const step = Number.isFinite(dt) && dt > 0 ? dt : 0;
  _screenFlash.elapsed += step;
  if (_screenFlash.elapsed <= APOTHEOSIS_FLASH_HOLD_S) {
    _screenFlash.alpha = 1;
    return 1;
  }
  const fadeElapsed = _screenFlash.elapsed - APOTHEOSIS_FLASH_HOLD_S;
  if (fadeElapsed >= APOTHEOSIS_FLASH_FADE_S) {
    _screenFlash.active = false;
    _screenFlash.elapsed = 0;
    _screenFlash.alpha = 0;
    return 0;
  }
  _screenFlash.alpha = Math.max(0, 1 - fadeElapsed / APOTHEOSIS_FLASH_FADE_S);
  return _screenFlash.alpha;
}

export function getApotheosisFlashState() {
  return {
    active: _screenFlash.active,
    alpha: _screenFlash.alpha,
    elapsed: _screenFlash.elapsed,
    rgb: APOTHEOSIS_FLASH_RGB,
    rgba: [APOTHEOSIS_FLASH_RGB[0], APOTHEOSIS_FLASH_RGB[1], APOTHEOSIS_FLASH_RGB[2], _screenFlash.alpha],
  };
}

/**
 * Intercepts physical death of an ascended god (unconditionally, even when online
 * respawn prefs are disabled). Manifests right on the spot after 1 in-game day:
 * - Restores health, magicka, fatigue to maximum
 * - Ends negative active effects cleanly
 * - Triggers the golden-white rebirth flash
 * - Invokes the host rebirth hook to advance +1440m and despawn live foes without kill credit.
 */
export function reconstituteAscendedGod(entity, options = {}) {
  if (!isAscendedGod(entity)) {
    return { reconstituted: false, reason: 'Not an ascended god' };
  }

  if (!entity.apotheosis || typeof entity.apotheosis !== 'object') {
    entity.apotheosis = { ascended: true, stage: 'ascended', rebirthCount: 0, faith: APOTHEOSIS_INITIAL_FAITH };
  }
  if (entity.apotheosis.faith == null || !Number.isFinite(Number(entity.apotheosis.faith))) {
    entity.apotheosis.faith = APOTHEOSIS_INITIAL_FAITH;
  }

  const free = options?.free === true;
  const curFaith = Math.max(0, Math.trunc(Number(entity.apotheosis.faith) || 0));
  if (!free && curFaith < APOTHEOSIS_REBIRTH_FAITH_COST) {
    try {
      _rebirthFailedHook?.(entity, {
        faith: curFaith,
        required: APOTHEOSIS_REBIRTH_FAITH_COST,
        ...options,
      });
    } catch {
      /* rebirth notification failure never blocks fallback death flow */
    }
    return {
      reconstituted: false,
      insufficientFaith: true,
      faith: curFaith,
      required: APOTHEOSIS_REBIRTH_FAITH_COST,
      reason: 'Insufficient Faith for Divine Rebirth',
    };
  }

  const faithSpent = free ? 0 : APOTHEOSIS_REBIRTH_FAITH_COST;
  entity.apotheosis.faith = Math.max(0, curFaith - faithSpent);

  const restoreVitals = () => {
    const maxHp = Math.max(1, Number(entity.maxHealth ?? 100));
    entity.health = maxHp;
    if (typeof entity.currentHealth === 'number') entity.currentHealth = maxHp;
    entity.magicka = Math.max(0, Number(entity.maxMagicka ?? 100));
    const rawMaxFatigue = Number(entity.maxFatigue);
    const computedMaxFatigue = Number.isFinite(rawMaxFatigue) && rawMaxFatigue > 0 ? rawMaxFatigue : maxFatigue(entity);
    const fullFatigue = Number.isFinite(computedMaxFatigue) && computedMaxFatigue > 0 ? computedMaxFatigue : 1000;
    entity.fatigue = fullFatigue;
    if (typeof entity.bleeding === 'number') entity.bleeding = 0;
  };
  restoreVitals();

  if (Array.isArray(entity.activeEffects)) {
    for (const eff of entity.activeEffects) {
      if (eff && NEGATIVE_REBIRTH_EFFECT_KINDS.has(eff.kind) && !eff.infection) {
        eff.ended = true;
      }
    }
  }
  if (entity.stats && typeof entity.stats === 'object') {
    for (const k of Object.keys(entity.stats)) {
      if (typeof entity.stats[k] === 'number' && entity.stats[k] <= 0) {
        entity.stats[k] = 1;
      }
    }
  }

  entity.apotheosis.rebirthCount = (entity.apotheosis.rebirthCount ?? 0) + 1;

  triggerApotheosisScreenFlash();

  let hostResult = null;
  const hook = typeof options?.onRebirth === 'function' ? options.onRebirth : _rebirthHook;
  if (typeof hook === 'function') {
    try {
      hostResult = hook(entity, { ...options, minutesAdvanced: APOTHEOSIS_REBIRTH_MINUTES });
    } catch (e) {
      console.error('[apotheosis] divine rebirth hook failed:', e);
    }
  }

  // Re-apply full vitals after the +1 day advance so 24h awake/survival ticks don't drain respawn fatigue
  restoreVitals();

  return {
    reconstituted: true,
    minutesAdvanced: APOTHEOSIS_REBIRTH_MINUTES,
    daysAdvanced: 1,
    rebirthCount: entity.apotheosis.rebirthCount,
    faithSpent,
    faithRemaining: entity.apotheosis.faith,
    hostResult,
  };
}

/**
 * Shifts all Apotheosis day/minute timestamps forward by `deltaMinutes` (default 43200 = 30 days)
 * strictly BEFORE `playerTicker.advance(43200)` during God-Lich reconstitution so the 30-day
 * slumber neither triggers retroactive Mythic Decay nor expires active edicts, sieges, truces,
 * petitions, communion buffs, road blessings, or divine wars.
 * Anchors null `lastFaithDecayDay` / `lastPantheonTickDay` to `beforeDay` before adding `deltaDays`.
 * @param {any} entity
 * @param {number} beforeMinutes
 * @param {number} [deltaMinutes=43200]
 * @returns {boolean}
 */
export function shiftApotheosisTimersForLichRespawn(entity, beforeMinutes, deltaMinutes = 43200) {
  const apo = entity?.apotheosis;
  if (!apo || typeof apo !== 'object') return false;
  const mins = Number(deltaMinutes);
  if (!Number.isFinite(mins) || mins <= 0) return false;
  const beforeMin = Number.isFinite(Number(beforeMinutes)) ? Math.floor(Number(beforeMinutes)) : 0;
  const beforeDay = Math.floor(beforeMin / 1440);
  const deltaDays = Math.floor(mins / 1440);

  /** @param {any} obj @param {string} key */
  const shiftMin = (obj, key) => {
    if (obj && typeof obj === 'object' && Number.isFinite(obj[key]) && obj[key] > 0) {
      obj[key] += mins;
    }
  };
  /** @param {any} obj @param {string} key @param {boolean} [anchorIfNull] */
  const shiftDay = (obj, key, anchorIfNull = false) => {
    if (!obj || typeof obj !== 'object') return;
    if (Number.isFinite(obj[key])) {
      obj[key] += deltaDays;
    } else if (anchorIfNull && obj[key] == null) {
      obj[key] = beforeDay + deltaDays;
    }
  };

  // Top-level Apotheosis timestamps
  shiftDay(apo, 'lastFaithDecayDay', true);
  shiftDay(apo, 'lastFaithGainDay', false);
  shiftDay(apo, 'witnessMiracleDay', false);
  shiftDay(apo, 'donationFaithDay', false);
  shiftMin(apo, 'lastPortfolioSwitchMinutes');

  // Timed buffs
  shiftMin(apo.communionBuff, 'startedAtMinutes');
  shiftMin(apo.communionBuff, 'expiresAtMinutes');
  shiftMin(apo.roadBlessing, 'grantedAtMinutes');
  shiftMin(apo.roadBlessing, 'expiresAtMinutes');

  // Pantheon diplomacy & wars
  const pantheon = apo.pantheon;
  if (pantheon && typeof pantheon === 'object') {
    shiftDay(pantheon, 'lastPantheonTickDay', true);
    if (pantheon.deities && typeof pantheon.deities === 'object') {
      for (const entry of Object.values(pantheon.deities)) {
        shiftMin(entry, 'graceUntilMinutes');
        shiftMin(entry, 'truceUntilMinutes');
        shiftDay(entry, 'lastOfferingDay', false);
      }
    }
    if (Array.isArray(pantheon.activeGodWars)) {
      for (const war of pantheon.activeGodWars) {
        shiftDay(war, 'startedDay', false);
        shiftDay(war, 'expiresDay', false);
      }
    }
  }

  // Cult sites, sieges, edicts, petitions & skirmish cooldowns
  const cult = apo.cult;
  if (cult && typeof cult === 'object') {
    shiftDay(cult, 'lastSiegeStartedDay', false);
    shiftDay(cult, 'preachDay', false);
    shiftMin(cult, 'lastPetitionAtMinutes');
    shiftMin(cult, 'lastChampionHuntMinutes');
    shiftMin(cult, 'lastWarSkirmishMinutes');
    if (cult.petition && typeof cult.petition === 'object') {
      shiftMin(cult.petition, 'createdAtMinutes');
      shiftMin(cult.petition, 'expiresAtMinutes');
    }
    if (cult.edicts && typeof cult.edicts === 'object') {
      for (const edict of Object.values(cult.edicts)) {
        shiftDay(edict, 'issuedDay', false);
        shiftMin(edict, 'issuedAtMinutes');
        shiftMin(edict, 'expiresAtMinutes');
      }
    }
    if (cult.sites && typeof cult.sites === 'object') {
      for (const site of Object.values(cult.sites)) {
        if (!site || typeof site !== 'object') continue;
        shiftMin(site, 'bashCooldownUntilMinutes');
        shiftMin(site, 'branchCooldownUntilMinutes');
        if (site.siege && typeof site.siege === 'object') {
          shiftMin(site.siege, 'startedAtMinutes');
          shiftMin(site.siege, 'expiresAtMinutes');
        }
      }
    }
  }
  return true;
}
