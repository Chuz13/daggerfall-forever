// @ts-check
// ═══════════════════════════════════════════════════════════════════
// WAYS OF TAMRIEL — CORE DEFINITIONS, 3-BUCKET DEEDS & SYNERGIES (W1)
//
// - 6 Ways: druid, ranger, corsair, artificer, vigilant, ansei
// - 3-Bucket deed progression (100/250/500/900) + soft Lv/Skill gates (0..34 & dff:*)
// - 7 Named Synergies + universal Dual-Calling Resonance (1 active mechanical synergy)
// - Tenets & Harmony (-100..+100: Discordant / Balanced / Attuned)
// - Organic discovery + 'open' mode override
// - Active-only HUD chip aggregation (0 idle chips when no live state active)
// ═══════════════════════════════════════════════════════════════════

import { SKILLS, displaySkillValue } from '../skills.js';
import { computeEntityMods } from '../entityMods.js';
import { LEVEL_CAP } from '../levelCap.js';
import { usesVirtueLeveling } from '../oblivionLeveling.js';
import { masterSkillsActive } from '../masterSkills.js';
import { t } from '../textManager.js';
import {
  WAY_IDS,
  waysMasterOn,
  waysOathLimitMax,
  waysDiscoveryMode,
  waysTenetsMode,
  wayFeatureOn,
  getWaysState,
  getWayEntry,
  handleWaysOffCleanup,
  notifyWaysChanged,
  registerWaysCleanupHandler,
  setWaysLifecycleObserver,
} from './waysStore.js';

export { WAY_IDS };

/** Cumulative deeds required to reach ranks I..V under default 45-cap (I=0, II=120, III=300, IV=600, V=1000). */
export const RANK_THRESHOLDS = Object.freeze([0, 120, 300, 600, 1000]);

/** Soft Level OR primary-skill gates for ranks I..V under default 45-cap. */
export const RANK_GATES = Object.freeze([
  Object.freeze({ rank: 1, level: 1, skill: 0 }),
  Object.freeze({ rank: 2, level: 10, skill: 35 }),
  Object.freeze({ rank: 3, level: 20, skill: 55 }),
  Object.freeze({ rank: 4, level: 32, skill: 78 }),
  Object.freeze({ rank: 5, level: 45, skill: 100 }),
]);

/** Compact classic fallback thresholds when Master Skills & Virtue Leveling are both off (cap ~30). */
export const CLASSIC_RANK_THRESHOLDS = Object.freeze([0, 100, 250, 500, 900]);

/** Compact classic fallback gates when Master Skills & Virtue Leveling are both off (cap ~30). */
export const CLASSIC_RANK_GATES = Object.freeze([
  Object.freeze({ rank: 1, level: 1, skill: 0 }),
  Object.freeze({ rank: 2, level: 6, skill: 30 }),
  Object.freeze({ rank: 3, level: 12, skill: 50 }),
  Object.freeze({ rank: 4, level: 20, skill: 72 }),
  Object.freeze({ rank: 5, level: 28, skill: 95 }),
]);

/**
 * Effective level cap governing Ways rank scaling for `entity`.
 * Returns `30` only for offline classic characters who explicitly disabled Master Skills (at Lv. <= 32);
 * otherwise returns `LEVEL_CAP` (45).
 */
export function effectiveWaysLevelCap(entity = null) {
  if (
    entity &&
    !usesVirtueLeveling(entity) &&
    !masterSkillsActive(entity) &&
    entity.masterSkills === false &&
    (Number(entity.level) || 1) <= 32
  ) {
    return 30;
  }
  return LEVEL_CAP;
}

/** Adaptive cumulative deed thresholds for `entity`'s effective level cap. */
export function rankThresholdsFor(entity = null) {
  return effectiveWaysLevelCap(entity) > 40 ? RANK_THRESHOLDS : CLASSIC_RANK_THRESHOLDS;
}

/** Adaptive soft Level / Skill gates for `entity`'s effective level cap. */
export function rankGatesFor(entity = null) {
  return effectiveWaysLevelCap(entity) > 40 ? RANK_GATES : CLASSIC_RANK_GATES;
}

/** 3-Bucket caps per rank step & daily craft cap. */
export const DEED_BUCKET_CAPS = Object.freeze({
  craft: 0.50,
  field: 0.60,
  milestone: 1.0,
  dailyCraftMax: 30,
  discoverySignalsNeeded: 3,
});

const BUCKET_INDEX = Object.freeze({ craft: 0, field: 1, milestone: 2 });

/** Helper to freeze rank definitions for a Way. */
function makeRanks(wayId, titles) {
  return Object.freeze(
    titles.map((fallback, idx) =>
      Object.freeze({
        rank: idx + 1,
        threshold: RANK_THRESHOLDS[idx],
        minLevel: RANK_GATES[idx].level,
        minSkill: RANK_GATES[idx].skill,
        titleKey: `ways.${wayId}.rank.${idx + 1}`,
        titleFallback: fallback,
      }),
    ),
  );
}

const WAY_BOON_CODE = Object.freeze({
  druid: 'dr',
  ranger: 'rn',
  corsair: 'co',
  artificer: 'ar',
  vigilant: 'vg',
  ansei: 'an',
});

/** Helper to freeze 1-of-2 boon pairs for ranks 1..5 using compact IDs (`dr1a`..`an5b`) for <2KB save budget. */
function makeBoons(wayId, pairs) {
  const code = WAY_BOON_CODE[wayId] ?? wayId.slice(0, 2);
  const out = {};
  for (let r = 1; r <= 5; r++) {
    const [a, b] = pairs[r - 1];
    out[r] = Object.freeze([
      Object.freeze({
        id: `${code}${r}a`,
        slug: a[0],
        nameKey: `ways.${wayId}.boon.r${r}a.name`,
        nameFallback: a[1],
        descKey: `ways.${wayId}.boon.r${r}a.desc`,
        descFallback: a[2],
      }),
      Object.freeze({
        id: `${code}${r}b`,
        slug: b[0],
        nameKey: `ways.${wayId}.boon.r${r}b.name`,
        nameFallback: b[1],
        descKey: `ways.${wayId}.boon.r${r}b.desc`,
        descFallback: b[2],
      }),
    ]);
  }
  return Object.freeze(out);
}

