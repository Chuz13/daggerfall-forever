// @ts-check
// ═══════════════════════════════════════════════════════════════════
// WAYS OF TAMRIEL — OVERWORLD TRACKS & FOG + QUARRY CONTRACT (W1)
//
// Pure-leaf Overworld Tracks & Fog filter + canonical Quarry combat/mark
// contract shared between Ranger (W2) and Druid (W3) with zero double-stacking.
//
// Rank-0 Fairness (against BAND_SIGHT_DAY_M = 320m / NIGHT = 190m):
//   - Spoor trails visible up to 600m (+60m/rank for active Ranger, up to 900m)
//   - Direct band/camp reveal: 260m day / 160m night
//     (scales up to 380m day / 240m night at Ranger Rank V)
//   - Danger-tip pulse when fresh spoor tip is < 340m from player
//   - Unaware standing camps show rising campfire smoke curl instead of raw icon
//   - NEVER hides peaceful Frontier v2 Roadside Posts, spotted Frontier strongholds,
//     Mini-Dungeons, towns, quests, bounties, sea sites, or chasing threats!
// ═══════════════════════════════════════════════════════════════════

import { appStorage } from '../appStorage.js';
import { t } from '../textManager.js';
import { waysMasterOn, waysOverworldTrackingMode, registerWaysCleanupHandler } from './waysStore.js';
import { isWayActive, wayRank } from './waysCore.js';

export const OW_HINT_STORAGE_KEY = 'dff.ways.owTrackingHintDismissed';

/** Rank-0 & Ranger-scaled Overworld tracking ranges (metres). */
export const OW_TRACK_CONST = Object.freeze({
  BASE_SPOOR_M: 600,
  RANK_SPOOR_M: 60,        // up to 900m at Rank V
  BASE_REVEAL_DAY_M: 260,
  RANK_REVEAL_DAY_M: 24,   // up to 380m at Rank V
  BASE_REVEAL_NIGHT_M: 160,
  RANK_REVEAL_NIGHT_M: 16, // up to 240m at Rank V
  DANGER_TIP_M: 340,
  WAYFARER_FIGHT_BASE_M: 450,
  WAYFARER_FIGHT_RANGER_M: 800,
});

// ── One-Time Dismissible Overworld Hint ──────────────────────────────────────

let _hintDismissedMem = null;

/** Whether the one-time Tracks & Fog Overworld hint has been dismissed. */
export function overworldHintDismissed() {
  if (_hintDismissedMem !== null) return _hintDismissedMem;
  try {
    _hintDismissedMem = appStorage()?.getItem(OW_HINT_STORAGE_KEY) === '1';
  } catch {
    _hintDismissedMem = false;
  }
  return _hintDismissedMem;
}

/** Dismisses the one-time Tracks & Fog Overworld hint persistently. */
export function dismissOverworldHint() {
  _hintDismissedMem = true;
  try {
    appStorage()?.setItem(OW_HINT_STORAGE_KEY, '1');
  } catch {
    /* ignore storage errors */
  }
}

/** Whether the Overworld HUD should display the one-time Tracks & Fog hint banner. */
export function shouldShowOverworldHint() {
  if (!waysMasterOn()) return false;
  const mode = waysOverworldTrackingMode();
  if (mode !== 'tracks') return false;
  return !overworldHintDismissed();
}

/** Test helper to reset in-memory hint dismissal cache. */
export function _resetOverworldHintForTests(dismissed = false) {
  _hintDismissedMem = dismissed;
}

// ── Overworld Range Calculations ─────────────────────────────────────────────

/** Effective active Ranger rank (0 if Ranger inactive or Ways off). */
function activeRangerRank(ctx = null) {
  if (ctx && Number.isFinite(ctx.rangerRank)) return Math.max(0, Math.min(5, ctx.rangerRank | 0));
  return isWayActive('ranger') ? wayRank('ranger') : 0;
}

/** Distance (m) at which enemy bands & camps are directly revealed as icons/sprites. */
export function overworldRevealRadiusM(ctx = {}) {
  const rank = activeRangerRank(ctx);
  if (ctx.night) {
    return OW_TRACK_CONST.BASE_REVEAL_NIGHT_M + rank * OW_TRACK_CONST.RANK_REVEAL_NIGHT_M;
  }
  return OW_TRACK_CONST.BASE_REVEAL_DAY_M + rank * OW_TRACK_CONST.RANK_REVEAL_DAY_M;
}

