// @ts-check
// Stage 1: 3-tier Mini-Location Container Loot Generator using canonical item factories.

import { goldStack } from '../inventory.js';
import { makePotion, POTION_RECIPES, potionRecipeKey } from '../potions.js';
import {
  createRandomArmor,
  createRandomOfGroup,
  createRandomWeapon,
  createRegularMagicItem,
  getMagicItemTemplates,
} from '../loot/loot.js';
import { mintCondition, setItemFields } from '../item/itemTemplates.js';
import { isEsRelic, rollEsRelicForContext } from '../esRelics/esRelicsStore.js';
import { isSpellTome, rollMiniDungeonSpellTome } from '../spell/spellTome.js';
import {
  isAlchemyApparatusOn,
  createApparatus,
  MASTER_APPARATUS_IDS,
  GRANDMASTER_APPARATUS_IDS,
  SECRET_MASTER_APPARATUS_IDS,
} from '../alchemy/alchemyApparatus.js';
import { foundApparatusIds, noteApparatusFind } from '../alchemy/alchemyStore.js';
import { lootRarityOn, rarityEligible, rollRarity, applyRarity } from '../loot/lootRarity.js';
import { sigilStone } from '../gate/gateSpoils.js';
import { starglass } from '../starfall/starglass.js';
import { createBook } from '../books.js';
import { rollDungeonSkillBookId } from '../skillBooks.js';
import { regionRiskTierOf } from '../regionRisk.js';
import { playerEntity } from '../../characters/playerEntity.js';
import { REGIONAL_DEFAULTS } from '../../net/regionalNodes.js';

let _nextUid = 900000;
function ensureValidItem(item, rng) {
  if (!item || typeof item !== 'object') return null;
  if (!item.uid && !isEsRelic(item)) item.uid = `md_${Date.now().toString(36)}_${(_nextUid++).toString(36)}`;
  try {
    setItemFields(item);
  } catch {
    // Fallback if template is already populated
  }
  if (!(Number(item.currentCondition) > 0)) {
    try {
      mintCondition(item);
    } catch {
      item.currentCondition = item.maxCondition || 100;
    }
  }
  if (!Number.isFinite(Number(item.value))) item.value = 1;
  if (!Number.isFinite(Number(item.weightInKg))) item.weightInKg = 0.2;
  return item;
}

function pickRandomPotion(rng, tier = 'common') {
  const keys = Object.keys(POTION_RECIPES ?? {});
  if (keys.length === 0) return null;
  const idx = Math.floor(rng() * keys.length);
  const recipe = POTION_RECIPES[keys[idx]];
  const rKey = Array.isArray(recipe?.ingredients) && potionRecipeKey ? potionRecipeKey(recipe.ingredients) : keys[idx];
  const potion = makePotion(rKey);
  if (!potion) return null;
  if (tier === 'uncommon' && !potion.value) potion.value = 50;
  return potion;
}

/**
 * Generates 3-tier loot (Common ~75%, Uncommon ~21%, Rare ~4%) for a container.
 * @param {any} containerSpec
 * @param {{ playerLevel?: number, lootAmountMult?: number, lootQualityMult?: number, gender?: string, magicTemplates?: any, lootProfile?: string | null, regionIndex?: number | null, rng?: () => number }} [opts]
 * @returns {any[]}
 */
