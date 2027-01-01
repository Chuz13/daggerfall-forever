// @ts-check
// ═══════════════════════════════════════════════════════════════════
// WAYS OF TAMRIEL — SHARED WILD-BOND CORE (W3: DRUID + RANGER)
//
// - Persisted cleanly inside modData['dff.ways'].wildBond (zero shadow state,
//   zero touches to modData['dff.parley'] or COMPANION_SLOTS = 3!)
// - MAX_WILD_BONDS = 2 (1 base at Druid or Ranger Rank I; 2 at Druid Rank IV+
//   or active Wyrd-Warden synergy)
// - Optional pack <= 12 items/beast with mandatory `delete item.equipSlot` on
//   every transfer, dismiss, overflow eviction, and toggle-OFF rescue
// - Hotbar-assignable innate power *Beast Whistle* (`way_wildbond_whistle`,
//   0 new ACTIONS keybinds!)
// - Parley ON (`parleyDialog.js` button, 0 Parley slots) AND Parley OFF
//   (`#761 Wildheart Lure` / `Calm Beast` + lightweight ChoiceWindow)
// - Camp Watch -50% rest ambush; Pet / Feed (#760) / Rename / Trust >= 80 epithets
// - Scoped partial Druid-OFF cleanup preserving Ranger's 1st beast untouched
//   and rescuing only overflow or Spriggan companions
// ═══════════════════════════════════════════════════════════════════

import { MOBILE_TYPES } from '../../characters/mobile/mobileTypes.js';
import { monsterName, GENDERS } from '../../characters/nameHelper.js';
import { addItem } from '../inventory.js';
import { registerWildBondWatchCheck } from '../survival/rest.js';
import { getPref } from '../uiPrefs.js';
import { SOUND } from '../soundClips.js';
import { t } from '../textManager.js';
import {
  waysMasterOn,
  wayFeatureOn,
  getWaysState,
  notifyWaysChanged,
  registerWaysCleanupHandler,
} from './waysStore.js';
import {
  isWayActive,
  wayRank,
  activeSynergyDef,
  recordWayDeed,
  noteDiscoverySignal,
  shiftWayHarmony,
  hasWayBoon,
} from './waysCore.js';

export const MAX_WILD_BONDS = 2;
export const WILD_BOND_MAX_PACK_ITEMS = 12;
export const WILD_BOND_PREFIX = 'wildbond:';
export const WILD_BOND_REST_MINUTES = 360; // 6 in-game hours recovery on KO
export const WAY_WILDBOND_WHISTLE_TAG = 'way_wildbond_whistle';
export const WILD_BOND_TRUST_EPITHET_MIN = 80;
export const WILD_BOND_PET_COOLDOWN_MIN = 60;
export const WILD_BOND_STANCES = Object.freeze(['follow', 'wait', 'defensive', 'aggressive']);

const LIVING_POULTICE_TEMPLATE = 760;
const WILDHEART_LURE_TEMPLATE = 761;

/** Beast mobile types eligible for Wild-Bond (excludes undead, daedra, constructs, humanoids, bosses). */
export const WILD_BOND_BEAST_MOBILES = Object.freeze(new Set([
  MOBILE_TYPES.Rat,
  MOBILE_TYPES.GiantBat,
  MOBILE_TYPES.GrizzlyBear,
  MOBILE_TYPES.SabertoothTiger,
  MOBILE_TYPES.Spider,
  MOBILE_TYPES.GiantScorpion,
  MOBILE_TYPES.Harpy,
  MOBILE_TYPES.Spriggan,
  MOBILE_TYPES.Dragonling,
  MOBILE_TYPES.Dragonling_Alternate,
  // DEX wolf / wild beast IDs when Enemy Expansion is active
  256, 257, 258, 259, 260, 261, 262, 263,
]));

const FORBIDDEN_WILD_BOND_MOBILES = Object.freeze(new Set([
  MOBILE_TYPES.SkeletalWarrior,
  MOBILE_TYPES.Zombie,
  MOBILE_TYPES.Ghost,
  MOBILE_TYPES.Mummy,
  MOBILE_TYPES.Wraith,
  MOBILE_TYPES.Vampire,
  MOBILE_TYPES.VampireAncient,
  MOBILE_TYPES.Lich,
  MOBILE_TYPES.AncientLich,
  MOBILE_TYPES.Werewolf,
  MOBILE_TYPES.Wereboar,
  MOBILE_TYPES.Daedroth,
  MOBILE_TYPES.DaedraSeducer,
  MOBILE_TYPES.DaedraLord,
  MOBILE_TYPES.FireDaedra,
  MOBILE_TYPES.FrostDaedra,
  MOBILE_TYPES.Imp,
  MOBILE_TYPES.IronAtronach,
  MOBILE_TYPES.FleshAtronach,
  MOBILE_TYPES.IceAtronach,
  MOBILE_TYPES.FireAtronach,
  MOBILE_TYPES.Gargoyle,
  MOBILE_TYPES.Centaur,
  MOBILE_TYPES.Slaughterfish,
  MOBILE_TYPES.Dreugh,
]));

const WILD_EPITHET_KEYS = Object.freeze([
  null,
  'ways.wildbond.epithet.1',
  'ways.wildbond.epithet.2',
  'ways.wildbond.epithet.3',
  'ways.wildbond.epithet.4',
  'ways.wildbond.epithet.5',
  'ways.wildbond.epithet.6',
]);

