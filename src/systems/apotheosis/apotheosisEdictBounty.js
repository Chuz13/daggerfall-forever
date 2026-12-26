// @ts-check
// Zero-import leaf: Apotheosis Shadow Tithe regional bounty/fine multiplier.
// Shared by court.js, standing.js, and apotheosisCult.js without pulling heavy
// Apotheosis modules into the boot graph (boot2.test.js safe).

/**
 * Returns the regional bounty/fine multiplier for active Apotheosis edicts.
 * Active Shadow Tithe (`edictId === 'shadow'`, `daysRemaining > 0` or null) halves fines (`0.5`).
 * @param {any} entity
 * @param {number} [regionIndex]
 * @returns {number}
 */
export function getRegionalEdictBountyMultiplier(entity, regionIndex = entity?.currentRegionIndex ?? 0) {
  const edicts = entity?.apotheosis?.cult?.edicts;
  if (!edicts || typeof edicts !== 'object') return 1.0;
  const reg = Math.trunc(Number(regionIndex) || 0);
  const row = edicts[reg] ?? edicts[String(reg)];
  if (!row || typeof row !== 'object') return 1.0;
  if (row.edictId !== 'shadow') return 1.0;
  if (row.daysRemaining != null && !(Number(row.daysRemaining) > 0)) return 1.0;
  return 0.5;
}
