// @ts-check
// ═══════════════════════════════════════════════════════════════════
// ALCHEMY APPARATUS — PURE DATA & LAW ROWS (Daggerfall Forever)
//
// Zero runtime/DOM/pref/texture imports so itemLaw.js and headless
// workers can bundle this leaf cleanly.
// ═══════════════════════════════════════════════════════════════════

export const APPARATUS_KINDS = Object.freeze(['mortar', 'alembic', 'retort', 'calcinator']);
export const APPARATUS_TIERS = Object.freeze(['apprentice', 'journeyman', 'master', 'grandmaster', 'secretMaster']);

/**
 * @typedef {{
 *   templateIndex: number,
 *   kind: 'mortar'|'alembic'|'retort'|'calcinator',
 *   tier: 'apprentice'|'journeyman'|'master'|'grandmaster'|'secretMaster',
 *   name: string,
 *   l10nKey: string,
 *   weight: number,
 *   price: number,
 *   rarity: number,
 *   quality: number,
 *   powerBonus?: number,
 *   potentBonus?: number,
 *   sideEffectCut?: number,
 *   poisonDurBonus?: number,
 *   puritySaveBonus?: number,
 *   positiveBonus?: number,
 *   allBonus?: number,
 *   mwId: string,
 * }} ApparatusDef
 */

/** @type {readonly ApparatusDef[]} */
export const ALCHEMY_APPARATUS = Object.freeze([
  // Mortar and Pestle (#586 stays Apprentice Mortar for 100% save compatibility)
  Object.freeze({ templateIndex: 586, kind: 'mortar', tier: 'apprentice', name: 'Mortar and Pestle', l10nKey: 'item.mortarAndPestle', weight: 1.5, price: 120, rarity: 5, quality: 0.5, powerBonus: 0, potentBonus: 0, mwId: 'apparatus_a_mortar_01' }),
  Object.freeze({ templateIndex: 740, kind: 'mortar', tier: 'journeyman', name: 'Journeyman Mortar and Pestle', l10nKey: 'item.appa.mortar.journeyman', weight: 2.0, price: 450, rarity: 10, quality: 1.0, powerBonus: 0.08, potentBonus: 4, mwId: 'apparatus_j_mortar_01' }),
  Object.freeze({ templateIndex: 741, kind: 'mortar', tier: 'master', name: 'Master Mortar and Pestle', l10nKey: 'item.appa.mortar.master', weight: 1.8, price: 1600, rarity: 15, quality: 1.2, powerBonus: 0.16, potentBonus: 8, mwId: 'apparatus_m_mortar_01' }),
  Object.freeze({ templateIndex: 742, kind: 'mortar', tier: 'grandmaster', name: 'Grandmaster Mortar and Pestle', l10nKey: 'item.appa.mortar.grandmaster', weight: 1.5, price: 4500, rarity: 19, quality: 1.5, powerBonus: 0.24, potentBonus: 12, mwId: 'apparatus_g_mortar_01' }),
  Object.freeze({ templateIndex: 743, kind: 'mortar', tier: 'secretMaster', name: "Secret Master's Mortar and Pestle", l10nKey: 'item.appa.mortar.secretMaster', weight: 1.2, price: 9000, rarity: 20, quality: 2.0, powerBonus: 0.32, potentBonus: 16, mwId: 'apparatus_sm_mortar_01' }),

  // Alembic
  Object.freeze({ templateIndex: 744, kind: 'alembic', tier: 'apprentice', name: 'Apprentice Alembic', l10nKey: 'item.appa.alembic.apprentice', weight: 3.5, price: 140, rarity: 6, quality: 0.5, sideEffectCut: 0.25, poisonDurBonus: 0.08, puritySaveBonus: 2, mwId: 'apparatus_a_alembic_01' }),
  Object.freeze({ templateIndex: 745, kind: 'alembic', tier: 'journeyman', name: 'Journeyman Alembic', l10nKey: 'item.appa.alembic.journeyman', weight: 3.0, price: 520, rarity: 10, quality: 1.0, sideEffectCut: 0.50, poisonDurBonus: 0.15, puritySaveBonus: 4, mwId: 'apparatus_j_alembic_01' }),
  Object.freeze({ templateIndex: 746, kind: 'alembic', tier: 'master', name: 'Master Alembic', l10nKey: 'item.appa.alembic.master', weight: 2.5, price: 1800, rarity: 15, quality: 1.2, sideEffectCut: 0.75, poisonDurBonus: 0.22, puritySaveBonus: 6, mwId: 'apparatus_m_alembic_01' }),
  Object.freeze({ templateIndex: 747, kind: 'alembic', tier: 'grandmaster', name: 'Grandmaster Alembic', l10nKey: 'item.appa.alembic.grandmaster', weight: 2.0, price: 4800, rarity: 19, quality: 1.5, sideEffectCut: 1.0, poisonDurBonus: 0.30, puritySaveBonus: 9, mwId: 'apparatus_g_alembic_01' }),
  Object.freeze({ templateIndex: 748, kind: 'alembic', tier: 'secretMaster', name: "Secret Master's Alembic", l10nKey: 'item.appa.alembic.secretMaster', weight: 1.5, price: 9500, rarity: 20, quality: 2.0, sideEffectCut: 1.0, poisonDurBonus: 0.40, puritySaveBonus: 12, mwId: 'apparatus_sm_alembic_01' }),

  // Retort
  Object.freeze({ templateIndex: 749, kind: 'retort', tier: 'apprentice', name: 'Apprentice Retort', l10nKey: 'item.appa.retort.apprentice', weight: 3.0, price: 150, rarity: 6, quality: 0.5, positiveBonus: 0.06, mwId: 'apparatus_a_retort_01' }),
  Object.freeze({ templateIndex: 750, kind: 'retort', tier: 'journeyman', name: 'Journeyman Retort', l10nKey: 'item.appa.retort.journeyman', weight: 2.5, price: 550, rarity: 10, quality: 1.0, positiveBonus: 0.12, mwId: 'apparatus_j_retort_01' }),
  Object.freeze({ templateIndex: 751, kind: 'retort', tier: 'master', name: 'Master Retort', l10nKey: 'item.appa.retort.master', weight: 2.0, price: 1900, rarity: 15, quality: 1.2, positiveBonus: 0.18, mwId: 'apparatus_m_retort_01' }),
  Object.freeze({ templateIndex: 752, kind: 'retort', tier: 'grandmaster', name: 'Grandmaster Retort', l10nKey: 'item.appa.retort.grandmaster', weight: 1.8, price: 5000, rarity: 19, quality: 1.5, positiveBonus: 0.25, mwId: 'apparatus_g_retort_01' }),
  Object.freeze({ templateIndex: 753, kind: 'retort', tier: 'secretMaster', name: "Secret Master's Retort", l10nKey: 'item.appa.retort.secretMaster', weight: 1.4, price: 9800, rarity: 20, quality: 2.0, positiveBonus: 0.32, mwId: 'apparatus_sm_retort_01' }),

  // Calcinator
  Object.freeze({ templateIndex: 754, kind: 'calcinator', tier: 'apprentice', name: 'Apprentice Calcinator', l10nKey: 'item.appa.calcinator.apprentice', weight: 8.0, price: 160, rarity: 6, quality: 0.5, allBonus: 0.05, mwId: 'apparatus_a_calcinator_01' }),
  Object.freeze({ templateIndex: 755, kind: 'calcinator', tier: 'journeyman', name: 'Journeyman Calcinator', l10nKey: 'item.appa.calcinator.journeyman', weight: 6.5, price: 600, rarity: 10, quality: 1.0, allBonus: 0.10, mwId: 'apparatus_j_calcinator_01' }),
  Object.freeze({ templateIndex: 756, kind: 'calcinator', tier: 'master', name: 'Master Calcinator', l10nKey: 'item.appa.calcinator.master', weight: 5.0, price: 2100, rarity: 15, quality: 1.2, allBonus: 0.16, mwId: 'apparatus_m_calcinator_01' }),
  Object.freeze({ templateIndex: 757, kind: 'calcinator', tier: 'grandmaster', name: 'Grandmaster Calcinator', l10nKey: 'item.appa.calcinator.grandmaster', weight: 4.0, price: 5500, rarity: 19, quality: 1.5, allBonus: 0.22, mwId: 'apparatus_g_calcinator_01' }),
  Object.freeze({ templateIndex: 758, kind: 'calcinator', tier: 'secretMaster', name: "Secret Master's Calcinator", l10nKey: 'item.appa.calcinator.secretMaster', weight: 3.0, price: 10500, rarity: 20, quality: 2.0, allBonus: 0.28, mwId: 'apparatus_sm_calcinator_01' }),
]);

