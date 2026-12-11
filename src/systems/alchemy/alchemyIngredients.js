// @ts-check
// ═══════════════════════════════════════════════════════════════════
// SKYRIM-LIKE ALCHEMY — 78 VANILLA INGREDIENTS + MOD API
// (Daggerfall Forever)
//
// Each of the 78 classic ingredients (ItemTemplates.json 0..77) has
// exactly 4 distinct effects, lore-aligned with classic DFU recipes
// and reagent categories. Rare reagents carry a signature powerMult.
// ═══════════════════════════════════════════════════════════════════

/**
 * @typedef {{
 *   effects: readonly string[],
 *   powerMult?: number,
 *   modded?: boolean,
 * }} IngredientAlchemySpec
 */

/** @type {Readonly<Record<number, IngredientAlchemySpec>>} */
export const VANILLA_INGREDIENT_EFFECTS = Object.freeze({
  // ── Gems (0..7) ───────────────────────────────────────────────────
  0: { effects: ['resistFire', 'fortifyStrength', 'restoreHealth', 'damageHealth'], powerMult: 1.2 }, // Ruby
  1: { effects: ['resistPoison', 'curePoison', 'fortifyAgility', 'lingeringPoison'], powerMult: 1.2 }, // Emerald
  2: { effects: ['resistFrost', 'restoreMagicka', 'fortifyIntelligence', 'damageMagicka'], powerMult: 1.2 }, // Sapphire
  3: { effects: ['invisibility', 'spellAbsorption', 'shield', 'light'], powerMult: 1.4 }, // Diamond
  4: { effects: ['cureDisease', 'fortifyEndurance', 'regenerate', 'drainSpeed'], powerMult: 1.15 }, // Jade
  5: { effects: ['resistFrost', 'waterBreathing', 'fortifyWillpower', 'damageFatigue'], powerMult: 1.15 }, // Turquoise
  6: { effects: ['chameleon', 'shield', 'resistShock', 'drainStrength'], powerMult: 1.15 }, // Malachite
  7: { effects: ['resistFire', 'light', 'restoreFatigue', 'paralyze'], powerMult: 1.15 }, // Amber

  // ── Plants, Flowers & Herbs (8..32) ───────────────────────────────
  8: { effects: ['freeAction', 'fortifyEndurance', 'slowFalling', 'drainAgility'] }, // Twigs
  9: { effects: ['chameleon', 'restoreFatigue', 'curePoison', 'damageFatigue'] }, // Green Leaves
  10: { effects: ['resistFire', 'restoreHealth', 'fortifySpeed', 'damageMagicka'] }, // Red Flowers
  11: { effects: ['chameleon', 'light', 'fortifyAgility', 'drainSpeed'] }, // Yellow Flowers
  12: { effects: ['fortifyEndurance', 'resistPoison', 'restoreFatigue', 'drainStrength'] }, // Root Tendrils
  13: { effects: ['restoreHealth', 'fortifyStrength', 'cureDisease', 'damageFatigue'] }, // Root Bulb
  14: { effects: ['resistFrost', 'restoreHealth', 'fortifyEndurance', 'slowFalling'] }, // Pine Branch
  15: { effects: ['restoreFatigue', 'curePoison', 'resistPoison', 'lingeringPoison'] }, // Green Berries
  16: { effects: ['restoreHealth', 'resistShock', 'chameleon', 'damageFatigue'] }, // Red Berries
  17: { effects: ['restoreFatigue', 'light', 'fortifyWillpower', 'drainAgility'] }, // Yellow Berries
  18: { effects: ['fortifyAgility', 'fortifySpeed', 'restoreFatigue', 'freeAction'] }, // Clover
  19: { effects: ['restoreHealth', 'fortifyWillpower', 'resistFire', 'damageMagicka'] }, // Red Rose
  20: { effects: ['waterWalking', 'light', 'fortifyIntelligence', 'silence'] }, // Yellow Rose
  21: { effects: ['invisibility', 'chameleon', 'damageHealth', 'drainSpeed'] }, // Black Rose
  22: { effects: ['resistFrost', 'cureDisease', 'restoreMagicka', 'shield'] }, // White Rose
  23: { effects: ['restoreHealth', 'fortifyStrength', 'damageFatigue', 'lingeringPoison'] }, // Red Poppy
  24: { effects: ['slowFalling', 'invisibility', 'paralyze', 'damageMagicka'] }, // Black Poppy
  25: { effects: ['resistPoison', 'restoreFatigue', 'fortifyIntelligence', 'light'] }, // Golden Poppy
  26: { effects: ['slowFalling', 'cureDisease', 'restoreMagicka', 'silence'] }, // White Poppy
  27: { effects: ['restoreFatigue', 'fortifyIntelligence', 'fortifySpeed', 'drainStrength'] }, // Ginkgo Leaves
  28: { effects: ['freeAction', 'fortifyAgility', 'waterWalking', 'slowFalling'] }, // Bamboo
  29: { effects: ['waterWalking', 'resistFire', 'restoreFatigue', 'fortifyEndurance'] }, // Palm
  30: { effects: ['restoreHealth', 'restoreFatigue', 'cureDisease', 'regenerate'] }, // Aloe
  31: { effects: ['cureDisease', 'restoreHealth', 'restoreFatigue', 'fortifyEndurance'] }, // Fig
  32: { effects: ['resistFire', 'waterBreathing', 'damageHealth', 'drainSpeed'] }, // Cactus

  // ── Creature Ingredients (33..58) ─────────────────────────────────
  33: { effects: ['restoreMagicka', 'fortifyStrength', 'fortifySpeed', 'damageHealth'], powerMult: 1.2 }, // Werewolf's Blood
  34: { effects: ['fortifyStrength', 'fortifyEndurance', 'shield', 'drainIntelligence' in {} ? 'drainStrength' : 'drainStrength'], powerMult: 1.15 }, // Wereboar's Tusk
  35: { effects: ['resistFire', 'levitation', 'spellAbsorption', 'light'], powerMult: 1.3 }, // Fairy Dragon's Scales
  36: { effects: ['waterBreathing', 'chameleon', 'fortifyAgility', 'paralyze'], powerMult: 1.2 }, // Nymph Hair
  37: { effects: ['restoreHealth', 'curePoison', 'cureDisease', 'regenerate'], powerMult: 1.4 }, // Unicorn Horn
  38: { effects: ['invisibility', 'levitation', 'damageMagicka', 'silence'], powerMult: 1.3 }, // Wraith Essence
  39: { effects: ['levitation', 'invisibility', 'restoreMagicka', 'damageMagicka'], powerMult: 1.2 }, // Ectoplasm
  40: { effects: ['paralyze', 'lingeringPoison', 'drainStrength', 'silence'] }, // Ghoul's Tongue
  41: { effects: ['freeAction', 'paralyze', 'lingeringPoison', 'damageHealth'] }, // Spider's Venom
  42: { effects: ['restoreHealth', 'regenerate', 'fortifyEndurance', 'drainAgility'], powerMult: 1.2 }, // Troll's Blood
  43: { effects: ['resistPoison', 'damageHealth', 'lingeringPoison', 'drainSpeed'] }, // Snake Venom
  44: { effects: ['paralyze', 'resistShock', 'damageHealth', 'drainAgility'], powerMult: 1.2 }, // Gorgon Snake
  45: { effects: ['spellAbsorption', 'damageMagicka', 'silence', 'drainStrength'], powerMult: 1.35 }, // Lich Dust
  46: { effects: ['resistFire', 'shield', 'fortifyStrength', 'regenerate'], powerMult: 1.4 }, // Dragon's Scales
  47: { effects: ['curePoison', 'damageHealth', 'paralyze', 'lingeringPoison'], powerMult: 1.15 }, // Giant Scorpion Stinger
  48: { effects: ['damageHealth', 'damageFatigue', 'lingeringPoison', 'drainSpeed'] }, // Small Scorpion Stinger
  49: { effects: ['cureDisease', 'resistFrost', 'drainAgility', 'silence'] }, // Mummy Wrappings
  50: { effects: ['fortifyStrength', 'fortifyEndurance', 'restoreHealth', 'damageFatigue'], powerMult: 1.25 }, // Giant's Blood
  51: { effects: ['paralyze', 'resistPoison', 'spellAbsorption', 'drainSpeed'], powerMult: 1.25 }, // Basilisk's Eye
  52: { effects: ['levitation', 'slowFalling', 'fortifySpeed', 'freeAction'], powerMult: 1.25 }, // Gryphon's Feather
  53: { effects: ['restoreHealth', 'fortifyStrength', 'resistFire', 'damageHealth'], powerMult: 1.5 }, // Daedra's Heart
  54: { effects: ['restoreMagicka', 'cureDisease', 'fortifyWillpower', 'light'], powerMult: 1.3 }, // Saint's Hair
  55: { effects: ['cureDisease', 'curePoison', 'shield', 'spellAbsorption'], powerMult: 1.35 }, // Holy Relic
  56: { effects: ['cureDisease', 'fortifyStrength', 'damageFatigue', 'drainStrength'] }, // Big Tooth
  57: { effects: ['fortifyEndurance', 'waterBreathing', 'damageFatigue', 'drainAgility'] }, // Medium Tooth
  58: { effects: ['curePoison', 'fortifySpeed', 'damageHealth', 'drainSpeed'] }, // Small Tooth

  // ── Waters & Liquids (59..64) ─────────────────────────────────────
  59: { effects: ['restoreFatigue', 'waterWalking', 'slowFalling', 'fortifyStrength'] }, // Pure Water
  60: { effects: ['waterBreathing', 'invisibility', 'chameleon', 'resistShock'] }, // Rain Water
  61: { effects: ['fortifyStrength', 'fortifyEndurance', 'damageMagicka', 'drainStrength'] }, // Orc's Blood
  62: { effects: ['restoreHealth', 'regenerate', 'cureDisease', 'waterBreathing'], powerMult: 1.3 }, // Elixir Vitae
  63: { effects: ['restoreMagicka', 'levitation', 'invisibility', 'chameleon'], powerMult: 1.15 }, // Nectar
  64: { effects: ['resistFire', 'resistFrost', 'resistShock', 'resistPoison'] }, // Ichor

  // ── Metals & Minerals (65..77) ────────────────────────────────────
  65: { effects: ['restoreHealth', 'fortifySpeed', 'damageHealth', 'lingeringPoison'], powerMult: 1.2 }, // Mercury
  66: { effects: ['shield', 'resistShock', 'drainAgility', 'damageFatigue'] }, // Tin
  67: { effects: ['resistFire', 'light', 'fortifyWillpower', 'damageMagicka'] }, // Brass
  68: { effects: ['resistShock', 'shield', 'spellAbsorption', 'drainSpeed'] }, // Lodestone
  69: { effects: ['waterWalking', 'resistFire', 'damageHealth', 'lingeringPoison'] }, // Sulphur
  70: { effects: ['shield', 'resistPoison', 'drainSpeed', 'damageFatigue'] }, // Lead
  71: { effects: ['fortifyStrength', 'shield', 'fortifyEndurance', 'drainAgility'] }, // Iron
  72: { effects: ['resistShock', 'fortifyAgility', 'restoreFatigue', 'silence'] }, // Copper
  73: { effects: ['restoreMagicka', 'cureDisease', 'fortifyIntelligence', 'silence'], powerMult: 1.2 }, // Silver
  74: { effects: ['fortifyWillpower', 'fortifyIntelligence', 'light', 'spellAbsorption'], powerMult: 1.25 }, // Gold
  75: { effects: ['shield', 'resistFrost', 'spellAbsorption', 'regenerate'], powerMult: 1.3 }, // Platinum
  76: { effects: ['waterBreathing', 'fortifyEndurance', 'curePoison', 'drainStrength'] }, // Ivory
  77: { effects: ['curePoison', 'waterBreathing', 'restoreMagicka', 'resistFrost'], powerMult: 1.2 }, // Pearl
});