/** Distance (m) at which fresh band spoor & camp smoke are visible in 'tracks' mode. */
export function overworldSpoorRadiusM(ctx = {}) {
  const rank = activeRangerRank(ctx);
  return OW_TRACK_CONST.BASE_SPOOR_M + rank * OW_TRACK_CONST.RANK_SPOOR_M;
}

/**
 * Whether an Overworld 3D band sprite (`tvBandSpritesStep`) should be visible.
 * Always true when chasing or when Overworld tracking mode is 'classic'.
 */
export function isBandSpriteRevealed(distM, ctx = {}) {
  if (ctx.chasing) return true;
  const mode = ctx.mode ?? waysOverworldTrackingMode();
  if (mode === 'classic') return true;
  return Number.isFinite(distM) && distM <= overworldRevealRadiusM(ctx);
}

/**
 * Whether a Wild Giant on Held Map (`paintWildGiants`) should be hidden in fog.
 */
export function shouldHideWildGiantOnMap(distM, ctx = {}) {
  const mode = ctx.mode ?? waysOverworldTrackingMode();
  if (mode === 'classic') return false;
  if (ctx.spotted) return false;
  return !(Number.isFinite(distM) && distM <= overworldRevealRadiusM(ctx));
}

// ── Overworld Tracks & Fog Mark Filter ───────────────────────────────────────

function isFinitePos3(p) {
  return Boolean(p && typeof p.length === 'number' && p.length >= 3 && Number.isFinite(p[0]) && Number.isFinite(p[2]));
}

function distXZ(a, b) {
  if (!isFinitePos3(a) || !isFinitePos3(b)) return Infinity;
  return Math.hypot(a[0] - b[0], a[2] - b[2]);
}

function isProtectedMark(m) {
  const key = String(m?.key ?? '');
  // Frontier v2 peaceful roadside posts & spotted strongholds + Mini-Dungeons MUST NEVER be hidden
  if (key.startsWith('frontier:') || key.startsWith('minidungeon:') || key.startsWith('md:')) return true;
  const kind = String(m?.kind ?? '');
  if (/\bchase\b/.test(kind)) return true; // active pursuit is never hidden
  return false;
}

/**
 * Filters raw `travelViewMarks()` output for `Tracks & Fog` / `Immersive` modes.
 * Never mutates `src/scenes/travelViewMarks.js` or the input mark objects.
 *
 * @param {Array<any>} marks
 * @param {{
 *   playerPos?: ArrayLike<number>|null,
 *   night?: boolean,
 *   mode?: 'tracks'|'immersive'|'classic',
 *   rangerRank?: number,
 *   bandTrailPoints?: (bandId: string) => Array<{ at: number[], age01?: number, heading?: number }>|null,
 *   alertedCamps?: Set<string>|null,
 * }} [ctx]
 * @returns {Array<any>}
 */