/** Canonical definitions for all 6 Ways of Tamriel. */
export const WAY_DEFS = Object.freeze({
  druid: Object.freeze({
    id: 'druid',
    order: 1,
    wave: 3,
    implemented: true,
    primerId: 'primer_druid',
    nameKey: 'ways.druid.name',
    nameFallback: 'Way of the Druid',
    shortKey: 'ways.druid.short',
    shortFallback: 'Druid',
    descKey: 'ways.druid.desc',
    descFallback: 'Shapeshifting, wildcraft herbalism, bonded beasts, and stewardship of Tamriel\'s living groves.',
    primarySkills: Object.freeze([SKILLS.Alteration, SKILLS.Restoration, SKILLS.Medical, 'dff:alchemy']),
    ranks: makeRanks('druid', ['Seedling', 'Grove-Walker', 'Wyrd-Tender', 'Heartwood Keeper', 'Archdruid']),
    boons: makeBoons('druid', [
      [['wolf_stride', 'Pack Stride', '−6% fatigue cost, +5 Running.'],
       ['green_thumb', 'Gentle Harvest', '+15% Dry protection, +1 bonus herb when foraging.']],
      [['thick_pelt', 'Ironbark Hide', '−4% incoming damage (shared Ways cap 20%).'],
       ['wild_kin', 'Voice of the Den', '+15 beast trust on tame/pet/feed, +10% Pack Howl beast heal.']],
      [['lunar_hunt', 'Moonlit Fang', '+5% unarmed/claw damage (shared Ways cap 45%).'],
       ['grove_mender', 'Sap of Renewal', '+20% Living Poultice healing, −4% fatigue cost.']],
      [['spriggan_grace', 'Thorn-Warden', '−3% incoming damage, +10% Magic resistance.'],
       ['sky_echo', 'Nightwing Sight', '−15% fall damage, +0.06 Night Vision in Wolf/Bat form.']],
      [['primal_apex', 'Primal Apex', '+6% weapon/claw damage (shared Ways cap 45%).'],
       ['elder_wyrd', 'Elder of the Wyrd', '+8° Cold & Heat resistance, +15% Poison resistance.']],
    ]),
    tenets: Object.freeze([
      Object.freeze({ id: 'tend', key: 'ways.druid.tenet.1', fallback: '+ Harmony: Cleanse nature events, plant Sacred Groves, forage herbs, and commune with shrines or weather.' }),
      Object.freeze({ id: 'care', key: 'ways.druid.tenet.2', fallback: '+ Harmony: Tame and care for wild beasts.' }),
      Object.freeze({ id: 'pacified', key: 'ways.druid.tenet.3', fallback: '− Harmony: Kill pacified wild beasts.' }),
      Object.freeze({ id: 'balance', key: 'ways.druid.tenet.4', fallback: '− Harmony: Side with poachers or blight, or trigger a town alarm in wild form.' }),
    ]),
  }),

  ranger: Object.freeze({
    id: 'ranger',
    order: 2,
    wave: 2,
    implemented: true,
    primerId: 'primer_ranger',
    nameKey: 'ways.ranger.name',
    nameFallback: 'Way of the Ranger',
    shortKey: 'ways.ranger.short',
    shortFallback: 'Ranger',
    descKey: 'ways.ranger.desc',
    descFallback: 'Mastery of specialized arrows, bow cadence, field traps, quarry tracking, and wilderness bushcraft.',
    primarySkills: Object.freeze([SKILLS.Archery, SKILLS.Stealth, SKILLS.CriticalStrike, 'dff:light_armor']),
    ranks: makeRanks('ranger', ['Outrider', 'Pathfinder', 'Stalker', 'Warden of the Wilds', 'Master Huntsman']),
    boons: makeBoons('ranger', [
      [['keen_eye', 'Far-Sight', '+120 m Overworld spoor, +40 m reveal, +5 Archery.'],
       ['light_tread', 'Soft-Sole', '−6% fatigue cost, +5 Stealth.']],
      [['broadhead_edge', 'Fletcher\'s Craft', '+4% bow damage (shared Ways cap 45%).'],
       ['snare_wright', 'Trapper\'s Hands', '−25% trap arming time, +15% trap damage & potency.']],
      [['quarry_mark', 'Hunter\'s Focus', '+10 to-hit and +10% ambush damage vs marked Quarry (cap 2.25×).'],
       ['bivouac', 'Campcraft', '+8° Cold resistance, +15% Dry protection.']],
      [['evasive_step', 'Skirmisher\'s Step', '−4% incoming damage (shared Ways cap 20%).'],
       ['wind_reader', 'Wind-Reader', '+4° Cold resistance, +8% encounter avoidance.']],
      [['true_draw', 'Heartseeker', '+6% bow damage (shared Ways cap 45%).'],
       ['wild_lord', 'Lord of the Trail', '−6% fatigue cost, +5 Stealth, +80 m Overworld spoor.']],
    ]),
    tenets: Object.freeze([
      Object.freeze({ id: 'track', key: 'ways.ranger.tenet.1', fallback: '+ Harmony: Track and slay marked quarry; evade or flank roadside ambushes.' }),
      Object.freeze({ id: 'prepare', key: 'ways.ranger.tenet.2', fallback: '+ Harmony: Catch foes in field traps and bond with wild beasts.' }),
      Object.freeze({ id: 'pacified', key: 'ways.ranger.tenet.3', fallback: '− Harmony: Kill pacified wild beasts.' }),
      Object.freeze({ id: 'shelter', key: 'ways.ranger.tenet.4', fallback: '− Harmony: Injure townsfolk with traps, or side with raiders against defenders and wayfarers.' }),
    ]),
  }),

  corsair: Object.freeze({
    id: 'corsair',
    order: 3,
    wave: 4,
    implemented: false,
    primerId: 'primer_corsair',
    nameKey: 'ways.corsair.name',
    nameFallback: 'Way of the Corsair',
    shortKey: 'ways.corsair.short',
    shortFallback: 'Corsair',
    descKey: 'ways.corsair.desc',
    descFallback: 'Cutlass and pistolet tempo, sea-legs, coastal charts, and bold letters of marque across every coast.',
    primarySkills: Object.freeze([SKILLS.ShortBlade, SKILLS.LongBlade, SKILLS.Swimming, SKILLS.Mercantile]),
    ranks: makeRanks('corsair', ['Deckhand', 'Freebooter', 'Privateer', 'Tide-Captain', 'Sea Lord']),
    boons: makeBoons('corsair', [
      [['sea_legs', 'Sea-Legs', 'Steadier balance and stamina ease in agile duels.'],
       ['salt_tongue', 'Harbour Tongue', 'Sharper bargaining and standing in port towns.']],
      [['broadside', 'Powder & Steel', 'Crisper follow-up strikes in close boarding fights.'],
       ['storm_cloak', 'Oilskin Grit', 'Better dry protection against rain and sea spray.']],
      [['duelist_feint', 'Swashbuckler', 'Nimbler footwork and glancing-blow mitigation.'],
       ['chart_eye', 'Chart-Reader', 'Better endurance on long coastal voyages.']],
      [['iron_nerve', 'Squall-Breaker', 'Stronger shock resistance and resilience under fire.'],
       ['silver_purse', 'Letter of Marque', 'Enhanced mercantile savvy across all 71 regions.']],
      [['captain_fury', 'Sovereign of the Gale', 'Peak cutlass-and-shot ferocity within the mortal ceiling.'],
       ['horizon_king', 'Master of Tides', 'Unshakeable poise on deck and ashore.']],
    ]),
    tenets: Object.freeze([
      Object.freeze({ id: 'bold', key: 'ways.corsair.tenet.1', fallback: 'Meet storm and rival blade head-on; never yield the deck.' }),
      Object.freeze({ id: 'word', key: 'ways.corsair.tenet.2', fallback: 'Honor a sworn crew and keep your vessel seaworthy.' }),
      Object.freeze({ id: 'horizon', key: 'ways.corsair.tenet.3', fallback: 'Seek uncharted waters and treasure beyond the Bay.' }),
    ]),
  }),

  artificer: Object.freeze({
    id: 'artificer',
    order: 4,
    wave: 5,
    implemented: false,
    primerId: 'primer_artificer',
    nameKey: 'ways.artificer.name',
    nameFallback: 'Way of the Artificer',
    shortKey: 'ways.artificer.short',
    shortFallback: 'Artificer',
    descKey: 'ways.artificer.desc',
    descFallback: 'Field whetstones, runic notches, Dwemer charges, gear salvage, and masterwork maintenance.',
    primarySkills: Object.freeze([SKILLS.Thaumaturgy, SKILLS.Mysticism, SKILLS.BluntWeapon, 'dff:heavy_armor']),
    ranks: makeRanks('artificer', ['Tinker', 'Gearwright', 'Runesmith', 'Tonal Savant', 'Grand Artificer']),
    boons: makeBoons('artificer', [
      [['field_hone', 'Keen Whetstone', 'Sharper weapon strikes from meticulous maintenance.'],
       ['pack_frame', 'Braced Harness', 'Higher carrying capacity for salvage and tools.']],
      [['tempered_plate', 'Tempered Fit', 'Improved armor mitigation from tuned joints.'],
       ['spark_ward', 'Grounded Brass', 'Greater resistance to shock and magical discharge.']],
      [['tonal_edge', 'Resonant Edge', 'Stronger strikes against armored and constructed foes.'],
       ['steam_brace', 'Steam-Ward', 'Reduced incoming impact during heavy exchanges.']],
      [['arcane_conduit', 'Aether Conduit', 'Expanded magicka reserve for field charges.'],
       ['master_salvage', 'Keen Appraiser', 'Sharper eye for craftsmanship and merchant value.']],
      [['dwemer_apex', 'Tonal Mastery', 'Peak weapon tuning within the mortal ceiling.'],
       ['aegis_forge', 'Living Bulwark', 'Peerless defensive plating and carry endurance.']],
    ]),
    tenets: Object.freeze([
      Object.freeze({ id: 'craft', key: 'ways.artificer.tenet.1', fallback: 'Keep blade, plate, and instrument in faithful repair.' }),
      Object.freeze({ id: 'study', key: 'ways.artificer.tenet.2', fallback: 'Uncover lost Dwemer mechanisms and rare relics.' }),
      Object.freeze({ id: 'waste', key: 'ways.artificer.tenet.3', fallback: 'Waste no salvage; turn scrap into strength.' }),
    ]),
  }),

  vigilant: Object.freeze({
    id: 'vigilant',
    order: 5,
    wave: 6,
    implemented: false,
    primerId: 'primer_vigilant',
    nameKey: 'ways.vigilant.name',
    nameFallback: 'Way of the Vigilant',
    shortKey: 'ways.vigilant.short',
    shortFallback: 'Vigilant',
    descKey: 'ways.vigilant.desc',
    descFallback: 'Silvered oils, radiant wards, bane-lore, and defense of mortal settlements against Daedra and undeath.',
    primarySkills: Object.freeze([SKILLS.Restoration, SKILLS.LongBlade, SKILLS.BluntWeapon, 'dff:medium_armor']),
    ranks: makeRanks('vigilant', ['Watchman', 'Lantern-Bearer', 'Inquisitor', 'Silver Knight', 'Grand Vigilant']),
    boons: makeBoons('vigilant', [
      [['silver_oath', 'Silver-Edged', 'Stronger strikes against unholy and monstrous foes.'],
       ['steadfast_soul', 'Steadfast Resolve', 'Higher resistance to disease and dark magic.']],
      [['aegis_flare', 'Dawn Aegis', 'Reduced incoming damage when holding the line.'],
       ['warden_lamp', 'Watchfire', 'Greater resilience against chill and exhaustion on night watch.']],
      [['bane_study', 'Bane-Lore', 'Sharper precision drawn from bestiary knowledge.'],
       ['mercy_shield', 'Stendarr\'s Mercy', 'Stronger restorative fortitude and willpower.']],
      [['sanctified_steel', 'Sanctified Blow', 'Heightened force against undead and Daedra.'],
       ['citadel_stance', 'Bulwark of the Watch', 'Tougher defensive composure in settlement sieges.']],
      [['dawn_judgment', 'Dawn\'s Judgment', 'Peak banishing prowess within the mortal ceiling.'],
       ['unbroken_vigil', 'Unbroken Vigil', 'Deep resistance to magic, fire, and dark afflictions.']],
    ]),
    tenets: Object.freeze([
      Object.freeze({ id: 'defend', key: 'ways.vigilant.tenet.1', fallback: 'Stand between the townsfolk and invading hordes.' }),
      Object.freeze({ id: 'purge', key: 'ways.vigilant.tenet.2', fallback: 'Hunt restless undead, Daedra, and predatory horrors.' }),
      Object.freeze({ id: 'mercy', key: 'ways.vigilant.tenet.3', fallback: 'Grant the fallen peaceful rest and uphold mortal law.' }),
    ]),
  }),

  ansei: Object.freeze({
    id: 'ansei',
    order: 6,
    wave: 7,
    implemented: false,
    primerId: 'primer_ansei',
    nameKey: 'ways.ansei.name',
    nameFallback: 'Way of the Ansei',
    shortKey: 'ways.ansei.short',
    shortFallback: 'Ansei',
    descKey: 'ways.ansei.desc',
    descFallback: 'The Yokudan Sword-Singer discipline: spirit-blade focus, still-water parries, and flowing desert footwork.',
    primarySkills: Object.freeze([SKILLS.LongBlade, SKILLS.Dodging, SKILLS.Running, 'dff:light_armor']),
    ranks: makeRanks('ansei', ['Initiate of the Circle', 'Blade-Student', 'Desert Duelist', 'Singer of Steel', 'First-Rank Ansei']),
    boons: makeBoons('ansei', [
      [['still_water', 'Still Water', 'Calmer blade control and lighter stamina expenditure.'],
       ['desert_step', 'Alik\'r Stride', 'Greater heat tolerance and swift desert endurance.']],
      [['first_cut', 'First Cut', 'Decisive opening precision when drawing the blade.'],
       ['flowing_garb', 'Flowing Garb', 'Better defensive poise when fighting unburdened.']],
      [['spirit_edge', 'Echo of the Shehai', 'Stronger swordsmanship sharpened by willpower.'],
       ['sand_veil', 'Mirage Step', 'Improved glancing-blow mitigation in open duels.']],
      [['circle_focus', 'Third Circle', 'Expanded willpower and stamina conservation.'],
       ['duel_honor', 'Honor of the Sands', 'Higher standing and composure in single combat.']],
      [['shehai_zenith', 'Sword of the Soul', 'Peak Yokudan blade mastery within the mortal ceiling.'],
       ['timeless_stance', 'Unmoved Mountain', 'Supreme poise, speed, and defensive clarity.']],
    ]),
    tenets: Object.freeze([
      Object.freeze({ id: 'honor', key: 'ways.ansei.tenet.1', fallback: 'Meet worthy rivals in honest steel, never cowardice.' }),
      Object.freeze({ id: 'discipline', key: 'ways.ansei.tenet.2', fallback: 'Hone body and spirit daily through meditation and stance.' }),
      Object.freeze({ id: 'legacy', key: 'ways.ansei.tenet.3', fallback: 'Carry the memory of Yokuda with quiet dignity across all lands.' }),
    ]),
  }),
});

