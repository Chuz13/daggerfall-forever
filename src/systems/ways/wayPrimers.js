// @ts-check
// ═══════════════════════════════════════════════════════════════════
// WAYS OF TAMRIEL — 6 LORE WAY PRIMERS (W1)
//
// In-world Elder Scrolls treatises that introduce and organically unlock
// each of the 6 Ways when read from inventory.
// Uses reserved templateIndex 860..865 (zero collision with #585..#599,
// #600, #700..#702, #740..#758, #760..#859, 9000+) and leaves classic
// booksData.js, portBooks.js, and skillBooksData.js 100% untouched.
// Stocked automatically in General Stores via MiscItems custom group.
// ═══════════════════════════════════════════════════════════════════

import {
  registerCustomTemplates,
  registerCustomItemGroup,
  setItemFields,
  mintCondition,
  registerItemUseHandler,
} from '../item/itemTemplates.js';
import { t } from '../textManager.js';
import { discoverWay, isWayDiscovered, wayDisplayName } from './waysCore.js';
import { wayFeatureOn } from './waysStore.js';

/** Six collision-free Way Primer definitions (reserved band 860..865). */
export const WAY_PRIMERS = Object.freeze([
  Object.freeze({
    id: 'primer_druid',
    wayId: 'druid',
    templateIndex: 860,
    titleKey: 'ways.primer.druid.title',
    titleFallback: 'Whispers of the Wyrd',
    author: 'Belene of Glenumbra',
    price: 180,
    record: 0,
    prose:
      'The Wyrd sisters teach that Tamriel does not belong to stone castles or inked ledgers. Walk quietly beneath the rain-soaked boughs, gather root and leaf without greed, and listen for the pulse beneath the moss. Those who keep faith with the living groves learn at last to wear the pelt of wolf and bear, and to answer the cry of wounded earth across every province.',
  }),
  Object.freeze({
    id: 'primer_ranger',
    wayId: 'ranger',
    templateIndex: 861,
    titleKey: 'ways.primer.ranger.title',
    titleFallback: "The Wayfarer's Field Almanac",
    author: 'Talan Moor-Walker',
    price: 160,
    record: 1,
    prose:
      'A road tells the truth to anyone patient enough to read it. Bent heather, ash still warm beside a boulder, and a hurried bootprint at a ford speak louder than any herald. Fletch your own shafts—broadhead for game, silver-bodkin for armored dead—set your snares along the windward ridge, and never let a warband strike before you have measured its stride.',
  }),
  Object.freeze({
    id: 'primer_corsair',
    wayId: 'corsair',
    templateIndex: 862,
    titleKey: 'ways.primer.corsair.title',
    titleFallback: 'Letters of the Iliac Tide',
    author: 'Capt. Varen Delacourt',
    price: 190,
    record: 2,
    prose:
      'From the shoals of Sentinel to the misty piers of Wayrest and the outer straits of Tamriel, fortune favors a steady wrist and a fast hull. Keep your steel keen, your pistolet dry under oilskin, and your crew paid in coin and respect—for the sea forgives boldness far sooner than hesitation.',
  }),
  Object.freeze({
    id: 'primer_artificer',
    wayId: 'artificer',
    templateIndex: 863,
    titleKey: 'ways.primer.artificer.title',
    titleFallback: "The Artificer's Ledger",
    author: 'Master Orin Brass-Hand',
    price: 210,
    record: 3,
    prose:
      'Every blade dulls and every buckle loosens between cities, yet few travelers carry more than hope in their packs. A true artificer reads metal by its ring: honing edges by campfire, salvaging broken plate for fittings, and studying the tuned brass legacies left behind by the vanished Dwemer.',
  }),
  Object.freeze({
    id: 'primer_vigilant',
    wayId: 'vigilant',
    templateIndex: 864,
    titleKey: 'ways.primer.vigilant.title',
    titleFallback: 'Chronicles of the Silver Watch',
    author: 'Sister Maren of Stendarr',
    price: 185,
    record: 4,
    prose:
      'When night falls upon an outlying hamlet and the barrows stir, the common folk have only the lantern of those who refuse to turn away. Know the weaknesses of Daedra and restless dead, anoint your blade with silvered oil, and hold the threshold until dawn breaks.',
  }),
  Object.freeze({
    id: 'primer_ansei',
    wayId: 'ansei',
    templateIndex: 865,
    titleKey: 'ways.primer.ansei.title',
    titleFallback: 'Fragments of the Book of Circles',
    author: 'After Frandar Hunding',
    price: 240,
    record: 5,
    prose:
      'A sword is not merely iron drawn from a furnace; it is the line between stillness and motion. In the sands of Hammerfell, the old Sword-Singers taught that the first cut begins in the breath long before the steel leaves its scabbard. Walk lightly, stand like still water, and seek worthy duels wherever the road leads.',
  }),
]);

