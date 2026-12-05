// @ts-check
// в•ђв•ђв•ђв•ђв•ђв•ђв•ђв•ђв•ђв•ђв•ђв•ђв•ђв•ђв•ђв•ђв•ђв•ђв•ђв•ђв•ђв•ђв•ђв•ђв•ђв•ђв•ђв•ђв•ђв•ђв•ђв•ђв•ђв•ђв•ђв•ђв•ђв•ђв•ђв•ђв•ђв•ђв•ђв•ђв•ђв•ђв•ђв•ђв•ђв•ђв•ђв•ђв•ђв•ђв•ђв•ђв•ђв•ђв•ђв•ђв•ђв•ђв•ђв•ђв•ђв•ђв•ђ
// ELDER SCROLLS RELICS вЂ” WAVE 1 DATA LEAF (Daggerfall Forever)
//
// Pure headless data & validation definitions for the 20 Wave-1 Zero-Risk
// Elder Scrolls artifacts. Imported by itemLaw.js (including headless
// server-account/src/judge.js) with zero DOM, scene, or UI dependencies.
// в•ђв•ђв•ђв•ђв•ђв•ђв•ђв•ђв•ђв•ђв•ђв•ђв•ђв•ђв•ђв•ђв•ђв•ђв•ђв•ђв•ђв•ђв•ђв•ђв•ђв•ђв•ђв•ђв•ђв•ђв•ђв•ђв•ђв•ђв•ђв•ђв•ђв•ђв•ђв•ђв•ђв•ђв•ђв•ђв•ђв•ђв•ђв•ђв•ђв•ђв•ђв•ђв•ђв•ђв•ђв•ђв•ђв•ђв•ђв•ђв•ђв•ђв•ђв•ђв•ђв•ђв•ђ

import { ENCHANTMENT_TYPES as T } from '../../formats/magicDef.js';
import { DYE_COLORS, DYE_TARGETS } from '../../characters/dyes.js';

export const ES_RELIC_TEMPLATES = Object.freeze([
  Object.freeze({
    index: 590,
    name: "King Orgnum's Coffer",
    baseWeight: 0,
    hitPoints: 1500,
    basePrice: 12000,
    rarity: 20,
    worldTextureArchive: 216,
    worldTextureRecord: 46,
    playerTextureArchive: 0,
    playerTextureRecord: 0,
    stackable: false,
  }),
  Object.freeze({
    index: 591,
    name: 'Bittercup',
    baseWeight: 1.0,
    hitPoints: 100,
    basePrice: 15000,
    rarity: 20,
    worldTextureArchive: 211,
    worldTextureRecord: 49,
    playerTextureArchive: 0,
    playerTextureRecord: 0,
    stackable: false,
  }),
  Object.freeze({
    index: 592,
    name: 'The White Phial',
    baseWeight: 0.5,
    hitPoints: 1500,
    basePrice: 18000,
    rarity: 20,
    worldTextureArchive: 205,
    worldTextureRecord: 11,
    playerTextureArchive: 0,
    playerTextureRecord: 0,
    stackable: false,
  }),
  Object.freeze({
    index: 593,
    name: 'Everflow Ewer',
    baseWeight: 1.0,
    hitPoints: 1500,
    basePrice: 10000,
    rarity: 20,
    worldTextureArchive: 205,
    worldTextureRecord: 43,
    playerTextureArchive: 0,
    playerTextureRecord: 0,
    stackable: false,
  }),
  Object.freeze({
    index: 594,
    name: 'Lamp of the Satakalaam',
    baseWeight: 1.25,
    hitPoints: 1500,
    basePrice: 12000,
    rarity: 20,
    worldTextureArchive: 200,
    worldTextureRecord: 10,
    playerTextureArchive: 0,
    playerTextureRecord: 0,
    stackable: false,
  }),
  Object.freeze({
    index: 595,
    name: 'Flask of Lillandril',
    baseWeight: 0.75,
    hitPoints: 1500,
    basePrice: 16000,
    rarity: 20,
    worldTextureArchive: 205,
    worldTextureRecord: 1,
    playerTextureArchive: 0,
    playerTextureRecord: 0,
    stackable: false,
  }),
  Object.freeze({
    index: 596,
    name: "Zenithar's Blessed Awl",
    baseWeight: 0.5,
    hitPoints: 1500,
    basePrice: 14000,
    rarity: 20,
    worldTextureArchive: 211,
    worldTextureRecord: 47,
    playerTextureArchive: 0,
    playerTextureRecord: 0,
    stackable: false,
  }),
  Object.freeze({
    index: 597,
    name: 'Coffer of Restoration',
    baseWeight: 1.5,
    hitPoints: 100,
    basePrice: 20000,
    rarity: 20,
    worldTextureArchive: 205,
    worldTextureRecord: 21,
    playerTextureArchive: 0,
    playerTextureRecord: 0,
    stackable: false,
  }),
  Object.freeze({
    index: 598,
    name: 'Folium Discognitum',
    baseWeight: 1.0,
    hitPoints: 100,
    basePrice: 18000,
    rarity: 20,
    worldTextureArchive: 209,
    worldTextureRecord: 4,
    playerTextureArchive: 0,
    playerTextureRecord: 0,
    stackable: false,
  }),
  Object.freeze({
    index: 599,
    name: 'Mysterium Xarxes',
    baseWeight: 1.5,
    hitPoints: 100,
    basePrice: 20000,
    rarity: 20,
    worldTextureArchive: 209,
    worldTextureRecord: 2,
    playerTextureArchive: 0,
    playerTextureRecord: 0,
    stackable: false,
  }),
  Object.freeze({
    index: 600,
    name: 'Totem of Claw and Fang',
    baseWeight: 0.5,
    hitPoints: 1500,
    basePrice: 16000,
    rarity: 20,
    worldTextureArchive: 254,
    worldTextureRecord: 42,
    playerTextureArchive: 0,
    playerTextureRecord: 0,
    stackable: false,
  }),
  Object.freeze({
    index: 700,
    name: 'Eye of Baan Dar',
    baseWeight: 0.25,
    hitPoints: 1500,
    basePrice: 16000,
    rarity: 20,
    worldTextureArchive: 254,
    worldTextureRecord: 50,
    playerTextureArchive: 0,
    playerTextureRecord: 0,
    stackable: false,
  }),
]);

export const ES_RELIC_TEMPLATE_IDS = Object.freeze(ES_RELIC_TEMPLATES.map((t) => t.index));