/** Ordered list of all 6 Way definitions. */
export const WAY_LIST = Object.freeze(WAY_IDS.map((id) => WAY_DEFS[id]));

// ── 7 Named Synergies + Dual-Calling Resonance ───────────────────────────────

export const NAMED_SYNERGIES = Object.freeze([
  Object.freeze({
    id: 'wyrd_warden',
    pairs: Object.freeze([Object.freeze(['druid', 'ranger'])]),
    nameKey: 'ways.synergy.wyrd_warden.name',
    nameFallback: 'Wyrd-Warden',
    epithetKey: 'ways.synergy.wyrd_warden.epithet',
    epithetFallback: 'Wyrd-Warden',
    descKey: 'ways.synergy.wyrd_warden.desc',
    descFallback: 'Unites Druid wildcraft and Ranger trailcraft: deeper beast bond, richer herbal yields, and keen wilderness awareness.',
    blowPct: 5,
    guardPct: 3,
    fatigueLess: 5,
    deedMult: 1.0,
  }),
  Object.freeze({
    id: 'corsair_scout',
    pairs: Object.freeze([Object.freeze(['corsair', 'ranger'])]),
    nameKey: 'ways.synergy.corsair_scout.name',
    nameFallback: 'Corsair-Scout',
    epithetKey: 'ways.synergy.corsair_scout.epithet',
    epithetFallback: 'Corsair-Scout',
    descKey: 'ways.synergy.corsair_scout.desc',
    descFallback: 'Blends coastal navigation with wilderness tracking for swift skirmishes by land or shore.',
    blowPct: 5,
    guardPct: 2,
    fatigueLess: 6,
    deedMult: 1.0,
  }),
  Object.freeze({
    id: 'sapper',
    pairs: Object.freeze([Object.freeze(['artificer', 'ranger'])]),
    nameKey: 'ways.synergy.sapper.name',
    nameFallback: 'Sapper',
    epithetKey: 'ways.synergy.sapper.epithet',
    epithetFallback: 'Field Sapper',
    descKey: 'ways.synergy.sapper.desc',
    descFallback: 'Pairs precision traps and specialized arrows with runic engineering and heavy-load endurance.',
    blowPct: 6,
    guardPct: 2,
    fatigueLess: 3,
    deedMult: 1.0,
  }),
  Object.freeze({
    id: 'witch_hunter',
    pairs: Object.freeze([Object.freeze(['vigilant', 'ranger'])]),
    nameKey: 'ways.synergy.witch_hunter.name',
    nameFallback: 'Witch-Hunter',
    epithetKey: 'ways.synergy.witch_hunter.epithet',
    epithetFallback: 'Witch-Hunter',
    descKey: 'ways.synergy.witch_hunter.desc',
    descFallback: 'Combines silvered arrowheads and quarry pursuit with relentless bane-lore against dark foes.',
    blowPct: 6,
    guardPct: 3,
    fatigueLess: 3,
    deedMult: 1.0,
  }),
  Object.freeze({
    id: 'dawn_warden',
    pairs: Object.freeze([Object.freeze(['vigilant', 'druid'])]),
    nameKey: 'ways.synergy.dawn_warden.name',
    nameFallback: 'Dawn-Warden',
    epithetKey: 'ways.synergy.dawn_warden.epithet',
    epithetFallback: 'Dawn-Warden',
    descKey: 'ways.synergy.dawn_warden.desc',
    descFallback: 'Sanctifies living groves and shields mortal settlements with sunlit resilience.',
    blowPct: 4,
    guardPct: 5,
    fatigueLess: 4,
    deedMult: 1.0,
  }),
  Object.freeze({
    id: 'desert_strider',
    pairs: Object.freeze([Object.freeze(['ansei', 'ranger'])]),
    nameKey: 'ways.synergy.desert_strider.name',
    nameFallback: 'Desert Strider',
    epithetKey: 'ways.synergy.desert_strider.epithet',
    epithetFallback: 'Desert Strider',
    descKey: 'ways.synergy.desert_strider.desc',
    descFallback: 'Marries Yokudan footwork with tireless scouting across arid dunes and rugged frontiers.',
    blowPct: 5,
    guardPct: 3,
    fatigueLess: 6,
    deedMult: 1.0,
  }),
  Object.freeze({
    id: 'dawn_singer',
    pairs: Object.freeze([
      Object.freeze(['ansei', 'vigilant']),
      Object.freeze(['ansei', 'corsair']),
    ]),
    nameKey: 'ways.synergy.dawn_singer.name',
    nameFallback: 'Dawn-Singer',
    epithetKey: 'ways.synergy.dawn_singer.epithet',
    epithetFallback: 'Dawn-Singer',
    descKey: 'ways.synergy.dawn_singer.desc',
    descFallback: 'Fuses the Sword-Singer discipline with either the Vigilant\'s radiant watch or the Corsair\'s bold blade.',
    blowPct: 6,
    guardPct: 4,
    fatigueLess: 4,
    deedMult: 1.0,
  }),
]);