/** Only new templates (740..758); #586 is registered by mortarAndPestle.js. */
export const NEW_ALCHEMY_APPARATUS = Object.freeze(ALCHEMY_APPARATUS.filter((a) => a.templateIndex !== 586));

/** Template indices 740..758 for CUSTOM_TEMPLATE_GROUPS.MiscItems. */
export const APPARATUS_TEMPLATE_IDS = Object.freeze(NEW_ALCHEMY_APPARATUS.map((a) => a.templateIndex));

export const APPRENTICE_APPARATUS_IDS = Object.freeze(
  ALCHEMY_APPARATUS.filter((a) => a.tier === 'apprentice').map((a) => a.templateIndex),
);
export const JOURNEYMAN_APPARATUS_IDS = Object.freeze(
  ALCHEMY_APPARATUS.filter((a) => a.tier === 'journeyman').map((a) => a.templateIndex),
);
export const MASTER_APPARATUS_IDS = Object.freeze(
  ALCHEMY_APPARATUS.filter((a) => a.tier === 'master').map((a) => a.templateIndex),
);
export const GRANDMASTER_APPARATUS_IDS = Object.freeze(
  ALCHEMY_APPARATUS.filter((a) => a.tier === 'grandmaster').map((a) => a.templateIndex),
);
export const SECRET_MASTER_APPARATUS_IDS = Object.freeze(
  ALCHEMY_APPARATUS.filter((a) => a.tier === 'secretMaster').map((a) => a.templateIndex),
);

/** Pure law rows for itemLaw.js LAW_ONLY (740..758). */
export const APPARATUS_LAW_ROWS = Object.freeze(
  NEW_ALCHEMY_APPARATUS.map((a) =>
    Object.freeze({
      index: a.templateIndex,
      name: a.name,
      baseWeight: a.weight,
      hitPoints: 100,
      basePrice: a.price,
      rarity: a.rarity,
    }),
  ),
);

const _byTemplate = new Map(ALCHEMY_APPARATUS.map((a) => [a.templateIndex, a]));

/** @param {unknown} templateIndex @returns {ApparatusDef | null} */
export const apparatusByTemplate = (templateIndex) =>
  typeof templateIndex === 'number' ? (_byTemplate.get(templateIndex) ?? null) : null;