const WILD_EPITHET_DEFAULTS = Object.freeze([
  '',
  'Shadowpelt',
  'Thornjaw',
  'Windrunner',
  'Groveguard',
  'Ashfang',
  'Moonstalker',
]);

/** @type {((beast: any) => string|null) | null} */
let _standReasonProvider = null;
/** @type {(() => any) | null} */
let _playerEntityProvider = null;
/** @type {((msg: string) => void) | null} */
let _notifySink = null;

export function setWildBondStandReasonProvider(fn) {
  _standReasonProvider = typeof fn === 'function' ? fn : null;
}

export function setWildBondPlayerProvider(fn) {
  _playerEntityProvider = typeof fn === 'function' ? fn : null;
}

export function setWildBondNotifySink(fn) {
  _notifySink = typeof fn === 'function' ? fn : null;
}

export function wildBondWaitingReason(beast, { ignoreState = false } = {}) {
  if (!beast || !_standReasonProvider) return null;
  if (!ignoreState && beast.state !== 'with') return null;
  return _standReasonProvider(beast) ?? null;
}

export const isWildBondKey = (key) => typeof key === 'string' && key.startsWith(WILD_BOND_PREFIX);
export const wildBondIdOfKey = (key) => (isWildBondKey(key) ? key.slice(WILD_BOND_PREFIX.length) : null);
export const isSprigganMobile = (mobileType) => Number(mobileType) === MOBILE_TYPES.Spriggan;

// ── Live Gates & Cap Math ────────────────────────────────────────────────────

/** Live check for Druid Wild-Bond pref (`feat:dff-way-druid-wildbond`). */
export function druidWildBondPrefOn() {
  return waysMasterOn() && wayFeatureOn('druid') && getPref('dffWayDruidWildbond') !== false;
}

/** Whether Wild-Bond is enabled via either Druid (with wildbond pref) or Ranger. */
export function wildBondFeatureOn() {
  if (!waysMasterOn()) return false;
  return (wayFeatureOn('druid') && getPref('dffWayDruidWildbond') !== false) || wayFeatureOn('ranger');
}

/**
 * Current maximum simultaneous Wild-Bond companions (`0`, `1`, or `2`).
 * - `0` if neither Druid (with wildbond pref) nor Ranger is active
 * - `2` at Druid Rank IV+ OR active *Wyrd-Warden* synergy (`druid + ranger`)
 * - `1` base at Druid Rank I+ or Ranger Rank I+
 */
export function wildBondCap() {
  if (!wildBondFeatureOn()) return 0;
  const druidOn = isWayActive('druid') && getPref('dffWayDruidWildbond') !== false;
  const rangerOn = isWayActive('ranger');
  const druidR = druidOn ? wayRank('druid') : 0;
  const rangerR = rangerOn ? wayRank('ranger') : 0;
  if (druidR <= 0 && rangerR <= 0) return 0;
  if (druidR >= 4) return MAX_WILD_BONDS;
  if (druidOn && rangerOn && activeSynergyDef()?.id === 'wyrd_warden') return MAX_WILD_BONDS;
  return 1;
}

function storeWildBond() {
  const st = getWaysState();
  if (!st.wildBond || typeof st.wildBond !== 'object') {
    st.wildBond = { nextId: 1, beasts: [] };
  }
  if (!Array.isArray(st.wildBond.beasts)) st.wildBond.beasts = [];
  if (!Number.isInteger(st.wildBond.nextId) || st.wildBond.nextId < 1) {
    st.wildBond.nextId = st.wildBond.beasts.length + 1;
  }
  return st.wildBond;
}

/** Live array of active (non-dormant) bonded Wild-Bond beast records. */
export function getWildBondBeasts() {
  return storeWildBond().beasts.filter((b) => b && !b.dormant);
}

/** All persisted Wild-Bond beast records including dormant beasts preserved across toggles. */
export function getAllWildBondBeasts() {
  return storeWildBond().beasts;
}

/** Find a bonded beast by ID (`wb1`, ...). */
export function getWildBondBeast(id) {
  return getWildBondBeasts().find((b) => b.id === id) ?? null;
}

/** True when at least one bonded beast is currently at the player's side (grants `-50%` rest ambush Camp Watch). */
export function hasActiveWildBondCampWatch() {
  if (wildBondCap() <= 0) return false;
  return getWildBondBeasts().some((b) => b && b.state === 'with');
}

// ── Display & Labels ─────────────────────────────────────────────────────────

/** Display name including lore epithet when Trust >= 80 and an epithet is selected. */
export function wildBondDisplayName(beast) {
  if (!beast) return '';
  const base = String(beast.baseName || beast.name || t('ways.wildbond.defaultName', 'Wild Companion'));
  const idx = Number(beast.epithetIdx) | 0;
  if ((Number(beast.trust) || 0) >= WILD_BOND_TRUST_EPITHET_MIN && idx > 0 && idx < WILD_EPITHET_KEYS.length) {
    const ep = t(WILD_EPITHET_KEYS[idx], WILD_EPITHET_DEFAULTS[idx]);
    if (ep) return `${base} ${ep}`;
  }
  return base;
}

export function wildBondStanceLabel(stance) {
  switch (stance) {
    case 'wait':
      return t('ways.wildbond.stance.wait', 'Stay');
    case 'defensive':
      return t('ways.wildbond.stance.defensive', 'Guard');
    case 'aggressive':
      return t('ways.wildbond.stance.aggressive', 'Hunt');
    default:
      return t('ways.wildbond.stance.follow', 'Heel');
  }
}