export const RESONANCE_SYNERGY = Object.freeze({
  id: 'resonance',
  pairs: Object.freeze([]),
  nameKey: 'ways.synergy.resonance.name',
  nameFallback: 'Dual-Calling Resonance',
  epithetKey: 'ways.synergy.resonance.epithet',
  epithetFallback: 'Walker of Two Paths',
  descKey: 'ways.synergy.resonance.desc',
  descFallback: 'Any two active Ways harmonize, granting +5% faster deed progression and a dual-calling epithet.',
  blowPct: 0,
  guardPct: 0,
  fatigueLess: 2,
  deedMult: 1.05,
});

const SYNERGY_BY_ID = new Map([
  ...NAMED_SYNERGIES.map((s) => /** @type {[string, any]} */ ([s.id, s])),
  [RESONANCE_SYNERGY.id, RESONANCE_SYNERGY],
]);

// ── Transient Discovery Signals, Log Hooks & HUD Chip Providers ──────────────

/** @type {Map<string, number>} */
const _discoverySignals = new Map();
/** @type {Map<string, (entity: any, nowMin?: number) => any[]>} */
const _hudChipProviders = new Map();
/** @type {((msg: string) => void) | null} */
let _logSink = null;
/** @type {((entity?: any) => void) | null} */
let _refreshSink = null;
/** @type {{
 *   forageFlora?: (ctx?: any) => any,
 *   craftWildcraft?: (templateIndex: number, opts?: any) => any,
 *   countBotanicalFamily?: (familyId: string) => number,
 *   activeForm?: () => string|null,
 *   shiftForm?: (formId: string) => any,
 *   revertForm?: () => any,
 *   triggerFormAbility?: () => any,
 *   communeWithLand?: () => any,
 *   weatherHarmony?: () => any,
 *   triggerBeastWhistle?: () => any,
 *   selectedArrowLabel?: () => string,
 *   cycleArrow?: () => any,
 *   craftTrap?: (templateIndex: number) => any,
 *   blazeTrail?: () => any,
 *   lockQuarry?: () => any,
 *   wildBondCount?: () => number,
 * } | null} */
let _uiActions = null;

/** Register a host sink for Chronicle/HUD notifications when Ways progress. */
export function setWaysLogSink(fn) {
  _logSink = typeof fn === 'function' ? fn : null;
}

/** Register a host sink to recompute entity mods & refresh UI/HUD on Ways changes. */
export function setWaysRefreshSink(fn) {
  _refreshSink = typeof fn === 'function' ? fn : null;
}

/** Register live world UI action callbacks (e.g. Forage Flora / Wildcraft crafting in Pause -> Growth -> Ways). */
export function setWaysUiActions(actions) {
  _uiActions = actions && typeof actions === 'object' ? actions : null;
}