export function filterOverworldMarks(marks, ctx = {}) {
  if (!Array.isArray(marks) || marks.length === 0) return marks ?? [];
  const mode = ctx.mode ?? waysOverworldTrackingMode();
  if (mode === 'classic') return marks;

  const pPos = ctx.playerPos ?? null;
  const revealM = overworldRevealRadiusM(ctx);
  const spoorM = overworldSpoorRadiusM(ctx);
  const rank = activeRangerRank(ctx);
  const wayfarerFightM = rank > 0 ? OW_TRACK_CONST.WAYFARER_FIGHT_RANGER_M : OW_TRACK_CONST.WAYFARER_FIGHT_BASE_M;

  const out = [];
  for (let i = 0; i < marks.length; i++) {
    const m = marks[i];
    if (!m) continue;
    if (isProtectedMark(m)) {
      out.push(m);
      continue;
    }

    const kind = String(m.kind ?? '');
    const key = String(m.key ?? '');
    const firstWord = kind.split(' ')[0];

    // 1. LivingRoads 'wayfarer fight' — cap sight distance (450m Rank 0 / 800m Ranger)
    if (firstWord === 'wayfarer' && /\bfight\b/.test(kind)) {
      const d = distXZ(pPos, m.at);
      if (d <= wayfarerFightM) out.push(m);
      continue;
    }

    // 2. Roaming enemy bands (not chasing)
    if (firstWord === 'band') {
      const d = distXZ(pPos, m.at);
      if (d <= revealM) {
        out.push(m);
        continue;
      }
      if (mode === 'immersive' || d > spoorM) {
        continue; // hidden in fog
      }
      // mode === 'tracks' and revealM < d <= spoorM -> replace with fresh spoor trail
      const bandId = key.startsWith('band:') ? key.slice(5) : key;
      const danger = d < OW_TRACK_CONST.DANGER_TIP_M;
      const trail = typeof ctx.bandTrailPoints === 'function' ? ctx.bandTrailPoints(bandId) : null;
      if (Array.isArray(trail) && trail.length > 0) {
        for (let j = 0; j < trail.length; j++) {
          const pt = trail[j];
          if (!isFinitePos3(pt?.at)) continue;
          const isTip = j === trail.length - 1;
          out.push({
            key: `track:${bandId}:${j}`,
            at: pt.at,
            label: isTip
              ? (danger
                ? t('ways.overworld.dangerTrackLabel', 'Nearby Spoor')
                : t('ways.overworld.trackLabel', 'Fresh Tracks'))
              : '',
            kind: isTip && danger ? 'track tip danger' : isTip ? 'track tip' : 'track',
            age01: Number.isFinite(pt.age01) ? pt.age01 : j / Math.max(1, trail.length - 1),
            heading: Number.isFinite(pt.heading) ? pt.heading : undefined,
            danger: isTip && danger,
            tipPoint: isTip,
            pick: false,
          });
        }
      } else {
        // Fallback single spoor chevron at band's position if no trail steps supplied
        out.push({
          key: `track:${bandId}:0`,
          at: m.at,
          label: danger
            ? t('ways.overworld.dangerTrackLabel', 'Nearby Spoor')
            : t('ways.overworld.trackLabel', 'Fresh Tracks'),
          kind: danger ? 'track tip danger' : 'track tip',
          age01: 1,
          danger,
          tipPoint: true,
          pick: false,
        });
      }
      continue;
    }

    // 3. Standing wilderness camps (unaware camps show campfire smoke curl instead of raw tent icon)
    if (firstWord === 'camp') {
      const campKey = key.startsWith('camp:') ? key.slice(5) : key;
      const alerted = Boolean(ctx.alertedCamps?.has(campKey)) || String(m.label ?? '').startsWith('!');
      const d = distXZ(pPos, m.at);
      if (alerted || d <= revealM) {
        out.push(m);
        continue;
      }
      if (mode === 'immersive' || d > spoorM) {
        continue;
      }
      out.push({
        key: `track:smoke:${campKey}`,
        at: m.at,
        label: t('ways.overworld.smokeLabel', 'Campfire Smoke'),
        kind: d < OW_TRACK_CONST.DANGER_TIP_M ? 'track smoke danger' : 'track smoke',
        smoke: true,
        danger: d < OW_TRACK_CONST.DANGER_TIP_M,
        pick: false,
      });
      continue;
    }

    // 4. Wild Giants (`giant:*`) — respect reveal radius instead of global leak
    if (key.startsWith('giant:')) {
      const d = distXZ(pPos, m.at);
      if (d <= revealM) {
        out.push(m);
      } else if (mode === 'tracks' && d <= spoorM) {
        out.push({
          key: `track:${key}`,
          at: m.at,
          label: t('ways.overworld.dangerTrackLabel', 'Nearby Spoor'),
          kind: d < OW_TRACK_CONST.DANGER_TIP_M ? 'track tip danger' : 'track tip',
          age01: 1,
          danger: d < OW_TRACK_CONST.DANGER_TIP_M,
          tipPoint: true,
          pick: false,
        });
      }
      continue;
    }

    // Everything else (towns, buildings, dungeons, quests, bounties, Frontier, Mini-Dungeons, travellers, gathering, sea sites) passes through untouched!
    out.push(m);
  }
  return out;
}

// ── Unified Pure-Leaf Quarry Contract (Shared by Ranger W2 & Druid W3) ───────

export const QUARRY_AMBUSH_MAX_MULT = 2.25;
export const QUARRY_ARMOR_PIERCE_MAX = 0.50;

/** @type {{ targetKey: string|null, targetRef: any, mobileType: number|null, label: string, markedAtMs: number, expiresAtMs: number } | null} */
let _activeQuarry = null;

function foeKeyOf(foe) {
  if (!foe) return null;
  if (foe.id != null) return String(foe.id);
  if (foe.uid != null) return String(foe.uid);
  if (foe.entity?.uid != null) return String(foe.entity.uid);
  return null;
}