export const WAY_PRIMER_BY_WAY = Object.freeze(
  Object.fromEntries(WAY_PRIMERS.map((p) => [p.wayId, p])),
);

export const WAY_PRIMER_BY_TEMPLATE = Object.freeze(
  Object.fromEntries(WAY_PRIMERS.map((p) => [p.templateIndex, p])),
);

/** Template rows registered with itemTemplates.js (classic book art 209:0..5). */
export const WAY_PRIMER_ROWS = Object.freeze(
  WAY_PRIMERS.map((p) =>
    Object.freeze({
      index: p.templateIndex,
      name: p.titleFallback,
      baseWeight: 0.6,
      hitPoints: 100,
      basePrice: p.price,
      rarity: 4,
      worldTextureArchive: 209,
      worldTextureRecord: p.record,
      playerTextureArchive: 209,
      playerTextureRecord: p.record,
      bound: false,
      stackable: false,
    }),
  ),
);

registerCustomTemplates(WAY_PRIMER_ROWS);
for (const p of WAY_PRIMERS) {
  registerCustomItemGroup(p.templateIndex, 'MiscItems');
}

/** Localized primer title. */
export function wayPrimerTitle(primer) {
  if (!primer) return '';
  return t(primer.titleKey, primer.titleFallback);
}

let _primerUidSeq = 1;

/** Mints a canonical Way Primer item for `wayId` via `setItemFields` + `mintCondition`. */
export function mintWayPrimer(wayId) {
  const p = WAY_PRIMER_BY_WAY[wayId];
  if (!p) return null;
  const title = wayPrimerTitle(p);
  const uid = (Math.floor(Date.now()) >>> 0).toString(16).padStart(8, '0') + (_primerUidSeq++ >>> 0).toString(16).padStart(8, '0');
  return mintCondition(
    setItemFields({
      uid,
      group: 'MiscItems',
      templateIndex: p.templateIndex,
      shortName: title,
      longName: title,
      value: p.price,
      weightInKg: 0.6,
    }),
  );
}

/** Whether `item` is one of the 6 Way Primers. */
export function isWayPrimer(item) {
  return Boolean(item && Object.hasOwn(WAY_PRIMER_BY_TEMPLATE, item.templateIndex));
}

/** Reads a Way Primer: unlocks the corresponding Way organically and returns book prose. */
export function readWayPrimer(wayId, _entity = null) {
  const p = WAY_PRIMER_BY_WAY[wayId];
  if (!p) {
    return { kind: 'text', text: 'The pages are weathered beyond reading.', discovered: false };
  }
  const title = wayPrimerTitle(p);
  const wasDiscovered = isWayDiscovered(p.wayId);
  const unlocked = wayFeatureOn(p.wayId) ? discoverWay(p.wayId, { source: 'primer' }) : false;
  const footer = unlocked
    ? `\n\n— ${t('ways.log.discovered', 'A new calling stirs within you: {way}.', { way: wayDisplayName(p.wayId) })}`
    : '';
  return {
    kind: 'text',
    text: `${title}\nby ${p.author}\n\n${p.prose}${footer}`,
    wayId: p.wayId,
    discovered: unlocked || wasDiscovered,
    newlyDiscovered: unlocked,
  };
}

for (const p of WAY_PRIMERS) {
  registerItemUseHandler(p.templateIndex, (_item, _collection, ctx = {}) => {
    return readWayPrimer(p.wayId, ctx?.entity ?? null);
  });
}
