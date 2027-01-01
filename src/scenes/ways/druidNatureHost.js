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
import { CRISIS_EVENTS, DRUID_NATURE_EVENT_IDS, resolveCrisisChoiceCheck, getEventDisplayName } from '../../systems/living/crisisRegistry.js';
import { LivingTamrielConfig } from '../../systems/living/livingConfig.js';
import { LIVING_ROLL_DEGREE } from '../../systems/living/livingRolls.js';
import { LIVING_WORDS } from '../../systems/living/livingWords.js';
import { beginSparEnd } from '../../systems/living/sparSurrender.js';
import { REGION_FLAGS, turnOnConditionFlag, turnOffConditionFlag } from '../../systems/region/regionConditions.js';
import { recordWorldEvent } from '../../systems/gameLog.js';
import { messageBox } from '../../systems/notify.js';
import { SKILLS, skillValue } from '../../systems/skills.js';
import { SOUND } from '../../systems/soundClips.js';
import { templateByIndex, mintCondition, setItemFields } from '../../systems/item/itemTemplates.js';
import { addItem } from '../../systems/inventory.js';
import { PLANT_GROUP_TEMPLATES } from '../../net/professionLaw.js';
import { recordBestiaryPacify } from '../../systems/bestiary/bestiaryStore.js';
import { t } from '../../systems/textManager.js';
import { adoptLight } from '../../render/lightId.js';
import {
  waysMasterOn,
  wayFeatureOn,
  getWayData,
  notifyWaysChanged,
  registerWaysCleanupHandler,
} from '../../systems/ways/waysStore.js';
import { isWayActive, recordWayDeed, shiftWayHarmony } from '../../systems/ways/waysCore.js';
import { activeDruidFormId, canConsecrateGrove } from '../../systems/ways/druidForms.js';
import {
  DRUID_WILDCRAFT_TEMPLATES,
  BOTANICAL_FAMILIES,
  consumeLivingPoultice,
  consumeSacredGroveSeed,
} from '../../systems/ways/druidWildcraft.js';
import { wildBondCap, canBondWildBeast, bondWildBeast } from '../../systems/ways/wildBond.js';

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

/**
 * #8a: Interactive Cleanse / Wild-Bond / Leave ChoiceWindow spec when interacting (`E`/click)
 * with a kneeling Cursed Alpha-Beast (`EVT_DRUID_CURSED_BEAST`) during its `5s` `<35%` HP
 * `sparSurrender` cease-fire window.
 *
 * - Cleanse & Free: consumes `1× #760 Living Poultice` if carried for automatic cleanse,
 *   or Thorn Spriggan innate rite, or Restoration/Alteration roll -> resolves peacefully,
 *   grants 1 rare regional herb, `+2` Bestiary study (`recordBestiaryPacify`), Druid
 *   milestone deeds (`+50`), Harmony (`+10`), and Kynareth rep (`+6`).
 * - Bond as Wild Companion: offers direct Wild-Bond taming if slot free & calmed ->
 *   bonds the beast, awards `+2` Bestiary study, Druid deeds (`+50`), Harmony (`+8`),
 *   and Kynareth rep (`+4`).
 * - Leave in Peace: closes cleanly without disturbing the cease-fire.
 *
 * @param {{
 *   foe: any,
 *   playerEntity: any,
 *   regionIndex?: number,
 *   onResolved?: (info: { outcome: 'cleansed'|'bonded', foe: any, herb?: any, beast?: any }) => void,
 *   onBonded?: (foe: any, beast: any) => void,
 *   say?: (msg: string, seconds?: number) => void,
 *   playSound?: (clip: number) => void,
 *   rng?: () => number,
 * }} ctx
 */