export function wildBondTrustLabel(trust) {
  const v = Number(trust) || 0;
  if (v >= WILD_BOND_TRUST_EPITHET_MIN) return t('ways.wildbond.trust.kin', 'Kindred');
  if (v >= 60) return t('ways.wildbond.trust.loyal', 'Loyal');
  if (v >= 35) return t('ways.wildbond.trust.wary', 'Steady');
  return t('ways.wildbond.trust.skittish', 'Skittish');
}

// ── Eligibility & Bonding (Parley ON + Parley OFF) ───────────────────────────

/**
 * Checks whether a world foe (or mobileType) is a valid Wild-Bond beast candidate.
 * Strictly rejects Frontier v2 peaceful/allied roadside NPCs, companions, undead, daedra, constructs, and bosses.
 */
export function isEligibleWildBondBeast(foeOrMobile) {
  if (typeof foeOrMobile === 'number') {
    return WILD_BOND_BEAST_MOBILES.has(foeOrMobile) && !FORBIDDEN_WILD_BOND_MOBILES.has(/** @type {any} */ (foeOrMobile));
  }
  const foe = foeOrMobile;
  if (!foe || foe.dead || foe._gone) return false;
  if (foe.allied === true || foe.companion != null || foe.shipmate === true) return false;
  if (foe._frontierMeta != null || foe._frontierStronghold != null) return false;
  const ent = foe.entity ?? foe;
  if (!ent || ent.isPlayer || ent.pacifyImmune) return false;
  if (ent.staffBoss || ent.apotheosisAvatar || ent.shadowBoss || ent.elite || foe.elite) return false;
  if (ent.isClass === true) return false;
  if (ent.isUndead || ent.isConstruct || ent.isClockwork) return false;
  const mob = Number(foe.mobileType ?? ent.mobileType ?? ent.careerIndex);
  if (!Number.isInteger(mob) || FORBIDDEN_WILD_BOND_MOBILES.has(/** @type {any} */ (mob))) return false;
  if (WILD_BOND_BEAST_MOBILES.has(mob)) return true;
  // Also allow Morrowind Bestiary / DEX natural beasts explicitly tagged as Beast/Animal
  const grp = String(ent.basics?.enemyGroup ?? ent.enemyGroup ?? ent.affinity ?? '').toLowerCase();
  return grp === 'animal' || grp === 'beast' || grp === 'animals';
}

function hasItemInPack(entity, templateIndex) {
  const items = Array.isArray(entity?.items) ? entity.items : [];
  return items.some((it) => it && !it.questItem && it.templateIndex === templateIndex && (it.stackCount ?? 1) > 0);
}

function consumeOneFromPack(entity, templateIndex) {
  const items = Array.isArray(entity?.items) ? entity.items : null;
  if (!items) return false;
  const idx = items.findIndex((it) => it && !it.questItem && it.templateIndex === templateIndex && (it.stackCount ?? 1) > 0);
  if (idx < 0) return false;
  if ((items[idx].stackCount ?? 1) > 1) items[idx].stackCount -= 1;
  else items.splice(idx, 1);
  return true;
}

/**
 * Checks if `foe` can be bonded right now (works with Parley ON — 0 Parley slots — and Parley OFF).
 * @param {any} foe
 * @param {any} playerEntity
 * @param {{ usedLure?: boolean, calmed?: boolean, fromParley?: boolean }} [opts]
 */
export function canBondWildBeast(foe, playerEntity, opts = {}) {
  const cap = wildBondCap();
  if (cap <= 0) {
    return {
      ok: false,
      reason: 'inactive',
      message: t('ways.wildbond.needWay', 'Swear the Way of the Druid or the Way of the Ranger to form a Wild-Bond.'),
    };
  }
  if (!isEligibleWildBondBeast(foe)) {
    return {
      ok: false,
      reason: 'notBeast',
      message: t('ways.wildbond.notBeast', 'Only untamed beasts of the wilds can answer a Wild-Bond.'),
    };
  }
  const mob = Number(foe.mobileType ?? foe.entity?.mobileType ?? foe.entity?.careerIndex);
  if (isSprigganMobile(mob)) {
    const druidR = isWayActive('druid') && getPref('dffWayDruidWildbond') !== false ? wayRank('druid') : 0;
    if (druidR < 4) {
      return {
        ok: false,
        reason: 'sprigganRank',
        message: t('ways.wildbond.needSprigganRank', 'Only a Heartwood Keeper of the Druid Way may bond with a Spriggan.'),
      };
    }
  }
  const beasts = getWildBondBeasts();
  if (beasts.length >= cap) {
    return {
      ok: false,
      reason: 'capFull',
      message: t('ways.wildbond.capFull', 'Your Wild-Bond is already full ({cur}/{max}).', { cur: beasts.length, max: cap }),
    };
  }
  const pLvl = Math.max(1, Number(playerEntity?.level) || 1);
  const fLvl = Math.max(1, Number(foe.entity?.level) || 1);
  if (fLvl > pLvl + 4) {
    return {
      ok: false,
      reason: 'levelTooHigh',
      message: t('ways.wildbond.tooFierce', 'This beast is too fierce to heed your call yet.'),
    };
  }
  // When not invoked through Parley dialog, require either calm/pacified state OR #761 Wildheart Lure
  const isCalm = Boolean(
    opts.fromParley ||
    opts.calmed ||
    foe.ai?.isHostile === false ||
    foe._wildheartCalmUntil > 0 ||
    foe._cursedBeastCeasefire === true,
  );
  const hasLure = Boolean(opts.usedLure || hasItemInPack(playerEntity, WILDHEART_LURE_TEMPLATE));
  if (!isCalm && !hasLure) {
    return {
      ok: false,
      reason: 'hostile',
      message: t('ways.wildbond.needCalmOrLure', 'Calm the beast or offer a Wildheart Lure before forming a bond.'),
    };
  }
  return { ok: true, reason: 'ready', hasLure, message: '' };
}