/** @type {Map<number, IngredientAlchemySpec>} */
const _modIngredients = new Map();

/**
 * Register modded ingredient effect specs (`templateIndex >= 9000`).
 * @param {Array<{ index: number, effects: string[], powerMult?: number }>} rows
 */
export function registerModIngredients(rows) {
  for (const r of rows ?? []) {
    if (!r || !Number.isInteger(r.index) || !Array.isArray(r.effects) || r.effects.length !== 4) continue;
    _modIngredients.set(
      r.index,
      Object.freeze({
        effects: Object.freeze([...r.effects]),
        ...(Number.isFinite(r.powerMult) ? { powerMult: Math.max(0.5, Math.min(2.5, r.powerMult)) } : {}),
        modded: true,
      }),
    );
  }
}

export function clearModIngredients() {
  _modIngredients.clear();
}

/**
 * Return the 4 effect IDs for an ingredient templateIndex, or null if none.
 * @param {number} templateIndex
 * @returns {readonly string[] | null}
 */
export function ingredientEffectsOf(templateIndex) {
  if (!Number.isInteger(templateIndex)) return null;
  const spec = _modIngredients.get(templateIndex) ?? VANILLA_INGREDIENT_EFFECTS[templateIndex] ?? null;
  return spec ? spec.effects : null;
}

/**
 * Return signature power multiplier for an ingredient (default 1.0).
 * @param {number} templateIndex
 * @returns {number}
 */
export function ingredientPowerMult(templateIndex) {
  if (!Number.isInteger(templateIndex)) return 1.0;
  const spec = _modIngredients.get(templateIndex) ?? VANILLA_INGREDIENT_EFFECTS[templateIndex] ?? null;
  return spec?.powerMult ?? 1.0;
}

/** @returns {number[]} */
export function allAlchemyIngredientIds() {
  const ids = Object.keys(VANILLA_INGREDIENT_EFFECTS).map(Number);
  for (const k of _modIngredients.keys()) {
    if (!VANILLA_INGREDIENT_EFFECTS[k]) ids.push(k);
  }
  return ids;
}
