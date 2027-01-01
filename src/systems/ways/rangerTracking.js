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
import { registerQuarryRevealHook } from '../combatVisuals.js';
import { registerFoeSightMultProvider } from '../../characters/enemy/enemyMotor.js';
import { registerAvoidEncounterBonusHook } from '../travel/travelOptions.js';
import { isSecretMover, boxDistance, senseCard, SENSE_FORM } from '../dungeon/dungeonSense.js';
import { NOTE_MAX_CHARACTERS } from '../automap/automap.js';
import { grantRoadIntelBuff } from '../living/travelDirector.js';
import { discoverHotspot } from '../riskHotspots.js';
import { REGION_NAMES } from '../../formats/mapsTables.js';
import { liveStat } from '../statMods.js';
import { waysMasterOn, waysOverworldTrackingMode, registerWaysCleanupHandler, getWayData, WAY_IDS } from './waysStore.js';
import { isWayActive, wayRank, recordWayDeed, hasWayBoon } from './waysCore.js';
import { archetypeForMobileType } from './trackAtlas.js';
import { getActiveElusivePrey, getRegionalElusivePrey } from './elusivePrey.js';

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
  const boonBonus = hasWayBoon('ranger', 'keen_eye') ? 40 : 0;
  if (ctx.night) {
    return OW_TRACK_CONST.BASE_REVEAL_NIGHT_M + rank * OW_TRACK_CONST.RANK_REVEAL_NIGHT_M + boonBonus;
  }
  return OW_TRACK_CONST.BASE_REVEAL_DAY_M + rank * OW_TRACK_CONST.RANK_REVEAL_DAY_M + boonBonus;
}