function generateBeastName(foe) {
  try {
    const n = monsterName(GENDERS.Male);
    if (n && n.trim()) return n.trim();
  } catch {
    /* headless unit test fallback */
  }
  return String(foe?.entity?.name || foe?.name || t('ways.wildbond.defaultName', 'Wild Companion'));
}

/**
 * Forms a persistent Wild-Bond with `foe` inside `modData['dff.ways'].wildBond.beasts`.
 * Consumes `0` Parley slots and `0` `COMPANION_SLOTS`.
 * @param {any} foe
 * @param {any} playerEntity
 * @param {{ usedLure?: boolean, consumeLure?: boolean, calmed?: boolean, fromParley?: boolean, poacherBonus?: boolean }} [opts]
 */
export function bondWildBeast(foe, playerEntity, opts = {}) {
  const gate = canBondWildBeast(foe, playerEntity, opts);
  if (!gate.ok) return { ok: false, beast: null, message: gate.message };

  let usedLure = Boolean(opts.usedLure);
  if (opts.consumeLure && hasItemInPack(playerEntity, WILDHEART_LURE_TEMPLATE)) {
    if (consumeOneFromPack(playerEntity, WILDHEART_LURE_TEMPLATE)) usedLure = true;
  }

  const wb = storeWildBond();
  const mob = Number(foe.mobileType ?? foe.entity?.mobileType ?? MOBILE_TYPES.GrizzlyBear);
  const maxHp = Math.max(20, Math.round(Number(foe.entity?.maxHealth) || 45));
  const hp = Math.max(1, Math.min(maxHp, Math.round(Number(foe.entity?.health) || maxHp)));
  const baseTrust = 55 + (usedLure ? 15 : 0) + (opts.poacherBonus ? 15 : 0) + (hasWayBoon('druid', 'wild_kin') ? 15 : 0);
  const originWay = isWayActive('druid') && getPref('dffWayDruidWildbond') !== false ? 'druid' : 'ranger';

  const beast = {
    id: `wb${wb.nextId++}`,
    mobile: mob,
    careerIndex: Number.isInteger(foe.entity?.careerIndex) ? foe.entity.careerIndex : mob,
    isSpriggan: isSprigganMobile(mob),
    baseName: generateBeastName(foe),
    epithetIdx: 0,
    level: Math.max(1, Math.round(Number(foe.entity?.level) || 1)),
    xp: 0,
    health: hp,
    maxHealth: maxHp,
    trust: Math.min(100, baseTrust),
    lastPetMin: -9999,
    stance: 'follow',
    state: 'with',
    until: null,
    originWay,
    items: [],
  };

  wb.beasts.push(beast);
  ensureWildBondInnateAbilities(playerEntity);
  recordWayDeed(originWay, { bucket: 'field', amount: 12, entity: playerEntity });
  shiftWayHarmony(originWay, 4, { entity: playerEntity });
  noteDiscoverySignal('druid', 1);
  noteDiscoverySignal('ranger', 1);
  notifyWaysChanged();

  return {
    ok: true,
    beast,
    sound: SOUND.LevelUp,
    message: t('ways.wildbond.bonded', '{name} answers your call and walks at your side.', {
      name: wildBondDisplayName(beast),
    }),
  };
}

// ── Pack Operations (Mandatory `delete item.equipSlot` on Every Transfer!) ───

/** Adds an item into a bonded beast's saddle/pack (`<= 12` items, strips `equipSlot`). */
export function addItemToWildBeastPack(id, item) {
  const b = getWildBondBeast(id);
  if (!b || !item || typeof item !== 'object') return { ok: false, reason: 'invalid' };
  b.items ??= [];
  if (b.items.length >= WILD_BOND_MAX_PACK_ITEMS) {
    return {
      ok: false,
      reason: 'packFull',
      message: t('ways.wildbond.packFull', '{name} cannot carry more than {max} items.', {
        name: wildBondDisplayName(b),
        max: WILD_BOND_MAX_PACK_ITEMS,
      }),
    };
  }
  delete item.equipSlot;
  b.items.push(item);
  notifyWaysChanged();
  return { ok: true };
}

/** Removes item at `index` from a bonded beast's pack into `playerEntity.items` (strips `equipSlot`). */
export function takeItemFromWildBeastPack(id, index, playerEntity) {
  const b = getWildBondBeast(id);
  if (!b || !Array.isArray(b.items) || index < 0 || index >= b.items.length || !playerEntity) return null;
  const [it] = b.items.splice(index, 1);
  if (!it || typeof it !== 'object') return null;
  delete it.equipSlot;
  playerEntity.items ??= [];
  addItem(playerEntity.items, it);
  notifyWaysChanged();
  return it;
}

/** Rescues every item carried by `beast` back into `playerEntity.items`, stripping `equipSlot`. */
export function rescueWildBeastItems(beast, playerEntity) {
  if (!beast || !Array.isArray(beast.items) || beast.items.length === 0 || !playerEntity) return 0;
  playerEntity.items ??= [];
  let moved = 0;
  for (const it of beast.items) {
    if (!it || typeof it !== 'object') continue;
    delete it.equipSlot;
    addItem(playerEntity.items, it);
    moved += 1;
  }
  beast.items.length = 0;
  return moved;
}

