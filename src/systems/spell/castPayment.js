// @ts-check
// Pure zero-import universal cast payment resolver.
// Supports Magicka, Health, Fatigue, or hybrid resource costs with safety invariants.

/** @type {Map<string, Function>} */
const _castPaymentMods = new Map();

/**
 * Register or unregister a cast payment modifier.
 * `fn(entity, spell, payment, ctx)` may return `{ magicka?, health?, fatigue?, ok?, denyText?, label? }`.
 * @param {string} name
 * @param {Function | null | undefined} fn
 */
export function registerCastPaymentMod(name, fn) {
  if (!name) return;
  if (typeof fn === 'function') _castPaymentMods.set(name, fn);
  else _castPaymentMods.delete(name);
}

/**
 * @returns {boolean}
 */
export function hasCastPaymentMods() {
  return _castPaymentMods.size > 0;
}

/**
 * Resolve the effective resource payment for casting `spell`.
 * When `free === true`, `!entity?.isPlayer`, `spell?.pvpKit != null`, or no modifiers are registered,
 * returns the exact vanilla Magicka payment (`custom: false`).
 * @param {any} entity
 * @param {any} spell
 * @param {number} baseSp
 * @param {{ free?: boolean, isFreeCast?: boolean, rawSp?: number }} [opts]
 * @returns {{
 *   magicka: number,
 *   health: number,
 *   fatigue: number,
 *   ok: boolean,
 *   denyText: string | null,
 *   label: string | null,
 *   custom: boolean,
 * }}
 */
export function resolveCastPayment(entity, spell, baseSp, { free = false, isFreeCast = false, rawSp = baseSp } = {}) {
  const defaultSp = free ? 0 : Math.max(0, Math.round(Number(baseSp) || 0));
  /** @type {{ magicka: number, health: number, fatigue: number, ok: boolean, denyText: string | null, label: string | null, custom: boolean }} */
  const payment = {
    magicka: defaultSp,
    health: 0,
    fatigue: 0,
    ok: free || (entity?.magicka ?? 0) >= defaultSp,
    denyText: null,
    label: null,
    custom: false,
  };

  if (free || !entity?.isPlayer || spell?.pvpKit != null || _castPaymentMods.size === 0) {
    return payment;
  }

  let explicitOk = null;
  for (const fn of _castPaymentMods.values()) {
    try {
      const res = fn(entity, spell, { ...payment }, { baseSp: defaultSp, rawSp, isFreeCast });
      if (!res || typeof res !== 'object') continue;
      let changed = false;
      if (Number.isFinite(res.magicka) && res.magicka >= 0) {
        payment.magicka = Math.round(res.magicka);
        changed = true;
      }
      if (Number.isFinite(res.health) && res.health >= 0) {
        payment.health = Math.round(res.health);
        changed = true;
      }
      if (Number.isFinite(res.fatigue) && res.fatigue >= 0) {
        payment.fatigue = Math.round(res.fatigue);
        changed = true;
      }
      if (typeof res.ok === 'boolean') {
        explicitOk = res.ok;
        changed = true;
      }
      if (typeof res.denyText === 'string' && res.denyText.trim()) {
        payment.denyText = res.denyText;
        changed = true;
      } else if (res.denyText === null) {
        payment.denyText = null;
      }
      if (typeof res.label === 'string' && res.label.trim()) {
        payment.label = res.label;
        changed = true;
      }
      if (changed || res.custom === true) {
        payment.custom = true;
      }
    } catch {
      // Keep casting resilient if a mod payment hook throws.
    }
  }

  payment.ok = explicitOk !== null ? explicitOk : true;

  // Hard safety invariants: never allow HP cost to kill the caster (must keep >= 1 HP),
  // and never allow casting when Magicka or Fatigue is insufficient.
  if (payment.health > 0 && (entity?.health ?? 0) <= payment.health) {
    payment.ok = false;
    if (!payment.denyText) payment.denyText = 'Not enough health to cast this spell.';
  }
  if (payment.magicka > 0 && (entity?.magicka ?? 0) < payment.magicka) {
    payment.ok = false;
  }
  if (payment.fatigue > 0 && (entity?.fatigue ?? 0) < payment.fatigue) {
    payment.ok = false;
  }
  if (payment.ok) {
    payment.denyText = null;
  }

  if (payment.custom && !payment.label) {
    const parts = [];
    if (payment.magicka > 0) parts.push(`${payment.magicka} SP`);
    if (payment.health > 0) parts.push(`${payment.health} HP`);
    if (payment.fatigue > 0) parts.push(`${payment.fatigue} FP`);
    payment.label = parts.length ? parts.join(' + ') : '0 SP';
  }

  return payment;
}

/**
 * Deduct resolved payment from `entity`.
 * Self-paid HP cost is deducted directly (leaving at least 1 HP) so shields/armor do not soak blood cost.
 * @param {any} entity
 * @param {{ magicka?: number, health?: number, fatigue?: number } | null | undefined} payment
 * @returns {{ magicka: number, health: number, fatigue: number }}
 */
export function spendCastPayment(entity, payment) {
  if (!entity || !payment) return { magicka: 0, health: 0, fatigue: 0 };
  const wantSp = Math.max(0, Math.round(Number(payment.magicka) || 0));
  const wantHp = Math.max(0, Math.round(Number(payment.health) || 0));
  const wantFp = Math.max(0, Math.round(Number(payment.fatigue) || 0));

  const curSp = Number(entity.magicka ?? 0);
  const spentSp = wantSp > 0 ? Math.min(Math.max(0, curSp), wantSp) : 0;
  if (wantSp > 0) entity.magicka = Math.max(0, curSp - wantSp);

  const curHp = Number(entity.health ?? 0);
  const spentHp = wantHp > 0 ? Math.min(Math.max(0, curHp - 1), wantHp) : 0;
  if (spentHp > 0) entity.health = curHp - spentHp;

  const curFp = Number(entity.fatigue ?? 0);
  const spentFp = wantFp > 0 ? Math.min(Math.max(0, curFp), wantFp) : 0;
  if (wantFp > 0) entity.fatigue = Math.max(0, curFp - wantFp);

  return { magicka: spentSp, health: spentHp, fatigue: spentFp };
}

/**
 * Refund a previously spent cast payment (e.g. cancelled or online-blocked cast).
 * @param {any} entity
 * @param {{ magicka?: number, health?: number, fatigue?: number } | null | undefined} spent
 */
export function refundCastPayment(entity, spent) {
  if (!entity || !spent) return;
  if (spent.magicka > 0) {
    entity.magicka = Math.min(entity.maxMagicka ?? Infinity, (entity.magicka ?? 0) + spent.magicka);
  }
  if (spent.health > 0) {
    entity.health = Math.min(entity.maxHealth ?? Infinity, (entity.health ?? 0) + spent.health);
  }
  if (spent.fatigue > 0) {
    entity.fatigue = Math.min(entity.maxFatigue ?? Infinity, (entity.fatigue ?? 0) + spent.fatigue);
  }
}

/**
 * Clear all registered cast payment modifiers (for unit tests).
 */
export function _resetCastPaymentMods() {
  _castPaymentMods.clear();
}
