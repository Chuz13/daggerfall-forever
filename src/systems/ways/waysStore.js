// @ts-check
// ═══════════════════════════════════════════════════════════════════
// WAYS OF TAMRIEL — CANONICAL SAVE STORE & LIVE PREFS (W1)
//
// Single source of truth for modData['dff.ways'] (v: 1, < 2 KB worst case).
// - Unconditionally registers registerModSaveData('dff.ways', ...) on load
//   so dormant Ways progress survives toggling settings mid-playthrough.
// - Never mutates ENTITY_FIELDS, racialOverride, apotheosis, or COMPANION_SLOTS.
// - Reads all settings live via getPref() (never cached once at boot).
// - Live oath-limit enforcement ('unbound' | 'dual' | 'single') with lossless
//   dormantByLimit demotion & automatic reactivation when limit increases.
// ═══════════════════════════════════════════════════════════════════

import { getPref, addPrefListener } from '../uiPrefs.js';
import { registerModSaveData } from '../modSaveData.js';

export const WAYS_SAVE_VENDOR = 'dff.ways';
export const WAYS_SCHEMA_VERSION = 1;

/** All 6 Ways of Tamriel in canonical display order. */
export const WAY_IDS = Object.freeze([
  'druid',
  'ranger',
  'corsair',
  'artificer',
  'vigilant',
  'ansei',
]);

/** Per-Way feature pref keys. */
const WAY_PREF_KEYS = Object.freeze({
  druid: 'dffWayDruid',
  ranger: 'dffWayRanger',
  corsair: 'dffWayCorsair',
  artificer: 'dffWayArtificer',
  vigilant: 'dffWayVigilant',
  ansei: 'dffWayAnsei',
});

const VALID_OATH_LIMITS = new Set(['unbound', 'dual', 'single']);
const VALID_DISCOVERY_MODES = new Set(['organic', 'open']);
const VALID_TENETS_MODES = new Set(['off', 'gentle', 'strict']);
const VALID_OW_TRACKING_MODES = new Set(['tracks', 'immersive', 'classic']);
const VALID_3D_TRACKS_MODES = new Set(['on', 'subtle', 'off']);

// ── Live Pref Readers (Never Cached at Boot) ─────────────────────────────────

/** Master Ways of Tamriel gate (default true). */
export function waysMasterOn() {
  return getPref('dffWays') !== false;
}

/** Active oath limit mode: 'unbound' (default) | 'dual' | 'single'. */
export function waysOathLimitMode() {
  const v = String(getPref('dffWaysOathLimit') ?? 'unbound');
  return VALID_OATH_LIMITS.has(v) ? v : 'unbound';
}

/** Maximum simultaneous active Ways under the live oath-limit pref. */
export function waysOathLimitMax() {
  const mode = waysOathLimitMode();
  if (mode === 'single') return 1;
  if (mode === 'dual') return 2;
  return Infinity;
}

/** Discovery mode: 'organic' (default) | 'open'. */
export function waysDiscoveryMode() {
  const v = String(getPref('dffWaysDiscovery') ?? 'organic');
  return VALID_DISCOVERY_MODES.has(v) ? v : 'organic';
}

/** Tenets/Harmony resonance mode: 'off' | 'gentle' (default) | 'strict'. */
export function waysTenetsMode() {
  const v = String(getPref('dffWaysTenets') ?? 'gentle');
  return VALID_TENETS_MODES.has(v) ? v : 'gentle';
}

/**
 * Overworld Tracks & Fog mode: 'tracks' (default) | 'immersive' | 'classic'.
 * Independent of individual Way toggles — depends only on master `dffWays`.
 */
export function waysOverworldTrackingMode() {
  if (!waysMasterOn()) return 'classic';
  const v = String(getPref('dffWaysOverworldTracking') ?? 'tracks');
  return VALID_OW_TRACKING_MODES.has(v) ? v : 'tracks';
}

/**
 * 3D Ground Tracks mode: 'on' (default) | 'subtle' | 'off'.
 * Independent of individual Way toggles — depends only on master `dffWays`.
 */
export function ways3dTracksMode() {
  if (!waysMasterOn()) return 'off';
  const v = String(getPref('dffWays3dTracks') ?? 'on');
  return VALID_3D_TRACKS_MODES.has(v) ? v : 'on';
}

/** Whether a specific Way is enabled by settings. */
export function wayFeatureOn(wayId) {
  if (!waysMasterOn()) return false;
  if (!WAY_IDS.includes(wayId)) return false;
  const prefKey = WAY_PREF_KEYS[wayId];
  if (!prefKey) return true;
  return getPref(prefKey) !== false;
}