// ── Care, Trust, Rename, Stance & Dismissal ──────────────────────────────────

export function petWildBeast(id, nowMin = 0) {
  const b = getWildBondBeast(id);
  if (!b) return { ok: false, message: '' };
  const name = wildBondDisplayName(b);
  const canGain = nowMin - (Number(b.lastPetMin) || -9999) >= WILD_BOND_PET_COOLDOWN_MIN;
  let unlockedEpithet = false;
  if (canGain) {
    const prevTrust = Number(b.trust) || 0;
    const trustGain = 6 + (hasWayBoon('druid', 'wild_kin') ? 15 : 0);
    b.trust = Math.min(100, prevTrust + trustGain);
    b.lastPetMin = nowMin;
    if (prevTrust < WILD_BOND_TRUST_EPITHET_MIN && b.trust >= WILD_BOND_TRUST_EPITHET_MIN && !b.epithetIdx) {
      b.epithetIdx = 1;
      unlockedEpithet = true;
    }
    if (isWayActive('druid')) shiftWayHarmony('druid', 2);
    notifyWaysChanged();
  }
  return {
    ok: true,
    unlockedEpithet,
    trust: b.trust,
    message: unlockedEpithet
      ? t('ways.wildbond.epithetEarned', 'Deep trust blooms—your companion is now known as {name}.', {
          name: wildBondDisplayName(b),
        })
      : t('ways.wildbond.petted', '{name} leans warmly against your hand.', { name }),
  };
}

/** Feeds `#760 Living Poultice` to a bonded beast (`+60%` maxHealth + `+15` trust). */
export function feedWildBeast(id, playerEntity, rec = null) {
  const b = getWildBondBeast(id);
  if (!b || !playerEntity) return { ok: false, message: '' };
  if (!consumeOneFromPack(playerEntity, LIVING_POULTICE_TEMPLATE)) {
    return {
      ok: false,
      reason: 'noPoultice',
      message: t('ways.wildbond.needPoultice', 'You have no Living Poultice to tend your companion.'),
    };
  }
  const maxHp = Math.max(1, Number(rec?.entity?.maxHealth ?? b.maxHealth) || 40);
  const curHp = Math.max(0, Number(rec?.entity?.health ?? b.health ?? maxHp) || 0);
  const healedHp = Math.min(maxHp, Math.round(curHp + maxHp * 0.60));
  b.health = healedHp;
  if (rec?.entity) rec.entity.health = healedHp;
  const prevTrust = Number(b.trust) || 0;
  const trustGain = 15 + (hasWayBoon('druid', 'wild_kin') ? 15 : 0);
  b.trust = Math.min(100, prevTrust + trustGain);
  if (prevTrust < WILD_BOND_TRUST_EPITHET_MIN && b.trust >= WILD_BOND_TRUST_EPITHET_MIN && !b.epithetIdx) {
    b.epithetIdx = 1;
  }
  if (isWayActive('druid')) shiftWayHarmony('druid', 2, { entity: playerEntity });
  notifyWaysChanged();
  return {
    ok: true,
    healedTo: healedHp,
    trust: b.trust,
    message: t('ways.wildbond.fed', '{name} takes the Living Poultice, strength and trust restored.', {
      name: wildBondDisplayName(b),
    }),
  };
}

export function renameWildBeast(id, newName) {
  const b = getWildBondBeast(id);
  const trimmed = String(newName ?? '').trim().slice(0, 32);
  if (!b || !trimmed) return null;
  b.baseName = trimmed;
  notifyWaysChanged();
  return wildBondDisplayName(b);
}

export function cycleWildBeastEpithet(id) {
  const b = getWildBondBeast(id);
  if (!b) return null;
  if ((Number(b.trust) || 0) < WILD_BOND_TRUST_EPITHET_MIN) {
    return {
      ok: false,
      name: wildBondDisplayName(b),
      message: t('ways.wildbond.epithetLocked', 'Build deeper trust with {name} before choosing an epithet.', {
        name: wildBondDisplayName(b),
      }),
    };
  }
  b.epithetIdx = ((Number(b.epithetIdx) | 0) + 1) % WILD_EPITHET_KEYS.length;
  notifyWaysChanged();
  const next = wildBondDisplayName(b);
  return {
    ok: true,
    name: next,
    message: t('ways.wildbond.renamed', 'Your companion is now known as {name}.', { name: next }),
  };
}

export function setWildBeastStance(id, stance) {
  const b = getWildBondBeast(id);
  if (!b || !WILD_BOND_STANCES.includes(stance)) return false;
  b.stance = stance;
  notifyWaysChanged();
  return true;
}

export function sendWildBeastAway(id) {
  const b = getWildBondBeast(id);
  if (!b || b.state !== 'with') return false;
  b.state = 'away';
  notifyWaysChanged();
  return true;
}

export function callWildBeast(id, nowMin = 0) {
  const b = getWildBondBeast(id);
  if (!b) return { ok: false, reason: 'missing' };
  if (b.state === 'resting') {
    if (b.until != null && nowMin < b.until) {
      return { ok: false, reason: 'resting', minsLeft: Math.max(1, Math.ceil(b.until - nowMin)) };
    }
    b.until = null;
    b.health = b.maxHealth;
  }
  b.state = 'with';
  notifyWaysChanged();
  return { ok: true };
}

