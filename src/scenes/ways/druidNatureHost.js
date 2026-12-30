// @ts-check
// ═══════════════════════════════════════════════════════════════════
// WAYS OF TAMRIEL — STANDALONE DRUID NATURE DEFENSE HOST (W3)
//
// - Active-region local-sector (~40x40 map-px corridor) spawner when Living
//   Tamriel is OFF (reading the exact same 4 CRISIS_EVENTS rows in crisisRegistry.js!)
// - Max 1 active Nature Defense site per local sector (zero global 71-region bloat)
// - STRICT placement guards:
//     1. Dry land only (never ocean, never Wave 3 carved `{ rivers, lakes }`)
//     2. Frontier v2 footprint exclusion (NEVER inside a Frontier stronghold,
//        peaceful Roadside Post, town locationRect, or WoD site!)
// - EVT_DRUID_CURSED_BEAST: 5s sparSurrender-style cease-fire on <35% HP so
//   companions never finish off the beast while the Druid cleanses it
// - Supplies nearby disturbance marks (<= 3 px) for Overworld, `_druidSensePool`,
//   and Notice Boards (*Whisper of the Wilds* lead)
// - Disabled in co-op (`online === true`) until Co-op v0.1 relay sync
// ═══════════════════════════════════════════════════════════════════

import { getPref } from '../../systems/uiPrefs.js';
import { watersIn } from '../../world/tamriel/tamrielWaters.js';
import { CRISIS_EVENTS, DRUID_NATURE_EVENT_IDS } from '../../systems/living/crisisRegistry.js';
import { LivingTamrielConfig } from '../../systems/living/livingConfig.js';
import { beginSparEnd } from '../../systems/living/sparSurrender.js';
import { t } from '../../systems/textManager.js';
import {
  waysMasterOn,
  wayFeatureOn,
  getWayData,
  notifyWaysChanged,
  registerWaysCleanupHandler,
} from '../../systems/ways/waysStore.js';
import { isWayActive, recordWayDeed } from '../../systems/ways/waysCore.js';

export const NATURE_SECTOR_SIZE_PX = 40;
export const NATURE_OVERWORLD_DETECT_PX = 3;
export const CURSED_BEAST_CEASEFIRE_MS = 5000;
export const CURSED_BEAST_HP_RATIO = 0.35;

/** Live gate for Druid Nature Defense (`feat:dff-way-druid-nature-events`). */
export function druidNatureEventsOn() {
  return waysMasterOn() && wayFeatureOn('druid') && getPref('dffWayDruidNatureEvents') !== false;
}

/**
 * Deterministic sector key for a 40x40 map-pixel local travel corridor.
 * @param {number} px
 * @param {number} py
 */
export function natureSectorKey(px, py) {
  const sx = Math.floor(px / NATURE_SECTOR_SIZE_PX);
  const sy = Math.floor(py / NATURE_SECTOR_SIZE_PX);
  return `${sx},${sy}`;
}

/**
 * Checks whether a candidate map pixel `(px, py)` is safe for a Nature Defense site:
 * - Never ocean (`isOcean`)
 * - Never Wave 3 carved rivers/lakes (`watersIn(px, py, px, py)` returning `{ rivers, lakes }`)
 * - Never inside a Frontier v2 stronghold (`frontierStronghold`), Frontier v2 peaceful
 *   Roadside Post (`frontierSite`), town `locationRect`, or `wodSite`!
 * @param {{ px: number, py: number, pixel?: any, builtPixels?: Map<string, any>|null, isOcean?: boolean }} ctx
 */
export function isNatureDefensePixelSafe(ctx) {
  if (!ctx || !Number.isFinite(ctx.px) || !Number.isFinite(ctx.py)) return false;
  if (ctx.isOcean) return false;
  const px = Math.trunc(ctx.px);
  const py = Math.trunc(ctx.py);
  const p = ctx.pixel ?? ctx.builtPixels?.get(`${px},${py}`) ?? null;
  if (p) {
    if (
      p.frontierStronghold ||
      p.frontierSite ||
      p.frontierPopulation ||
      p.frontierSpawners ||
      p.locationRect ||
      p.wodSite
    ) {
      return false;
    }
    if (p.isOcean || p.ocean) return false;
  }
  const w = watersIn(px, py, px, py);
  if ((w?.rivers?.length ?? 0) > 0 || (w?.lakes?.length ?? 0) > 0) return false;
  return true;
}

/**
 * Checks & triggers the `EVT_DRUID_CURSED_BEAST` 5-second `sparSurrender`-style cease-fire
 * when the alpha beast drops below `35%` HP, clearing aggro & detaching allies so companions
 * never finish it off while the Druid cleanses it!
 * @param {any} foe
 * @param {number} [nowMs]
 * @param {{ foes?: any[], playerEntity?: any }} [opts]
 */