/** Read registered live world UI action callbacks, or null when headless. */
export function getWaysUiActions() {
  return _uiActions;
}

/**
 * Register a live-state HUD chip provider (`fn(entity, nowMin) -> Chip[]`).
 * Providers MUST return `[]` when no live state (active form, quarry mark, traps, etc.) is active.
 * @param {string} key
 * @param {(entity: any, nowMin?: number) => any[]} fn
 */
export function registerWayHudChipProvider(key, fn) {
  if (typeof fn === 'function') _hudChipProviders.set(key, fn);
  else _hudChipProviders.delete(key);
}

registerWaysCleanupHandler('waysCore:transient', (scope) => {
  if (scope === 'all' || scope === 'restore') {
    _discoverySignals.clear();
  }
});

// ── Helpers ──────────────────────────────────────────────────────────────────

/** Returns the definition object for `wayId`, or `null`. */
export function wayDef(wayId) {
  return WAY_DEFS[wayId] ?? null;
}

/** Localized name of a Way. */
export function wayDisplayName(wayId) {
  const def = wayDef(wayId);
  if (!def) return String(wayId ?? '');
  return t(def.nameKey, def.nameFallback);
}

/** Localized rank title for a Way (1..5). */
export function wayRankTitle(wayId, rank = 1) {
  const def = wayDef(wayId);
  if (!def) return '';
  const r = def.ranks[Math.max(0, Math.min(4, (rank | 0) - 1))];
  return r ? t(r.titleKey, r.titleFallback) : '';
}

function readSkillForGate(entity, skillId) {
  if (!entity) return 0;
  if (typeof skillId === 'string') {
    const shown = displaySkillValue(entity, /** @type {any} */ (skillId));
    if (Number.isFinite(shown) && shown > 0) return shown;
    const raw = entity.customSkills?.[skillId];
    if (typeof raw === 'number' && Number.isFinite(raw)) return raw;
    if (raw && typeof raw === 'object' && Number.isFinite(raw.value)) return raw.value;
    return 0;
  }
  if (typeof skillId === 'number' && Number.isInteger(skillId)) {
    return displaySkillValue(entity, skillId) ?? 0;
  }
  return 0;
}

function highestPrimarySkill(entity, def) {
  if (!entity || !def) return 0;
  let best = 0;
  for (const sid of def.primarySkills) {
    const v = readSkillForGate(entity, sid);
    if (Number.isFinite(v) && v > best) best = v;
  }
  return best;
}

function isEntityVampireOrLich(entity) {
  const ov = entity?.racialOverride;
  if (ov && typeof ov === 'object') {
    const r = String(ov.racial ?? ov.type ?? '').toLowerCase();
    if (
      ov.vampire || ov.isVampire || ov.lich || ov.isLich ||
      r === 'vampirism' || r === 'vampire' || r === 'lichdom' || r === 'lich' || r === 'ancientlichdom' || r === 'ancient_lichdom'
    ) {
      return true;
    }
  }
  if (Array.isArray(entity?.activeEffects)) {
    return entity.activeEffects.some((e) => !e?.ended && e?.kind === 'racialOverride' && /vampir|lich/i.test(String(e.racial ?? '')));
  }
  return false;
}

function syncEarnedSynergies() {
  if (!waysMasterOn()) return false; // Never wipe dormant activeSynergy when master switch is off!
  const state = getWaysState();
  const active = new Set(activeWayIds());
  let changed = false;

  for (const syn of NAMED_SYNERGIES) {
    const match = syn.pairs.some(([a, b]) => active.has(a) && active.has(b));
    if (match && !state.earnedSynergies.includes(syn.id)) {
      state.earnedSynergies.push(syn.id);
      changed = true;
    }
  }
  if (active.size >= 2 && !state.earnedSynergies.includes(RESONANCE_SYNERGY.id)) {
    state.earnedSynergies.push(RESONANCE_SYNERGY.id);
    changed = true;
  }

  // Ensure activeSynergy is still eligible under currently active Ways
  if (state.activeSynergy) {
    const elig = availableSynergies();
    if (!elig.some((s) => s.id === state.activeSynergy)) {
      state.activeSynergy = null;
      changed = true;
    }
  }
  return changed;
}

// Connect store lifecycle observer so pref changes keep synergies & entity mods synced
setWaysLifecycleObserver((ev) => {
  if (ev.type === 'oathLimit') {
    syncEarnedSynergies();
    for (const id of ev.demoted ?? []) {
      _logSink?.(t('ways.log.limitDormant', '{way} rests dormant under your oath limit.', { way: wayDisplayName(id) }));
    }
    for (const id of ev.restored ?? []) {
      _logSink?.(t('ways.log.limitRestored', '{way} awakens once more.', { way: wayDisplayName(id) }));
    }
  } else {
    syncEarnedSynergies();
  }
  _refreshSink?.();
});

// ── Query API ────────────────────────────────────────────────────────────────

/** Whether a Way is discovered (true automatically in 'open' mode when enabled). */
export function isWayDiscovered(wayId) {
  if (!wayDef(wayId)) return false;
  if (!wayFeatureOn(wayId)) return false;
  const state = getWaysState();
  if (state.sworn[wayId]) return true;
  if (waysDiscoveryMode() === 'open') return true;
  return state.discovered.includes(wayId);
}

/** Whether the player has ever sworn `wayId` (active or dormant). */
export function isWaySworn(wayId) {
  return Boolean(getWayEntry(wayId));
}

/** Whether `wayId` is currently active (master ON, way ON, sworn & active). */
export function isWayActive(wayId) {
  if (!wayFeatureOn(wayId)) return false;
  return Boolean(getWayEntry(wayId)?.active);
}

/** Current rank of `wayId` (`0` if inactive/unsworn, or `1..5`).
 * Pass `{ includeDormant: true }` to inspect rank of a dormant/released Way.
 */
export function wayRank(wayId, opts = {}) {
  const entry = getWayEntry(wayId);
  if (!entry) return 0;
  if (!opts.includeDormant && !isWayActive(wayId)) return 0;
  return entry.rank;
}

/** Whether `wayId` is active and has chosen boon `slug` (matches compact ID or legacy `_slug`). */
export function hasWayBoon(wayId, slug) {
  if (!isWayActive(wayId)) return false;
  const def = wayDef(wayId);
  const entry = getWayEntry(wayId);
  if (!def || !entry?.boons?.length) return false;
  for (let r = 1; r <= 5; r++) {
    const pair = def.boons[r];
    if (!pair) continue;
    for (const b of pair) {
      if (b.slug === slug && entry.boons.includes(b.id)) return true;
    }
  }
  return entry.boons.some((id) => typeof id === 'string' && id.endsWith(`_${slug}`));
}

/** Active Ways ordered by priority (`order`, `rank`, `swornAt`). */
export function activeWayIds() {
  if (!waysMasterOn()) return [];
  const state = getWaysState();
  const list = [];
  for (const id of WAY_IDS) {
    const entry = state.sworn[id];
    if (entry?.active && wayFeatureOn(id)) {
      list.push({ id, entry });
    }
  }
  list.sort((a, b) => {
    if (a.entry.order !== b.entry.order) return a.entry.order - b.entry.order;
    if (a.entry.rank !== b.entry.rank) return b.entry.rank - a.entry.rank;
    return a.entry.swornAt - b.entry.swornAt;
  });
  return list.map((x) => x.id);
}