export function dismissWildBeast(id, playerEntity) {
  const beasts = getWildBondBeasts();
  const idx = beasts.findIndex((b) => b.id === id);
  if (idx < 0) return { ok: false, returnedCount: 0, name: '' };
  const [beast] = beasts.splice(idx, 1);
  const returnedCount = rescueWildBeastItems(beast, playerEntity);
  notifyWaysChanged();
  return { ok: true, returnedCount, name: wildBondDisplayName(beast) };
}

export function awardWildBeastXp(id, xpGain, playerEntity) {
  const b = getWildBondBeast(id);
  if (!b || !(xpGain > 0)) return false;
  b.xp = (Number(b.xp) || 0) + Math.round(xpGain);
  const pLvl = Math.max(1, Number(playerEntity?.level) || 1);
  let leveled = false;
  while (b.xp >= 100 && b.level < pLvl) {
    b.xp -= 100;
    b.level += 1;
    b.maxHealth += 10;
    b.health = Math.min(b.maxHealth, (b.health ?? b.maxHealth) + 10);
    b.trust = Math.min(100, (Number(b.trust) || 50) + 4);
    leveled = true;
  }
  if (b.level >= pLvl && b.xp > 100) b.xp = 100;
  if (leveled) notifyWaysChanged();
  return leveled;
}

// ── Hotbar-Assignable Innate Power: Beast Whistle (0 new keybinds!) ──────────

export const WAY_WILDBOND_WHISTLE_INDEX = -775;

export function createBeastWhistleAbility() {
  return {
    index: WAY_WILDBOND_WHISTLE_INDEX,
    name: t('ways.wildbond.whistle.name', 'Beast Whistle'),
    tag: WAY_WILDBOND_WHISTLE_TAG,
    custom: true,
    minimumCastingCost: true,
    noSpellPointCost: true,
    rangeType: 0,
    element: 4,
    icon: 25,
    iconIndex: 25,
    effects: [],
  };
}

export function ensureWildBondInnateAbilities(entity) {
  if (!entity) return false;
  if (wildBondCap() <= 0) {
    return stripWildBondInnateAbilities(entity);
  }
  if (!Array.isArray(entity.spells)) entity.spells = [];
  const existing = entity.spells.find((s) => s?.tag === WAY_WILDBOND_WHISTLE_TAG);
  if (existing) {
    if (!Number.isFinite(existing.index)) existing.index = WAY_WILDBOND_WHISTLE_INDEX;
    if (!Number.isInteger(existing.icon)) existing.icon = 25;
    if (!Number.isInteger(existing.iconIndex)) existing.iconIndex = 25;
    existing.element = 4;
    return true;
  }
  entity.spells.push(createBeastWhistleAbility());
  return true;
}

export function stripWildBondInnateAbilities(entity) {
  if (!entity || !Array.isArray(entity.spells)) return false;
  const before = entity.spells.length;
  entity.spells = entity.spells.filter((s) => s?.tag !== WAY_WILDBOND_WHISTLE_TAG);
  return entity.spells.length !== before;
}

/**
 * Triggers the Hotbar *Beast Whistle* innate power:
 * recalls waiting/away bonded beasts to heel and toggles follow/defensive stance cleanly.
 */
export function triggerBeastWhistle(entity, { nowMin = 0, onRecallBodies = null, say = null } = {}) {
  if (wildBondCap() <= 0) {
    const msg = t('ways.wildbond.needWay', 'Swear the Way of the Druid or the Way of the Ranger to form a Wild-Bond.');
    say?.(msg);
    return { ok: false, message: msg };
  }
  const beasts = getWildBondBeasts();
  if (beasts.length === 0) {
    const msg = t('ways.wildbond.whistle.none', 'Your whistle carries into the wilds, but no bonded beast answers.');
    say?.(msg);
    return { ok: false, message: msg };
  }
  let called = 0;
  for (const b of beasts) {
    if (b.state === 'away') {
      b.state = 'with';
      b.stance = 'follow';
      called++;
    } else if (b.state === 'resting' && b.until != null && nowMin >= b.until) {
      b.state = 'with';
      b.until = null;
      b.health = b.maxHealth;
      b.stance = 'follow';
      called++;
    } else if (b.state === 'with') {
      b.stance = b.stance === 'wait' ? 'follow' : 'defensive';
      called++;
    }
  }
  onRecallBodies?.();
  notifyWaysChanged();
  const msg = t('ways.wildbond.whistle.called', 'A sharp whistle brings your wild companions back to heel.');
  say?.(msg);
  return { ok: true, called, message: msg };
}

// ── Scoped Partial Druid-OFF Cleanup ─────────────────────────────────────────

/**
 * Enforces Wild-Bond cap and Spriggan restrictions when Druid, Ranger, or master Ways toggles OFF.
 * - `scope === 'druid'`: if Ranger remains active (`cap === 1`), preserves Ranger's 1st non-Spriggan
 *   beast UNTOUCHED and evicts/rescues ONLY overflow beasts (`index >= cap`) and any Spriggan!
 * - `scope === 'all'`: rescues all items (`delete item.equipSlot`) from every beast into `playerEntity.items`.
 * @param {string} scope
 * @param {any} [playerEntity]
 */