// ── Schema Constructors & Sanitization ───────────────────────────────────────

function defaultWayData() {
  return {
    druid: {
      activeForm: null,
      tendedGroves: [],
      waystone: null,
      wildcraftKnown: [],
      natureDeeds: 0,
    },
    ranger: {
      selectedArrow: 131,
      recipesUnlocked: [],
      deedsArchery: 0,
      deedsTraps: 0,
      quarriesTracked: 0,
      ambushesEvaded: 0,
      rarePreySlain: 0,
      elusivePrey: null,
    },
    corsair: {},
    artificer: {},
    vigilant: {},
    ansei: {},
  };
}

/** Creates a fresh, empty canonical v1 Ways state payload. */
export function newWaysState() {
  return {
    v: WAYS_SCHEMA_VERSION,
    discovered: [],
    sworn: {},
    earnedSynergies: [],
    activeSynergy: null,
    epithet: null,
    wildBond: {
      nextId: 1,
      beasts: [],
    },
    wayData: defaultWayData(),
  };
}

function clampInt(n, lo, hi, fallback = 0) {
  const v = Number(n);
  if (!Number.isFinite(v)) return fallback;
  return Math.max(lo, Math.min(hi, Math.trunc(v)));
}

function sanitizeSwornEntry(raw, fallbackOrder) {
  if (!raw || typeof raw !== 'object') return null;
  const rawBuckets = Array.isArray(raw.buckets) ? raw.buckets : [0, 0, 0];
  return {
    active: Boolean(raw.active),
    dormantByLimit: Boolean(raw.dormantByLimit),
    order: clampInt(raw.order, 1, 99, fallbackOrder),
    rank: clampInt(raw.rank, 1, 5, 1),
    deeds: clampInt(raw.deeds, 0, 1_000_000, 0),
    buckets: [
      clampInt(rawBuckets[0], 0, 100_000, 0),
      clampInt(rawBuckets[1], 0, 100_000, 0),
      clampInt(rawBuckets[2], 0, 100_000, 0),
    ],
    lastDeedDay: clampInt(raw.lastDeedDay, 0, 10_000_000, 0),
    dayDeeds: clampInt(raw.dayDeeds, 0, 1000, 0),
    boons: Array.isArray(raw.boons)
      ? [...new Set(raw.boons.filter((b) => typeof b === 'string' && b.length > 0))].slice(0, 10)
      : [],
    harmony: clampInt(raw.harmony, -100, 100, 0),
    swornAt: clampInt(raw.swornAt, 0, 1_000_000_000, 0),
  };
}

function sanitizeWayData(raw) {
  const base = defaultWayData();
  if (!raw || typeof raw !== 'object') return base;
  if (raw.druid && typeof raw.druid === 'object') {
    base.druid = {
      activeForm: typeof raw.druid.activeForm === 'string' ? raw.druid.activeForm : null,
      tendedGroves: Array.isArray(raw.druid.tendedGroves)
        ? raw.druid.tendedGroves.filter((g) => typeof g === 'string').slice(0, 16)
        : [],
      waystone:
        raw.druid.waystone && typeof raw.druid.waystone === 'object'
          ? {
              px: clampInt(raw.druid.waystone.px, -10000, 10000, 0),
              py: clampInt(raw.druid.waystone.py, -10000, 10000, 0),
              region: clampInt(raw.druid.waystone.region, 0, 99, 0),
              expiresMin: clampInt(raw.druid.waystone.expiresMin, 0, 1_000_000_000, 0),
            }
          : null,
      wildcraftKnown: Array.isArray(raw.druid.wildcraftKnown)
        ? raw.druid.wildcraftKnown.filter((k) => typeof k === 'string').slice(0, 16)
        : [],
      natureDeeds: clampInt(raw.druid.natureDeeds, 0, 1_000_000, 0),
    };
  }
  if (raw.ranger && typeof raw.ranger === 'object') {
    base.ranger = {
      selectedArrow: clampInt(raw.ranger.selectedArrow, 100, 999, 131),
      recipesUnlocked: Array.isArray(raw.ranger.recipesUnlocked)
        ? raw.ranger.recipesUnlocked.filter((k) => typeof k === 'string').slice(0, 24)
        : [],
      deedsArchery: clampInt(raw.ranger.deedsArchery, 0, 1_000_000, 0),
      deedsTraps: clampInt(raw.ranger.deedsTraps, 0, 1_000_000, 0),
      quarriesTracked: clampInt(raw.ranger.quarriesTracked, 0, 1_000_000, 0),
      ambushesEvaded: clampInt(raw.ranger.ambushesEvaded, 0, 1_000_000, 0),
      rarePreySlain: clampInt(raw.ranger.rarePreySlain, 0, 1_000_000, 0),
      elusivePrey:
        raw.ranger.elusivePrey && typeof raw.ranger.elusivePrey === 'object' && typeof raw.ranger.elusivePrey.id === 'string'
          ? {
              id: raw.ranger.elusivePrey.id.slice(0, 48),
              region: clampInt(raw.ranger.elusivePrey.region, 0, 99, 0),
              week: clampInt(raw.ranger.elusivePrey.week, 0, 1_000_000, 0),
              px: clampInt(raw.ranger.elusivePrey.px, -10000, 10000, 0),
              py: clampInt(raw.ranger.elusivePrey.py, -10000, 10000, 0),
              mobileType: clampInt(raw.ranger.elusivePrey.mobileType, 0, 999, 4),
              name: typeof raw.ranger.elusivePrey.name === 'string' ? raw.ranger.elusivePrey.name.slice(0, 64) : 'Elusive Beast',
              accepted: Boolean(raw.ranger.elusivePrey.accepted),
              slain: Boolean(raw.ranger.elusivePrey.slain),
            }
          : null,
    };
  }
  for (const id of ['corsair', 'artificer', 'vigilant', 'ansei']) {
    if (raw[id] && typeof raw[id] === 'object') {
      base[id] = { ...raw[id] };
    }
  }
  return base;
}