export function checkCursedBeastCeasefire(foe, nowMs = Date.now(), opts = {}) {
  if (!foe || foe.dead || !foe._isCursedBeastAlpha) return false;
  const hp = Number(foe.entity?.health) || 0;
  const maxHp = Math.max(1, Number(foe.entity?.maxHealth) || 1);
  if (foe._cursedBeastCeasefire) {
    if (nowMs >= (foe._cursedBeastCeasefireUntil ?? 0)) {
      foe._cursedBeastCeasefire = false;
      return false;
    }
    if (foe.ai) {
      foe.ai.isHostile = false;
      foe.ai.target = null;
      foe.ai.moving = false;
    }
    return true;
  }
  if (!foe._cursedBeastCeasefireTriggered && hp > 0 && hp / maxHp < CURSED_BEAST_HP_RATIO) {
    foe._cursedBeastCeasefireTriggered = true;
    foe._cursedBeastCeasefire = true;
    foe._cursedBeastCeasefireUntil = nowMs + CURSED_BEAST_CEASEFIRE_MS;
    beginSparEnd(foe, {
      playerWon: true,
      foes: Array.isArray(opts.foes) ? opts.foes : [],
      playerEntity: opts.playerEntity ?? null,
      now: nowMs,
    });
    return true;
  }
  return false;
}

/** Active sector site lead for Notice Boards (*Whisper of the Wilds*) & Kynareth priests. */
/** @type {Map<string, { id: string, eventId: string, px: number, py: number, region: number, sector: string, pos: number[]|null, title: string, resolved: boolean, actors: any[] }>} */
const _sectorSites = new Map();

export function getActiveNatureSiteForRegion(regionIndex) {
  if (!druidNatureEventsOn()) return null;
  for (const s of _sectorSites.values()) {
    if (!s.resolved && (regionIndex == null || s.region === regionIndex)) return s;
  }
  return null;
}

/**
 * Formats the Notice Board *Whisper of the Wilds* card payload when a Nature Defense disturbance
 * is active (or available for a sworn Druid) in `regionIndex`.
 */
export function buildWhisperOfWildsNoticeCard(regionIndex) {
  if (!druidNatureEventsOn() || !isWayActive('druid')) return null;
  const site = getActiveNatureSiteForRegion(regionIndex);
  const title = t('ways.druid.notice.title', 'Whisper of the Wilds');
  const body = site
    ? t('ways.druid.notice.activeBody', 'Woodcutters and Kynareth pilgrims speak of a disturbance in the wilds nearby: {event}. Follow the green wind to mend the land.', {
        event: site.title,
      })
    : t('ways.druid.notice.ambientBody', 'Priests of Kynareth note restless beasts and blighted roots along the untamed edges of this province. Walk the open wilds to answer nature\'s call.');
  return {
    key: 'ways_druid_whisper',
    seal: 'town',
    subject: title,
    body,
  };
}

/**
 * Creates the standalone Nature Defense host (~40x40 px local sector spawner when Living Tamriel is OFF).
 * @param {{
 *   builtPixels?: () => Map<string, any>|null,
 *   playerPixel?: () => { px: number, py: number, region?: number }|null,
 *   playerPos?: () => ArrayLike<number>|null,
 *   playerEntity?: () => any,
 *   isOnline?: () => boolean,
 *   isOceanAt?: (px: number, py: number) => boolean,
 *   say?: (msg: string) => void,
 * }} [deps]
 */
