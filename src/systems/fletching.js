// FLETCH (2026-10-11, Mac: "Allow crafting of arrows"; bible/05-Combat/Arrow-Supply.md): THE PACK'S ARROW CRAFT.
//
// Online the arrows are Carpentry's (net/recipeLaw.js, twenty at a workbench - Professions-Arc.md 9.3); offline nothing
// made one, and a bow went quiet when the shops ran dry. Now the player whittles them from wood they carry, anywhere,
// online or off: USE (the inventory's Use mode - DaggerfallInventoryWindow.UseItem asks a registered handler first,
// ItemHelper.RegisterItemUseHandler, systems/item/itemTemplates.js) a piece of wood, and it becomes ITS OWN WEIGHT IN ARROWS -
// Daggerfall's Twigs (0.5 kg, two), its Pine Branch (1 kg, four), Foraging's Wood Bundle (2.5 kg, ten) - the weights the
// templates carry, over the Arrow's 0.25 kg, never a table of counts. One piece a Use, as a potion is one bottle; the
// arrows are CreateWeapon's (combat/enemyEquipment.js - the shelf's, the corpse's, the workbench's), so they join the
// quiver as one stack.
//
// A departure from DFU, which crafts no arrow. Not a quest's piece: a watched item keeps the ladder's own answer.

import { registerItemUseHandler, templateByIndex, ITEM_TEMPLATES } from './item/itemTemplates.js';
import { addItem, ARROW_TEMPLATE } from './inventory.js';
import { createWeapon } from '../combat/enemyEquipment.js';
import { FT } from './foraging/foragingLaw.js'; // Foraging's Wood Bundle (1604) - its template is registered when the mod is on
import { t } from './textManager.js';
import { isWayActive } from './ways/waysCore.js';
import { createRangerArrow, isRangerArrow, arrowDisplayName } from './ways/rangerArrows.js';

/** The wood an arrow is whittled from - Twigs (PlantIngredients1/2 8), Pine Branch (14), Foraging's Wood Bundle. */
export const FLETCH_TEMPLATES = Object.freeze([8, 14, FT.WoodBundle]);

/** Ranger mass-fletching batch yields by wood template (15..20, or 30 with Bowyer / #764 Wyrd Pitch). */
const RANGER_WOOD_YIELD = Object.freeze({
  8: 15,
  14: 18,
  [FT.WoodBundle]: 20,
});

/** How many arrows one piece of `item` makes: classic weight-ratio when not a Ranger,
 *  or Ranger mass-fletching batch (`15..20`, `30` with `#764 Wyrd Pitch` or at a Bowyer workbench `spec50 === 'bowyer'`). */
export function fletchYield(item, ctx = null) {
  if (!FLETCH_TEMPLATES.includes(item?.templateIndex)) return 0;
  const rangerOn = ctx?.ranger === true || (ctx?.ranger !== false && isWayActive('ranger'));
  if (rangerOn) {
    const hasWyrdPitch = ctx?.wyrdPitch === true || (Array.isArray(ctx?.localItems) && ctx.localItems.some((it) => it?.templateIndex === 764));
    const isBowyer = ctx?.spec50 === 'bowyer';
    if (hasWyrdPitch || isBowyer) return 30;
    return RANGER_WOOD_YIELD[item.templateIndex] ?? 15;
  }
  const wood = templateByIndex(item.templateIndex)?.baseWeight ?? 0;
  const arrow = ITEM_TEMPLATES[ARROW_TEMPLATE]?.baseWeight ?? 0;
  return wood > 0 && arrow > 0 ? Math.floor(wood / arrow + 1e-9) : 0;
}

/** The handler: one piece off the list it lies in, its arrows into the pack (`localItems`, the ladder's - the list
 *  itself when there is no other). Supports optional `ctx.arrowTemplate` (`#770..#775`) and `ctx.batchCount` (e.g. 5 for `Fletch x5`). */
export function fletch(item, list, ctx = {}) {
  const perPiece = fletchYield(item, { ...ctx, localItems: ctx?.localItems ?? list });
  if (!perPiece || item.questItem) return null;
  const pack = ctx?.localItems ?? list;
  const wantedBatches = Math.max(1, Math.min(5, Math.trunc(Number(ctx?.batchCount) || 1)));
  const avail = Math.max(1, Math.trunc(item.stackCount ?? 1));
  const usedBatches = Math.min(wantedBatches, avail);
  const total = perPiece * usedBatches;

  if (avail > usedBatches) {
    item.stackCount = avail - usedBatches;
  } else {
    const i = Array.isArray(list) ? list.indexOf(item) : -1;
    if (i < 0) return null;
    list.splice(i, 1);
  }

  const arrowTpl = Number.isInteger(ctx?.arrowTemplate) && isRangerArrow(ctx.arrowTemplate)
    ? ctx.arrowTemplate
    : ARROW_TEMPLATE;
  if (arrowTpl !== ARROW_TEMPLATE) {
    const crafted = createRangerArrow(arrowTpl, total);
    if (crafted) addItem(pack, crafted);
  } else {
    addItem(pack, { ...createWeapon(ARROW_TEMPLATE, 0, () => 0), stackCount: total }); // the arrow arm's stack roll, answered
  }

  const from = templateByIndex(item.templateIndex)?.name ?? 'wood';
  const arrowName = arrowTpl !== ARROW_TEMPLATE ? arrowDisplayName(arrowTpl) : 'arrows';
  if (arrowTpl === ARROW_TEMPLATE && usedBatches === 1 && !ctx?.ranger) {
    return { kind: 'text', text: `You fletch ${total} arrows from the ${from}.` };
  }
  return { kind: 'text', text: `You fletch ${total} ${arrowName} from the ${from}.`, count: total, batches: usedBatches, arrowTemplate: arrowTpl };
}

/** `Fletch x5` helper: crafts up to 5 batches in one click (75..100+ arrows for a Ranger). */
export function fletchBatch5(item, list, ctx = {}) {
  return fletch(item, list, { ...ctx, batchCount: 5 });
}

/** Localized label for the `Fletch x5` crafting action button. */
export function fletchBatch5Label() {
  return t('ways.fletch.batch5', 'Fletch x5');
}

/** Crafts a Ranger custom arrow batch (`#770..#775`) from wood in `list`, applying `1.5x` yield if `#764 Wyrd Pitch` is carried. */
export function fletchCustomArrow(arrowTemplate, list, ctx = {}) {
  if (!isRangerArrow(arrowTemplate) || !Array.isArray(list)) return null;
  const wood = list.find((it) => it && !it.questItem && FLETCH_TEMPLATES.includes(it.templateIndex));
  if (!wood) return null;
  return fletch(wood, list, { ...ctx, ranger: true, arrowTemplate });
}

for (const t of FLETCH_TEMPLATES) registerItemUseHandler(t, fletch);