export const ES_RELIC_LAW_ROWS = Object.freeze(
  ES_RELIC_TEMPLATES.map((t) =>
    Object.freeze({
      index: t.index,
      name: t.name,
      baseWeight: t.baseWeight,
      hitPoints: t.hitPoints,
      basePrice: t.basePrice,
      rarity: t.rarity,
      stackable: false,
    }),
  ),
);

const M = DYE_COLORS;
const WA = DYE_TARGETS.WeaponsAndArmor;

/**
 * 20 Wave-1 Zero-Risk Elder Scrolls Artifacts.
 * Note: `item.artifact` is NEVER set so classic MAGIC.DEF (0..22), Apotheosis (13-artifact sacrifice),
 * and Diverse Weapons 1P classic overrides remain completely untouched.
 */
export const ES_RELIC_RECORDS = Object.freeze([
  // в”Ђв”Ђ 8 Utility Relics (590..597) в”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђ
  Object.freeze({
    id: 'king-orgnums-coffer',
    wave: 1,
    name: "King Orgnum's Coffer",
    category: 'utility',
    group: 'MiscItems',
    templateIndex: 590,
    material: 0,
    variant: 0,
    value: 12000,
    maxCondition: 1500,
    glowSet: null,
    daedric: false,
    enchantments: Object.freeze([]),
    art: Object.freeze({ srcArchive: 216, srcRecord: 46, tint: [255, 200, 60], strength: 0.45 }),
    loreKey: 'esrelic.king-orgnums-coffer.lore',
    loreFallback: 'A weightless chest of Pyandonea that yields gold once each day (up to 25,000g).',
    powerBriefKey: 'esrelic.king-orgnums-coffer.power',
    powerBriefFallback: 'Use (24h): Generates 100вЂ“400 gold coins.',
    sourceHint: 'Sea holds & sunken shipwrecks',
  }),
  Object.freeze({
    id: 'bittercup',
    wave: 1,
    name: 'Bittercup',
    category: 'utility',
    group: 'MiscItems',
    templateIndex: 591,
    material: 0,
    variant: 0,
    value: 15000,
    maxCondition: 100,
    glowSet: null,
    daedric: true,
    enchantments: Object.freeze([]),
    art: Object.freeze({ srcArchive: 211, srcRecord: 49, tint: [170, 120, 210], strength: 0.45 }),
    loreKey: 'esrelic.bittercup.lore',
    loreFallback: "Clavicus Vile's chalice. Raises your highest attribute by 20 and lowers your lowest by 20.",
    powerBriefKey: 'esrelic.bittercup.power',
    powerBriefFallback: 'Use (Once): +20 highest stat, -20 lowest stat.',
    sourceHint: 'Coven Reliquary & witch dens',
  }),
  Object.freeze({
    id: 'white-phial',
    wave: 1,
    name: 'The White Phial',
    category: 'utility',
    group: 'MiscItems',
    templateIndex: 592,
    material: 0,
    variant: 0,
    value: 18000,
    maxCondition: 1500,
    glowSet: null,
    daedric: false,
    enchantments: Object.freeze([]),
    art: Object.freeze({ srcArchive: 205, srcRecord: 11, tint: [235, 245, 255], strength: 0.75, bright: 1.35 }),
    loreKey: 'esrelic.white-phial.lore',
    loreFallback: 'An ancient snow-forged phial that refills every 24 hours with a chosen draught.',
    powerBriefKey: 'esrelic.white-phial.power',
    powerBriefFallback: 'Use (24h): Choose Full Heal, Full Magicka, +25% Damage, or +25% Magic Resist.',
    sourceHint: 'Laboratories & alchemist bosses',
  }),
  Object.freeze({
    id: 'everflow-ewer',
    wave: 1,
    name: 'Everflow Ewer',
    category: 'utility',
    group: 'MiscItems',
    templateIndex: 593,
    material: 0,
    variant: 0,
    value: 10000,
    maxCondition: 1500,
    glowSet: null,
    daedric: true,
    enchantments: Object.freeze([]),
    art: Object.freeze({ srcArchive: 205, srcRecord: 43, tint: [80, 210, 255], strength: 0.6 }),
    loreKey: 'esrelic.everflow-ewer.lore',
    loreFallback: 'An endless crystal pitcher that quenches all thirst and desert heat.',
    powerBriefKey: 'esrelic.everflow-ewer.power',
    powerBriefFallback: 'Use: Clears thirst & heat exposure, restores 20 Fatigue.',
    sourceHint: 'Coven Reliquary & sea holds',
  }),
  Object.freeze({
    id: 'lamp-of-satakalaam',
    wave: 1,
    name: 'Lamp of the Satakalaam',
    category: 'utility',
    group: 'MiscItems',
    templateIndex: 594,
    material: 0,
    variant: 0,
    value: 12000,
    maxCondition: 1500,
    glowSet: null,
    daedric: true,
    enchantments: Object.freeze([]),
    art: Object.freeze({ srcArchive: 200, srcRecord: 10, tint: [255, 195, 75], strength: 0.5 }),
    loreKey: 'esrelic.lamp-of-satakalaam.lore',
    loreFallback: 'A sacred Redguard lantern whose radiance cleanses afflictions and sharpens mystic sight.',
    powerBriefKey: 'esrelic.lamp-of-satakalaam.power',
    powerBriefFallback: 'Use (6h): Cures poison & disease, +15 Mysticism for 3h.',
    sourceHint: 'Coven Reliquary & Desecrated Temples',
  }),
  Object.freeze({
    id: 'flask-of-lillandril',
    wave: 1,
    name: 'Flask of Lillandril',
    category: 'utility',
    group: 'MiscItems',
    templateIndex: 595,
    material: 0,
    variant: 0,
    value: 16000,
    maxCondition: 1500,
    glowSet: null,
    daedric: false,
    enchantments: Object.freeze([]),
    art: Object.freeze({ srcArchive: 205, srcRecord: 1, tint: [110, 165, 255], strength: 0.75 }),
    loreKey: 'esrelic.flask-of-lillandril.lore',
    loreFallback: 'An elven flask that drinks hostile spells out of the air.',
    powerBriefKey: 'esrelic.flask-of-lillandril.power',
    powerBriefFallback: 'Pack: +10% Spell Absorption. Use (12h): +40% Absorption & +30% Magic Resist (20m).',
    sourceHint: 'Sea holds & mage laboratories',
  }),
  Object.freeze({
    id: 'zenithars-blessed-awl',
    wave: 1,
    name: "Zenithar's Blessed Awl",
    category: 'utility',
    group: 'MiscItems',
    templateIndex: 596,
    material: 0,
    variant: 0,
    value: 14000,
    maxCondition: 1500,
    glowSet: null,
    daedric: false,
    enchantments: Object.freeze([]),
    art: Object.freeze({ srcArchive: 211, srcRecord: 47, tint: [245, 195, 70], strength: 0.5 }),
    loreKey: 'esrelic.zenithars-blessed-awl.lore',
    loreFallback: 'A golden craftsman tool that mends even enchanted relics and favors honest trade.',
    powerBriefKey: 'esrelic.zenithars-blessed-awl.power',
    powerBriefFallback: 'Pack: +10 Mercantile. Use (24h): Repairs any item (incl. artifacts) by 50%.',
    sourceHint: 'Laboratories, mines & mini-dungeons',
  }),
  Object.freeze({
    id: 'coffer-of-restoration',
    wave: 1,
    name: 'Coffer of Restoration',
    category: 'utility',
    group: 'MiscItems',
    templateIndex: 597,
    material: 0,
    variant: 0,
    value: 20000,
    maxCondition: 100,
    glowSet: null,
    daedric: true,
    enchantments: Object.freeze([]),
    art: Object.freeze({ srcArchive: 205, srcRecord: 21, tint: [110, 220, 175], strength: 0.55 }),
    loreKey: 'esrelic.coffer-of-restoration.lore',
    loreFallback: 'A Battlespire reliquary box that restores one damaged item to pristine condition.',
    powerBriefKey: 'esrelic.coffer-of-restoration.power',
    powerBriefFallback: 'Use (Once): Fully repairs any chosen item to 100%.',
    sourceHint: 'Coven Reliquary & Oblivion Gates',
  }),

  // в”Ђв”Ђ 12 Iconic Equipment Relics в”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђ
  Object.freeze({
    id: 'goldbrand',
    wave: 1,
    name: 'Goldbrand',
    category: 'weapon',
    group: 'Weapons',
    templateIndex: 121, // Katana
    material: 4, // Dwarven
    variant: 0,
    value: 45000,
    maxCondition: 1500,
    glowSet: 'fire3',
    daedric: true,
    enchantments: Object.freeze([{ type: T.CastWhenStrikes, param: 7 }]), // Wizard's Fire
    art: Object.freeze({ srcArchive: 207, srcRecord: 15, tint: [255, 195, 45], strength: 0.75, bright: 1.25 }),
    loreKey: 'esrelic.goldbrand.lore',
    loreFallback: 'A golden dragon-forged katana favored by Boethiah.',
    powerBriefKey: 'esrelic.goldbrand.power',
    powerBriefFallback: "Strikes: Wizard's Fire + 15% bonus weapon damage.",
    sourceHint: 'Coven Reliquary & volcanic/dragon lairs (Lv 14+)',
  }),
  Object.freeze({
    id: 'dawnbreaker',
    wave: 1,
    name: 'Dawnbreaker',
    category: 'weapon',
    group: 'Weapons',
    templateIndex: 120, // Longsword
    material: 3, // Elven
    variant: 0,
    value: 45000,
    maxCondition: 1500,
    glowSet: 'brand2',
    daedric: true,
    enchantments: Object.freeze([
      { type: T.PotentVs, param: 0 }, // Undead
      { type: T.CastWhenStrikes, param: 7 }, // Wizard's Fire
    ]),
    art: Object.freeze({ srcArchive: 234, srcRecord: 12, dye: M.Elven, dyeTarget: WA, tint: [255, 225, 120], strength: 0.65, bright: 1.2 }),
    loreKey: 'esrelic.dawnbreaker.lore',
    loreFallback: "Meridia's radiant blade, bane of the undead.",
    powerBriefKey: 'esrelic.dawnbreaker.power',
    powerBriefFallback: "Potent vs Undead, Wizard's Fire; undead kills restore 12 HP & 15 Fatigue.",
    sourceHint: 'Coven Reliquary, Undead Hordes & Desecrated Temples (Lv 14+)',
  }),
  Object.freeze({
    id: 'umbra',
    wave: 1,
    name: 'Umbra',
    category: 'weapon',
    group: 'Weapons',
    templateIndex: 120, // Longsword
    material: 7, // Ebony
    variant: 0,
    value: 42000,
    maxCondition: 1500,
    glowSet: 'edge2',
    daedric: true,
    enchantments: Object.freeze([{ type: T.CastWhenStrikes, param: 52 }]), // Vampiric Touch
    art: Object.freeze({ srcArchive: 234, srcRecord: 12, dye: M.Ebony, dyeTarget: WA, tint: [155, 75, 220], strength: 0.6 }),
    loreKey: 'esrelic.umbra.lore',
    loreFallback: 'A sentient ebony blade that hungers for souls and battle.',
    powerBriefKey: 'esrelic.umbra.power',
    powerBriefFallback: '+15% Damage, Vampiric Touch; melee kills trap souls & heal 15 HP.',
    sourceHint: 'Coven Reliquary & dungeon bosses (Lv 14+)',
  }),
  Object.freeze({
    id: 'dragonsword-of-lainlyn',
    wave: 1,
    name: 'Dragonsword of Lainlyn',
    category: 'weapon',
    group: 'Weapons',
    templateIndex: 120, // Longsword
    material: 7, // Ebony
    variant: 0,
    value: 38000,
    maxCondition: 1500,
    glowSet: 'fire3',
    daedric: false,
    enchantments: Object.freeze([
      { type: T.CastWhenStrikes, param: 7 }, // Wizard's Fire
      { type: T.CastWhenStrikes, param: 67 }, // Energy Leech
      { type: T.CastWhenUsed, param: 14 }, // Fireball
    ]),
    art: Object.freeze({ srcArchive: 234, srcRecord: 12, dye: M.Ebony, dyeTarget: WA, tint: [240, 110, 40], strength: 0.6 }),
    loreKey: 'esrelic.dragonsword-of-lainlyn.lore',
    loreFallback: 'Heirloom blade of Baron Lainlyn of Hammerfell, breathing dragonfire.',
    powerBriefKey: 'esrelic.dragonsword-of-lainlyn.power',
    powerBriefFallback: "Strikes: Wizard's Fire & Energy Leech. Use: Fireball.",
    sourceHint: 'Human Strongholds & Ruined Castles (Lv 12+)',
  }),
  Object.freeze({
    id: 'ice-blade-of-the-monarch',
    wave: 1,
    name: 'Ice Blade of the Monarch',
    category: 'weapon',
    group: 'Weapons',
    templateIndex: 122, // Claymore
    material: 5, // Mithril
    variant: 0,
    value: 44000,
    maxCondition: 1500,
    glowSet: 'frost3',
    daedric: false,
    enchantments: Object.freeze([{ type: T.CastWhenStrikes, param: 16 }]), // Ice Bolt
    art: Object.freeze({ srcArchive: 234, srcRecord: 4, dye: M.Mithril, dyeTarget: WA, tint: [135, 225, 255], strength: 0.75, bright: 1.15 }),
    loreKey: 'esrelic.ice-blade-of-the-monarch.lore',
    loreFallback: 'A glacial greatsword housing the frozen fury of Archmage Almion Celmo.',
    powerBriefKey: 'esrelic.ice-blade-of-the-monarch.power',
    powerBriefFallback: 'Strikes: Ice Bolt. Held: +35% Frost Resist.',
    sourceHint: 'Dragons Dens & Ruined Castles (Lv 14+)',
  }),
  Object.freeze({
    id: 'bow-of-shadows',
    wave: 1,
    name: 'Bow of Shadows',
    category: 'weapon',
    group: 'Weapons',
    templateIndex: 130, // Long Bow
    material: 7, // Ebony
    variant: 0,
    value: 36000,
    maxCondition: 1500,
    glowSet: null,
    daedric: true,
    enchantments: Object.freeze([
      { type: T.CastWhenUsed, param: 6 }, // Invisibility
      { type: T.CastWhenHeld, param: 86 }, // Feet of Notorgo
    ]),
    art: Object.freeze({ srcArchive: 234, srcRecord: 16, dye: M.Ebony, dyeTarget: WA, tint: [125, 95, 195], strength: 0.65, bright: 1.15 }),
    loreKey: 'esrelic.bow-of-shadows.lore',
    loreFallback: 'Blessed by Nocturnal to grant unseen ambush and swiftness.',
    powerBriefKey: 'esrelic.bow-of-shadows.power',
    powerBriefFallback: 'Use: Invisibility. Held: Feet of Notorgo. +25% ambush damage.',
    sourceHint: 'Coven Reliquary, Prisons & Natural Caves (Lv 10+)',
  }),
  Object.freeze({
    id: 'staff-of-hasedoki',
    wave: 1,
    name: 'Staff of Hasedoki',
    category: 'weapon',
    group: 'Weapons',
    templateIndex: 115, // Staff
    material: 4, // Dwarven
    variant: 0,
    value: 38000,
    maxCondition: 1500,
    glowSet: 'arcane2',
    daedric: false,
    enchantments: Object.freeze([
      { type: T.CastWhenHeld, param: 39 }, // Spell Resistance
      { type: T.CastWhenUsed, param: 17 }, // Shield
    ]),
    art: Object.freeze({ srcArchive: 234, srcRecord: 21, dye: M.Dwarven, dyeTarget: WA, tint: [115, 195, 255], strength: 0.6, bright: 1.15 }),
    loreKey: 'esrelic.staff-of-hasedoki.lore',
    loreFallback: 'Carries the soul of a wandering wizard seeking a worthy rival.',
    powerBriefKey: 'esrelic.staff-of-hasedoki.power',
    powerBriefFallback: 'Held: +35% Magic Resist & Spell Resistance. Use: Shield.',
    sourceHint: 'Laboratories & Witches Covens (Lv 12+)',
  }),
  Object.freeze({
    id: 'eleidons-ward',
    wave: 1,
    name: "Eleidon's Ward",
    category: 'armor',
    group: 'Armor',
    templateIndex: 112, // Tower Shield
    material: 0x0205, // Mithril plate
    variant: 0,
    value: 42000,
    maxCondition: 1500,
    glowSet: null,
    daedric: false,
    enchantments: Object.freeze([
      { type: T.StrengthensArmor, param: -1 },
      { type: T.CastWhenUsed, param: 64 }, // Heal
    ]),
    art: Object.freeze({ srcArchive: 245, srcRecord: 36, dye: M.Mithril, dyeTarget: WA, tint: [115, 200, 255], strength: 0.55 }),
    loreKey: 'esrelic.eleidons-ward.lore',
    loreFallback: 'Sacred High Rock shield of Saint Eleidon, mending wounds in battle.',
    powerBriefKey: 'esrelic.eleidons-ward.power',
    powerBriefFallback: 'Held: +3 Armor across all slots & Strengthens Armor. Use: Heal.',
    sourceHint: 'Ruined Castles & Human Strongholds (Lv 12+)',
  }),
  Object.freeze({
    id: 'dragonbone-cuirass',
    wave: 1,
    name: 'Dragonbone Cuirass',
    category: 'armor',
    group: 'Armor',
    templateIndex: 102, // Cuirass
    material: 0x0203, // Elven plate
    variant: 1,
    value: 50000,
    maxCondition: 1500,
    glowSet: null,
    daedric: false,
    enchantments: Object.freeze([{ type: T.StrengthensArmor, param: -1 }]),
    art: Object.freeze({ srcArchive: 245, srcRecord: 4, dye: M.Elven, dyeTarget: WA, tint: [235, 215, 175], strength: 0.65, bright: 1.15 }),
    loreKey: 'esrelic.dragonbone-cuirass.lore',
    loreFallback: 'Forged by Zurin Arctus from dragon bone, granting total immunity to fire.',
    powerBriefKey: 'esrelic.dragonbone-cuirass.power',
    powerBriefFallback: 'Held: +100% Fire Resistance & Strengthens Armor.',
    sourceHint: 'Dragons Dens & Volcanic Caves (Lv 14+)',
  }),
  Object.freeze({
    id: 'saviors-hide',
    wave: 1,
    name: "Savior's Hide",
    category: 'armor',
    group: 'Armor',
    templateIndex: 102, // Cuirass
    material: 0x0000, // Leather
    variant: 0,
    value: 35000,
    maxCondition: 1500,
    glowSet: null,
    daedric: true,
    enchantments: Object.freeze([{ type: T.CastWhenHeld, param: 26 }]), // Resist Poison
    art: Object.freeze({ srcArchive: 245, srcRecord: 3, tint: [155, 125, 95], strength: 0.45 }),
    loreKey: 'esrelic.saviors-hide.lore',
    loreFallback: "Woven from the hide of Hircine's quarry, turning aside magic and venom.",
    powerBriefKey: 'esrelic.saviors-hide.power',
    powerBriefFallback: 'Held: +40% Magic Resist, +50% Poison Resist, +15 Warmth.',
    sourceHint: 'Coven Reliquary & Natural Caves (Lv 10+)',
  }),
  Object.freeze({
    id: 'boots-of-blinding-speed',
    wave: 1,
    name: 'Boots of Blinding Speed',
    category: 'armor',
    group: 'Armor',
    templateIndex: 108, // Boots
    material: 0x0000, // Leather
    variant: 0,
    value: 28000,
    maxCondition: 1500,
    glowSet: null,
    daedric: false,
    enchantments: Object.freeze([]),
    art: Object.freeze({ srcArchive: 239, srcRecord: 12, tint: [255, 215, 95], strength: 0.55 }),
    loreKey: 'esrelic.boots-of-blinding-speed.lore',
    loreFallback: 'Grants blinding swiftness; only 100% Magic Resistance wards off the combat glare.',
    powerBriefKey: 'esrelic.boots-of-blinding-speed.power',
    powerBriefFallback: 'Held: +100 Speed (overcap), -20% weapon blow unless 100% Magic Resist.',
    sourceHint: 'Wilderness dungeons & mini-dungeons (Lv 10+)',
  }),
  Object.freeze({
    id: 'ring-of-phynaster',
    wave: 1,
    name: 'Ring of Phynaster',
    category: 'jewellery',
    group: 'Jewellery',
    templateIndex: 135, // Ring
    material: 5, // Mithril
    variant: 0,
    value: 34000,
    maxCondition: 1500,
    glowSet: null,
    daedric: false,
    enchantments: Object.freeze([]),
    art: Object.freeze({ srcArchive: 432, srcRecord: 26, tint: [125, 225, 215], strength: 0.55 }),
    loreKey: 'esrelic.ring-of-phynaster.lore',
    loreFallback: 'Elven hero-god ring shielding the bearer from magic, poison, and shock.',
    powerBriefKey: 'esrelic.ring-of-phynaster.power',
    powerBriefFallback: 'Held: +25% Magic Resist, +25% Poison Resist, +25% Shock Resist.',
    sourceHint: 'Elven Covens & Laboratories (Lv 10+)',
  }),

  // в•ђв•ђв•ђв•ђв•ђв•ђв•ђв•ђв•ђв•ђв•ђв•ђв•ђв•ђв•ђв•ђв•ђв•ђв•ђв•ђв•ђв•ђв•ђв•ђв•ђв•ђв•ђв•ђв•ђв•ђв•ђв•ђв•ђв•ђв•ђв•ђв•ђв•ђв•ђв•ђв•ђв•ђв•ђв•ђв•ђв•ђв•ђв•ђв•ђв•ђв•ђв•ђв•ђв•ђв•ђв•ђв•ђв•ђв•ђв•ђв•ђв•ђв•ђв•ђв•ђ
  // WAVE 2 вЂ” 20 ZERO-RISK RELICS
  // в•ђв•ђв•ђв•ђв•ђв•ђв•ђв•ђв•ђв•ђв•ђв•ђв•ђв•ђв•ђв•ђв•ђв•ђв•ђв•ђв•ђв•ђв•ђв•ђв•ђв•ђв•ђв•ђв•ђв•ђв•ђв•ђв•ђв•ђв•ђв•ђв•ђв•ђв•ђв•ђв•ђв•ђв•ђв•ђв•ђв•ђв•ђв•ђв•ђв•ђв•ђв•ђв•ђв•ђв•ђв•ђв•ђв•ђв•ђв•ђв•ђв•ђв•ђв•ђв•ђ
  // в”Ђв”Ђ 4 Utility Relics (598, 599, 600, 700) в”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђ
  Object.freeze({
    id: 'folium-discognitum',
    wave: 2,
    name: 'Folium Discognitum',
    category: 'utility',
    group: 'MiscItems',
    templateIndex: 598,
    material: 0,
    variant: 0,
    value: 18000,
    maxCondition: 100,
    glowSet: null,
    daedric: true,
    enchantments: Object.freeze([]),
    art: Object.freeze({ srcArchive: 209, srcRecord: 4, tint: [180, 90, 220], strength: 0.65 }),
    loreKey: 'esrelic.folium-discognitum.lore',
    loreFallback: 'A forbidden Hermaeus Mora folio inscribed with secrets of mind and presence.',
    powerBriefKey: 'esrelic.folium-discognitum.power',
    powerBriefFallback: 'Use (Once): Permanently grants +3 Intelligence, +3 Willpower, and +3 Personality.',
    sourceHint: 'Coven Reliquary & mage laboratories (Lv 10+)',
  }),
  Object.freeze({
    id: 'mysterium-xarxes',
    wave: 2,
    name: 'Mysterium Xarxes',
    category: 'utility',
    group: 'MiscItems',
    templateIndex: 599,
    material: 0,
    variant: 0,
    value: 20000,
    maxCondition: 100,
    glowSet: null,
    daedric: true,
    enchantments: Object.freeze([]),
    art: Object.freeze({ srcArchive: 209, srcRecord: 2, tint: [210, 45, 35], strength: 0.7 }),
    loreKey: 'esrelic.mysterium-xarxes.lore',
    loreFallback: "Mehrunes Dagon's blazing grimoire that scorches the unwary reader.",
    powerBriefKey: 'esrelic.mysterium-xarxes.power',
    powerBriefFallback: 'Use (Once): Permanently grants +8 Destruction (30% chance of 80 fire backlash).',
    sourceHint: 'Coven Reliquary & mage laboratories (Lv 12+)',
  }),
  Object.freeze({
    id: 'totem-of-claw-and-fang',
    wave: 2,
    name: 'Totem of Claw and Fang',
    category: 'utility',
    group: 'MiscItems',
    templateIndex: 600,
    material: 0,
    variant: 0,
    value: 16000,
    maxCondition: 1500,
    glowSet: null,
    daedric: true,
    enchantments: Object.freeze([]),
    art: Object.freeze({ srcArchive: 254, srcRecord: 42, tint: [220, 130, 95], strength: 0.55 }),
    loreKey: 'esrelic.totem-of-claw-and-fang.lore',
    loreFallback: "Hircine's curved fang totem that awakens primal fury in pack and beast alike.",
    powerBriefKey: 'esrelic.totem-of-claw-and-fang.power',
    powerBriefFallback: 'Pack: +10 Critical Strike; in beast form +25% melee damage & +15 Speed.',
    sourceHint: 'Coven Reliquary & Natural Caves (Lv 10+)',
  }),
  Object.freeze({
    id: 'eye-of-baan-dar',
    wave: 2,
    name: 'Eye of Baan Dar',
    category: 'utility',
    group: 'MiscItems',
    templateIndex: 700,
    material: 0,
    variant: 0,
    value: 16000,
    maxCondition: 1500,
    glowSet: null,
    daedric: true,
    enchantments: Object.freeze([]),
    art: Object.freeze({ srcArchive: 254, srcRecord: 50, tint: [255, 175, 45], strength: 0.6 }),
    loreKey: 'esrelic.eye-of-baan-dar.lore',
    loreFallback: 'A golden Khajiiti trickster charm prized by master thieves and scouts.',
    powerBriefKey: 'esrelic.eye-of-baan-dar.power',
    powerBriefFallback: 'Pack: +15 Pickpocket & +15 Stealth. Use (6h): +30 Stealth & +25% ambush damage (20m).',
    sourceHint: 'Coven Reliquary, Prisons & Natural Caves (Lv 10+)',
  }),

  // в”Ђв”Ђ 5 One-Handed Weapons в”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђ
  Object.freeze({
    id: 'scourge',
    wave: 2,
    name: 'Scourge',
    category: 'weapon',
    group: 'Weapons',
    templateIndex: 124, // Mace
    material: 9, // Daedric
    variant: 0,
    value: 46000,
    maxCondition: 1500,
    glowSet: 'gilded2',
    daedric: true,
    enchantments: Object.freeze([
      { type: T.PotentVs, param: 1 }, // Daedra
      { type: T.CastWhenStrikes, param: 54 }, // Magicka Leech
    ]),
    art: Object.freeze({ srcArchive: 207, srcRecord: 6, tint: [195, 55, 45], strength: 0.65, bright: 1.2 }),
    loreKey: 'esrelic.scourge.lore',
    loreFallback: "Malacath's spiked mace forged to banish lesser Daedra back to Oblivion.",
    powerBriefKey: 'esrelic.scourge.power',
    powerBriefFallback: 'Potent vs Daedra, Magicka Leech; +25% weapon blow damage against Daedra.',
    sourceHint: 'Coven Reliquary, Volcanic Caves & Orc Strongholds (Lv 14+)',
  }),
  Object.freeze({
    id: 'fang-of-haynekhtnamet',
    wave: 2,
    name: 'Fang of Haynekhtnamet',
    category: 'weapon',
    group: 'Weapons',
    templateIndex: 113, // Dagger
    material: 2, // Silver
    variant: 0,
    value: 34000,
    maxCondition: 1500,
    glowSet: 'shock3',
    daedric: false,
    enchantments: Object.freeze([
      { type: T.EnhancesSkill, param: 28 }, // ShortBlade
      { type: T.CastWhenStrikes, param: 54 }, // Magicka Leech
    ]),
    art: Object.freeze({ srcArchive: 207, srcRecord: 5, tint: [95, 215, 255], strength: 0.7, bright: 1.2 }),
    loreKey: 'esrelic.fang-of-haynekhtnamet.lore',
    loreFallback: 'A razor-sharp wamasu fang crackling with Black Marsh lightning.',
    powerBriefKey: 'esrelic.fang-of-haynekhtnamet.power',
    powerBriefFallback: '+20% shock-infused strike damage, Short Blade +15, and Magicka Leech.',
    sourceHint: 'Natural Caves & Prisons (Lv 10+)',
  }),
  Object.freeze({
    id: 'soul-sword',
    wave: 2,
    name: 'Soul Sword',
    category: 'weapon',
    group: 'Weapons',
    templateIndex: 119, // Saber
    material: 5, // Mithril
    variant: 0,
    value: 40000,
    maxCondition: 1500,
    glowSet: 'arcane2',
    daedric: false,
    enchantments: Object.freeze([{ type: T.PotentVs, param: 0 }]), // Undead
    art: Object.freeze({ srcArchive: 234, srcRecord: 17, dye: M.Mithril, dyeTarget: WA, tint: [120, 235, 255], strength: 0.65 }),
    loreKey: 'esrelic.soul-sword.lore',
    loreFallback: 'The spirit-forged Redguard blade of Prince AвЂ™Tor, cutting cleanly through armor.',
    powerBriefKey: 'esrelic.soul-sword.power',
    powerBriefFallback: 'Potent vs Undead; +20% strike damage (+30% vs Undead).',
    sourceHint: 'Sea holds & Human Strongholds (Lv 12+)',
  }),
  Object.freeze({
    id: 'skull-crusher',
    wave: 2,
    name: 'Skull Crusher',
    category: 'weapon',
    group: 'Weapons',
    templateIndex: 124, // Mace
    material: 4, // Dwarven
    variant: 0,
    value: 38000,
    maxCondition: 1500,
    glowSet: null,
    daedric: false,
    enchantments: Object.freeze([
      { type: T.FeatherWeight, param: -1 },
      { type: T.EnhancesSkill, param: 32 }, // BluntWeapon
    ]),
    art: Object.freeze({ srcArchive: 234, srcRecord: 14, dye: M.Dwarven, dyeTarget: WA, tint: [230, 190, 95], strength: 0.55 }),
    loreKey: 'esrelic.skull-crusher.lore',
    loreFallback: 'A featherlight dwarven war-mace of impossible heft at the moment of impact.',
    powerBriefKey: 'esrelic.skull-crusher.power',
    powerBriefFallback: 'Featherweight, Blunt Weapon +15, and +20% weapon damage.',
    sourceHint: 'Mines, Volcanic Caves & Laboratories (Lv 12+)',
  }),
  Object.freeze({
    id: 'blade-of-woe',
    wave: 2,
    name: 'Blade of Woe',
    category: 'weapon',
    group: 'Weapons',
    templateIndex: 113, // Dagger
    material: 7, // Ebony
    variant: 0,
    value: 39000,
    maxCondition: 1500,
    glowSet: 'gilded2',
    daedric: true,
    enchantments: Object.freeze([{ type: T.VampiricEffect, param: 1 }]), // when strikes
    art: Object.freeze({ srcArchive: 207, srcRecord: 5, tint: [185, 35, 65], strength: 0.7, bright: 1.15 }),
    loreKey: 'esrelic.blade-of-woe.lore',
    loreFallback: 'An ebony assassin dagger whispered of in the Night MotherвЂ™s oldest tenets.',
    powerBriefKey: 'esrelic.blade-of-woe.power',
    powerBriefFallback: 'Vampiric strikes and +35% ambush / backstab damage.',
    sourceHint: 'Coven Reliquary & Prisons (Lv 12+)',
  }),

  // в”Ђв”Ђ 2 Two-Handed Weapons в”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђ
  Object.freeze({
    id: 'daedric-crescent',
    wave: 2,
    name: 'Daedric Crescent',
    category: 'weapon',
    group: 'Weapons',
    templateIndex: 123, // Dai-katana
    material: 9, // Daedric
    variant: 0,
    value: 52000,
    maxCondition: 1500,
    glowSet: 'brand2',
    daedric: true,
    enchantments: Object.freeze([
      { type: T.CastWhenStrikes, param: 50 }, // Paralysis
      { type: T.PotentVs, param: 1 }, // Daedra
    ]),
    art: Object.freeze({ srcArchive: 234, srcRecord: 7, dye: M.Daedric, dyeTarget: WA, tint: [220, 45, 45], strength: 0.65 }),
    loreKey: 'esrelic.daedric-crescent.lore',
    loreFallback: 'A crescent-curved Oblivion blade forged for the Imperial Battlespire.',
    powerBriefKey: 'esrelic.daedric-crescent.power',
    powerBriefFallback: '+15% Damage, Potent vs Daedra, and Paralysis on strike.',
    sourceHint: 'Coven Reliquary & Volcanic Caves (Lv 14+)',
  }),
  Object.freeze({
    id: 'magebane',
    wave: 2,
    name: 'Magebane',
    category: 'weapon',
    group: 'Weapons',
    templateIndex: 122, // Claymore
    material: 3, // Elven
    variant: 0,
    value: 44000,
    maxCondition: 1500,
    glowSet: 'arcane2',
    daedric: true,
    enchantments: Object.freeze([
      { type: T.CastWhenStrikes, param: 54 }, // Magicka Leech
      { type: T.CastWhenUsed, param: 23 }, // Silence
    ]),
    art: Object.freeze({ srcArchive: 234, srcRecord: 4, dye: M.Elven, dyeTarget: WA, tint: [95, 215, 175], strength: 0.6 }),
    loreKey: 'esrelic.magebane.lore',
    loreFallback: 'An elven greatsword tempered to drink magicka and quiet enemy sorcerers.',
    powerBriefKey: 'esrelic.magebane.power',
    powerBriefFallback: 'Held: +15% Magic Resist. Strikes: Magicka Leech. Use: Silence.',
    sourceHint: 'Coven Reliquary & mage laboratories (Lv 14+)',
  }),

  // в”Ђв”Ђ 2 Shields в”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђ
  Object.freeze({
    id: 'escutcheon-of-chorrol',
    wave: 2,
    name: 'Escutcheon of Chorrol',
    category: 'armor',
    group: 'Armor',
    templateIndex: 111, // Kite Shield
    material: 0x0201, // Steel plate
    variant: 0,
    value: 40000,
    maxCondition: 1500,
    glowSet: null,
    daedric: false,
    enchantments: Object.freeze([{ type: T.StrengthensArmor, param: -1 }]),
    art: Object.freeze({ srcArchive: 245, srcRecord: 35, dye: M.Steel, dyeTarget: WA, tint: [235, 190, 85], strength: 0.55 }),
    loreKey: 'esrelic.escutcheon-of-chorrol.lore',
    loreFallback: 'The gilded oak-and-steel heraldic shield of House Chorrol.',
    powerBriefKey: 'esrelic.escutcheon-of-chorrol.power',
    powerBriefFallback: 'Held: +10 Endurance, +2 Armor across all slots, and -15% incoming damage.',
    sourceHint: 'Human Strongholds & Ruined Castles (Lv 14+)',
  }),
  Object.freeze({
    id: 'shield-of-the-crusader',
    wave: 2,
    name: 'Shield of the Crusader',
    category: 'armor',
    group: 'Armor',
    templateIndex: 111, // Kite Shield
    material: 0x0202, // Silver plate
    variant: 0,
    value: 41000,
    maxCondition: 1500,
    glowSet: null,
    daedric: false,
    enchantments: Object.freeze([{ type: T.CastWhenHeld, param: 46 }]), // Spell Reflection
    art: Object.freeze({ srcArchive: 245, srcRecord: 35, dye: M.Silver, dyeTarget: WA, tint: [245, 220, 145], strength: 0.55 }),
    loreKey: 'esrelic.shield-of-the-crusader.lore',
    loreFallback: 'Pelinal WhitestrakeвЂ™s sacred silver kite shield, turning hostile sorcery aside.',
    powerBriefKey: 'esrelic.shield-of-the-crusader.power',
    powerBriefFallback: 'Held: +10 Restoration, +15% Magic Resist, +2 Armor, and Spell Reflection.',
    sourceHint: 'Desecrated Temples & Crypts (Lv 12+)',
  }),

  // в”Ђв”Ђ 3 Armor в”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђ
  Object.freeze({
    id: 'helm-of-oreyn-bearclaw',
    wave: 2,
    name: 'Helm of Oreyn Bearclaw',
    category: 'armor',
    group: 'Armor',
    templateIndex: 107, // Helm
    material: 0x0203, // Elven plate
    variant: 0,
    value: 46000,
    maxCondition: 1500,
    glowSet: null,
    daedric: true,
    enchantments: Object.freeze([{ type: T.StrengthensArmor, param: -1 }]),
    art: Object.freeze({ srcArchive: 245, srcRecord: 32, dye: M.Elven, dyeTarget: WA, tint: [215, 165, 95], strength: 0.55 }),
    loreKey: 'esrelic.helm-of-oreyn-bearclaw.lore',
    loreFallback: 'The horned trophy helm of the legendary Bosmer chieftain Oreyn Bearclaw.',
    powerBriefKey: 'esrelic.helm-of-oreyn-bearclaw.power',
    powerBriefFallback: 'Held: +20 Agility & +20 Endurance (overcap) and Strengthens Armor.',
    sourceHint: 'Coven Reliquary, Orc & Giant Strongholds (Lv 14+)',
  }),
  Object.freeze({
    id: 'fists-of-randagulf',
    wave: 2,
    name: 'Fists of Randagulf',
    category: 'armor',
    group: 'Armor',
    templateIndex: 103, // Gauntlets
    material: 0x0207, // Ebony plate
    variant: 0,
    value: 46000,
    maxCondition: 1500,
    glowSet: null,
    daedric: false,
    enchantments: Object.freeze([{ type: T.StrengthensArmor, param: -1 }]),
    art: Object.freeze({ srcArchive: 245, srcRecord: 9, dye: M.Ebony, dyeTarget: WA, tint: [130, 175, 235], strength: 0.55 }),
    loreKey: 'esrelic.fists-of-randagulf.lore',
    loreFallback: 'Ebony gauntlets of SkyrimвЂ™s greatest champion, lending crushing might.',
    powerBriefKey: 'esrelic.fists-of-randagulf.power',
    powerBriefFallback: 'Held: +20 Strength, +20 Agility (overcap), and +15 Hand-to-Hand.',
    sourceHint: 'Barbarian & Orc Strongholds, Ruined Castles (Lv 14+)',
  }),
  Object.freeze({
    id: 'boots-of-the-apostle',
    wave: 2,
    name: 'Boots of the Apostle',
    category: 'armor',
    group: 'Armor',
    templateIndex: 108, // Boots
    material: 0x0205, // Mithril plate
    variant: 0,
    value: 36000,
    maxCondition: 1500,
    glowSet: null,
    daedric: false,
    enchantments: Object.freeze([{ type: T.CastWhenUsed, param: 4 }]), // Levitate
    art: Object.freeze({ srcArchive: 245, srcRecord: 2, dye: M.Mithril, dyeTarget: WA, tint: [160, 225, 255], strength: 0.6 }),
    loreKey: 'esrelic.boots-of-the-apostle.lore',
    loreFallback: 'Mithril greave-boots blessed to bear the wearer aloft above mortal perils.',
    powerBriefKey: 'esrelic.boots-of-the-apostle.power',
    powerBriefFallback: 'Use: Levitate. Held: +10 Agility and -50% fall damage.',
    sourceHint: 'Desecrated Temples & Crypts (Lv 10+)',
  }),

  // в”Ђв”Ђ 4 Jewellery в”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђ
  Object.freeze({
    id: 'mentors-ring',
    wave: 2,
    name: "Mentor's Ring",
    category: 'jewellery',
    group: 'Jewellery',
    templateIndex: 135, // Ring
    material: 5, // Mithril
    variant: 0,
    value: 32000,
    maxCondition: 1500,
    glowSet: null,
    daedric: false,
    enchantments: Object.freeze([]),
    art: Object.freeze({ srcArchive: 432, srcRecord: 17, tint: [110, 175, 255], strength: 0.65 }),
    loreKey: 'esrelic.mentors-ring.lore',
    loreFallback: 'A sapphire-set ring worn by archmages to sharpen intellect and resolve.',
    powerBriefKey: 'esrelic.mentors-ring.power',
    powerBriefFallback: 'Held: +10 Intelligence & +10 Willpower (overcap).',
    sourceHint: 'Laboratories & wilderness dungeons (Lv 10+)',
  }),
  Object.freeze({
    id: 'denstagmers-ring',
    wave: 2,
    name: "Denstagmer's Ring",
    category: 'jewellery',
    group: 'Jewellery',
    templateIndex: 135, // Ring
    material: 4, // Dwarven
    variant: 0,
    value: 34000,
    maxCondition: 1500,
    glowSet: null,
    daedric: false,
    enchantments: Object.freeze([]),
    art: Object.freeze({ srcArchive: 432, srcRecord: 18, tint: [255, 155, 65], strength: 0.5 }),
    loreKey: 'esrelic.denstagmers-ring.lore',
    loreFallback: 'An ancient signet warding its bearer from flame, frost, and storm.',
    powerBriefKey: 'esrelic.denstagmers-ring.power',
    powerBriefFallback: 'Held: +30% Fire, +30% Frost, and +30% Shock Resistance.',
    sourceHint: 'Crypts, Vampire Haunts & wilderness dungeons (Lv 10+)',
  }),
  Object.freeze({
    id: 'barilzars-mazed-band',
    wave: 2,
    name: "Barilzar's Mazed Band",
    category: 'jewellery',
    group: 'Jewellery',
    templateIndex: 135, // Ring
    material: 7, // Ebony
    variant: 0,
    value: 42000,
    maxCondition: 1500,
    glowSet: null,
    daedric: false,
    enchantments: Object.freeze([{ type: T.CastWhenUsed, param: 94 }]), // Recall
    art: Object.freeze({ srcArchive: 432, srcRecord: 17, tint: [175, 110, 255], strength: 0.7 }),
    loreKey: 'esrelic.barilzars-mazed-band.lore',
    loreFallback: 'A Dunmeri archmage band woven with spatial Recall and mystic insight.',
    powerBriefKey: 'esrelic.barilzars-mazed-band.power',
    powerBriefFallback: 'Use: Recall. Held: +15 Mysticism.',
    sourceHint: 'Mage Laboratories (Lv 14+)',
  }),
  Object.freeze({
    id: 'armlet-of-torug',
    wave: 2,
    name: 'Armlet of Torug',
    category: 'jewellery',
    group: 'Jewellery',
    templateIndex: 136, // Bracelet
    material: 4, // Dwarven
    variant: 0,
    value: 36000,
    maxCondition: 1500,
    glowSet: null,
    daedric: false,
    enchantments: Object.freeze([]),
    art: Object.freeze({ srcArchive: 216, srcRecord: 21, tint: [120, 215, 130], strength: 0.55 }),
    loreKey: 'esrelic.armlet-of-torug.lore',
    loreFallback: 'War-armlet of King Torug gro-Igron, founder of the First Orsinium.',
    powerBriefKey: 'esrelic.armlet-of-torug.power',
    powerBriefFallback: 'Held: +15 Strength, +15 Willpower (overcap), and +2 Armor across all slots.',
    sourceHint: 'Orc & Giant Strongholds (Lv 10+)',
  }),
]);