export function createDruidNatureHost(deps = {}) {
  const _cleanupKey = `druidNatureHost:${Math.random().toString(36).slice(2, 8)}`;

  function pickDruidEventDef(eventId = null, seed = 0) {
    if (eventId) {
      const wanted = String(eventId).trim().toUpperCase();
      const found = CRISIS_EVENTS.find((e) => e.id.toUpperCase() === wanted);
      if (found) return found;
    }
    const pool = CRISIS_EVENTS.filter((e) => DRUID_NATURE_EVENT_IDS.includes(e.id));
    if (pool.length === 0) return null;
    const idx = Math.abs(Math.trunc(seed)) % pool.length;
    return pool[idx];
  }

  /**
   * Lazily evaluates or creates at most `1` Nature Defense site inside the player's current `40x40` px sector
   * when Living Tamriel is OFF (or forced via QA `ways nature`).
   * @param {{ px?: number, py?: number, region?: number, pos?: ArrayLike<number>|null, forceEventId?: string|null, force?: boolean }} [opts]
   */
  function ensureSectorSite({ px = 0, py = 0, region = 0, pos = null, forceEventId = null, force = false } = {}) {
    if (!druidNatureEventsOn()) return null;
    if (deps.isOnline?.()) return null;
    if (!force && LivingTamrielConfig?.enabled !== false && !forceEventId) return null;

    const sector = natureSectorKey(px, py);
    const existing = _sectorSites.get(sector);
    if (existing && !existing.resolved && !forceEventId) return existing;

    const built = deps.builtPixels?.() ?? null;
    // Try candidate offsets around (px, py) inside the same sector to guarantee dry, non-Frontier ground
    const offsets = forceEventId
      ? [[0, 0], [1, 0], [0, 1], [-1, 0], [0, -1], [2, 1], [-2, 1]]
      : [[1, 1], [-1, 2], [2, -1], [-2, -1], [1, -2]];
    let chosenPx = null;
    let chosenPy = null;
    for (const [ox, oy] of offsets) {
      const cx = Math.trunc(px) + ox;
      const cy = Math.trunc(py) + oy;
      if (natureSectorKey(cx, cy) !== sector) continue;
      if (isNatureDefensePixelSafe({ px: cx, py: cy, builtPixels: built, isOcean: Boolean(deps.isOceanAt?.(cx, cy)) })) {
        chosenPx = cx;
        chosenPy = cy;
        break;
      }
    }
    if (chosenPx == null || chosenPy == null) return null;

    const def = pickDruidEventDef(forceEventId, chosenPx * 31 + chosenPy * 17 + region);
    if (!def) return null;

    const site = {
      id: `${def.id}:${chosenPx},${chosenPy}`,
      eventId: def.id,
      px: chosenPx,
      py: chosenPy,
      region,
      sector,
      pos: pos && pos.length >= 3 ? [pos[0], pos[1], pos[2]] : null,
      title: def.name,
      resolved: false,
      actors: [],
    };
    _sectorSites.set(sector, site);
    return site;
  }

  /** Marks a Nature Defense site cleansed/resolved and awards milestone Druid deeds. */
  function resolveSite(sectorOrId, entity = deps.playerEntity?.()) {
    for (const [k, s] of _sectorSites.entries()) {
      if (k === sectorOrId || s.id === sectorOrId) {
        if (s.resolved) return false;
        s.resolved = true;
        const wd = getWayData('druid');
        if (wd) {
          wd.natureDeeds = (Number(wd.natureDeeds) || 0) + 1;
          if (Array.isArray(wd.tendedGroves) && !wd.tendedGroves.includes(s.id)) {
            wd.tendedGroves.push(s.id);
            if (wd.tendedGroves.length > 16) wd.tendedGroves.shift();
          }
        }
        recordWayDeed('druid', { bucket: 'milestone', amount: 50, entity });
        notifyWaysChanged();
        deps.say?.(t('ways.druid.nature.resolved', 'Balance returns to {site}; the wilds breathe easier.', { site: s.title }));
        return true;
      }
    }
    return false;
  }

  /** Overworld marks for active disturbances within `3 px` for sworn Druids. */
  function overworldMarks(playerPx, playerPy) {
    if (!druidNatureEventsOn() || !isWayActive('druid')) return [];
    const out = [];
    for (const s of _sectorSites.values()) {
      if (s.resolved) continue;
      if (Math.hypot(s.px - playerPx, s.py - playerPy) > NATURE_OVERWORLD_DETECT_PX) continue;
      out.push({
        key: `way_nature:${s.id}`,
        px: s.px,
        py: s.py,
        label: s.title,
        kind: 'way_druid',
      });
    }
    return out;
  }

  /** Compass marks fed into `_druidSensePool` when the active site has a world `pos`. */
  function senseMarks(feet = deps.playerPos?.()) {
    if (!druidNatureEventsOn() || !isWayActive('druid') || !feet || feet.length < 3) return [];
    const out = [];
    for (const s of _sectorSites.values()) {
      if (s.resolved || !s.pos) continue;
      const d = Math.hypot(s.pos[0] - feet[0], s.pos[2] - feet[2]);
      if (d <= 80) {
        out.push({ profession: 'way_druid', at: [s.pos[0], s.pos[1], s.pos[2]], d, reach: 80 });
      }
    }
    return out;
  }

  function tick(dt, frameCtx = {}) {
    if (frameCtx.paused || !(dt > 0) || !druidNatureEventsOn() || deps.isOnline?.()) return;
    const nowMs = Number.isFinite(frameCtx.nowMs) ? Number(frameCtx.nowMs) : Date.now();
    // Enforce EVT_DRUID_CURSED_BEAST 5s cease-fire across live actors
    for (const s of _sectorSites.values()) {
      if (s.resolved || s.eventId !== 'EVT_DRUID_CURSED_BEAST') continue;
      for (const a of s.actors) checkCursedBeastCeasefire(a, nowMs);
    }
    // Lazy sector check when Living Tamriel is OFF
    if (LivingTamrielConfig?.enabled === false && isWayActive('druid')) {
      const pp = deps.playerPixel?.();
      if (pp && Number.isFinite(pp.px) && Number.isFinite(pp.py)) {
        ensureSectorSite({ px: pp.px, py: pp.py, region: pp.region ?? 0, pos: deps.playerPos?.() ?? null });
      }
    }
  }

  function clear() {
    _sectorSites.clear();
  }

  registerWaysCleanupHandler(_cleanupKey, (scope) => {
    if (scope === 'all' || scope === 'restore' || scope === 'druid') clear();
  });

  function dispose() {
    clear();
    registerWaysCleanupHandler(_cleanupKey, null);
  }

  return {
    ensureSectorSite,
    resolveSite,
    overworldMarks,
    senseMarks,
    activeSites: () => [..._sectorSites.values()],
    tick,
    clear,
    onSceneReset: () => {
      for (const s of _sectorSites.values()) s.actors.length = 0;
    },
    dispose,
  };
}
