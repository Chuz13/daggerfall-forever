// @ts-check
// Pure zero-import leaf helpers for resolving classic ("type,subType") and
// namespaced custom ("modId:slug") effect keys across the spell pipeline.

const CUSTOM_EFFECT_KEY_RE = /^[a-z0-9][a-z0-9_-]*:[a-z0-9][a-z0-9_-]*$/i;

/**
 * Check whether `key` is a valid namespaced custom effect key (`"modId:slug"`).
 * @param {unknown} key
 * @returns {key is string}
 */
export function isCustomStringEffectKey(key) {
  return typeof key === 'string' && CUSTOM_EFFECT_KEY_RE.test(key.trim());
}

/**
 * Resolve the canonical lookup key for an effect slot or record:
 * - If `e.key` is a non-empty string, returns `e.key.trim()`.
 * - Else if `e.type` is a non-negative integer, returns `"${e.type},${(e.subType ?? -1) & 0xff}"`.
 * - Otherwise returns `null` (empty slot sentinel).
 * @param {any} e
 * @returns {string | null}
 */
export function effectKeyOf(e) {
  if (!e || typeof e !== 'object') return null;
  if (typeof e.key === 'string' && e.key.trim()) return e.key.trim();
  if (Number.isInteger(e.type) && e.type >= 0) {
    return `${e.type},${(e.subType ?? -1) & 0xff}`;
  }
  return null;
}

/**
 * Whether `e` represents a real (non-empty) spell effect.
 * @param {any} e
 * @returns {boolean}
 */
export function isRealEffect(e) {
  return effectKeyOf(e) !== null;
}