export function generateMiniDungeonContainerLoot(containerSpec, {
  playerLevel = 1,
  lootAmountMult = 1,
  lootQualityMult = 1,
  gender = 'male',
  magicTemplates = null,
  lootProfile = null,
  regionIndex = null,
  rng = Math.random,
} = {}) {
  const resolvedMagicTemplates = magicTemplates ?? getMagicItemTemplates();
  const isMain = containerSpec?.role === 'main';
  const bias = Math.max(0.4, Number(containerSpec?.lootBias) || 1);
  const amountMult = Math.max(0.25, Number(lootAmountMult) || 1);
  const qualityMult = Math.max(0.25, Number(lootQualityMult) || 1) * bias;

  const baseRolls = isMain ? 3 : 2;
  const rollCount = Math.max(1, Math.round(baseRolls * amountMult));
  const rareChance = Math.min(0.35, 0.04 * qualityMult);
  const uncommonChance = Math.min(0.65, 0.21 * qualityMult);
  const lvl = Math.max(1, Math.trunc(Number(playerLevel) || 1));

  const items = [];
  // Always include a small base gold pile in main strongboxes
  if (isMain) {
    const baseGold = Math.max(8, Math.round((15 + lvl * 5 + rng() * 30) * amountMult * bias));
    items.push(ensureValidItem(goldStack(baseGold), rng));
  }

  for (let i = 0; i < rollCount; i++) {
    const r = rng();
    let item = null;
    if (r < rareChance) {
      // Tier 3: Rare
      if (resolvedMagicTemplates && rng() < 0.45) {
        item = createRegularMagicItem(resolvedMagicTemplates, lvl, gender, rng);
      } else if (rng() < 0.5) {
        item = createRandomWeapon(lvl + 2, rng);
      } else {
        item = createRandomArmor(lvl + 2, rng);
      }
      if (rng() < 0.5) {
        const gem = ensureValidItem(createRandomOfGroup('Gems', rng), rng);
        if (gem) items.push(gem);
      }
    } else if (r < rareChance + uncommonChance) {
      // Tier 2: Uncommon
      const pick = rng();
      if (pick < 0.35) {
        item = pickRandomPotion(rng, 'uncommon');
      } else if (pick < 0.65) {
        item = createRandomOfGroup(rng() < 0.5 ? 'Gems' : 'Jewellery', rng);
      } else if (pick < 0.85) {
        item = createRandomWeapon(lvl, rng);
      } else {
        item = createRandomArmor(lvl, rng);
      }
    } else {
      // Tier 1: Common
      const pick = rng();
      if (pick < 0.45) {
        const g = Math.max(3, Math.round((5 + rng() * 16) * amountMult));
        items.push(ensureValidItem(goldStack(g), rng));
        continue;
      } else if (pick < 0.72) {
        item = pickRandomPotion(rng, 'common');
      } else if (pick < 0.88) {
        item = createRandomOfGroup(gender === 'female' ? 'WomensClothing' : 'MensClothing', rng);
      } else {
        item = createRandomOfGroup(rng() < 0.5 ? 'PlantIngredients1' : 'PlantIngredients2', rng);
      }
    }

    const valid = ensureValidItem(item, rng);
    if (valid) items.push(valid);
  }

  const profile = typeof lootProfile === 'string' ? lootProfile : (containerSpec?.lootProfile ?? null);
  const resolvedRegion = Number.isInteger(regionIndex) ? regionIndex : (playerEntity?.regionIndex ?? 0);

  if (isMain && lvl >= 10) {
    const relicChance = (profile === 'reliquary' || profile === 'arcane') ? 0.0375 : 0.03;
    const relic = rollEsRelicForContext({ source: 'pile', level: lvl, dungeonType: -1, boss: true, chanceOverride: relicChance }, rng)[0];
    if (relic) items.push(relic);
  }

  // Entrance Mini-Dungeon Skill Book roll (scholarly 12%, arcane 10%, reliquary 8%)
  if (isMain && (profile === 'scholarly' || profile === 'arcane' || profile === 'reliquary')) {
    const sbChance = profile === 'scholarly' ? 0.12 : (profile === 'arcane' ? 0.10 : 0.08);
    if (rng() < sbChance) {
      const riskTier = regionRiskTierOf(resolvedRegion);
      const bookId = rollDungeonSkillBookId({ riskTier, isBoss: profile === 'reliquary', entity: playerEntity, rolls: rng });
      if (bookId != null) {
        const book = ensureValidItem(createBook(bookId), rng);
        if (book) items.push(book);
      }
    }
  }

  // Alchemical profile: regional herbs (falling back to classic PlantIngredients1/2)
  if (profile === 'alchemical' && rng() < 0.45) {
    const herbCount = rng() < 0.5 ? 2 : 1;
    const regEntry = REGIONAL_DEFAULTS.regions.find((home) => home.region === resolvedRegion);
    const regionalHerbs = regEntry ? regEntry.resources.filter((r) => r.kind === 'herb').map((r) => r.herb) : [];
    for (let hi = 0; hi < herbCount; hi++) {
      let herb = null;
      if (regionalHerbs.length > 0 && rng() < 0.65) {
        const tmpl = regionalHerbs[Math.floor(rng() * regionalHerbs.length)];
        const grp = tmpl === 25 ? 'PlantIngredients1' : 'PlantIngredients2';
        herb = ensureValidItem({ group: grp, templateIndex: tmpl }, rng);
      } else {
        herb = ensureValidItem(createRandomOfGroup(rng() < 0.5 ? 'PlantIngredients1' : 'PlantIngredients2', rng), rng);
      }
      if (herb) items.push(herb);
    }
  }

  // Martial profile: bonus weapon or armor roll (55% main / 30% side)
  if (profile === 'martial' && rng() < (isMain ? 0.55 : 0.30)) {
    const bonusGear = ensureValidItem(rng() < 0.55 ? createRandomWeapon(lvl + (isMain ? 1 : 0), rng) : createRandomArmor(lvl + (isMain ? 1 : 0), rng), rng);
    if (bonusGear) items.push(bonusGear);
  }

  if (lootRarityOn()) {
    const source = {
      tier: isMain ? Math.min(18, Math.max(4, Math.floor(lvl * 0.75))) : Math.min(12, Math.max(2, Math.floor(lvl * 0.5))),
      mult: qualityMult,
      rollerLevel: lvl,
    };
    for (const it of items) {
      if (!rarityEligible(it)) continue;
      const tier = rollRarity(source, rng);
      if (tier !== 'common') applyRarity(it, tier, rng);
    }
  }

  if (isMain && lvl >= 6) {
    if (rng() < Math.min(0.45, 0.12 * qualityMult)) {
      const ember = ensureValidItem(Object.assign(sigilStone(), { stackCount: 1 }), rng);
      if (ember) items.push(ember);
    }
    if (rng() < Math.min(0.4, 0.1 * qualityMult)) {
      const glass = ensureValidItem(starglass(1), rng);
      if (glass) items.push(glass);
    }
  }

  rollMiniDungeonSpellTome(items, isMain, rng);
  if (isMain && (profile === 'arcane' || profile === 'reliquary') && !items.some((it) => isSpellTome(it))) {
    if (rng() < 0.25) rollMiniDungeonSpellTome(items, true, rng);
  }

  if (isMain && isAlchemyApparatusOn()) {
    const appaMult = profile === 'alchemical' ? 1.5 : 1;
    const pickAppa = (pool, bias) => {
      const found = new Set(foundApparatusIds());
      const src = bias > 0 && rng() < bias ? pool.filter((id) => !found.has(id)) : [];
      const from = src.length ? src : pool;
      return from[Math.min(from.length - 1, Math.floor(rng() * from.length))];
    };
    let appaId = null;
    if (lvl >= 18 && rng() < 0.012 * appaMult) appaId = pickAppa(SECRET_MASTER_APPARATUS_IDS, 0.85);
    else if (lvl >= 14 && rng() < 0.025 * appaMult) appaId = pickAppa(GRANDMASTER_APPARATUS_IDS, 0.7);
    else if (lvl >= 10 && rng() < 0.05 * appaMult) appaId = pickAppa(MASTER_APPARATUS_IDS, 0);
    if (appaId != null) {
      const appa = createApparatus(appaId);
      if (appa) {
        noteApparatusFind(appaId);
        items.push(appa);
      }
    }
  }

  return items;
}