/** @type {Map<string, any>} */
export const ES_RELIC_BY_ID = new Map(ES_RELIC_RECORDS.map((r) => [r.id, r]));

export const DAEDRIC_RELIQUARY_IDS = Object.freeze(ES_RELIC_RECORDS.filter((r) => r.daedric).map((r) => r.id));

export const isEsRelic = (item) => typeof item?.esArtifact === 'string' && ES_RELIC_BY_ID.has(item.esArtifact);

export const esRelicRecordOf = (item) => (typeof item?.esArtifact === 'string' ? ES_RELIC_BY_ID.get(item.esArtifact) ?? null : null);

/**
 * Pure headless validator for itemLaw.js & validLootItem.
 * Ensures an `esArtifact` item never impersonates classic `artifact: true`,
 * matches its declared group/template, has no rolled rarity/affixes, and carries only its record's enchantments.
 */
export function validEsRelicItem(item) {
  if (!item || typeof item.esArtifact !== 'string') return false;
  const rec = ES_RELIC_BY_ID.get(item.esArtifact);
  if (!rec) return false;
  if (item.artifact === true || item.magic === true || item.rarity != null) return false;
  if (item.group !== rec.group || item.templateIndex !== rec.templateIndex) return false;
  const rows = Array.isArray(item.enchantments) ? item.enchantments : [];
  if (rows.length !== rec.enchantments.length) return false;
  for (let i = 0; i < rows.length; i++) {
    const a = rows[i];
    const b = rec.enchantments[i];
    if (!a || a.type !== b.type || a.param !== b.param) return false;
  }
  return true;
}