export function enforceWildBondCapCleanup(scope = 'all', playerEntity = null) {
  const ent = playerEntity ?? _playerEntityProvider?.() ?? null;
  const beasts = getAllWildBondBeasts();
  if (beasts.length === 0) {
    if (ent && wildBondCap() <= 0) stripWildBondInnateAbilities(ent);
    return { evicted: [], rescuedItems: 0 };
  }

  if (scope === 'all') {
    let rescuedItems = 0;
    for (const b of beasts) {
      rescuedItems += rescueWildBeastItems(b, ent);
    }
    if (ent) stripWildBondInnateAbilities(ent);
    if (rescuedItems > 0) {
      _notifySink?.(
        t('ways.wildbond.rescuedItems', 'Wild-Bond quieted: {count} carried item(s) returned to your pack.', {
          count: rescuedItems,
        }),
      );
    }
    notifyWaysChanged();
    return { evicted: [], rescuedItems };
  }

  if (scope !== 'druid' && scope !== 'ranger') {
    return { evicted: [], rescuedItems: 0 };
  }

  const druidStillOn = isWayActive('druid') && getPref('dffWayDruidWildbond') !== false;
  const cap = wildBondCap();
  /** @type {any[]} */
  const kept = [];
  /** @type {any[]} */
  const evicted = [];

  for (const b of beasts) {
    // Spriggan requires Druid Rank IV+ — evict cleanly when Druid turns OFF or drops below IV
    if (b.isSpriggan && (!druidStillOn || wayRank('druid') < 4)) {
      evicted.push(b);
      continue;
    }
    if (kept.length < cap) {
      kept.push(b);
    } else {
      evicted.push(b);
    }
  }

  let rescuedItems = 0;
  let changed = false;
  const newlyEvicted = [];
  for (const b of beasts) {
    const isEvicted = evicted.includes(b);
    if (isEvicted) {
      if (!b.dormant) {
        b.dormant = true;
        changed = true;
        newlyEvicted.push(b);
      }
      rescuedItems += rescueWildBeastItems(b, ent);
    } else if (b.dormant) {
      b.dormant = false;
      changed = true;
    }
  }
  if (changed || rescuedItems > 0) {
    if (rescuedItems > 0) {
      _notifySink?.(
        t('ways.wildbond.rescuedItems', 'Wild-Bond quieted: {count} carried item(s) returned to your pack.', {
          count: rescuedItems,
        }),
      );
    }
    notifyWaysChanged();
  }
  if (ent && cap <= 0) stripWildBondInnateAbilities(ent);
  return { evicted: newlyEvicted, rescuedItems };
}

registerWildBondWatchCheck(hasActiveWildBondCampWatch);

registerWaysCleanupHandler('wildBond:scoped', (scope) => {
  if (scope === 'druid' || scope === 'ranger' || scope === 'all') {
    enforceWildBondCapCleanup(scope);
  }
});

// ── createCrewAshore-Compatible Party Adapter ────────────────────────────────

/**
 * Returns the `createCrewAshore`-compatible party adapter for Wild-Bond beasts.
 * Completely independent of `COMPANION_SLOTS (3)` and `modData['dff.parley']`.
 */
export function createWildBondPartyAdapter({ onWake = null, shouldStand = null } = {}) {
  const _members = new Map();
  const memberOf = (b) => {
    let m = _members.get(b.id);
    if (!m) {
      m = { key: `${WILD_BOND_PREFIX}${b.id}`, boat: 'wildbond', name: b.id };
      _members.set(b.id, m);
    }
    m.title = wildBondDisplayName(b);
    m.mobile = b.mobile;
    m.gender = 'male';
    m.health = b.health ?? b.maxHealth;
    m.maxHealth = b.maxHealth;
    m._wildBond = b;
    return m;
  };

  return {
    get party() {
      const cap = wildBondCap();
      if (cap <= 0) return [];
      const beasts = getWildBondBeasts();
      const liveIds = new Set(beasts.map((b) => b.id));
      for (const id of _members.keys()) {
        if (!liveIds.has(id)) _members.delete(id);
      }
      return beasts
        .slice(0, cap)
        .filter((b) => b.state === 'with' && (!shouldStand || shouldStand(b)))
        .map(memberOf);
    },
    wake(now) {
      for (const b of getWildBondBeasts()) {
        if (b.state === 'resting' && b.until != null && now >= b.until) {
          b.state = 'with';
          b.until = null;
          b.health = b.maxHealth;
          onWake?.(b);
        }
      }
    },
    knock(_boat, id, now) {
      const b = getWildBondBeast(id);
      if (!b || b.state !== 'with') return false;
      b.state = 'resting';
      b.until = now + WILD_BOND_REST_MINUTES;
      b.health = null;
      b.trust = Math.max(15, (Number(b.trust) || 55) - 8);
      notifyWaysChanged();
      return true;
    },
    hurt(_boat, id, health, maxHealth) {
      const b = getWildBondBeast(id);
      if (!b) return;
      if (Number.isFinite(maxHealth) && maxHealth > 0) b.maxHealth = Math.round(maxHealth);
      if (Number.isFinite(health) && health > 0) {
        b.health = Math.min(b.maxHealth, Math.round(health));
      }
    },
    isAshore(_boat, id) {
      const b = getWildBondBeast(id);
      return !!b && b.state === 'with' && (!shouldStand || shouldStand(b));
    },
    packOf(id) {
      const b = getWildBondBeast(id);
      return b ? (b.items ??= []) : null;
    },
  };
}

// ── Lightweight ChoiceWindow Specs (Parley-OFF Taming + Beast Interaction) ──