/** All sworn Ways (both active and dormant). */
export function swornWayIds() {
  const state = getWaysState();
  return WAY_IDS.filter((id) => Boolean(state.sworn[id]));
}

/**
 * Display status of a Way:
 * `'active' | 'dormant_limit' | 'dormant_released' | 'discovered' | 'rumor' | 'disabled'`
 */
export function wayStatus(wayId) {
  if (!wayDef(wayId)) return 'disabled';
  if (!wayFeatureOn(wayId)) return 'disabled';
  const entry = getWayEntry(wayId);
  if (entry) {
    if (entry.active) return 'active';
    return entry.dormantByLimit ? 'dormant_limit' : 'dormant_released';
  }
  return isWayDiscovered(wayId) ? 'discovered' : 'rumor';
}

/** Harmony tier: `'discordant' | 'balanced' | 'attuned'`. Always `'balanced'` if Tenets are off. */
export function harmonyTier(harmony) {
  if (waysTenetsMode() === 'off') return 'balanced';
  const h = Number(harmony) || 0;
  if (h >= 30) return 'attuned';
  if (h <= -30) return 'discordant';
  return 'balanced';
}

/**
 * Detailed progression breakdown for `wayId` (for Growth UI and console diagnostics).
 */
export function wayProgressInfo(wayId, entity = null) {
  const def = wayDef(wayId);
  const entry = getWayEntry(wayId);
  const rank = entry?.rank ?? 0;
  const maxRank = 5;
  const deeds = entry?.deeds ?? 0;
  const thresholds = rankThresholdsFor(entity);
  const gates = rankGatesFor(entity);
  const levelCap = effectiveWaysLevelCap(entity);
  const prevThreshold = rank >= 1 ? thresholds[rank - 1] : 0;
  const nextThreshold = rank >= 1 && rank < maxRank ? thresholds[rank] : thresholds[maxRank - 1];
  const span = Math.max(1, nextThreshold - prevThreshold);
  const stepDeeds = Math.max(0, deeds - prevThreshold);
  const needed = rank >= maxRank ? 0 : Math.max(0, nextThreshold - deeds);
  const progressPct = rank >= maxRank ? 100 : Math.max(0, Math.min(100, Math.round((stepDeeds / span) * 100)));

  const nextGate = rank >= 1 && rank < maxRank ? gates[rank] : null;
  let gateMet = true;
  let gateReason = null;
  if (nextGate && entity) {
    const lv = Number(entity.level) || 1;
    const sk = highestPrimarySkill(entity, def);
    gateMet = lv >= nextGate.level || sk >= nextGate.skill;
    if (!gateMet) {
      gateReason = `Lv.${nextGate.level} / Skill ${nextGate.skill}`;
    }
  }

  return {
    rank,
    maxRank,
    deeds,
    levelCap,
    prevThreshold,
    nextThreshold,
    needed,
    progressPct,
    buckets: entry ? [...entry.buckets] : [0, 0, 0],
    bucketCaps: rank >= 1 && rank < maxRank
      ? [Math.floor(span * DEED_BUCKET_CAPS.craft), Math.floor(span * DEED_BUCKET_CAPS.field)]
      : [0, 0],
    gateMet,
    gateReason,
    dayDeeds: entry?.dayDeeds ?? 0,
    dailyCraftCap: DEED_BUCKET_CAPS.dailyCraftMax,
  };
}

/** Synergies currently eligible based on active Ways (named pairs + Resonance when >= 2 active). */
export function availableSynergies() {
  const active = new Set(activeWayIds());
  if (active.size < 2) return [];
  const out = [];
  for (const syn of NAMED_SYNERGIES) {
    if (syn.pairs.some(([a, b]) => active.has(a) && active.has(b))) {
      out.push(syn);
    }
  }
  out.push(RESONANCE_SYNERGY);
  return out;
}

/** Currently selected single active mechanical synergy definition, or `null`. */
export function activeSynergyDef() {
  if (!waysMasterOn()) return null;
  const state = getWaysState();
  if (!state.activeSynergy) return null;
  const avail = availableSynergies();
  return avail.find((s) => s.id === state.activeSynergy) ?? null;
}

/** All epithets unlocked by the player's sworn Ways and earned Synergies. */
export function availableEpithets() {
  const state = getWaysState();
  const out = [];
  for (const id of WAY_IDS) {
    const entry = state.sworn[id];
    if (!entry) continue;
    const label = wayRankTitle(id, entry.rank);
    if (label) {
      out.push({ id: `way:${id}`, label });
    }
  }
  for (const synId of state.earnedSynergies) {
    const syn = SYNERGY_BY_ID.get(synId);
    if (syn) {
      out.push({ id: `syn:${syn.id}`, label: t(syn.epithetKey, syn.epithetFallback) });
    }
  }
  return out;
}

/** Localized selected epithet for `enhancedCharSheet.js`, or `null` if none / Ways off. */
export function selectedEpithetLabel(_entity = null) {
  if (!waysMasterOn()) return null;
  const state = getWaysState();
  if (!state.epithet) return null;
  const found = availableEpithets().find((e) => e.id === state.epithet);
  return found ? found.label : null;
}

/**
 * Prepends the player's selected Ways epithet to an NPC greeting line.
 * Preserves outer quotation marks on quoted dialogue lines and avoids duplicates.
 */
export function decorateGreetingWithEpithet(greeting, entity = null) {
  const epithet = selectedEpithetLabel(entity);
  if (!epithet || typeof greeting !== 'string' || !greeting.trim() || greeting.includes(epithet)) {
    return greeting;
  }
  const trimmed = greeting.trim();
  if (trimmed.length >= 2 && trimmed.startsWith('"') && trimmed.endsWith('"')) {
    const inner = trimmed.slice(1, -1);
    return `"${t('ways.dialogue.epithetGreet', 'Well met, {epithet}. {greeting}', { epithet, greeting: inner })}"`;
  }
  return t('ways.dialogue.epithetGreet', 'Well met, {epithet}. {greeting}', { epithet, greeting });
}

/** Count of actionable Ways decisions for `Pause → Growth` rail badge (`growthDue()`). */
export function waysDueCount(_entity = null) {
  if (!waysMasterOn()) return 0;
  let due = 0;
  const active = activeWayIds();
  for (const id of active) {
    const entry = getWayEntry(id);
    if (!entry) continue;
    const def = wayDef(id);
    if (!def) continue;
    for (let r = 1; r <= entry.rank; r++) {
      const pair = def.boons[r];
      if (!pair) continue;
      const hasPick = pair.some((b) => entry.boons.includes(b.id));
      if (!hasPick) due++;
    }
  }
  if (active.length === 0) {
    const discoveredEnabled = WAY_IDS.filter((id) => isWayDiscovered(id) && wayDef(id)?.implemented);
    if (discoveredEnabled.length > 0) due++;
  }
  return due;
}

/** Whether the player can use *Reflect on Your Ways* at campfires, shrines, or owned homes. */
export function canContemplateWays(_entity = null) {
  if (!waysMasterOn()) return false;
  return activeWayIds().length > 0 || WAY_IDS.some((id) => isWayDiscovered(id));
}

