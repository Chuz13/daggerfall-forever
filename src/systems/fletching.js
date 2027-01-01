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
import { waysMasterOn, wayFeatureOn } from './ways/waysStore.js';
import { isWayActive, wayRank, recordWayDeed } from './ways/waysCore.js';
import {
  RANGER_ARROW_LIST,
  STANDARD_ARROW_TEMPLATE,
  createRangerArrow,
  isRangerArrow,
  arrowDisplayName,
  arrowCraftBatchCount,
  getSelectedArrowTemplate,
  setSelectedArrowTemplate,
  countArrowStacks,
} from './ways/rangerArrows.js';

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

/** Builds interactive Field Fletching `chooseTarget` recipes for a sworn Ranger using wood in inventory. */
export function buildFieldFletchChoices(woodItem, pack, ctx = {}) {
  const perPiece = fletchYield(woodItem, { ...ctx, ranger: true, localItems: pack });
  if (!perPiece) return null;
  const rank = isWayActive('ranger') ? wayRank('ranger') : 0;
  const avail = Math.max(1, Math.trunc(woodItem?.stackCount ?? 1));
  const entity = ctx?.entity ?? (Array.isArray(pack) ? { items: pack } : null);
  const baseCustomPerPiece = (ctx?.spec50 === 'bowyer' || ctx?.wyrdPitch === true)
    ? 30
    : (RANGER_WOOD_YIELD[woodItem?.templateIndex] ?? 15);
  /** @type {Array<{ arrowTemplate: number, batchCount: number, woodItem?: any }>} */
  const targets = [];
  /** @type {string[]} */
  const labels = [];

  targets.push({ arrowTemplate: ARROW_TEMPLATE, batchCount: 1, woodItem });
  labels.push(`${arrowDisplayName(ARROW_TEMPLATE)} (x${perPiece})`);

  if (avail >= 2) {
    const batches = Math.min(5, avail);
    targets.push({ arrowTemplate: ARROW_TEMPLATE, batchCount: batches, woodItem });
    labels.push(`${fletchBatch5Label()} — ${arrowDisplayName(ARROW_TEMPLATE)} (x${perPiece * batches})`);
  }

  for (const def of RANGER_ARROW_LIST) {
    if (rank < def.minRank) continue;
    const count = (ctx?.spec50 === 'bowyer' || ctx?.wyrdPitch === true)
      ? baseCustomPerPiece
      : arrowCraftBatchCount(def.index, baseCustomPerPiece, entity, { consume: false });
    targets.push({ arrowTemplate: def.index, batchCount: 1, woodItem });
    labels.push(`${arrowDisplayName(def.index)} (x${count})`);
  }

  return {
    title: t('ways.fletch.title', 'Field Fletching'),
    targets,
    labels,
  };
}

/** The handler: one piece off the list it lies in, its arrows into the pack (`localItems`, the ladder's - the list
 *  itself when there is no other). Supports optional `ctx.arrowTemplate` (`#770..#775`), `ctx.batchCount` (e.g. 5 for `Fletch x5`),
 *  and interactive `ctx.chooseTarget` Field Fletching menu for sworn Rangers. */
