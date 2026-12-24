// @ts-check
// Wave 6B (offline adaptation of upstream #1866): THE HELD MAP'S CARD FOR A PIXEL'S ORE.
// Shows the ground's common veins (VEIN_TABLES), regional rare veins (regionalNodes.js),
// main-source status, province richness, and dungeon deep veins — with zero online/witness text.
import { VEIN_TABLES, dungeonVeinTable } from '../net/nodeLaw.js';
import { regionalDraws, mainSourceOres, REGIONAL_DEFAULTS } from '../net/regionalNodes.js';
import { richness } from '../net/provinceNodes.js';
import { materialLabel } from '../systems/professions/profItems.js';
import { REGION_NAMES } from '../formats/mapsTables.js';
import { t } from '../systems/textManager.js';

export const ORE_TIP_TITLE = 'Ore here';

/** An ore as the card names it: DFU's own name, a new ore's without its "Ore" ("Mithril", "Dwarven"). */
export const oreWord = (/** @type {string} */ key) => materialLabel(key).replace(/ Ore$/, '');

/**
 * The card for one pixel, `{ title, lines }` (ui/eventMapMarks.js readTip's shape), or null where no vein stands (the
 * sea, and every climate without a table).
 * @param {{ climate: number, region?: number|null, tables?: import('../net/regionalNodes.js').RegionalTables }} p
 */
export function oreMapTip({ climate, region = null, tables = REGIONAL_DEFAULTS }) {
  const own = VEIN_TABLES[climate];
  if (!own) return null;
  const at = Number.isInteger(region) ? /** @type {number} */ (region) : null;
  const words = (/** @type {readonly string[]} */ keys) => keys.map(oreWord).join(', ');
  const lines = [t('ore.tip.veins', 'Veins: {ores}', { ores: words(own) })];
  const rare = regionalDraws('vein', climate, at, false, tables).map((draw) => draw.material);
  if (rare.length) lines.push(t('ore.tip.rare', 'Rare veins: {ores}', { ores: words(rare) }));
  const mainSource = mainSourceOres(at, tables).filter((ore) => rare.includes(ore));
  if (mainSource.length) lines.push(t('ore.tip.mainSource', 'Main source of {ores}', { ores: words(mainSource) }));
  const rich = at !== null ? richness(at, 'vein') : 1;
  if (rich > 1 && at !== null) {
    lines.push(t('ore.tip.rich', '{land}: {n}x the veins', { land: REGION_NAMES[at], n: rich }));
  }
  lines.push(t('ore.tip.dungeons', 'Dungeons: {ores}', { ores: words(dungeonVeinTable(climate)) }));
  return { title: t('ore.tip.title', ORE_TIP_TITLE), lines };
}