/**
 * Active-only HUD status chips (`hudStatus.js` `modChips` shape).
 * Strictly returns `[]` when idle — 6 sworn Ways at rest produce 0 chips!
 */
export function activeWayHudChips(entity = null, nowMin = 0) {
  if (!waysMasterOn()) return [];
  const out = [];
  for (const fn of _hudChipProviders.values()) {
    try {
      const list = fn(entity, nowMin);
      if (Array.isArray(list)) {
        for (const c of list) {
          if (c && typeof c === 'object') out.push(c);
        }
      }
    } catch {
      /* isolate provider errors */
    }
  }
  return out;
}

// ── Mutation API ─────────────────────────────────────────────────────────────

/**
 * Marks `wayId` as discovered. Safe/idempotent if already discovered.
 * @param {string} wayId
 * @param {{ source?: string, silent?: boolean }} [opts]
 */
export function discoverWay(wayId, opts = {}) {
  if (!wayDef(wayId) || !wayFeatureOn(wayId)) return false;
  const state = getWaysState();
  if (state.discovered.includes(wayId)) return false;
  state.discovered.push(wayId);
  if (!opts.silent) {
    _logSink?.(t('ways.log.discovered', 'A new calling stirs within you: {way}.', { way: wayDisplayName(wayId) }));
  }
  notifyWaysChanged();
  return true;
}

/**
 * Records an organic field action toward discovering `wayId`.
 * At 3 signals, automatically unlocks the Way with an atmospheric journal echo.
 */
export function noteDiscoverySignal(wayId, amount = 1) {
  if (!wayDef(wayId) || !wayFeatureOn(wayId)) return false;
  if (isWayDiscovered(wayId)) return false;
  const next = (_discoverySignals.get(wayId) ?? 0) + Math.max(1, Number(amount) || 1);
  _discoverySignals.set(wayId, next);
  if (next >= DEED_BUCKET_CAPS.discoverySignalsNeeded) {
    _discoverySignals.delete(wayId);
    return discoverWay(wayId, { source: 'deeds' });
  }
  return false;
}

/**
 * Swears (or re-activates) `wayId`. Respects `feat:dff-ways-oath-limit`.
 * @param {string} wayId
 * @param {{ entity?: any, nowMin?: number, force?: boolean }} [opts]
 * @returns {{ ok: boolean, reason?: string, entry?: any }}
 */
export function swearWay(wayId, opts = {}) {
  if (!wayDef(wayId)) return { ok: false, reason: 'unknown_way' };
  if (!wayFeatureOn(wayId)) return { ok: false, reason: 'disabled' };
  const state = getWaysState();
  if (!opts.force && !isWayDiscovered(wayId)) {
    return { ok: false, reason: 'undiscovered' };
  }

  const existing = state.sworn[wayId];
  if (existing?.active) return { ok: true, entry: existing };

  const activeNow = activeWayIds();
  const limit = waysOathLimitMax();
  if (activeNow.length >= limit) {
    return { ok: false, reason: 'oath_limit' };
  }

  if (!state.discovered.includes(wayId)) state.discovered.push(wayId);

  if (existing) {
    existing.active = true;
    existing.dormantByLimit = false;
    existing.order = activeNow.length + 1;
  } else {
    state.sworn[wayId] = {
      active: true,
      dormantByLimit: false,
      order: activeNow.length + 1,
      rank: 1,
      deeds: 0,
      buckets: [0, 0, 0],
      lastDeedDay: 0,
      dayDeeds: 0,
      boons: [],
      harmony: 0,
      swornAt: Math.max(0, Math.trunc(Number(opts.nowMin) || 0)),
    };
  }

  syncEarnedSynergies();
  if (opts.entity) computeEntityMods(opts.entity);
  _refreshSink?.(opts.entity);
  _logSink?.(t('ways.log.sworn', 'You have sworn the {way}.', { way: wayDisplayName(wayId) }));
  notifyWaysChanged();
  return { ok: true, entry: state.sworn[wayId] };
}

/**
 * Voluntary Rite of Release: pauses `wayId` (`active: false, dormantByLimit: false`)
 * while preserving 100% of rank, deeds, and boons. Runs cleanup handlers.
 * @param {string} wayId
 * @param {{ entity?: any }} [opts]
 */
export function releaseWay(wayId, opts = {}) {
  const entry = getWayEntry(wayId);
  if (!entry || !entry.active) return { ok: false, reason: 'not_active' };

  entry.active = false;
  entry.dormantByLimit = false;
  handleWaysOffCleanup(wayId);

  // Re-pack orders on remaining active Ways
  const rest = activeWayIds();
  rest.forEach((id, idx) => {
    const e = getWayEntry(id);
    if (e) e.order = idx + 1;
  });

  syncEarnedSynergies();
  if (opts.entity) computeEntityMods(opts.entity);
  _refreshSink?.(opts.entity);
  _logSink?.(t('ways.log.released', 'You have set aside the {way}; its lessons remain with you.', { way: wayDisplayName(wayId) }));
  notifyWaysChanged();
  return { ok: true };
}

/** Moves an active Way to primary (`order: 1`), shifting other active Ways cleanly. */
export function makePrimaryWay(wayId) {
  const active = activeWayIds();
  if (!active.includes(wayId)) return { ok: false, reason: 'not_active' };
  const ordered = [wayId, ...active.filter((id) => id !== wayId)];
  ordered.forEach((id, idx) => {
    const e = getWayEntry(id);
    if (e) e.order = idx + 1;
  });
  notifyWaysChanged();
  return { ok: true };
}

/**
 * Records Way deeds under the 3-Bucket law:
 * - `craft`: <= 50% of current rank span AND daily cap 30/day (`lastDeedDay`/`dayDeeds`)
 * - `field`: <= 60% of current rank span AND threat gate (`foeLevel >= max(1, playerLv - 5)`)
 * - `milestone`: uncapped!
 * Applies +10% Attuned harmony & +5% Dual-Calling Resonance multipliers.
 * Automatically ranks up when cumulative threshold + soft Lv/Skill gate are met.
 * @param {string} wayId
 * @param {{ bucket?: 'craft'|'field'|'milestone', amount: number, day?: number, entity?: any, foeLevel?: number|null, skipGate?: boolean }} opts
 */