function sanitizeWildBond(raw) {
  if (!raw || typeof raw !== 'object') return { nextId: 1, beasts: [] };
  const beasts = Array.isArray(raw.beasts)
    ? raw.beasts
        .filter((b) => b && typeof b === 'object')
        .slice(0, 2)
        .map((b) => ({
          ...b,
          dormant: Boolean(b.dormant),
          items: Array.isArray(b.items) ? b.items.slice(0, 64).map((it) => {
            if (it && typeof it === 'object' && 'equipSlot' in it) {
              const copy = { ...it };
              delete copy.equipSlot;
              return copy;
            }
            return it;
          }) : [],
        }))
    : [];
  return {
    nextId: clampInt(raw.nextId, 1, 1_000_000, beasts.length + 1),
    beasts,
  };
}

function sanitizeWaysState(raw) {
  const out = newWaysState();
  if (!raw || typeof raw !== 'object') return out;
  if (Array.isArray(raw.discovered)) {
    out.discovered = [...new Set(raw.discovered.filter((id) => WAY_IDS.includes(id)))];
  }
  if (raw.sworn && typeof raw.sworn === 'object') {
    let idx = 1;
    for (const id of WAY_IDS) {
      if (!Object.hasOwn(raw.sworn, id)) continue;
      const entry = sanitizeSwornEntry(raw.sworn[id], idx++);
      if (entry) {
        out.sworn[id] = entry;
        if (!out.discovered.includes(id)) out.discovered.push(id);
      }
    }
  }
  if (Array.isArray(raw.earnedSynergies)) {
    out.earnedSynergies = [...new Set(raw.earnedSynergies.filter((s) => typeof s === 'string' && s.length > 0))].slice(0, 16);
  }
  out.activeSynergy = typeof raw.activeSynergy === 'string' && raw.activeSynergy.length > 0 ? raw.activeSynergy : null;
  out.epithet = typeof raw.epithet === 'string' && raw.epithet.length > 0 ? raw.epithet : null;
  out.wildBond = sanitizeWildBond(raw.wildBond);
  out.wayData = sanitizeWayData(raw.wayData);
  return out;
}

// ── Singleton State, Cleanup Handlers & Listeners ────────────────────────────

let _state = newWaysState();
/** @type {Map<string, (scope: string) => void>} */
const _cleanupHandlers = new Map();
/** @type {Set<() => void>} */
const _changeListeners = new Set();
/** @type {((event: { type: string, wayId?: string, demoted?: string[], restored?: string[] }) => void) | null} */
let _lifecycleObserver = null;

/** Current canonical Ways state singleton (never null). */
export function getWaysState() {
  return _state;
}

/** Sworn record for `wayId`, or null if never sworn. */
export function getWayEntry(wayId) {
  return _state.sworn[wayId] ?? null;
}