export function buildCursedBeastInteractSpec(ctx) {
  const {
    foe,
    playerEntity,
    regionIndex = 0,
    onResolved = null,
    onBonded = null,
    say = () => {},
    playSound = () => {},
    rng = Math.random,
  } = ctx ?? {};

  const beastName = String(foe?.entity?.name || foe?.name || t('ways.druid.nature.cursedAlpha', 'Tormented Alpha'));
  const hasPoultice = Array.isArray(playerEntity?.items) &&
    playerEntity.items.some((it) => it && !it.questItem && it.templateIndex === DRUID_WILDCRAFT_TEMPLATES.livingPoultice && (it.stackCount ?? 1) > 0);
  const inSpriggan = activeDruidFormId(playerEntity) === 'spriggan';

  const lines = [
    t('ways.druid.cursedBeast.title', 'Kneeling {name}', { name: beastName }),
    t('ways.druid.cursedBeast.prompt', 'The tormented alpha kneels, shuddering under dark blight. Act swiftly before the madness returns.'),
  ];

  const cleanseTag = hasPoultice
    ? t('ways.druid.cursedBeast.optCleansePoultice', 'Cleanse & Free (Uses 1× Living Poultice)')
    : inSpriggan
      ? t('ways.druid.cursedBeast.optCleanseSpriggan', 'Cleanse & Free (Thorn Spriggan Rite)')
      : t('ways.druid.cursedBeast.optCleanseRoll', 'Cleanse & Free (Restoration / Alteration)');

  const grantRareHerb = () => {
    const pool = BOTANICAL_FAMILIES.regional_rare.templates;
    const idx = Math.abs(Math.trunc((regionIndex * 7 + Math.floor((typeof rng === 'function' ? rng() : Math.random()) * pool.length)))) % pool.length;
    const tpl = pool[idx];
    const row = templateByIndex(tpl);
    const grp = PLANT_GROUP_TEMPLATES.p1.includes(tpl) ? 'PlantIngredients1' : 'PlantIngredients2';
    const herb = mintCondition(
      setItemFields({
        group: grp,
        templateIndex: tpl,
        name: row?.name ?? 'Wild Herb',
        stackCount: 1,
        weightInKg: Number.isFinite(row?.baseWeight) ? row.baseWeight : 0.1,
        value: Number.isFinite(row?.basePrice) ? row.basePrice : 25,
      }),
    );
    if (playerEntity) {
      playerEntity.items ??= [];
      addItem(playerEntity.items, herb);
    }
    return herb;
  };

  const awardNatureVictory = (kynRep, harmonyDelta) => {
    if (playerEntity) {
      recordBestiaryPacify(playerEntity, foe, { regionIndex });
      playerEntity.factionRep ??= {};
      playerEntity.factionRep[35] = (Number(playerEntity.factionRep[35]) || 0) + kynRep;
      const wd = getWayData('druid');
      if (wd) {
        wd.natureDeeds = (Number(wd.natureDeeds) || 0) + 1;
        const gid = `EVT_DRUID_CURSED_BEAST:${regionIndex}`;
        if (Array.isArray(wd.tendedGroves) && !wd.tendedGroves.includes(gid)) {
          wd.tendedGroves.push(gid);
          if (wd.tendedGroves.length > 16) wd.tendedGroves.shift();
        }
      }
      recordWayDeed('druid', { bucket: 'milestone', amount: 50, entity: playerEntity });
      shiftWayHarmony('druid', harmonyDelta, { entity: playerEntity });
      notifyWaysChanged();
    }
  };

  const options = [
    {
      code: '1',
      label: `1 - ${cleanseTag}`,
      action: () => {
        let passed = false;
        let usedPoultice = false;
        if (hasPoultice && consumeLivingPoultice(playerEntity, 1)) {
          passed = true;
          usedPoultice = true;
        } else if (inSpriggan) {
          passed = true;
        } else {
          const rest = Number(skillValue(playerEntity, SKILLS.Restoration)) || 0;
          const alt = Number(skillValue(playerEntity, SKILLS.Alteration)) || 0;
          const roll = Math.max(rest, alt) + (typeof rng === 'function' ? rng() : Math.random()) * 40;
          passed = roll >= 45;
        }
        if (!passed) {
          if (foe) {
            foe._cursedBeastCeasefire = false;
            if (foe.ai) foe.ai.isHostile = true;
          }
          say(t('ways.druid.cursedBeast.cleanseFail', 'The blight bucks against your rite; the beast lunges back into the fray!'), 5);
          return;
        }
        if (foe) {
          foe._cursedBeastCleansed = true;
          foe._cursedBeastCeasefire = false;
          if (foe.ai) {
            foe.ai.isHostile = false;
            foe.ai.target = null;
            foe.ai.moving = false;
          }
        }
        const herb = grantRareHerb();
        awardNatureVictory(6, 10);
        playSound(SOUND.LevelUp);
        onResolved?.({ outcome: 'cleansed', foe, herb });
        say(
          usedPoultice
            ? t('ways.druid.cursedBeast.cleansedPoultice', 'The Living Poultice draws out the blight. Freed at last, {name} bounds into the wilds, leaving {herb}.', { name: beastName, herb: herb?.name ?? 'a rare herb' })
            : t('ways.druid.cursedBeast.cleansed', 'The curse breaks in emerald light. Freed at last, {name} bounds into the wilds, leaving {herb}.', { name: beastName, herb: herb?.name ?? 'a rare herb' }),
          6,
        );
      },
    },
  ];

  const bondGate = wildBondCap() > 0 ? canBondWildBeast(foe, playerEntity, { calmed: true }) : { ok: false };
  if (bondGate.ok) {
    options.push({
      code: '2',
      label: `2 - ${t('ways.druid.cursedBeast.optBond', 'Bond as Wild Companion (Wild-Bond)')}`,
      action: () => {
        const res = bondWildBeast(foe, playerEntity, { calmed: true, consumeLure: true });
        if (!res.ok || !res.beast) {
          say(res.message || t('ways.wildbond.capFull', 'Your Wild-Bond is already full.'), 4);
          return;
        }
        if (foe) {
          foe._cursedBeastCleansed = true;
          foe._cursedBeastCeasefire = false;
        }
        awardNatureVictory(4, 8);
        playSound(res.sound ?? SOUND.LevelUp);
        onBonded?.(foe, res.beast);
        onResolved?.({ outcome: 'bonded', foe, beast: res.beast });
        say(res.message, 5);
      },
    });
  }

  options.push({
    code: '0',
    label: `0 - ${t('ways.druid.cursedBeast.optLeave', 'Leave in Peace')}`,
    action: () => {},
  });

  return { lines, options };
}

/**
 * Formats clickable Living-Tamriel-style outcome card rows for Nature Defense events
 * (both Success and Failure outcomes with clear bulleted consequences).
 * @param {{
 *   eventName: string,
 *   failed?: boolean,
 *   summaryLine: string,
 *   extraLines?: string[],
 *   consequenceLines?: string[],
 * }} opts
 */
export function buildNatureOutcomeRows({
  eventName,
  failed = false,
  summaryLine,
  extraLines = [],
  consequenceLines = [],
}) {
  const rows = [
    failed
      ? t('ways.druid.nature.failedHeader', 'EVENT FAILED: {name}', { name: eventName })
      : LIVING_WORDS.eventResolvedHeader(eventName),
    summaryLine,
  ];
  for (const line of extraLines) {
    if (line) rows.push(line);
  }
  const items = consequenceLines.filter(Boolean);
  if (items.length > 0) {
    rows.push('');
    rows.push(
      failed
        ? t('ways.druid.nature.consequencesHeading', 'Consequences:')
        : LIVING_WORDS.eventRewardsHeading(),
    );
    for (const item of items) rows.push(`• ${item}`);
  }
  return rows;
}

/** Active sector site lead for Notice Boards (*Whisper of the Wilds*) & Kynareth priests. */
/** @type {Map<string, {
 *   id: string, eventId: string, px: number, py: number, region: number, sector: string,
 *   pos: number[]|null, title: string, resolved: boolean, actors: any[],
 *   defenders: any[], attackers: any[], allies: any[], hostiles: any[],
 *   stance: string|null, choiceOpened: boolean, selectedChoice: any|null,
 *   _spawned: boolean, _spawning: boolean, light: any,
 * }>} */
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
 *   playerYaw?: () => number,
 *   playerEntity?: () => any,
 *   mode?: () => string,
 *   pixelTranslation?: (px: number, py: number, out?: number[]) => ArrayLike<number>,
 *   heightAt?: (wx: number, wz: number) => number,
 *   spawnFoe?: (mobileType: number, pos: number[], opts?: any) => any,
 *   removeFoe?: (foe: any) => void,
 *   addLight?: (lightObj: any) => void,
 *   removeLight?: (lightObj: any) => void,
 *   openChoice?: (spec: any) => void,
 *   showNotice?: (rows: string[], opts?: any) => any,
 *   playSound?: (clip: number, opts?: any) => void,
 *   noticeDelayS?: number,
 *   isOnline?: () => boolean,
 *   isOceanAt?: (px: number, py: number) => boolean,
 *   say?: (msg: string, seconds?: number) => void,
 * }} [deps]
 */