/** Lightweight `ChoiceWindow` spec for Parley-OFF taming via `#761 Wildheart Lure` or `Calm Beast`. */
export function buildWildBondTameSpec(ctx) {
  const {
    foe,
    playerEntity,
    usedLure = false,
    calmed = false,
    onBonded = null,
    say = () => {},
    playSound = () => {},
  } = ctx;

  const beastName = String(foe?.entity?.name || foe?.name || t('ways.wildbond.defaultName', 'Wild Beast'));
  const lureAlreadyCalmed = Boolean(foe?._wildheartCalmUntil && foe._wildheartCalmUntil > Date.now());
  const effCalmed = Boolean(calmed || lureAlreadyCalmed);
  const effUsedLure = Boolean(usedLure || lureAlreadyCalmed);
  const gate = canBondWildBeast(foe, playerEntity, { usedLure: effUsedLure, calmed: effCalmed });
  const lines = [
    t('ways.wildbond.tameTitle', 'Wild-Bond: {name}', { name: beastName }),
    gate.ok
      ? t('ways.wildbond.tamePrompt', 'The creature watches you steadily. Extend a Wild-Bond?')
      : gate.message,
  ];
  const options = [];
  if (gate.ok) {
    options.push({
      code: '1',
      label: `1 - ${t('ways.wildbond.opt.bond', 'Bond as Wild Companion')}`,
      action: () => {
        const res = bondWildBeast(foe, playerEntity, {
          usedLure: effUsedLure || gate.hasLure,
          consumeLure: !effUsedLure && gate.hasLure,
          calmed: effCalmed,
        });
        if (res.sound != null) playSound(res.sound);
        if (res.ok && res.beast) onBonded?.(foe, res.beast);
        say(res.message);
      },
    });
  }
  options.push({
    code: '0',
    label: `0 - ${t('parley.opt.leave', 'Leave')}`,
    action: () => {},
  });
  return { lines, options };
}

/** Lightweight `ChoiceWindow` spec when interacting with an active Wild-Bond beast in the world. */
export function buildWildBondManageSpec(ctx) {
  const {
    beast,
    rec = null,
    playerEntity,
    nowMin = 0,
    openPack = null,
    showChoice = () => {},
    say = () => {},
  } = ctx;

  const name = wildBondDisplayName(beast);
  const hp = Math.max(0, Math.round(Number(rec?.entity?.health ?? beast.health ?? beast.maxHealth) || 0));
  const maxHp = Math.max(1, Math.round(Number(rec?.entity?.maxHealth ?? beast.maxHealth) || 1));
  const lines = [
    `${name} (Lv.${beast.level})`,
    t('ways.wildbond.statusLine', 'HP: {hp}/{maxHp}  ·  Trust: {trust}% ({tier})  ·  {stance}', {
      hp,
      maxHp,
      trust: beast.trust,
      tier: wildBondTrustLabel(beast.trust),
      stance: wildBondStanceLabel(beast.stance),
    }),
  ];
  const options = [
    {
      code: '1',
      label: `1 - ${t('ways.wildbond.opt.pet', 'Pet & Praise')}`,
      action: () => {
        const res = petWildBeast(beast.id, nowMin);
        if (res.ok && rec?.entity) rec.entity.name = wildBondDisplayName(beast);
        say(res.message);
      },
    },
    {
      code: '2',
      label: `2 - ${t('ways.wildbond.opt.feed', 'Tend with Living Poultice')}`,
      action: () => {
        const res = feedWildBeast(beast.id, playerEntity, rec);
        if (res.ok && rec?.entity) rec.entity.name = wildBondDisplayName(beast);
        say(res.message);
      },
    },
  ];
  if (typeof openPack === 'function') {
    options.push({
      code: '3',
      label: `3 - ${t('ways.wildbond.opt.pack', 'Open Pack ({cur}/{max})', { cur: beast.items?.length ?? 0, max: WILD_BOND_MAX_PACK_ITEMS })}`,
      action: () => Promise.resolve().then(() => openPack()),
    });
  }
  options.push({
    code: '4',
    label: `4 - ${t('ways.wildbond.opt.stance', 'Cycle Stance ({stance})', { stance: wildBondStanceLabel(beast.stance) })}`,
    action: () => {
      const idx = WILD_BOND_STANCES.indexOf(beast.stance);
      const next = WILD_BOND_STANCES[(idx + 1) % WILD_BOND_STANCES.length];
      setWildBeastStance(beast.id, next);
      say(t('ways.wildbond.stanceSet', '{name} stance: {stance}.', { name, stance: wildBondStanceLabel(next) }));
    },
  });
  if ((Number(beast.trust) || 0) >= WILD_BOND_TRUST_EPITHET_MIN) {
    options.push({
      code: '5',
      label: `5 - ${t('ways.wildbond.opt.epithet', 'Choose Epithet')}`,
      action: () => {
        const res = cycleWildBeastEpithet(beast.id);
        if (res?.ok && rec?.entity) rec.entity.name = res.name;
        if (res?.message) say(res.message);
      },
    });
  }
  options.push({
    code: '6',
    label: `6 - ${t('ways.wildbond.opt.dismiss', 'Release to the Wilds')}`,
    action: () => {
      const res = dismissWildBeast(beast.id, playerEntity);
      say(
        res.returnedCount > 0
          ? t('ways.wildbond.dismissedItems', '{name} returns to the wilds. {count} item(s) returned to your pack.', {
              name: res.name || name,
              count: res.returnedCount,
            })
          : t('ways.wildbond.dismissed', '{name} returns to the wilds in peace.', { name: res.name || name }),
      );
    },
  });
  options.push({
    code: '0',
    label: `0 - ${t('parley.opt.leave', 'Leave')}`,
    action: () => {},
  });
  return { lines, options, showChoice };
}