/** Per-Way sub-record inside `state.wayData[wayId]`. */
export function getWayData(wayId) {
  if (!WAY_IDS.includes(wayId)) return null;
  if (!_state.wayData[wayId] || typeof _state.wayData[wayId] !== 'object') {
    _state.wayData[wayId] = {};
  }
  return _state.wayData[wayId];
}

/** Subscribe to Ways state mutations (for Growth UI / HUD / Character Sheet). Returns unsubscribe fn. */
export function addWaysChangeListener(fn) {
  if (typeof fn !== 'function') return () => {};
  _changeListeners.add(fn);
  return () => {
    _changeListeners.delete(fn);
  };
}

/** Notify UI/HUD subscribers that Ways state changed. */
export function notifyWaysChanged() {
  for (const fn of [..._changeListeners]) {
    try {
      fn();
    } catch {
      /* isolate UI listener errors */
    }
  }
}

/** Optional internal observer used by waysCore/waysHost to log or refresh entity mods on pref-driven transitions. */
export function setWaysLifecycleObserver(fn) {
  _lifecycleObserver = typeof fn === 'function' ? fn : null;
}

/**
 * Register a cleanup handler invoked when Ways turns off, oath-limit demotes a Way,
 * a Way is released, or a save/scene resets (`scope`: `'all' | 'scene' | 'restore' | wayId`).
 * @param {string} key
 * @param {(scope: string) => void} fn
 */
export function registerWaysCleanupHandler(key, fn) {
  if (typeof fn === 'function') _cleanupHandlers.set(key, fn);
  else _cleanupHandlers.delete(key);
}

/**
 * Run all registered transient/runtime cleanup handlers for `scope`.
 * @param {string} [scope]
 */
export function handleWaysOffCleanup(scope = 'all') {
  for (const fn of _cleanupHandlers.values()) {
    try {
      fn(scope);
    } catch (e) {
      console.warn(`[ways] cleanup handler failed for scope "${scope}":`, e?.message ?? e);
    }
  }
}

/** Returns a deep-cloned, compact save-ready v1 payload (< 2 KB worst case). */
export function snapshotWaysState() {
  const clean = sanitizeWaysState(JSON.parse(JSON.stringify(_state)));
  // Compact empty default wayData entries so worst-case 6-Way Rank V stays comfortably < 2 KB
  const compactData = {};
  for (const id of WAY_IDS) {
    const wd = clean.wayData[id];
    if (!wd || typeof wd !== 'object') continue;
    const nonEmpty = {};
    for (const [k, v] of Object.entries(wd)) {
      if (v === null || v === 0 || (Array.isArray(v) && v.length === 0)) continue;
      if (id === 'ranger' && k === 'selectedArrow' && v === 131) continue;
      nonEmpty[k] = v;
    }
    if (Object.keys(nonEmpty).length > 0) compactData[id] = nonEmpty;
  }
  clean.wayData = /** @type {any} */ (compactData);
  return clean;
}

/** Restores Ways state from a save record (or clean defaults if absent) and clears transient singletons. */
export function restoreWaysState(raw) {
  handleWaysOffCleanup('restore');
  _state = raw != null ? sanitizeWaysState(raw) : newWaysState();
  reconcileWaysOathLimit({ silent: true });
  notifyWaysChanged();
}

/** Resets Ways state for a new game or test run and clears transient singletons. */
export function resetWaysState() {
  handleWaysOffCleanup('all');
  _state = newWaysState();
  notifyWaysChanged();
}

// ── Live Oath-Limit Reconciliation ('unbound' | 'dual' | 'single') ───────────

function compareSwornPriority(a, b) {
  if (a.entry.order !== b.entry.order) return a.entry.order - b.entry.order;
  if (a.entry.rank !== b.entry.rank) return b.entry.rank - a.entry.rank;
  if (a.entry.swornAt !== b.entry.swornAt) return a.entry.swornAt - b.entry.swornAt;
  return WAY_IDS.indexOf(a.id) - WAY_IDS.indexOf(b.id);
}

/**
 * Enforces the live `feat:dff-ways-oath-limit` cap without losing any progress:
 * - Lowering the limit keeps top `N` active Ways (by order, rank, swornAt), sets excess
 *   to `{ active: false, dormantByLimit: true }`, and runs `handleWaysOffCleanup(wayId)`.
 * - Raising the limit automatically reactivates Ways marked `dormantByLimit: true`
 *   (never reactivating voluntarily released Ways where `dormantByLimit === false`).
 * @param {{ silent?: boolean }} [opts]
 * @returns {{ demoted: string[], restored: string[] }}
 */
