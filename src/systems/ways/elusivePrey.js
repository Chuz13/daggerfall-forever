// @ts-check
// ═══════════════════════════════════════════════════════════════════
// WAYS OF TAMRIEL — ELUSIVE PREY (Regional Rare Beast Hunts)
//
// - Deterministic 1 rare named beast per (regionIndex, gameWeek) across
//   all 71 Tamriel regions (Iliac Bay + outer provinces).
// - Strictly land beasts validated against dry ground & Frontier v2 safety
//   (`isNatureDefensePixelSafe` — no ocean, rivers/lakes, town rects, posts).
// - Compact save state stored inside `wayData.ranger.elusivePrey` (< 120 B).
// - Surfaced as an offline Notice Board card (`waysCards` hook in
//   `noticeWindow.js`) when `Ways` ON and (`Ranger R-I+` OR `Druid R-II+`).
// - Zero modifications to `bountyBoard.js`, `bountyHost.js`, or online sync.
// ═══════════════════════════════════════════════════════════════════

import { MOBILE_TYPES } from '../../characters/mobile/mobileTypes.js';
import { addGoldPieces } from '../inventory.js';
import { t } from '../textManager.js';
import { REGION_NAMES } from '../../formats/mapsTables.js';
import { cardinalDirection } from '../riskHotspots.js';
import { watersIn } from '../../world/tamriel/tamrielWaters.js';
import {
  waysMasterOn,
  getWayData,
  notifyWaysChanged,
} from './waysStore.js';
import {
  isWayActive,
  wayRank,
  recordWayDeed,
  shiftWayHarmony,
} from './waysCore.js';

export const ELUSIVE_PREY_MINUTES_PER_WEEK = 1440 * 7;
export const ELUSIVE_PREY_MILESTONE_DEEDS = 80;
export const ELUSIVE_PREY_HARMONY_GAIN = 6;
export const ELUSIVE_PREY_HP_MULT = 1.45;

/** Deterministic regional rare beast pool (strictly land beasts, Tamriel-wide). */
const ELUSIVE_POOL = Object.freeze([
  { mobileType: MOBILE_TYPES.GrizzlyBear, label: 'Alpha Bear', titlePrefix: 'Old Ironhide', baseGold: 260 },
  { mobileType: MOBILE_TYPES.SabertoothTiger, label: 'Great Sabertooth', titlePrefix: 'Ashen Fang', baseGold: 300 },
  { mobileType: MOBILE_TYPES.GiantScorpion, label: 'Brood Scorpion', titlePrefix: 'Dune Stinger', baseGold: 280 },
  { mobileType: MOBILE_TYPES.Spider, label: 'Widow Stalker', titlePrefix: 'Pale Spinner', baseGold: 250 },
  { mobileType: MOBILE_TYPES.Spriggan, label: 'Elder Spriggan', titlePrefix: 'Hollow Bark', baseGold: 310 },
  { mobileType: MOBILE_TYPES.Dragonling, label: 'Wild Dragonling', titlePrefix: 'Cinder Wing', baseGold: 380 },
]);

/** Deterministic 32-bit hash for region+week picks. */
function hashInt(a, b, c = 0) {
  let h = (a * 374761393 + b * 668265263 + c * 2147483647) | 0;
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  return (h ^ (h >>> 16)) >>> 0;
}

/** Local dry-land & Frontier v2 safety guard (mirrors druidNatureHost without cyclic import). */
function isPreyPixelSafe(px, py, builtPixels, isOceanAt) {
  if (!Number.isFinite(px) || !Number.isFinite(py)) return false;
  const ix = Math.trunc(px);
  const iy = Math.trunc(py);
  if (typeof isOceanAt === 'function' && isOceanAt(ix, iy)) return false;
  const p = builtPixels?.get?.(`${ix},${iy}`) ?? null;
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
  const w = watersIn(ix, iy, ix, iy);
  if ((w?.rivers?.length ?? 0) > 0 || (w?.lakes?.length ?? 0) > 0) return false;
  return true;
}

/**
 * Current game week index from classic world minutes.
 * @param {number} [nowMinutes=0]
 */
export function elusivePreyWeekOf(nowMinutes = 0) {
  const m = Number.isFinite(nowMinutes) ? Number(nowMinutes) : 0;
  return Math.max(0, Math.floor(m / ELUSIVE_PREY_MINUTES_PER_WEEK));
}

/**
 * Eligibility gate: Ways master ON and (Ranger R-I+ OR Druid R-II+).
 */
export function isElusivePreyEligible() {
  if (!waysMasterOn()) return false;
  if (isWayActive('ranger') && wayRank('ranger') >= 1) return true;
  if (isWayActive('druid') && wayRank('druid') >= 2) return true;
  return false;
}