export function recordWayDeed(wayId, opts) {
  const entry = getWayEntry(wayId);
  const def = wayDef(wayId);
  if (!entry || !def || !isWayActive(wayId)) {
    return { awarded: 0, totalDeeds: entry?.deeds ?? 0, rankedUp: false, newRank: entry?.rank ?? 0 };
  }

  const bucketName = opts?.bucket && Object.hasOwn(BUCKET_INDEX, opts.bucket) ? opts.bucket : 'field';
  const bIdx = BUCKET_INDEX[bucketName];
  const rawAmt = Math.max(0, Number(opts?.amount) || 0);
  if (!(rawAmt > 0)) {
    return { awarded: 0, totalDeeds: entry.deeds, rankedUp: false, newRank: entry.rank };
  }

  // Threat gate on field deeds (prevents rat-farming at high level)
  if (bucketName === 'field' && opts?.foeLevel != null && Number.isFinite(opts.foeLevel)) {
    const playerLv = Math.max(1, Number(opts?.entity?.level) || 1);
    const minThreat = Math.max(1, playerLv - 5);
    if (opts.foeLevel < minThreat) {
      return { awarded: 0, totalDeeds: entry.deeds, rankedUp: false, newRank: entry.rank };
    }
  }

  // Apply harmony (+10% Attuned) and Resonance (+5%) bonuses
  let mult = 1.0;
  if (harmonyTier(entry.harmony) === 'attuned') mult *= 1.10;
  const syn = activeSynergyDef();
  if (syn && syn.deedMult > 1) mult *= syn.deedMult;
  let grant = Math.max(1, Math.round(rawAmt * mult));

  // Enforce per-rank bucket caps while below Rank V
  const thresholds = rankThresholdsFor(opts?.entity ?? null);
  const gates = rankGatesFor(opts?.entity ?? null);
  if (entry.rank < 5) {
    const prevT = thresholds[entry.rank - 1];
    const nextT = thresholds[entry.rank];
    const span = Math.max(1, nextT - prevT);

    if (bucketName === 'craft') {
      const day = Number.isFinite(opts?.day) ? Math.trunc(/** @type {number} */ (opts.day)) : entry.lastDeedDay;
      if (day !== entry.lastDeedDay) {
        entry.lastDeedDay = day;
        entry.dayDeeds = 0;
      }
      const dailyRoom = Math.max(0, DEED_BUCKET_CAPS.dailyCraftMax - entry.dayDeeds);
      const bucketCap = Math.floor(span * DEED_BUCKET_CAPS.craft);
      const bucketRoom = Math.max(0, bucketCap - (entry.buckets[0] ?? 0));
      grant = Math.min(grant, dailyRoom, bucketRoom);
      entry.dayDeeds += grant;
    } else if (bucketName === 'field') {
      const bucketCap = Math.floor(span * DEED_BUCKET_CAPS.field);
      const bucketRoom = Math.max(0, bucketCap - (entry.buckets[1] ?? 0));
      grant = Math.min(grant, bucketRoom);
    }
    entry.buckets[bIdx] = (entry.buckets[bIdx] ?? 0) + grant;
  }

  entry.deeds += grant;

  // Auto-advance rank whenever cumulative threshold + soft gate (Lv OR primary skill) are met
  let rankedUp = false;
  while (entry.rank < 5 && entry.deeds >= thresholds[entry.rank]) {
    const gate = gates[entry.rank];
    const entity = opts?.entity ?? null;
    const gateOk =
      opts?.skipGate ||
      !entity ||
      (Number(entity.level) || 1) >= gate.level ||
      highestPrimarySkill(entity, def) >= gate.skill;
    if (!gateOk) break;
    entry.rank += 1;
    entry.buckets = [0, 0, 0];
    rankedUp = true;
    _logSink?.(
      t('ways.log.rankUp', '{way} deepens: {rank}.', {
        way: wayDisplayName(wayId),
        rank: wayRankTitle(wayId, entry.rank),
      }),
    );
  }

  if (rankedUp) {
    if (opts?.entity) computeEntityMods(opts.entity);
    _refreshSink?.(opts?.entity);
  }
  if (grant > 0 || rankedUp) notifyWaysChanged();

  return { awarded: grant, totalDeeds: entry.deeds, rankedUp, newRank: entry.rank };
}

/**
 * Picks or swaps the 1-of-2 Boon at `rank` for `wayId`.
 */
export function chooseWayBoon(wayId, rank, boonId, opts = {}) {
  const def = wayDef(wayId);
  const entry = getWayEntry(wayId);
  if (!def || !entry) return { ok: false, reason: 'not_sworn' };
  if (rank < 1 || rank > entry.rank) return { ok: false, reason: 'rank_locked' };
  const pair = def.boons[rank];
  if (!pair || !pair.some((b) => b.id === boonId)) return { ok: false, reason: 'invalid_boon' };

  const pairIds = new Set(pair.map((b) => b.id));
  entry.boons = entry.boons.filter((id) => !pairIds.has(id));
  entry.boons.push(boonId);

  if (opts.entity) computeEntityMods(opts.entity);
  _refreshSink?.(opts.entity);
  notifyWaysChanged();
  return { ok: true };
}

/**
 * Sets the single active mechanical synergy (`null` to clear, or any currently eligible synergy id).
 */
export function setActiveSynergy(synergyId, opts = {}) {
  const state = getWaysState();
  if (synergyId == null || synergyId === '') {
    state.activeSynergy = null;
    if (opts.entity) computeEntityMods(opts.entity);
    _refreshSink?.(opts.entity);
    notifyWaysChanged();
    return { ok: true };
  }
  const avail = availableSynergies();
  if (!avail.some((s) => s.id === synergyId)) {
    return { ok: false, reason: 'unavailable' };
  }
  state.activeSynergy = synergyId;
  if (!state.earnedSynergies.includes(synergyId)) {
    state.earnedSynergies.push(synergyId);
  }
  if (opts.entity) computeEntityMods(opts.entity);
  _refreshSink?.(opts.entity);
  notifyWaysChanged();
  return { ok: true };
}

/** Sets the chosen Character Sheet epithet (`null` to clear). */
export function setSelectedEpithet(epithetId) {
  const state = getWaysState();
  if (!epithetId) {
    state.epithet = null;
    notifyWaysChanged();
    return { ok: true };
  }
  const avail = availableEpithets();
  if (!avail.some((e) => e.id === epithetId)) return { ok: false, reason: 'unavailable' };
  state.epithet = epithetId;
  notifyWaysChanged();
  return { ok: true };
}

/**
 * Shifts Tenet Harmony (`-100..+100`).
 * Respects `waysTenetsMode()` ('off' = no shift) and Druid Vampire/Lich upper ceiling `<= 0`.
 */
export function shiftWayHarmony(wayId, delta, opts = {}) {
  const entry = getWayEntry(wayId);
  if (!entry) return { harmony: 0, tier: 'balanced' };
  if (waysTenetsMode() === 'off') {
    return { harmony: entry.harmony, tier: 'balanced' };
  }
  const scale = waysTenetsMode() === 'strict' ? 1.5 : 1.0;
  let next = Math.round(entry.harmony + (Number(delta) || 0) * scale);
  let hi = 100;
  if (wayId === 'druid' && isEntityVampireOrLich(opts.entity)) {
    hi = 0; // §2.5: Vampire/Lich Druids cap at Balanced (<= 0), never blocked from shapeshifting
  }
  next = Math.max(-100, Math.min(hi, next));
  entry.harmony = next;
  notifyWaysChanged();
  return { harmony: next, tier: harmonyTier(next) };
}

/** QA/Console helper: directly sets a Way's rank (1..5) and syncs deeds/mods. */
export function setWayRankDirect(wayId, rank, opts = {}) {
  const r = Math.max(1, Math.min(5, Math.trunc(Number(rank) || 1)));
  if (!getWayEntry(wayId)) {
    const res = swearWay(wayId, { entity: opts.entity, force: true });
    if (!res.ok) return res;
  }
  const entry = getWayEntry(wayId);
  if (!entry) return { ok: false, reason: 'not_sworn' };
  entry.rank = r;
  entry.deeds = Math.max(entry.deeds, rankThresholdsFor(opts.entity ?? null)[r - 1]);
  entry.buckets = [0, 0, 0];
  syncEarnedSynergies();
  if (opts.entity) computeEntityMods(opts.entity);
  _refreshSink?.(opts.entity);
  notifyWaysChanged();
  return { ok: true, rank: r };
}