/** Distance (m) at which fresh band spoor & camp smoke are visible in 'tracks' mode. */
export function overworldSpoorRadiusM(ctx = {}) {
  const rank = activeRangerRank(ctx);
  const boonBonus = (hasWayBoon('ranger', 'keen_eye') ? 120 : 0) + (hasWayBoon('ranger', 'wild_lord') ? 80 : 0);
  return OW_TRACK_CONST.BASE_SPOOR_M + rank * OW_TRACK_CONST.RANK_SPOOR_M + boonBonus;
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

// ── Dynamic Track Identification (Willpower/Intelligence + Ranger Rank) ──────

function trackClassLabel(archetype) {
  switch (archetype) {
    case 'paw':
      return t('ways.track.class.paw', 'Beast Tracks');
    case 'claw':
      return t('ways.track.class.claw', 'Claw Tracks');
    case 'hoof':
      return t('ways.track.class.hoof', 'Hoof Prints');
    case 'drag':
      return t('ways.track.class.drag', 'Drag Trails');
    default:
      return t('ways.track.class.boot', 'Boot Prints');
  }
}

function approxGroupSizeLabel(count) {
  if (count <= 1) return t('ways.track.size.lone', 'lone');
  if (count <= 4) return t('ways.track.size.few', 'few');
  return t('ways.track.size.many', 'many');
}

/**
 * Computes canonical track-reading skill from Willpower (0.6) + Intelligence (0.4),
 * Ranger rank (+16/rank), Druid beast-only affinity (+12 on paw/claw when Ranger=0),
 * and night/storm penalty (0.85x).
 * @param {{ entity?: any, rangerRank?: number, druidRank?: number, mobileType?: number|null, archetype?: string|null, night?: boolean, storm?: boolean }} [ctx]
 */
export function computeTrackReadingScore(ctx = {}) {
  const wil = ctx.entity ? Number(liveStat(ctx.entity, 'willpower')) || 0 : 50;
  const intel = ctx.entity ? Number(liveStat(ctx.entity, 'intelligence')) || 0 : 50;
  const statBase = Math.max(0, Math.min(100, 0.6 * wil + 0.4 * intel));
  const rRank = activeRangerRank(ctx);
  const dRank = Number.isFinite(ctx.druidRank)
    ? Math.max(0, Math.min(5, ctx.druidRank | 0))
    : (isWayActive('druid') ? wayRank('druid') : 0);
  const arch = ctx.archetype ?? (ctx.mobileType != null ? archetypeForMobileType(ctx.mobileType) : 'boot');
  const druidBeastBonus = rRank === 0 && dRank > 0 && (arch === 'paw' || arch === 'claw') ? 12 : 0;
  const trackSkill = statBase + rRank * 16 + druidBeastBonus;
  const envMult = ctx.night || ctx.storm ? 0.85 : 1.0;
  return { statBase, rangerRank: rRank, druidRank: dRank, archetype: arch, trackSkill, envMult };
}

/**
 * Pure dynamic track description across 4 precision tiers (0 -> 1 -> 2 -> 3a -> 3b):
 * - Tier 0: vague tracks / smoke
 * - Tier 1: archetype class (Boot/Beast/Claw/Hoof/Drag)
 * - Tier 2: who passed (enemy name)
 * - Tier 3a: who + approximate size (lone / few / many) — max for non-Ranger (Rank 0)
 * - Tier 3b: who + exact count — Ranger Rank II+ only
 *
 * @param {{
 *   surface?: 'overworld_band' | 'overworld_camp' | 'ground_3d',
 *   distM?: number,
 *   revealM?: number,
 *   spoorM?: number,
 *   danger?: boolean,
 *   mobileType?: number|null,
 *   archetype?: string|null,
 *   name?: string,
 *   count?: number,
 *   entity?: any,
 *   rangerRank?: number,
 *   druidRank?: number,
 *   night?: boolean,
 *   storm?: boolean,
 * }} [ctx]
 * @returns {{ tier: 0 | 1 | 2 | '3a' | '3b', clarity: number, label: string, archetype: string }}
 */
export function describeTrackSpoor(ctx = {}) {
  const surface = ctx.surface ?? 'overworld_band';
  const { trackSkill, rangerRank: rRank, envMult, archetype } = computeTrackReadingScore(ctx);
  let closeness;
  if (surface === 'ground_3d') {
    closeness = 0.90;
  } else {
    const spoorM = Number.isFinite(ctx.spoorM) ? Number(ctx.spoorM) : 600;
    const revealM = Number.isFinite(ctx.revealM) ? Number(ctx.revealM) : 260;
    const distM = Number.isFinite(ctx.distM) ? Number(ctx.distM) : spoorM;
    const span = Math.max(1, spoorM - revealM);
    closeness = Math.max(0, Math.min(1, (spoorM - distM) / span));
  }
  const clarity = trackSkill * envMult + closeness * 55;
  const cleanName = String(ctx.name ?? '').trim();
  const n = Number.isFinite(ctx.count) && Number(ctx.count) > 0 ? Math.trunc(Number(ctx.count)) : 0;

  /** @type {0 | 1 | 2 | '3a' | '3b'} */
  let tier = 0;
  if (clarity >= 130 && rRank >= 2 && cleanName && n > 0) tier = '3b';
  else if (clarity >= 118 && cleanName && n > 0) tier = '3a';
  else if (clarity >= 102 && cleanName) tier = 2;
  else if (clarity >= 65) tier = 1;

  if (surface === 'ground_3d') {
    if (tier === '3b') {
      return {
        tier,
        clarity,
        archetype,
        label: t('ways.track.whisperWhoSize', 'Fresh tracks of {name} ({count}) lead onward.', {
          name: cleanName,
          count: String(n),
        }),
      };
    }
    if (tier === '3a') {
      return {
        tier,
        clarity,
        archetype,
        label: t('ways.track.whisperWhoSize', 'Fresh tracks of {name} ({count}) lead onward.', {
          name: cleanName,
          count: approxGroupSizeLabel(n),
        }),
      };
    }
    if (tier === 2) {
      return {
        tier,
        clarity,
        archetype,
        label: t('ways.track.whisperWho', 'Fresh tracks of {name} mark the ground ahead.', {
          name: cleanName,
        }),
      };
    }
    return { tier, clarity, archetype, label: '' };
  }

  if (surface === 'overworld_camp') {
    if (tier === '3b') {
      return {
        tier,
        clarity,
        archetype,
        label: t('ways.track.campWhoSize', 'Camp: {name} ({count})', { name: cleanName, count: String(n) }),
      };
    }
    if (tier === '3a') {
      return {
        tier,
        clarity,
        archetype,
        label: t('ways.track.campWhoSize', 'Camp: {name} ({count})', { name: cleanName, count: approxGroupSizeLabel(n) }),
      };
    }
    if (tier === 2) {
      return {
        tier,
        clarity,
        archetype,
        label: t('ways.track.campWho', 'Camp: {name}', { name: cleanName }),
      };
    }
    if (tier === 1) {
      return {
        tier,
        clarity,
        archetype,
        label: t('ways.track.campClass', 'Campfire Smoke ({cls})', { cls: trackClassLabel(archetype) }),
      };
    }
    return { tier: 0, clarity, archetype, label: t('ways.overworld.smokeLabel', 'Campfire Smoke') };
  }

  // overworld_band
  if (tier === '3b') {
    return {
      tier,
      clarity,
      archetype,
      label: t('ways.track.owWhoSize', '{name} ({count})', { name: cleanName, count: String(n) }),
    };
  }
  if (tier === '3a') {
    return {
      tier,
      clarity,
      archetype,
      label: t('ways.track.owWhoSize', '{name} ({count})', { name: cleanName, count: approxGroupSizeLabel(n) }),
    };
  }
  if (tier === 2) {
    return {
      tier,
      clarity,
      archetype,
      label: t('ways.track.owWho', 'Tracks: {name}', { name: cleanName }),
    };
  }
  if (tier === 1) {
    return { tier, clarity, archetype, label: trackClassLabel(archetype) };
  }
  return {
    tier: 0,
    clarity,
    archetype,
    label: ctx.danger
      ? t('ways.overworld.dangerTrackLabel', 'Nearby Spoor')
      : t('ways.overworld.trackLabel', 'Fresh Tracks'),
  };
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
 *   playerEntity?: any,
 *   night?: boolean,
 *   storm?: boolean,
 *   mode?: 'tracks'|'immersive'|'classic',
 *   rangerRank?: number,
 *   bandTrailPoints?: (bandId: string) => Array<{ at: number[], age01?: number, heading?: number }>|null,
 *   bandInfo?: (bandId: string) => { mobileType?: number, name?: string, count?: number }|null,
 *   campInfo?: (campKey: string) => { mobileType?: number, name?: string, count?: number, kind?: string }|null,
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
    const kind = String(m.kind ?? '');
    const key = String(m.key ?? '');
    if (isProtectedMark(m)) {
      out.push(m);
      if (mode === 'tracks' && m.hostileUndiscoveredCamp) {
        const d = distXZ(pPos, m.at);
        if (d <= spoorM) {
          const mdKey = key.startsWith('md:') ? key.slice(3) : key;
          const danger = d < OW_TRACK_CONST.DANGER_TIP_M;
          out.push({
            key: `track:smoke:md:${mdKey}`,
            at: m.at,
            label: '',
            kind: danger ? 'track smoke danger' : 'track smoke',
            smoke: true,
            ...((rank >= 1 || danger) ? { arcRadiusM: 140 } : {}),
            danger,
            pick: false,
          });
        }
      }
      continue;
    }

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
      const bandArcM = (rank >= 1 || danger) ? (ctx.night ? 190 : 320) : 0;
      const useDynamicBand = Boolean(ctx.bandInfo || ctx.playerEntity);
      let tipLabel = danger
        ? t('ways.overworld.dangerTrackLabel', 'Nearby Spoor')
        : t('ways.overworld.trackLabel', 'Fresh Tracks');
      if (useDynamicBand) {
        const info = ctx.bandInfo?.(bandId) ?? null;
        tipLabel = describeTrackSpoor({
          surface: 'overworld_band',
          distM: d,
          revealM,
          spoorM,
          danger,
          mobileType: info?.mobileType ?? null,
          name: info?.name ?? '',
          count: info?.count ?? 0,
          entity: ctx.playerEntity ?? null,
          rangerRank: rank,
          night: Boolean(ctx.night),
          storm: Boolean(ctx.storm),
        }).label;
      }
      const trail = typeof ctx.bandTrailPoints === 'function' ? ctx.bandTrailPoints(bandId) : null;
      if (Array.isArray(trail) && trail.length > 0) {
        for (let j = 0; j < trail.length; j++) {
          const pt = trail[j];
          if (!isFinitePos3(pt?.at)) continue;
          const isTip = j === trail.length - 1;
          out.push({
            key: `track:${bandId}:${j}`,
            at: pt.at,
            label: isTip ? tipLabel : '',
            kind: isTip && danger ? 'track tip danger' : isTip ? 'track tip' : 'track',
            age01: Number.isFinite(pt.age01) ? pt.age01 : j / Math.max(1, trail.length - 1),
            heading: Number.isFinite(pt.heading) ? pt.heading : undefined,
            trackGroup: bandId,
            trackIdx: j,
            ...(isTip && bandArcM > 0 ? { arcRadiusM: bandArcM } : {}),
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
          label: tipLabel,
          kind: danger ? 'track tip danger' : 'track tip',
          age01: 1,
          trackGroup: bandId,
          trackIdx: 0,
          ...(bandArcM > 0 ? { arcRadiusM: bandArcM } : {}),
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
      const useDynamicCamp = Boolean(ctx.campInfo || ctx.playerEntity);
      let smokeLabel = t('ways.overworld.smokeLabel', 'Campfire Smoke');
      if (useDynamicCamp) {
        const info = ctx.campInfo?.(campKey) ?? null;
        smokeLabel = describeTrackSpoor({
          surface: 'overworld_camp',
          distM: d,
          revealM,
          spoorM,
          danger: d < OW_TRACK_CONST.DANGER_TIP_M,
          mobileType: info?.mobileType ?? null,
          name: info?.name ?? String(m.label ?? '').replace(/^!\s*/, '').replace(/\s+(camp|pack|band),\s*\d+$/i, '').trim(),
          count: info?.count ?? 0,
          entity: ctx.playerEntity ?? null,
          rangerRank: rank,
          night: Boolean(ctx.night),
          storm: Boolean(ctx.storm),
        }).label;
      }
      out.push({
        key: `track:smoke:${campKey}`,
        at: m.at,
        label: smokeLabel,
        kind: d < OW_TRACK_CONST.DANGER_TIP_M ? 'track smoke danger' : 'track smoke',
        smoke: true,
        ...((rank >= 1 || d < OW_TRACK_CONST.DANGER_TIP_M) ? { arcRadiusM: 140 } : {}),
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
          ...((rank >= 1 || d < OW_TRACK_CONST.DANGER_TIP_M) ? { arcRadiusM: 220 } : {}),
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
  const qBoon = hasWayBoon('ranger', 'quarry_mark');
  const sweetSpotWindowMult = rank >= 3 ? 1.25 : 1.15;
  const staminaMode = ctx.staminaMode ?? 'combat';
  const overHoldDrainMult = staminaMode === 'combat' || staminaMode === 'light' ? 0.80 : 1.0;
  const toHitBonus = (rank >= 5 ? 20 : rank >= 3 ? 15 : 10) + (qBoon ? 10 : 0);
  const rawAmbush = (rank >= 5 ? 1.35 : rank >= 3 ? 1.25 : 1.15) + (qBoon ? 0.10 : 0);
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
  if (scope === 'all' || scope === 'restore') {
    _trailIntelDays.clear();
    _wayRumorDays.clear();
  }
});

// Wire pure-leaf hooks into combatVisuals.js, travelOptions.js & enemyMotor.js without creating boot-graph cycles
registerQuarryRevealHook((foe) => quarryMarkInfo(foe).reveal);
registerAvoidEncounterBonusHook(() => rangerAvoidEncounterBonus());
registerFoeSightMultProvider((ctx) => rangerFoeSightMult(ctx));

// ── W2: Evasion, Windward Approach & Shadow-Stalking ─────────────────────────

export const RANGER_TRACK_W2_CONST = Object.freeze({
  AVOID_PER_RANK: 6,           // +6..+30 across ranks I..V
  AVOID_CAP: 95, // 95% cap (mirrors AVOID_ENCOUNTER_RANGER_CAP in travelOptions.js)
  DIRECT_LOCK_EXT_M: 45,
  DIRECT_LOCK_DUN_M: 35,
  HOVER_WHISPER_M: 4.5,
  HOVER_WHISPER_COS: Math.cos((35 * Math.PI) / 180),
  LISTEN_DOOR_REACH_M: 3.0,
  LISTEN_FOE_DEPTH_M: 14.0,
  LISTEN_HOLD_MS: 8000,
  COLD_DRAFT_REACH_M: 6.0,
  BLAZE_TRAIL_MAX: 12,
  FRONTIER_PEACEFUL_BUFFER_M: 48,
});

/**
 * Ranger encounter-evasion bonus (`+6..+30`, capped at 95% in `avoidEncounterChance`).
 * Returns `0` whenever Ways or Way of the Ranger is inactive.
 * @param {{ rangerRank?: number } | null} [ctx]
 */
export function rangerAvoidEncounterBonus(ctx = null) {
  if (ctx && Number.isFinite(ctx.rangerRank)) {
    const r = Math.max(0, Math.min(5, ctx.rangerRank | 0));
    return r * RANGER_TRACK_W2_CONST.AVOID_PER_RANK + (hasWayBoon('ranger', 'wind_reader') ? 8 : 0);
  }
  if (!waysMasterOn() || !isWayActive('ranger')) return 0;
  return wayRank('ranger') * RANGER_TRACK_W2_CONST.AVOID_PER_RANK + (hasWayBoon('ranger', 'wind_reader') ? 8 : 0);
}

/**
 * Windward approach foe sight multiplier (`0.85..0.70`, i.e. `-15%..-30%` sight)
 * using `wind.js` `wd.windV` (`[wx, wz]`).
 * Upwind = wind blows FROM the foe TOWARD the player (`dot(unit(player - foe), unit(windV)) >= 0.25`).
 *
 * @param {{
 *   windV?: ArrayLike<number>|null,
 *   playerPos?: ArrayLike<number>|null,
 *   foePos?: ArrayLike<number>|null,
 *   rangerRank?: number,
 * }} [ctx]
 */
export function windwardSightMult(ctx = {}) {
  const rank = Number.isFinite(ctx.rangerRank)
    ? Math.max(0, Math.min(5, ctx.rangerRank | 0))
    : (waysMasterOn() && isWayActive('ranger') ? wayRank('ranger') : 0);
  if (rank <= 0) return 1.0;

  const wv = ctx.windV;
  if (!wv || typeof wv.length !== 'number' || wv.length < 2) return 1.0;
  const wx = Number(wv[0]);
  const wz = Number(wv[1]);
  const wLen = Math.hypot(wx, wz);
  if (!Number.isFinite(wLen) || wLen < 0.002) return 1.0;

  const p = ctx.playerPos;
  const f = ctx.foePos;
  if (!isFinitePos3(p) || !isFinitePos3(f)) return 1.0;
  const dx = p[0] - f[0];
  const dz = p[2] - f[2];
  const dLen = Math.hypot(dx, dz);
  if (!(dLen > 0.5)) return 1.0;

  // Wind blowing from foe toward player carries player's scent away from foe
  const dot = (dx * wx + dz * wz) / (dLen * wLen);
  if (dot < 0.25) return 1.0;

  if (rank >= 5) return 0.70;
  if (rank >= 3) return 0.78;
  return 0.85;
}

/**
 * Shadow-Stalking foe sight multiplier (`0.85..0.75`, i.e. `-15%..-25%` sight)
 * when crouching in unlit darkness (no lit torch/lantern) inside a dungeon or dark area.
 *
 * @param {{
 *   crouching?: boolean,
 *   torchLit?: boolean,
 *   ambient?: number,
 *   inDungeon?: boolean,
 *   rangerRank?: number,
 * }} [ctx]
 */
export function shadowStalkSightMult(ctx = {}) {
  const rank = Number.isFinite(ctx.rangerRank)
    ? Math.max(0, Math.min(5, ctx.rangerRank | 0))
    : (waysMasterOn() && isWayActive('ranger') ? wayRank('ranger') : 0);
  if (rank <= 0) return 1.0;
  if (!ctx.crouching || ctx.torchLit) return 1.0;
  const amb = Number.isFinite(ctx.ambient) ? Number(ctx.ambient) : (ctx.inDungeon ? 0.2 : 1.0);
  if (!ctx.inDungeon && amb > 0.35) return 1.0;
  if (ctx.inDungeon && amb > 0.55) return 1.0;

  if (rank >= 5) return 0.75;
  if (rank >= 3) return 0.80;
  return 0.85;
}

/**
 * Combined Ranger foe-sight multiplier (Windward exterior + Shadow-Stalking dark/dungeon).
 * Floored at `0.55` so stealth stays responsive without turning foes blind.
 * @param {any} [ctx]
 */
export function rangerFoeSightMult(ctx = {}) {
  return Math.max(0.55, windwardSightMult(ctx) * shadowStalkSightMult(ctx));
}

// ── W2: Dungeon Tracking — Listen at Doors, Cold-Draft & Blaze Trail ─────────

/**
 * Listen at Doors: when crouching or in Info mode within `3.0m` of a closed dungeon door,
 * detects foes within `14.0m` on the far side and emits `8s` `_trackPool` compass pips.
 *
 * @param {{
 *   playerPos?: ArrayLike<number>|null,
 *   doorPos?: ArrayLike<number>|null,
 *   doorNormal?: ArrayLike<number>|null,
 *   foes?: Iterable<any>,
 *   crouching?: boolean,
 *   infoMode?: boolean,
 *   rangerRank?: number,
 *   nowMs?: number,
 * }} [ctx]
 * @returns {Array<{ key: string, mark: string, at: [number, number, number], d: number, reach: number, expiresAtMs: number }>}
 */
export function listenAtDoorFoes(ctx = {}) {
  const rank = Number.isFinite(ctx.rangerRank)
    ? Math.max(0, Math.min(5, ctx.rangerRank | 0))
    : (waysMasterOn() && isWayActive('ranger') ? wayRank('ranger') : 0);
  if (rank <= 0) return [];
  if (!ctx.crouching && !ctx.infoMode) return [];
  const p = ctx.playerPos;
  const dPos = ctx.doorPos;
  if (!isFinitePos3(p) || !isFinitePos3(dPos)) return [];

  const doorDist = Math.hypot(p[0] - dPos[0], p[2] - dPos[2]);
  if (doorDist > RANGER_TRACK_W2_CONST.LISTEN_DOOR_REACH_M) return [];

  const nowMs = Number.isFinite(ctx.nowMs) ? Number(ctx.nowMs) : Date.now();
  const expiresAtMs = nowMs + RANGER_TRACK_W2_CONST.LISTEN_HOLD_MS;
  const maxDepth = RANGER_TRACK_W2_CONST.LISTEN_FOE_DEPTH_M + rank * 1.5;

  // Determine direction from player through door so we prefer foes beyond the threshold
  let thruX = dPos[0] - p[0];
  let thruZ = dPos[2] - p[2];
  const thruLen = Math.hypot(thruX, thruZ);
  if (thruLen > 1e-4) {
    thruX /= thruLen;
    thruZ /= thruLen;
  } else if (ctx.doorNormal && Number.isFinite(ctx.doorNormal[0]) && Number.isFinite(ctx.doorNormal[2])) {
    thruX = Number(ctx.doorNormal[0]);
    thruZ = Number(ctx.doorNormal[2]);
  } else {
    thruX = 0;
    thruZ = 0;
  }

  /** @type {Array<{ key: string, mark: string, at: [number, number, number], d: number, reach: number, expiresAtMs: number }>} */
  const out = [];
  let idx = 0;
  for (const f of ctx.foes ?? []) {
    if (!f || f.dead || f._gone || f.allied || f.companion != null) continue;
    const fp = f.ai?.feet ?? f.pos ?? f.feet;
    if (!isFinitePos3(fp)) continue;
    const dx = fp[0] - dPos[0];
    const dy = (fp[1] ?? dPos[1]) - dPos[1];
    const dz = fp[2] - dPos[2];
    const distFromDoor = Math.hypot(dx, dz);
    if (distFromDoor > maxDepth || Math.abs(dy) > 4.5) continue;
    // Skip foes standing right behind the player on the same side of the door
    if ((thruX !== 0 || thruZ !== 0) && distFromDoor > 0.5) {
      const sideDot = (dx * thruX + dz * thruZ) / distFromDoor;
      if (sideDot < -0.15) continue;
    }
    const dPlayer = Math.hypot(fp[0] - p[0], fp[2] - p[2]);
    out.push({
      key: `listen:${foeKeyOf(f) ?? idx++}`,
      mark: 'way_sonar',
      at: [fp[0], fp[1], fp[2]],
      d: dPlayer,
      reach: maxDepth + 4,
      expiresAtMs,
    });
  }
  out.sort((a, b) => a.d - b.d);
  if (out.length > 6) out.length = 6;
  return out;
}

/**
 * Cold-Draft Secret Sense (Rank II+): detects unmoved secret doors/walls (`isSecretMover`)
 * within `6.0m` of the player's eye in dungeons.
 *
 * @param {{
 *   eye?: ArrayLike<number>|null,
 *   objects?: Iterable<any>,
 *   chainTargets?: Set<string>|null,
 *   boxOf?: (o: any) => { min: number[], max: number[] } | null,
 *   rangerRank?: number,
 * }} [ctx]
 */
export function detectColdDraftSecrets(ctx = {}) {
  const rank = Number.isFinite(ctx.rangerRank)
    ? Math.max(0, Math.min(5, ctx.rangerRank | 0))
    : (waysMasterOn() && isWayActive('ranger') ? wayRank('ranger') : 0);
  if (rank < 2) return [];
  const eye = ctx.eye;
  if (!isFinitePos3(eye) || !ctx.objects || !ctx.chainTargets || typeof ctx.boxOf !== 'function') {
    return [];
  }
  const out = [];
  for (const o of ctx.objects) {
    if (!isSecretMover(o, ctx.chainTargets)) continue;
    const box = ctx.boxOf(o);
    if (!box || !isFinitePos3(box.min) || !isFinitePos3(box.max)) continue;
    const d = boxDistance(box, /** @type {number[]} */ ([eye[0], eye[1], eye[2]]));
    if (!(d <= RANGER_TRACK_W2_CONST.COLD_DRAFT_REACH_M)) continue;
    const card = senseCard(box);
    out.push({
      key: `cold_draft:${o.key}`,
      objectKey: o.key,
      d,
      at: card.at,
      w: card.w,
      h: card.h,
      form: SENSE_FORM.secret,
    });
  }
  out.sort((a, b) => a.d - b.d);
  if (out.length > 4) out.length = 4;
  return out;
}

/** Hotbar innate ability tag for Ranger's dungeon `Blaze Trail` (0 new keybinds). */
export const WAY_RANGER_BLAZE_TAG = 'way_ranger_blaze';
export const WAY_RANGER_BLAZE_INDEX = -770;
export const BLAZE_TRAIL_MAX_PER_DUNGEON = RANGER_TRACK_W2_CONST.BLAZE_TRAIL_MAX;

/** Creates the canonical zero-cost Hotbar innate ability record for `Blaze Trail`. */
export function createBlazeTrailAbility() {
  return {
    index: WAY_RANGER_BLAZE_INDEX,
    name: t('ways.ranger.blaze.name', 'Blaze Trail'),
    tag: WAY_RANGER_BLAZE_TAG,
    custom: true,
    minimumCastingCost: true,
    noSpellPointCost: true,
    rangeType: 0,
    element: 4,
    icon: 36,
    iconIndex: 36,
    effects: [],
  };
}

/** Ensures `playerEntity.spells` holds `Blaze Trail` when Way of the Ranger is active (upgrading legacy saves). */
export function ensureRangerInnateAbilities(entity) {
  if (!entity) return false;
  if (!waysMasterOn() || !isWayActive('ranger')) {
    return stripRangerInnateAbilities(entity);
  }
  if (!Array.isArray(entity.spells)) entity.spells = [];
  const existing = entity.spells.find((s) => s?.tag === WAY_RANGER_BLAZE_TAG);
  if (existing) {
    if (!Number.isFinite(existing.index)) existing.index = WAY_RANGER_BLAZE_INDEX;
    if (!Number.isInteger(existing.icon)) existing.icon = 36;
    if (!Number.isInteger(existing.iconIndex)) existing.iconIndex = 36;
    existing.element = 4;
    return true;
  }
  entity.spells.push(createBlazeTrailAbility());
  return true;
}

/** Removes Ranger innate Hotbar abilities cleanly when Ranger is disabled or released. */
export function stripRangerInnateAbilities(entity) {
  if (!entity || !Array.isArray(entity.spells)) return false;
  const before = entity.spells.length;
  entity.spells = entity.spells.filter((s) => s?.tag !== WAY_RANGER_BLAZE_TAG);
  return entity.spells.length !== before;
}

/**
 * Records a 1-tap `Blaze Trail` note directly into `automap.js`'s `rec.notes` Map
 * (preserving ascending integer key order and `NOTE_MAX_CHARACTERS = 50`).
 *
 * @param {{ notes?: Map<number, { position: number[], note: string }> } | null} rec
 * @param {ArrayLike<number>} pos
 * @param {string} [label]
 * @returns {{ ok: boolean, id: number|null, note: string }}
 */
export function recordBlazeAutomapNote(rec, pos, label = '') {
  if (!rec || !isFinitePos3(pos)) return { ok: false, id: null, note: '' };
  if (!(rec.notes instanceof Map)) rec.notes = new Map();

  let id = 0;
  while (rec.notes.has(id)) id++;

  const text = String(label || t('ways.ranger.blaze.automapNote', 'Trail Blaze')).slice(0, NOTE_MAX_CHARACTERS);
  rec.notes.set(id, {
    position: [Number(pos[0]), Number(pos[1]), Number(pos[2])],
    note: text,
  });

  // Maintain ascending key order (matches automap.js sortedNoteMap contract)
  const sorted = [...rec.notes.entries()].sort((a, b) => a[0] - b[0]);
  rec.notes.clear();
  for (const [k, v] of sorted) rec.notes.set(k, v);

  return { ok: true, id, note: text };
}

// ── W2: Tavern & Frontier Waystation Trail-Report Exchange (1/region/day) ────

/** Transient daily throttle keyed by `${regionIndex}:${gameDay}` (never bloats saves). */
const _trailIntelDays = new Map();

/**
 * Whether the player can exchange trail reports in `regionIndex` today (`1/region/day`).
 * @param {number} regionIndex
 * @param {number} [nowMinutes=0]
 */
export function canExchangeTrailReport(regionIndex, nowMinutes = 0) {
  if (!waysMasterOn()) return false;
  if (!Number.isInteger(regionIndex) || regionIndex < 0) return false;
  const day = Math.floor((Number(nowMinutes) || 0) / 1440);
  return !_trailIntelDays.has(`${regionIndex}:${day}`);
}

/**
 * Exchanges regional trail reports with a tavern keeper or Frontier Waystation Traveler:
 * - Limited to `1/region/day`
 * - Grants `grantRoadIntelBuff(regionIndex, nowMinutes)` (24h Road Intel)
 * - Optionally reveals one undiscovered regional Risk Hotspot via `discoverHotspot(..., 'track')`
 * - Awards Ranger field deeds when Ranger is active
 *
 * @param {{
 *   regionIndex: number,
 *   nowMinutes?: number,
 *   entity?: any,
 *   hotspots?: Array<{ id: string, name?: string }>,
 *   source?: 'tavern' | 'frontier_traveler',
 * }} params
 */
export function exchangeTrailReport({
  regionIndex,
  nowMinutes = 0,
  entity = null,
  hotspots = [],
  source = 'tavern',
}) {
  if (!waysMasterOn() || !Number.isInteger(regionIndex) || regionIndex < 0) {
    return { ok: false, reason: 'unavailable', hotspotDiscovered: null, roadIntel: null };
  }
  const day = Math.floor((Number(nowMinutes) || 0) / 1440);
  const key = `${regionIndex}:${day}`;
  if (_trailIntelDays.has(key)) {
    return {
      ok: false,
      reason: 'already_exchanged',
      hotspotDiscovered: null,
      roadIntel: null,
      reply: t(
        'ways.track.intelAlreadyDone',
        'You have already compared trail notes in this province today. Come back after sunrise.',
      ),
    };
  }
  _trailIntelDays.set(key, true);
  // Keep transient map bounded across long sessions
  if (_trailIntelDays.size > 128) {
    const first = _trailIntelDays.keys().next().value;
    if (first !== undefined) _trailIntelDays.delete(first);
  }

  const roadIntel = grantRoadIntelBuff(regionIndex, nowMinutes);
  let hotspotDiscovered = null;
  for (const hs of hotspots ?? []) {
    if (hs?.id && discoverHotspot(hs, 'track', nowMinutes)) {
      hotspotDiscovered = hs;
      break;
    }
  }

  if (isWayActive('ranger')) {
    recordWayDeed('ranger', { bucket: 'field', amount: 8, entity, day });
    const rd = getWayData('ranger');
    if (rd) rd.quarriesTracked = (rd.quarriesTracked || 0) + 1;
  }

  const reply = hotspotDiscovered?.name
    ? t(
        'ways.track.intelReplyHotspot',
        'You trade trail marks and warnings for the roads ahead, and learn of recent spoor near {place}.',
        { place: hotspotDiscovered.name },
      )
    : source === 'frontier_traveler'
      ? t(
          'ways.track.intelReplyTraveler',
          'You compare road signs with the traveler by the hearth, charting safer trails for the next day.',
        )
      : t(
          'ways.track.intelReplyTavern',
          'You compare trail signs and rumors with the regulars, securing safer passage along the roads today.',
        );

  return {
    ok: true,
    reason: 'exchanged',
    roadIntel,
    hotspotDiscovered,
    reply,
  };
}

// ── Rank III+ Ways Tavern Rumors (1/region/day across all 71 regions) ────────

const _wayRumorDays = new Map();

function highestRank3Way() {
  let best = null;
  let bestRank = 2;
  for (const id of WAY_IDS) {
    if (!isWayActive(id)) continue;
    const r = wayRank(id);
    if (r > bestRank) {
      bestRank = r;
      best = id;
    }
  }
  return best;
}

/**
 * Whether the player can hear a Rank III+ Ways tavern rumor in `regionIndex` today (`1/region/day`).
 * @param {number} regionIndex
 * @param {number} [nowMinutes=0]
 */
export function canHearWayTavernRumor(regionIndex, nowMinutes = 0) {
  if (!waysMasterOn() || !Number.isInteger(regionIndex) || regionIndex < 0) return false;
  if (!highestRank3Way()) return false;
  const day = Math.floor((Number(nowMinutes) || 0) / 1440);
  return !_wayRumorDays.has(`${regionIndex}:${day}`);
}

/**
 * Delivers an atmospheric Rank III+ Ways rumor in a tavern (Tamriel-wide across all 71 regions):
 * - Priority: undiscovered hotspot -> active Druid nature disturbance -> Elusive Prey -> 24h Road Intel fallback
 * - Always grants `+10` field deeds to the focal Rank III+ Way
 * @param {{
 *   regionIndex: number,
 *   nowMinutes?: number,
 *   entity?: any,
 *   hotspots?: Array<{ id: string, name?: string }>,
 *   natureSites?: Array<{ id?: string, title?: string, name?: string, resolved?: boolean }>,
 * }} params
 */
export function hearWayTavernRumor({
  regionIndex,
  nowMinutes = 0,
  entity = null,
  hotspots = [],
  natureSites = [],
}) {
  if (!waysMasterOn() || !Number.isInteger(regionIndex) || regionIndex < 0) {
    return { ok: false, reason: 'unavailable', leadKind: null, deeds: 0, reply: '' };
  }
  const day = Math.floor((Number(nowMinutes) || 0) / 1440);
  const key = `${regionIndex}:${day}`;
  if (_wayRumorDays.has(key)) {
    return {
      ok: false,
      reason: 'already_heard',
      leadKind: null,
      deeds: 0,
      reply: t('ways.rumor.alreadyHeard', 'You have already gathered wilds rumors in this province today. Return after sunrise.'),
    };
  }
  let focalWay = highestRank3Way();
  if (!focalWay) {
    return { ok: false, reason: 'rank_too_low', leadKind: null, deeds: 0, reply: '' };
  }
  const openNature = (natureSites ?? []).find((s) => s && !s.resolved) ?? null;
  if (openNature && isWayActive('druid') && wayRank('druid') >= 3) {
    focalWay = 'druid';
  }

  _wayRumorDays.set(key, true);
  if (_wayRumorDays.size > 128) {
    const first = _wayRumorDays.keys().next().value;
    if (first !== undefined) _wayRumorDays.delete(first);
  }

  const regionName = REGION_NAMES[regionIndex] ?? 'these lands';
  let leadKind = 'fallback';
  let reply = '';
  let hotspotDiscovered = null;

  for (const hs of hotspots ?? []) {
    if (hs?.id && discoverHotspot(hs, 'rumor', nowMinutes)) {
      hotspotDiscovered = hs;
      leadKind = 'hotspot';
      reply = t(
        'ways.rumor.replyHotspot',
        'A weathered scout leans close: "Shadows gather near {place} in {region}. I have marked the trail."',
        { place: hs.name || 'the wilds', region: regionName },
      );
      break;
    }
  }

  if (leadKind === 'fallback' && openNature) {
    leadKind = 'nature';
    reply = t(
      'ways.rumor.replyNature',
      'Herbalists whisper that the wilds stir uneasily near {site} in {region}.',
      { site: openNature.title || openNature.name || 'a troubled grove', region: regionName },
    );
  }

  if (leadKind === 'fallback') {
    const activePrey = getActiveElusivePrey();
    const prey = activePrey && activePrey.region === regionIndex
      ? activePrey
      : getRegionalElusivePrey({ regionIndex, nowMinutes, forceEligible: true });
    if (prey?.name) {
      leadKind = 'prey';
      reply = t(
        'ways.rumor.replyPrey',
        'Hunters by the hearth speak in hushed tones of {prey} prowling the wilds of {region}.',
        { prey: prey.name, region: regionName },
      );
    }
  }

  if (leadKind === 'fallback') {
    grantRoadIntelBuff(regionIndex, nowMinutes);
    reply = t(
      'ways.rumor.replyFallback',
      'Seasoned wayfarers share quiet lore of the hidden passes across {region}, lightening your road ahead.',
      { region: regionName },
    );
  }

  recordWayDeed(focalWay, { bucket: 'field', amount: 10, entity, day });

  return {
    ok: true,
    reason: 'heard',
    focalWay,
    leadKind,
    hotspotDiscovered,
    deeds: 10,
    reply,
  };
}

// ── W2: Frontier v2 Safety Guard (Peaceful Roadside Posts) ───────────────────

/**
 * Returns `true` if `pos` lies inside or within `bufferM` (default `48m`) of a
 * peaceful Frontier v2 roadside post. Used by `bandStandStalked` and camp forage
 * track arcs so hostile bands never spawn inside peaceful Frontier waystations.
 *
 * @param {ArrayLike<number>|null|undefined} pos
 * @param {Iterable<any>|Map<string, any>|null|undefined} builtOrSites
 * @param {((px: number, py: number, out?: number[]) => ArrayLike<number>)|null} [pixelTranslation]
 * @param {number} [bufferM=RANGER_TRACK_W2_CONST.FRONTIER_PEACEFUL_BUFFER_M]
 */
export function isInsidePeacefulFrontierPost(
  pos,
  builtOrSites,
  pixelTranslation = null,
  bufferM = RANGER_TRACK_W2_CONST.FRONTIER_PEACEFUL_BUFFER_M,
) {
  if (!isFinitePos3(pos) || !builtOrSites) return false;
  const r = Number.isFinite(bufferM) && bufferM > 0 ? bufferM : RANGER_TRACK_W2_CONST.FRONTIER_PEACEFUL_BUFFER_M;
  const iter = builtOrSites instanceof Map ? builtOrSites.values() : builtOrSites;
  const trScratch = [0, 0, 0];

  for (const item of iter) {
    if (!item) continue;
    // Handle either direct frontier site objects or built pixel records holding `p.frontier`
    const sites = Array.isArray(item.frontier)
      ? item.frontier
      : item.frontier && typeof item.frontier === 'object'
        ? [item.frontier]
        : [item];

    for (const site of sites) {
      if (!site || typeof site !== 'object') continue;
      const isPeaceful =
        site.peaceful === true ||
        site.hostile === false ||
        site.kind === 'roadside_post' ||
        site.family === 'roadside_post' ||
        (Array.isArray(site.population) && site.population.some((m) => m && m.hostile === false));
      if (!isPeaceful) continue;

      let sx = NaN;
      let sz = NaN;
      if (isFinitePos3(site.scenePos)) {
        sx = site.scenePos[0];
        sz = site.scenePos[2];
      } else if (isFinitePos3(site.center)) {
        sx = site.center[0];
        sz = site.center[2];
      } else if (isFinitePos3(site.at)) {
        sx = site.at[0];
        sz = site.at[2];
      } else if (
        typeof pixelTranslation === 'function' &&
        Number.isFinite(item.px) &&
        Number.isFinite(item.py) &&
        Number.isFinite(site.localX ?? site.x) &&
        Number.isFinite(site.localZ ?? site.z)
      ) {
        const tr = pixelTranslation(item.px, item.py, trScratch);
        if (isFinitePos3(tr)) {
          sx = tr[0] + Number(site.localX ?? site.x);
          sz = tr[2] + Number(site.localZ ?? site.z);
        }
      }
      if (!Number.isFinite(sx) || !Number.isFinite(sz)) continue;
      if (Math.hypot(pos[0] - sx, pos[2] - sz) <= r) return true;
    }
  }
  return false;
}