export function fletch(item, list, ctx = {}) {
  if (!item || item.questItem) return null;
  const pack = ctx?.localItems ?? list;
  const targetPlan = ctx?.target && typeof ctx.target === 'object' ? ctx.target : null;

  // Interactive inventory Field Fletching choice for sworn Rangers (direct/headless callers without chooseTarget craft immediately)
  if (
    ctx?.chooseTarget &&
    !targetPlan &&
    !Number.isInteger(ctx?.arrowTemplate) &&
    !ctx?.batchCount &&
    waysMasterOn() &&
    wayFeatureOn('ranger') &&
    isWayActive('ranger')
  ) {
    const menu = buildFieldFletchChoices(item, pack, ctx);
    if (menu && menu.targets.length > 1) {
      return { kind: 'chooseTarget', item, title: menu.title, targets: menu.targets, labels: menu.labels };
    }
  }

  const arrowTpl = Number.isInteger(targetPlan?.arrowTemplate) && isRangerArrow(targetPlan.arrowTemplate)
    ? targetPlan.arrowTemplate
    : (Number.isInteger(ctx?.arrowTemplate) && isRangerArrow(ctx.arrowTemplate)
      ? ctx.arrowTemplate
      : ARROW_TEMPLATE);
  const perPiece = fletchYield(item, { ...ctx, localItems: pack });
  if (!perPiece) return null;

  const wantedBatches = Math.max(1, Math.min(5, Math.trunc(Number(targetPlan?.batchCount ?? ctx?.batchCount) || 1)));
  const avail = Math.max(1, Math.trunc(item.stackCount ?? 1));
  const usedBatches = Math.min(wantedBatches, avail);
  const entity = ctx?.entity ?? (Array.isArray(pack) ? { items: pack } : null);
  const isBowyer = ctx?.spec50 === 'bowyer';
  const hasPitchItem = Array.isArray(pack) && pack.some((it) => it && !it.questItem && it.templateIndex === 764 && (it.stackCount ?? 1) > 0);
  const isBowyerOrForcedPitch = isBowyer || ctx?.wyrdPitch === true;
  let total;
  let shouldConsumePitch = false;
  if (arrowTpl !== ARROW_TEMPLATE && !isBowyerOrForcedPitch) {
    const baseCustom = (RANGER_WOOD_YIELD[item.templateIndex] ?? 15) * usedBatches;
    total = arrowCraftBatchCount(arrowTpl, baseCustom, entity, { consume: true });
  } else {
    total = perPiece * usedBatches;
    // Consume 1x #764 Wyrd Pitch if carried pitch actually boosted the fletched batch (never free infinite 30x!)
    const baseWoodYield = RANGER_WOOD_YIELD[item.templateIndex] ?? 15;
    if (!isBowyer && hasPitchItem && perPiece > baseWoodYield) {
      shouldConsumePitch = true;
    }
  }

  if (avail > usedBatches) {
    item.stackCount = avail - usedBatches;
  } else {
    const i = Array.isArray(list) ? list.indexOf(item) : -1;
    if (i < 0) return null;
    list.splice(i, 1);
  }

  if (shouldConsumePitch && Array.isArray(pack)) {
    for (let pi = pack.length - 1; pi >= 0; pi--) {
      const pit = pack[pi];
      if (!pit || pit.questItem || pit.templateIndex !== 764) continue;
      if ((pit.stackCount ?? 1) > 1) pit.stackCount -= 1;
      else pack.splice(pi, 1);
      break;
    }
  }

  if (arrowTpl !== ARROW_TEMPLATE) {
    const crafted = createRangerArrow(arrowTpl, total);
    if (crafted) addItem(pack, crafted);
  } else {
    addItem(pack, { ...createWeapon(ARROW_TEMPLATE, 0, () => 0), stackCount: total }); // the arrow arm's stack roll, answered
  }

  if (isWayActive('ranger')) {
    recordWayDeed('ranger', { bucket: 'craft', amount: 3 * usedBatches, entity });
  }

  const from = templateByIndex(item.templateIndex)?.name ?? 'wood';
  const arrowName = arrowTpl !== ARROW_TEMPLATE ? arrowDisplayName(arrowTpl) : 'arrows';
  const rangerActive = ctx?.ranger === true || (ctx?.ranger !== false && isWayActive('ranger'));
  if (arrowTpl === ARROW_TEMPLATE && usedBatches === 1 && !rangerActive && !targetPlan) {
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

/**
 * Using Standard Arrows (#131) when Way of the Ranger is active:
 * - Hotbar (`!chooseTarget`): immediately switches quiver to Standard Arrows (#131).
 * - Inventory (`chooseTarget`): offers switching to Standard Arrows AND Field Fletching if fletchable wood is carried.
 */
function useStandardArrows(item, list, ctx = {}) {
  if (!waysMasterOn() || !wayFeatureOn('ranger')) return null;
  const pack = ctx?.localItems ?? ctx?.entity?.items ?? list;
  const targetPlan = ctx?.target && typeof ctx.target === 'object' ? ctx.target : null;
  if (targetPlan) {
    if (targetPlan.selectStandard) {
      setSelectedArrowTemplate(STANDARD_ARROW_TEMPLATE);
      const count = countArrowStacks(pack, STANDARD_ARROW_TEMPLATE);
      return {
        kind: 'text',
        text: t('ways.arrow.cycled', 'Quiver set to {name} ({count}).', { name: arrowDisplayName(STANDARD_ARROW_TEMPLATE), count }),
      };
    }
    if (targetPlan.woodItem) {
      return fletch(targetPlan.woodItem, pack, { ...ctx, target: targetPlan, ranger: true });
    }
  }
  const wood = Array.isArray(pack) && isWayActive('ranger')
    ? pack.find((it) => it && !it.questItem && FLETCH_TEMPLATES.includes(it.templateIndex))
    : null;
  if (ctx?.chooseTarget && wood) {
    const menu = buildFieldFletchChoices(wood, pack, ctx);
    if (menu) {
      const targets = [];
      const labels = [];
      if (getSelectedArrowTemplate() !== STANDARD_ARROW_TEMPLATE) {
        targets.push({ selectStandard: true });
        labels.push(t('ways.arrow.selectStandard', 'Draw Standard Arrows'));
      }
      targets.push(...menu.targets);
      labels.push(...menu.labels);
      return { kind: 'chooseTarget', item, title: menu.title, targets, labels };
    }
  }
  setSelectedArrowTemplate(STANDARD_ARROW_TEMPLATE);
  const count = countArrowStacks(pack, STANDARD_ARROW_TEMPLATE);
  return {
    kind: 'text',
    text: t('ways.arrow.cycled', 'Quiver set to {name} ({count}).', { name: arrowDisplayName(STANDARD_ARROW_TEMPLATE), count }),
  };
}

for (const tpl of FLETCH_TEMPLATES) registerItemUseHandler(tpl, fletch);
registerItemUseHandler(ARROW_TEMPLATE, useStandardArrows);