export function reconcileWaysOathLimit(opts = {}) {
  const limit = waysOathLimitMax();
  const demoted = [];
  const restored = [];

  const activeList = [];
  const dormantByLimitList = [];
  for (const id of WAY_IDS) {
    const entry = _state.sworn[id];
    if (!entry) continue;
    if (entry.active) activeList.push({ id, entry });
    else if (entry.dormantByLimit && wayFeatureOn(id)) dormantByLimitList.push({ id, entry });
  }

  activeList.sort(compareSwornPriority);
  dormantByLimitList.sort(compareSwornPriority);

  // 1. Demote excess active Ways if over cap
  if (activeList.length > limit) {
    const excess = activeList.slice(limit);
    for (const { id, entry } of excess) {
      entry.active = false;
      entry.dormantByLimit = true;
      demoted.push(id);
      handleWaysOffCleanup(id);
    }
  }

  // 2. Reactivate limit-dormant Ways if room opened up
  const activeCountNow = activeList.length - demoted.length;
  if (activeCountNow < limit && dormantByLimitList.length > 0) {
    const room = Number.isFinite(limit) ? limit - activeCountNow : dormantByLimitList.length;
    for (const { id, entry } of dormantByLimitList.slice(0, room)) {
      entry.active = true;
      entry.dormantByLimit = false;
      restored.push(id);
    }
  }

  // 3. Re-normalize order integers on currently active Ways (1..K)
  const stillActive = [];
  for (const id of WAY_IDS) {
    const entry = _state.sworn[id];
    if (entry?.active) stillActive.push({ id, entry });
  }
  stillActive.sort(compareSwornPriority);
  stillActive.forEach((item, idx) => {
    item.entry.order = idx + 1;
  });

  if (demoted.length > 0 || restored.length > 0) {
    if (!opts.silent) {
      _lifecycleObserver?.({ type: 'oathLimit', demoted, restored });
    }
    notifyWaysChanged();
  }

  return { demoted, restored };
}

// ── Unconditional Registration at Module Load ────────────────────────────────

let _initialized = false;

/** Idempotent store bootstrap: registers unconditional modSaveData, restore hook, and live pref listeners. */
export function initWaysStore() {
  if (_initialized) return;
  _initialized = true;

  // Unconditional registration so dormant saves survive toggling feat:dff-ways off & on
  // (restoreSaveData also runs handleWaysOffCleanup('restore') on every restorePlayer() call)
  registerModSaveData(WAYS_SAVE_VENDOR, {
    newSaveData: () => newWaysState(),
    getSaveData: () => snapshotWaysState(),
    restoreSaveData: (rec) => restoreWaysState(rec),
    newGame: () => resetWaysState(),
  });

  addPrefListener((key, value) => {
    if (key === 'dffWays') {
      if (value === false) {
        handleWaysOffCleanup('all');
      } else {
        reconcileWaysOathLimit();
      }
      _lifecycleObserver?.({ type: 'prefChanged' });
      notifyWaysChanged();
      return;
    }
    if (key === 'dffWaysOathLimit') {
      reconcileWaysOathLimit();
      _lifecycleObserver?.({ type: 'prefChanged' });
      return;
    }
    if (key === 'dffWaysDiscovery' || key === 'dffWaysTenets' || key === 'dffWaysOverworldTracking' || key === 'dffWays3dTracks') {
      _lifecycleObserver?.({ type: 'prefChanged' });
      notifyWaysChanged();
      return;
    }
    for (const [wayId, prefKey] of Object.entries(WAY_PREF_KEYS)) {
      if (key === prefKey) {
        if (value === false) {
          handleWaysOffCleanup(wayId);
        } else {
          reconcileWaysOathLimit();
        }
        _lifecycleObserver?.({ type: 'wayToggle', wayId });
        notifyWaysChanged();
        return;
      }
    }
  });
}

/** Re-registers modSaveData after `_resetModSaveData()` in unit tests. */
export function _ensureWaysSaveRegisteredForTests() {
  registerModSaveData(WAYS_SAVE_VENDOR, {
    newSaveData: () => newWaysState(),
    getSaveData: () => snapshotWaysState(),
    restoreSaveData: (rec) => restoreWaysState(rec),
    newGame: () => resetWaysState(),
  });
}

initWaysStore();