/**
 * Returns the compact active (accepted & unslain) Elusive Prey record from `wayData.ranger`.
 * @returns {{ id: string, region: number, week: number, px: number, py: number, mobileType: number, name: string, accepted: boolean, slain: boolean } | null}
 */
export function getActiveElusivePrey() {
  if (!waysMasterOn()) return null;
  const rd = getWayData('ranger');
  const p = rd?.elusivePrey;
  if (!p || typeof p !== 'object') return null;
  if (!p.accepted || p.slain) return null;
  if (!p.id || !Number.isFinite(p.px) || !Number.isFinite(p.py)) return null;
  return p;
}

/**
 * Computes a deterministic regional Elusive Prey hunt for `(regionIndex, gameWeek)`.
 * Returns `null` if ineligible or already slain this week in this region.
 *
 * @param {{
 *   regionIndex: number,
 *   townPx?: number,
 *   townPy?: number,
 *   nowMinutes?: number,
 *   builtPixels?: Map<string, any> | null,
 *   isOceanAt?: ((px: number, py: number) => boolean) | null,
 *   climateAt?: ((px: number, py: number) => number) | null,
 *   forceEligible?: boolean,
 * }} opts
 */
export function getRegionalElusivePrey(opts) {
  if (!opts || !Number.isInteger(opts.regionIndex) || opts.regionIndex < 0) return null;
  if (!opts.forceEligible && !isElusivePreyEligible()) return null;

  const region = opts.regionIndex;
  const week = elusivePreyWeekOf(opts.nowMinutes ?? 0);
  const id = `prey:${region}:${week}`;

  const rd = getWayData('ranger');
  const cur = rd?.elusivePrey ?? null;
  if (cur && cur.id === id && cur.slain) return null;

  const basePx = Number.isFinite(opts.townPx) ? Math.trunc(opts.townPx) : 200;
  const basePy = Number.isFinite(opts.townPy) ? Math.trunc(opts.townPy) : 200;

  // Deterministic climate-aware creature pick
  const climate = typeof opts.climateAt === 'function' ? opts.climateAt(basePx, basePy) : 231;
  const seed = hashInt(region, week, 19);
  let pick = ELUSIVE_POOL[seed % ELUSIVE_POOL.length];
  if (climate === 224 || climate === 225) {
    // Desert / arid preference
    pick = seed % 2 === 0 ? ELUSIVE_POOL[2] : ELUSIVE_POOL[1];
  } else if (climate === 226 || climate === 230) {
    // Mountain preference
    pick = seed % 3 === 0 ? ELUSIVE_POOL[5] : ELUSIVE_POOL[0];
  } else if (climate === 227 || climate === 228) {
    // Swamp preference
    pick = seed % 2 === 0 ? ELUSIVE_POOL[3] : ELUSIVE_POOL[4];
  }

  // Deterministic dry-land pixel 2..4 map pixels from town
  let px = basePx + 2;
  let py = basePy + 2;
  for (let i = 0; i < 12; i++) {
    const h = hashInt(region, week, 100 + i);
    const angle = ((h % 360) * Math.PI) / 180;
    const dist = 2 + (h % 3); // 2..4 px
    const cx = basePx + Math.round(Math.cos(angle) * dist);
    const cy = basePy + Math.round(Math.sin(angle) * dist);
    if (cx === basePx && cy === basePy) continue;
    if (isPreyPixelSafe(cx, cy, opts.builtPixels ?? null, opts.isOceanAt ?? null)) {
      px = cx;
      py = cy;
      break;
    }
  }

  const regionName = REGION_NAMES[region] ?? 'the region';
  const name = `${pick.titlePrefix} (${pick.label})`;
  const rewardGold = pick.baseGold + (region % 5) * 20;
  const direction = cardinalDirection(basePx, basePy, px, py);
  const accepted = Boolean(cur && cur.id === id && cur.accepted && !cur.slain);

  return {
    id,
    key: `ways:elusive:${region}:${week}`,
    region,
    regionName,
    week,
    px,
    py,
    mobileType: pick.mobileType,
    name,
    beastName: name,
    title: name,
    rewardGold,
    direction,
    accepted,
  };
}

/**
 * Accepts and persists an Elusive Prey hunt into `wayData.ranger.elusivePrey`.
 * @param {{ id: string, region: number, week: number, px: number, py: number, mobileType: number, name: string }} hunt
 */
export function acceptElusivePrey(hunt) {
  if (!hunt || !hunt.id || !Number.isFinite(hunt.px) || !Number.isFinite(hunt.py)) return false;
  const rd = getWayData('ranger');
  if (!rd) return false;
  rd.elusivePrey = {
    id: String(hunt.id),
    region: Math.trunc(hunt.region) || 0,
    week: Math.trunc(hunt.week) || 0,
    px: Math.trunc(hunt.px),
    py: Math.trunc(hunt.py),
    mobileType: Math.trunc(hunt.mobileType) || MOBILE_TYPES.GrizzlyBear,
    name: String(hunt.name || 'Elusive Beast').slice(0, 64),
    accepted: true,
    slain: false,
  };
  notifyWaysChanged();
  return true;
}