/** Sets the player's currently tracked Quarry (transient runtime state — never saved). */
export function setActiveQuarry(foe, opts = {}) {
  if (!foe) {
    _activeQuarry = null;
    return null;
  }
  const nowMs = Number.isFinite(opts.nowMs) ? opts.nowMs : Date.now();
  const durationMs = Number.isFinite(opts.durationMs) ? opts.durationMs : 120_000;
  _activeQuarry = {
    targetKey: foeKeyOf(foe),
    targetRef: foe,
    mobileType: foe?.entity?.mobileType ?? foe?.mobileType ?? null,
    label: String(opts.label ?? foe?.entity?.name ?? foe?.name ?? t('ways.hud.quarry', 'Quarry')),
    markedAtMs: nowMs,
    expiresAtMs: nowMs + durationMs,
  };
  return _activeQuarry;
}

/** Clears active Quarry mark. */
export function clearActiveQuarry() {
  _activeQuarry = null;
}

/** Returns current active Quarry record if unexpired, else null. */
export function getActiveQuarry(nowMs = Date.now()) {
  if (!_activeQuarry) return null;
  if (nowMs >= _activeQuarry.expiresAtMs) {
    _activeQuarry = null;
    return null;
  }
  if (_activeQuarry.targetRef && (_activeQuarry.targetRef.dead || (_activeQuarry.targetRef.entity?.health ?? 1) <= 0)) {
    _activeQuarry = null;
    return null;
  }
  return _activeQuarry;
}

/**
 * Pure-leaf Quarry mark query for a foe record or entity.
 * Returns `{ marked: boolean, reveal: boolean, label: string }` (used by combatVisuals, HUD, W2/W3).
 */
export function quarryMarkInfo(foe, nowMs = Date.now()) {
  const q = getActiveQuarry(nowMs);
  if (!q || !foe) return { marked: false, reveal: false, label: '' };
  const matchesRef = q.targetRef === foe || q.targetRef?.entity === foe || q.targetRef === foe?.entity;
  const fk = foeKeyOf(foe);
  const matchesKey = Boolean(q.targetKey && fk && q.targetKey === fk);
  const marked = matchesRef || matchesKey;
  return { marked, reveal: marked, label: marked ? q.label : '' };
}

const NEUTRAL_QUARRY_MODS = Object.freeze({
  marked: false,
  sweetSpotWindowMult: 1.0,
  overHoldDrainMult: 1.0,
  toHitBonus: 0,
  ambushDmgMult: 1.0,
  armorPiercePct: 0,
  trapPotencyMult: 1.0,
});

/**
 * Canonical Quarry combat modifier contract (0 double-stacking across Ranger/Druid/Bestiary).
 * @param {any} attacker
 * @param {any} target
 * @param {{ unaware?: boolean, nowMs?: number, basePiercePct?: number, staminaMode?: string }} [ctx]
 */
export function quarryCombatMods(attacker, target, ctx = {}) {
  if (!attacker?.isPlayer || attacker.peer || !waysMasterOn() || !isWayActive('ranger')) {
    return NEUTRAL_QUARRY_MODS;
  }
  const info = quarryMarkInfo(target, ctx.nowMs);
  if (!info.marked) return NEUTRAL_QUARRY_MODS;

  const rank = wayRank('ranger');
  const sweetSpotWindowMult = rank >= 3 ? 1.25 : 1.15;
  const staminaMode = ctx.staminaMode ?? 'combat';
  const overHoldDrainMult = staminaMode === 'combat' || staminaMode === 'light' ? 0.80 : 1.0;
  const toHitBonus = rank >= 5 ? 20 : rank >= 3 ? 15 : 10;
  const rawAmbush = rank >= 5 ? 1.35 : rank >= 3 ? 1.25 : 1.15;
  const ambushDmgMult = ctx.unaware ? Math.min(QUARRY_AMBUSH_MAX_MULT, rawAmbush) : 1.0;
  const basePierce = Number.isFinite(ctx.basePiercePct) ? Math.max(0, /** @type {number} */ (ctx.basePiercePct)) : 0;
  const bonusPierce = rank >= 3 ? 0.10 : 0;
  const armorPiercePct = Math.min(QUARRY_ARMOR_PIERCE_MAX, basePierce + bonusPierce) - basePierce;

  return {
    marked: true,
    sweetSpotWindowMult,
    overHoldDrainMult,
    toHitBonus,
    ambushDmgMult,
    armorPiercePct: Math.max(0, armorPiercePct),
    trapPotencyMult: 1.25,
  };
}

registerWaysCleanupHandler('rangerTracking:quarry', (scope) => {
  if (scope === 'all' || scope === 'scene' || scope === 'restore' || scope === 'ranger') {
    clearActiveQuarry();
  }
});