export function createDruidNatureHost(deps = {}) {
  const _cleanupKey = `druidNatureHost:${Math.random().toString(36).slice(2, 8)}`;
  const noticeDelayS = Number.isFinite(deps.noticeDelayS) ? Math.max(0, Number(deps.noticeDelayS)) : 0.55;
  /** @type {{ rows: string[], delayLeftS: number, minDisplayMs: number }|null} */
  let _pendingNotice = null;

  function groundYAt(wx, wz, fallbackY = 0) {
    const gy = typeof deps.heightAt === 'function' ? deps.heightAt(wx, wz) : NaN;
    return Number.isFinite(gy) ? gy : (Number.isFinite(fallbackY) ? fallbackY : 0);
  }

  function cleanupSiteVisuals(site) {
    if (site?.light) {
      deps.removeLight?.(site.light);
      site.light = null;
    }
  }

  function fmtSigned(n) {
    const v = Math.trunc(Number(n) || 0);
    return v > 0 ? `+${v}` : String(v);
  }

  function dispatchNotice(rows, minDisplayMs = 400) {
    if (typeof deps.showNotice === 'function') {
      deps.showNotice(rows, { minDisplayMs });
    } else if (typeof deps.openChoice === 'function') {
      messageBox(rows);
    }
  }

  function presentNatureNotice(rows, { immediate = false } = {}) {
    if (!Array.isArray(rows) || rows.length === 0) return;
    const cleaned = [];
    for (const r of rows) {
      if (r === '' && cleaned.length > 0 && cleaned[cleaned.length - 1] !== '') cleaned.push('');
      else if (typeof r === 'string' && r.length > 0) cleaned.push(r);
    }
    while (cleaned.length > 0 && cleaned[cleaned.length - 1] === '') cleaned.pop();
    if (cleaned.length === 0) return;
    recordWorldEvent('living', cleaned.filter(Boolean).join(' — '));
    if (immediate || noticeDelayS <= 0) {
      dispatchNotice(cleaned, immediate ? 250 : 400);
      return;
    }
    _pendingNotice = { rows: cleaned, delayLeftS: noticeDelayS, minDisplayMs: 400 };
  }

  function closestLiveActor(fromFeet, pool) {
    if (!Array.isArray(pool) || pool.length === 0) return null;
    let best = null;
    let bestD = Infinity;
    for (const cand of pool) {
      if (!cand || cand.dead || cand._gone || cand._cursedBeastCeasefire || cand._cursedBeastCleansed) continue;
      const fp = cand.ai?.feet ?? cand.feet ?? cand.pos;
      if (!fromFeet || !fp || fromFeet.length < 3 || fp.length < 3) return cand;
      const d = Math.hypot(fp[0] - fromFeet[0], fp[2] - fromFeet[2]);
      if (d < bestD) { bestD = d; best = cand; }
    }
    return best;
  }

  /** Assigns canonical Living Tamriel team flags for friendly-fire protection & infighting. */
  function setActorTeam(rec, role, { passiveAlly = false } = {}) {
    if (!rec || !rec.entity || !rec.ai) return;
    if (role === 'ally') {
      rec.allied = true;
      rec.shipmate = true;
      rec._naturePassiveAlly = Boolean(passiveAlly);
      rec.entity.team = 'PlayerAlly';
      rec.entity.mobileTeam = 'PlayerAlly';
      rec.entity.skirmishNeutralToPlayer = true;
      rec.entity.skirmishForceInfighting = !passiveAlly;
      if (passiveAlly) {
        rec.ai.isHostile = false;
        rec.ai.detected = false;
        rec.ai.target = null;
        rec.ai.secondaryTarget = null;
        rec.ai.targetSenses = null;
        rec.ai.idle = true;
      }
      return;
    }
    if (role === 'enemy') {
      rec.allied = false;
      rec.shipmate = false;
      rec._naturePassiveAlly = false;
      rec.entity.team = 'PlayerEnemy';
      rec.entity.mobileTeam = 'PlayerEnemy';
      rec.entity.skirmishNeutralToPlayer = false;
      rec.entity.skirmishForceInfighting = true;
      rec.ai.isHostile = true;
      rec.ai.detected = true;
      return;
    }
    // standoff / peace
    rec.allied = false;
    rec.shipmate = false;
    rec._naturePassiveAlly = false;
    rec.entity.team = 'SkirmishPeace';
    rec.entity.mobileTeam = 'SkirmishPeace';
    rec.entity.suppressInfighting = true;
    rec.entity.skirmishNeutralToPlayer = true;
    rec.entity.skirmishForceInfighting = false;
    rec.ai.isHostile = false;
    rec.ai.detected = false;
    rec.ai.target = null;
    rec.ai.secondaryTarget = null;
    rec.ai.targetSenses = null;
    rec.ai.idle = true;
  }

  function calmSurvivors(list, keepAlly = true) {
    for (const u of list) {
      if (!u || u.dead || u._gone || !u.entity || !u.ai) continue;
      if (keepAlly) {
        u.allied = true;
        u.shipmate = true;
        u.entity.team = 'PlayerAlly';
        u.entity.mobileTeam = 'PlayerAlly';
      }
      u.entity.skirmishNeutralToPlayer = true;
      u.entity.skirmishForceInfighting = false;
      u.ai.isHostile = false;
      u.ai.detected = false;
      u.ai.target = null;
      u.ai.secondaryTarget = null;
      u.ai.targetSenses = null;
      u.ai.idle = true;
    }
  }

  function retargetNatureActors(site) {
    if (!site || site.resolved) return;
    const player = deps.playerEntity?.() ?? null;
    const stance = site.stance;
    if (stance === 'standoff' || stance === 'peace' || stance === 'neutral' || !stance) return;

    const liveAllies = site.allies.filter((a) => a && !a.dead && !a._gone);
    const liveHostiles = site.hostiles.filter((h) => h && !h.dead && !h._gone && !h._cursedBeastCleansed);

    if (stance === 'both_hostile') {
      for (const f of liveHostiles) {
        if (f._cursedBeastCeasefire || !f.ai) continue;
        f.ai.isHostile = true;
        f.ai.detected = true;
        f.ai.target = player;
        f.ai.targetSenses = player;
      }
      return;
    }

    for (const a of liveAllies) {
      if (!a.ai || a._naturePassiveAlly) continue;
      const cur = a.ai.target;
      const needNew = !cur || cur.dead || cur._gone || cur === player || cur._cursedBeastCeasefire || cur._cursedBeastCleansed || site.allies.includes(cur);
      const tgt = needNew ? closestLiveActor(a.ai.feet ?? a.feet, liveHostiles) : cur;
      a.ai.target = tgt;
      a.ai.targetSenses = tgt;
      a.ai.isHostile = Boolean(tgt);
      a.ai.detected = Boolean(tgt);
    }

    const activeAllies = liveAllies.filter((a) => !a._naturePassiveAlly);
    for (const h of liveHostiles) {
      if (!h.ai || h._cursedBeastCeasefire) continue;
      h.ai.isHostile = true;
      h.ai.detected = true;
      const cur = h.ai.target;
      if (!cur || cur.dead || cur._gone || site.hostiles.includes(cur)) {
        const tgt = closestLiveActor(h.ai.feet ?? h.feet, activeAllies) || player;
        h.ai.target = tgt;
        h.ai.targetSenses = tgt;
      }
    }
  }

  function applyNatureStance(site, stance, choice = null) {
    if (!site) return;
    site.selectedChoice = choice ?? site.selectedChoice ?? null;

    if (stance === 'attackers' && site.eventId === 'EVT_DRUID_CURSED_BEAST') {
      site.stance = 'hunt_alpha';
      site.allies = [];
      site.hostiles = [...site.attackers];
      for (const d of site.defenders) setActorTeam(d, 'peace');
      for (const a of site.attackers) setActorTeam(a, 'enemy');
      retargetNatureActors(site);
      return;
    }

    site.stance = stance;
    if (stance === 'defenders') {
      site.allies = [...site.defenders];
      site.hostiles = [...site.attackers];
      const passiveDef = site.eventId === 'EVT_DRUID_POACHER_CAMP';
      for (const d of site.defenders) setActorTeam(d, 'ally', { passiveAlly: passiveDef });
      for (const a of site.attackers) setActorTeam(a, 'enemy');
    } else if (stance === 'attackers') {
      site.allies = [...site.attackers];
      site.hostiles = [...site.defenders];
      for (const a of site.attackers) setActorTeam(a, 'ally');
      for (const d of site.defenders) setActorTeam(d, 'enemy');
    } else if (stance === 'both_hostile') {
      site.allies = [];
      site.hostiles = [...site.defenders, ...site.attackers];
      for (const f of site.hostiles) setActorTeam(f, 'enemy');
    } else {
      site.allies = [];
      site.hostiles = [];
      for (const d of site.defenders) setActorTeam(d, 'peace');
      for (const a of site.attackers) setActorTeam(a, 'peace');
    }
    retargetNatureActors(site);
  }

  function recordGroveProgress(site, entity, deedsAmount, harmonyDelta, kynarethDelta, extraRewardLines = [], { skipDeedsHarmony = false } = {}) {
    if (!skipDeedsHarmony) {
      if (entity) {
        entity.factionRep ??= {};
        if (kynarethDelta) {
          entity.factionRep[35] = (Number(entity.factionRep[35]) || 0) + kynarethDelta;
          extraRewardLines.push(t('ways.druid.nature.kynarethRep', '{delta} Kynareth Reputation', { delta: fmtSigned(kynarethDelta) }));
        }
        if (site.eventId === 'EVT_DRUID_BLIGHTED_GROVE' && entity.regionConditions && kynarethDelta > 0) {
          turnOffConditionFlag(entity.regionConditions, site.region, REGION_FLAGS.BadHarvest);
          turnOnConditionFlag(entity.regionConditions, site.region, REGION_FLAGS.PlagueEnding, Math.random);
        }
      }
      if (deedsAmount > 0) {
        const wd = getWayData('druid');
        if (wd) {
          wd.natureDeeds = (Number(wd.natureDeeds) || 0) + 1;
          if (Array.isArray(wd.tendedGroves) && !wd.tendedGroves.includes(site.id)) {
            wd.tendedGroves.push(site.id);
            if (wd.tendedGroves.length > 16) wd.tendedGroves.shift();
          }
        }
        recordWayDeed('druid', { bucket: 'milestone', amount: deedsAmount, entity });
        extraRewardLines.push(t('ways.druid.nature.deedsGain', '+{n} Druid Deeds', { n: deedsAmount }));
      }
      if (harmonyDelta) {
        shiftWayHarmony('druid', harmonyDelta, { entity });
        extraRewardLines.push(t('ways.druid.nature.harmonyChange', '{delta} Druid Harmony', { delta: fmtSigned(harmonyDelta) }));
      }
      notifyWaysChanged();
    }
  }

  function openNatureChoice(site) {
    if (!site || site.resolved || typeof deps.openChoice !== 'function') return false;
    const def = CRISIS_EVENTS.find((e) => e.id === site.eventId);
    if (!def || typeof def.getChoices !== 'function') return false;

    const player = deps.playerEntity?.() ?? null;
    const names = typeof def.getFactionNames === 'function' ? def.getFactionNames() : { f1: 'Defenders', f2: 'Attackers' };
    const eventName = getEventDisplayName(def) || site.title;
    const rawChoices = def.getChoices(names.f1, names.f2);

    const options = rawChoices.map((c, idx) => ({
      code: `Digit${idx + 1}`,
      label: c.text,
      action: () => {
        if (site.resolved) return;
        if (def.id === 'EVT_DRUID_BLIGHTED_GROVE' && c.druidPacifistCleanse) {
          const gate = canConsecrateGrove(player);
          if (!gate.ok) {
            deps.say?.(gate.message, 5);
            return;
          }
        }
        if (c.stance === 'neutral') {
          applyNatureStance(site, 'neutral', c);
          resolveSite(site.id, player, { outcome: 'neutral', silent: true });
          presentNatureNotice(
            buildNatureOutcomeRows({
              eventName,
              failed: false,
              summaryLine: t('ways.druid.nature.leftAlone', 'You left the clearing undisturbed.'),
              consequenceLines: [t('ways.druid.nature.noDeeds', 'No Druid milestone deeds earned')],
            }),
            { immediate: true },
          );
          return;
        }
        if (c.stance === 'peace') {
          const formNow = activeDruidFormId(player);
          const hasGroveSeed = Array.isArray(player?.items) &&
            player.items.some((it) => it && !it.questItem && it.templateIndex === DRUID_WILDCRAFT_TEMPLATES.sacredGroveSeed);
          const usedGroveSeed = Boolean(c.druidPacifistCleanse && formNow !== 'spriggan' && hasGroveSeed);
          const autoPassDruid = Boolean(
            (c.bearAutoPass && formNow === 'bear') ||
            (c.druidPacifistCleanse && (formNow === 'spriggan' || hasGroveSeed)),
          );
          const checkRes = autoPassDruid
            ? {
                hasSkillCheck: false,
                degree: LIVING_ROLL_DEGREE.SUCCESS,
                passed: true,
                hostileToPlayer: false,
              }
            : resolveCrisisChoiceCheck(player, c, { regionIndex: site.region, rng: Math.random });

          if (checkRes.hasSkillCheck && !checkRes.passed) {
            const score = checkRes.rollResult?.totalScore ?? 50;
            const dc = checkRes.rollResult?.targetScore ?? c.skillCheck?.target ?? 50;
            if (checkRes.hostileToPlayer) {
              applyNatureStance(site, 'both_hostile', c);
              deps.say?.(LIVING_WORDS.rollCriticalFailure(score, dc), 5);
            } else {
              applyNatureStance(site, 'defenders', c);
              deps.say?.(LIVING_WORDS.rollFailure(score, dc), 5);
            }
            return;
          }
          applyNatureStance(site, 'peace', c);
          resolveSite(site.id, player, {
            outcome: 'peace',
            usedGroveSeed,
            kynarethDelta: Number(c.kynarethRep ?? 6),
            f1Name: names.f1,
            f2Name: names.f2,
            immediate: true,
          });
          return;
        }
        applyNatureStance(site, c.stance === 'attackers' ? 'attackers' : 'defenders', c);
      },
    }));

    deps.playSound?.(SOUND.DrawWeapon ?? 0);
    deps.openChoice({
      lines: [eventName, `${names.f1} — ${names.f2}`],
      options,
    });
    return true;
  }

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

  /** Spawns physical 3D actors/lights for a Nature Defense site (strictly guarded & idempotent). */
  function spawnSiteActors(site) {
    if (!site || site.resolved || site._spawned || site._spawning || !site.pos) return;
    if (typeof deps.spawnFoe !== 'function' || deps.isOnline?.()) return;
    const def = CRISIS_EVENTS.find((e) => e.id === site.eventId);
    if (!def) return;

    site._spawning = true;
    site.pos[1] = groundYAt(site.pos[0], site.pos[2], site.pos[1]);

    const ringPos = (index, total, radius = 5.5, offsetAng = 0.4) => {
      const ang = (index / Math.max(1, total)) * Math.PI * 2 + offsetAng;
      const wx = site.pos[0] + Math.cos(ang) * radius;
      const wz = site.pos[2] + Math.sin(ang) * radius;
      return [wx, groundYAt(wx, wz, site.pos[1]), wz];
    };

    /** @type {Array<Promise<any>>} */
    const promises = [];
    const atkCount = site.eventId === 'EVT_DRUID_CURSED_BEAST' ? 1 : Math.max(1, Number(def.baseAttackers) || 2);
    const atkPool = Array.isArray(def.attackersPool) && def.attackersPool.length ? def.attackersPool : [1];
    for (let i = 0; i < atkCount; i++) {
      const mobileType = atkPool[i % atkPool.length];
      const pt = ringPos(i, atkCount, site.eventId === 'EVT_DRUID_CURSED_BEAST' ? 2.5 : 6.0, 0.4);
      promises.push(
        Promise.resolve(deps.spawnFoe(mobileType, pt, { from: 'ways:druidNature', livingSiteKind: site.eventId }))
          .then((rec) => {
            if (!rec || !rec.ai || !rec.entity || site.resolved) return;
            rec._druidNatureSiteId = site.id;
            rec.livingSiteKind = site.eventId;
            if (site.eventId === 'EVT_DRUID_CURSED_BEAST') {
              const baseHp = Math.max(1, Number(rec.entity.maxHealth) || Number(rec.entity.health) || 60);
              rec.entity.maxHealth = Math.round(baseHp * 1.6);
              rec.entity.health = rec.entity.maxHealth;
              rec._isCursedBeastAlpha = true;
            }
            rec._natureInitialHp = Number(rec.entity.health) || 1;
            site.actors.push(rec);
            site.attackers.push(rec);
          })
          .catch(() => {}),
      );
    }

    const defPool = Array.isArray(def.defendersPool) ? def.defendersPool : [];
    if (defPool.length > 0) {
      const defType = defPool[0];
      const defPt = site.eventId === 'EVT_DRUID_POACHER_CAMP'
        ? [site.pos[0], site.pos[1], site.pos[2]]
        : ringPos(0, 1, 3.5, Math.PI);
      promises.push(
        Promise.resolve(deps.spawnFoe(defType, defPt, { from: 'ways:druidNature', livingSiteKind: site.eventId }))
          .then((rec) => {
            if (!rec || !rec.ai || !rec.entity || site.resolved) return;
            if (site.eventId === 'EVT_DRUID_POACHER_CAMP') {
              const baseHp = Math.max(1, Number(rec.entity.maxHealth) || Number(rec.entity.health) || 60);
              rec.entity.maxHealth = Math.round(baseHp * 1.5);
              rec.entity.health = rec.entity.maxHealth;
              rec._poacherRescued = true;
            }
            rec.livingSiteKind = site.eventId;
            rec._druidNatureSiteId = site.id;
            rec._natureInitialHp = Number(rec.entity.health) || 1;
            site.actors.push(rec);
            site.defenders.push(rec);
          })
          .catch(() => {}),
      );
    }

    if (site.eventId === 'EVT_DRUID_BLIGHTED_GROVE') {
      const blightLight = adoptLight(
        { x: site.pos[0], y: site.pos[1] + 1.8, z: site.pos[2], range: 12, color: [0.45, 0.95, 0.35] },
        site,
      );
      site.light = blightLight;
      deps.addLight?.(blightLight);
    }

    return Promise.allSettled(promises).then(() => {
      site._spawning = false;
      site._spawned = true;
      if (site.resolved) return;
      if (typeof deps.openChoice === 'function') {
        applyNatureStance(site, 'standoff');
      } else {
        // Headless / non-interactive hosts default cleanly to defending the wilds
        site.choiceOpened = true;
        applyNatureStance(site, 'defenders');
      }
      if (site.actors.length > 0) {
        deps.say?.(t('ways.druid.nature.spawned', 'Wilds disturbed ahead: {site}.', { site: site.title }), 5);
      }
    });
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
    if (existing && forceEventId) {
      cleanupSiteVisuals(existing);
    }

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

    /** @type {number[]|null} */
    let sitePos = null;
    if (forceEventId && pos && pos.length >= 3 && Number.isFinite(pos[0]) && Number.isFinite(pos[2])) {
      const yaw = Number.isFinite(deps.playerYaw?.()) ? Number(deps.playerYaw()) : 0;
      const sx = pos[0] + Math.sin(yaw) * 24;
      const sz = pos[2] + Math.cos(yaw) * 24;
      sitePos = [sx, groundYAt(sx, sz, pos[1]), sz];
    } else if (typeof deps.pixelTranslation === 'function') {
      const origin = deps.pixelTranslation(chosenPx, chosenPy);
      if (origin && origin.length >= 3 && Number.isFinite(origin[0]) && Number.isFinite(origin[2])) {
        const cx = origin[0] + 409.6;
        const cz = origin[2] + 409.6;
        const gy = typeof deps.heightAt === 'function' ? deps.heightAt(cx, cz) : NaN;
        sitePos = Number.isFinite(gy)
          ? [cx, gy, cz]
          : (pos && pos.length >= 3 && Number.isFinite(pos[1]) ? [cx, pos[1], cz] : null);
      }
    } else if (pos && pos.length >= 3 && Number.isFinite(pos[0]) && Number.isFinite(pos[2])) {
      sitePos = [pos[0], Number.isFinite(pos[1]) ? pos[1] : 0, pos[2]];
    }

    const site = {
      id: `${def.id}:${chosenPx},${chosenPy}`,
      eventId: def.id,
      px: chosenPx,
      py: chosenPy,
      region,
      sector,
      pos: sitePos,
      title: def.name,
      resolved: false,
      actors: [],
      defenders: [],
      attackers: [],
      allies: [],
      hostiles: [],
      stance: null,
      choiceOpened: false,
      selectedChoice: null,
      _spawned: false,
      _spawning: false,
      light: null,
    };
    _sectorSites.set(sector, site);
    if (forceEventId && site.pos && deps.mode?.() !== 'interior' && deps.mode?.() !== 'dungeon') {
      spawnSiteActors(site);
    }
    return site;
  }

  /** Marks a Nature Defense site resolved/failed, awards or deducts progress, and shows an LT-style outcome card. */
  function resolveSite(sectorOrId, entity = deps.playerEntity?.(), opts = {}) {
    for (const [k, s] of _sectorSites.entries()) {
      if (k === sectorOrId || s.id === sectorOrId) {
        if (s.resolved) return false;
        s.resolved = true;
        cleanupSiteVisuals(s);
        if (opts.silent) return true;

        const def = CRISIS_EVENTS.find((e) => e.id === s.eventId);
        const names = def && typeof def.getFactionNames === 'function' ? def.getFactionNames() : { f1: 'Defenders', f2: 'Attackers' };
        const eventName = def ? (getEventDisplayName(def) || s.title) : s.title;
        const consequences = [];
        const extraLines = [];

        if (opts.alreadyAwarded) {
          if (opts.herb?.name) consequences.push(opts.herb.name);
          if (opts.beast?.name) consequences.push(opts.beast.name);
          consequences.push(t('ways.druid.nature.deedsGain', '+{n} Druid Deeds', { n: 50 }));
          const hDelta = opts.outcome === 'bonded' ? 8 : 10;
          consequences.push(t('ways.druid.nature.harmonyChange', '{delta} Druid Harmony', { delta: fmtSigned(hDelta) }));
          const kDelta = opts.outcome === 'bonded' ? 4 : 6;
          consequences.push(t('ways.druid.nature.kynarethRep', '{delta} Kynareth Reputation', { delta: fmtSigned(kDelta) }));
          deps.playSound?.(SOUND.LevelUp);
          presentNatureNotice(
            buildNatureOutcomeRows({
              eventName,
              failed: false,
              summaryLine: t('ways.druid.nature.resolved', 'Balance returns to {site}; the wilds breathe easier.', { site: s.title }),
              extraLines,
              consequenceLines: consequences,
            }),
            { immediate: Boolean(opts.immediate) },
          );
          return true;
        }

        if (opts.outcome === 'abandoned') {
          recordGroveProgress(s, entity, 0, -4, 0, consequences);
          consequences.push(t('ways.druid.nature.noDeeds', 'No Druid milestone deeds earned'));
          presentNatureNotice(
            buildNatureOutcomeRows({
              eventName,
              failed: true,
              summaryLine: t('ways.druid.nature.abandoned', 'You abandoned the clearing before balance could be restored.'),
              consequenceLines: consequences,
            }),
            { immediate: true },
          );
          return true;
        }

        if (opts.outcome === 'poacher_beast_lost') {
          calmSurvivors(s.allies, true);
          recordGroveProgress(s, entity, 0, -6, 0, consequences);
          consequences.push(t('ways.druid.nature.noDeeds', 'No Druid milestone deeds earned'));
          presentNatureNotice(
            buildNatureOutcomeRows({
              eventName,
              failed: true,
              summaryLine: t('ways.druid.nature.poacherBeastLost', 'The captive beast perished before the poachers were driven off.'),
              consequenceLines: consequences,
            }),
            { immediate: Boolean(opts.immediate) },
          );
          return true;
        }

        if (opts.outcome === 'betrayal') {
          calmSurvivors(s.allies, true);
          const gold = Number(s.selectedChoice?.goldReward) || 0;
          if (gold > 0 && entity) {
            entity.goldPieces = (Number(entity.goldPieces) || 0) + gold;
            consequences.push(LIVING_WORDS.notifyGoldGained(gold));
          }
          recordGroveProgress(s, entity, 0, -8, -6, consequences);
          consequences.push(t('ways.druid.nature.noDeeds', 'No Druid milestone deeds earned'));
          presentNatureNotice(
            buildNatureOutcomeRows({
              eventName,
              failed: true,
              summaryLine: t('ways.druid.nature.sidedAgainst', 'You sided with [{foe}] against the wilds.', { foe: names.f2 }),
              consequenceLines: consequences,
            }),
            { immediate: Boolean(opts.immediate) },
          );
          return true;
        }

        if (opts.outcome === 'hunt_alpha') {
          const gold = Number(s.selectedChoice?.goldReward) || 130;
          if (gold > 0 && entity) {
            entity.goldPieces = (Number(entity.goldPieces) || 0) + gold;
            consequences.push(LIVING_WORDS.notifyGoldGained(gold));
          }
          recordGroveProgress(s, entity, 0, -6, -5, consequences);
          consequences.push(t('ways.druid.nature.blightUnpurged', 'Blight remained unpurged'));
          presentNatureNotice(
            buildNatureOutcomeRows({
              eventName,
              failed: true,
              summaryLine: t('ways.druid.nature.cursedSlain', '{site} fell in battle; the wilds grow quiet, though the blight was not cleansed.', { site: s.title }),
              consequenceLines: consequences,
            }),
            { immediate: Boolean(opts.immediate) },
          );
          return true;
        }

        if (opts.slainWithoutCleanse) {
          recordGroveProgress(s, entity, 25, -4, 0, consequences);
          consequences.push(t('ways.druid.nature.blightUnpurged', 'Blight remained unpurged'));
          const msg = t('ways.druid.nature.cursedSlain', '{site} fell in battle; the wilds grow quiet, though the blight was not cleansed.', { site: s.title });
          deps.say?.(msg, 5);
          presentNatureNotice(
            buildNatureOutcomeRows({
              eventName,
              failed: true,
              summaryLine: msg,
              consequenceLines: consequences,
            }),
            { immediate: Boolean(opts.immediate) },
          );
          return true;
        }

        // Victory / Peace outcome
        calmSurvivors(s.allies, true);
        if (opts.usedGroveSeed && consumeSacredGroveSeed(entity)) {
          consequences.push(t('ways.druid.nature.seedSpent', 'Planted 1× Sacred Grove Seed'));
        }
        const gold = opts.outcome === 'peace' ? 0 : (Number(s.selectedChoice?.goldReward) || 0);
        if (gold > 0 && entity) {
          entity.goldPieces = (Number(entity.goldPieces) || 0) + gold;
          consequences.push(LIVING_WORDS.notifyGoldGained(gold));
        }
        if (s.eventId === 'EVT_DRUID_POACHER_CAMP' && s.defenders.some((d) => d && !d.dead && !d._gone)) {
          extraLines.push(t('ways.druid.nature.poacherBeastSaved', 'The rescued beast stands free — approach to form a Wild-Bond.'));
        }
        const kynRep = Number.isFinite(opts.kynarethDelta) ? Number(opts.kynarethDelta) : 6;
        recordGroveProgress(s, entity, 50, 8, kynRep, consequences);
        const summaryLine = opts.outcome === 'peace'
          ? LIVING_WORDS.eventResolvedPeace(opts.f1Name ?? names.f1, opts.f2Name ?? names.f2)
          : (s.allies.some((a) => a && !a.dead && !a._gone)
              ? LIVING_WORDS.eventResolvedVictory(names.f1)
              : t('ways.druid.nature.resolved', 'Balance returns to {site}; the wilds breathe easier.', { site: s.title }));
        deps.playSound?.(SOUND.GoldCoins ?? SOUND.LevelUp);
        deps.say?.(t('ways.druid.nature.resolved', 'Balance returns to {site}; the wilds breathe easier.', { site: s.title }));
        presentNatureNotice(
          buildNatureOutcomeRows({
            eventName,
            failed: false,
            summaryLine,
            extraLines,
            consequenceLines: consequences,
          }),
          { immediate: Boolean(opts.immediate) },
        );
        return true;
      }
    }
    return false;
  }

  /** Resolves the Nature Defense site associated with a given actor/foe (e.g. cleansed Cursed Beast). */
  function resolveSiteForFoe(foe, opts = {}) {
    if (!foe) return false;
    const sid = foe._druidNatureSiteId ?? null;
    for (const s of _sectorSites.values()) {
      if (s.resolved) continue;
      if ((sid && s.id === sid) || s.actors.includes(foe)) {
        return resolveSite(s.id, deps.playerEntity?.(), { alreadyAwarded: true, ...opts });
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
        pos: s.pos,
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

  let _lastLazyRetryMs = -Infinity;
  let _lastResolveCheckMs = -Infinity;
  let _lastRetargetMs = -Infinity;

  function tick(dt, frameCtx = {}) {
    if (frameCtx.paused || !(dt > 0) || !druidNatureEventsOn() || deps.isOnline?.()) return;
    if (_pendingNotice) {
      _pendingNotice.delayLeftS -= dt;
      if (_pendingNotice.delayLeftS <= 0) {
        const n = _pendingNotice;
        _pendingNotice = null;
        dispatchNotice(n.rows, n.minDisplayMs);
      }
    }

    const nowMs = Number.isFinite(frameCtx.nowMs) ? Number(frameCtx.nowMs) : Date.now();
    const pPos = deps.playerPos?.() ?? null;
    const curMode = deps.mode?.() ?? 'exterior';
    const checkResolve = nowMs - _lastResolveCheckMs >= 500;
    if (checkResolve) _lastResolveCheckMs = nowMs;
    const doRetarget = nowMs - _lastRetargetMs >= 350;
    if (doRetarget) _lastRetargetMs = nowMs;

    for (const s of _sectorSites.values()) {
      if (s.resolved) continue;
      // Enforce EVT_DRUID_CURSED_BEAST 5s cease-fire across live actors
      if (s.eventId === 'EVT_DRUID_CURSED_BEAST') {
        for (const a of s.actors) checkCursedBeastCeasefire(a, nowMs, { foes: s.actors, playerEntity: deps.playerEntity?.() });
      }
      // Lazy grounding once target pixel is streamed in
      if (!s.pos && typeof deps.pixelTranslation === 'function') {
        const origin = deps.pixelTranslation(s.px, s.py);
        if (origin && origin.length >= 3 && Number.isFinite(origin[0]) && Number.isFinite(origin[2])) {
          const cx = origin[0] + 409.6;
          const cz = origin[2] + 409.6;
          const gy = typeof deps.heightAt === 'function' ? deps.heightAt(cx, cz) : NaN;
          if (Number.isFinite(gy)) s.pos = [cx, gy, cz];
        }
      }
      const dist = (s.pos && pPos && pPos.length >= 3 && Number.isFinite(pPos[0]) && Number.isFinite(pPos[2]))
        ? Math.hypot(s.pos[0] - pPos[0], s.pos[2] - pPos[2])
        : Infinity;

      // Physical proximity spawn in exterior
      if (!s._spawned && !s._spawning && s.pos && curMode === 'exterior' && dist <= 85) {
        spawnSiteActors(s);
      }

      // Standoff early-strike auto-lock OR 18m ChoiceWindow prompt
      if (s._spawned && !s.choiceOpened && s.stance === 'standoff') {
        const atkHit = s.attackers.some((a) => a && (a.dead || (Number(a.entity?.health) || 0) < (a._natureInitialHp ?? 1)));
        const defHit = s.defenders.some((d) => d && (d.dead || (Number(d.entity?.health) || 0) < (d._natureInitialHp ?? 1)));
        if (atkHit) {
          s.choiceOpened = true;
          applyNatureStance(s, 'defenders');
        } else if (defHit) {
          s.choiceOpened = true;
          applyNatureStance(s, 'attackers');
        } else if (dist <= 18 && typeof deps.openChoice === 'function') {
          s.choiceOpened = true;
          openNatureChoice(s);
        }
      }

      // Live team retargeting
      if (doRetarget && s._spawned && s.stance && s.stance !== 'standoff' && s.stance !== 'peace' && s.stance !== 'neutral') {
        retargetNatureActors(s);
      }

      // Active combat failure & victory checks (throttled 500ms)
      if (checkResolve && s._spawned && s.stance && s.stance !== 'standoff' && s.stance !== 'peace' && s.stance !== 'neutral') {
        const hostilesLeft = s.hostiles.some((a) => a && !a.dead && !a._gone && !a._cursedBeastCleansed);
        if (hostilesLeft && dist > 160 && Number.isFinite(dist)) {
          resolveSite(s.id, deps.playerEntity?.(), { outcome: 'abandoned' });
          continue;
        }
        if (s.eventId === 'EVT_DRUID_POACHER_CAMP' && s.stance === 'defenders' && s.defenders.length > 0 && s.defenders.every((d) => !d || d.dead || d._gone)) {
          resolveSite(s.id, deps.playerEntity?.(), { outcome: 'poacher_beast_lost' });
          continue;
        }
        if (s.hostiles.length > 0 && !hostilesLeft) {
          if (s.eventId === 'EVT_DRUID_CURSED_BEAST') {
            const cleansed = s.hostiles.some((a) => a?._cursedBeastCleansed);
            if (cleansed) resolveSite(s.id, deps.playerEntity?.(), { alreadyAwarded: true });
            else if (s.stance === 'hunt_alpha') resolveSite(s.id, deps.playerEntity?.(), { outcome: 'hunt_alpha' });
            else resolveSite(s.id, deps.playerEntity?.(), { slainWithoutCleanse: true });
          } else if (s.stance === 'attackers') {
            resolveSite(s.id, deps.playerEntity?.(), { outcome: 'betrayal' });
          } else {
            resolveSite(s.id, deps.playerEntity?.());
          }
        }
      }
    }
    // Lazy sector check when Living Tamriel is OFF (throttled 10s on miss to avoid watersIn spam)
    if (LivingTamrielConfig?.enabled === false && isWayActive('druid') && (nowMs - _lastLazyRetryMs >= 10_000)) {
      const pp = deps.playerPixel?.();
      if (pp && Number.isFinite(pp.px) && Number.isFinite(pp.py)) {
        const res = ensureSectorSite({ px: pp.px, py: pp.py, region: pp.region ?? 0, pos: pPos });
        if (!res) _lastLazyRetryMs = nowMs;
      }
    }
  }

  function offsetAll(offset) {
    if (!offset || offset.length < 3) return;
    const ox = Number(offset[0]) || 0;
    const oy = Number(offset[1]) || 0;
    const oz = Number(offset[2]) || 0;
    for (const s of _sectorSites.values()) {
      if (s.pos && s.pos.length >= 3) {
        s.pos[0] += ox;
        s.pos[1] += oy;
        s.pos[2] += oz;
      }
      if (s.light) {
        s.light.x += ox;
        s.light.y += oy;
        s.light.z += oz;
      }
    }
  }

  function clear() {
    _pendingNotice = null;
    for (const s of _sectorSites.values()) cleanupSiteVisuals(s);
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
    resolveSiteForFoe,
    applyNatureStance,
    retargetNatureActors,
    openNatureChoice,
    overworldMarks,
    senseMarks,
    activeSites: () => [..._sectorSites.values()],
    tick,
    offsetAll,
    clear,
    onSceneReset: () => {
      _pendingNotice = null;
      for (const s of _sectorSites.values()) {
        cleanupSiteVisuals(s);
        s._spawned = false;
        s._spawning = false;
        s.choiceOpened = false;
        s.stance = null;
        s.actors.length = 0;
        s.defenders.length = 0;
        s.attackers.length = 0;
        s.allies.length = 0;
        s.hostiles.length = 0;
      }
    },
    dispose,
  };
}