/**
 * Completes an Elusive Prey kill: increments `rarePreySlain`, awards elevated gold
 * via canonical `addGoldPieces`, grants `+80` milestone deeds and `+6` Harmony.
 * @param {{ entity: any, foe?: any, nowMinutes?: number, say?: (msg: string, s?: number) => void }} ctx
 */
export function completeElusivePreyKill({ entity, foe = null, nowMinutes = 0, say = null }) {
  const rd = getWayData('ranger');
  const active = getActiveElusivePrey();
  if (!rd || !active) return { ok: false, reason: 'none' };

  const matchId = foe?._elusivePreyId ?? foe?.entity?._elusivePreyId ?? null;
  if (matchId && matchId !== active.id) return { ok: false, reason: 'mismatch' };

  active.slain = true;
  rd.rarePreySlain = (Number(rd.rarePreySlain) || 0) + 1;

  const poolMatch = ELUSIVE_POOL.find((p) => p.mobileType === active.mobileType) ?? ELUSIVE_POOL[0];
  const gold = poolMatch.baseGold + (Math.max(0, active.region) % 5) * 20;
  if (entity) {
    addGoldPieces(entity, gold);
  }

  const day = Math.floor((Number(nowMinutes) || 0) / 1440);
  if (isWayActive('ranger')) {
    recordWayDeed('ranger', { bucket: 'milestone', amount: ELUSIVE_PREY_MILESTONE_DEEDS, day, entity });
    shiftWayHarmony('ranger', ELUSIVE_PREY_HARMONY_GAIN, { entity });
  } else if (isWayActive('druid')) {
    recordWayDeed('druid', { bucket: 'milestone', amount: ELUSIVE_PREY_MILESTONE_DEEDS, day, entity });
    shiftWayHarmony('druid', ELUSIVE_PREY_HARMONY_GAIN, { entity });
  }

  notifyWaysChanged();
  const msg = t(
    'ways.prey.slain',
    'Elusive Quarry felled: {name}! Earned {gold} gold and {deeds} milestone deeds.',
    { name: active.name, gold, deeds: ELUSIVE_PREY_MILESTONE_DEEDS },
  );
  say?.(msg, 6);

  return {
    ok: true,
    id: active.id,
    name: active.name,
    gold,
    deeds: ELUSIVE_PREY_MILESTONE_DEEDS,
    rarePreySlain: rd.rarePreySlain,
    message: msg,
  };
}

/**
 * Builds the offline Notice Board card for the current region's Elusive Prey hunt.
 * Returns `null` if ineligible or already slain this week.
 * @param {{
 *   town?: { px?: number, py?: number, name?: string },
 *   region: number,
 *   nowMinutes?: number,
 *   builtPixels?: Map<string, any> | null,
 *   isOceanAt?: ((px: number, py: number) => boolean) | null,
 *   climateAt?: ((px: number, py: number) => number) | null,
 *   say?: (msg: string, s?: number) => void,
 *   onChanged?: () => void,
 * }} opts
 */
export function buildElusivePreyNoticeCard(opts) {
  const hunt = getRegionalElusivePrey({
    regionIndex: opts.region,
    townPx: opts.town?.px,
    townPy: opts.town?.py,
    nowMinutes: opts.nowMinutes ?? 0,
    builtPixels: opts.builtPixels ?? null,
    isOceanAt: opts.isOceanAt ?? null,
    climateAt: opts.climateAt ?? null,
  });
  if (!hunt) return null;

  return {
    key: hunt.key,
    seal: 'town',
    subject: t('ways.prey.boardTitle', 'Elusive Quarry: {name}', { name: hunt.name }),
    body: t(
      'ways.prey.boardBody',
      'Local hunters sighted {name} roaming to the {dir} across {region}. Track and fell the beast for {gold} gold and hunter renown.',
      { name: hunt.name, dir: hunt.direction, region: hunt.regionName, gold: hunt.rewardGold },
    ),
    from: t('ways.prey.boardFrom', 'Local Trackers'),
    isNew: !hunt.accepted,
    onOpen: () => {
      if (!hunt.accepted) {
        acceptElusivePrey(hunt);
        opts.onChanged?.();
      }
      opts.say?.(
        t('ways.prey.accepted', 'Elusive Quarry marked: {name} to the {dir}.', {
          name: hunt.name,
          dir: hunt.direction,
        }),
        5,
      );
    },
  };
}
